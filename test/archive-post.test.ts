import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import { BACKUP_COPY_KEY } from '../src/engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { adminActions } from '../src/engine/posts/actions.ts';
import { createPosts, type Post, PostRefused, type Posts, type ReadyPost } from '../src/engine/posts/posts.ts';
import { actionsByKind, ARCHIVE_PATTERN, createArchivePost } from '../src/tenders/archive-post.ts';
import { ARCHIVE_CTA, ARCHIVE_OPENING, buildArchiveAltText, buildArchiveCaption, followLine, WHATSAPP_LINE } from '../src/tenders/content/caption.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { archiveHtml, archiveStoryHtml, archiveText } from '../src/tenders/render/archive.ts';
import { createRenderer, type Renderer, STORY_SIZE, WHATSAPP_NUMBER } from '../src/tenders/render/feed.ts';
import type { Archive } from '../src/tenders/site/contract.ts';

const DAY = '2026-11-26';
const SECRET = 'archive-secret-123';
const RULES: Config['archive'] = { platforms: ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'], from: '08:00', until: '15:00', minTenders: 50 };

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
  public_url: `https://www.tenderegypt.test/archive/${DAY}`,
};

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

function setup(options: { answers?: Answer[]; rules?: Config['archive']; follow?: Config['follow']; at?: string; render?: Renderer['render']; wrapPosts?: (posts: Posts) => Posts } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-archive-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);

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
    rows: () => db.prepare('SELECT day, outcome, tender_count, post_id, reason FROM archives').all(),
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

describe('CNT-08 the archive caption (ADR-025)', () => {
  it('is the list template: the date, the count, the top 3 sectors and the archive link, numbers from the endpoint', () => {
    const caption = buildArchiveCaption(ARCHIVE);
    const lines = [
      ARCHIVE_OPENING,
      '📅 الخميس 26 نوفمبر 2026',
      '🔢 1,237 مناقصة',
      'أكتر القطاعات:',
      '• المقاولات: 412',
      '• إدارة المرافق: 203',
      '• أجهزة طبية: 97',
      ARCHIVE_CTA,
      ARCHIVE.public_url,
      WHATSAPP_LINE,
    ];
    expect(caption.telegram).toBe(lines.join('\n'));
    expect(caption.feed).toBe([...lines, '#مناقصات_مصر #أرشيف_المناقصات #مناقصات'].join('\n'));
    // Only the top 3: the fourth sector's name and count are nowhere.
    expect(caption.feed).not.toContain('كتب وأدوات مكتبية');
  });

  it('leaves the sectors out, with their heading, when the answer has none', () => {
    const caption = buildArchiveCaption({ ...ARCHIVE, sectors: [] });
    expect(caption.telegram).not.toContain('أكتر القطاعات');
    expect(caption.telegram.split('\n')).toEqual([ARCHIVE_OPENING, '📅 الخميس 26 نوفمبر 2026', '🔢 1,237 مناقصة', ARCHIVE_CTA, ARCHIVE.public_url, WHATSAPP_LINE]);
  });
});

describe('CNT-08 the archive design', () => {
  it('shows only the endpoint values: the date, the count, the top 3 sectors with their counts, and the site', () => {
    expect(archiveText(ARCHIVE)).toEqual({
      date: 'الخميس 26 نوفمبر 2026',
      count: '1,237',
      sectors: [
        { name: 'المقاولات', count: '412', share: 100 },
        { name: 'إدارة المرافق', count: '203', share: 49 },
        { name: 'أجهزة طبية', count: '97', share: 24 },
      ],
      site: 'www.tenderegypt.test',
      whatsapp: WHATSAPP_NUMBER,
    });
    const html = archiveHtml(ARCHIVE);
    for (const value of ['الخميس 26 نوفمبر 2026', '1,237', 'المقاولات', '412', '203', '97', 'www.tenderegypt.test']) expect(html).toContain(value);
    expect(html).not.toContain('كتب وأدوات مكتبية');
    // Every digit in the page's text is one of the endpoint's numbers, its date, or the WhatsApp number.
    const shown = html
      .replace(/<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>|<[^>]+>/g, ' ')
      .match(/[\d,]+/g)!
      .filter((n) => /\d/.test(n));
    expect(new Set(shown)).toEqual(new Set(['26', '2026', '1,237', '412', '203', '97', WHATSAPP_NUMBER]));
  });

  it("escapes a sector's name, and reads braces in it as text, not as a slot", () => {
    const html = archiveHtml({ ...ARCHIVE, sectors: [{ name: '<b>{{date}}</b>', count: 5 }] });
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

    // The renderer refuses a post whose text does not fit (RenderError), so a PNG means every name was fitted.
    it('is a whole 1080×1350 PNG, a long sector name fitted rather than refused', async () => {
      const long = { ...ARCHIVE, sectors: [{ name: 'توريد وتركيب وصيانة أجهزة ومعدات التكييف والتبريد المركزي للمباني الحكومية والمستشفيات', count: 412 }, ...ARCHIVE.sectors.slice(1)] };
      const { png } = await renderer.render(archiveHtml(long));
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual({ width: 1080, height: 1350 });
    }, 30_000);

    it('fits a sector name of one word too long to cut at a word, so the day keeps its post (RV22-03)', async () => {
      const word = { ...ARCHIVE, sectors: [{ name: 'م'.repeat(120), count: 412 }, ...ARCHIVE.sectors.slice(1)] };
      const { png } = await renderer.render(archiveHtml(word));
      expect(png.readUInt32BE(16)).toBe(1080);
    }, 30_000);

    it('EXT-01 its story is a whole 1080×1920 PNG with the same values, a long sector name fitted (ADR-051)', async () => {
      const html = archiveStoryHtml(ARCHIVE);
      for (const value of ['الخميس 26 نوفمبر 2026', '1,237', 'المقاولات', '412', '203', '97', 'www.tenderegypt.test', WHATSAPP_NUMBER]) expect(html).toContain(value);
      const long = { ...ARCHIVE, sectors: [{ name: 'توريد وتركيب وصيانة أجهزة ومعدات التكييف والتبريد المركزي للمباني الحكومية والمستشفيات', count: 412 }, ...ARCHIVE.sectors.slice(1)] };
      const { png } = await renderer.render(archiveStoryHtml(long), STORY_SIZE);
      expect({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) }).toEqual(STORY_SIZE);
    }, 30_000);
  });
});

describe('CNT-08 asking for the archive', () => {
  it('asks only from ARCHIVE_FROM to ARCHIVE_UNTIL, every 30 minutes', async () => {
    const { archive, requests, at } = setup({ at: '07:59' });
    expect(ARCHIVE_PATTERN).toBe('0,30 * * * *');
    expect(await archive.check()).toEqual({ outcome: 'outside' });
    at('15:01');
    expect(await archive.check()).toEqual({ outcome: 'missing' });
    expect(requests).toEqual([]);
  });

  it("asks for today's date with the secret, and asks again while the site has no archive yet", async () => {
    const { archive, requests, at, posts, alerts, rows } = setup({ answers: [404, 404, ARCHIVE] });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(posts.list()).toEqual([]);
    at('09:00');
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
    const caption = buildArchiveCaption(ARCHIVE);
    expect(post).toMatchObject({
      kind: 'archive',
      endsAt: `${DAY}T23:59`,
      revision: 1,
      captions: { telegram: caption.telegram, facebook: caption.feed, whatsapp: caption.feed },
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
    expect(pages).toEqual([archiveHtml(ARCHIVE), archiveStoryHtml(ARCHIVE)]);
    expect(posts.list()[0]!.captions.telegram).toBe(buildArchiveCaption(ARCHIVE).telegram);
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
    const { archive, posts, rows, at, requests } = setup({ answers: [{ ...ARCHIVE, tender_count: 49, sectors: [{ name: 'المقاولات', count: 30 }] }] });
    expect(await archive.check()).toEqual({ outcome: 'too_few' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([{ day: DAY, outcome: 'too_few', tender_count: 49, post_id: null, reason: null }]);
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(requests).toHaveLength(1);
  });

  it('posts a day with exactly ARCHIVE_MIN_TENDERS tenders', async () => {
    const { archive } = setup({ answers: [{ ...ARCHIVE, tender_count: 50, sectors: [{ name: 'المقاولات', count: 50 }] }] });
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
  });

  it("posts a day's archive at most once: a later check, two at once, or a restart make no second post", async () => {
    const { archive, posts, at, restart, requests } = setup();
    const [a, b] = await Promise.all([archive.check(), archive.check()]);
    expect(a).toEqual(b);
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(await restart().check()).toEqual({ outcome: 'done' });
    expect(posts.list()).toHaveLength(1);
    expect(requests).toHaveLength(1);
    // Even when the admin rejected it: the day stays done.
    posts.reject(1, 1, 'board');
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'done' });
  });

  it('asks again the next day: each Cairo day has its own archive post and image', async () => {
    const next = { ...ARCHIVE, date: '2026-11-27', public_url: 'https://www.tenderegypt.test/archive/2026-11-27' };
    const { archive, posts, at, requests, dataDir } = setup({ answers: [ARCHIVE, next] });
    await archive.check();
    at('08:00', '2026-11-27');
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
    expect(requests[1]!.url).toContain('date=2026-11-27');
    expect(posts.list().map((p) => [p.items[0]!.id, p.endsAt, p.image])).toEqual([
      [DAY, `${DAY}T23:59`, path.join(dataDir, 'images', DAY, 'archive.png')],
      ['2026-11-27', '2026-11-27T23:59', path.join(dataDir, 'images', '2026-11-27', 'archive.png')],
    ]);
  });
});

describe('CNT-08 when the archive does not come', () => {
  it('gives up at the last check of the window and tells the admin once', async () => {
    const { archive, at, alerts, rows, logged } = setup({ answers: [404], at: '14:30' });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    expect(alerts).toEqual([]);
    at('15:00');
    expect(await archive.check()).toEqual({ outcome: 'missing' });
    expect(alerts).toEqual([expect.stringContaining(`مفيش بوست أرشيف النهارده: the site had no archive for ${DAY} by 15:00`)]);
    expect(rows()).toMatchObject([{ day: DAY, outcome: 'missing', post_id: null }]);
    expect(logged.at(-1)).toContain('No archive post today');
  });

  it('tells the admin once when the window passed with the day undecided: the program was stopped at its last check (RV22-01)', async () => {
    const { archive, at, alerts, rows, requests } = setup({ at: '16:10' });
    expect(await archive.check()).toEqual({ outcome: 'missing' });
    expect(alerts).toEqual(['مفيش بوست أرشيف النهارده: no archive post was made by 15:00: the program was stopped, or its last check did not finish']);
    expect(rows()).toMatchObject([{ day: DAY, outcome: 'missing', post_id: null }]);
    at('16:30');
    expect(await archive.check()).toEqual({ outcome: 'done' });
    expect(alerts).toHaveLength(1);
    expect(requests).toEqual([]);
  });

  it('points at the endpoint and SITE_API_URL when the site never had the archive (RV22-05)', async () => {
    const { archive, alerts } = setup({ answers: [404], at: '15:00' });
    await archive.check();
    expect(alerts[0]).toContain('check that the site serves /api/social/archive and SITE_API_URL');
  });

  it('counts the last check from the window, not the clock: 14:45 is not the last when the window ends at 15:00', async () => {
    const { archive, at } = setup({ answers: [404], at: '14:45' });
    expect(await archive.check()).toEqual({ outcome: 'waiting' });
    at('15:00');
    expect(await archive.check()).toEqual({ outcome: 'missing' });
  });

  it('asks again after a site that does not answer, telling the admin only of a refusal or a broken answer, once a day', async () => {
    const { archive, at, alerts, logged } = setup({ answers: [500, new Error('connection reset'), 401, 401, ARCHIVE] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toEqual([]);
    at('09:00');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    at('09:30');
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('401');
    at('10:00');
    expect(await archive.check()).toMatchObject({ outcome: 'posted' });
    expect(logged.join('\n')).not.toContain(SECRET);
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
    const { archive, at, alerts, rows } = setup({ answers: [broken] });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(alerts).toHaveLength(1);
    at('15:00');
    expect(await archive.check()).toEqual({ outcome: 'missing' });
    expect(alerts).toHaveLength(2);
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
    at('08:30');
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
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    // The retry takes the first names: no file is left from the refused try.
    expect(posts.list()[0]!.image).toBe(image);
    expect(posts.list()[0]!.storyImage).toBe(story);
  });

  it('EXT-01 makes no post, and keeps no image, when its story cannot be made; the next check tries again', async () => {
    let fail = true;
    const { archive, at, posts, dataDir } = setup({
      render: async (html) => {
        if (fail && html === archiveStoryHtml(ARCHIVE)) throw new Error('the browser closed');
        return { png: Buffer.from('archive png'), titleLines: 1 };
      },
    });
    expect(await archive.check()).toEqual({ outcome: 'failed' });
    expect(posts.list()).toEqual([]);
    expect(existsSync(path.join(dataDir, 'images', DAY, 'archive.png'))).toBe(false);
    fail = false;
    at('08:30');
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.list()[0]!.storyImage).toBe(path.join(dataDir, 'images', DAY, 'archive-story.png'));
  });
});

describe('CNT-08 the admin actions on the archive post', () => {
  it('names the archive post, and refuses swap and new image for it', async () => {
    const { archive, posts } = setup();
    await archive.check();
    const post = posts.list()[0]!;
    expect(archive.actions.describe!(post)).toBe('أرشيف يوم الخميس 26 نوفمبر 2026 · 1,237 مناقصة');
    expect(archive.actions.headline!(post)).toEqual({ title: 'أرشيف يوم الخميس 26 نوفمبر 2026', tags: [{ text: 'الأرشيف' }, { text: '1,237 مناقصة' }] });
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
    at('10:47');
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(logged).toEqual(['No archive post yet: every archive platform is switched off on the board; a check of the window makes it once one is on']);
    posts.setPlatformSwitch('facebook', true);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
    expect(posts.get(1)!.targets.map((t) => `${t.platform} ${t.format}`)).toEqual(['facebook feed', 'facebook story']);
  });

  it('every archive platform still switched off when the window has passed: the day is decided missing with that reason, and nobody is alerted (RV51-01)', async () => {
    const { archive, posts, rows, alerts, logged, at } = setup({ at: '14:30', rules: { ...RULES, platforms: ['telegram'] } });
    posts.setPlatformSwitch('telegram', false);
    expect(await archive.check()).toEqual({ outcome: 'off' });
    at('15:30');
    expect(await archive.check()).toEqual({ outcome: 'missing' });
    expect(rows()).toMatchObject([{ outcome: 'missing', reason: 'every archive platform was switched off on the board until 15:00' }]);
    expect(alerts).toEqual([]);
    expect(logged.at(-1)).toBe('No archive post today: every archive platform was switched off on the board until 15:00');
    posts.setPlatformSwitch('telegram', true);
    expect(await archive.check()).toEqual({ outcome: 'done' });
  });

  it('every archive platform switched off while the post is made, even at the last check: off, the day undecided, no image kept (RV48-03)', async () => {
    let turn = () => {};
    const { archive, posts, rows, alerts, dataDir } = setup({
      at: '15:00',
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
    expect(await archive.check()).toEqual({ outcome: 'off' });
    expect(posts.list()).toEqual([]);
    expect(rows()).toEqual([]);
    expect(alerts).toEqual([]);
    expect(existsSync(path.join(dataDir, 'images', DAY, 'archive.png'))).toBe(false);

    turn = () => {};
    posts.setPlatformSwitch('facebook', true);
    expect(await archive.check()).toEqual({ outcome: 'posted', postId: 1 });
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
      expect(captions[platform], platform).toBe(platform === 'telegram' ? buildArchiveCaption(ARCHIVE, followLine(platform, FOLLOW)).telegram : buildArchiveCaption(ARCHIVE, followLine(platform, FOLLOW)).feed);
    }
    expect(captions.telegram!.split('\n').at(-1)).toBe('تابعنا كمان على: فيسبوك https://www.facebook.com/TenderEgypt');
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
    const base = buildArchiveCaption(ARCHIVE).telegram.length;
    const long: Archive = { ...ARCHIVE, sectors: [{ name: `المقاولات${'ا'.repeat(1024 - base - line.length)}`, count: 412 }, ...ARCHIVE.sectors.slice(1)] };
    expect(buildArchiveCaption(long).telegram.length).toBe(1024 - line.length);
    expect(buildArchiveCaption(long, line).telegram.length).toBe(1025);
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
