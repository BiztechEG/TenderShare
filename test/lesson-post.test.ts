import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import { BACKUP_COPY_KEY } from '../src/engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { adminActions } from '../src/engine/posts/actions.ts';
import { createPosts, PostRefused } from '../src/engine/posts/posts.ts';
import { ALT_TEXT_END, WHATSAPP_LINE } from '../src/tenders/content/caption.ts';
import { buildLessonAltText, buildLessonCaption, DAILY_COST_SLOT, filledLesson, type Lesson, LESSON_CTAS, LESSON_QUESTIONS, LESSONS, lessonCaptions, nextLesson, usableLessons } from '../src/tenders/content/lessons.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { createLessonPost, type LessonPostOptions, LESSON_PATTERN } from '../src/tenders/lesson-post.ts';
import { createRenderer, type Renderer, STORY_SIZE, WHATSAPP_NUMBER } from '../src/tenders/render/feed.ts';
import { DESIGNS } from '../src/tenders/render/designs.ts';
import { LESSON_LINKS, lessonHtml, lessonStoryHtml } from '../src/tenders/render/lesson.ts';

/** A Tuesday, EDUCATION_DAY's default */
const DAY = '2026-12-08';
const NEXT_WEEK = '2026-12-15';
const URL = 'https://www.tenderegypt.test/ar/pricing';
const RULES: Config['education'] = { platforms: ['telegram', 'facebook', 'instagram'], weekday: 2, time: '12:00', url: URL, dailyCost: null };

let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function setup(options: { rules?: Partial<Config['education']>; at?: string; fail?: () => boolean } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-lesson-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  let clock = new Date(options.at ?? `${DAY}T07:00`);
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const pages: string[] = [];
  const renderer = async (): Promise<Renderer> => ({
    render: async (html) => {
      if (options.fail?.()) throw new Error('the browser did not open');
      pages.push(html);
      return { png: Buffer.from('lesson png'), titleLines: 1 };
    },
    close: async () => {},
  });
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const alerts: string[] = [];
  const offered: number[] = [];
  const lessons = createLessonPost({
    db,
    posts,
    log,
    alert: (m) => alerts.push(m),
    onPosted: (id) => offered.push(id),
    dataDir,
    rules: { ...RULES, ...options.rules },
    renderer,
    now: () => clock,
  });
  const made = (rules: Partial<Config['education']>, more: Partial<LessonPostOptions> = {}) =>
    createLessonPost({ db, posts, log, alert: (m) => alerts.push(m), dataDir, rules: { ...RULES, ...rules }, renderer, now: () => clock, ...more });
  return {
    db,
    dataDir,
    posts,
    lessons,
    /** Another job on the same database, as after a restart with other settings */
    made,
    pages,
    logged,
    alerts,
    offered,
    rows: () => db.prepare('SELECT day, outcome, lesson, post_id, reason FROM lesson_weeks ORDER BY day').all(),
    at: (time: string) => {
      clock = new Date(time);
    },
  };
}

describe('EXT-04 the lesson library (ADR-057)', () => {
  const texts = (l: Lesson) => [l.title, l.intro, ...l.points];

  it('EXT-04: has tips and subscription lessons, each ID stable-looking and used once', () => {
    const ids = LESSONS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(LESSONS.filter((l) => l.topic === 'tip').length).toBeGreaterThan(0);
    expect(LESSONS.filter((l) => l.topic === 'subscription').length).toBeGreaterThan(0);
  });

  it('EXT-04: no lesson has a number of its own (no price); the cost a day only through its slot', () => {
    for (const lesson of LESSONS) for (const text of texts(lesson)) expect(text.replaceAll(DAILY_COST_SLOT, ''), lesson.id).not.toMatch(/[0-9٠-٩]/);
    expect(LESSONS.filter((l) => texts(l).some((t) => t.includes(DAILY_COST_SLOT))).map((l) => l.id)).toEqual(['daily-cost']);
  });

  it('EXT-04: leaves out the lesson with the cost a day while EDUCATION_DAILY_COST is empty, and fills it in once set', () => {
    expect(usableLessons(null).map((l) => l.id)).not.toContain('daily-cost');
    expect(usableLessons(9)).toHaveLength(LESSONS.length);
    const filled = filledLesson(LESSONS.find((l) => l.id === 'daily-cost')!, 9);
    expect(filled.title).toBe('بأقل من 9 جنيه في اليوم');
    expect(texts(filled).join(' ')).not.toContain(DAILY_COST_SLOT);
  });

  it('EXT-04: the next lesson follows the library order, from the first again after the last', () => {
    expect(nextLesson(null, 9)!.id).toBe(LESSONS[0]!.id);
    expect(nextLesson(LESSONS[0]!.id, 9)!.id).toBe(LESSONS[1]!.id);
    expect(nextLesson(LESSONS.at(-1)!.id, 9)!.id).toBe(LESSONS[0]!.id);
    // A lesson no longer in the library starts it again.
    expect(nextLesson('gone', 9)!.id).toBe(LESSONS[0]!.id);
  });

  it('EXT-04: a lesson left out does not restart the order, and a skipped one is passed', () => {
    const before = LESSONS[LESSONS.findIndex((l) => l.id === 'daily-cost') - 1]!.id;
    const after = LESSONS[LESSONS.findIndex((l) => l.id === 'daily-cost') + 1]!.id;
    expect(nextLesson(before, null)!.id).toBe(after);
    expect(nextLesson(before, 9)!.id).toBe('daily-cost');
    expect(nextLesson(null, 9, new Set([LESSONS[0]!.id]))!.id).toBe(LESSONS[1]!.id);
    expect(nextLesson(null, 9, new Set(LESSONS.map((l) => l.id)))).toBeNull();
  });

  it('EXT-04 CNT-15: the caption is the title, the sentence, the points, the call and the link; the question where comments are taken, hashtags on the feed and WhatsApp', () => {
    const tip = LESSONS.find((l) => l.topic === 'tip')!;
    const caption = buildLessonCaption(tip, URL, 'تابعنا على فيسبوك');
    const before = [`💡 ${tip.title}`, tip.intro, ...tip.points.map((p) => `✅ ${p}`)];
    const after = [LESSON_CTAS.tip, URL, WHATSAPP_LINE, 'تابعنا على فيسبوك'];
    const hashtags = '#مناقصات_مصر #نصائح_المناقصات #مناقصات';
    expect(caption.telegram).toBe([...before, ...after].join('\n'));
    expect(caption.feed).toBe([...before, LESSON_QUESTIONS.tip, ...after, hashtags].join('\n'));
    expect(caption.whatsapp).toBe([...before, ...after, hashtags].join('\n'));
    const benefit = LESSONS.find((l) => l.topic === 'subscription')!;
    const all = lessonCaptions(benefit, URL, ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], () => null);
    expect(all.telegram!.split('\n')[0]).toBe(`⭐ ${benefit.title}`);
    expect(all.telegram).not.toContain('#');
    expect(all.instagram).toContain(LESSON_CTAS.subscription);
    expect(all.instagram!.split('\n').at(-1)).toBe('#مناقصات_مصر #اشتراك_مناقصات_مصر #مناقصات');
    // RV63-05: the question on the three platforms that take comments, not on Telegram or WhatsApp.
    for (const p of ['facebook', 'instagram', 'linkedin'] as const) expect(all[p]).toContain(LESSON_QUESTIONS.subscription);
    for (const p of ['telegram', 'whatsapp'] as const) expect(all[p]).not.toContain(LESSON_QUESTIONS.subscription);
  });

  it('CNT-15: no lesson of the library says "مشترك" in its caption or its image (ADR-058, RV63-06)', () => {
    for (const lesson of LESSONS.map((l) => filledLesson(l, 1000))) {
      const captions = lessonCaptions(lesson, URL, ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], () => null);
      for (const text of [...Object.values(captions), ...DESIGNS.flatMap((d) => [lessonHtml(lesson, URL, d), lessonStoryHtml(lesson, URL, d)])]) expect(text, lesson.id).not.toMatch(/مشترك/);
    }
  });

  it('EXT-04 CNT-14: the alt text is the title and the points, within 400 characters, ending with the brand', () => {
    for (const lesson of LESSONS) {
      const alt = buildLessonAltText(filledLesson(lesson, 1000));
      expect(alt.length, lesson.id).toBeLessThanOrEqual(400);
      expect(alt.endsWith(ALT_TEXT_END)).toBe(true);
      for (const point of lesson.points) expect(alt).toContain(point);
    }
  });
});

describe('EXT-04 CNT-15 the lesson design', () => {
  it.each(DESIGNS)('EXT-04 CNT-15 design %s: shows the badge, the title, the three points, the line to the site and its host; no WhatsApp number', (design) => {
    const lesson = { ...LESSONS[0]!, points: ['<b>{{title}}</b>', 'ب', 'ج'] as const };
    for (const html of [lessonHtml(lesson, URL, design), lessonStoryHtml(lesson, URL, design)]) {
      expect(html).toContain('نصيحة');
      expect(html).toContain(lesson.title);
      expect(html).toContain('&#60;b&#62;{{title}}&#60;/b&#62;');
      expect(html).toContain(LESSON_LINKS.tip);
      expect(html).not.toContain('👇');
      expect(html).toContain('www.tenderegypt.test');
      expect(html).not.toContain('/ar/pricing');
      // The WhatsApp number is in the caption only (CNT-15).
      expect(html).not.toContain(WHATSAPP_NUMBER);
    }
  });

  describe('rendered', () => {
    let renderer: Renderer;
    beforeAll(async () => {
      renderer = await createRenderer();
    }, 60_000);
    afterAll(async () => {
      await renderer?.close();
    });

    // The renderer refuses a page whose text does not fit (RenderError), so a PNG means the lesson fitted.
    it.each(DESIGNS)('EXT-04 CNT-15 design %s: every lesson of the library fits its post and its story', async (design) => {
      for (const lesson of LESSONS.map((l) => filledLesson(l, 1000))) {
        const { png } = await renderer.render(lessonHtml(lesson, URL, design));
        expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }, lesson.id).toEqual({ width: 1080, height: 1350 });
        const { png: story } = await renderer.render(lessonStoryHtml(lesson, URL, design), STORY_SIZE);
        expect({ width: story.readUInt32BE(16), height: story.readUInt32BE(20) }, lesson.id).toEqual(STORY_SIZE);
      }
    }, 120_000);
  });
});

describe('EXT-04 the weekly educational post (ADR-057)', () => {
  it('EXT-04: checks on the hour, and does nothing on another day, before 07:00 or with no platforms', async () => {
    expect(LESSON_PATTERN).toBe('0 * * * *');
    const { lessons, at, rows } = setup({ at: '2026-12-07T10:00' });
    expect(await lessons.check()).toEqual({ outcome: 'outside' });
    at(`${DAY}T06:59`);
    expect(await lessons.check()).toEqual({ outcome: 'outside' });
    expect(rows()).toEqual([]);
    expect(await setup({ rules: { platforms: [] } }).lessons.check()).toEqual({ outcome: 'none' });
  });

  it('EXT-04: makes one post on its weekday from 07:00, due at EDUCATION_TIME, with its story, sent for approval', async () => {
    const { lessons, posts, dataDir, offered, rows, pages } = setup();
    const first = LESSONS[0]!;
    expect(await lessons.check()).toEqual({ outcome: 'posted', postId: 1, lesson: first.id });
    const post = posts.get(1)!;
    expect(post.kind).toBe('lesson');
    expect(post.items).toEqual([{ kind: 'lesson', id: first.id }]);
    expect(post.image).toBe(path.join(dataDir, 'images', DAY, `lesson-${first.id}.png`));
    expect(post.storyImage).toBe(path.join(dataDir, 'images', DAY, `lesson-${first.id}-story.png`));
    expect(existsSync(post.image) && existsSync(post.storyImage!)).toBe(true);
    expect(post.altText).toBe(buildLessonAltText(first));
    expect(post.captions).toEqual(lessonCaptions(first, URL, ['telegram', 'facebook', 'instagram'], () => null));
    expect(post.targets.filter((t) => t.format === 'feed').map((t) => [t.platform, t.at])).toEqual([
      ['telegram', `${DAY}T12:00`],
      ['facebook', `${DAY}T12:00`],
      ['instagram', `${DAY}T12:00`],
    ]);
    expect(post.targets.filter((t) => t.format === 'story').map((t) => t.platform)).toEqual(['facebook', 'instagram']);
    expect(pages).toHaveLength(2);
    expect(offered).toEqual([1]);
    expect(rows()).toEqual([{ day: DAY, outcome: 'posted', lesson: first.id, post_id: 1, reason: null }]);
    // Once a week: later checks that day make nothing.
    expect(await lessons.check()).toEqual({ outcome: 'done' });
    expect(posts.list()).toHaveLength(1);
  });

  it('EXT-04: the next week takes the next lesson, counting a swap the admin made', async () => {
    const { lessons, posts, at } = setup();
    await lessons.check();
    expect(await adminActions(posts, lessons.actions, 'board').swap(1, 1)).toBe('البوست 1 اتبدّل');
    const swapped = posts.get(1)!;
    expect(swapped.items).toEqual([{ kind: 'lesson', id: LESSONS[1]!.id }]);
    expect(swapped.captions.telegram!.split('\n')[0]).toContain(LESSONS[1]!.title);
    expect(swapped.altText).toBe(buildLessonAltText(LESSONS[1]!));
    at(`${NEXT_WEEK}T07:00`);
    expect(await lessons.check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[2]!.id });
  });

  it('EXT-04: makes it only for the platforms switched on, and none while all are off', async () => {
    const { lessons, posts } = setup();
    posts.setPlatformSwitch('facebook', false);
    for (const p of ['telegram', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    expect(await lessons.check()).toEqual({ outcome: 'off' });
    posts.setPlatformSwitch('instagram', true);
    expect(await lessons.check()).toMatchObject({ outcome: 'posted' });
    expect(Object.keys(posts.get(1)!.captions)).toEqual(['instagram']);
  });

  it('EXT-04: a weekday whose approval closed with no post is missed, and the next week takes the same lesson', async () => {
    const { lessons, at, rows, logged } = setup({ at: `${DAY}T11:59` });
    expect(await lessons.check()).toEqual({ outcome: 'missed' });
    expect(rows()).toEqual([{ day: DAY, outcome: 'missed', lesson: null, post_id: null, reason: expect.stringContaining('when its approval closed') }]);
    expect(logged.at(-1)).toMatch(/^No educational post for 2026-12-08: it was not made by 11:59/);
    expect(await lessons.check()).toEqual({ outcome: 'done' });
    at(`${NEXT_WEEK}T08:00`);
    expect(await lessons.check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[0]!.id });
  });

  it('EXT-04: says why when every platform stayed off until its approval closed', async () => {
    const { lessons, posts, at, rows } = setup();
    for (const p of ['telegram', 'facebook', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    expect(await lessons.check()).toEqual({ outcome: 'off' });
    at(`${DAY}T11:59`);
    expect(await lessons.check()).toEqual({ outcome: 'missed' });
    expect(rows()).toMatchObject([{ reason: 'every educational platform was switched off on the board until 11:59' }]);
  });

  it('EXT-04: a failed render alerts the admin once a day, leaves no image, and is tried again at the next check', async () => {
    let fail = true;
    const { lessons, at, alerts, rows, dataDir, posts } = setup({ fail: () => fail });
    expect(await lessons.check()).toEqual({ outcome: 'failed' });
    at(`${DAY}T08:00`);
    expect(await lessons.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toEqual(['البوست التعليمي بتاع الأسبوع ده ماتعملش، وهحاول تاني كل ساعة لحد 11:59: the browser did not open']);
    expect(rows()).toEqual([]);
    expect(existsSync(path.join(dataDir, 'images', DAY)) ? readdirSync(path.join(dataDir, 'images', DAY)) : []).toEqual([]);
    fail = false;
    at(`${DAY}T09:00`);
    expect(await lessons.check()).toMatchObject({ outcome: 'posted' });
    expect(posts.list()).toHaveLength(1);
  });

  it('EXT-04: makes nothing on a restored copy until the restore page is done', async () => {
    const { db, lessons, posts } = setup();
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-12-08T05:00:00.000Z', 'a');
    expect(await lessons.check()).toEqual({ outcome: 'restoring' });
    posts.finishRestore();
    expect(await lessons.check()).toMatchObject({ outcome: 'posted' });
  });

  it('EXT-04: two checks at once make one post', async () => {
    const { lessons, posts } = setup();
    const [a, b] = await Promise.all([lessons.check(), lessons.check()]);
    expect(a).toEqual(b);
    expect(posts.list()).toHaveLength(1);
  });

  it('EXT-04 RV64-01: a lesson post recorded on the restore page is the week\'s, and the next week follows its lesson', async () => {
    const { db, lessons, posts, at, rows } = setup({ at: `${DAY}T12:30` });
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-12-08T05:00:00.000Z', 'a');
    expect(await lessons.check()).toEqual({ outcome: 'restoring' });
    posts.recordRestored({ platform: 'telegram', at: `${DAY}T12:00`, link: 'https://t.me/c/lesson', items: [{ kind: 'lesson', id: LESSONS[3]!.id }] });
    posts.finishRestore();
    expect(await lessons.check()).toEqual({ outcome: 'done' });
    expect(rows()).toEqual([]);
    at(`${NEXT_WEEK}T07:00`);
    expect(await lessons.check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[4]!.id });
  });

  it('EXT-04 RV64-01: the next lesson follows the latest of a made post and a recorded one', async () => {
    const { db, lessons, posts, at } = setup();
    await lessons.check();
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-12-15T05:00:00.000Z', 'a');
    at(`${NEXT_WEEK}T13:00`);
    posts.recordRestored({ platform: 'facebook', at: `${NEXT_WEEK}T12:00`, link: 'https://facebook.com/p/lesson', items: [{ kind: 'lesson', id: LESSONS[5]!.id }] });
    posts.finishRestore();
    expect(await lessons.check()).toEqual({ outcome: 'done' });
    at('2026-12-22T07:00');
    expect(await lessons.check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[6]!.id });
  });

  it('CNT-20: with the page listing every platform, the lesson caption takes that one link but on Instagram', async () => {
    const { made, posts } = setup();
    const follow: Config['follow'] = {
      telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
      facebook: { url: null, name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
      hub: 'https://linktr.ee/tenderegypt',
    };
    expect(await made({}, { follow }).check()).toMatchObject({ outcome: 'posted' });
    const { captions } = posts.get(1)!;
    expect(captions.telegram!.split('\n')).toContain('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
    expect(captions.facebook!.split('\n')).toContain('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
    expect(captions.instagram!.split('\n')).toContain('تابعنا كمان على: تليجرام @TenderEgyptEG');
    expect(captions.instagram!).not.toContain('linktr.ee');
  });

  it('EXT-04 RV64-02: a week keeps one post when EDUCATION_DAY changes after it went out', async () => {
    const { lessons, made, posts, at } = setup();
    expect(await lessons.check()).toMatchObject({ outcome: 'posted' });
    // Thursday of the same week (Sunday to Saturday), the job made again with the new weekday
    at('2026-12-10T07:00');
    expect(await made({ weekday: 4 }).check()).toEqual({ outcome: 'done' });
    expect(posts.list()).toHaveLength(1);
    at('2026-12-17T07:00');
    expect(await made({ weekday: 4 }).check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[1]!.id });
  });

  it('EXT-04 RV64-03: a weekday the program was stopped all day is recorded missed at the next check', async () => {
    const { lessons, at, rows } = setup();
    await lessons.check();
    at('2026-12-16T10:00');
    expect(await lessons.check()).toEqual({ outcome: 'outside' });
    expect(rows()).toEqual([
      { day: DAY, outcome: 'posted', lesson: LESSONS[0]!.id, post_id: 1, reason: null },
      { day: NEXT_WEEK, outcome: 'missed', lesson: null, post_id: null, reason: expect.stringContaining('no check ran on its weekday') },
    ]);
    at('2026-12-22T07:00');
    expect(await lessons.check()).toMatchObject({ outcome: 'posted', lesson: LESSONS[1]!.id });
  });

  it('EXT-04 RV64-03: records each missed week after a longer stop, and nothing before the first post', async () => {
    const { lessons, at, rows } = setup({ at: '2026-12-02T10:00' });
    expect(await lessons.check()).toEqual({ outcome: 'outside' });
    expect(rows()).toEqual([]);
    at(`${DAY}T07:00`);
    await lessons.check();
    at('2026-12-30T09:00');
    expect(await lessons.check()).toEqual({ outcome: 'outside' });
    expect((rows() as { day: string; outcome: string }[]).map((r) => [r.day, r.outcome])).toEqual([
      [DAY, 'posted'],
      [NEXT_WEEK, 'missed'],
      ['2026-12-22', 'missed'],
      ['2026-12-29', 'missed'],
    ]);
  });

  it('EXT-04: names the post on the board and in the bot, and refuses a new design', async () => {
    const { lessons, posts } = setup();
    await lessons.check();
    const post = posts.get(1)!;
    // With the design it took (CNT-15).
    expect(lessons.actions.describe!(post)).toBe(`بوست تعليمي: ${LESSONS[0]!.title} · 🎨 تصميم A`);
    expect(lessons.actions.headline!(post)).toEqual({ title: LESSONS[0]!.title, tags: [{ text: 'تعليمي' }, { text: 'نصيحة' }, { text: 'الثلاثاء 8 ديسمبر 2026' }, { text: '🎨 تصميم A' }] });
    await expect(adminActions(posts, lessons.actions, 'board').regenerate(1, 1)).rejects.toThrow(PostRefused);
    await expect(adminActions(posts, lessons.actions, 'board').regenerate(1, 1)).rejects.toThrow('البوست التعليمي تصميمه ثابت');
    expect(posts.get(1)!.revision).toBe(1);
  });
});
