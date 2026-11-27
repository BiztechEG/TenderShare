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
import { chooseSectorImage, readImageLibrary, recordImageUse } from './render/sector-images.ts';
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

/** The job that makes the day's posts if they are not made yet: after the fetch, and again while a failure lasts */
export const DAY_POSTS_JOB = 'day-posts';
export const DAY_POSTS_PATTERN = '*/15 7-21 * * *';

const KIND = 'free';
const ITEM = 'tender';

interface Rendered {
  tender: Tender;
  file: string;
}

export function createDayPosts(options: DayPostsOptions): DayPosts {
  const { db, posts, log, dataDir, rules, libraryDir = LIBRARY_DIR, renderer = createRenderer, now = () => new Date() } = options;

  const fetched = db.prepare("SELECT 1 FROM tender_fetches WHERE day = ? AND outcome = 'ok'");
  const prepared = db.prepare('SELECT 1 FROM prepared_days WHERE day = ?');
  const markPrepared = db.prepare('INSERT INTO prepared_days (day, prepared_at, post_count) VALUES (?, ?, ?)');
  const stored = db.prepare("SELECT record FROM tenders WHERE access = 'free' AND published_on >= ? AND published_on <= ?");
  const one = db.prepare('SELECT record FROM tenders WHERE id = ?');
  const swappedOut = db.prepare('SELECT tender_id FROM swapped_out');
  const markSwapped = db.prepare('INSERT OR IGNORE INTO swapped_out (tender_id, post_id, swapped_at) VALUES (?, ?, ?)');
  const saveRendered = db.prepare('INSERT INTO rendered_images (file, tender_id, record, library_image, rendered_at) VALUES (?, ?, ?, ?, ?)');
  const renderedAs = db.prepare('SELECT record, library_image FROM rendered_images WHERE file = ?');

  // A tender a swap has given, until it is in its post: two swaps at once never give the same one (RV20-01).
  const given = new Set<number>();

  /**
   * The tenders a post may be built on that day, best first, as CNT-01 ranks and mixes them; `passed` are left out.
   * The mix is greedy, so leaving out a tender not yet taken keeps the first ones as they were (RV20-06).
   */
  const candidates = (day: string, passed: ReadonlySet<number>): Tender[] => {
    const tenders = (stored.all(addDays(day, -WINDOW_DAYS), day) as { record: string }[]).map((r) => JSON.parse(r.record) as Tender);
    const taken = new Set([...posts.itemsInPosts(ITEM)].map(Number));
    for (const r of swappedOut.all() as { tender_id: number }[]) taken.add(r.tender_id);
    for (const id of [...given, ...passed]) taken.add(id);
    const all = Object.fromEntries(PLATFORMS.map((p) => [p, tenders.length])) as Record<Platform, number>;
    return selectTenders(tenders, { today: day, postedIds: taken, postsPerDay: all, digestSize: 0, skippedTypes: rules.skippedTenderTypes }).posts.map((p) => p.tender);
  };

  const captionsFor = (tender: Tender, platforms: Platform[]): Partial<Record<Platform, string>> => {
    const caption = buildCaption(tender, rules.entityNameMode);
    return Object.fromEntries(platforms.map((p) => [p, p === 'telegram' ? caption.telegram : caption.feed]));
  };

  /**
   * A new PNG of the tender's post with this library image; never overwrites one an older revision shows. Only once it
   * is made are the image's use and the record it was drawn from saved (RV20-05).
   */
  const render = async (browser: Renderer, tender: Tender, day: string, image: string | null): Promise<string> => {
    const { png } = await browser.render(feedHtml(tender, { entityNameMode: rules.entityNameMode, image: image && path.join(libraryDir, image) }));
    const dir = path.join(dataDir, 'images', day);
    mkdirSync(dir, { recursive: true });
    let file = path.join(dir, `${tender.id}.png`);
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `${tender.id}-${n}.png`);
    writeFileSync(file, png);
    db.transaction(() => {
      saveRendered.run(file, tender.id, JSON.stringify(tender), image, now().toISOString());
      if (image !== null) recordImageUse(db, image, tender.id, now());
    })();
    return file;
  };
  const libraryImage = (tender: Tender, shown: string | null = null) => chooseSectorImage(db, readImageLibrary(libraryDir).library, tender.sector, shown);

  /**
   * The `index`-th tender of the day's list whose post renders whole; one whose text cannot be shown is passed over
   * (CNT-03) and the list made again without it, so the sectors stay mixed (RV20-06)
   */
  const nthRendered = async (browser: Renderer, day: string, index: number, passed: Set<number>): Promise<Rendered | null> => {
    for (;;) {
      const tender = candidates(day, passed)[index];
      if (!tender) return null;
      try {
        return { tender, file: await render(browser, tender, day, libraryImage(tender)) };
      } catch (err) {
        if (!(err instanceof RenderError)) throw err;
        log.warn(`Tender ${tender.id} was passed over: ${err.message}`);
        passed.add(tender.id);
      }
    }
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

    const made: { tender: Tender; file: string; targets: ReadyPost['targets'] }[] = [];
    if (slots.length > 0) {
      const passed = new Set<number>();
      const browser = await renderer();
      try {
        for (const targets of slots) {
          const next = await nthRendered(browser, day, made.length, passed);
          if (!next) break;
          made.push({ ...next, targets });
        }
      } finally {
        await browser.close();
      }
    }

    // A time whose approval closed while the images were made is dropped now, not refused with the whole day (RV20-02).
    const ready: ReadyPost[] = made
      .map((m) => ({ ...m, targets: m.targets.filter((t) => open(t.at)) }))
      .filter((m) => m.targets.length > 0)
      .map((m) => ({
        kind: KIND,
        endsAt: null,
        captions: captionsFor(m.tender, m.targets.map((t) => t.platform)),
        image: m.file,
        items: [{ kind: ITEM, id: String(m.tender.id) }],
        targets: m.targets,
      }));

    // All of the day's posts and the mark that it is done, or none of them.
    db.transaction(() => {
      for (const post of ready) posts.create(post, 'idea');
      markPrepared.run(day, now().toISOString(), ready.length);
    })();
    const fewer = made.length < slots.length ? ` of ${slots.length} (not enough tenders)` : '';
    const late = made.length - ready.length;
    const dropped = count - slots.length + late;
    log.info(`Today's posts made: ${ready.length}${fewer}${dropped > 0 ? `; ${dropped} whose times had passed were dropped` : ''}`);
    return ready.length;
  }

  // Prepare, swap and new image one at a time, so none picks a tender another is picking (RV20-01).
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.catch(() => {});
    return run;
  };
  let preparing: Promise<number | null> | null = null;

  const tenderId = (post: Post) => {
    const item = post.items.find((i) => i.kind === ITEM);
    return item ? Number(item.id) : null;
  };
  /** The tender as the post's image was drawn, else as stored */
  const tenderOf = (post: Post): Tender | null => {
    const drawn = renderedAs.get(post.image) as { record: string } | undefined;
    const id = tenderId(post);
    const row = drawn ?? (id === null ? undefined : (one.get(id) as { record: string } | undefined));
    return row ? (JSON.parse(row.record) as Tender) : null;
  };
  const dayOf = (post: Post) => post.targets[0]?.at.slice(0, 10) ?? inCairo(now()).day;

  return {
    prepare() {
      // The start, the fetch and the retry job may ask at once: one run, the others get its answer.
      preparing ??= inTurn(prepareDay).finally(() => {
        preparing = null;
      });
      return preparing;
    },
    actions: {
      describe(post) {
        const tender = tenderOf(post);
        return tender ? `مناقصة ${tender.id} · ${tender.sector ?? 'من غير قطاع'}: ${tender.title}` : `بوست ${post.id}`;
      },
      // Another image of the tender's sector, until CNT-09 makes new ones, drawn from the record the post's captions
      // came from (RV20-03); none when the sector has only the image the post shows.
      regenerate: (post) =>
        inTurn(async (): Promise<NewContent | null> => {
          const drawn = renderedAs.get(post.image) as { record: string; library_image: string | null } | undefined;
          if (!drawn) return null;
          const tender = JSON.parse(drawn.record) as Tender;
          const image = libraryImage(tender, drawn.library_image);
          if (image === null || image === drawn.library_image) return null;
          const browser = await renderer();
          try {
            return { image: await render(browser, tender, dayOf(post), image) };
          } finally {
            await browser.close();
          }
        }),
      // The best tender left for the post's day, with its captions for the post's platforms and its image.
      swap: (post) =>
        inTurn(async (): Promise<NewContent | null> => {
          for (const id of [...given]) if (posts.itemsInPosts(ITEM).has(String(id))) given.delete(id);
          const old = tenderId(post);
          const day = dayOf(post);
          const browser = await renderer();
          let next: Rendered | null;
          try {
            next = await nthRendered(browser, day, 0, new Set(old === null ? [] : [old]));
          } finally {
            await browser.close();
          }
          if (!next) return null;
          given.add(next.tender.id);
          if (old !== null) markSwapped.run(old, post.id, now().toISOString());
          return {
            captions: captionsFor(next.tender, post.targets.map((t) => t.platform)),
            image: next.file,
            items: [{ kind: ITEM, id: String(next.tender.id) }],
          };
        }),
    },
  };
}

/** The process clock's "YYYY-MM-DDTHH:MM" for a moment (Cairo in the program) */
function localTime(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
