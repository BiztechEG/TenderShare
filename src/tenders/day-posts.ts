import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORMS, type Platform } from '../engine/platforms.ts';
import type { IdeaActions } from '../engine/posts/actions.ts';
import type { NewContent, Post, Posts, ReadyPost } from '../engine/posts/posts.ts';
import { buildCaption } from './content/caption.ts';
import { selectTenders, WINDOW_DAYS } from './content/select.ts';
import { addDays, inCairo } from './dates.ts';
import { APPROVAL_CLOSES_BEFORE_MINUTES } from './kinds.ts';
import { LIBRARY_DIR } from './render/check-images.ts';
import { createRenderer, feedHtml, RenderError, type Renderer } from './render/feed.ts';
import { pickSectorImage, readImageLibrary } from './render/sector-images.ts';
import type { Tender } from './site/tender.ts';

export interface DayPostsOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  dataDir: string;
  rules: Pick<Config, 'postsPerDay' | 'postTimes' | 'skippedTenderTypes' | 'entityNameMode'>;
  /** The sector image library (CNT-04); assets/sectors by default */
  libraryDir?: string;
  /** Opens the browser that renders the posts; Playwright's Chromium by default */
  renderer?: () => Promise<Renderer>;
  now?: () => Date;
}

export interface DayPosts {
  /**
   * Makes today's free posts once its fetch has succeeded (CNT-10): the best tenders by CNT-01's rules, each with its
   * captions, its image and a time per platform. Null when there is nothing to do (no fetch yet, or done already);
   * else how many posts were made. Throws when the posts could not be made; the next call tries again.
   */
  prepare(): Promise<number | null>;
  /** What the board's and the bot's "swap" and "new image" buttons do */
  actions: IdeaActions;
}

const KIND = 'free';
const ITEM = 'tender';

export function createDayPosts(options: DayPostsOptions): DayPosts {
  const { db, posts, log, dataDir, rules, libraryDir = LIBRARY_DIR, renderer = createRenderer, now = () => new Date() } = options;

  const fetched = db.prepare("SELECT 1 FROM tender_fetches WHERE day = ? AND outcome = 'ok'");
  const prepared = db.prepare('SELECT 1 FROM prepared_days WHERE day = ?');
  const markPrepared = db.prepare('INSERT INTO prepared_days (day, prepared_at, post_count) VALUES (?, ?, ?)');
  const stored = db.prepare("SELECT record FROM tenders WHERE access = 'free' AND published_on >= ? AND published_on <= ?");
  const one = db.prepare('SELECT record FROM tenders WHERE id = ?');
  const swappedOut = db.prepare('SELECT tender_id FROM swapped_out');
  const markSwapped = db.prepare('INSERT OR IGNORE INTO swapped_out (tender_id, post_id, swapped_at) VALUES (?, ?, ?)');
  const lastImage = db.prepare('SELECT image FROM image_usage WHERE tender_id = ? ORDER BY id DESC LIMIT 1');

  /** The tenders a post may be built on that day, best first, as CNT-01 ranks and mixes them */
  const candidates = (day: string): Tender[] => {
    const tenders = (stored.all(addDays(day, -WINDOW_DAYS), day) as { record: string }[]).map((r) => JSON.parse(r.record) as Tender);
    const posted = new Set([...posts.itemsInPosts(ITEM)].map(Number));
    for (const r of swappedOut.all() as { tender_id: number }[]) posted.add(r.tender_id);
    // Asked for every candidate: the mix is greedy, so the first ones are the same as for the day's count.
    const all = Object.fromEntries(PLATFORMS.map((p) => [p, tenders.length])) as Record<Platform, number>;
    return selectTenders(tenders, { today: day, postedIds: posted, postsPerDay: all, digestSize: 0, skippedTypes: rules.skippedTenderTypes }).posts.map((p) => p.tender);
  };

  const captionsFor = (tender: Tender, platforms: Platform[]): Partial<Record<Platform, string>> => {
    const caption = buildCaption(tender, rules.entityNameMode);
    return Object.fromEntries(platforms.map((p) => [p, p === 'telegram' ? caption.telegram : caption.feed]));
  };

  /** The next library image for the tender's sector, its use recorded (CNT-04) */
  const nextImage = (tender: Tender) => pickSectorImage(db, readImageLibrary(libraryDir).library, tender.sector, tender.id, now());

  /** A new PNG of the tender's post; never overwrites one an older revision shows */
  const render = async (browser: Renderer, tender: Tender, day: string, image = nextImage(tender)): Promise<string> => {
    const { png } = await browser.render(feedHtml(tender, { entityNameMode: rules.entityNameMode, image: image && path.join(libraryDir, image) }));
    const dir = path.join(dataDir, 'images', day);
    mkdirSync(dir, { recursive: true });
    let file = path.join(dir, `${tender.id}.png`);
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `${tender.id}-${n}.png`);
    writeFileSync(file, png);
    return file;
  };

  /** The first of `tenders` whose post renders whole; one whose text cannot be shown is passed over (CNT-03) */
  const firstRendered = async (browser: Renderer, tenders: Tender[], day: string): Promise<{ tender: Tender; file: string } | null> => {
    while (tenders.length > 0) {
      const tender = tenders.shift()!;
      try {
        return { tender, file: await render(browser, tender, day) };
      } catch (err) {
        if (!(err instanceof RenderError)) throw err;
        log.warn(`Tender ${tender.id} was passed over: ${err.message}`);
      }
    }
    return null;
  };

  /** A slot can be given while its approval is open, on a minute the Cairo clock shows (not one it skips) */
  const open = (at: string) => {
    const moment = new Date(at);
    return localTime(moment) === at && moment.getTime() - APPROVAL_CLOSES_BEFORE_MINUTES * 60_000 > now().getTime();
  };

  async function prepareDay(): Promise<number | null> {
    const day = inCairo(now()).day;
    if (!fetched.get(day) || prepared.get(day)) return null;

    // Post i goes to each platform that has an i-th post a day, at that platform's i-th time; a slot whose approval
    // has already closed is dropped, and a post with none left is not made: the best tenders take the slots still open.
    const count = Math.max(0, ...PLATFORMS.map((p) => rules.postsPerDay[p]));
    const slots = Array.from({ length: count }, (_, i) =>
      PLATFORMS.filter((p) => i < rules.postsPerDay[p])
        .map((platform) => ({ platform, at: `${day}T${rules.postTimes[platform][i]}` }))
        .filter((t) => open(t.at)),
    ).filter((targets) => targets.length > 0);

    const ready: ReadyPost[] = [];
    if (slots.length > 0) {
      const left = candidates(day);
      const browser = await renderer();
      try {
        for (const targets of slots) {
          const made = await firstRendered(browser, left, day);
          if (!made) break;
          ready.push({
            kind: KIND,
            endsAt: null,
            captions: captionsFor(made.tender, targets.map((t) => t.platform)),
            image: made.file,
            items: [{ kind: ITEM, id: String(made.tender.id) }],
            targets,
          });
        }
      } finally {
        await browser.close();
      }
    }

    // All of the day's posts and the mark that it is done, or none of them.
    db.transaction(() => {
      for (const post of ready) posts.create(post, 'idea');
      markPrepared.run(day, now().toISOString(), ready.length);
    })();
    const fewer = ready.length < slots.length ? ` of ${slots.length} (not enough tenders)` : '';
    log.info(`Today's posts made: ${ready.length}${fewer}${slots.length < count ? `; ${count - slots.length} whose times had passed were dropped` : ''}`);
    return ready.length;
  }

  let running: Promise<number | null> | null = null;

  const tenderOf = (post: Post): Tender | null => {
    const item = post.items.find((i) => i.kind === ITEM);
    const row = item && (one.get(Number(item.id)) as { record: string } | undefined);
    return row ? (JSON.parse(row.record) as Tender) : null;
  };
  const dayOf = (post: Post) => post.targets[0]?.at.slice(0, 10) ?? inCairo(now()).day;

  return {
    prepare() {
      // The start and the fetch job may both ask: one run at a time, the second gets the first's answer.
      running ??= prepareDay().finally(() => {
        running = null;
      });
      return running;
    },
    actions: {
      describe(post) {
        const tender = tenderOf(post);
        return tender ? `مناقصة ${tender.id} · ${tender.sector ?? 'من غير قطاع'}: ${tender.title}` : `بوست ${post.id}`;
      },
      // The next image of the tender's sector, until CNT-09 makes new ones; none when the sector has only this one.
      async regenerate(post): Promise<NewContent | null> {
        const tender = tenderOf(post);
        if (!tender) return null;
        const before = (lastImage.get(tender.id) as { image: string } | undefined)?.image;
        const image = nextImage(tender);
        if (image === null || image === before) return null;
        const browser = await renderer();
        try {
          return { image: await render(browser, tender, dayOf(post), image) };
        } finally {
          await browser.close();
        }
      },
      // The best tender left for the post's day, with its captions for the post's platforms and its image.
      async swap(post): Promise<NewContent | null> {
        const old = tenderOf(post);
        const day = dayOf(post);
        const left = candidates(day).filter((t) => t.id !== old?.id);
        const browser = await renderer();
        let made: { tender: Tender; file: string } | null;
        try {
          made = await firstRendered(browser, left, day);
        } finally {
          await browser.close();
        }
        if (!made) return null;
        if (old) markSwapped.run(old.id, post.id, now().toISOString());
        return {
          captions: captionsFor(made.tender, post.targets.map((t) => t.platform)),
          image: made.file,
          items: [{ kind: ITEM, id: String(made.tender.id) }],
        };
      },
    },
  };
}

/** The process clock's "YYYY-MM-DDTHH:MM" for a moment (Cairo in the program) */
function localTime(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
