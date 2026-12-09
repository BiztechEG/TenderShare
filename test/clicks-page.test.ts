import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Posts } from '../src/engine/posts/posts.ts';
import { CLICKS_PATH, CLICKS_TITLE, clicksRange, createClicksPage, NO_ANSWER } from '../src/tenders/clicks-page.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import type { ArchiveClickRow, ClickRow, ClicksAnswer } from '../src/tenders/site/contract.ts';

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

const BUILDING = 'المقاولات العامة والتوريدات';
const COMPUTERS = 'أجهزة حاسب وبرمجيات';

/** A database with both schemas, posts on a clock the test moves, and the page reading the site's answer the test sets */
function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-clicks-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const db: Db = openDatabase(dir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  let clock = new Date('2026-11-28T06:00');
  const at = (t: string) => (clock = new Date(t));
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const logs: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  let site: ClicksAnswer | Error = answer([]);
  const asked: { from: string; until: string }[] = [];
  const page = createClicksPage({
    db,
    posts,
    log,
    clicks: async (range) => {
      asked.push(range);
      if (site instanceof Error) throw site;
      return site;
    },
    now: () => new Date('2026-12-06T12:00+02:00'),
  });
  const tender = (id: number, title: string, sector: string | null) =>
    db
      .prepare('INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, 'free', '2026-11-29', '2026-12-20', JSON.stringify({ id, title, sector }), '2026-11-29T07:00:00Z', '2026-11-29T07:00:00Z');
  /** Records what an image showed, as the day's posts do: a design (CNT-15), or the AI's whole image with none (ADR-061) */
  const shows = (file: string, tenderId: number, look: 'a' | 'b' | 'c' | 'full') => {
    db.prepare('INSERT INTO rendered_images (file, tender_id, record, rendered_at, image_mode) VALUES (?, ?, ?, ?, ?)').run(file, tenderId, '{}', '2026-11-29T06:00:00Z', look === 'full' ? 'full' : 'scene');
    if (look !== 'full') db.prepare('INSERT INTO post_designs (file, design, family, turn, post_id, at) VALUES (?, ?, ?, ?, ?, ?)').run(file, look, 'tender', 1, null, '2026-11-29T06:00:00Z');
  };
  const render = async (query: Record<string, string> = {}) => (await page.render(query)).body;
  return { posts, at, logs, asked, tender, shows, render, page, siteAnswers: (a: ClicksAnswer | Error) => (site = a) };
}

/** The site's answer (EXT-06) */
function answer(rows: ClickRow[], archives: ArchiveClickRow[] | null = null, system: ClicksAnswer['meta']['system'] = 'legacy'): ClicksAnswer {
  return { rows, archives, meta: { system, generated_at: '2026-12-06T12:00:00+02:00' } };
}

function click(id: number, sector: string | null, platform: Platform, access: ClickRow['access'], clicks: number, bots = 0): ClickRow {
  return { id, sector, platform, access, clicks, bots };
}

/** Makes a post, approves it before its time and sends every target at it */
function publish(posts: Posts, at: (t: string) => Date, o: { kind: string; tender: string; platforms: Platform[]; time: string; image?: string }) {
  at(`${o.time.slice(0, 10)}T06:00`);
  const id = posts.create({
    kind: o.kind,
    endsAt: `${o.time.slice(0, 10)}T23:59`,
    captions: Object.fromEntries(o.platforms.map((p) => [p, 'كابشن'])),
    image: o.image ?? 'C:/data/images/1.png',
    items: [{ kind: 'tender', id: o.tender }],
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

/** The page's section under this heading, or '' when it has none */
function section(html: string, heading: string): string {
  const start = html.indexOf(`<h3>${heading}`);
  if (start === -1) return '';
  const from = html.lastIndexOf('<section', start);
  return html.slice(from, html.indexOf('</section>', start) + '</section>'.length);
}

/** A table's rows as the admin reads them: each cell's text, the image viewer's hidden captions left out */
function rows(html: string): string[][] {
  const text = (cell: string) =>
    cell
      .replace(/<template[\s\S]*?<\/template>/g, '')
      .replace(/<b>(.*?)<\/b>/g, '$1 · ')
      .replace(/<span>(.*?)<\/span>/g, '$1 · ')
      .replace(/<[^>]+>/g, '')
      .replace(/&quot;/g, '"')
      .replace(/ · $/, '')
      .trim();
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) => [...tr[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((td) => text(td[1]!)));
}

describe('EXT-07 clicks page: which days', () => {
  it('EXT-07: the last 7 days up to today by default; from alone runs to today, to alone starts 6 days before it', () => {
    expect(clicksRange({}, '2026-12-06')).toEqual({ from: '2026-11-30', to: '2026-12-06', note: null });
    expect(clicksRange({ from: '2026-12-01' }, '2026-12-06')).toEqual({ from: '2026-12-01', to: '2026-12-06', note: null });
    expect(clicksRange({ to: '2026-11-10' }, '2026-12-06')).toEqual({ from: '2026-11-04', to: '2026-11-10', note: null });
    expect(clicksRange({ from: ' ', to: '' }, '2026-12-06')).toEqual({ from: '2026-11-30', to: '2026-12-06', note: null });
  });

  it('EXT-07: days given the wrong way round are swapped; a date that is not one is said and left out', () => {
    expect(clicksRange({ from: '2026-12-05', to: '2026-12-01' }, '2026-12-06')).toEqual({ from: '2026-12-01', to: '2026-12-05', note: null });
    expect(clicksRange({ from: '2026-02-30', to: 'x' }, '2026-12-06')).toEqual({ from: '2026-11-30', to: '2026-12-06', note: 'فيه تاريخ مش صحيح: اتعرض اللي ينفع منه' });
  });

  it('EXT-07: a range longer than the site answers keeps its last 92 days, and says so', () => {
    expect(clicksRange({ from: '2026-09-06', to: '2026-12-06' }, '2026-12-06')).toEqual({ from: '2026-09-06', to: '2026-12-06', note: null });
    expect(clicksRange({ from: '2026-09-05', to: '2026-12-06' }, '2026-12-06')).toEqual({ from: '2026-09-06', to: '2026-12-06', note: 'المدى أطول من 92 يوم: اتعرض آخر 92 يوم منه' });
  });
});

describe('EXT-07 clicks page: what it shows', () => {
  /** A week with posts of each look, a digest, an older post, clicks from a platform a post did not go out on, and the archive's */
  async function week() {
    const s = setup();
    const { posts, at, tender, shows, siteAnswers } = s;
    tender(1, 'توريد أجهزة تكييف', 'المقاولات العامة و التوريدات');
    tender(2, 'برنامج حسابات', 'اجهزة حاساب و برمجيات');
    tender(3, 'رصف طريق', BUILDING);
    tender(4, 'توريد مولدات', null);
    tender(7, 'صيانة مبنى', COMPUTERS);
    shows('a1.png', 1, 'a');
    shows('b2.png', 2, 'b');
    shows('a3.png', 3, 'a');
    shows('full4.png', 4, 'full');
    // Published before the range: neither its post nor its clicks count for a design.
    publish(posts, at, { kind: 'free', tender: '7', platforms: ['facebook'], time: '2026-11-28T10:00' });
    publish(posts, at, { kind: 'free', tender: '1', platforms: ['telegram', 'facebook'], time: '2026-11-30T10:00', image: 'a1.png' });
    publish(posts, at, { kind: 'paid', tender: '2', platforms: ['telegram'], time: '2026-12-01T10:00', image: 'b2.png' });
    publish(posts, at, { kind: 'free', tender: '3', platforms: ['facebook'], time: '2026-12-02T10:00', image: 'a3.png' });
    publish(posts, at, { kind: 'free', tender: '4', platforms: ['instagram'], time: '2026-12-03T10:00', image: 'full4.png' });
    publish(posts, at, { kind: 'digest', tender: '3', platforms: ['telegram'], time: '2026-12-03T09:00' });
    siteAnswers(
      answer(
        [
          click(1, 'المقاولات العامة و التوريدات', 'facebook', 'free', 5, 2),
          click(1, 'المقاولات العامة و التوريدات', 'telegram', 'free', 3),
          click(1, 'المقاولات العامة و التوريدات', 'whatsapp', 'free', 2),
          click(2, 'اجهزة حاساب و برمجيات', 'telegram', 'paid', 8),
          click(3, BUILDING, 'facebook', 'free', 1),
          click(3, BUILDING, 'telegram', 'free', 4),
          click(4, null, 'instagram', 'free', 0, 1),
          click(7, COMPUTERS, 'facebook', 'free', 6),
        ],
        [
          { date: '2026-12-01', platform: 'telegram', clicks: 4, bots: 1 },
          { date: '2026-12-01', platform: 'facebook', clicks: 2, bots: 0 },
          { date: '2026-12-02', platform: 'telegram', clicks: 1, bots: 0 },
          { date: '2026-12-02', platform: 'whatsapp', clicks: 0, bots: 3 },
        ],
      ),
    );
    return { ...s, html: await s.render() };
  }

  it('EXT-07: asks the site for the last 7 days and names the system that answered, with the totals and the bots apart', async () => {
    const { html, asked } = await week();
    expect(asked).toEqual([{ from: '2026-11-30', until: '2026-12-06' }]);
    expect(html).toContain('<input type="date" name="from" value="2026-11-30">');
    expect(html).toContain('<input type="date" name="to" value="2026-12-06">');
    expect(html).toContain('<h2 class="range">الكليكات من الاتنين 30 نوفمبر 2026 لحد الأحد 6 ديسمبر 2026</h2>');
    expect([...html.matchAll(/<span class="pill[^"]*">([^<]*)<\/span>/g)].map((m) => m[1])).toEqual([
      'لينكات المناقصات: 29',
      'لينك الأرشيف: 7',
      'بوستات المناقصات اللي اتنشرت: 4',
      'فتحات بوتات معاينة اللينك (مش محسوبة): 7',
      'الأرقام من الموقع القديم',
    ]);
  });

  it('EXT-07: per platform, the tenders\' links free and paid apart and the archive link\'s, with the totals', async () => {
    const { html } = await week();
    expect(rows(section(html, 'مصادر الزيارات'))).toEqual([
      ['المنصة', 'مناقصات مجانية', 'مناقصات مدفوعة', 'لينك الأرشيف', 'الإجمالي'],
      ['تليجرام', '7', '8', '5', '20'],
      ['فيسبوك', '12', '0', '2', '14'],
      ['إنستجرام', '0', '0', '0', '0'],
      ['لينكدإن', '0', '0', '0', '0'],
      ['واتساب', '2', '0', '0', '2'],
      ['الإجمالي', '21', '8', '7', '36'],
    ]);
  });

  it('EXT-07, CNT-18: per design, counted as the weekly report counts (ADR-064), the best per post marked, the digest apart', async () => {
    const { html } = await week();
    const looks = section(html, 'أحسن تصميم');
    expect(rows(looks)).toEqual([
      ['الشكل', 'البوستات', 'الكليكات', 'للبوست'],
      ['تصميم A', '2', '9', '4.5'],
      ['تصميم B ⭐ الأعلى للبوست', '1', '8', '8'],
      ['صورة AI كاملة', '1', '0', '0'],
    ]);
    expect(looks.match(/class="best"/g)).toHaveLength(1);
    expect(looks).toContain('وكليكات تليجرام على مناقصات كانت كمان في ملخص 09:00 (مش محسوبة للتصميمات): 4');
  });

  it('EXT-07: every tender post\'s link, most clicks first, with its day, title and design, and "—" on a platform it did not go out on', async () => {
    const { html } = await week();
    expect(rows(section(html, 'كل لينك'))).toEqual([
      ['اليوم', '', 'المناقصة', 'تليجرام', 'فيسبوك', 'إنستجرام', 'لينكدإن', 'واتساب', 'الإجمالي'],
      ['الاتنين 30 نوفمبر', '', 'مناقصة 1 · توريد أجهزة تكييف · تصميم A', '3', '5', '—', '—', '—', '8'],
      ['التلات 1 ديسمبر', '', '🔒 مناقصة 2 · برنامج حسابات · تصميم B', '8', '—', '—', '—', '—', '8'],
      ['الأربع 2 ديسمبر', '', 'مناقصة 3 · رصف طريق · تصميم A', '—', '1', '—', '—', '—', '1'],
      ['الخميس 3 ديسمبر', '', 'مناقصة 4 · توريد مولدات · صورة AI كاملة', '—', '—', '0', '—', '—', '0'],
    ]);
  });

  it("EXT-07: the clicks no post of the range took are listed per tender, with its title and sector, apart from the designs'", async () => {
    const { html } = await week();
    expect(rows(section(html, 'كليكات تانية'))).toEqual([
      ['المناقصة', 'القطاع', 'تليجرام', 'فيسبوك', 'إنستجرام', 'لينكدإن', 'واتساب', 'الإجمالي'],
      ['مناقصة 7 · صيانة مبنى', COMPUTERS, '0', '6', '0', '0', '0', '6'],
      ['مناقصة 1 · توريد أجهزة تكييف', BUILDING, '0', '0', '0', '0', '2', '2'],
    ]);
  });

  it('EXT-07, RV90-01: a story carries no link (ADR-051): a post whose feed failed and whose story went out takes no click from that platform', async () => {
    const { posts, at, tender, shows, siteAnswers, render } = setup();
    tender(5, 'توريد كابلات', BUILDING);
    shows('a5.png', 5, 'a');
    at('2026-12-02T06:00');
    const id = posts.create({
      kind: 'free',
      endsAt: '2026-12-02T23:59',
      captions: { telegram: 'كابشن', instagram: 'كابشن' },
      image: 'a5.png',
      storyImage: 'a5-story.png',
      items: [{ kind: 'tender', id: '5' }],
      targets: [
        { platform: 'telegram', at: '2026-12-02T10:00' },
        { platform: 'instagram', at: '2026-12-02T10:00' },
      ],
    });
    posts.approve(id, 1, 'board', 'board');
    for (const t of posts.get(id)!.targets) {
      at(t.at);
      expect(posts.claim(t.id)).not.toBeNull();
      const feedFailed = t.platform === 'instagram' && t.format === 'feed';
      posts.settle(t.id, feedFailed ? { state: 'failed', error: 'رفض' } : { state: 'published', link: `https://example.test/${t.id}` });
    }
    expect(posts.get(id)!.targets.some((t) => t.platform === 'instagram' && t.format === 'story' && t.state === 'published')).toBe(true);
    siteAnswers(answer([click(5, BUILDING, 'telegram', 'free', 2), click(5, BUILDING, 'instagram', 'free', 3)]));
    const html = await render();
    expect(rows(section(html, 'كل لينك'))[1]).toEqual(['الأربع 2 ديسمبر', '', 'مناقصة 5 · توريد كابلات · تصميم A', '2', '—', '—', '—', '—', '2']);
    expect(rows(section(html, 'كليكات تانية'))[1]).toEqual(['مناقصة 5 · توريد كابلات', BUILDING, '0', '0', '3', '0', '0', '3']);
  });

  it("EXT-07, EXT-05: the archive link's clicks per day, the newest first, and the clicks per sector", async () => {
    const { html } = await week();
    expect(rows(section(html, 'لينك الأرشيف: كليكات كل يوم'))).toEqual([
      ['أرشيف يوم', 'تليجرام', 'فيسبوك', 'إنستجرام', 'لينكدإن', 'واتساب', 'الإجمالي'],
      ['الأربع 2 ديسمبر 2026', '1', '0', '0', '0', '0', '1'],
      ['التلات 1 ديسمبر 2026', '4', '2', '0', '0', '0', '6'],
    ]);
    expect(rows(section(html, 'الكليكات حسب القطاع'))).toEqual([
      ['القطاع', 'الكليكات'],
      [BUILDING, '15'],
      [COMPUTERS, '14'],
    ]);
  });

  it('EXT-07: another range is asked of the site as given; a range with no posts and no clicks says so, from the new system', async () => {
    const { render, asked, siteAnswers } = setup();
    siteAnswers(answer([], [], 'new'));
    const html = await render({ from: '2026-10-01', to: '2026-10-07' });
    expect(asked).toEqual([{ from: '2026-10-01', until: '2026-10-07' }]);
    expect(html).toContain('الأرقام من الموقع الجديد');
    expect(html).toContain('مفيش بوست مناقصة اتنشر في المدى ده.');
    expect(html).toContain('مفيش ولا كليك على لينك الأرشيف في المدى ده.');
    expect(section(html, 'كل لينك')).toBe('');
    expect(section(html, 'كليكات تانية')).toBe('');
  });

  it("EXT-07: a site that does not send the archive's clicks yet shows no archive number, and says so", async () => {
    const { render, siteAnswers } = setup();
    siteAnswers(answer([click(5, null, 'facebook', 'free', 2)]));
    const html = await render();
    expect(html).not.toContain('لينك الأرشيف: ');
    expect(rows(section(html, 'مصادر الزيارات'))[0]).toEqual(['المنصة', 'مناقصات مجانية', 'مناقصات مدفوعة', 'الإجمالي']);
    expect(section(html, 'لينك الأرشيف')).toContain('الموقع لسه مابيبعتش كليكات لينك الأرشيف.');
  });

  it('EXT-07: when the site does not answer, the page says so with no number at all, and the log has why', async () => {
    const { posts, at, tender, render, logs, siteAnswers } = setup();
    tender(1, 'توريد أجهزة تكييف', BUILDING);
    publish(posts, at, { kind: 'free', tender: '1', platforms: ['facebook'], time: '2026-12-02T10:00' });
    siteAnswers(new Error('The site did not answer in time'));
    const html = await render();
    expect(html).toContain(NO_ANSWER);
    expect(html).toContain('<form class="filters"');
    expect(html).not.toContain('<table');
    expect(html).not.toContain('class="pill');
    expect(logs).toEqual(['warn The clicks page for 2026-11-30 to 2026-12-06 has no numbers: the site did not answer them (The site did not answer in time)']);
  });

  it('EXT-07: the page is the board\'s "الإحصائيات" at /clicks, with its own style', async () => {
    const { page } = setup();
    expect([page.path, page.title]).toEqual([CLICKS_PATH, CLICKS_TITLE]);
    expect([CLICKS_PATH, CLICKS_TITLE]).toEqual(['/clicks', 'الإحصائيات']);
    expect((await page.render({})).style).toContain('.box');
  });
});
