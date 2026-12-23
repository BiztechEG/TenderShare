import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import { BACKUP_COPY_KEY } from '../src/engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { adminActions } from '../src/engine/posts/actions.ts';
import { createPosts, type Post, PostRefused, type Posts, type ReadyPost } from '../src/engine/posts/posts.ts';
import { actionsByKind, ARCHIVE_PATTERN, createArchivePost } from '../src/tenders/archive-post.ts';
import { ALT_TEXT_MAX, ARCHIVE_CTA, ARCHIVE_QUESTION, archiveWhen, buildArchiveAltText, buildArchiveCaption, captionFor, dayAndMonth, followLine, opportunities, otherSectors, trackedUrl, WHATSAPP_LINE } from '../src/tenders/content/caption.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { archiveHtml, archiveStoryHtml, archiveText } from '../src/tenders/render/archive.ts';
import { createDesigns, DESIGNS } from '../src/tenders/render/designs.ts';
import { createRenderer, type Renderer, STORY_SIZE, WHATSAPP_NUMBER } from '../src/tenders/render/feed.ts';
import type { Archive } from '../src/tenders/site/contract.ts';

const DAY = '2026-11-26';
const SECRET = 'archive-secret-123';
const RULES: Config['archive'] = { platforms: ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], from: '08:00', minTenders: 50 };
/** DAY is a Thursday: the next day is a Friday, then a Saturday */
const NEXT = '2026-11-27';
const SAT = '2026-11-28';
/** The days before DAY a test takes as decided already, unless it says otherwise */
const BEFORE = ['2026-11-24', '2026-11-25'];

/** A day's archive as the endpoint sends it; odd numbers so that a number typed anywhere would show */
const ARCHIVE: Archive = {
  date: DAY,
  tender_count: 1237,
  sectors: [
    { name: 'المقاولات', count: 412 },
    { name: 'إدارة المرافق', count: 203 },
    { name: 'أجهزة طبية', count: 97 },
    { name: 'كتب وأدوات مكتبية', count: 41 },
    { name: 'سيارات', count: 9 },
  ],
  sector_count: 21,
  public_url: `https://www.tenderegypt.test/s/a/${DAY}`,
};
/** The archive caption a platform's post carries: the short link with its platform (EXT-05, ADR-065); out on `day` */
const on = (platform: Platform, follow: string | null = null, day = DAY) => buildArchiveCaption({ ...ARCHIVE, public_url: trackedUrl(ARCHIVE.public_url, platform) }, follow, day);
/** What the archive post says of its day when it goes out after it (APR-19) */
const LATE = 'يوم الخميس 26 نوفمبر';
/** The same on the image: one piece, so a line breaks before it, never inside it */
const LATE_IMAGE = LATE.replaceAll(' ', '\u00A0');
/** Another day's archive: the site answers only with the day asked */
const archiveOf = (day: string): Archive => ({ ...ARCHIVE, date: day, public_url: `https://www.tenderegypt.test/s/a/${day}` });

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

/** What the fake site answers: an archive, a status with no archive, a thrown network error, or a whole response */
type Answer = Archive | number | Error | Response;

function setup(options: { answers?: Answer[]; rules?: Config['archive']; follow?: Config['follow']; at?: string; history?: string[]; render?: Renderer['render']; wrapPosts?: (posts: Posts) => Posts } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-archive-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  // Days decided before the test, so a check does not ask for them (CNT-21: yesterday's archive is still asked for).
  const before = db.prepare("INSERT INTO archives (day, outcome, tender_count, record, post_id, reason, at) VALUES (?, 'missing', NULL, NULL, NULL, 'before the test', ?)");
  for (const day of options.history ?? BEFORE) before.run(day, `${day}T12:00:00.000Z`);

  let clock = new Date(`${DAY}T${options.at ?? '08:00'}`);
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const answers = [...(options.answers ?? [ARCHIVE])];
  const requests: { url: string; auth: string | null }[] = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    requests.push({ url, auth: new Headers(init.headers).get('Authorization') });
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer instanceof Error) throw answer;
    if (answer instanceof Response) return answer.clone();
    if (typeof answer === 'number') return new Response(JSON.stringify({ message: 'no' }), { status: answer });
    return new Response(JSON.stringify({ data: answer, meta: { system: 'legacy', generated_at: `${DAY}T10:30:00+02:00` } }), { status: 200 });
  };
  const pages: string[] = [];
  const renderer = async (): Promise<Renderer> => ({
    render: async (html) => {
      pages.push(html);
      return options.render ? options.render(html) : { png: Buffer.from('archive png'), titleLines: 1 };
    },
    close: async () => {},
  });
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const alerts: string[] = [];
  const offered: number[] = [];
  const make = (on: Db) =>
    createArchivePost({
      db: on,
      posts: on === db ? (options.wrapPosts?.(posts) ?? posts) : createPosts(on, { kinds: TENDER_KINDS, now: () => clock }),
      log,
      alert: (m) => alerts.push(m),
      onPosted: (id) => offered.push(id),
      dataDir,
      siteApiUrl: 'https://site.test',
      secret: SECRET,
      rules: options.rules ?? RULES,
      ...(options.follow ? { follow: options.follow } : {}),
      renderer,
      fetchFn,
      now: () => clock,
    });
  const archive = make(db);
  return {
    db,
    dataDir,
    posts,
    archive,
    requests,
    pages,
    logged,
    alerts,
    offered,
    rows: (day = DAY) => db.prepare('SELECT day, outcome, tender_count, post_id, reason FROM archives WHERE day = ?').all(day),
    restart: () => {
      const again = openDatabase(dataDir);
      cleanup.push(() => again.close());
      return make(again);
    },
    at: (time: string, day = DAY) => {
      clock = new Date(`${day}T${time}`);
    },
  };
}

describe('ENV-06 the archive on a restored copy', () => {
  const asCopy = (db: Db) => db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-11-26T07:00:00.000Z', 'a');

  it('makes nothing and asks nothing until the restore page is done, then makes it (RV26-01)', async () => {
    const { db, archive, posts, requests } = setup({ at: '10:17' });
    asCopy(db);
    expect(await archive.check()).toEqual({ outcome: 'restoring' });
    expect(requests).toEqual([]);
    posts.finishRestore();
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
  });

  it("takes a day's archive recorded on the restore page as done, so it is not made again (RV26-03)", async () => {
    const { db, archive, posts, requests } = setup({ at: '10:17' });
    asCopy(db);
    posts.recordRestored({ platform: 'telegram', at: `${DAY}T10:00`, link: 'https://t.me/c/archive', items: [{ kind: 'archive_day', id: DAY }] });
    posts.finishRestore();
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(requests).toEqual([]);
  });
});

describe('CNT-08 CNT-15 the archive caption (ADR-025, ADR-058)', () => {
  it('is the list: the count as opportunities, the date, the top 3 sectors, a count of the rest, a question and the link', () => {
    const caption = buildArchiveCaption(ARCHIVE);
    const before = ['📋 1,237 فرصة جديدة النهارده', '📅 الخميس 26 نوفمبر 2026', 'أكتر القطاعات:', '• المقاولات: 412', '• إدارة المرافق: 203', '• أجهزة طبية: 97', '• و18 قطاع تاني'];
    const after = [ARCHIVE_CTA, ARCHIVE.public_url, WHATSAPP_LINE];
    const hashtags = '#مناقصات_مصر #أرشيف_المناقصات #مناقصات';
    expect(caption.telegram).toBe([...before, ...after].join('\n'));
    expect(caption.feed).toBe([...before, ARCHIVE_QUESTION, ...after, hashtags].join('\n'));
    // WhatsApp channels take no comments: no question there.
    expect(caption.whatsapp).toBe([...before, ...after, hashtags].join('\n'));
    expect(captionFor(caption, 'whatsapp')).toBe(caption.whatsapp);
    expect(captionFor(caption, 'linkedin')).toBe(caption.feed);
    // Only the top 3 by name: the others are counted, never named; no "مناقصة" and no "أرشيف اليوم جاهز".
    expect(caption.feed).not.toContain('كتب وأدوات مكتبية');
    expect(caption.feed).not.toMatch(/مناقصة|جاهز/);
    expect(ARCHIVE_CTA).toBe('القائمة كاملة متاحة دلوقتي على موقعنا 👇');
  });

  it('APR-19 says its day by name when it goes out after it, in the caption and the alt text', () => {
    expect(dayAndMonth(DAY)).toBe('الخميس 26 نوفمبر');
    expect([archiveWhen(ARCHIVE), archiveWhen(ARCHIVE, DAY), archiveWhen(ARCHIVE, NEXT), archiveWhen(ARCHIVE, '2026-12-03')]).toEqual(['النهارده', 'النهارده', LATE, LATE]);
    const late = buildArchiveCaption(ARCHIVE, null, SAT);
    expect(late.telegram.split('\n').slice(0, 2)).toEqual([`📋 1,237 فرصة جديدة ${LATE}`, '📅 الخميس 26 نوفمبر 2026']);
    expect(late.feed).toBe(buildArchiveCaption(ARCHIVE).feed.replace('النهارده', LATE));
    expect(buildArchiveCaption(ARCHIVE, null, DAY)).toEqual(buildArchiveCaption(ARCHIVE));
    expect(buildArchiveAltText(ARCHIVE, NEXT)).toBe(buildArchiveAltText(ARCHIVE).replace('النهارده', LATE));
    expect(buildArchiveAltText(ARCHIVE)).toContain('1,237 فرصة جديدة النهارده');
  });

  it('leaves the sectors out, with their heading, when the answer has none', () => {
    const caption = buildArchiveCaption({ ...ARCHIVE, sectors: [], sector_count: 0 });
    expect(caption.telegram.split('\n')).toEqual(['📋 1,237 فرصة جديدة النهارده', '📅 الخميس 26 نوفمبر 2026', ARCHIVE_CTA, ARCHIVE.public_url, WHATSAPP_LINE]);
  });

  it.each([
    [1, 'فرصة جديدة'],
    [2, 'فرصتين جداد'],
    [3, 'فرص جديدة'],
    [10, 'فرص جديدة'],
    [11, 'فرصة جديدة'],
    [1237, 'فرصة جديدة'],
  ])('CNT-15 says %i as "%s"', (count, words) => {
    expect(opportunities(count)).toBe(words);
  });

  it.each([
    [0, null],
    [-2, null],
    [1, 'وقطاع تاني'],
    [2, 'وقطاعين كمان'],
    [5, 'و5 قطاعات تانية'],
    [18, 'و18 قطاع تاني'],
  ])('CNT-15 counts %i sectors after the top ones as %s', (count, words) => {
    expect(otherSectors(count)).toBe(words);
  });

  it.each([
    [21, '• و18 قطاع تاني'],
    [6, '• و3 قطاعات تانية'],
    [5, '• وقطاعين كمان'],
    [4, '• وقطاع تاني'],
  ])('SRC-09 counts the rest from the day\'s %i sectors, not from the 5 sent', (count, line) => {
    expect(buildArchiveCaption({ ...ARCHIVE, sector_count: count }).telegram.split('\n')[6]).toBe(line);
  });

  it('SRC-09 says nothing of the rest when the day has 3 sectors or fewer', () => {
    const three = { ...ARCHIVE, sectors: ARCHIVE.sectors.slice(0, 3), sector_count: 3 };
    expect(buildArchiveCaption(three).telegram.split('\n').slice(3, 7)).toEqual(['• المقاولات: 412', '• إدارة المرافق: 203', '• أجهزة طبية: 97', ARCHIVE_CTA]);
    const two = { ...ARCHIVE, sectors: ARCHIVE.sectors.slice(0, 2), sector_count: 2 };
    expect(buildArchiveCaption(two).telegram).not.toMatch(/قطاع (تاني|كمان)|قطاعات تانية/);
  });
});

describe('CNT-08 CNT-15 the archive design', () => {
  it('shows only the endpoint values: the date, the count, the top 3 sectors by name, a count of the rest, and the site', () => {
    expect(archiveText(ARCHIVE)).toEqual({
      date: 'الخميس 26 نوفمبر 2026',
      count: '1,237',
      label: 'فرصة جديدة النهارده',
      sectors: ['المقاولات', 'إدارة المرافق', 'أجهزة طبية'],
      more: 'و18 قطاع تاني',
      site: 'www.tenderegypt.test',
    });
  });

  it.each(DESIGNS)('design %s, post and story: every number from the endpoint, no other sector named, no WhatsApp number', (design) => {
    for (const html of [archiveHtml(ARCHIVE, design), archiveStoryHtml(ARCHIVE, design)]) {
      for (const value of ['الخميس 26 نوفمبر 2026', '1,237', 'فرصة جديدة النهارده', 'المقاولات', 'و18 قطاع تاني', 'www.tenderegypt.test']) expect(html).toContain(value);
      expect(html).not.toContain('كتب وأدوات مكتبية');
      const shown = html
        .replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>|<[^>]+>/g, ' ')
        .match(/[\d,]+/g)!
        .filter((n) => /\d/.test(n));
      expect(new Set(shown)).toEqual(new Set(['26', '2026', '1,237', '18']));
      expect(html).not.toContain(WHATSAPP_NUMBER);
      expect(html).not.toMatch(/مناقصة|جاهز/);
    }
  });

  it.each(DESIGNS)('APR-19 design %s, post and story: out after its day, it says the day by name, every number still the endpoint\'s', (design) => {
    expect(archiveText(ARCHIVE, NEXT).label).toBe(`فرصة جديدة ${LATE}`);
    for (const html of [archiveHtml(ARCHIVE, design, NEXT), archiveStoryHtml(ARCHIVE, design, NEXT)]) {
      expect(html).toContain(`فرصة جديدة ${LATE_IMAGE}`);
      expect(html).not.toContain('النهارده');
      const shown = html
        .replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>|<[^>]+>/g, ' ')
        .match(/[\d,]+/g)!
        .filter((n) => /\d/.test(n));
      expect(new Set(shown)).toEqual(new Set(['26', '2026', '1,237', '18']));
    }
  });

  it('SRC-09 counts the rest from the day\'s sectors, and shows none at 3 or fewer', () => {
    expect(archiveText({ ...ARCHIVE, sector_count: 4 }).more).toBe('وقطاع تاني');
    expect(archiveText({ ...ARCHIVE, sectors: ARCHIVE.sectors.slice(0, 3), sector_count: 3 }).more).toBeNull();
    expect(archiveText({ ...ARCHIVE, sectors: [], sector_count: 0 }).more).toBeNull();
  });

  it("escapes a sector's name, and reads braces in it as text, not as a slot", () => {
    const html = archiveHtml({ ...ARCHIVE, sectors: [{ name: '<b>{{date}}</b>', count: 5 }] }, 'a');
    expect(html).toContain('&#60;b&#62;{{date}}&#60;/b&#62;');
  });

  describe('rendered', () => {
    let renderer: Renderer;
    beforeAll(async () => {
      renderer = await createRenderer();
    }, 60_000);
    afterAll(async () => {
      await renderer?.close();
    });

    const LONG_NAME = 'توريد وتركيب وصيانة أجهزة ومعدات التكييف والتبريد المركزي للمباني الحكومية والمستشفيات';
    const long = { ...ARCHIVE, sectors: [{ name: LONG_NAME, count: 412 }, ...ARCHIVE.sectors.slice(1)] };
    const word = { ...ARCHIVE, sectors: [{ name: 'م'.repeat(120), count: 412 }, ...ARCHIVE.sectors.slice(1)] };
    const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

    // The renderer refuses a post whose text does not fit (RenderError), so a PNG means every name was fitted.
    it.each(DESIGNS)('design %s: a whole post and story, a long sector name and a one-word one fitted rather than refused (RV22-03, EXT-01)', async (design) => {
      for (const archive of [ARCHIVE, long, word, { ...ARCHIVE, sectors: [], sector_count: 0 }]) {
        expect(size((await renderer.render(archiveHtml(archive, design))).png)).toEqual({ width: 1080, height: 1350 });
        expect(size((await renderer.render(archiveStoryHtml(archive, design), STORY_SIZE)).png)).toEqual(STORY_SIZE);
      }
    }, 60_000);

    // The longest day name: a Wednesday in September (APR-19).
    it.each(DESIGNS)('APR-19 design %s: out after its day, the day by name fits the post and the story', async (design) => {
      const wide = { ...long, date: '2026-09-30', tender_count: 2 };
      for (const archive of [{ ...ARCHIVE, tender_count: 2 }, wide]) {
        expect(size((await renderer.render(archiveHtml(archive, design, '2026-12-31'))).png)).toEqual({ width: 1080, height: 1350 });
        expect(size((await renderer.render(archiveStoryHtml(archive, design, '2026-12-31'), STORY_SIZE)).png)).toEqual(STORY_SIZE);
      }
    }, 60_000);
  });
});

describe('CNT-08 asking for the archive', () => {
  it('CNT-21 asks every hour from ARCHIVE_FROM to the end of the day, and never gives up the day itself', async () => {
    const { archive, requests, at, rows, alerts } = setup({ answers: [404], at: '07:59' });
    expect(ARCHIVE_PATTERN).toBe('0 * * * *');
    expect(await archive.check()).toEqual({ outcome: 'outside' });
    expect(requests).toEqual([]);
    for (const time of ['08:00', '15:00', '16:00', '23:00']) {
      at(time);
      expect(await archive.check(), time).toEqual({ outcome: 'waiting' });
    }
    expect(requests).toHaveLength(4);
    expect(rows()).toEqual([]);
    expect(alerts).toEqual([]);
  });

  it("asks for today's date with the secret, and asks again while the site has no archive yet", async () => {
    const { archive, requests, at, posts, alerts, rows } = setup({ answers: [404, 404, ARCHIVE] });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(posts.list()).toEqual([]);
    at('10:00');
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
    expect(requests).toHaveLength(3);
    expect(requests[0]).toEqual({ url: `https://site.test/api/social/archive?date=${DAY}`, auth: `Bearer ${SECRET}` });
    expect(alerts).toEqual([]);
    expect(rows()).toEqual([{ day: DAY, outcome: 'posted', tender_count: 1237, post_id: 1, reason: null }]);
  });

  it('makes one post on the archive platforms, due at once, ending with the day, its image in the data folder', async () => {
    const { archive, posts, dataDir, offered } = setup({ at: '10:17', rules: { ...RULES, platforms: ['telegram', 'facebook', 'whatsapp'] } });
    const result = await archive.check();
    expect(result).toEqual({ outcome: 'posted', postId: 1 });
    const [post] = posts.list();
    expect(post).toMatchObject({
      kind: 'archive',
      endsAt: `${DAY}T23:59`,
      revision: 1,
      captions: { telegram: on('telegram').telegram, facebook: on('facebook').feed, whatsapp: on('whatsapp').whatsapp },
      items: [{ kind: 'archive_day', id: DAY }],
    });
    // Facebook takes its story a minute after the post (EXT-01, ADR-051).
    expect(post!.targets.map((t) => `${t.platform} ${t.format} ${t.at} ${t.state}`)).toEqual([
      `telegram feed ${DAY}T10:17 prepared`,
      `facebook feed ${DAY}T10:17 prepared`,
      `facebook story ${DAY}T10:18 prepared`,
      `whatsapp feed ${DAY}T10:17 prepared`,
    ]);
    expect(post!.image).toBe(path.join(dataDir, 'images', DAY, 'archive.png'));
    expect(readFileSync(post!.image, 'utf8')).toBe('archive png');
    expect(post!.storyImage).toBe(path.join(dataDir, 'images', DAY, 'archive-story.png'));
    expect(readFileSync(post!.storyImage!, 'utf8')).toBe('archive png');
    // The bot is asked to send it for approval at once (APR-02).
    expect(offered).toEqual([1]);
  });

  it('takes every number in the post and its design from the endpoint (ADR-003)', async () => {
    const { archive, posts, pages } = setup();
    await archive.check();
    expect(pages).toEqual([archiveHtml(ARCHIVE, 'a'), archiveStoryHtml(ARCHIVE, 'a')]);
    expect(posts.list()[0]!.captions.telegram).toBe(on('telegram').telegram);
  });

  it("EXT-05 each platform's caption links the archive's short link with its platform, so the site counts the click", async () => {
    const { archive, posts } = setup();
    await archive.check();
    const { captions } = posts.list()[0]!;
    for (const platform of RULES.platforms) {
      expect(captions[platform], platform).toContain(`https://www.tenderegypt.test/s/a/${DAY}?s=${platform}`);
      expect(captions[platform]!.match(/https:\/\/www\.tenderegypt\.test\/s\/a\/[^\s]*/g), platform).toHaveLength(1);
    }
  });

  it('is published once approved, before any time comes, and dropped when not approved by the end of the day', async () => {
    const approved = setup({ at: '11:00' });
    await approved.archive.check();
    approved.at('11:05');
    approved.posts.approve(1, 1, 'board', 'board');
    // Its stories are due at once too, like the post (ADR-008, ADR-052).
    expect(approved.posts.due().map((d) => `${d.platform} ${d.format}`)).toEqual([...RULES.platforms.map((p) => `${p} feed`), 'facebook story', 'instagram story']);

    const late = setup({ at: '11:00' });
    await late.archive.check();
    late.at('23:58');
    expect(late.posts.expire()).toEqual([]);
    late.at('23:59');
    expect(late.posts.expire()).toHaveLength(RULES.platforms.length + 2);
    expect(() => late.posts.approve(1, 1, 'board', 'board')).toThrow(PostRefused);
    expect(late.posts.list()[0]!.targets.every((t) => t.state === 'expired')).toBe(true);
  });

  it('makes no post when the archive has fewer tenders than ARCHIVE_MIN_TENDERS, and asks no more that day', async () => {
    const { archive, posts, rows, at, requests } = setup({ answers: [{ ...ARCHIVE, tender_count: 49, sectors: [{ name: 'المقاولات', count: 30 }], sector_count: 1 }] });
    expect(await archive.check()).toEqual({ outcome: 'too_few' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([{ day: DAY, outcome: 'too_few', tender_count: 49, post_id: null, reason: null }]);
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(requests).toHaveLength(1);
  });

  it('posts a day with exactly ARCHIVE_MIN_TENDERS tenders', async () => {
    const { archive } = setup({ answers: [{ ...ARCHIVE, tender_count: 50, sectors: [{ name: 'المقاولات', count: 50 }], sector_count: 1 }] });
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
  });

  it("posts a day's archive at most once: a later check, two at once, or a restart make no second post", async () => {
    const { archive, posts, at, restart, requests } = setup();
    const [a, b] = await Promise.all([archive.check(), archive.check()]);
    expect(a).toEqual(b);
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(await restart().check()).toEqual({ outcome: 'done' });
    expect(posts.list()).toHaveLength(1);
    expect(requests).toHaveLength(1);
    // Even when the admin rejected it: the day stays done.
    posts.reject(1, 1, 'board');
    at('10:00');
    expect(await archive.check()).toEqual({ outcome: 'done' });
  });

  it('asks again the next day: each Cairo day has its own archive post and image', async () => {
    const { archive, posts, at, requests, dataDir } = setup({ answers: [ARCHIVE, archiveOf(NEXT)] });
    await archive.check();
    at('08:00', NEXT);
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
    expect(requests).toHaveLength(2);
    expect(requests[1]!.url).toContain(`date=${NEXT}`);
    expect(posts.list().map((p) => [p.items[0]!.id, p.endsAt, p.image])).toEqual([
      [DAY, `${DAY}T23:59`, path.join(dataDir, 'images', DAY, 'archive.png')],
      [NEXT, `${NEXT}T23:59`, path.join(dataDir, 'images', NEXT, 'archive.png')],
    ]);
  });
});

describe("CNT-21 a day's archive that comes the next day (ADR-088)", () => {
  it("makes yesterday's post first, with its own date, due at once and ending with today, saying its day by name (APR-19)", async () => {
    const { archive, posts, at, requests, dataDir, logged, offered, pages } = setup({ answers: [404, ARCHIVE, 404] });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('09:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(requests.map((r) => r.url.split('date=')[1])).toEqual([DAY, DAY, NEXT]);
    const [post] = posts.list();
    expect(post).toMatchObject({ kind: 'archive', endsAt: `${NEXT}T23:59`, items: [{ kind: 'archive_day', id: DAY }], captions: { telegram: on('telegram', null, NEXT).telegram } });
    expect(post!.captions.telegram).toContain(`📋 1,237 فرصة جديدة ${LATE}\n`);
    expect(post!.altText).toContain(`1,237 فرصة جديدة ${LATE}`);
    expect(pages).toHaveLength(2);
    for (const html of pages) expect(html).toContain(`فرصة جديدة ${LATE_IMAGE}`);
    expect(new Set(post!.targets.map((t) => t.at))).toEqual(new Set([`${NEXT}T09:00`, `${NEXT}T09:01`]));
    expect(post!.image).toBe(path.join(dataDir, 'images', DAY, 'archive.png'));
    expect(logged).toContain(`The archive post of ${DAY} made: post 1, 1237 tenders (its archive came the next day)`);
    expect(offered).toEqual([1]);
  });

  it("on Saturday makes Friday's post, then Saturday's", async () => {
    const { archive, posts, at, requests, rows } = setup({ answers: [404, 404, archiveOf(NEXT), archiveOf(SAT)], history: [...BEFORE, DAY] });
    at('08:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('23:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('10:00', SAT);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 2 });
    expect(requests.map((r) => r.url.split('date=')[1])).toEqual([NEXT, NEXT, NEXT, SAT]);
    expect(posts.list().map((p) => [p.items[0]!.id, p.endsAt])).toEqual([
      [NEXT, `${SAT}T23:59`],
      [SAT, `${SAT}T23:59`],
    ]);
    expect(rows(NEXT)).toMatchObject([{ outcome: 'posted', post_id: 1 }]);
    expect(rows(SAT)).toMatchObject([{ outcome: 'posted', post_id: 2 }]);
  });

  it('asks for yesterday only while it is undecided: a day posted, too few or given up is not asked for again', async () => {
    const { archive, at, requests } = setup({ answers: [{ ...ARCHIVE, tender_count: 3, sectors: [], sector_count: 0 }, 404] });
    expect(await archive.check()).toEqual({ outcome: 'too_few' });
    at('08:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(requests.map((r) => r.url.split('date=')[1])).toEqual([DAY, NEXT]);
  });
});

describe('CNT-08 CNT-21 when the archive does not come', () => {
  it("gives the day up at the next day's last check (23:00) and tells the admin once", async () => {
    const { archive, at, alerts, rows, logged } = setup({ answers: [404], at: '23:00' });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('22:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toEqual([]);
    at('23:00', NEXT);
    // What the check gives back is today's outcome; yesterday's is in its row.
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toEqual([expect.stringContaining(`مفيش بوست أرشيف ليوم ${DAY}: the site had no archive for ${DAY} by the end of ${NEXT}`)]);
    expect(rows()).toMatchObject([{ day: DAY, outcome: 'missing', post_id: null }]);
    expect(rows(NEXT)).toEqual([]);
    expect(logged).toContainEqual(expect.stringContaining(`No archive post for ${DAY}: the site had no archive`));
    at('08:00', SAT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toHaveLength(1);
  });

  it('gives up a day whose wait ended with no check, and tells the admin once: the program was stopped (RV22-01)', async () => {
    const { archive, at, alerts, rows, requests } = setup({ answers: [404] });
    at('08:00', SAT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toEqual([`مفيش بوست أرشيف ليوم ${DAY}: no archive post was made by the end of ${NEXT}: the program was stopped, or its last check did not finish`]);
    expect(rows()).toMatchObject([{ day: DAY, outcome: 'missing', post_id: null }]);
    // The day given up is not asked for; Friday's and Saturday's are.
    expect(requests.map((r) => r.url.split('date=')[1])).toEqual([NEXT, SAT]);
    at('09:00', SAT);
    await archive.check();
    expect(alerts).toHaveLength(1);
  });

  it('points at the endpoint and SITE_API_URL when the site never had the archive (RV22-05)', async () => {
    const { archive, alerts, at } = setup({ answers: [404] });
    at('23:00', NEXT);
    await archive.check();
    expect(alerts[0]).toContain('check that the site serves /api/social/archive and SITE_API_URL');
  });

  it("counts the last check from the clock's hour: 22:59 on the next day is not the last", async () => {
    const { archive, at, rows } = setup({ answers: [404] });
    at('22:59', NEXT);
    await archive.check();
    expect(rows()).toEqual([]);
    at('23:00', NEXT);
    await archive.check();
    expect(rows()).toMatchObject([{ outcome: 'missing' }]);
  });

  it('asks again after a site that does not answer, telling the admin only of a refusal or a broken answer, once a day', async () => {
    const { archive, at, alerts, logged } = setup({ answers: [500, new Error('connection reset'), 401, 401, ARCHIVE] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toEqual([]);
    at('10:00');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('11:00');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('401');
    expect(alerts[0]).toContain(`أرشيف يوم ${DAY}`);
    at('12:00');
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
    expect(logged.join('\n')).not.toContain(SECRET);
  });

  it("CNT-21 tells of a refusal once for each archive day, not once for each check", async () => {
    const { archive, at, alerts } = setup({ answers: [401] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('08:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('09:00', NEXT);
    await archive.check();
    expect(alerts).toEqual([expect.stringContaining(`أرشيف يوم ${DAY} `), expect.stringContaining(`أرشيف يوم ${NEXT} `)]);
  });

  it('FIX-05 CNT-08: an answer that is not JSON says what came instead, in the alert and the log', async () => {
    const page = `<p>Server error page</p><p>Request: http://site.test/api/social/archive?date=${DAY} with ${SECRET}</p>`;
    const { archive, alerts, logged } = setup({ answers: [new Response(page, { status: 200, headers: { 'content-type': 'text/html' } })] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    const detail = 'the answer is not JSON (200, text/html): "Server error page Request: [a link] with [the secret]"';
    expect(alerts).toEqual([expect.stringContaining(detail)]);
    expect(logged.join('\n')).toContain(detail);
    for (const text of [...alerts, ...logged]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(`date=${DAY}`);
    }
  });

  it('tells the admin of an answer that breaks the contract, and gives up at the last check', async () => {
    const broken = { ...ARCHIVE, tender_count: -1 };
    const { archive, at, alerts, rows } = setup({ answers: [broken, broken, 404] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toHaveLength(1);
    at('23:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toHaveLength(2);
    expect(alerts[1]).toContain(`مفيش بوست أرشيف ليوم ${DAY}`);
    expect(rows()).toMatchObject([{ outcome: 'missing' }]);
  });

  it('tries the post again at the next check when its image cannot be made', async () => {
    let fail = true;
    const { archive, at, posts, alerts } = setup({
      render: async () => {
        if (fail) throw new Error('the browser closed');
        return { png: Buffer.from('archive png'), titleLines: 1 };
      },
    });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(posts.list()).toEqual([]);
    expect(alerts).toHaveLength(1);
    fail = false;
    at('09:00');
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
  });

  it('saves neither the post nor the day when the post is refused, keeps no image, and tries again (RV22-04)', async () => {
    let refuse = true;
    const { archive, at, posts, rows, dataDir } = setup({
      wrapPosts: (real) =>
        ({
          ...real,
          create: (ready: ReadyPost) => {
            if (refuse) throw new PostRefused('refused for the test');
            return real.create(ready);
          },
        }) as Posts,
    });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([]);
    const image = path.join(dataDir, 'images', DAY, 'archive.png');
    const story = path.join(dataDir, 'images', DAY, 'archive-story.png');
    expect(existsSync(image)).toBe(false);
    expect(existsSync(story)).toBe(false);
    refuse = false;
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    // The retry takes the first names: no file is left from the refused try.
    expect(posts.list()[0]!.image).toBe(image);
    expect(posts.list()[0]!.storyImage).toBe(story);
  });

  it('EXT-01 makes no post, and keeps no image, when its story cannot be made; the next check tries again', async () => {
    let fail = true;
    const { archive, at, posts, dataDir } = setup({
      render: async (html) => {
        if (fail && html === archiveStoryHtml(ARCHIVE, 'a')) throw new Error('the browser closed');
        return { png: Buffer.from('archive png'), titleLines: 1 };
      },
    });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(posts.list()).toEqual([]);
    expect(existsSync(path.join(dataDir, 'images', DAY, 'archive.png'))).toBe(false);
    fail = false;
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.list()[0]!.storyImage).toBe(path.join(dataDir, 'images', DAY, 'archive-story.png'));
  });
});

describe('CNT-08 the admin actions on the archive post', () => {
  it('names the archive post, and refuses swap and new image for it', async () => {
    const { archive, posts } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    // CNT-15: with the design it took.
    expect(archive.actions.describe!(post)).toBe('أرشيف يوم الخميس 26 نوفمبر 2026 · 1,237 مناقصة · 🎨 تصميم A');
    expect(archive.actions.headline!(post)).toEqual({ title: 'أرشيف يوم الخميس 26 نوفمبر 2026', tags: [{ text: 'الأرشيف' }, { text: '1,237 مناقصة' }, { text: '🎨 تصميم A' }] });
    const admin = adminActions(posts, archive.actions, 'board');
    await expect(admin.swap(1, 1)).rejects.toThrow('بوست الأرشيف مينفعش يتبدّل');
    await expect(admin.regenerate(1, 1)).rejects.toThrow(PostRefused);
    expect(posts.list()[0]!.revision).toBe(1);
  });

  it("gives each post its kind's actions; the others the day posts'", async () => {
    const calls: string[] = [];
    const others = {
      describe: (p: Post) => `day ${p.id}`,
      swap: async (p: Post) => {
        calls.push(`swap ${p.kind}`);
        return null;
      },
    };
    const archiveActions = { describe: (p: Post) => `archive ${p.id}`, headline: (p: Post) => ({ title: `archive ${p.id}`, tags: [] }) };
    const actions = actionsByKind({ archive: archiveActions }, others);
    const post = (kind: string) => ({ id: 7, kind }) as Post;
    expect([actions.describe!(post('archive')), actions.describe!(post('free'))]).toEqual(['archive 7', 'day 7']);
    expect([actions.headline!(post('archive')), actions.headline!(post('free'))]).toEqual([{ title: 'archive 7', tags: [] }, null]);
    expect(await actions.swap!(post('paid'))).toBeNull();
    await expect(actions.swap!(post('archive'))).rejects.toThrow('البوست ده مينفعش يتبدّل');
    await expect(actions.regenerate!(post('free'))).rejects.toThrow('مينفعش تتعمل صورة جديدة للبوست ده');
    expect(calls).toEqual(['swap paid']);
  });
});

describe('APR-19 the archive post given another day says its day by name (ADR-099)', () => {
  /** Each caption with its count said on `on`, the rest as it is */
  const said = (captions: Post['captions'], on: string) => Object.fromEntries(Object.entries(captions).map(([p, text]) => [p, text!.replace('فرصة جديدة النهارده', `فرصة جديدة ${on}`)]));
  /** The board on the archive post's own actions */
  function board(s: ReturnType<typeof setup>) {
    const app = buildBoardServer({ version: 't', posts: s.posts, actions: s.archive.actions });
    cleanup.push(() => app.close());
    return async (url: string, form: Record<string, string>) =>
      (
        await app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
          payload: new URLSearchParams(form).toString(),
        })
      ).body;
  }

  it("APR-19 rewords its captions and alt text, the admin's edits kept, and draws its image and story again in its design", async () => {
    const { archive, posts, pages, dataDir, db } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    const edited = { ...post, captions: { ...post.captions, telegram: `${post.captions.telegram}\nسطر كتبه الأدمن` } };
    const drawn = pages.length;
    const moved = await archive.actions.endMoved!(edited, `${NEXT}T23:59`);
    expect(moved).toEqual({
      captions: said(edited.captions, LATE),
      altText: post.altText!.replace('النهارده', LATE),
      image: path.join(dataDir, 'images', DAY, 'archive-2.png'),
      storyImage: path.join(dataDir, 'images', DAY, 'archive-2-story.png'),
    });
    expect(moved?.captions?.telegram).toContain('سطر كتبه الأدمن');
    expect(moved?.captions?.telegram).toContain(`📋 1,237 فرصة جديدة ${LATE}\n`);
    expect(pages.slice(drawn)).toHaveLength(2);
    for (const html of pages.slice(drawn)) expect(html).toContain(`فرصة جديدة ${LATE_IMAGE}`);
    const designs = createDesigns(db, 'rotate');
    expect(designs.of(moved!.image!)).toBe(designs.of(post.image));
    // The first images stay: the revision before shows them.
    expect([existsSync(post.image), existsSync(post.storyImage!), existsSync(moved!.storyImage!)]).toEqual([true, true, true]);
  });

  it("APR-19 on its own day it changes nothing; with the admin's own image, only its words change", async () => {
    const { archive, posts, pages } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    const drawn = pages.length;
    expect(await archive.actions.endMoved!(post, `${DAY}T23:59`)).toBeNull();
    const own = { ...post, image: 'C:/admin/own.png', storyImage: 'C:/admin/own.png' };
    expect(await archive.actions.endMoved!(own, `${SAT}T23:59`)).toEqual({ captions: said(post.captions, LATE), altText: post.altText!.replace('النهارده', LATE) });
    expect(pages).toHaveLength(drawn);
  });

  it('APR-19 on the board: moved to the next day it says its day by name, moved back it says النهارده again', async () => {
    const s = setup({ at: '10:00' });
    await s.archive.check();
    const id = s.posts.list()[0]!.id;
    const first = s.posts.get(id)!;
    const send = board(s);
    expect(await send(`/posts/${id}/times`, { revision: '1', day: NEXT, time: '10:00' })).toContain('والكابشن والصورة بقوا يقولوا يومه بالاسم');
    const moved = s.posts.get(id)!;
    expect(moved).toMatchObject({ revision: 2, endsAt: `${NEXT}T23:59`, captions: said(first.captions, LATE), image: path.join(s.dataDir, 'images', DAY, 'archive-2.png') });
    expect(await send(`/posts/${id}/times`, { revision: '2', day: DAY, time: '12:00' })).toContain('والكابشن والصورة بقوا يقولوا يومه بالاسم');
    const back = s.posts.get(id)!;
    expect(back).toMatchObject({ revision: 3, endsAt: `${DAY}T23:59`, captions: first.captions, altText: first.altText, image: path.join(s.dataDir, 'images', DAY, 'archive-3.png') });
    expect(s.pages.at(-2)).toContain('فرصة جديدة النهارده');
  });

  it('APR-19 on the board: not approved on its day, given a time two days after, it says its day by name and goes out once approved', async () => {
    const s = setup({ at: '10:00' });
    await s.archive.check();
    const id = s.posts.list()[0]!.id;
    s.at('23:59');
    expect(s.posts.expire().length).toBeGreaterThan(0);
    s.at('09:00', SAT);
    expect(s.posts.list().map((p) => p.id)).toEqual([id]);
    const send = board(s);
    expect(await send(`/posts/${id}/times-again`, { revision: '1', day: SAT, time: '18:00' })).toContain('اتغيّر ومستني موافقتك تاني، والكابشن والصورة بقوا يقولوا يومه بالاسم');
    const post = s.posts.get(id)!;
    expect(post).toMatchObject({ revision: 2, endsAt: `${SAT}T23:59` });
    expect(post.captions.telegram).toContain(`📋 1,237 فرصة جديدة ${LATE}\n`);
    expect(post.altText).toContain(LATE);
    expect(s.posts.due()).toEqual([]);
    s.posts.approve(id, 2, 'board', 'admin');
    expect(s.posts.due().map((d) => d.platform)).toContain('telegram');
  });

  it('APR-19 the admin having reworded its count, its day alone is said by name; said twice, the caption is left as it is (RV120-01)', async () => {
    const { archive, posts } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    expect(post.captions.telegram!.split('النهارده')).toHaveLength(2);
    const telegram = post.captions.telegram!.replace('فرصة جديدة النهارده', 'فرصة متاحة النهارده');
    const facebook = `${post.captions.facebook!.replace('فرصة جديدة النهارده', 'فرصة متاحة النهارده')}\nقدّم النهارده`;
    const moved = await archive.actions.endMoved!({ ...post, captions: { ...post.captions, telegram, facebook } }, `${NEXT}T23:59`);
    expect(moved?.captions).toEqual({ ...said(post.captions, LATE), telegram: telegram.replace('النهارده', LATE), facebook });
    expect(moved?.captions?.telegram).toContain(`📋 1,237 فرصة متاحة ${LATE}\n`);
  });

  it('APR-19 a caption that says its new wording already is left as it is, an "النهارده" the admin wrote too', async () => {
    const { archive, posts } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    const late = said(post.captions, LATE);
    const moved = { ...post, endsAt: `${NEXT}T23:59`, captions: { ...late, telegram: `${late.telegram}\nقدّم النهارده` }, altText: buildArchiveAltText(ARCHIVE, NEXT) };
    expect(await archive.actions.endMoved!(moved, `${SAT}T23:59`)).toBeNull();
  });

  it('APR-19 its alt text said with its day by name stays within ALT_TEXT_MAX: the program builds it again (RV120-04)', async () => {
    // The first sector's name made as long as the alt text can take on its own day, with every sector named.
    const grow = ALT_TEXT_MAX - buildArchiveAltText(ARCHIVE).length;
    const long: Archive = { ...ARCHIVE, sectors: ARCHIVE.sectors.map((s, i) => (i === 0 ? { ...s, name: `${s.name} ${'م'.repeat(grow - 1)}` } : s)) };
    expect(buildArchiveAltText(long)).toHaveLength(ALT_TEXT_MAX);
    expect(buildArchiveAltText(long).replace('النهارده', LATE).length).toBeGreaterThan(ALT_TEXT_MAX);
    const { archive, posts } = setup({ answers: [long] });
    await archive.check();
    const post = posts.list()[0]!;
    expect(post.altText).toBe(buildArchiveAltText(long));
    const moved = await archive.actions.endMoved!(post, `${NEXT}T23:59`);
    expect(moved?.altText).toBe(buildArchiveAltText(long, NEXT));
    expect(moved!.altText!.length).toBeLessThanOrEqual(ALT_TEXT_MAX);
    expect(moved!.altText).toContain(LATE);
    // Moved back to its day, it says it as it did.
    const back = await archive.actions.endMoved!({ ...post, ...moved, endsAt: `${NEXT}T23:59` }, `${DAY}T23:59`);
    expect(back?.altText).toBe(post.altText);
  });
});

describe('APR-07 the archive post and a platform switched off on the board (ADR-046)', () => {
  it('is made without a platform switched off', async () => {
    const { archive, posts } = setup({ at: '10:17' });
    posts.setPlatformSwitch('linkedin', false);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.get(1)!.targets.map((t) => `${t.platform} ${t.format}`)).toEqual(['telegram feed', 'facebook feed', 'facebook story', 'instagram feed', 'instagram story', 'whatsapp feed']);
    expect(Object.keys(posts.get(1)!.captions)).not.toContain('linkedin');
  });

  it('with every archive platform switched off, asks nothing and leaves the day undecided; a later check makes it once one is on', async () => {
    const { archive, posts, requests, logged, at } = setup({ at: '10:17', rules: { ...RULES, platforms: ['telegram', 'facebook'] } });
    posts.setPlatformSwitch('telegram', false);
    posts.setPlatformSwitch('facebook', false);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(requests).toEqual([]);
    // Said once a day, not at every check (RV50-05).
    at('11:00');
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(logged).toEqual(['No archive post yet: every archive platform is switched off on the board; a later check makes it once one is on']);
    posts.setPlatformSwitch('facebook', true);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.get(1)!.targets.map((t) => `${t.platform} ${t.format}`)).toEqual(['facebook feed', 'facebook story']);
  });

  it("every archive platform still switched off at the next day's last check: the day is decided missing with that reason, and nobody is alerted (RV51-01)", async () => {
    const { archive, posts, rows, alerts, logged, at, requests } = setup({ answers: [archiveOf(NEXT)], at: '14:00', rules: { ...RULES, platforms: ['telegram'] } });
    posts.setPlatformSwitch('telegram', false);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    at('23:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    const why = `every archive platform was switched off on the board until the end of ${NEXT}`;
    expect(rows()).toMatchObject([{ outcome: 'missing', reason: why }]);
    expect(alerts).toEqual([]);
    expect(logged).toContain(`No archive post for ${DAY}: ${why}`);
    expect(requests).toEqual([]);
    posts.setPlatformSwitch('telegram', true);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.get(1)!.items).toEqual([{ kind: 'archive_day', id: NEXT }]);
  });

  it('CNT-21 a day whose wait ended with every archive platform off is decided missing with that reason, not alerted (RV51-01)', async () => {
    const { archive, posts, rows, alerts, at } = setup({ rules: { ...RULES, platforms: ['telegram'] } });
    posts.setPlatformSwitch('telegram', false);
    at('08:00', SAT);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(rows()).toMatchObject([{ outcome: 'missing', reason: `every archive platform was switched off on the board until the end of ${NEXT}` }]);
    expect(rows(NEXT)).toEqual([]);
    expect(alerts).toEqual([]);
  });

  it('every archive platform switched off while the post is made, even at the last check: off, the day undecided, no image kept (RV48-03)', async () => {
    let turn = () => {};
    const { archive, posts, rows, alerts, dataDir, at } = setup({
      answers: [ARCHIVE, ARCHIVE, archiveOf(NEXT)],
      rules: { ...RULES, platforms: ['telegram', 'facebook'] },
      render: async () => {
        turn();
        return { png: Buffer.from('archive png'), titleLines: 1 };
      },
    });
    turn = () => {
      posts.setPlatformSwitch('telegram', false);
      posts.setPlatformSwitch('facebook', false);
    };
    at('23:00', NEXT);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([]);
    expect(alerts).toEqual([]);
    expect(existsSync(path.join(dataDir, 'images', DAY, 'archive.png'))).toBe(false);

    turn = () => {};
    posts.setPlatformSwitch('facebook', true);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 2 });
    expect(posts.list().map((p) => p.items[0]!.id)).toEqual([DAY, NEXT]);
  });
});

describe('CNT-11 the line asking to follow the other platforms, in the archive post', () => {
  it("CNT-11 each platform's archive caption ends with its own line, before the hashtags", async () => {
    const FOLLOW: Config['follow'] = {
      telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
      facebook: { url: 'https://www.facebook.com/TenderEgypt', name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
    };
    const { archive, posts } = setup({ follow: FOLLOW });
    await archive.check();
    const { captions } = posts.list()[0]!;
    for (const platform of RULES.platforms) {
      expect(captions[platform], platform).toBe(captionFor(on(platform, followLine(platform, FOLLOW)), platform));
    }
    expect(captions.telegram!.split('\n').at(-1)).toBe('تابعنا كمان على: فيسبوك https://www.facebook.com/TenderEgypt');
    expect(captions.instagram!.split('\n').at(-2)).toBe('تابعنا كمان على: تليجرام @TenderEgyptEG | فيسبوك www.facebook.com/TenderEgypt');
  });

  it("CNT-20 with the page listing every platform, the archive caption takes that one link but on Instagram", async () => {
    const FOLLOW: Config['follow'] = {
      telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
      facebook: { url: 'https://www.facebook.com/TenderEgypt', name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
      hub: 'https://linktr.ee/tenderegypt',
    };
    const { archive, posts } = setup({ follow: FOLLOW });
    await archive.check();
    const { captions } = posts.list()[0]!;
    for (const platform of RULES.platforms) {
      expect(captions[platform], platform).toBe(captionFor(on(platform, followLine(platform, FOLLOW)), platform));
      if (platform !== 'instagram') expect(captions[platform]!.split('\n'), platform).toContain('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
    }
    expect(captions.telegram!).toContain('s=telegram');
    expect(captions.instagram!.split('\n').at(-2)).toBe('تابعنا كمان على: تليجرام @TenderEgyptEG | فيسبوك www.facebook.com/TenderEgypt');
  });

  it("RV56-03 an archive caption over a limit only with the line is not posted, and the day is not marked done", async () => {
    const FOLLOW: Config['follow'] = {
      telegram: { url: null, name: null },
      facebook: { url: 'https://www.facebook.com/TenderEgypt', name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
    };
    const line = followLine('telegram', FOLLOW)!;
    // Telegram's caption carries the link with ?s=telegram (EXT-05).
    const tracked = (a: Archive) => ({ ...a, public_url: trackedUrl(a.public_url, 'telegram') });
    const base = on('telegram').telegram.length;
    const long: Archive = { ...ARCHIVE, sectors: [{ name: `المقاولات${'ا'.repeat(1024 - base - line.length)}`, count: 412 }, ...ARCHIVE.sectors.slice(1)] };
    expect(buildArchiveCaption(tracked(long)).telegram.length).toBe(1024 - line.length);
    expect(buildArchiveCaption(tracked(long), line).telegram.length).toBe(1025);
    const { archive, posts, rows, logged } = setup({ answers: [long], follow: FOLLOW, rules: { ...RULES, platforms: ['telegram', 'facebook'] } });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([]);
    expect(logged.join(' ')).toContain('1025');
  });
});

describe('CNT-14 the alt text of the archive post (ADR-053)', () => {
  it('is made from the archive the endpoint gave', async () => {
    const { archive, posts } = setup();
    await archive.check();
    expect(posts.list()[0]!.altText).toBe(buildArchiveAltText(ARCHIVE));
  });
});
