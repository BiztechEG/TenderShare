import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Browser as Chromium, type BrowserContext, chromium } from 'playwright';
import { buildBoardServer, type BoardBrowser } from '../src/engine/board/server.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { BROWSER_WINDOW_MS, createBrowser, type WindowState } from '../src/engine/publish/browser.ts';
import { BLOCK_STEPS, createLinkedInPublisher, LOGIN_NOTE as LINKEDIN_LOGIN } from '../src/engine/publish/linkedin.ts';
import { createPublishing } from '../src/engine/publish/publisher.ts';
import { createWhatsAppPublisher, LOGIN_NOTE as WHATSAPP_LOGIN } from '../src/engine/publish/whatsapp.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

let chromiumBrowser: Chromium;
beforeAll(async () => {
  chromiumBrowser = await chromium.launch();
});
afterAll(async () => {
  await chromiumBrowser.close();
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

const WHATSAPP = 'https://web.whatsapp.com/';
const LINKEDIN = 'https://www.linkedin.com/company/1/admin/page-posts/published/';

/** Waits until `ok` holds, or fails after `ms` */
async function until(ok: () => boolean, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Whether a promise is still pending after a moment */
async function pending(promise: Promise<unknown>, ms = 300): Promise<boolean> {
  const later = Symbol('later');
  return (await Promise.race([promise.then(() => null, () => null), new Promise((resolve) => setTimeout(() => resolve(later), ms))])) === later;
}

/**
 * The program's browser on a headless Chromium: each open is a new context whose every address answers a small page,
 * recorded with the options it was opened with. With `gate`, a visible open waits until the test releases it, or fails it.
 */
function programBrowser(options: { windowMs?: number; failVisible?: string; gate?: boolean } = {}) {
  const opens: { visible: boolean; context: BrowserContext; closed: boolean }[] = [];
  const lines: string[] = [];
  const gates: ((fail?: string) => void)[] = [];
  const browser = createBrowser(
    async ({ visible }) => {
      if (visible && options.gate) await new Promise<void>((resolve, reject) => gates.push((fail) => (fail ? reject(new Error(fail)) : resolve())));
      if (visible && options.failVisible) throw new Error(options.failVisible);
      const context = await chromiumBrowser.newContext();
      await context.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<title>site</title><p>site</p>' }));
      const opened = { visible, context, closed: false };
      context.on('close', () => (opened.closed = true));
      opens.push(opened);
      cleanup.push(() => context.close().catch(() => {}));
      return context;
    },
    { info: (line) => lines.push(line) },
    options.windowMs === undefined ? {} : { windowMs: options.windowMs },
  );
  return { browser, opens, lines, gated: () => gates.length, release: (fail?: string) => gates.shift()!(fail) };
}

describe("PUB-11 the program's browser shown on the screen", { timeout: 30_000 }, () => {
  it("PUB-11: shows the profile in a visible window on the page asked; the browser's works wait until the admin closes it", async () => {
    const { browser, opens, lines } = programBrowser();
    expect(browser.show('واتساب', WHATSAPP)).toBe(true);
    await until(() => browser.window().state === 'open');
    expect(opens).toHaveLength(1);
    expect(opens[0]!.visible).toBe(true);
    await until(() => opens[0]!.context.pages()[0]?.url() === WHATSAPP);
    const shown = browser.window();
    expect(shown.state === 'open' && shown.site).toBe('واتساب');
    expect(shown.state === 'open' && shown.until.getTime() - Date.now()).toBeGreaterThan(BROWSER_WINDOW_MS - 5_000);

    const post = browser.use(async () => 'published');
    expect(await pending(post)).toBe(true);
    await opens[0]!.context.pages()[0]!.close();
    expect(await post).toBe('published');
    expect(opens[1]!.visible).toBe(false);
    const closed = browser.window();
    expect(closed.state === 'closed' && closed.last?.why).toBe('closed');
    expect(lines.some((l) => l.includes('on the screen'))).toBe(true);
  });

  it('PUB-11: waits for a work in progress, and the board can drop it while it waits', async () => {
    const { browser, opens } = programBrowser();
    let finish = () => {};
    const work = browser.use(() => new Promise<string>((resolve) => (finish = () => resolve('done'))));
    await until(() => opens.length === 1);
    expect(browser.show('واتساب', WHATSAPP)).toBe(true);
    expect(browser.window()).toEqual({ state: 'waiting', site: 'واتساب' });
    expect(browser.show('لينكدإن', 'https://www.linkedin.com/')).toBe(false);
    expect(browser.closeWindow()).toBe(true);
    const dropped = browser.window();
    expect(dropped.state === 'closed' && dropped.last?.why).toBe('dropped');
    finish();
    expect(await work).toBe('done');
    expect(await browser.use(async () => 'next')).toBe('next');
    expect(opens.map((o) => o.visible)).toEqual([false, false]);
  });

  it("PUB-11: a window asked again after one was dropped is not closed by the dropped one's turn", async () => {
    const { browser, opens } = programBrowser();
    let finish = () => {};
    const work = browser.use(() => new Promise<void>((resolve) => (finish = resolve)));
    await until(() => opens.length === 1);
    browser.show('واتساب', WHATSAPP);
    browser.closeWindow();
    expect(browser.show('واتساب', WHATSAPP)).toBe(true);
    finish();
    await work;
    await until(() => browser.window().state === 'open');
    expect(opens.filter((o) => o.visible)).toHaveLength(1);
    expect(browser.closeWindow()).toBe(true);
    await until(() => browser.window().state === 'closed');
  });

  it('PUB-11: the window closes by itself when its time is up, and the works go on', async () => {
    const { browser, opens } = programBrowser({ windowMs: 400 });
    browser.show('واتساب', WHATSAPP);
    await until(() => browser.window().state === 'open');
    let closed = false;
    opens[0]!.context.on('close', () => (closed = true));
    expect(await browser.use(async () => 'after')).toBe('after');
    expect(closed).toBe(true);
    const state = browser.window();
    expect(state.state === 'closed' && state.last?.why).toBe('time');
  });

  it("PUB-11: the board's close button closes the open window", async () => {
    const { browser, opens } = programBrowser();
    browser.show('لينكدإن', 'https://www.linkedin.com/company/1/admin/page-posts/published/');
    await until(() => browser.window().state === 'open');
    let closed = false;
    opens[0]!.context.on('close', () => (closed = true));
    expect(browser.closeWindow()).toBe(true);
    await until(() => browser.window().state === 'closed');
    expect(closed).toBe(true);
    const state = browser.window();
    expect(state.state === 'closed' && state.last).toMatchObject({ site: 'لينكدإن', why: 'asked' });
    expect(browser.closeWindow()).toBe(false);
  });

  it('PUB-11: a profile that cannot open on the screen says why, and the works go on', async () => {
    const { browser } = programBrowser({ failVisible: 'profile in use' });
    expect(browser.show('واتساب', WHATSAPP)).toBe(true);
    await until(() => browser.window().state === 'closed');
    const state = browser.window();
    expect(state.state === 'closed' && state.last).toMatchObject({ why: 'failed', error: 'profile in use' });
    expect(await browser.use(async () => 'after')).toBe('after');
  });

  it('RV107-02 PUB-11: a window dropped while it opens is closed at once, and one asked again meanwhile is not overwritten', async () => {
    const { browser, opens, gated, release } = programBrowser({ gate: true });
    browser.show('واتساب', WHATSAPP);
    await until(() => gated() === 1);
    expect(browser.closeWindow()).toBe(true);
    expect(browser.show('لينكدإن', LINKEDIN)).toBe(true);
    release();
    await until(() => gated() === 1);
    expect(opens).toHaveLength(1);
    await until(() => opens[0]!.closed);
    expect(browser.window()).toEqual({ state: 'waiting', site: 'لينكدإن' });
    release();
    await until(() => browser.window().state === 'open');
    expect(browser.window()).toMatchObject({ state: 'open', site: 'لينكدإن' });
    expect(browser.closeWindow()).toBe(true);
    await until(() => browser.window().state === 'closed');
    expect(opens.map((o) => o.closed)).toEqual([true, true]);
  });

  it('RV107-02 PUB-11: a window dropped while it fails to open leaves a window asked again meanwhile as it is', async () => {
    const { browser, opens, gated, release } = programBrowser({ gate: true });
    browser.show('واتساب', WHATSAPP);
    await until(() => gated() === 1);
    browser.closeWindow();
    expect(browser.show('لينكدإن', LINKEDIN)).toBe(true);
    release('profile in use');
    await until(() => gated() === 1);
    expect(browser.window()).toEqual({ state: 'waiting', site: 'لينكدإن' });
    // The new ask's own cancel still works, also while it opens.
    expect(browser.closeWindow()).toBe(true);
    release();
    expect(await browser.use(async () => 'after')).toBe('after');
    expect(opens.filter((o) => o.visible).map((o) => o.closed)).toEqual([true]);
    const state = browser.window();
    expect(state.state === 'closed' && state.last).toMatchObject({ site: 'لينكدإن', why: 'dropped' });
  });

  it('RV107-01 PUB-11: the browser publishers are held while a window is asked for or open', async () => {
    const { browser } = programBrowser();
    const publishers = [
      createLinkedInPublisher({ browser, pageId: '1', screenshotDir: '.' }),
      createWhatsAppPublisher({ browser, channel: 'Test', screenshotDir: '.' }),
    ];
    expect(publishers.map((p) => p.held?.())).toEqual([false, false]);
    browser.show('واتساب', WHATSAPP);
    expect(publishers.map((p) => p.held?.())).toEqual([true, true]);
    await until(() => browser.window().state === 'open');
    expect(publishers.map((p) => p.held?.())).toEqual([true, true]);
    browser.closeWindow();
    await until(() => browser.window().state === 'closed');
    expect(publishers.map((p) => p.held?.())).toEqual([false, false]);
  });

  it("RV107-01 PUB-11: the publish run leaves a held browser publisher's due target approved, not claimed, and sends it once free", async () => {
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    let held = true;
    const sent: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers: {
        facebook: {
          browser: true,
          held: () => held,
          publish: async ({ target }) => {
            sent.push(target.platform);
            return 'https://www.facebook.com/1/posts/2';
          },
        },
      },
      log: { info: () => {}, error: () => {} },
      alert: () => {},
    });
    const target = () => posts.get(id)!.targets.find((t) => t.platform === 'facebook')!;
    await publishing.run();
    expect(target().state).toBe('approved');
    expect(sent).toEqual([]);
    held = false;
    await publishing.run();
    expect(target().state).toBe('published');
    expect(sent).toEqual(['facebook']);
  });

  it('PUB-11: the login and block alerts point to the board page first, and still give the command', () => {
    for (const note of [WHATSAPP_LOGIN, LINKEDIN_LOGIN, BLOCK_STEPS]) {
      expect(note).toContain('متصفح البرنامج');
      expect(note).toContain('npm run browser:login');
    }
  });
});

/** The board with a stand-in for the program's browser window */
function board(sites: BoardBrowser['sites'] | null, start: WindowState = { state: 'closed' }) {
  let state = start;
  const shown: [string, string][] = [];
  let closes = 0;
  const window: BoardBrowser['window'] = {
    show(site, url) {
      if (state.state !== 'closed') return false;
      shown.push([site, url]);
      state = { state: 'waiting', site };
      return true;
    },
    window: () => state,
    closeWindow() {
      closes++;
      if (state.state === 'closed') return false;
      state = { state: 'closed', last: { site: 'واتساب', why: 'asked', at: new Date() } };
      return true;
    },
  };
  const posts = createPosts(postsDb(), { kinds: TEST_KINDS });
  const app = buildBoardServer({ version: 't', posts, ...(sites ? { browser: { sites, window } } : {}) });
  cleanup.push(() => app.close());
  const get = async (url: string) => {
    const res = await app.inject({ method: 'GET', url });
    return { status: res.statusCode, body: res.body };
  };
  const post = async (url: string, payload = '', headers: Record<string, string> = {}) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300', ...headers },
      payload,
    });
    return { status: res.statusCode, body: res.body };
  };
  return { get, post, shown, closes: () => closes, set: (s: WindowState) => (state = s) };
}

const SITES: BoardBrowser['sites'] = [
  { platform: 'linkedin', url: 'https://www.linkedin.com/company/1/admin/page-posts/published/' },
  { platform: 'whatsapp', url: WHATSAPP },
];

describe("PUB-11 the board's program browser page", () => {
  it('PUB-11: the header links the page when a browser platform is set up; it has a button for each and says the others have none', async () => {
    const b = board(SITES);
    expect((await b.get('/')).body).toContain('href="/browser"');
    const page = await b.get('/browser');
    expect(page.status).toBe(200);
    expect(page.body).toContain('متصفح البرنامج');
    expect(page.body).toMatch(/hx-post="\/browser\/open"[^>]*whatsapp/);
    expect(page.body).toMatch(/hx-post="\/browser\/open"[^>]*linkedin/);
    expect(page.body).toContain('تليجرام وفيسبوك وإنستجرام');
    expect(page.body).not.toContain('every 3s');
  });

  it('PUB-11: without a browser platform there is no such page or link', async () => {
    const b = board(null);
    expect((await b.get('/')).body).not.toContain('href="/browser"');
    expect((await b.get('/browser')).status).toBe(404);
  });

  it("PUB-11: a button asks for the window on its platform's page; the page then updates itself", async () => {
    const b = board(SITES);
    const res = await b.post('/browser/open', 'platform=whatsapp');
    expect(res.status).toBe(200);
    expect(b.shown).toEqual([['واتساب', WHATSAPP]]);
    expect(res.body).toContain('every 3s');
    expect(res.body).toContain('hx-get="/browser/state"');
    expect(res.body).toContain('هيفتح أول ما');
  });

  it('PUB-11: a platform with no browser, or a second window, opens nothing and says why', async () => {
    const b = board(SITES);
    const telegram = await b.post('/browser/open', 'platform=telegram');
    expect(telegram.body).toContain('flash err');
    expect(b.shown).toEqual([]);
    await b.post('/browser/open', 'platform=whatsapp');
    const again = await b.post('/browser/open', 'platform=linkedin');
    expect(again.body).toContain('flash err');
    expect(b.shown).toHaveLength(1);
  });

  it('PUB-11: an open window shows until when, with a button that closes it', async () => {
    const b = board(SITES, { state: 'open', site: 'واتساب', until: new Date('2026-12-13T11:45:00') });
    const state = await b.get('/browser/state');
    expect(state.body).toContain('11:45 ص');
    expect(state.body).toContain('hx-post="/browser/close"');
    expect(state.body).not.toMatch(/hx-post="\/browser\/open"/);
    const closed = await b.post('/browser/close');
    expect(b.closes()).toBe(1);
    expect(closed.body).toContain('flash ok');
    expect(closed.body).not.toContain('every 3s');
  });

  it('PUB-11: a closed window says why the last one closed or could not open', async () => {
    const b = board(SITES, { state: 'closed', last: { site: 'واتساب', why: 'failed', at: new Date('2026-12-13T11:30:00'), error: 'البروفايل <مفتوح>' } });
    const page = await b.get('/browser');
    expect(page.body).toContain('ماتفتحش');
    expect(page.body).toContain('البروفايل &lt;مفتوح&gt;');
    expect(page.body).toContain('11:30 ص');
  });

  it('PUB-11: the actions take only the board page\'s requests', async () => {
    const b = board(SITES);
    expect((await b.post('/browser/open', 'platform=whatsapp', { 'hx-request': 'false' })).status).toBe(403);
    expect(b.shown).toEqual([]);
  });
});
