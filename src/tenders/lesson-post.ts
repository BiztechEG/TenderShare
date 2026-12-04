import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.ts';
import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORMS, type Platform } from '../engine/platforms.ts';
import type { IdeaActions } from '../engine/posts/actions.ts';
import { type NewContent, type Post, PostRefused, type Posts } from '../engine/posts/posts.ts';
import type { Job } from '../engine/schedule/scheduler.ts';
import { followLine, longDate } from './content/caption.ts';
import { buildLessonAltText, filledLesson, type Lesson, LESSON_BADGES, LESSONS, lessonCaptions, nextLesson } from './content/lessons.ts';
import { inCairo } from './dates.ts';
import { APPROVAL_CLOSES_BEFORE_MINUTES } from './kinds.ts';
import { lessonHtml, lessonStoryHtml } from './render/lesson.ts';
import { createRenderer, type Renderer, STORY_SIZE } from './render/feed.ts';

export interface LessonPostOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin (the log, and the bot's chats) */
  alert: (message: string) => void;
  dataDir: string;
  rules: Config['education'];
  /** The platforms' links and names for each caption's line asking to follow the others (CNT-11) */
  follow?: Config['follow'];
  /** Called with a new post's ID, so the bot sends it for approval at once */
  onPosted?: (postId: number) => void;
  renderer?: () => Promise<Renderer>;
  library?: readonly Lesson[];
  now?: () => Date;
}

/** What one check came to; only `posted` made a post */
export type LessonCheck =
  | { outcome: 'none' | 'outside' | 'done' | 'restoring' | 'off' | 'missed' | 'empty' | 'failed' }
  | { outcome: 'posted'; postId: number; lesson: string };

export interface LessonPost {
  /** On the hour; a check on another weekday, or before LESSON_FROM, does nothing */
  job: Job;
  /** Makes the week's educational post on its weekday, once (EXT-04) */
  check(): Promise<LessonCheck>;
  /** What the board's and the bot's buttons do on an educational post */
  actions: IdeaActions;
}

export const LESSON_JOB = 'lesson-post';
export const LESSON_PATTERN = '0 * * * *';
export const LESSON_KIND = 'lesson';
/** An educational post's item: its lesson's ID in the library */
export const LESSON_ITEM = 'lesson';
/** The educational post is made from this time on its weekday, with the day's posts, so the admin sees it in the morning */
export const LESSON_FROM = '07:00';

/**
 * The weekly educational post (EXT-04, ADR-057): on EDUCATION_DAY, from 07:00, the next lesson of the fixed library
 * becomes one post on the educational platforms not switched off on the board, due at EDUCATION_TIME and closing for
 * approval 30 minutes before it, as the day's posts do. A week gets one at most: a weekday whose approval has closed
 * with none made is recorded as missed, and the next week takes the same lesson.
 */
export function createLessonPost(options: LessonPostOptions): LessonPost {
  const { db, posts, log, alert, dataDir, rules, onPosted, renderer = createRenderer, library = LESSONS, now = () => new Date() } = options;
  const decided = db.prepare('SELECT 1 FROM lesson_weeks WHERE day = ?');
  const write = db.prepare('INSERT INTO lesson_weeks (day, outcome, lesson, post_id, reason, at) VALUES (@day, @outcome, @lesson, @post_id, @reason, @at)');
  const lastPosted = db.prepare("SELECT lesson, post_id FROM lesson_weeks WHERE outcome = 'posted' ORDER BY day DESC LIMIT 1");
  const two = (n: number) => String(n).padStart(2, '0');
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const closesAt = (() => {
    const m = minutes(rules.time) - APPROVAL_CLOSES_BEFORE_MINUTES;
    return `${two(Math.floor(m / 60))}:${two(m % 60)}`;
  })();
  let alertedDay = '';
  let offDay = '';

  /** The lesson the last educational post shows now, a swap counted (null before the first) */
  const lastLesson = (): string | null => {
    const row = lastPosted.get() as { lesson: string; post_id: number | null } | undefined;
    if (!row) return null;
    const post = row.post_id === null ? null : posts.get(row.post_id);
    return post?.items.find((i) => i.kind === LESSON_ITEM)?.id ?? row.lesson;
  };

  const onPlatforms = (): Platform[] => {
    const switches = posts.platformSwitches();
    return PLATFORMS.filter((p) => rules.platforms.includes(p) && switches[p].on);
  };

  const captionsFor = (lesson: Lesson, platforms: readonly Platform[]) => lessonCaptions(lesson, rules.url, platforms, (p) => followLine(p, options.follow));

  /** The lesson's feed and story images under the day's folder; removed again if `use` throws or returns null */
  async function withImages<T>(day: string, lesson: Lesson, use: (image: string, story: string) => T | null): Promise<T | null> {
    const browser = await renderer();
    let png: Buffer;
    let storyPng: Buffer;
    try {
      ({ png } = await browser.render(lessonHtml(lesson, rules.url)));
      ({ png: storyPng } = await browser.render(lessonStoryHtml(lesson, rules.url), STORY_SIZE));
    } finally {
      await browser.close();
    }
    const dir = path.join(dataDir, 'images', day);
    mkdirSync(dir, { recursive: true });
    let file = path.join(dir, `lesson-${lesson.id}.png`);
    for (let n = 2; existsSync(file); n++) file = path.join(dir, `lesson-${lesson.id}-${n}.png`);
    const story = file.replace(/\.png$/, '-story.png');
    const drop = () => {
      rmSync(file, { force: true });
      rmSync(story, { force: true });
    };
    try {
      writeFileSync(file, png);
      writeFileSync(story, storyPng);
      const result = use(file, story);
      if (result === null) drop();
      return result;
    } catch (err) {
      drop();
      throw err;
    }
  }

  const missed = (day: string, why: string): LessonCheck => {
    write.run({ day, outcome: 'missed', lesson: null, post_id: null, reason: why, at: now().toISOString() });
    log.warn(`No educational post this week: ${why}`);
    return { outcome: 'missed' };
  };

  async function checkOnce(): Promise<LessonCheck> {
    if (rules.platforms.length === 0) return { outcome: 'none' };
    const { day, hour, minute } = inCairo(now());
    const time = `${two(hour)}:${two(minute)}`;
    if (new Date(`${day}T00:00:00Z`).getUTCDay() !== rules.weekday || time < LESSON_FROM) return { outcome: 'outside' };
    if (decided.get(day)) return { outcome: 'done' };
    if (posts.killSwitch().restored !== null) return { outcome: 'restoring' };
    // Its approval has closed: the program was off this morning, or every platform stayed switched off.
    if (time >= closesAt) {
      const why = onPlatforms().length === 0 ? `every educational platform was switched off on the board until ${closesAt}` : `it was not made by ${closesAt}, when its approval closed: the program was stopped, or its checks failed`;
      return missed(day, why);
    }
    const platforms = onPlatforms();
    if (platforms.length === 0) {
      if (offDay !== day) {
        offDay = day;
        log.info(`No educational post yet: every educational platform is switched off on the board; a check before ${closesAt} makes it once one is on`);
      }
      return { outcome: 'off' };
    }
    const next = nextLesson(lastLesson(), rules.dailyCost, new Set(), library);
    if (next === null) return missed(day, 'the library has no lesson to post');
    const lesson = filledLesson(next, rules.dailyCost);
    try {
      const postId = await withImages(day, lesson, (image, story) => {
        // Every platform switched off while it was made: nothing to make it for (RV48-03).
        const on = onPlatforms();
        if (on.length === 0) return null;
        return db.transaction(() => {
          const id = posts.create(
            {
              kind: LESSON_KIND,
              captions: captionsFor(lesson, on),
              image,
              storyImage: story,
              altText: buildLessonAltText(lesson),
              items: [{ kind: LESSON_ITEM, id: lesson.id }],
              targets: on.map((platform) => ({ platform, at: `${day}T${rules.time}` })),
            },
            'idea',
          );
          write.run({ day, outcome: 'posted', lesson: lesson.id, post_id: id, reason: null, at: now().toISOString() });
          return id;
        })();
      });
      if (postId === null) return { outcome: 'off' };
      log.info(`This week's educational post made: post ${postId}, lesson "${lesson.id}"`);
      onPosted?.(postId);
      return { outcome: 'posted', postId, lesson: lesson.id };
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      log.error(`This week's educational post could not be made; trying again within the hour: ${why}`);
      if (alertedDay !== day) {
        alertedDay = day;
        alert(`البوست التعليمي بتاع الأسبوع ده ماتعملش، وهحاول تاني كل ساعة لحد ${closesAt}: ${why}`);
      }
      return { outcome: 'failed' };
    }
  }

  // The job and the start may ask at once: one check at a time, so a week never gets two posts.
  let checking: Promise<LessonCheck> | null = null;
  const check = () => {
    checking ??= checkOnce().finally(() => {
      checking = null;
    });
    return checking;
  };

  const lessonOf = (post: Post): Lesson | null => {
    const id = post.items.find((i) => i.kind === LESSON_ITEM)?.id;
    const lesson = library.find((l) => l.id === id);
    return lesson ? filledLesson(lesson, rules.dailyCost) : null;
  };

  return {
    job: {
      name: LESSON_JOB,
      pattern: LESSON_PATTERN,
      run: async () => {
        await check();
      },
    },
    check,
    actions: {
      describe(post) {
        const lesson = lessonOf(post);
        return lesson ? `بوست تعليمي: ${lesson.title}` : `البوست التعليمي ${post.id}`;
      },
      headline(post) {
        const lesson = lessonOf(post);
        const day = post.targets[0]?.at.slice(0, 10);
        return lesson ? { title: lesson.title, tags: [{ text: 'تعليمي' }, { text: LESSON_BADGES[lesson.topic] }, ...(day ? [{ text: longDate(day) }] : [])] } : null;
      },
      // The next lesson of the library in its place, for the platforms the post still goes to.
      async swap(post): Promise<NewContent | null> {
        const current = post.items.find((i) => i.kind === LESSON_ITEM)?.id ?? null;
        const next = nextLesson(current, rules.dailyCost, new Set(current === null ? [] : [current]), library);
        if (next === null) return null;
        const lesson = filledLesson(next, rules.dailyCost);
        const day = post.targets[0]?.at.slice(0, 10) ?? inCairo(now()).day;
        return withImages(day, lesson, (image, story) => ({
          captions: captionsFor(lesson, [...new Set(post.targets.map((t) => t.platform))]),
          image,
          storyImage: story,
          altText: buildLessonAltText(lesson),
          items: [{ kind: LESSON_ITEM, id: lesson.id }],
        }));
      },
      // A lesson's design is fixed: the swap gives another lesson, there is no other image of the same one.
      regenerate: async () => {
        throw new PostRefused('البوست التعليمي تصميمه ثابت، بدّله بدرس تاني لو عايز');
      },
    },
  };
}
