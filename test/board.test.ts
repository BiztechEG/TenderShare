import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BOARD_HOST, type BoardActions, type BoardPage, buildBoardServer } from '../src/engine/board/server.ts';
import { clock, duration, leftText, when } from '../src/engine/board/page.ts';
import type { Logger } from '../src/engine/logger.ts';
import { createPosts, type Post } from '../src/engine/posts/posts.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];

// Times on the board are local, as in the program, where main sets Cairo; CI runs in UTC.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

describe('ENV-01 board skeleton', () => {
  it('answers /health with the version', async () => {
    const app = buildBoardServer({ version: '0.0.0-test' });
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', version: '0.0.0-test' });
    await app.close();
  });

  it('listens on the loopback address only (ADR-010)', () => {
    expect(BOARD_HOST).toBe('127.0.0.1');
  });
});

function setup(actions?: BoardActions) {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-board-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const image = path.join(dir, '1.png');
  writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const app = buildBoardServer({ version: 't', posts, ...(actions ? { actions } : {}) });
  cleanup.push(() => app.close());
  const id = posts.create(ready({ image }));
  /** An action as the board page sends it */
  const act = (name: string, form: Record<string, string | string[]>, headers: Record<string, string> = {}) => {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(form)) for (const v of [value].flat()) body.append(key, v);
    return app.inject({
      method: 'POST',
      url: `/posts/${id}/${name}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300', ...headers },
      payload: body.toString(),
    });
  };
  return { db, posts, app, id, image, act };
}

/** The titles of the board's groups the post is in (APR-05) */
function columnOf(html: string, id: number): string[] {
  return html
    .split('<section class="group ')
    .slice(1)
    .filter((section) => section.includes(`data-post="${id}"`))
    .map((section) => section.slice(section.indexOf('<h2>') + 4, section.indexOf(' <span')));
}

describe('APR-01 only this machine reaches the board', () => {
  it('refuses a Host other than 127.0.0.1 or localhost (another site pointing its name here)', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'GET', url: '/', headers: { host: 'evil.example:4300' } });
    expect(res.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/', headers: { host: '127.0.0.1:4300' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/health', headers: { host: 'localhost:4300' } })).statusCode).toBe(200);
  });

  it('takes an action only with the htmx header and no foreign Origin', async () => {
    const { posts, id, act } = setup();
    expect((await act('approve', { revision: '1' }, { 'hx-request': 'false' })).statusCode).toBe(403);
    expect((await act('approve', { revision: '1' }, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await act('approve', { revision: '1' }, { origin: 'http://127.0.0.1.evil.example' })).statusCode).toBe(403);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['prepared', 'prepared']);
  });
});

describe('APR-01 the board page', () => {
  it('shows the post in "waiting" with its image, platforms, times and buttons; the text escaped', async () => {
    const { posts, app } = setup();
    posts.create(ready({ items: [{ kind: 'tender', id: '<b>9</b>' }], targets: [{ platform: 'telegram', at: '2026-11-27T14:30' }] }));
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    const html = res.body;
    expect(html).toContain('<html lang="ar" dir="rtl">');
    expect(columnOf(html, 1)).toEqual(['مستني موافقتك']);
    expect(html).toContain('src="/posts/1/image?r=1"');
    expect(html).toContain('<span class="label">الميعاد</span> <b>النهارده 10:00 ص</b> <span class="chips"><span class="chip p-telegram">تليجرام</span><span class="chip p-facebook">فيسبوك</span><span class="chip p-instagram off">إنستجرام</span><span class="chip p-linkedin off" title="مالوش كابشن على لينكدإن">لينكدإن</span><span class="chip p-whatsapp off" title="مالوش كابشن على واتساب">واتساب</span></span>');
    expect(html).toContain('hx-post="/posts/1/approve"');
    // The day list stops at the post's last day (FIX-07)
    expect(html).toContain('<option value="2026-11-28">بكرة</option></select>');
    expect(html).toContain('&lt;b&gt;9&lt;/b&gt;');
    expect(html).not.toContain('<b>9</b>');
    expect(html).not.toContain('hx-post="/posts/1/regenerate"');
  });

  it('serves htmx itself, with no outside site', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'GET', url: '/static/htmx.js' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('htmx');
  });

  it("serves the post's image, and 404 for a missing post or file", async () => {
    const { posts, app, id, image } = setup();
    const res = await app.inject({ method: 'GET', url: `/posts/${id}/image` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.rawPayload).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect((await app.inject({ method: 'GET', url: '/posts/999/image' })).statusCode).toBe(404);
    const gone = posts.create(ready({ image: image.replace('1.png', 'none.png') }));
    expect((await app.inject({ method: 'GET', url: `/posts/${gone}/image` })).statusCode).toBe(404);
  });
});

describe('APR-01 actions from the board', () => {
  it('approve moves the post to "approved" and says so', async () => {
    const { posts, id, act } = setup();
    const res = await act('approve', { revision: '1' });
    expect(res.statusCode).toBe(200);
    expect(res.body.startsWith('<main id="board">')).toBe(true);
    expect(res.body).toContain('البوست 1 اتوافق عليه على تليجرام، فيسبوك');
    expect(columnOf(res.body, id)).toEqual(['متوافق عليه']);
    expect(posts.get(id)!.targets.map((t) => t.approvedBy)).toEqual(['board', 'board']);
  });

  it('an approval from a page opened before an edit is refused and shown, not thrown', async () => {
    const { posts, id, act } = setup();
    posts.setCaption(id, 1, 'telegram', 'اتعدّل', 'bot');
    const res = await act('approve', { revision: '1' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('class="flash err"');
    expect(res.body).toContain('بقى نسخة 2 مش 1');
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['prepared', 'prepared']);
  });

  it('caption, time and platforms are saved from their forms, each a new revision', async () => {
    const { posts, id, act } = setup();
    await act('approve', { revision: '1' });
    expect((await act('caption', { revision: '1', platform: 'facebook', caption: 'كابشن جديد' })).body).toContain('كابشن فيسبوك اتحفظ');
    expect((await act('time', { revision: '2', platform: 'telegram', at: '2026-11-27T20:00' })).body).toContain('ميعاد تليجرام اتحفظ');
    expect((await act('platforms', { revision: '3', platform: ['telegram', 'instagram'] })).body).toContain('المنصات اتحفظت');
    const post = posts.get(id)!;
    expect(post.revision).toBe(4);
    expect(post.captions.facebook).toBe('كابشن جديد');
    expect(post.targets.map((t) => [t.platform, t.state, t.at])).toEqual([
      ['telegram', 'prepared', '2026-11-27T20:00'],
      ['facebook', 'rejected', '2026-11-27T10:00'],
      ['instagram', 'prepared', '2026-11-27T20:00'],
    ]);
  });

  it('a form naming something that is not a platform is refused', async () => {
    const { act } = setup();
    expect((await act('caption', { revision: '1', platform: 'myspace', caption: 'x' })).body).toContain('&quot;myspace&quot; مش منصة');
    expect((await act('platforms', { revision: '1', platform: ['telegram', 'x'] })).body).toContain('&quot;x&quot; مش منصة');
  });

  it('FIX-01 a caption edit over the platform limit is refused, saying the length and the limit', async () => {
    const { posts, id, act } = setup();
    const res = await act('caption', { revision: '1', platform: 'telegram', caption: 'ا'.repeat(1025) });
    expect(res.body).toContain('class="flash err"');
    expect(res.body).toContain('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره');
    expect(posts.get(id)!.revision).toBe(1);
  });

  it('reject takes the post off the board', async () => {
    const { posts, id, act } = setup();
    const res = await act('reject', { revision: '1' });
    expect(res.body).toContain('البوست 1 اترفض');
    expect(columnOf(res.body, id)).toEqual([]);
    expect(posts.list()).toEqual([]);
  });

  it('regenerate and swap ask the idea and store what it gives; null is shown as nothing to give', async () => {
    const asked: Post[] = [];
    let swapTo: string | null = '502';
    const { posts, id, act, app } = setup({
      async regenerate(post) {
        asked.push(post);
        return { image: post.image.replace('1.png', '1b.png') };
      },
      async swap() {
        return swapTo === null ? null : { items: [{ kind: 'tender', id: swapTo }], captions: { telegram: `ت ${swapTo}`, facebook: `ف ${swapTo}` } };
      },
      describe: (post) => `مناقصة ${post.items[0]!.id}`,
    });
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(html).toContain('hx-post="/posts/1/regenerate"');
    expect(html).toContain('<h3>مناقصة 501</h3>');

    expect((await act('regenerate', { revision: '1' })).body).toContain('البوست 1: صورة جديدة');
    expect(asked.map((p) => p.revision)).toEqual([1]);
    expect(posts.get(id)!.image.endsWith('1b.png')).toBe(true);

    const swapped = await act('swap', { revision: '2' });
    expect(swapped.body).toContain('البوست 1 اتبدّل');
    expect(swapped.body).toContain('<h3>مناقصة 502</h3>');
    expect(posts.get(id)).toMatchObject({ revision: 3, items: [{ kind: 'tender', id: '502' }] });

    swapTo = null;
    expect((await act('swap', { revision: '3' })).body).toContain('مفيش بديل تاني للبوست 1');
    expect(posts.get(id)!.revision).toBe(3);
  });

  it('regenerate and swap are refused when the idea gives neither, or the page is old', async () => {
    const { id, act, posts } = setup({ regenerate: async () => ({ image: 'x.png' }) });
    expect((await act('swap', { revision: '1' })).body).toContain('البوست ده مينفعش يتبدّل');
    posts.setTime(id, 1, 'telegram', '2026-11-27T14:30', 'board');
    expect((await act('regenerate', { revision: '1' })).body).toContain('بقى نسخة 2 مش 1');
    expect(posts.get(id)!.image).not.toBe('x.png');
  });
});

describe('APR-01 board review fixes', () => {
  it('no page of another site can show the board in a frame (RV16-01)', async () => {
    const { app } = setup();
    for (const url of ['/', '/health']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.headers['content-security-policy']).toBe("frame-ancestors 'none'");
      expect(res.headers['x-frame-options']).toBe('DENY');
    }
  });

  it('a published or failed card still shows its caption, read only (RV16-02)', async () => {
    const { db, posts, id, app } = setup();
    posts.setCaption(id, 1, 'telegram', 'نص <اتنشر>', 'board');
    posts.setCaption(id, 2, 'facebook', 'نص فشل', 'board');
    publishedAt(db, posts.get(id)!.targets.find((t) => t.platform === 'telegram')!.id, '2026-11-27T06:00:00Z');
    db.prepare("UPDATE post_targets SET state = 'failed', last_error = 'token expired' WHERE platform = 'facebook'").run();
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(columnOf(html, id)).toEqual(['اتنشر النهارده', 'محتاج تدخلك']);
    expect(html).toContain('<pre class="caption">نص &lt;اتنشر&gt;</pre>');
    expect(html).toContain('<pre class="caption">نص فشل</pre>');
    expect(html).toContain('<span class="state"><span class="mark m-bad" aria-hidden="true">✗</span> فشل: token expired</span>');
    expect(html).not.toContain('<textarea');
  });

  it('an unexpected failure is shown as one and logged, not answered with a 500 (RV16-03)', async () => {
    const errors: string[] = [];
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const id = posts.create(ready());
    const app = buildBoardServer({
      version: 't',
      posts,
      actions: { regenerate: async () => { throw new Error('image service down'); } },
      log: { info: () => {}, warn: () => {}, error: (m) => errors.push(m) },
    });
    cleanup.push(() => app.close());
    const res = await app.inject({
      method: 'POST',
      url: `/posts/${id}/regenerate`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' },
      payload: 'revision=1',
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('حصل خطأ مش متوقع والبوست متغيّرش');
    expect(res.body).not.toContain('image service down');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('Board action regenerate on post 1 failed: Error: image service down');
    expect(posts.get(id)!.revision).toBe(1);
  });

  it('the page says so when a request gets no board back (RV16-03)', async () => {
    const { app } = setup();
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(html).toContain('<p id="request-error" class="flash err" role="alert" hidden></p>');
    expect(html).toContain("addEventListener('htmx:sendError'");
    expect(html).toContain("addEventListener('htmx:responseError'");
  });
});

describe('APR-03 on the board', () => {
  function late(clock: string) {
    let now = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => now });
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T14:30' }] }));
    now = new Date(clock);
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const approve = () =>
      app.inject({ method: 'POST', url: `/posts/${id}/approve`, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' }, payload: 'revision=1' });
    return { app, id, approve, posts };
  }

  it('an approval partly late says which platform was not approved; the expired one shows under "محتاج تدخلك" with a time form', async () => {
    const { id, approve } = late('2026-11-27T09:45');
    const res = await approve();
    expect(res.body).toContain('البوست 1 اتوافق عليه على فيسبوك؛ فات ميعاد الموافقة على تليجرام، فمتوافقش عليه');
    expect(columnOf(res.body, id)).toEqual(['متوافق عليه', 'محتاج تدخلك']);
    expect(res.body).toContain('<b><span class="pn p-telegram">تليجرام</span></b> · النهارده 10:00 ص<span class="state"><span class="mark m-late" aria-hidden="true">✗</span> فات ميعاد موافقته</span><details class="again"><summary>غيّر الميعاد</summary><form hx-post="/posts/1/time"');
  });

  it('an approval wholly late is shown as refused', async () => {
    const { approve, posts, id } = late('2026-11-27T14:00');
    const res = await approve();
    expect(res.body).toContain('class="flash err"');
    expect(res.body).toContain('البوست 1: فات ميعاد الموافقة على تليجرام، فيسبوك، فمتوافقش عليه');
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['expired', 'expired']);
  });
});

describe('APR-05 the board laid out for a quick, safe decision', () => {
  function clocked(start: string, actions?: BoardActions) {
    let now = new Date(start);
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const app = buildBoardServer({ version: 't', posts, ...(actions ? { actions } : {}) });
    cleanup.push(() => app.close());
    const get = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    const post = (url: string, form: Record<string, string>) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' }, payload: new URLSearchParams(form).toString() });
    return { db, posts, get, post, at: (t: string) => (now = new Date(t)) };
  }
  const bar = (html: string) => html.slice(html.indexOf('<div class="status">'), html.indexOf('<div class="layout">'));

  it('says every time one Arabic way', () => {
    expect([clock('00:05'), clock('09:00'), clock('12:00'), clock('17:30')]).toEqual(['12:05 ص', '9:00 ص', '12:00 م', '5:30 م']);
    expect(when('2026-11-30T17:30', '2026-11-30')).toBe('النهارده 5:30 م');
    expect(when('2026-12-01T09:00', '2026-11-30')).toBe('بكرة 9:00 ص');
    expect(when('2026-11-29T09:00', '2026-11-30')).toBe('امبارح 9:00 ص');
    expect(when('2026-12-03T14:30', '2026-11-30')).toBe('الخميس 3 ديسمبر 2:30 م');
    expect([1, 2, 10, 40, 60, 90, 120, 190].map(duration)).toEqual(['دقيقة', 'دقيقتين', '10 دقايق', '40 دقيقة', 'ساعة', 'ساعة و30 دقيقة', 'ساعتين', '3 ساعات و10 دقايق']);
  });

  it("the status bar says the day, the idea's notes, the next post to go out, and the kill switch", async () => {
    const status = () => [
      { label: 'آخر جلب', at: '2026-11-27T05:40:00Z', text: '32 مجانية', ok: true },
      { label: 'تاني', text: 'مشكلة', ok: false, detail: 'السبب كله' },
    ];
    const { posts, get, post } = clocked('2026-11-27T08:00', { status });
    const id = posts.create(ready());
    let html = bar(await get());
    expect(html).toContain('<span>النهارده</span><b>الجمعة 27 نوفمبر</b>');
    expect(html).toContain('<span>آخر جلب</span><b>النهارده 7:40 ص · 32 مجانية</b>');
    expect(html).toContain('<div class="stat bad" title="السبب كله"><span>تاني</span><b>مشكلة ⚠️</b>');
    expect(html).toContain('<span>البوست الجاي</span><b>مفيش بوست متوافق عليه</b>');
    expect(html).toContain('النشر شغال');
    posts.approve(id, 1, 'board', 'admin');
    expect(bar(await get())).toContain('<span>البوست الجاي</span><b>النهارده 10:00 ص · تليجرام وفيسبوك</b>');
    const stopped = bar((await post('/kill-switch', { on: 'on' })).body);
    expect(stopped).toContain('⛔ النشر واقف');
    expect(stopped).not.toContain('النشر شغال');
  });

  it('each waiting post says when its approval closes, and stands out once less than an hour is left', async () => {
    const { posts, get, at } = clocked('2026-11-27T08:00');
    posts.create(ready());
    let html = await get();
    expect(html).toContain('<span class="icon">🕓</span> الموافقة بتقفل <b>النهارده 9:30 ص</b> · <span class="left">فاضل ساعة و30 دقيقة</span></p>');
    expect(html).toContain('<article class="post" data-post="1">');
    at('2026-11-27T08:50');
    html = await get();
    expect(html).toContain('<p class="closes urgent" data-closes=');
    expect(html).toContain('<span class="icon">⏳</span> الموافقة بتقفل <b>النهارده 9:30 ص</b> · <span class="left">فاضل 40 دقيقة</span></p>');
    expect(html).toContain('<article class="post urgent" data-post="1">');
  });

  it("one time field for all the platforms; a platform's own time only once opened", async () => {
    const { posts, get, post } = clocked('2026-11-27T08:00');
    const id = posts.create(ready());
    const html = await get();
    expect(html.match(/name="day"/g)).toHaveLength(3);
    expect(html.indexOf(`hx-post="/posts/${id}/times"`)).toBeLessThan(html.indexOf('ميعاد مختلف لمنصة'));
    expect(html.indexOf('ميعاد مختلف لمنصة')).toBeLessThan(html.indexOf(`hx-post="/posts/${id}/time"`));
    const res = await post(`/posts/${id}/times`, { revision: '1', at: '2026-11-27T12:00' });
    expect(res.body).toContain('البوست 1: الميعاد اتحفظ لكل المنصات');
    expect(res.body).toContain('<span class="label">الميعاد</span> <b>النهارده 12:00 م</b>');
    expect(posts.get(id)!.targets.map((t) => t.at)).toEqual(['2026-11-27T12:00', '2026-11-27T12:00']);
    expect((await post(`/posts/${id}/times`, { revision: '1', at: '2026-11-27T13:00' })).body).toContain('بقى نسخة 2 مش 1');
  });

  it('FIX-07: the time is picked in Arabic, a day and a time, and the board puts them together', async () => {
    const { posts, get, post } = clocked('2026-11-27T08:00');
    const id = posts.create(ready({ endsAt: '2026-12-31T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T10:10' }] }));
    const html = await get();
    const days = /<select name="day" aria-label="اليوم">(.*?)<\/select>/.exec(html)![1]!;
    expect(days.match(/<option/g)).toHaveLength(15);
    expect(days).toContain('<option value="2026-11-27" selected>النهارده</option><option value="2026-11-28">بكرة</option><option value="2026-11-29">الأحد 29 نوفمبر</option>');
    const times = /<select name="time" aria-label="الساعة">(.*?)<\/select>/.exec(html)![1]!;
    expect(times).toContain('<option value="10:00">10:00 ص</option><option value="10:10" selected>10:10 ص</option><option value="10:15">10:15 ص</option>');
    expect(times).toContain('<option value="14:30">2:30 م</option>');
    expect(html).not.toContain('<input type="datetime-local"');
    const res = await post(`/posts/${id}/times`, { revision: '1', day: '2026-11-28', time: '14:30' });
    expect(res.body).toContain('البوست 1: الميعاد اتحفظ لكل المنصات');
    expect(posts.get(id)!.targets[0]!.at).toBe('2026-11-28T14:30');
  });

  it("FIX-07, RV52-05: one platform's own time takes a day and a time too, and a full time (at) comes before them", async () => {
    const { posts, post } = clocked('2026-11-27T08:00');
    const id = posts.create(ready({ endsAt: '2026-12-31T23:59' }));
    const own = await post(`/posts/${id}/time`, { revision: '1', platform: 'facebook', day: '2026-11-29', time: '09:45' });
    expect(own.body).toContain('ميعاد فيسبوك اتحفظ');
    expect(posts.get(id)!.targets.map((t) => t.at)).toEqual(['2026-11-27T10:00', '2026-11-29T09:45']);
    await post(`/posts/${id}/times`, { revision: '2', at: '2026-11-28T11:00', day: '2026-11-30', time: '20:00' });
    expect(posts.get(id)!.targets.map((t) => t.at)).toEqual(['2026-11-28T11:00', '2026-11-28T11:00']);
  });

  it('platforms at different times are each shown with theirs', async () => {
    const { posts, get } = clocked('2026-11-27T08:00');
    posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-28T14:30' }] }));
    expect(await get()).toContain('<b>كل منصة في ميعادها</b> <span class="chips"><span class="chip p-telegram">تليجرام 10:00 ص</span><span class="chip p-facebook">فيسبوك بكرة 2:30 م</span>');
  });

  it('the image opens full size, the title shows once, and the buttons sit in one row with approve first', async () => {
    const { posts, get } = clocked('2026-11-27T08:00', { describe: () => 'مناقصة 501', regenerate: async () => null, swap: async () => null });
    posts.create(ready());
    const html = await get();
    expect(html).toContain('<a class="figure" href="/posts/1/image?r=1" target="_blank"');
    expect(html.match(/مناقصة 501/g)).toHaveLength(1);
    const start = html.indexOf('<div class="actions">');
    const row = html.slice(start, html.indexOf('</div>', start));
    expect([...row.matchAll(/hx-post="\/posts\/1\/(\w+)"/g)].map((m) => m[1])).toEqual(['approve', 'reject', 'regenerate', 'swap']);
    expect(row).toContain('class="approve"');
  });

  it('shows today only: a post published another day leaves the board, and an empty group takes one line', async () => {
    const { db, posts, get, at } = clocked('2026-11-27T08:00');
    posts.create(ready());
    for (const t of posts.get(1)!.targets) publishedAt(db, t.id, '2026-11-27T06:00:00Z', 'https://t.me/c/1');
    let html = await get();
    expect(columnOf(html, 1)).toEqual(['اتنشر النهارده']);
    // Two platforms published: each link named by its platform (FIX-07)
    expect(html).toContain('<div class="end"><a class="p-telegram" href="https://t.me/c/1" target="_blank" rel="noreferrer">تليجرام</a><a class="p-facebook" href="https://t.me/c/1" target="_blank" rel="noreferrer">فيسبوك</a></div>');
    at('2026-11-28T08:00');
    html = await get();
    expect(html).not.toContain('data-post="1"');
    expect(html.match(/<p class="empty">مفيش<\/p>/g)).toHaveLength(3);
    expect(html).toContain('<p class="empty none">✓ مفيش بوستات مستنية موافقتك دلوقتي.</p>');
  });
});

describe('APR-05 review batch 44', () => {
  function clocked(start: string, actions?: BoardActions) {
    let now = new Date(start);
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const app = buildBoardServer({ version: 't', posts, ...(actions ? { actions } : {}) });
    cleanup.push(() => app.close());
    const get = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    const post = (url: string, form: Record<string, string>) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' }, payload: new URLSearchParams(form).toString() });
    return { db, posts, get, post, at: (t: string) => (now = new Date(t)) };
  }
  const nextPost = (html: string) => /<span>البوست الجاي<\/span><b>([^<]*)<\/b>/.exec(html)?.[1];

  it('RV44-01: an approved post still offers a new image and another item, and comes back for approval after', async () => {
    const { posts, get, post } = clocked('2026-11-27T08:00', { regenerate: async (p) => ({ image: p.image.replace('1.png', '2.png') }), swap: async () => null });
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    const side = (await get()).split('<section class="group approved">')[1]!.split('</section>')[0]!;
    expect(side).toContain(`hx-post="/posts/${id}/regenerate"`);
    expect(side).toContain(`hx-post="/posts/${id}/swap"`);
    const res = await post(`/posts/${id}/regenerate`, { revision: '1' });
    expect(res.body).toContain('البوست 1: صورة جديدة');
    expect(columnOf(res.body, id)).toEqual(['مستني موافقتك']);
  });

  it('RV44-03: the next post counts an approved one less than an hour late, first, and says why it waits', async () => {
    const { posts, get, post, at } = clocked('2026-11-27T08:00');
    const early = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    const later = posts.create(ready({ targets: [{ platform: 'facebook', at: '2026-11-27T12:00' }] }));
    posts.approve(early, 1, 'board', 'admin');
    posts.approve(later, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    expect(nextPost(await get())).toBe('النهارده 10:00 ص · تليجرام · متأخر وبيتنشر دلوقتي');
    expect(nextPost((await post('/kill-switch', { on: 'on' })).body)).toBe('النهارده 10:00 ص · تليجرام · متأخر لحد ما النشر يرجع');
    at('2026-11-27T11:01');
    expect(nextPost(await get())).toBe('النهارده 12:00 م · فيسبوك');
  });

  it('RV44-04: the open page counts the time left down by itself and marks the post once under an hour', async () => {
    const { posts, get } = clocked('2026-11-27T08:00');
    posts.create(ready());
    const html = await get();
    expect(html).toContain(`<p class="closes" data-closes="${new Date('2026-11-27T09:30').getTime()}"><span class="icon">🕓</span>`);
    expect(html).toContain('<span class="left">فاضل ساعة و30 دقيقة</span>');
    expect(html).toContain('setInterval(countDown, 30000)');
    expect(html).toContain('const urgent = Math.floor(ms / 60000) < 60;');
    // The page says the time left with the server's own words, the last minute too (RV78-03)
    const script = html.slice(html.indexOf('function duration'), html.indexOf('const countDown'));
    const [duration, left] = new Function(`${script}; return [duration, leftText];`)() as [(m: number) => string, (ms: number) => string];
    expect([40, 90, 190].map(duration)).toEqual(['40 دقيقة', 'ساعة و30 دقيقة', '3 ساعات و10 دقايق']);
    expect([90_000, 30_000, 0].map(left)).toEqual(['فاضل دقيقة', 'فاضل أقل من دقيقة', 'قفلت']);
  });
});

describe('FIX-07 the board as its approved mockup', () => {
  const board = (actions?: BoardActions) => {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const app = buildBoardServer({ version: 't', posts, ...(actions ? { actions } : {}) });
    cleanup.push(() => app.close());
    return { db, posts, get: async (url = '/') => (await app.inject({ method: 'GET', url })).body };
  };

  it("heads a waiting post with the idea's tags over its title, and the side with the title alone, the line on hover", async () => {
    const { posts, get } = board({
      describe: () => '🔒 مدفوعة · مناقصة 501 · مقاولات: <بناء> مدرسة',
      headline: () => ({ title: '<بناء> مدرسة', tags: [{ text: '🔒 مدفوعة', strong: true }, { text: 'مناقصة 501' }, { text: 'مقاولات' }] }),
    });
    const waiting = posts.create(ready());
    const approved = posts.create(ready({ items: [{ kind: 'tender', id: '502' }] }));
    posts.approve(approved, 1, 'board', 'admin');
    const html = await get();
    expect(html).toContain('<div class="tags"><span class="tag strong">🔒 مدفوعة</span><span class="tag">مناقصة 501</span><span class="tag">مقاولات</span></div><h3>&lt;بناء&gt; مدرسة</h3>');
    expect(html).toContain(`data-post="${approved}"><a class="thumb"`);
    expect(html).toContain('<b class="name" title="🔒 مدفوعة · مناقصة 501 · مقاولات: &lt;بناء&gt; مدرسة">&lt;بناء&gt; مدرسة</b>');
    expect(html).toContain(`<p class="hint">اضغط على الصورة تكبر</p>`);
    expect(waiting).toBe(1);
  });

  it('without a headline the post keeps the one line', async () => {
    const { posts, get } = board({ describe: () => 'مناقصة 501' });
    posts.create(ready());
    const html = await get();
    expect(html).toContain('<h3>مناقصة 501</h3>');
    expect(html).not.toContain('<div class="tags">');
  });

  it('shows all five platforms on a waiting post, those it is not on dashed', async () => {
    const { posts, get } = board();
    posts.create(ready({ captions: { telegram: 'ت', linkedin: 'ل' }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    const chips = /<span class="chips">(.*?)<\/span><\/div>/.exec(await get())![1]!;
    expect([...chips.matchAll(/<span class="chip p-\w+( off)?"[^>]*>([^<]+)<\/span>/g)].map((m) => `${m[2]}${m[1] ? ' off' : ''}`)).toEqual([
      'تليجرام',
      'فيسبوك off',
      'إنستجرام off',
      'لينكدإن off',
      'واتساب off',
    ]);
  });

  it('with nothing waiting says so in one line, with the next post', async () => {
    const { posts, get } = board();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    expect(await get()).toContain('<p class="empty none">✓ مفيش بوستات مستنية موافقتك دلوقتي. البوست الجاي: <b>النهارده 10:00 ص · تليجرام وفيسبوك</b></p>');
  });

  it('puts the rule under the status bar, not in the header, and serves the tab icon', async () => {
    const { get } = board();
    const html = await get();
    expect(html).toContain('<p class="rule">مفيش حاجة بتتنشر من غير موافقتك، والموافقة على كل بوست بتقفل في الميعاد المكتوب عليه.</p>');
    expect(html).toContain('<header><h1>TenderShare</h1><nav>');
    expect(html.slice(html.indexOf('<header>'), html.indexOf('</header>'))).not.toContain('موافقتك');
    const app = buildBoardServer({ version: 't' });
    cleanup.push(() => app.close());
    const icon = await app.inject({ method: 'GET', url: '/favicon.ico' });
    expect(icon.statusCode).toBe(200);
    expect(icon.headers['content-type']).toContain('image/svg+xml');
  });

  it('marks each state in its colour, and names each platform in its own', async () => {
    const { db, posts, get } = board();
    const out = posts.create(ready());
    const [tg, fb] = posts.get(out)!.targets;
    publishedAt(db, tg!.id, '2026-11-27T05:00:00Z', 'https://t.me/c/1');
    db.prepare("UPDATE post_targets SET state = 'failed', last_error = 'x' WHERE id = ?").run(fb!.id);
    const going = posts.create(ready({ items: [{ kind: 'tender', id: '503' }] }));
    posts.approve(going, 1, 'board', 'admin');
    const html = await get();
    expect(html).toContain('<span class="mark m-ok" aria-hidden="true">✓</span> 10:00 ص · <span class="pn p-telegram">تليجرام</span>');
    expect(html).toContain('<b><span class="pn p-facebook">فيسبوك</span></b> · النهارده 10:00 ص<span class="state"><span class="mark m-bad" aria-hidden="true">✗</span> فشل: x</span>');
    expect(html).toContain('<span class="mark m-go" aria-hidden="true">⏳</span> النهارده 10:00 ص · <span class="pn p-telegram">تليجرام</span> و<span class="pn p-facebook">فيسبوك</span>');
    for (const p of ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp']) expect(html).toMatch(new RegExp(`\.p-${p} \{ --pc: #[0-9A-F]{6}; \}`));
  });

  it('opens the image in the page with the post captions, escaped, for the platforms it is on', async () => {
    const { posts, get } = board();
    posts.create(ready({ captions: { telegram: '<b>كابشن</b>', facebook: 'فيس', instagram: 'إنستا' } }));
    const html = await get();
    expect(html).toContain('<a class="figure" href="/posts/1/image?r=1" target="_blank" data-viewer');
    expect(html).toContain(
      '<template class="viewer-captions"><div class="cap p-telegram"><h4><span class="pn p-telegram">تليجرام</span></h4><pre>&lt;b&gt;كابشن&lt;/b&gt;</pre></div><div class="cap p-facebook"><h4><span class="pn p-facebook">فيسبوك</span></h4><pre>فيس</pre></div></template>',
    );
    expect(html).toContain('<dialog id="viewer"');
    expect(html).toContain("viewer.showModal()");
  });
});

describe("EXT-01 a post's story on the board (ADR-051, ADR-052)", () => {
  const STORY_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  /** A post at 10:00 on Telegram, Facebook and Instagram with its story image, on a board whose clock can be set */
  function storyBoard() {
    let now = new Date('2026-11-27T08:00');
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-story-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const image = path.join(dir, '1.png');
    const storyImage = path.join(dir, '1-story.png');
    writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(storyImage, STORY_PNG);
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const id = posts.create(ready({ image, storyImage, targets: (['telegram', 'facebook', 'instagram'] as const).map((platform) => ({ platform, at: '2026-11-27T10:00' })) }));
    const get = async (url = '/') => (await app.inject({ method: 'GET', url })).body;
    const act = (name: string, form: Record<string, string>) =>
      app.inject({ method: 'POST', url: `/posts/${id}/${name}`, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' }, payload: new URLSearchParams(form).toString() });
    /** A target's state as its publisher would leave it */
    const setState = (platform: string, format: string, state: string, error: string | null = null) =>
      db.prepare('UPDATE post_targets SET state = ?, last_error = ? WHERE post_id = ? AND platform = ? AND format = ?').run(state, error, id, platform, format);
    const rows = () => posts.get(id)!.targets.map((t) => `${t.platform} ${t.format} ${t.at.slice(11)} ${t.state}`);
    return { db, posts, app, id, get, act, setState, rows, at: (t: string) => (now = new Date(t)) };
  }
  const section = (html: string, group: string) => html.split(`<section class="group ${group}">`)[1]!.split('</section>')[0]!;
  const DROP = (revision: number) =>
    `<button hx-post="/posts/1/drop-stories" hx-vals='{"revision": ${revision}}' class="small" hx-confirm="تشيل الستوري من البوست ده؟ البوست نفسه هيفضل زي ما هو.">شيل الستوري</button>`;
  const STORY_LINE = (revision: number) =>
    `<div class="story-line"><span class="label">الستوري</span> <span class="pn p-facebook">فيسبوك</span> و<span class="pn p-instagram">إنستجرام</span> · بعد البوست بدقيقة <a href="/posts/1/story-image?r=${revision}" target="_blank" data-viewer title="كبّر صورة الستوري">شوف الستوري</a>${DROP(revision)}</div>`;

  it("a waiting post shows its posts' time, and its story on a line of its own a minute after, its image a click away", async () => {
    const { get } = storyBoard();
    const html = await get();
    expect(html).toContain('<span class="label">الميعاد</span> <b>النهارده 10:00 ص</b> <span class="chips">');
    expect(html).toContain(STORY_LINE(1));
    // A story has no caption, and follows its post's time: no form of the waiting post is about a story.
    expect(html).toContain('<summary>الكابشن (تليجرام وفيسبوك وإنستجرام)</summary>');
    expect(html.match(/<form hx-post="\/posts\/1\/caption">/g)).toHaveLength(3);
    expect(html).not.toContain('name="format"');
  });

  it("serves the story's image, and 404 for a post with none", async () => {
    const { app, posts, id } = storyBoard();
    const res = await app.inject({ method: 'GET', url: `/posts/${id}/story-image?r=1` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.rawPayload).toEqual(STORY_PNG);
    const plain = posts.create(ready({ items: [{ kind: 'tender', id: '502' }] }));
    expect((await app.inject({ method: 'GET', url: `/posts/${plain}/story-image` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/posts/999/story-image' })).statusCode).toBe(404);
  });

  it('is approved with its post and says so; the approved post keeps its story line in its edits', async () => {
    const { act, id } = storyBoard();
    const res = await act('approve', { revision: '1' });
    expect(res.body).toContain('البوست 1 اتوافق عليه على تليجرام، فيسبوك، ستوري فيسبوك، إنستجرام، ستوري إنستجرام');
    expect(columnOf(res.body, id)).toEqual(['متوافق عليه']);
    const approved = section(res.body, 'approved');
    expect(approved).toContain(
      '<span class="mark m-go" aria-hidden="true">⏳</span> النهارده 10:00 ص · <span class="pn p-telegram">تليجرام</span> و<span class="pn p-facebook">فيسبوك</span> و<span class="pn p-instagram">إنستجرام</span> · ستوري <span class="pn p-facebook">فيسبوك</span> و<span class="pn p-instagram">إنستجرام</span>',
    );
    expect(approved).toContain(STORY_LINE(1));
  });

  it('"شيل الستوري" takes the stories off and keeps the post; its story image goes with them', async () => {
    const { act, app, id, rows } = storyBoard();
    const res = await act('drop-stories', { revision: '1' });
    expect(res.body).toContain('البوست 1: الستوري اتشال');
    expect(res.body).not.toContain('class="story-line"');
    expect(rows()).toEqual([
      'telegram feed 10:00 prepared',
      'facebook feed 10:00 prepared',
      'facebook story 10:01 rejected',
      'instagram feed 10:00 prepared',
      'instagram story 10:01 rejected',
    ]);
    expect((await app.inject({ method: 'GET', url: `/posts/${id}/story-image` })).statusCode).toBe(404);
    const again = await act('drop-stories', { revision: '2' });
    expect(again.body).toContain('class="flash err"');
    expect(again.body).toContain('البوست 1 مفيهوش ستوري');
  });

  it('a story that failed after its post went out is given its own time, the form saying it is the story', async () => {
    const { posts, id, get, act, setState, rows, at } = storyBoard();
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    for (const p of ['telegram', 'facebook', 'instagram']) setState(p, 'feed', 'published');
    setState('instagram', 'story', 'published');
    setState('facebook', 'story', 'failed', 'فيسبوك رفض: (#200) Permissions error');
    const attention = section(await get(), 'attention');
    expect(attention).toContain(
      '<li><b>ستوري <span class="pn p-facebook">فيسبوك</span></b> · النهارده 10:01 ص<span class="state"><span class="mark m-bad" aria-hidden="true">✗</span> فشل: فيسبوك رفض: (#200) Permissions error</span>',
    );
    expect(attention).toContain('<form hx-post="/posts/1/time" class="inline"><input type="hidden" name="revision" value="1"><input type="hidden" name="platform" value="facebook"><input type="hidden" name="format" value="story">');
    // Its post is out: the story alone is taken off with "شيله", the other button for a story beside its post.
    expect(attention).not.toContain('drop-stories');
    // A story has no caption to read.
    expect(attention).not.toContain('<summary>الكابشن</summary>');

    expect((await act('time', { revision: '1', platform: 'facebook', format: 'reel', day: '2026-11-27', time: '12:00' })).body).toContain('&quot;reel&quot; مش نوع نشر');
    const res = await act('time', { revision: '1', platform: 'facebook', format: 'story', day: '2026-11-27', time: '12:00' });
    expect(res.body).toContain('البوست 1: ميعاد ستوري فيسبوك اتحفظ');
    expect(rows()).toEqual([
      'telegram feed 10:00 published',
      'facebook feed 10:00 published',
      'facebook story 12:00 prepared',
      'instagram feed 10:00 published',
      'instagram story 10:01 published',
    ]);
  });

  it('a story beside its post in "محتاج تدخلك" can be taken off alone', async () => {
    const { posts, id, get, setState, at } = storyBoard();
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    setState('facebook', 'feed', 'failed', 'x');
    setState('facebook', 'story', 'failed', 'x');
    expect(section(await get(), 'attention')).toContain(DROP(1));
  });

  it('RV58-01 a story whose post there failed too has no time of its own: it goes again with the post', async () => {
    const { posts, id, get, act, setState, rows, at } = storyBoard();
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    setState('facebook', 'feed', 'failed', 'x');
    setState('facebook', 'story', 'failed', 'x');
    const attention = section(await get(), 'attention');
    expect(attention).toContain('<span class="hint">بتتبعت مع البوست لما تديله ميعاد</span>');
    expect(attention).not.toContain('name="format" value="story"');
    const res = await act('time', { revision: '1', platform: 'facebook', format: 'story', day: '2026-11-27', time: '12:00' });
    expect(res.body).toContain('ستوري فيسبوك بتتبعت مع البوست');
    await act('time', { revision: '1', platform: 'facebook', day: '2026-11-27', time: '12:00' });
    expect(rows().slice(1, 3)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared']);
  });

  it('RV58-03 a failed story is taken off alone while another platform\'s post still waits for its time', async () => {
    const { posts, id, get, act, setState, rows, at } = storyBoard();
    posts.setTime(id, 1, 'telegram', '2026-11-27T12:00', 'board');
    posts.approve(id, 2, 'board', 'admin');
    at('2026-11-27T10:05');
    for (const p of ['facebook', 'instagram']) setState(p, 'feed', 'published');
    setState('instagram', 'story', 'published');
    setState('facebook', 'story', 'failed', 'x');
    expect(section(await get(), 'attention')).toContain(DROP(2));
    await act('drop-stories', { revision: '2' });
    // Telegram is not rejected: the change asks for its approval again (ADR-052).
    expect(rows()).toEqual([
      'telegram feed 12:00 prepared',
      'facebook feed 10:00 published',
      'facebook story 10:01 rejected',
      'instagram feed 10:00 published',
      'instagram story 10:01 published',
    ]);
  });

  it('an unknown story: the admin is asked before it goes again, and can record its link', async () => {
    const { posts, id, get, act, setState, at } = storyBoard();
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    setState('facebook', 'feed', 'published');
    setState('facebook', 'story', 'unknown', 'فيسبوك رد بخطأ 502');
    const attention = section(await get(), 'attention');
    expect(attention).toContain(
      '<form hx-post="/posts/1/published" class="inline"><input type="hidden" name="revision" value="1"><input type="hidden" name="platform" value="facebook"><input type="hidden" name="format" value="story"><input type="url" name="link" placeholder="لينك ستوري فيسبوك" required><button>لقيته: اتنشر</button></form>',
    );
    expect(attention).toContain('hx-confirm="اتأكدت إنه مش على ستوري فيسبوك؟ لو كان اتنشر هيتنشر مرتين."');
    const link = 'https://www.facebook.com/stories/1/888';
    expect((await act('published', { revision: '1', platform: 'facebook', format: 'story', link })).body).toContain('البوست 1: اتسجل إنه اتنشر على ستوري فيسبوك، ومش هيتبعت تاني');
    expect(posts.get(id)!.targets.map((t) => [t.platform, t.format, t.state, t.externalId])).toContainEqual(['facebook', 'story', 'published', link]);
  });

  it('once out, its story is on a line of its own at its minute, with its link', async () => {
    const { db, posts, id, get, at } = storyBoard();
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:05');
    for (const t of posts.get(id)!.targets) publishedAt(db, t.id, '2026-11-27T08:01:00Z', `https://example.test/${t.platform}/${t.format}`);
    const published = section(await get(), 'published');
    expect(published).toContain(
      '<span class="mark m-ok" aria-hidden="true">✓</span> 10:00 ص · <span class="pn p-telegram">تليجرام</span> و<span class="pn p-facebook">فيسبوك</span> و<span class="pn p-instagram">إنستجرام</span><br><span class="mark m-ok" aria-hidden="true">✓</span> 10:01 ص · ستوري <span class="pn p-facebook">فيسبوك</span> و<span class="pn p-instagram">إنستجرام</span>',
    );
    expect(published).toContain('<a class="p-facebook" href="https://example.test/facebook/story" target="_blank" rel="noreferrer">ستوري فيسبوك</a>');
    // The captions read again are the posts', a story having none.
    expect(published.match(/<p class="caption-name">/g)).toHaveLength(3);
  });
});


describe('FIX-09 a post without an image on the side lists', () => {
  it('keeps the image place with a plain mark, not a link to an image, approved and published alike', async () => {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    // The day's Telegram message has no image (PUB-01).
    const telegramOnly = { image: '', captions: { telegram: 'مناقصات النهارده' }, targets: [{ platform: 'telegram' as const, at: '2026-11-27T10:00' }] };
    const approved = posts.create(ready(telegramOnly));
    posts.approve(approved, 1, 'board', 'admin');
    const published = posts.create(ready(telegramOnly));
    publishedAt(db, posts.get(published)!.targets[0]!.id, '2026-11-27T05:00:00Z', 'https://t.me/c/1');
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    for (const id of [approved, published]) {
      expect(html).toContain(`data-post="${id}"><span class="thumb none" title="بوست من غير صورة">نص</span><div class="text">`);
      expect(html).not.toContain(`/posts/${id}/image`);
    }
  });
});

describe('CNT-14 the alt text on the board (ADR-053)', () => {
  it('shows the alt text, escaped, under the captions of a waiting and a published post, and nothing for a post without it', async () => {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const waiting = posts.create(ready({ altText: 'مناقصة توريد <أجهزة> & شبكات' }));
    const published = posts.create(ready({ altText: 'أرشيف مناقصات اليوم', captions: { telegram: 'أرشيف' }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    publishedAt(db, posts.get(published)!.targets[0]!.id, '2026-11-27T05:00:00Z', 'https://t.me/c/1');
    posts.create(ready());
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(html).toContain('<p class="caption-name">وصف الصورة (alt text)</p><p class="alt" dir="rtl">مناقصة توريد &lt;أجهزة&gt; &amp; شبكات</p>');
    expect(html).toContain('<p class="alt" dir="rtl">أرشيف مناقصات اليوم</p>');
    expect(html.match(/<p class="alt"/g)).toHaveLength(2);
    expect(posts.get(waiting)!.altText).toBe('مناقصة توريد <أجهزة> & شبكات');
  });
});

describe('APR-13 a new time as soon as the approval allows (ADR-068)', () => {
  function board(start: string) {
    let now = new Date(start);
    const posts = createPosts(postsDb(), { kinds: TENDER_KINDS, now: () => now });
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const get = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    const post = (url: string, form: Record<string, string>) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true' }, payload: new URLSearchParams(form).toString() });
    return { posts, get, post, at: (t: string) => (now = new Date(t)) };
  }
  const selected = (html: string) => [...html.matchAll(/<option value="([^"]+)" selected>/g)].map((m) => m[1]);

  it('APR-13: the board says approval closes a minute before the time', async () => {
    const { posts, get } = board('2026-11-27T09:00');
    posts.create(ready({ kind: 'free' }));
    expect(await get()).toContain('الموافقة بتقفل <b>النهارده 9:59 ص</b>');
  });

  it('APR-13: a post whose time passed offers the first time, picked, and the board takes it (10:13 → 10:15)', async () => {
    const { posts, get, post, at } = board('2026-11-27T08:00');
    const id = posts.create(ready({ kind: 'free' }));
    at('2026-11-27T10:13');
    posts.expire();
    const html = await get();
    expect(html).toContain('<option value="10:15" selected>');
    // Every form for the post's platforms picks it: the one for all of them and each platform's own.
    expect(selected(html.slice(html.indexOf('times-again')))).toEqual(['2026-11-27', '10:15', '2026-11-27', '10:15', '2026-11-27', '10:15']);
    // A minute sooner is refused for its closed approval, and changes nothing (RV78-05).
    const late = await post(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-27', time: '10:14' });
    expect(late.body).toContain('ميعاد الموافقة على الميعاد 2026-11-27 10:14 فات (كان 2026-11-27 10:13)');
    expect(posts.get(id)!.revision).toBe(1);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['expired', 'expired']);
    const res = await post(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-27', time: '10:15' });
    expect(res.body).not.toContain('class="flash err"');
    expect(posts.get(id)!.targets.map((t) => [t.state, t.at])).toEqual([
      ['prepared', '2026-11-27T10:15'],
      ['prepared', '2026-11-27T10:15'],
    ]);
  });

  it('RV78-03: in its last minute the approval is not said closed: under a minute is left until the closing moment', async () => {
    const { posts, get, at } = board('2026-11-27T09:58:30');
    posts.create(ready({ kind: 'free' }));
    expect(await get()).toContain('<span class="left">فاضل أقل من دقيقة</span>');
    at('2026-11-27T09:58:00');
    expect(await get()).toContain('<span class="left">فاضل دقيقة</span>');
    expect([leftText(90_000), leftText(59_999), leftText(1), leftText(0), leftText(-5)]).toEqual(['فاضل دقيقة', 'فاضل أقل من دقيقة', 'فاضل أقل من دقيقة', 'قفلت', 'قفلت']);
  });

  it("RV78-04: after midnight the first time is offered too, though it is tomorrow's", async () => {
    const { posts, get } = board('2026-11-27T23:59');
    posts.create(ready({ kind: 'free', targets: [{ platform: 'telegram', at: '2026-11-28T10:00' }] }));
    const html = await get();
    expect(html).toContain('<option value="00:01">');
    expect(html).toContain('<option value="10:00" selected>');
  });

  /** A post at 10:00 on Telegram, Facebook and Instagram with its story; at 10:13:40 its posts are out, and these stories failed */
  async function storiesLeft(failed: ('facebook' | 'instagram')[]) {
    const { posts, get, post, at } = board('2026-11-27T08:00');
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-first-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const storyImage = path.join(dir, '1-story.png');
    writeFileSync(storyImage, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const id = posts.create(ready({ kind: 'free', storyImage, targets: (['telegram', 'facebook', 'instagram'] as const).map((platform) => ({ platform, at: '2026-11-27T10:00' })) }));
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:13:40');
    for (const t of posts.get(id)!.targets) {
      posts.claim(t.id);
      posts.settle(t.id, t.format === 'story' && failed.includes(t.platform as 'facebook' | 'instagram') ? { state: 'failed', error: 'رفض' } : { state: 'published', link: 'https://x' });
    }
    const html = await get();
    return { posts, id, post, attention: html.split('<section class="group attention">')[1]!.split('</section>')[0]! };
  }

  it("RV79-02: a story alone, its post out, is offered a story's first time (10:16), and the board takes it", async () => {
    const { posts, id, post, attention } = await storiesLeft(['facebook']);
    expect(attention).toContain('<input type="hidden" name="format" value="story">');
    expect(selected(attention)).toEqual(['2026-11-27', '10:16']);
    expect((await post(`/posts/${id}/time`, { revision: '1', platform: 'facebook', format: 'story', day: '2026-11-27', time: '10:15' })).body).toContain('فات');
    const res = await post(`/posts/${id}/time`, { revision: '1', platform: 'facebook', format: 'story', day: '2026-11-27', time: '10:16' });
    expect(res.body).not.toContain('class="flash err"');
    expect(posts.get(id)!.targets.find((t) => t.platform === 'facebook' && t.format === 'story')).toMatchObject({ state: 'prepared', at: '2026-11-27T10:16' });
  });

  it('RV79-02: stories left after their posts went out are offered 10:16 in every form, and one time for all of them takes it', async () => {
    const { posts, id, post, attention } = await storiesLeft(['facebook', 'instagram']);
    expect(attention).toContain('hx-post="/posts/1/times-again"');
    expect(selected(attention)).toEqual(['2026-11-27', '10:16', '2026-11-27', '10:16', '2026-11-27', '10:16']);
    const res = await post(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-27', time: '10:16' });
    expect(res.body).not.toContain('class="flash err"');
    expect(posts.get(id)!.targets.filter((t) => t.format === 'story').map((t) => [t.platform, t.state, t.at])).toEqual([
      ['facebook', 'prepared', '2026-11-27T10:16'],
      ['instagram', 'prepared', '2026-11-27T10:16'],
    ]);
  });

  it("APR-13: a waiting post keeps its own time picked, the first time offered beside the quarter hours", async () => {
    const { posts, get } = board('2026-11-27T09:06');
    posts.create(ready({ kind: 'free' }));
    const html = await get();
    expect(html).toContain('<option value="09:08">');
    expect(html).toContain('<option value="10:00" selected>');
  });
});

describe("EXT-07 the idea's own pages on the board (ADR-071)", () => {
  /** A board with a page that shows what it was asked and one that fails, its errors logged */
  function withPages() {
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const errors: string[] = [];
    const log: Logger = { info: () => {}, warn: () => {}, error: (m) => errors.push(m) };
    const pages: BoardPage[] = [
      { path: '/clicks', title: 'الإحصائيات', render: async (query) => ({ body: `<p>asked ${JSON.stringify(query)}</p>`, style: '.asked { color: red; }' }) },
      {
        path: '/broken',
        title: 'مكسورة',
        render: async () => {
          throw new Error('boom');
        },
      },
    ];
    const app = buildBoardServer({ version: 't', posts, log, pages });
    cleanup.push(() => app.close());
    const get = (url: string) => app.inject({ method: 'GET', url });
    return { get, errors };
  }
  const nav = (html: string) => html.slice(html.indexOf('<nav>'), html.indexOf('</nav>'));

  it("EXT-07: a page is served in the board's frame with its own style, the query's single values passed as text, and named in the header", async () => {
    const { get } = withPages();
    const res = await get('/clicks?from=2026-12-01&to=2026-12-02&x=1&x=2');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('<title>TenderShare · الإحصائيات</title>');
    expect(res.body).toContain('<main id="page"><p>asked {"from":"2026-12-01","to":"2026-12-02"}</p></main>');
    expect(res.body).toContain('.asked { color: red; }');
    expect(res.body).toContain('<dialog id="viewer"');
    expect(nav(res.body)).toBe('<nav><a href="/">بورد الموافقة</a><a href="/history">التاريخ</a><a href="/clicks" class="here" aria-current="page">الإحصائيات</a><a href="/broken">مكسورة</a>');
  });

  it("EXT-07: the board, the history and the restore page link the idea's pages after the history", async () => {
    const { get } = withPages();
    for (const url of ['/', '/history', '/restore']) {
      const html = (await get(url)).body;
      expect(nav(html), url).toContain('<a href="/history"');
      expect(nav(html), url).toContain('</a><a href="/clicks">الإحصائيات</a><a href="/broken">مكسورة</a>');
    }
  });

  it('EXT-07: a page that fails shows a line in its frame, and the log has the error', async () => {
    const { get, errors } = withPages();
    const res = await get('/broken');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<main id="page"><p class="flash err" role="status">حصل خطأ مش متوقع والصفحة ماتعرضتش. التفاصيل في اللوج.</p></main>');
    expect(res.body).not.toContain('boom');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Board page \/broken failed: Error: boom/);
  });

  it('EXT-07: a board without pages links only its own', async () => {
    const app = buildBoardServer({ version: 't', posts: createPosts(postsDb(), { kinds: TEST_KINDS }) });
    cleanup.push(() => app.close());
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(nav(html)).toBe('<nav><a href="/" class="here" aria-current="page">بورد الموافقة</a><a href="/history">التاريخ</a>');
    expect((await app.inject({ method: 'GET', url: '/clicks' })).statusCode).toBe(404);
  });
});

describe('APR-15 the board with APPROVAL=off (ADR-082)', () => {
  function board(selfApproving: boolean) {
    let now = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => now });
    const app = buildBoardServer({ version: 't', posts, ...(selfApproving ? { selfApproving: true } : {}) });
    cleanup.push(() => app.close());
    const get = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    return { posts, get, at: (t: string) => (now = new Date(t)) };
  }
  /** The post's card or line on the board */
  const itemOf = (html: string, id: number) => {
    const start = html.lastIndexOf('<', html.indexOf(`data-post="${id}"`));
    const tag = html.startsWith('<article', start) ? '</article>' : '</li>';
    return html.slice(start, html.indexOf(tag, start));
  };
  /** A post the program held, one it approved, and one the admin approved */
  function three(selfApproving: boolean) {
    const { posts, get } = board(selfApproving);
    const held = posts.create(ready({ items: [{ kind: 'tender', id: '501' }] }));
    const self = posts.create(ready({ items: [{ kind: 'tender', id: '502' }] }));
    posts.selfApprove((post) => (post.id === held ? 'الصورة <b>كلها</b> AI' : null));
    const admin = posts.create(ready({ items: [{ kind: 'tender', id: '503' }] }));
    posts.approve(admin, 1, 'board', 'admin');
    return { get, held, self, admin };
  }

  it('APR-15 a waiting post the program held says why, escaped; an approved post says the program approved it, not one the admin approved', async () => {
    const { get, held, self, admin } = three(true);
    const html = await get();
    expect(itemOf(html, held)).toContain('<p class="warn held">✋ ماتوافقش عليه لوحده: الصورة &lt;b&gt;كلها&lt;/b&gt; AI</p>');
    expect(itemOf(html, held)).toContain('✓ موافقة');
    expect(html).not.toContain('<b>كلها');
    expect(itemOf(html, self)).toContain(' · اتوافق عليه لوحده');
    expect(itemOf(html, admin)).not.toContain('اتوافق عليه لوحده');
  });

  it('APR-15 with approval on, the board says nothing of the program\'s approval', async () => {
    const { get } = three(false);
    const html = await get();
    expect(html).not.toContain('ماتوافقش عليه لوحده');
    expect(html).not.toContain('اتوافق عليه لوحده');
  });

  it('APR-15 a published post deleted from the bot says so on its line, and its link is gone', async () => {
    const { posts, get, at } = board(true);
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:13');
    for (const t of posts.get(id)!.targets) {
      posts.claim(t.id);
      posts.settle(t.id, { state: 'published', link: `https://x.test/${t.platform}` });
    }
    posts.markDeleted(posts.get(id)!.targets.find((t) => t.platform === 'telegram')!.id, 'bot');
    const item = itemOf(await get(), id);
    expect(item).toContain('<span class="mark m-ok" aria-hidden="true">✓</span> 10:00 ص · <span class="pn p-facebook">فيسبوك</span><br>');
    expect(item).toContain('<span class="mark m-off" aria-hidden="true">✗</span> 10:00 ص · <span class="pn p-telegram">تليجرام</span> · اتمسح');
    expect(item).not.toContain('https://x.test/telegram');
    expect(item).toContain('<a class="p-facebook" href="https://x.test/facebook" target="_blank" rel="noreferrer">اللينك</a>');
  });
});
