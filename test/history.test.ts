import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MAX_HISTORY_DAYS } from '../src/engine/board/history.ts';
import type { RestoreItem } from '../src/engine/board/page.ts';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { createPosts, type Posts } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

// Times on the page are local, as in the program, where main sets Cairo; CI runs in UTC.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

const ITEMS: RestoreItem[] = [{ kind: 'tender', label: 'مناقصات', field: 'أرقام المناقصات', parse: (text) => (/^\d+$/.test(text.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))) ? text.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)) : null) }];

/**
 * Two days of posts made through the posts' own actions, as the program makes them: on 2026-11-29 one published; on
 * 2026-11-30 one rejected from the bot, one whose approval closed, one approved on the board and published, and one
 * approved from the bot whose WhatsApp failed after its Instagram caption was edited.
 */
function twoDays() {
  let now = new Date('2026-11-29T09:00');
  const at = (t: string) => (now = new Date(t));
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
  const make = (id: string, targets: { platform: 'telegram' | 'facebook' | 'instagram' | 'whatsapp' | 'linkedin'; at: string }[]) =>
    posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id }], targets, captions: { telegram: 'ت', facebook: 'ف', instagram: 'إ', whatsapp: 'و', linkedin: 'ل' } }));
  const out = (postId: number, platform: string, outcome: Parameters<Posts['settle']>[1]) => {
    const t = posts.get(postId)!.targets.find((x) => x.platform === platform)!;
    expect(posts.claim(t.id)).not.toBeNull();
    posts.settle(t.id, outcome);
  };

  const old = make('100', [{ platform: 'linkedin', at: '2026-11-29T17:00' }]);
  posts.approve(old, 1, 'board', 'board');
  at('2026-11-29T17:00');
  out(old, 'linkedin', { state: 'published', link: 'https://www.linkedin.com/feed/update/1' });

  at('2026-11-30T10:00');
  const rejected = make('200', [
    { platform: 'telegram', at: '2026-11-30T14:30' },
    { platform: 'facebook', at: '2026-11-30T14:30' },
  ]);
  at('2026-11-30T11:12');
  posts.reject(rejected, 1, 'bot');
  at('2026-11-30T12:00');
  const late = make('300', [{ platform: 'facebook', at: '2026-11-30T17:30' }]);
  at('2026-11-30T15:30');
  const done = make('400', [
    { platform: 'telegram', at: '2026-11-30T22:00' },
    { platform: 'facebook', at: '2026-11-30T22:00' },
  ]);
  at('2026-11-30T15:52');
  posts.approve(done, 1, 'board', 'board');
  at('2026-11-30T15:41');
  const failed = make('500', [
    { platform: 'facebook', at: '2026-11-30T20:00' },
    { platform: 'instagram', at: '2026-11-30T20:00' },
  ]);
  at('2026-11-30T15:58');
  posts.setCaption(failed, 1, 'instagram', 'إنستجرام بعد التعديل', 'board');
  at('2026-11-30T16:01');
  posts.setPlatforms(failed, 2, ['facebook', 'instagram', 'whatsapp'], 'board');
  at('2026-11-30T16:05');
  posts.approve(failed, 3, 'bot', 'bot');
  at('2026-11-30T17:01');
  posts.expire();
  at('2026-11-30T20:00');
  out(failed, 'facebook', { state: 'published', link: 'https://www.facebook.com/1/posts/2' });
  out(failed, 'instagram', { state: 'published', link: 'https://www.instagram.com/p/abc/' });
  at('2026-11-30T20:02');
  out(failed, 'whatsapp', { state: 'failed', error: 'واتساب طلب <b>login</b> تاني', screenshot: 'C:/data/s.png' });
  at('2026-11-30T22:00');
  out(done, 'telegram', { state: 'published', link: 'https://t.me/c/1/10' });
  out(done, 'facebook', { state: 'published', link: 'https://www.facebook.com/1/posts/3' });
  at('2026-11-30T23:00');
  return { db, posts, at, ids: { old, rejected, late, done, failed } };
}

function boardOf(posts: Posts, describe?: (post: { id: number; items: { id: string }[] }) => string) {
  const app = buildBoardServer({ version: 't', posts, restoreItems: ITEMS, searchLabel: 'رقم المناقصة', ...(describe ? { actions: { describe } } : {}) });
  cleanup.push(() => app.close());
  return async (url: string) => {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(200);
    return res.body;
  };
}

/** The post's row and its record */
const rowOf = (html: string, id: number) => {
  const start = html.indexOf(`<tr data-post="${id}">`);
  if (start < 0) return '';
  const end = html.indexOf('</tr>', html.indexOf(`<tr class="record" id="record-${id}"`));
  return html.slice(start, end);
};
const postsIn = (html: string) => [...html.matchAll(/<tr data-post="(\d+)">/g)].map((m) => Number(m[1]));

describe('APR-06 what the history page needs from the posts', () => {
  it('gives the posts of the days asked by their first time, newest first, filtered by platform and state', () => {
    const { posts, ids } = twoDays();
    const day = (q: Partial<Parameters<Posts['history']>[0]> = {}) => posts.history({ from: '2026-11-30', to: '2026-11-30', ...q }).map((p) => p.id);
    expect(day()).toEqual([ids.done, ids.failed, ids.late, ids.rejected]);
    expect(posts.history({ from: '2026-11-29', to: '2026-11-30' }).map((p) => p.id)).toEqual([ids.done, ids.failed, ids.late, ids.rejected, ids.old]);
    expect(day({ platform: 'telegram' })).toEqual([ids.done, ids.rejected]);
    expect(day({ states: ['failed', 'unknown'] })).toEqual([ids.failed]);
    // Both asked: the same target is on the platform and in the state.
    expect(day({ platform: 'whatsapp', states: ['published'] })).toEqual([]);
    expect(day({ states: [] })).toEqual([]);
  });

  it('finds every post built on an item, whatever its day; a null kind is any kind', () => {
    const { posts, ids, at } = twoDays();
    at('2026-12-02T09:00');
    const again = posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id: '100' }], targets: [{ platform: 'telegram', at: '2026-12-02T18:00' }] }));
    expect(posts.history({ from: '2026-11-30', to: '2026-11-30', items: [{ kind: 'tender', id: '100' }] }).map((p) => p.id)).toEqual([again, ids.old]);
    expect(posts.history({ from: '2026-11-30', to: '2026-11-30', items: [{ kind: null, id: '500' }] }).map((p) => p.id)).toEqual([ids.failed]);
    expect(posts.history({ from: '2026-11-30', to: '2026-11-30', items: [{ kind: 'archive', id: '500' }] })).toEqual([]);
    expect(posts.history({ from: '2026-11-30', to: '2026-11-30', items: [] })).toEqual([]);
  });

  it('says the nearest days with a post before and after a day', () => {
    const { posts } = twoDays();
    expect(posts.nearDays('2026-11-30')).toEqual({ before: '2026-11-29', after: null });
    expect(posts.nearDays('2026-11-29')).toEqual({ before: null, after: '2026-11-30' });
    expect(posts.nearDays('2026-11-15')).toEqual({ before: null, after: '2026-11-29' });
  });

  it("gives each post's events oldest first, with the platform of each target's", () => {
    const { posts, ids } = twoDays();
    const events = posts.events([ids.rejected, ids.done]);
    expect(events.get(ids.rejected)!.map((e) => [e.action, e.platform, e.source])).toEqual([
      ['created', null, 'idea'],
      ['rejected', 'telegram', 'bot'],
      ['rejected', 'facebook', 'bot'],
    ]);
    expect(events.get(ids.done)!.at(-1)).toMatchObject({ action: 'published', platform: 'facebook', detail: { link: 'https://www.facebook.com/1/posts/3' } });
    expect(posts.events([])).toEqual(new Map());
  });
});

describe('APR-06 the history page', () => {
  it("shows today by default: each post's time, the idea's line, each platform with its state and link, and who decided", async () => {
    const { posts, ids } = twoDays();
    const html = await boardOf(posts, (p) => `مناقصة ${p.items[0]!.id}`)('/history');
    expect(html).toContain('<h2>الاتنين 30 نوفمبر 2026</h2>');
    expect(postsIn(html)).toEqual([ids.done, ids.failed, ids.late, ids.rejected]);
    const done = rowOf(html, ids.done);
    expect(done).toContain('<td class="time">10:00 م</td>');
    expect(done).toContain('<b>مناقصة 400</b><span>بوست 4</span>');
    expect(done).toContain('<div class="p"><span class="pn p-telegram">تليجرام</span> <span class="s published"><span class="mark m-ok" aria-hidden="true">✓</span> اتنشر</span> <a href="https://t.me/c/1/10" target="_blank" rel="noreferrer">اللينك</a></div>');
    expect(done).toContain('<td class="why decided">اتوافق عليه من البورد · 3:52 م</td>');
    expect(rowOf(html, ids.failed)).toContain('<td class="why decided">اتوافق عليه من تليجرام · 4:05 م</td>');
    expect(html).toContain('<span class="pill published">اتنشر 2</span><span class="pill rejected">اترفض 1</span><span class="pill expired">فات ميعاده 1</span><span class="pill failed">فشل 1</span>');
  });

  it('shows rejected posts and those whose approval closed, with the reason, and a failure with its error', async () => {
    const { posts, ids } = twoDays();
    const html = await boardOf(posts)('/history');
    expect(rowOf(html, ids.rejected)).toContain('<span class="s rejected"><span class="mark m-off" aria-hidden="true">✗</span> اترفض</span>');
    expect(rowOf(html, ids.rejected)).toContain('<td class="why decided">اترفض من تليجرام · 11:12 ص</td>');
    expect(rowOf(html, ids.late)).toContain('<span class="s expired"><span class="mark m-late" aria-hidden="true">✗</span> الموافقة فاتت</span>');
    expect(rowOf(html, ids.late)).toContain('<td class="why decided">ماحدش وافق لحد 5:00 م</td>');
    expect(rowOf(html, ids.failed)).toContain('<span class="pn p-whatsapp">واتساب</span> <span class="s failed"><span class="mark m-bad" aria-hidden="true">✗</span> فشل</span> <span class="why">واتساب طلب &lt;b&gt;login&lt;/b&gt; تاني</span>');
  });

  it("FIX-07, RV52-01: a post's image opens in the viewer with the captions of all its platforms, a rejected post's too", async () => {
    const { posts, ids } = twoDays();
    const html = await boardOf(posts)('/history');
    const row = rowOf(html, ids.rejected);
    expect(row).toContain(`<a class="thumb" href="/posts/${ids.rejected}/image?r=1" target="_blank" data-viewer`);
    const captions = /<template class="viewer-captions">(.*?)<\/template>/.exec(row)![1]!;
    expect(captions).toBe('<div class="cap p-telegram"><h4><span class="pn p-telegram">تليجرام</span></h4><pre>ت</pre></div><div class="cap p-facebook"><h4><span class="pn p-facebook">فيسبوك</span></h4><pre>ف</pre></div>');
    expect(html).toContain('<dialog');
  });

  it("opens a post's record from its events: created, edited, approved from the bot, published with links, failed", async () => {
    const { posts, ids } = twoDays();
    const html = await boardOf(posts)('/history');
    const row = rowOf(html, ids.failed);
    expect(row).toContain(`<button type="button" class="rec-btn" data-record="${ids.failed}" aria-expanded="false">السجل</button>`);
    expect(row).toContain(`<tr class="record" id="record-${ids.failed}" hidden>`);
    const lines = [...row.matchAll(/<li class="([a-z]*)"><span class="at">([^<]*)<\/span>(.*?)<\/li>/g)].map((m) => `${m[2]} ${m[3]}`);
    expect(lines).toEqual([
      '3:41 م البوست اتعمل لـ فيسبوك وإنستجرام على 500',
      '3:58 م كابشن إنستجرام اتعدّل من البورد',
      '4:01 م المنصات اتغيّرت من البورد: اتضاف واتساب',
      '4:05 م اتوافق عليه على فيسبوك وإنستجرام وواتساب من تليجرام',
      '8:00 م اتنشر على فيسبوك <a href="https://www.facebook.com/1/posts/2" target="_blank" rel="noreferrer">اللينك</a>',
      '8:00 م اتنشر على إنستجرام <a href="https://www.instagram.com/p/abc/" target="_blank" rel="noreferrer">اللينك</a>',
      '8:02 م فشل على واتساب: واتساب طلب &lt;b&gt;login&lt;/b&gt; تاني (صورة الشاشة محفوظة)',
    ]);
    expect(rowOf(html, ids.late)).toContain('<span class="at">5:01 م</span>فات ميعاد الموافقة على فيسبوك (كان 5:00 م)');
    expect(rowOf(html, ids.rejected)).toContain('<span class="at">11:12 ص</span>اترفض على تليجرام وفيسبوك من تليجرام');
  });

  it('goes to the days before and after that have posts, keeping the filters', async () => {
    const { posts } = twoDays();
    const get = boardOf(posts);
    const today = await get('/history?platform=linkedin&state=published');
    expect(today).toContain('<a href="/history?from=2026-11-29&amp;to=2026-11-29&amp;platform=linkedin&amp;state=published">→ الأحد 29 نوفمبر</a>');
    const before = await get('/history?from=2026-11-29&to=2026-11-29');
    expect(before).toContain('<h2>الأحد 29 نوفمبر 2026</h2>');
    expect(before).toContain('<a href="/history?from=2026-11-30&amp;to=2026-11-30">الاتنين 30 نوفمبر ←</a>');
    // A day with none is shown so, with its neighbours.
    const empty = await get('/history?from=2026-11-20&to=2026-11-20');
    expect(empty).toContain('مفيش بوستات اليوم ده');
    expect(empty).toContain('الأحد 29 نوفمبر ←');
  });

  it('shows a range of days one after another, newest first, with the platform and state filters', async () => {
    const { posts, ids } = twoDays();
    const get = boardOf(posts);
    const range = await get('/history?from=2026-11-01&to=2026-11-30&state=published');
    expect(range.indexOf('الاتنين 30 نوفمبر 2026')).toBeLessThan(range.indexOf('الأحد 29 نوفمبر 2026'));
    expect(postsIn(range)).toEqual([ids.done, ids.failed, ids.old]);
    expect(range).toContain('<option value="published" selected>اتنشر</option>');
    expect(postsIn(await get('/history?from=2026-11-30&to=2026-11-29&platform=whatsapp'))).toEqual([ids.failed]);
    expect(await get('/history?from=2026-11-01&to=2026-11-10')).toContain('مفيش بوستات في المدى ده');
  });

  it(`cuts a range to the last ${MAX_HISTORY_DAYS} days, and says when a date or a search cannot be read`, async () => {
    const { posts } = twoDays();
    const get = boardOf(posts);
    const long = await get('/history?from=2026-01-01&to=2026-11-30');
    expect(long).toContain(`المدى أطول من ${MAX_HISTORY_DAYS} يوم: اتعرض آخر ${MAX_HISTORY_DAYS} يوم منه`);
    expect(long).toContain('<input type="date" name="from" value="2026-10-31">');
    const bad = await get('/history?from=2026-02-30');
    expect(bad).toContain('فيه تاريخ مش صحيح');
    expect(bad).toContain('<h2>الاتنين 30 نوفمبر 2026</h2>');
    const word = await get('/history?item=%3Cscript%3E');
    expect(word).toContain('&quot;&lt;script&gt;&quot; مش رقم المناقصة');
    expect(word).not.toContain('<script>"');
  });

  it("searches by the tender number as the idea reads it, whatever the day, and names what it found", async () => {
    const { posts, ids, at } = twoDays();
    at('2026-12-02T09:00');
    const again = posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id: '100' }], targets: [{ platform: 'telegram', at: '2026-12-02T18:00' }] }));
    const html = await boardOf(posts)('/history?item=%D9%A1%D9%A0%D9%A0');
    expect(html).toContain('<label class="search">رقم المناقصة<input type="search" name="item" value="١٠٠"');
    expect(html).toContain('كل البوستات اللي فيها ١٠٠');
    expect(postsIn(html)).toEqual([again, ids.old]);
    expect(html).toContain('<td class="time">النهارده 6:00 م</td>');
    expect(html).toContain('<td class="time">الأحد 29 نوفمبر 5:00 م</td>');
    expect(await boardOf(posts)('/history?item=999')).toContain('مفيش بوست فيه ده');
  });

  it('is read only: nothing on it changes a post, and every text put in it is escaped', async () => {
    const { posts } = twoDays();
    const html = await boardOf(posts, () => '<img src=x onerror=alert(1)>')('/history');
    expect(html).not.toMatch(/hx-(post|put|patch|delete)/);
    expect(html).not.toMatch(/method="post"/i);
    expect(html).toContain('<form class="filters" method="get" action="/history">');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it("is linked from the board's header and from \"اتنشر النهارده\"", async () => {
    const { posts } = twoDays();
    const get = boardOf(posts);
    const board = await get('/');
    expect(board).toContain('<nav><a href="/" class="here" aria-current="page">بورد الموافقة</a><a href="/history">التاريخ</a></nav>');
    const published = board.slice(board.indexOf('<section class="group published">'), board.indexOf('<section class="group attention">'));
    expect(published).toContain('<a class="more" href="/history">كل اللي اتنشر قبل كده في التاريخ ←</a>');
    expect(await get('/history')).toContain('<nav><a href="/">بورد الموافقة</a><a href="/history" class="here" aria-current="page">التاريخ</a></nav>');
  });
});

describe('APR-06 review batch 45', () => {
  function onePost() {
    let now = new Date('2026-12-01T09:00');
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const id = posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id: '700' }], targets: [{ platform: 'telegram', at: '2026-12-01T10:00' }] }));
    const target = () => posts.get(id)!.targets[0]!;
    return { db, posts, id, target, at: (t: string) => (now = new Date(t)) };
  }

  it('RV45-01: a failed post given a new time waits for approval again, and says nobody approved once that closes', async () => {
    const { posts, id, target, at } = onePost();
    posts.approve(id, 1, 'board', 'board');
    at('2026-12-01T10:00');
    posts.claim(target().id);
    posts.settle(target().id, { state: 'failed', error: 'Graph 500' });
    at('2026-12-01T12:00');
    posts.setTime(id, 1, 'telegram', '2026-12-01T20:00', 'board');
    const get = boardOf(posts);
    expect(await get('/history?from=2026-12-01&to=2026-12-01')).toContain('<td class="why decided">مستني الموافقة</td>');
    at('2026-12-01T19:31');
    posts.expire();
    expect(await get('/history?from=2026-12-01&to=2026-12-01')).toContain('<td class="why decided">ماحدش وافق لحد 7:30 م</td>');
  });

  it('RV45-02: the search finds a post by a tender swapped out of it, as well as the one swapped in', async () => {
    const { posts, id } = onePost();
    posts.replaceContent(id, 1, { items: [{ kind: 'tender', id: '701' }] }, 'board', 'item swapped');
    expect(posts.history({ from: '2026-12-01', to: '2026-12-01', items: [{ kind: 'tender', id: '700' }] }).map((p) => p.id)).toEqual([id]);
    expect(posts.history({ from: '2026-12-01', to: '2026-12-01', items: [{ kind: 'tender', id: '701' }] }).map((p) => p.id)).toEqual([id]);
    expect(posts.history({ from: '2026-12-01', to: '2026-12-01', items: [{ kind: 'archive', id: '700' }] })).toEqual([]);
    expect(posts.history({ from: '2026-12-01', to: '2026-12-01', items: [{ kind: null, id: '700' }] }).map((p) => p.id)).toEqual([id]);
    expect(await boardOf(posts)('/history?item=700')).toContain('اتبدّل من البورد: 700 بـ 701');
  });

  it('RV45-03: a retry is recorded with why the attempt before it failed, and the record says so', async () => {
    const { posts, id, target, at } = onePost();
    posts.approve(id, 1, 'board', 'board');
    at('2026-12-01T10:00');
    posts.claim(target().id);
    at('2026-12-01T10:01');
    expect(posts.retry(target().id, 2, 'Graph 500')).toBe('go');
    posts.settle(target().id, { state: 'published', link: 'https://t.me/c/1/2' });
    expect(posts.events([id]).get(id)!.find((e) => e.action === 'retrying')!.detail).toEqual({ attempt: 2, error: 'Graph 500' });
    expect(await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01')).toContain('<span class="at">10:01 ص</span>محاولة رقم 2 على تليجرام (اللي قبلها فشلت: Graph 500)');
  });

  it('RV45-04: on a narrow screen, where rows are blocks, a closed record stays hidden', async () => {
    const { posts } = onePost();
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    const narrow = html.slice(html.indexOf('@media (max-width: 900px)'));
    expect(narrow.indexOf('#history tr[hidden] { display: none; }')).toBeGreaterThan(narrow.indexOf('#history tr, #history td { display: block; }'));
  });

  it('RV45-05: only http(s) links become links, escaped inside href, on the platform and in the record', async () => {
    const { posts, id, target, at } = onePost();
    posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id: '702' }], targets: [{ platform: 'facebook', at: '2026-12-01T10:00' }] }));
    posts.approve(id, 1, 'board', 'board');
    posts.approve(id + 1, 1, 'board', 'board');
    at('2026-12-01T10:00');
    posts.claim(target().id);
    posts.settle(target().id, { state: 'published', link: 'javascript:alert(1)' });
    const other = posts.get(id + 1)!.targets[0]!;
    posts.claim(other.id);
    posts.settle(other.id, { state: 'published', link: 'https://x.test/?a=1&b="2"' });
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(html).not.toContain('javascript:');
    expect(html).not.toMatch(/href="data:/);
    expect(html.match(/<a href="https:\/\/x\.test\/\?a=1&amp;b=&quot;2&quot;" target="_blank" rel="noreferrer">اللينك<\/a>/g)).toHaveLength(2);
  });
});

describe("EXT-01 a post's stories on the history page (ADR-051, ADR-052)", () => {
  /** A post at 10:00 on Facebook and Instagram with its story image, on 2026-12-01 */
  function withStory(id = '800') {
    let now = new Date('2026-12-01T09:00');
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const make = (item: string) =>
      posts.create(
        ready({
          endsAt: '2026-12-31T23:59',
          items: [{ kind: 'tender', id: item }],
          storyImage: 'C:/data/images/1-story.png',
          targets: [
            { platform: 'facebook', at: '2026-12-01T10:00' },
            { platform: 'instagram', at: '2026-12-01T10:00' },
          ],
        }),
      );
    const post = make(id);
    const target = (postId: number, platform: string, format: string) => posts.get(postId)!.targets.find((t) => t.platform === platform && t.format === format)!;
    const out = (postId: number, platform: string, format: string, outcome: Parameters<Posts['settle']>[1]) => {
      const t = target(postId, platform, format);
      expect(posts.claim(t.id)).not.toBeNull();
      posts.settle(t.id, outcome);
    };
    return { posts, post, make, out, at: (t: string) => (now = new Date(t)) };
  }
  const record = (html: string, id: number) => [...rowOf(html, id).matchAll(/<li class="[^"]*"><span class="at">([^<]*)<\/span>(.*?)<\/li>/g)].map((m) => `${m[1]} ${m[2]!.replace(/<[^>]+>/g, '')}`);

  it('shows each story beside its post, at its post\'s time, with its own state and link', async () => {
    const { posts, post, out, at } = withStory();
    posts.approve(post, 1, 'board', 'board');
    at('2026-12-01T10:00');
    out(post, 'facebook', 'feed', { state: 'published', link: 'https://www.facebook.com/1/posts/2' });
    out(post, 'instagram', 'feed', { state: 'published', link: 'https://www.instagram.com/p/abc/' });
    at('2026-12-01T10:01');
    out(post, 'facebook', 'story', { state: 'published', link: 'https://www.facebook.com/stories/1/888' });
    out(post, 'instagram', 'story', { state: 'failed', error: 'إنستجرام رفض: <b>x</b>' });
    const row = rowOf(await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01'), post);
    expect(row).toContain('<td class="time">10:00 ص</td>');
    expect(row).toContain(
      '<div class="p">ستوري <span class="pn p-facebook">فيسبوك</span> <span class="s published"><span class="mark m-ok" aria-hidden="true">✓</span> اتنشر</span> <a href="https://www.facebook.com/stories/1/888" target="_blank" rel="noreferrer">اللينك</a></div>',
    );
    expect(row).toContain('<div class="p">ستوري <span class="pn p-instagram">إنستجرام</span> <span class="s failed">');
    expect(row).toContain('<span class="why">إنستجرام رفض: &lt;b&gt;x&lt;/b&gt;</span>');
    // A story a minute after its post is at the post's time: no time of its own.
    expect(row).not.toContain('<span class="why">10:01');
    expect(record(row, post).slice(0, 2)).toEqual(['9:00 ص البوست اتعمل لـ فيسبوك وإنستجرام وستوري فيسبوك وإنستجرام على 800', '9:00 ص اتوافق عليه على فيسبوك وإنستجرام وستوري فيسبوك وإنستجرام من البورد']);
  });

  it('records a time moving the stories, a story given its own time, and the stories taken off with the post kept', async () => {
    const { posts, post, out, at } = withStory();
    at('2026-12-01T09:05');
    posts.setTimes(post, 1, '2026-12-01T11:00', 'board');
    posts.approve(post, 2, 'board', 'board');
    at('2026-12-01T11:00');
    out(post, 'facebook', 'feed', { state: 'published', link: 'https://www.facebook.com/1/posts/2' });
    out(post, 'instagram', 'feed', { state: 'published', link: 'https://www.instagram.com/p/abc/' });
    at('2026-12-01T11:01');
    out(post, 'facebook', 'story', { state: 'published', link: 'https://www.facebook.com/stories/1/888' });
    out(post, 'instagram', 'story', { state: 'failed', error: 'إنستجرام رد بخطأ 500' });
    at('2026-12-01T11:30');
    posts.setTime(post, 2, 'instagram', '2026-12-01T13:00', 'board', 'story');
    expect(rowOf(await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01'), post)).toContain('<td class="why decided">مستني الموافقة</td>');
    at('2026-12-01T11:40');
    posts.dropStories(post, 3, 'board');
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(record(html, post)).toEqual([
      '9:00 ص البوست اتعمل لـ فيسبوك وإنستجرام وستوري فيسبوك وإنستجرام على 800',
      '9:05 ص ميعاد فيسبوك وإنستجرام اتغيّر من النهارده 10:00 ص لـ النهارده 11:00 ص من البورد، والستوري بعده بدقيقة',
      '9:05 ص اتوافق عليه على فيسبوك وإنستجرام وستوري فيسبوك وإنستجرام من البورد',
      '11:00 ص اتنشر على فيسبوك اللينك',
      '11:00 ص اتنشر على إنستجرام اللينك',
      '11:01 ص اتنشر على ستوري فيسبوك اللينك',
      '11:01 ص فشل على ستوري إنستجرام: إنستجرام رد بخطأ 500',
      '11:30 ص ميعاد ستوري إنستجرام اتغيّر من النهارده 11:01 ص لـ النهارده 1:00 م من البورد واتبعت تاني للموافقة',
      '11:40 ص اتشال ستوري إنستجرام من البورد، والبوست فضل زي ما هو',
    ]);
    // The story taken off is the post's own record, not a rejection of it.
    expect(rowOf(html, post)).toContain('<td class="why decided">اتوافق عليه من البورد · 9:05 ص</td>');
  });

  it("a post given a new time after its approval closed takes its story with it, both waiting for approval again", async () => {
    const { posts, post, at } = withStory();
    at('2026-12-01T09:30');
    posts.expire();
    at('2026-12-01T09:40');
    posts.setTime(post, 1, 'facebook', '2026-12-01T14:00', 'board');
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(record(html, post).at(-1)).toBe(
      '9:40 ص ميعاد فيسبوك اتغيّر من النهارده 10:00 ص لـ النهارده 2:00 م من البورد واتبعت تاني للموافقة، والستوري بعده بدقيقة، والستوري اتبعت تاني للموافقة',
    );
    expect(rowOf(html, post)).toContain('<td class="why decided">مستني الموافقة</td>');
  });
});

describe('APR-14 the history says who pressed on the bot', () => {
  const lines = (html: string, id: number) => [...rowOf(html, id).matchAll(/<li class="[^"]*"><span class="at">([^<]*)<\/span>(.*?)<\/li>/g)].map((m) => `${m[1]} ${m[2]}`);
  function three() {
    let now = new Date('2026-12-01T09:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => now });
    const make = (id: string) => posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id }], targets: [{ platform: 'telegram', at: '2026-12-01T20:00' }] }));
    const ahmed = { chat: '222', name: 'أحمد علي', username: 'ahmed_x' };
    const approved = make('700');
    const rejected = make('800');
    const odd = make('900');
    now = new Date('2026-12-01T10:00');
    posts.replaceContent(approved, 1, { items: [{ kind: 'tender', id: '701' }] }, 'bot', 'item swapped', { who: ahmed });
    posts.approve(approved, 2, 'bot', 'bot', ahmed);
    posts.reject(rejected, 1, 'bot', { chat: '333', name: null, username: null });
    posts.approve(odd, 1, 'bot', 'bot', { chat: '444', name: '<script>x</script>', username: null });
    return { posts, approved, rejected, odd };
  }

  it('APR-14 the record and the decision show the Telegram name and @username beside "من تليجرام"', async () => {
    const { posts, approved } = three();
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(rowOf(html, approved)).toContain('<td class="why decided">اتوافق عليه من تليجرام (أحمد علي، @ahmed_x) · 10:00 ص</td>');
    expect(lines(html, approved).slice(1)).toEqual([
      '10:00 ص اتبدّل من تليجرام (أحمد علي، @ahmed_x): 700 بـ 701',
      '10:00 ص اتوافق عليه على تليجرام من تليجرام (أحمد علي، @ahmed_x)',
    ]);
  });

  it('APR-14 a press with no name shows its chat; a name is escaped', async () => {
    const { posts, rejected, odd } = three();
    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(rowOf(html, rejected)).toContain('<td class="why decided">اترفض من تليجرام (chat 333) · 10:00 ص</td>');
    expect(lines(html, rejected).at(-1)).toBe('10:00 ص اترفض على تليجرام من تليجرام (chat 333)');
    expect(rowOf(html, odd)).toContain('<td class="why decided">اتوافق عليه من تليجرام (&lt;script&gt;x&lt;/script&gt;) · 10:00 ص</td>');
    expect(lines(html, odd).at(-1)).toBe('10:00 ص اتوافق عليه على تليجرام من تليجرام (&lt;script&gt;x&lt;/script&gt;)');
    expect(html).not.toContain('<script>x');
  });
});

describe('APR-15 the history with APPROVAL=off (ADR-082)', () => {
  const lines = (html: string, id: number) => [...rowOf(html, id).matchAll(/<li class="[^"]*"><span class="at">([^<]*)<\/span>(.*?)<\/li>/g)].map((m) => `${m[1]} ${m[2]}`);
  const platformsOf = (html: string, id: number) => [...rowOf(html, id).matchAll(/<div class="p">(.*?)<\/div>/g)].map((m) => m[1]!);
  function day() {
    let now = new Date('2026-12-01T09:00');
    const at = (t: string) => (now = new Date(t));
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => now });
    const make = (id: string, targets: { platform: 'telegram' | 'facebook'; at: string }[]) =>
      posts.create(ready({ endsAt: '2026-12-31T23:59', items: [{ kind: 'tender', id }], targets }));
    return { posts, at, make };
  }

  it('APR-15 the program\'s own approval says so, and a published post deleted from the bot says it is gone, with no link on its platform', async () => {
    const { posts, at, make } = day();
    const id = make('700', [{ platform: 'telegram', at: '2026-12-01T20:00' }, { platform: 'facebook', at: '2026-12-01T20:00' }]);
    at('2026-12-01T10:00');
    expect(posts.selfApprove().approved.map((p) => p.id)).toEqual([id]);
    at('2026-12-01T20:00');
    for (const t of posts.get(id)!.targets) {
      posts.claim(t.id);
      posts.settle(t.id, { state: 'published', link: `https://x.test/${t.platform}` });
    }
    at('2026-12-01T20:30');
    const telegram = posts.get(id)!.targets.find((t) => t.platform === 'telegram')!;
    expect(posts.markDeleted(telegram.id, 'bot', { chat: '222', name: 'أحمد علي', username: null })).toBe(true);

    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(rowOf(html, id)).toContain('<td class="why decided">اتوافق عليه لوحده · 10:00 ص</td>');
    expect(lines(html, id)).toContain('10:00 ص اتوافق عليه لوحده على تليجرام وفيسبوك (APPROVAL=off)');
    expect(lines(html, id).at(-1)).toBe('8:30 م اتمسح من تليجرام من تليجرام (أحمد علي)');
    const [onTelegram, onFacebook] = platformsOf(html, id);
    expect(onTelegram).toContain('اتمسح');
    expect(onTelegram).not.toContain('<a ');
    expect(onFacebook).toContain('<a href="https://x.test/facebook"');
  });

  it('APR-15 a post the program held says why, escaped; an approval taken back when approval is on again waits for the admin', async () => {
    const { posts, at, make } = day();
    const held = make('800', [{ platform: 'telegram', at: '2026-12-01T20:00' }]);
    const back = make('900', [{ platform: 'facebook', at: '2026-12-01T21:00' }]);
    at('2026-12-01T10:00');
    posts.selfApprove((post) => (post.id === held ? 'الصورة <b>كلها</b> AI' : null));
    at('2026-12-01T11:00');
    expect(posts.takeBackSelfApprovals().map((t) => t.id)).toEqual([posts.get(back)!.targets[0]!.id]);

    const html = await boardOf(posts)('/history?from=2026-12-01&to=2026-12-01');
    expect(lines(html, held).at(-1)).toBe('10:00 ص ماتوافقش عليه لوحده ومستني موافقة الأدمن: الصورة &lt;b&gt;كلها&lt;/b&gt; AI');
    expect(html).not.toContain('<b>كلها');
    expect(lines(html, back).slice(-2)).toEqual([
      '10:00 ص اتوافق عليه لوحده على فيسبوك (APPROVAL=off)',
      '11:00 ص الموافقة اللي البرنامج عملها لوحده على فيسبوك اتشالت (APPROVAL=on): يستنى موافقة الأدمن',
    ]);
    // The decision no longer says it was approved.
    expect(rowOf(html, back)).not.toContain('اتوافق عليه لوحده ·');
  });
});

describe('APR-16 the history shows a failure\'s screenshot', () => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

  /** A board over a data folder with a screenshots folder in it, and files around it that must never be served */
  function shots() {
    const data = mkdtempSync(path.join(tmpdir(), 'ts-shots-'));
    cleanup.push(() => rmSync(data, { recursive: true, force: true }));
    const dir = path.join(data, 'screenshots');
    mkdirSync(path.join(dir, 'deeper'), { recursive: true });
    for (const file of ['whatsapp-1.png', 'linkedin-2.png', 'notes.txt', path.join('deeper', 'in.png'), path.join('..', 'out.png')]) writeFileSync(path.join(dir, file), PNG);
    let now = new Date('2026-11-30T19:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => now });
    const id = posts.create(
      ready({
        endsAt: '2026-12-31T23:59',
        items: [{ kind: 'tender', id: '900' }],
        targets: [
          { platform: 'whatsapp', at: '2026-11-30T20:00' },
          { platform: 'linkedin', at: '2026-11-30T20:00' },
          { platform: 'facebook', at: '2026-11-30T20:00' },
        ],
        captions: { whatsapp: 'و', linkedin: 'ل', facebook: 'ف' },
      }),
    );
    posts.approve(id, 1, 'board', 'board');
    now = new Date('2026-11-30T20:00');
    const fail = (platform: string, outcome: Parameters<Posts['settle']>[1]) => {
      const target = posts.get(id)!.targets.find((t) => t.platform === platform)!;
      expect(posts.claim(target.id)).not.toBeNull();
      posts.settle(target.id, outcome);
    };
    const app = buildBoardServer({ version: 't', posts, screenshotDir: dir });
    cleanup.push(() => app.close());
    const get = (url: string) => app.inject({ method: 'GET', url });
    const at = (time: string) => (now = new Date(time));
    return { data, dir, id, fail, get, posts, at };
  }

  const links = (html: string) => [...html.matchAll(/<a href="(\/screenshots\/[^"]*)"[^>]*>صورة الشاشة<\/a>/g)].map((m) => m[1]);
  /** A platform's links on its target's line, and in its line of the record, each apart */
  const linksOf = (row: string, platform: string) => {
    const [main, records] = row.split('<tr class="record"') as [string, string];
    const lines = [...main.matchAll(/<div class="p">.*?<\/div>/g)].map((m) => m[0]);
    const recorded = [...records.matchAll(/<li class="[a-z]*">.*?<\/li>/g)].map((m) => m[0]).filter((li) => /فشل على |مش معروف اتنشر على /.test(li));
    return { line: links(lines.filter((l) => l.includes(platform)).join('')), record: links(recorded.filter((l) => l.includes(platform)).join('')) };
  };
  const history = '/history?from=2026-11-30&to=2026-11-30';

  it('APR-16 links the screenshot of a failed and an unknown target, on the target and in its record, and shows the image', async () => {
    const { dir, id, fail, get } = shots();
    fail('whatsapp', { state: 'failed', error: 'login', screenshot: path.join(dir, 'whatsapp-1.png') });
    fail('linkedin', { state: 'unknown', error: 'timeout', screenshot: path.join(dir, 'linkedin-2.png') });
    fail('facebook', { state: 'failed', error: 'token' });
    const row = rowOf((await get(history)).body, id);
    expect(linksOf(row, 'واتساب')).toEqual({ line: ['/screenshots/whatsapp-1.png'], record: ['/screenshots/whatsapp-1.png'] });
    expect(linksOf(row, 'لينكدإن')).toEqual({ line: ['/screenshots/linkedin-2.png'], record: ['/screenshots/linkedin-2.png'] });
    expect(linksOf(row, 'فيسبوك')).toEqual({ line: [], record: [] });
    const image = await get('/screenshots/whatsapp-1.png');
    expect(image.statusCode).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
    expect(image.rawPayload).toEqual(PNG);
  });

  it('APR-16 the target links its last failure only: an earlier picture stays in the record', async () => {
    const { dir, id, fail, get, posts, at } = shots();
    fail('whatsapp', { state: 'failed', error: 'login', screenshot: path.join(dir, 'whatsapp-1.png') });
    const again = (time: string) => {
      posts.setTime(id, posts.get(id)!.revision, 'whatsapp', `2026-11-30T${time}`, 'board');
      posts.approve(id, posts.get(id)!.revision, 'board', 'board');
      at(`2026-11-30T${time}`);
    };
    again('21:00');
    // Waiting again, it shows no picture on its line.
    at('2026-11-30T20:30');
    expect(linksOf(rowOf((await get(history)).body, id), 'واتساب').line).toEqual([]);
    at('2026-11-30T21:00');
    fail('whatsapp', { state: 'failed', error: 'no page' });
    expect(linksOf(rowOf((await get(history)).body, id), 'واتساب')).toEqual({ line: [], record: ['/screenshots/whatsapp-1.png'] });
    // One cut off by a restart is unknown with no picture, whatever came before.
    again('22:00');
    expect(posts.claim(posts.get(id)!.targets.find((t) => t.platform === 'whatsapp')!.id)).not.toBeNull();
    posts.interrupted();
    expect(linksOf(rowOf((await get(history)).body, id), 'واتساب')).toEqual({ line: [], record: ['/screenshots/whatsapp-1.png'] });
  });

  it('APR-16 links no file outside the screenshots folder, only says it was kept', async () => {
    const { data, id, fail, get } = shots();
    fail('whatsapp', { state: 'failed', error: 'login', screenshot: path.join(data, 'out.png') });
    const row = rowOf((await get('/history?from=2026-11-30&to=2026-11-30')).body, id);
    expect(links(row)).toEqual([]);
    expect(row).toContain('(صورة الشاشة محفوظة)');
  });

  it('APR-16 serves only a PNG of the screenshots folder by its name', async () => {
    const { data, dir, get } = shots();
    // A link in the folder that leads out of it, and a folder named like a picture (RV108-01)
    symlinkSync(path.join(data, 'out.png'), path.join(dir, 'link.png'), 'file');
    mkdirSync(path.join(dir, 'folder.png'));
    for (const name of ['notes.txt', 'missing.png', 'deeper%2Fin.png', 'deeper/in.png', '..%2Fout.png', '..%5Cout.png', '%2E%2E%2Fout.png', 'out.png', 'link.png', 'folder.png', 'NUL.png', 'CON.png']) {
      expect((await get(`/screenshots/${name}`)).statusCode, name).toBe(404);
    }
  });

  it('APR-16 a board with no screenshots folder serves none', async () => {
    const app = buildBoardServer({ version: 't', posts: createPosts(postsDb(), { kinds: TEST_KINDS }) });
    cleanup.push(() => app.close());
    expect((await app.inject({ method: 'GET', url: '/screenshots/whatsapp-1.png' })).statusCode).toBe(404);
  });
});
