import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORMS } from '../engine/platforms.ts';
import type { IdeaActions } from '../engine/posts/actions.ts';
import { type Post, PostRefused, type Posts, type Reworded } from '../engine/posts/posts.ts';
import type { Job } from '../engine/schedule/scheduler.ts';
import { amount, archiveCount, archiveWhen, buildArchiveAltText, buildArchiveCaption, captionFor, followLine, longDate, trackedUrl } from './content/caption.ts';
import { addDays, inCairo } from './dates.ts';
import { archiveHtml, archiveStoryHtml } from './render/archive.ts';
import { createDesigns, type Design, DESIGN_NAMES, type Designs } from './render/designs.ts';
import { createRenderer, type Renderer, STORY_SIZE } from './render/feed.ts';
import { type FetchFn, getArchive, SiteError } from './site/client.ts';
import { type Archive, ContractError } from './site/contract.ts';
import { REQUEST_TIMEOUT_MS } from './site/daily-fetch.ts';

export interface ArchivePostOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin (the log, and the bot's chats) */
  alert: (message: string) => void;
  dataDir: string;
  siteApiUrl: string;
  secret: string;
  rules: Config['archive'];
  /** The platforms' links and names for each caption's line asking to follow the others (CNT-11) */
  follow?: Config['follow'];
  /** Called with a new post's ID, so the bot sends it for approval at once rather than within the minute */
  onPosted?: (postId: number) => void;
  renderer?: () => Promise<Renderer>;
  fetchFn?: FetchFn;
  timeoutMs?: number;
  now?: () => Date;
  /** Each post's design (CNT-15, ADR-060); the three in turn by default */
  designs?: Designs;
}

/** What one check came to; `outside` and `done` asked nothing */
export type ArchiveCheck =
  | { outcome: 'outside' | 'done' | 'restoring' | 'off' | 'waiting' | 'too_few' | 'missing' | 'failed' }
  | { outcome: 'posted'; postId: number };

export interface ArchivePost {
  /** Every hour; a check before ARCHIVE_FROM asks nothing */
  job: Job;
  /**
   * Asks once for each day still waiting (yesterday's, then today's) and makes its post when it has come with enough
   * tenders (CNT-08, CNT-21); gives back today's outcome
   */
  check(): Promise<ArchiveCheck>;
  /** What the board's and the bot's buttons do on an archive post */
  actions: IdeaActions;
  /** Ends the request in flight, so the program can stop */
  stop(): void;
}

export const ARCHIVE_JOB = 'archive-check';
/** Every hour; ARCHIVE_FROM is checked in the code, as it is a setting (CNT-21, ADR-088) */
export const ARCHIVE_PATTERN = '0 * * * *';
export const ARCHIVE_KIND = 'archive';
/** An archive post's item: its day (YYYY-MM-DD) */
export const ARCHIVE_ITEM = 'archive_day';
const ITEM = ARCHIVE_ITEM;
/** The hour of the job's last check of a day */
const LAST_HOUR = 23;

/**
 * The day's archive post (CNT-08, ADR-008, ADR-025): from ARCHIVE_FROM, every hour, the program asks the site for the
 * day's archive until it exists, that day and the next (CNT-21, ADR-088: Friday's comes on Saturday). With at least
 * ARCHIVE_MIN_TENDERS tenders it becomes one post on the archive platforms not switched off on the board (APR-07),
 * due as soon as it is approved and dropped at the end of the day it is made; a day gets one archive post at most,
 * whatever comes of it. Not approved in time, the admin may give it another day (ADR-099): it then says its day by
 * name rather than "النهارده" (APR-19), as one posted the next day does.
 */
export function createArchivePost(options: ArchivePostOptions): ArchivePost {
  const { db, posts, log, alert, dataDir, siteApiUrl, secret, rules, onPosted, renderer = createRenderer, fetchFn = fetch, timeoutMs = REQUEST_TIMEOUT_MS, now = () => new Date(), designs = createDesigns(db, 'rotate', now) } = options;
  const stopping = new AbortController();
  const decided = db.prepare('SELECT 1 FROM archives WHERE day = ?');
  const write = db.prepare(`INSERT INTO archives (day, outcome, tender_count, record, post_id, reason, at)
    VALUES (@day, @outcome, @tender_count, @record, @post_id, @reason, @at)`);
  const recordOf = db.prepare('SELECT record FROM archives WHERE post_id = ?');
  const two = (n: number) => String(n).padStart(2, '0');
  // A failure is told once for each archive day; until its last check it is only logged, the next check tries again.
  const alerted = new Set<string>();
  let offDay = '';

  // Nothing the program writes may carry the secret, even if an error repeats it.
  const safe = (text: string) => (secret ? text.replaceAll(secret, '[the secret]') : text);

  const decide = (day: string, outcome: 'too_few' | 'missing', archive: Archive | null, reason: string | null) =>
    write.run({ day, outcome, tender_count: archive?.tender_count ?? null, record: archive && JSON.stringify(archive), post_id: null, reason, at: now().toISOString() });

  /**
   * `day`'s archive posted on `on` (the same day, or the next), due at `time` and ending with `on`. Its id, or null when
   * every archive platform was switched off while it was made (RV48-03).
   */
  async function post(day: string, on: string, time: string, archive: Archive): Promise<number | null> {
    // Each archive post takes the next design (CNT-15, ADR-060).
    const design = designs.next('archive');
    const { png, storyPng } = await images(archive, design, on, true);
    const { file, story } = freeFiles(day);
    const drop = () => {
      rmSync(file, { force: true });
      rmSync(story, { force: true });
    };
    // The post and the mark that the day is done, or neither; an image no post shows is not kept (RV22-04).
    let id: number | null;
    try {
      writeFileSync(file, png);
      writeFileSync(story, storyPng!);
      id = save(day, on, time, archive, file, story, design);
    } catch (err) {
      drop();
      throw err;
    }
    if (id === null) drop();
    return id;
  }

  /** The archive's post image in `design`, as it says on `on`, and its story's (EXT-01, ADR-051) when `withStory` */
  async function images(archive: Archive, design: Design, on: string, withStory: boolean): Promise<{ png: Buffer; storyPng: Buffer | null }> {
    const browser = await renderer();
    try {
      const { png } = await browser.render(archiveHtml(archive, design, on));
      // Its story: the same design laid out tall.
      const storyPng = withStory ? (await browser.render(archiveStoryHtml(archive, design, on), STORY_SIZE)).png : null;
      return { png, storyPng };
    } finally {
      await browser.close();
    }
  }

  /** The next names for an archive's images in the day's folder, so none an older revision shows is overwritten */
  function freeFiles(day: string): { file: string; story: string } {
    const dir = path.join(dataDir, 'images', day);
    mkdirSync(dir, { recursive: true });
    let file = path.join(dir, 'archive.png');
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `archive-${n}.png`);
    return { file, story: file.replace(/\.png$/, '-story.png') };
  }

  function save(day: string, on: string, time: string, archive: Archive, file: string, story: string, design: Design): number | null {
    const platforms = onPlatforms();
    if (platforms.length === 0) return null;
    return db.transaction(() => {
      const id = posts.create(
        {
          kind: ARCHIVE_KIND,
          endsAt: `${on}T23:59`,
          captions: Object.fromEntries(
            platforms.map((p) => {
              // The short link with its platform, so the site counts the click (EXT-05, ADR-065).
              const caption = buildArchiveCaption({ ...archive, public_url: trackedUrl(archive.public_url, p) }, followLine(p, options.follow), on);
              return [p, captionFor(caption, p)];
            }),
          ),
          image: file,
          storyImage: story,
          altText: buildArchiveAltText(archive, on),
          items: [{ kind: ITEM, id: day }],
          // Due at once: an archive post waits for its approval, not for a time (ADR-008).
          targets: platforms.map((platform) => ({ platform, at: `${on}T${time}` })),
        },
        'idea',
      );
      write.run({ day, outcome: 'posted', tender_count: archive.tender_count, record: JSON.stringify(archive), post_id: id, reason: null, at: now().toISOString() });
      designs.record(file, design, 'archive', true, id);
      return id;
    })();
  }

  /** The archive platforms not switched off on the board (APR-07, ADR-046) */
  const onPlatforms = () => {
    const switches = posts.platformSwitches();
    return PLATFORMS.filter((p) => rules.platforms.includes(p) && switches[p].on);
  };

  async function checkOnce(): Promise<ArchiveCheck> {
    const { day: today, hour, minute } = inCairo(now());
    const time = `${two(hour)}:${two(minute)}`;
    if (time < rules.from || stopping.signal.aborted) return { outcome: 'outside' };
    // The days still waiting (CNT-21, ADR-088): the day before yesterday only to be given up, yesterday when its
    // archive has not come, and today. A day's archive recorded on the restore page is done too (RV26-03).
    const done = posts.itemsInPosts(ITEM);
    const waiting = [addDays(today, -2), addDays(today, -1), today].filter((day) => !decided.get(day) && !done.has(day));
    if (waiting.length === 0) return { outcome: 'done' };
    // On a restored copy nothing is made until the restore page is done; a later check makes it (RV26-01).
    if (posts.killSwitch().restored !== null) return { outcome: 'restoring' };
    // The earliest day first, so yesterday's post comes before today's. What the check says is today's outcome.
    let result: ArchiveCheck = { outcome: 'done' };
    for (const day of waiting) {
      if (stopping.signal.aborted) return { outcome: 'outside' };
      const outcome = await checkDay(day, today, time, hour);
      if (day === today) result = outcome;
    }
    return result;
  }

  /**
   * One day still waiting. Asked for once an hour from ARCHIVE_FROM until its archive comes, that day and the next;
   * after the last check of the next day (23:00) it is given up: `missing`, the admin told once (CNT-21, ADR-088).
   */
  async function checkDay(day: string, today: string, time: string, hour: number): Promise<ArchiveCheck> {
    const by = `the end of ${addDays(day, 1)}`;
    // Its wait ended with no check after it: the program was stopped or asleep, or that check did not finish (RV22-01).
    const overdue = day < addDays(today, -1);
    // No check of the job falls inside its wait after this one.
    const last = overdue || (day !== today && hour >= LAST_HOUR);
    const gaveUp = (why: string): ArchiveCheck => {
      decide(day, 'missing', null, why);
      log.warn(`No archive post for ${day}: ${why}`);
      alert(`مفيش بوست أرشيف ليوم ${day}: ${why}`);
      return { outcome: 'missing' };
    };
    // Every archive platform switched off: nothing to make it for; a later check makes it once one is on. Said once a
    // day, not at every check (RV50-05).
    if (onPlatforms().length === 0) {
      // Still off when its wait has ended: the day is decided with that reason; the admin chose it, so no alert (RV51-01).
      if (last) {
        const why = `every archive platform was switched off on the board until ${by}`;
        decide(day, 'missing', null, why);
        log.info(`No archive post for ${day}: ${why}`);
        return { outcome: 'missing' };
      }
      if (offDay !== today) {
        offDay = today;
        log.info('No archive post yet: every archive platform is switched off on the board; a later check makes it once one is on');
      }
      return { outcome: 'off' };
    }
    if (overdue) return gaveUp(`no archive post was made by ${by}: the program was stopped, or its last check did not finish`);

    let archive: Archive;
    try {
      const answer = await getArchive({ baseUrl: siteApiUrl, secret, timeoutMs, fetchFn, signal: stopping.signal, date: day });
      if (answer === null) {
        // Every day without one may mean the endpoint is not served there at all (RV22-05).
        if (last) return gaveUp(`the site had no archive for ${day} by ${by} (if this happens every day, check that the site serves /api/social/archive and SITE_API_URL)`);
        log.info(`The archive of ${day} is not on the site yet; asking again within the hour`);
        return { outcome: 'waiting' };
      }
      archive = answer.archive;
    } catch (err) {
      if (stopping.signal.aborted) return { outcome: 'outside' };
      if (!(err instanceof SiteError || err instanceof ContractError)) throw err;
      const why = safe(err.message);
      if (last) return gaveUp(why);
      log.error(`The archive of ${day} could not be read; asking again within the hour: ${why}`);
      // A refusal or a broken answer needs someone to look; a site that does not answer may come back by itself.
      if (!(err instanceof SiteError && err.retry) && !alerted.has(day)) {
        alerted.add(day);
        alert(`أرشيف يوم ${day} مااتقراش من الموقع، وهحاول تاني كل ساعة: ${why}`);
      }
      return { outcome: 'failed' };
    }

    if (archive.tender_count < rules.minTenders) {
      decide(day, 'too_few', archive, null);
      log.info(`No archive post for ${day}: the archive has ${archive.tender_count} tenders, fewer than ARCHIVE_MIN_TENDERS (${rules.minTenders})`);
      return { outcome: 'too_few' };
    }
    try {
      // A day's archive that came the next day is posted then, with its own date, and ends with the day it is made.
      const postId = await post(day, today, time, archive);
      if (postId === null) {
        log.info('No archive post yet: every archive platform was switched off on the board while it was made; a later check makes it once one is on');
        return { outcome: 'off' };
      }
      log.info(`The archive post of ${day} made: post ${postId}, ${archive.tender_count} tenders${day === today ? '' : ' (its archive came the next day)'}`);
      onPosted?.(postId);
      return { outcome: 'posted', postId };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (last) return gaveUp(`its post could not be made: ${why}`);
      log.error(`The archive post of ${day} could not be made; trying again within the hour: ${why}`);
      if (!alerted.has(day)) {
        alerted.add(day);
        alert(`بوست أرشيف يوم ${day} ماتعملش، وهحاول تاني كل ساعة: ${why}`);
      }
      return { outcome: 'failed' };
    }
  }

  // The job and the start may ask at once: one check at a time, so a day never gets two posts.
  let checking: Promise<ArchiveCheck> | null = null;
  const check = () => {
    checking ??= checkOnce().finally(() => {
      checking = null;
    });
    return checking;
  };

  const archiveOf = (post: Post): Archive | null => {
    const row = recordOf.get(post.id) as { record: string } | undefined;
    return row ? (JSON.parse(row.record) as Archive) : null;
  };

  /**
   * The post's wording once it ends on `endsAt` (APR-19, ADR-099): "النهارده" on its archive's day, else that day by
   * name, in its captions and alt text, the admin's own edits kept around it, and in a new image of its design (its
   * story's too, while it has one). The admin's own image (APR-08) stays. Null when nothing changes.
   */
  async function endMoved(post: Post, endsAt: string): Promise<Reworded | null> {
    const archive = archiveOf(post);
    if (!archive || post.endsAt === null) return null;
    const was = post.endsAt.slice(0, 10);
    const on = endsAt.slice(0, 10);
    const to = archiveCount(archive, on);
    // The other wording, whichever the post says now: one made before APR-19 says "النهارده" whatever its day.
    const other = on > archive.date ? archive.date : addDays(archive.date, 1);
    const from = archiveCount(archive, other);
    const [fromWhen, toWhen] = [archiveWhen(archive, other), archiveWhen(archive, on)];
    // The count as the post says it, else, the admin having reworded it, its day alone when said once (RV120-01).
    // A text saying the new count already is right as it is.
    const reword = (text: string) => {
      if (text.includes(to)) return text;
      if (text.includes(from)) return text.replace(from, () => to);
      const parts = text.split(fromWhen);
      return parts.length === 2 ? parts.join(toWhen) : text;
    };
    const captions = Object.fromEntries(Object.entries(post.captions).map(([p, text]) => [p, reword(text)]));
    // The program's own alt text is built again, so it stays within ALT_TEXT_MAX (RV120-04); the admin's is reworded.
    const altText = post.altText === null ? undefined : post.altText === buildArchiveAltText(archive, other) ? buildArchiveAltText(archive, on) : reword(post.altText);
    const sameText = (altText === undefined || altText === post.altText) && Object.entries(captions).every(([p, text]) => text === post.captions[p as keyof typeof post.captions]);
    // Redrawn when its day reads otherwise now, or its caption did not say it yet (one made before APR-19).
    const design = designs.of(post.image);
    const redraw = design !== null && (!sameText || archiveWhen(archive, was) !== archiveWhen(archive, on));
    if (!redraw && sameText) return null;
    const text = { captions, ...(altText === undefined ? {} : { altText }) };
    if (!redraw) return text;
    const withStory = post.storyImage !== null;
    const { png, storyPng } = await images(archive, design, on, withStory);
    const { file, story } = freeFiles(archive.date);
    writeFileSync(file, png);
    if (storyPng) writeFileSync(story, storyPng);
    designs.record(file, design, 'archive', false, post.id);
    return { ...text, image: file, ...(storyPng ? { storyImage: story } : {}) };
  }

  return {
    job: {
      name: ARCHIVE_JOB,
      pattern: ARCHIVE_PATTERN,
      run: async () => {
        await check();
      },
    },
    check,
    actions: {
      describe(post) {
        const archive = archiveOf(post);
        const design = designs.of(post.image);
        return archive ? `أرشيف يوم ${longDate(archive.date)} · ${amount(archive.tender_count)} مناقصة${design ? ` · 🎨 ${DESIGN_NAMES[design]}` : ''}` : `بوست الأرشيف ${post.id}`;
      },
      headline(post) {
        const archive = archiveOf(post);
        const design = designs.of(post.image);
        return archive
          ? { title: `أرشيف يوم ${longDate(archive.date)}`, tags: [{ text: 'الأرشيف' }, { text: `${amount(archive.tender_count)} مناقصة` }, ...(design ? [{ text: `🎨 ${DESIGN_NAMES[design]}` }] : [])] }
          : null;
      },
      // The archive post is the day's numbers in the design it took: nothing to swap it for, no other image (ADR-008).
      swap: async () => {
        throw new PostRefused('بوست الأرشيف مينفعش يتبدّل');
      },
      regenerate: async () => {
        throw new PostRefused('بوست الأرشيف تصميمه ثابت، مفيش صورة تانية ليه');
      },
      endMoved,
    },
    stop() {
      stopping.abort();
    },
  };
}

/**
 * The idea's actions by post kind: a post of a kind in `byKind` takes its actions, any other `others` (the day's
 * free and paid posts). An action a kind lacks is refused for it.
 */
export function actionsByKind(byKind: Record<string, IdeaActions>, others: IdeaActions): IdeaActions {
  const of = (post: Post) => byKind[post.kind] ?? others;
  return {
    describe: (post) => of(post).describe?.(post) ?? `بوست ${post.id}`,
    headline: (post) => of(post).headline?.(post) ?? null,
    swap: async (post) => {
      const swap = of(post).swap;
      if (!swap) throw new PostRefused('البوست ده مينفعش يتبدّل');
      return swap.call(of(post), post);
    },
    regenerate: async (post) => {
      const regenerate = of(post).regenerate;
      if (!regenerate) throw new PostRefused('مينفعش تتعمل صورة جديدة للبوست ده');
      return regenerate.call(of(post), post);
    },
    // A kind without it keeps its wording when given another day (ADR-099).
    endMoved: async (post, endsAt) => (await of(post).endMoved?.call(of(post), post, endsAt)) ?? null,
  };
}
