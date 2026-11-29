import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BOARD_HOST, type BoardActions, buildBoardServer } from '../src/engine/board/server.ts';
import { createPosts, type Post } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];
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

/** The titles of the columns the post's card is in */
function columnOf(html: string, id: number): string[] {
  return html
    .split('<section class="column">')
    .slice(1)
    .filter((section) => section.includes(`id="post-${id}"`))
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
    expect(columnOf(html, 1)).toEqual(['مستني الموافقة']);
    expect(html).toContain('src="/posts/1/image?r=1"');
    expect(html).toContain('<b>تليجرام</b> 10:00 · 2026-11-27');
    expect(html).toContain('hx-post="/posts/1/approve"');
    expect(html).toContain('max="2026-11-28T23:59"');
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
    db.prepare("UPDATE post_targets SET state = 'published' WHERE platform = 'telegram'").run();
    db.prepare("UPDATE post_targets SET state = 'failed', last_error = 'token expired' WHERE platform = 'facebook'").run();
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(columnOf(html, id)).toEqual(['اتنشر', 'فشل']);
    expect(html).toContain('<pre class="caption">نص &lt;اتنشر&gt;</pre>');
    expect(html).toContain('<pre class="caption">نص فشل</pre>');
    expect(html).toContain('(token expired)');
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

  it('an approval partly late says which platform was not approved; the expired one shows under "فشل" with a time form', async () => {
    const { id, approve } = late('2026-11-27T09:45');
    const res = await approve();
    expect(res.body).toContain('البوست 1 اتوافق عليه على فيسبوك؛ فات ميعاد الموافقة على تليجرام، فمتوافقش عليه');
    expect(columnOf(res.body, id)).toEqual(['متوافق عليه', 'فشل']);
    expect(res.body).toContain('<b>تليجرام</b> 10:00 · 2026-11-27 · فات ميعاد موافقته<form hx-post="/posts/1/time"');
  });

  it('an approval wholly late is shown as refused', async () => {
    const { approve, posts, id } = late('2026-11-27T14:00');
    const res = await approve();
    expect(res.body).toContain('class="flash err"');
    expect(res.body).toContain('البوست 1: فات ميعاد الموافقة على تليجرام، فيسبوك، فمتوافقش عليه');
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['expired', 'expired']);
  });
});
