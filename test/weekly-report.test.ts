import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Post, type Posts, type Target } from '../src/engine/posts/posts.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import type { ArchiveClickRow, ClickRow, ClicksAnswer } from '../src/tenders/site/contract.ts';
import { ARCHIVE_CLICKS, buildReport, cairoMidnight, createWeeklyReport, NO_CLICKS_LINE, reportWeek, WEEKLY_REPORT_PATTERN } from '../src/tenders/weekly-report.ts';

// main sets Cairo; the posts' local times assume it, as in the program.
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

/** A database with both schemas, posts on a clock the test moves, and the tenders' records with their sectors */
function setup(start: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-weekly-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const db: Db = openDatabase(dir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  let clock = new Date(start);
  const at = (t: string) => (clock = new Date(t));
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const logs: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  const told: string[] = [];
  let reached = true;
  /** What the site answers for the clicks (EXT-06): rows from a system, or an error it throws */
  let clicks: { rows: ClickRow[]; archives?: ArchiveClickRow[]; system?: ClicksAnswer['meta']['system'] } | Error = { rows: [] };
  const weeksAsked: { from: string; until: string }[] = [];
  const report = createWeeklyReport({
    db,
    posts,
    log,
    tell: async (text) => {
      told.push(text);
      return reached;
    },
    clicks: async (week) => {
      weeksAsked.push(week);
      if (clicks instanceof Error) throw clicks;
      return { rows: clicks.rows, archives: clicks.archives ?? null, meta: { system: clicks.system ?? 'legacy', generated_at: '2026-12-06T10:00:00+02:00' } };
    },
    now: () => clock,
  });
  const tender = (id: number, sector: string | null) =>
    db
      .prepare('INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, 'free', '2026-11-29', '2026-12-20', JSON.stringify({ id, sector }), '2026-11-29T07:00:00Z', '2026-11-29T07:00:00Z');
  return { db, posts, at, report, told, logs, tender, weeksAsked, siteClicks: (answer: typeof clicks) => (clicks = answer), unreachable: () => (reached = false), reachable: () => (reached = true) };
}

/** A clicks row as the site answers it (EXT-06) */
function click(id: number, sector: string | null, platform: ClickRow['platform'], access: ClickRow['access'], clicks: number, bots: number): ClickRow {
  return { id, sector, platform, access, clicks, bots };
}

/** Makes a post, approves it before its time and sends every target at it (stories a minute later) */
function publish(posts: Posts, at: (t: string) => Date, o: { kind: string; item: { kind: string; id: string }; platforms: Platform[]; time: string; story?: boolean; image?: string }) {
  at(`${o.time.slice(0, 10)}T06:00`);
  const id = posts.create({
    kind: o.kind,
    endsAt: `${o.time.slice(0, 10)}T23:59`,
    captions: Object.fromEntries(o.platforms.map((p) => [p, 'كابشن'])),
    image: o.image ?? 'C:/data/images/1.png',
    ...(o.story ? { storyImage: 'C:/data/images/1-story.png' } : {}),
    items: [o.item],
    targets: o.platforms.map((platform) => ({ platform, at: o.time })),
  });
  posts.approve(id, 1, 'board', 'board');
  for (const t of posts.get(id)!.targets) {
    at(t.at);
    expect(posts.claim(t.id)).not.toBeNull();
    posts.settle(t.id, { state: 'published', link: `https://example.test/${t.id}` });
  }
  return id;
}

describe('EXT-02 weekly report: which week', () => {
  it('EXT-02: from Sunday 10:00 the report is about the seven days before; before it, about the week before that', () => {
    expect(reportWeek(new Date('2026-12-06T10:00+02:00'))).toEqual({ sunday: '2026-12-06', from: '2026-11-29', until: '2026-12-05' });
    expect(reportWeek(new Date('2026-12-06T09:59+02:00'))).toEqual({ sunday: '2026-11-29', from: '2026-11-22', until: '2026-11-28' });
    expect(reportWeek(new Date('2026-12-12T23:59+02:00')).sunday).toBe('2026-12-06');
    expect(WEEKLY_REPORT_PATTERN).toBe('0 * * * *');
  });

  it('EXT-02: a Cairo day starts at its Cairo midnight in winter and in summer time', () => {
    expect(cairoMidnight('2026-12-06').toISOString()).toBe('2026-12-05T22:00:00.000Z');
    expect(cairoMidnight('2026-07-05').toISOString()).toBe('2026-07-04T21:00:00.000Z');
  });
});

describe('EXT-02 weekly report: what it says', () => {
  it('EXT-02, EXT-06: posts per platform by kind with stories apart, tender posts per sector each once, then the clicks', async () => {
    const { posts, at, tender, report, told, weeksAsked, siteClicks } = setup('2026-11-29T06:00');
    siteClicks({
      rows: [
        click(1, 'المقاولات العامة و التوريدات', 'facebook', 'free', 5, 2),
        click(1, 'المقاولات العامة و التوريدات', 'telegram', 'free', 3, 0),
        click(3, 'أجهزة حاسب وبرمجيات', 'telegram', 'paid', 4, 1),
        click(4, null, 'whatsapp', 'free', 1, 0),
        click(9, 'المقاولات العامة والتوريدات', 'facebook', 'paid', 0, 3),
      ],
    });
    tender(1, 'المقاولات العامة و التوريدات');
    tender(2, 'المقاولات العامة والتوريدات');
    tender(3, 'أجهزة حاسب وبرمجيات');
    tender(4, null);
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '1' }, platforms: ['telegram', 'facebook', 'instagram'], time: '2026-11-30T10:00', story: true });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '2' }, platforms: ['facebook', 'linkedin'], time: '2026-12-01T10:00' });
    publish(posts, at, { kind: 'paid', item: { kind: 'tender', id: '3' }, platforms: ['telegram'], time: '2026-12-02T10:00' });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '4' }, platforms: ['whatsapp'], time: '2026-12-03T10:00' });
    publish(posts, at, { kind: 'digest', item: { kind: 'tender', id: '3' }, platforms: ['telegram'], time: '2026-12-03T20:00' });
    publish(posts, at, { kind: 'archive', item: { kind: 'archive_day', id: '2026-12-04' }, platforms: ['telegram', 'facebook'], time: '2026-12-04T12:00' });
    // The first start sends nothing: the week before it was not the program's.
    expect(await report.check()).toBe('done');
    at('2026-12-06T10:00');
    expect(await report.check()).toBe('sent');
    expect(told).toEqual([
      [
        '📊 تقرير الأسبوع: من الأحد 29 نوفمبر 2026 لحد السبت 5 ديسمبر 2026',
        '',
        'اللي اتنشر على كل منصة:',
        '• تليجرام: 4 بوست (مجانية 1، مدفوعة 1، ملخص 1، أرشيف 1)',
        '• فيسبوك: 3 بوست (مجانية 2، أرشيف 1) + 1 ستوري',
        '• إنستجرام: 1 بوست (مجانية 1) + 1 ستوري',
        '• لينكدإن: 1 بوست (مجانية 1)',
        '• واتساب: 1 بوست (مجانية 1)',
        '',
        'بوستات المناقصات حسب القطاع (4، كل بوست مرة واحدة):',
        '• المقاولات العامة والتوريدات: 2',
        '• أجهزة حاسب وبرمجيات: 1',
        '• من غير قطاع: 1',
        '',
        'الكليكات على لينكات المناقصات (من الموقع القديم): 13',
        '• تليجرام: 7 (مجانية 3، مدفوعة 4)',
        '• فيسبوك: 5 (مجانية 5)',
        '• إنستجرام: مفيش',
        '• لينكدإن: مفيش',
        '• واتساب: 1 (مجانية 1)',
        '',
        'الكليكات حسب القطاع:',
        '• المقاولات العامة والتوريدات: 8',
        '• أجهزة حاسب وبرمجيات: 4',
        '• من غير قطاع: 1',
        'وفتحات بوتات معاينة اللينك (مش محسوبة فوق): 6',
      ].join('\n'),
    ]);
    expect(weeksAsked).toEqual([{ from: '2026-11-29', until: '2026-12-05', sunday: '2026-12-06' }]);
  });

  it('EXT-06: a week without clicks says so and names the system; the bots still show', () => {
    const week = { from: '2026-11-29', until: '2026-12-05' };
    const answer = (rows: ClickRow[]): ClicksAnswer => ({ rows, archives: null, meta: { system: 'new', generated_at: '2026-12-06T10:00:00+02:00' } });
    expect(buildReport(week, [], () => null, () => 'other', answer([])).split('\n').slice(-1)).toEqual(['الكليكات على لينكات المناقصات (من الموقع الجديد): مفيش ولا كليك الأسبوع ده.']);
    expect(buildReport(week, [], () => null, () => 'other', answer([click(5, null, 'instagram', 'free', 0, 2)])).split('\n').slice(-2)).toEqual([
      'الكليكات على لينكات المناقصات (من الموقع الجديد): مفيش ولا كليك الأسبوع ده.',
      'وفتحات بوتات معاينة اللينك (مش محسوبة فوق): 2',
    ]);
  });

  it("EXT-05: the archive link's clicks per platform on their own line, its bots on the bots' line; none is said; a site without them shows no line", () => {
    const week = { from: '2026-11-29', until: '2026-12-05' };
    const answer = (rows: ClickRow[], archives: ArchiveClickRow[] | null): ClicksAnswer => ({ rows, archives, meta: { system: 'legacy', generated_at: '2026-12-06T10:00:00+02:00' } });
    const archives: ArchiveClickRow[] = [
      { date: '2026-11-30', platform: 'telegram', clicks: 4, bots: 1 },
      { date: '2026-11-30', platform: 'whatsapp', clicks: 0, bots: 2 },
      { date: '2026-12-01', platform: 'facebook', clicks: 2, bots: 0 },
      { date: '2026-12-01', platform: 'telegram', clicks: 3, bots: 0 },
    ];
    expect(buildReport(week, [], () => null, () => 'other', answer([click(5, 'النقل', 'facebook', 'free', 1, 1)], archives)).split('\n').slice(-7)).toEqual([
      '• واتساب: مفيش',
      '',
      'الكليكات حسب القطاع:',
      '• النقل: 1',
      '',
      `${ARCHIVE_CLICKS}: 9 (تليجرام 7، فيسبوك 2)`,
      'وفتحات بوتات معاينة اللينك (مش محسوبة فوق): 4',
    ]);
    expect(buildReport(week, [], () => null, () => 'other', answer([], [])).split('\n').slice(-3)).toEqual([
      'الكليكات على لينكات المناقصات (من الموقع القديم): مفيش ولا كليك الأسبوع ده.',
      '',
      `${ARCHIVE_CLICKS}: مفيش ولا كليك الأسبوع ده.`,
    ]);
    expect(buildReport(week, [], () => null, () => 'other', answer([], null))).not.toContain(ARCHIVE_CLICKS);
  });

  it('EXT-06: the site not answering the clicks does not hold the report back; it says so and logs why', async () => {
    const { at, report, told, logs, siteClicks } = setup('2026-12-01T12:00');
    siteClicks(new Error('The site did not answer in time'));
    await report.check();
    at('2026-12-06T10:00');
    expect(await report.check()).toBe('sent');
    expect(told[0]!.split('\n').slice(-1)).toEqual([NO_CLICKS_LINE]);
    expect(logs).toContain('warn The weekly report for 2026-11-29 to 2026-12-05 goes without clicks: the site did not answer them (The site did not answer in time)');
  });

  it('EXT-04: an educational post is counted by its platforms as تعليمي, never in the sectors', async () => {
    const { posts, at, tender, report, told } = setup('2026-11-29T06:00');
    tender(1, 'المقاولات العامة والتوريدات');
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '1' }, platforms: ['telegram'], time: '2026-11-30T10:00' });
    publish(posts, at, { kind: 'lesson', item: { kind: 'lesson', id: 'alerts' }, platforms: ['telegram', 'instagram'], time: '2026-12-01T12:00', story: true });
    expect(await report.check()).toBe('done');
    at('2026-12-06T10:00');
    expect(await report.check()).toBe('sent');
    expect(told[0]).toContain('• تليجرام: 2 بوست (مجانية 1، تعليمي 1)');
    expect(told[0]).toContain('• إنستجرام: 1 بوست (تعليمي 1) + 1 ستوري');
    expect(told[0]).toContain('بوستات المناقصات حسب القطاع (1، كل بوست مرة واحدة):');
  });

  it('EXT-02: a week with nothing published still gets its report', () => {
    expect(buildReport({ from: '2026-11-29', until: '2026-12-05' }, [], () => null, () => 'other', null)).toBe(
      ['📊 تقرير الأسبوع: من الأحد 29 نوفمبر 2026 لحد السبت 5 ديسمبر 2026', '', 'مفيش ولا بوست اتنشر الأسبوع ده.', '', NO_CLICKS_LINE].join('\n'),
    );
  });
});

describe('EXT-02 weekly report: when it is sent', () => {
  it('EXT-02: a post counts in the week it went out, not the week of its time', async () => {
    const { posts, at, tender, report, told } = setup('2026-11-29T06:00');
    tender(1, 'المقاولات العامة والتوريدات');
    expect(await report.check()).toBe('done');
    // Due Saturday 23:50, sent Sunday 00:10: it went out in the next week.
    at('2026-12-05T06:00');
    const id = posts.create({ kind: 'free', endsAt: '2026-12-06T23:59', captions: { telegram: 'ك' }, image: 'x.png', items: [{ kind: 'tender', id: '1' }], targets: [{ platform: 'telegram', at: '2026-12-05T23:50' }] });
    posts.approve(id, 1, 'board', 'board');
    at('2026-12-05T23:50');
    const target = posts.get(id)!.targets[0]!;
    expect(posts.claim(target.id)).not.toBeNull();
    at('2026-12-06T00:10');
    posts.settle(target.id, { state: 'published', link: 'https://t.me/x/1' });
    at('2026-12-06T10:00');
    await report.check();
    expect(told[0]).toContain('مفيش ولا بوست اتنشر الأسبوع ده.');
    at('2026-12-13T10:00');
    await report.check();
    expect(told[1]).toContain('• تليجرام: 1 بوست (مجانية 1)');
  });

  it('EXT-02: each week is sent once, and one Telegram did not take is sent again at the next check', async () => {
    const { at, report, told, logs, unreachable, reachable } = setup('2026-12-01T12:00');
    expect(await report.check()).toBe('done');
    expect(told).toEqual([]);
    expect(logs).toContain('info Weekly report: the first goes out on Sunday 2026-12-06 at 10:00');
    at('2026-12-06T09:00');
    expect(await report.check()).toBe('done');
    at('2026-12-06T10:00');
    unreachable();
    expect(await report.check()).toBe('failed');
    expect(logs).toContain('warn The weekly report for 2026-11-29 to 2026-12-05 reached no Telegram chat; trying again within the hour');
    reachable();
    at('2026-12-06T11:00');
    expect(await report.check()).toBe('sent');
    at('2026-12-08T15:00');
    expect(await report.check()).toBe('done');
    expect(told).toHaveLength(2);
  });

  it('EXT-02: a Sunday missed while the program was off is sent at the first check that week', async () => {
    const { at, report, told } = setup('2026-12-01T12:00');
    await report.check();
    at('2026-12-09T08:00');
    expect(await report.check()).toBe('sent');
    expect(told[0]).toContain('من الأحد 29 نوفمبر 2026 لحد السبت 5 ديسمبر 2026');
  });

  it('EXT-02: the job and the start checking at once send one report', async () => {
    const { at, report, told } = setup('2026-12-01T12:00');
    await report.check();
    at('2026-12-06T10:00');
    await Promise.all([report.check(), report.job.run()]);
    expect(told).toHaveLength(1);
  });
});

describe('CNT-18 weekly report: the clicks per design', () => {
  /** Records what an image showed, as the day's posts do: a design (CNT-15), or the AI's whole image with none (ADR-061) */
  function shows(db: Db, file: string, tenderId: number, look: 'a' | 'b' | 'c' | 'full') {
    db.prepare('INSERT INTO rendered_images (file, tender_id, record, rendered_at, image_mode) VALUES (?, ?, ?, ?, ?)').run(file, tenderId, '{}', '2026-11-29T06:00:00Z', look === 'full' ? 'full' : 'scene');
    if (look !== 'full') db.prepare('INSERT INTO post_designs (file, design, family, turn, post_id, at) VALUES (?, ?, ?, ?, ?, ?)').run(file, look, 'tender', 1, null, '2026-11-29T06:00:00Z');
  }

  it("CNT-18: each look's posts of the week, each once, with their clicks that week from the platforms they went out on, per post; the digest's Telegram clicks apart", async () => {
    const { db, posts, at, tender, report, told, siteClicks } = setup('2026-11-28T06:00');
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8]) tender(id, 'المقاولات العامة والتوريدات');
    shows(db, 'a1.png', 1, 'a');
    shows(db, 'a2.png', 2, 'a');
    shows(db, 'b3.png', 3, 'b');
    shows(db, 'full4.png', 4, 'full');
    shows(db, 'c7.png', 7, 'c');
    shows(db, 'c8.png', 8, 'c');
    // Published the week before: neither its post nor its clicks this week count.
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '7' }, platforms: ['facebook'], time: '2026-11-28T10:00', image: 'c7.png' });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '1' }, platforms: ['telegram', 'facebook'], time: '2026-11-30T10:00', story: true, image: 'a1.png' });
    publish(posts, at, { kind: 'digest', item: { kind: 'tender', id: '1' }, platforms: ['telegram'], time: '2026-11-30T09:00' });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '2' }, platforms: ['facebook'], time: '2026-12-01T10:00', image: 'a2.png' });
    publish(posts, at, { kind: 'paid', item: { kind: 'tender', id: '3' }, platforms: ['telegram'], time: '2026-12-02T10:00', image: 'b3.png' });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '4' }, platforms: ['instagram'], time: '2026-12-03T10:00', image: 'full4.png' });
    // The admin's own image (APR-08): no design recorded.
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '6' }, platforms: ['whatsapp'], time: '2026-12-04T10:00', image: 'C:/data/uploads/own.png' });
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '8' }, platforms: ['linkedin'], time: '2026-12-05T10:00', image: 'c8.png' });
    siteClicks({
      rows: [
        click(1, 'المقاولات العامة والتوريدات', 'facebook', 'free', 3, 5),
        click(1, 'المقاولات العامة والتوريدات', 'instagram', 'free', 2, 0),
        click(1, 'المقاولات العامة والتوريدات', 'telegram', 'free', 4, 0),
        click(2, 'المقاولات العامة والتوريدات', 'facebook', 'free', 2, 0),
        click(3, 'المقاولات العامة والتوريدات', 'telegram', 'paid', 6, 0),
        click(4, 'المقاولات العامة والتوريدات', 'instagram', 'free', 1, 0),
        click(5, 'المقاولات العامة والتوريدات', 'telegram', 'free', 2, 0),
        click(6, 'المقاولات العامة والتوريدات', 'whatsapp', 'free', 3, 0),
        click(7, 'المقاولات العامة والتوريدات', 'facebook', 'free', 9, 0),
      ],
    });
    expect(await report.check()).toBe('done');
    at('2026-12-06T10:00');
    expect(await report.check()).toBe('sent');
    const lines = told[0]!.split('\n');
    expect(lines.slice(lines.indexOf('الكليكات حسب شكل البوست (بوستات المناقصات اللي اتنشرت الأسبوع ده، وكليكاتها في الأسبوع):') - 1)).toEqual([
      '',
      'الكليكات حسب شكل البوست (بوستات المناقصات اللي اتنشرت الأسبوع ده، وكليكاتها في الأسبوع):',
      '• تصميم A: 2 بوست، 5 كليك (2.5 للبوست)',
      '• تصميم B: 1 بوست، 6 كليك (6 للبوست)',
      '• تصميم C: 1 بوست، 0 كليك (0 للبوست)',
      '• صورة AI كاملة: 1 بوست، 1 كليك (1 للبوست)',
      '• صورة تانية (من الأدمن أو قبل التصميمات): 1 بوست، 3 كليك (3 للبوست)',
      'وكليكات تليجرام على مناقصات كانت كمان في ملخص 09:00 (مش محسوبة للتصميمات): 4',
      'وفتحات بوتات معاينة اللينك (مش محسوبة فوق): 5',
    ]);
  });

  it('CNT-18: no lines per design when no post of the week has a design, or when the site did not answer the clicks', async () => {
    const { db, posts, at, tender, report, told, siteClicks } = setup('2026-11-29T06:00');
    tender(1, 'المقاولات العامة والتوريدات');
    tender(2, 'المقاولات العامة والتوريدات');
    shows(db, 'a2.png', 2, 'a');
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '1' }, platforms: ['telegram'], time: '2026-11-30T10:00' });
    siteClicks({ rows: [click(1, 'المقاولات العامة والتوريدات', 'telegram', 'free', 2, 0)] });
    expect(await report.check()).toBe('done');
    at('2026-12-06T10:00');
    expect(await report.check()).toBe('sent');
    expect(told[0]).not.toContain('الكليكات حسب شكل البوست');
    publish(posts, at, { kind: 'free', item: { kind: 'tender', id: '2' }, platforms: ['telegram'], time: '2026-12-07T10:00', image: 'a2.png' });
    siteClicks(new Error('The site did not answer in time'));
    at('2026-12-13T10:00');
    expect(await report.check()).toBe('sent');
    expect(told[1]).not.toContain('الكليكات حسب شكل البوست');
    expect(told[1]!.split('\n').slice(-1)).toEqual([NO_CLICKS_LINE]);
  });

  /** A tender post as buildReport takes it, published on one platform */
  const sent = (id: number, image: string, platform = 'facebook', kind = 'free', tenderId = id) => ({
    post: { id, kind, image, items: [{ kind: 'tender', id: String(tenderId) }] } as unknown as Post,
    target: { platform, format: 'feed' } as unknown as Target,
  });
  const week = { from: '2026-11-29', until: '2026-12-05' };
  const answered = (rows: ClickRow[]): ClicksAnswer => ({ rows, archives: null, meta: { system: 'legacy', generated_at: '2026-12-06T10:00:00+02:00' } });
  const HEADER = 'الكليكات حسب شكل البوست (بوستات المناقصات اللي اتنشرت الأسبوع ده، وكليكاتها في الأسبوع):';

  it('RV70-01: a digest tender whose post did not go out on Telegram still has its Telegram clicks on the digest line', () => {
    const published = [sent(1, 'a1.png', 'facebook'), sent(2, '', 'telegram', 'digest', 1)];
    const rows = [click(1, null, 'facebook', 'free', 2, 0), click(1, null, 'telegram', 'free', 3, 0)];
    const text = buildReport(week, published, () => null, (image) => (image === 'a1.png' ? 'a' : 'other'), answered(rows));
    expect(text.split('\n').slice(-3)).toEqual([HEADER, '• تصميم A: 1 بوست، 2 كليك (2 للبوست)', 'وكليكات تليجرام على مناقصات كانت كمان في ملخص 09:00 (مش محسوبة للتصميمات): 3']);
  });

  it('RV70-02: a week whose only look is the whole AI image shows it; clicks per post are rounded to one decimal', () => {
    const published = [sent(1, 'f1.png'), sent(2, 'f2.png'), sent(3, 'f3.png')];
    const rows = [click(1, null, 'facebook', 'free', 3, 0), click(2, null, 'facebook', 'free', 2, 0)];
    expect(buildReport(week, published, () => null, () => 'full', answered(rows)).split('\n').slice(-2)).toEqual([HEADER, '• صورة AI كاملة: 3 بوست، 5 كليك (1.7 للبوست)']);
  });

  it('CNT-18: a week with posts of a design and no clicks still shows them, with none per post', () => {
    const post = (id: number, image: string) => ({ id, kind: 'free', image, items: [{ kind: 'tender', id: String(id) }] }) as unknown as Post;
    const target = { platform: 'facebook', format: 'feed' } as unknown as Target;
    const answer: ClicksAnswer = { rows: [], archives: null, meta: { system: 'legacy', generated_at: '2026-12-06T10:00:00+02:00' } };
    const text = buildReport({ from: '2026-11-29', until: '2026-12-05' }, [{ post: post(1, 'x.png'), target }], () => null, () => 'b', answer);
    expect(text.split('\n').slice(-3)).toEqual(['', 'الكليكات حسب شكل البوست (بوستات المناقصات اللي اتنشرت الأسبوع ده، وكليكاتها في الأسبوع):', '• تصميم B: 1 بوست، 0 كليك (0 للبوست)']);
  });
});
