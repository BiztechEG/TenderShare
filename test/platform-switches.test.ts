import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import { historyPage, historyView } from '../src/engine/board/history.ts';
import { buildBoardServer } from '../src/engine/board/server.ts';
import type { Logger } from '../src/engine/logger.ts';
import { createPosts, MISSED_NOTE } from '../src/engine/posts/posts.ts';
import { createPublishing, KillSwitchOn, NothingPublished, type Publisher } from '../src/engine/publish/publisher.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

// The board's times are Cairo's; CI runs in UTC.
let tz: string | undefined;
beforeAll(() => {
  tz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

/** The posts component on its own database, its clock at `start` and movable */
function clocked(start = '2026-11-27T08:00', db = postsDb()) {
  let clock = new Date(start);
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  return { db, posts, at: (t: string) => (clock = new Date(t)) };
}
const stateOf = (posts: ReturnType<typeof clocked>['posts'], id: number, platform: string) => posts.get(id)!.targets.find((t) => t.platform === platform)!;

describe('APR-07 a switch per platform, in the engine (ADR-046)', () => {
  it('every platform starts on; a switch turned is kept over a restart, and turning it to what it is keeps its time', () => {
    const { db, posts, at } = clocked();
    expect(Object.values(posts.platformSwitches())).toEqual(Array(5).fill({ on: true, changedAt: null }));

    expect(posts.setPlatformSwitch('facebook', false)).toEqual({ on: false, changedAt: '2026-11-27T06:00:00.000Z' });
    at('2026-11-27T09:00');
    expect(posts.setPlatformSwitch('facebook', false).changedAt).toBe('2026-11-27T06:00:00.000Z');

    const again = createPosts(db, { kinds: TEST_KINDS });
    expect(again.platformSwitches().facebook).toEqual({ on: false, changedAt: '2026-11-27T06:00:00.000Z' });
    expect(again.platformSwitches().telegram.on).toBe(true);
    expect(again.setPlatformSwitch('facebook', true).on).toBe(true);
  });

  it('off: nothing is due or claimed on that platform, the others go on; on again, its approved target goes out', () => {
    const { posts, at } = clocked();
    const id = posts.create(ready());
    posts.setPlatformSwitch('facebook', false);
    // Approval is not refused: the target waits for the platform.
    expect(posts.approve(id, 1, 'board', 'admin').approved.map((t) => t.platform)).toEqual(['telegram', 'facebook']);
    at('2026-11-27T10:00');

    expect(posts.due().map((d) => d.platform)).toEqual(['telegram']);
    expect(posts.claim(stateOf(posts, id, 'facebook').id)).toBeNull();
    expect(stateOf(posts, id, 'facebook').state).toBe('approved');
    expect(posts.claim(stateOf(posts, id, 'telegram').id)).not.toBeNull();

    posts.setPlatformSwitch('facebook', true);
    expect(posts.due().map((d) => d.platform)).toEqual(['facebook']);
  });

  it('a target held past its time by more than an hour is missed and waits on the board for a new time (ADR-027, ADR-030)', () => {
    const { posts, at } = clocked();
    const id = posts.create(ready({ targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    posts.setPlatformSwitch('facebook', false);
    at('2026-11-27T11:01');
    expect(posts.expire().map((e) => e.reason)).toEqual(['missed']);
    posts.setPlatformSwitch('facebook', true);
    expect(posts.due()).toEqual([]);
    expect(stateOf(posts, id, 'facebook')).toMatchObject({ state: 'expired', lastError: MISSED_NOTE });
  });

  it('a platform switched off while a target is sent drops its retry and the last step before publishing; nothing goes out', () => {
    const { db, posts, at } = clocked();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:00');
    const telegram = stateOf(posts, id, 'telegram').id;
    const facebook = stateOf(posts, id, 'facebook').id;
    posts.claim(telegram);
    posts.claim(facebook);
    posts.setPlatformSwitch('telegram', false);
    posts.setPlatformSwitch('facebook', false);

    expect(posts.retry(telegram, 2, 'تليجرام مش بيرد')).toBe('dropped');
    expect(posts.beforeRetry(facebook)).toBe(false);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['approved', 'approved']);
    const dropped = db.prepare("SELECT detail FROM events WHERE action = 'retry dropped' ORDER BY id").all() as { detail: string }[];
    expect(dropped.map((e) => JSON.parse(e.detail))).toEqual([{ reason: 'platform off', error: 'تليجرام مش بيرد' }, { reason: 'platform off' }]);

    // The history page's record says why.
    const view = historyView(posts, { from: '2026-11-27' }, { now: posts.now() });
    expect(historyPage(view)).toContain('المحاولة على تليجرام فشلت: تليجرام مش بيرد، واللي بعدها اتلغت: تليجرام اتقفلت من البورد، ومفيش حاجة اتبعتت');
  });

  it('the kill switch stops everything whatever the platform switches say', () => {
    const { posts, at } = clocked();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:00');
    posts.setKillSwitch(true);
    expect(posts.due()).toEqual([]);
    expect(posts.claim(stateOf(posts, id, 'telegram').id)).toBeNull();
    posts.setKillSwitch(false);
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook']);
  });
});

describe('APR-07 a publishing run and a platform switched off (ADR-046, RV48-04)', () => {
  /** A post for 10:00 on Telegram and Facebook, approved, the clock at 10:00; each platform's publisher answers as given */
  function publishing(answers: Partial<Record<'telegram' | 'facebook', Publisher['publish']>>, browser = false, retryWaits = [0, 0]) {
    const { db, posts, at } = clocked();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    at('2026-11-27T10:00');
    const sent: string[] = [];
    const alerts: string[] = [];
    const publisher = (platform: 'telegram' | 'facebook'): Publisher => ({
      publish: async (claimed, stillGo) => {
        sent.push(platform);
        return answers[platform] ? answers[platform](claimed, stillGo) : `https://${platform}.test/${claimed.post.id}`;
      },
      ...(browser ? { browser: true } : {}),
    });
    const run = createPublishing({
      posts,
      publishers: { telegram: publisher('telegram'), facebook: publisher('facebook') },
      log: { info: () => {}, error: () => {} },
      alert: (text) => alerts.push(text),
      retryWaits,
    });
    const dropped = () => (db.prepare("SELECT detail FROM events WHERE action = 'retry dropped' ORDER BY id").all() as { detail: string }[]).map((e) => JSON.parse(e.detail));
    return { posts, id, run, sent, alerts, dropped };
  }

  it('sends nothing to a platform switched off, the others go out; on again, it goes out', async () => {
    const { posts, id, run, sent } = publishing({});
    posts.setPlatformSwitch('telegram', false);
    await run.run();
    expect(sent).toEqual(['facebook']);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['approved', 'published']);
    posts.setPlatformSwitch('telegram', true);
    await run.run();
    expect(sent).toEqual(['facebook', 'telegram']);
    expect(stateOf(posts, id, 'telegram').state).toBe('published');
  });

  it('a retry waiting is dropped when its platform is switched off after a failed attempt; nobody is told, and it goes out once on', async () => {
    let attempts = 0;
    const { posts, id, run, sent, alerts, dropped } = publishing({
      telegram: async () => {
        if (++attempts > 1) return 'https://t.me/tenders/9';
        posts.setPlatformSwitch('telegram', false);
        throw new NothingPublished('تليجرام مش بيرد');
      },
    });
    await run.run();
    expect(sent).toEqual(['telegram', 'facebook']);
    expect(stateOf(posts, id, 'telegram').state).toBe('approved');
    expect(dropped()).toEqual([{ reason: 'platform off', error: 'تليجرام مش بيرد' }]);
    expect(alerts).toEqual([]);
    posts.setPlatformSwitch('telegram', true);
    await run.run();
    expect(stateOf(posts, id, 'telegram').state).toBe('published');
  });

  it('a platform switched off while a retry waits drops it when the wait ends: no second attempt (RV49-01)', async () => {
    const { posts, id, run, sent, alerts, dropped } = publishing(
      {
        telegram: async () => {
          throw new NothingPublished('تليجرام مش بيرد');
        },
      },
      false,
      [200, 0],
    );
    const going = run.run();
    // The first attempt has failed with the platform on, and the retry waits.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent.filter((p) => p === 'telegram')).toHaveLength(1);
    expect(stateOf(posts, id, 'telegram').state).toBe('publishing');
    posts.setPlatformSwitch('telegram', false);
    await going;
    expect(sent.filter((p) => p === 'telegram')).toHaveLength(1);
    expect(stateOf(posts, id, 'telegram').state).toBe('approved');
    expect(dropped()).toEqual([{ reason: 'platform off', error: 'تليجرام مش بيرد' }]);
    expect(alerts).toEqual([]);
  });

  it('a browser publisher asked before its click, once its platform was switched off, sends nothing and the target waits (RV48-01)', async () => {
    const { posts, id, run, alerts, dropped } = publishing(
      {
        telegram: async (_claimed, stillGo) => {
          posts.setPlatformSwitch('telegram', false);
          if (stillGo && !stillGo()) throw new KillSwitchOn();
          return 'https://t.me/tenders/10';
        },
      },
      true,
    );
    await run.run();
    expect(stateOf(posts, id, 'telegram').state).toBe('approved');
    expect(stateOf(posts, id, 'facebook').state).toBe('published');
    expect(dropped()).toEqual([{ reason: 'platform off' }]);
    expect(alerts).toEqual([]);
  });
});

describe('APR-07 the switches on the board (ADR-046)', () => {
  const told: string[] = [];
  const log: Logger = { info: () => {}, warn: (m) => told.push(m), error: () => {} };
  function board(setUp?: ('telegram' | 'facebook' | 'instagram' | 'linkedin' | 'whatsapp')[]) {
    told.length = 0;
    const { posts, at } = clocked();
    const app = buildBoardServer({ version: 't', posts, log, ...(setUp ? { setUp } : {}) });
    cleanup.push(() => app.close());
    const get = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    const post = (form: Record<string, string>, headers: Record<string, string> = {}) =>
      app.inject({
        method: 'POST',
        url: '/platform-switch',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', ...headers },
        payload: new URLSearchParams(form).toString(),
      });
    return { posts, at, get, post };
  }
  const platformsOf = (html: string) => {
    const start = html.indexOf('<div class="platforms"');
    return html.slice(start, html.indexOf('</div>', start));
  };
  const nextPost = (html: string) => /<span>البوست الجاي<\/span><b>([^<]*)<\/b>/.exec(html)?.[1];

  it('shows a switch for each platform set up, and says which are not set up', async () => {
    const { get } = board(['telegram', 'facebook']);
    const html = platformsOf(await get());
    expect(html).toContain('<button class="pswitch p-telegram on" hx-post="/platform-switch" hx-vals=\'{"platform": "telegram", "on": "off"}\'');
    expect(html).toContain('title="تليجرام شغالة: اضغط عشان تقفلها"><span class="dot"></span>تليجرام</button>');
    expect(html).toContain('hx-confirm="تقفل فيسبوك؟ مفيش حاجة هتتنشر عليها، والبوستات الجديدة هتتعمل من غيرها لحد ما تفتحها."');
    expect(html).toContain('<span class="pswitch unset" title="إنستجرام مالهاش إعدادات في .env">إنستجرام · مش متظبطة</span>');
    expect(html).toContain('واتساب · مش متظبطة');
  });

  it('turns a platform off and on, after a question; says it, logs it, and keeps the kill switch apart', async () => {
    const { posts, get, post } = board();
    const off = await post({ platform: 'facebook', on: 'off' });
    expect(off.body).toContain('فيسبوك اتقفلت: مفيش حاجة هتتنشر عليها، والبوستات الجديدة هتتعمل من غيرها');
    expect(platformsOf(off.body)).toContain('hx-vals=\'{"platform": "facebook", "on": "on"}\'');
    expect(platformsOf(off.body)).toContain('title="فيسبوك مقفولة من 2026-11-27 08:00: اضغط عشان تفتحها"><span class="dot"></span>فيسبوك · مقفولة</button>');
    expect(platformsOf(off.body)).toContain('hx-confirm="تفتح فيسبوك؟ المتوافق عليه اللي ميعاده فات من أقل من ساعة هيتنشر عليها على طول، والبوستات اللي اتعملت وهي مقفولة مش هتتضاف لها لوحدها."');
    expect(posts.platformSwitches().facebook.on).toBe(false);
    expect(posts.killSwitch().on).toBe(false);
    expect(await get()).toContain('النشر شغال');
    expect(told).toEqual(['The facebook switch was turned off from the board']);

    // Off again from a page not refreshed: nothing changes, nothing more is logged (RV50-04).
    await post({ platform: 'facebook', on: 'off' });
    expect(told).toHaveLength(1);

    expect((await post({ platform: 'facebook', on: 'on' })).body).toContain('فيسبوك اتفتحت');
    expect(posts.platformSwitches().facebook.on).toBe(true);
    expect(told).toEqual(['The facebook switch was turned off from the board', 'The facebook switch was turned on from the board']);
  });

  it('refuses a platform it does not know, a value that is not on or off, and a request not from the board page', async () => {
    const { posts, post } = board();
    expect((await post({ platform: 'tiktok', on: 'off' })).body).toContain('&quot;tiktok&quot; مش منصة');
    expect((await post({ platform: 'telegram', on: 'yes' })).body).toContain('&quot;yes&quot; مش on ولا off');
    expect((await post({ platform: 'telegram', on: 'off' }, { 'hx-request': 'false' })).statusCode).toBe(403);
    expect(Object.values(posts.platformSwitches()).every((s) => s.on)).toBe(true);
  });

  it('the next post leaves out a platform switched off, which sends nothing', async () => {
    const { posts, get, post } = board();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T12:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    expect(nextPost(await get())).toBe('النهارده 10:00 ص · تليجرام');
    expect(nextPost((await post({ platform: 'telegram', on: 'off' })).body)).toBe('النهارده 12:00 م · فيسبوك');
  });
});
