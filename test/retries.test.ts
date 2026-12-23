import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBoardServer } from '../src/engine/board/server.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { type Claimed, createPosts, INTERRUPTED_NOTE, type Posts } from '../src/engine/posts/posts.ts';
import { BROWSER_RETRY_WAIT_MS, createPublishing, MayHavePublished, NothingPublished, PageDidNotOpen, type Publisher } from '../src/engine/publish/publisher.ts';
import { interruptedText } from '../src/program.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0)) await done();
});

/**
 * A post for 10:00 on Telegram and Facebook, approved at 08:00, the clock then at 10:00; Telegram's publisher answers
 * as `answer` says, attempt by attempt (a link, or an error to throw); it can move the clock and act on the posts
 */
function setup(
  answer: (attempt: number, claimed: Claimed, during: { setClock: (to: string) => void; posts: Posts }) => string | Error,
  options: { waits?: readonly number[]; browser?: boolean; browserWait?: number | 'default' } = {},
) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const id = posts.create(ready());
  posts.approve(id, 1, 'board', 'admin');
  clock = new Date('2026-11-27T10:00');
  const sent: number[] = [];
  const alerts: string[] = [];
  const lines: string[] = [];
  const publisher: Publisher = {
    publish: async (claimed) => {
      sent.push(claimed.post.id);
      const got = answer(sent.length, claimed, { setClock: (to) => (clock = new Date(to)), posts });
      if (got instanceof Error) throw got;
      return got;
    },
    ...(options.browser ? { browser: true } : {}),
  };
  const publishing = createPublishing({
    posts,
    publishers: { telegram: publisher },
    log: { info: (text) => lines.push(text), error: (text) => lines.push(text) },
    alert: (text) => alerts.push(text),
    retryWaits: options.waits ?? [0, 0],
    ...(options.browserWait === 'default' ? {} : { browserRetryWait: options.browserWait ?? 0 }),
  });
  const target = (platform: Platform = 'telegram') => posts.get(id)!.targets.find((t) => t.platform === platform)!;
  const events = (action: string) => db.prepare('SELECT detail FROM events WHERE target_id = ? AND action = ? ORDER BY id').all(target().id, action) as { detail: string | null }[];
  const screenshot = () => (db.prepare('SELECT screenshot FROM post_targets WHERE id = ?').get(target().id) as { screenshot: string | null }).screenshot;
  const attempts = () => (db.prepare('SELECT attempts FROM post_targets WHERE id = ?').get(target().id) as { attempts: number }).attempts;
  return { db, posts, id, publishing, sent, alerts, lines, target, events, attempts, screenshot, setClock: (to: string) => (clock = new Date(to)) };
}
const refused = () => new NothingPublished('تليجرام مش بيرد (ECONNREFUSED)');
const notOpen = () => new PageDidNotOpen('ما اتنشرش على لينكدإن: صفحة البوستات مافتحتش: page.goto: Timeout 30000ms exceeded', 'shot.png');
const NOT_OPEN = 'ما اتنشرش على لينكدإن: صفحة البوستات مافتحتش: page.goto: Timeout 30000ms exceeded';
const WHERE = 'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00)';

describe('PUB-10 a browser publisher whose page did not open tries once more (ADR-067)', () => {
  it('PUB-10: the page not opening, then opening: published at the second attempt, the admin not told', async () => {
    const { publishing, sent, alerts, lines, target, events, attempts } = setup((attempt) => (attempt === 1 ? notOpen() : 'https://www.linkedin.com/feed/update/urn:li:share:1/'), { browser: true });
    await publishing.run();
    expect(sent).toEqual([1, 1]);
    expect(target()).toMatchObject({ state: 'published', externalId: 'https://www.linkedin.com/feed/update/urn:li:share:1/' });
    expect(attempts()).toBe(2);
    expect(events('retrying')).toEqual([{ detail: JSON.stringify({ attempt: 2, error: NOT_OPEN }) }]);
    expect(alerts).toEqual([]);
    expect(lines).toEqual([`Post 1 on telegram was not published (attempt 1), trying again in 0 s: ${NOT_OPEN}`, 'Post 1 published on telegram (attempt 2): https://www.linkedin.com/feed/update/urn:li:share:1/']);
  });

  it('PUB-10: not opening twice: failed after 2 attempts, never a third, the alert says so with its screenshot', async () => {
    const { publishing, sent, alerts, lines, target } = setup(() => notOpen(), { browser: true });
    await publishing.run();
    expect(sent).toEqual([1, 1]);
    expect(target()).toMatchObject({ state: 'failed', lastError: NOT_OPEN });
    expect(alerts).toEqual([`${WHERE} ماتنشرش بعد 2 محاولات: ${NOT_OPEN}. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني\nصورة الصفحة ساعتها: shot.png`]);
    expect(lines.at(-1)).toBe(`Post 1 on telegram was not published (attempt 2): ${NOT_OPEN}`);
    await publishing.run();
    expect(sent).toHaveLength(2);
  });

  it('PUB-10: a failure after the page opened is never retried: failed, or unknown when it may have gone out', async () => {
    const typed = setup(() => new NothingPublished('ما اتنشرش على لينكدإن: الكابشن اللي اتكتب في لينكدإن مش زي الكابشن المعتمد', 'shot.png'), { browser: true });
    await typed.publishing.run();
    expect(typed.sent).toHaveLength(1);
    expect(typed.target().state).toBe('failed');
    expect(typed.events('retrying')).toEqual([]);
    const clicked = setup(() => new MayHavePublished('لينكدإن ماأكدش النشر بعد زرار Post: Timeout', 'shot.png'), { browser: true });
    await clicked.publishing.run();
    expect(clicked.sent).toHaveLength(1);
    expect(clicked.target().state).toBe('unknown');
  });

  it('PUB-10: a failure after the retry\'s page opened stays unknown, and the alert names the second attempt', async () => {
    const { publishing, sent, alerts, target } = setup((attempt) => (attempt === 1 ? notOpen() : new MayHavePublished('لينكدإن ماأكدش النشر بعد زرار Post: Timeout')), { browser: true });
    await publishing.run();
    expect(sent).toHaveLength(2);
    expect(target().state).toBe('unknown');
    expect(alerts).toEqual([expect.stringMatching(/^البوست 1 على تليجرام \(ميعاده 2026-11-27 10:00\) مش معروف اتنشر ولا لأ في المحاولة رقم 2 \(/)]);
  });

  it('PUB-10: the kill switch on before the retry drops it: approved again, nothing more sent, the admin not told', async () => {
    let switchOn: () => void = () => {};
    const { posts, publishing, sent, target, events, alerts } = setup((attempt) => {
      if (attempt > 1) return 'https://www.linkedin.com/feed/update/urn:li:share:2/';
      switchOn();
      return notOpen();
    }, { browser: true });
    switchOn = () => posts.setKillSwitch(true);
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
    expect(events('retry dropped')).toEqual([{ detail: JSON.stringify({ reason: 'kill switch', error: NOT_OPEN }) }]);
    expect(alerts).toEqual([]);
  });

  it('PUB-10: the platform switched off before the retry drops it too', async () => {
    const { posts, publishing, sent, target } = setup((attempt, _claimed, during) => (attempt === 1 ? (during.posts.setPlatformSwitch('telegram', false), notOpen()) : 'https://x/1'), { browser: true });
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
    expect(posts.platformSwitches().telegram.on).toBe(false);
  });

  it('PUB-10: the post\'s time ran out before the retry: failed with its reason and no retry (TooLate)', async () => {
    const { publishing, sent, alerts, target, screenshot } = setup((_attempt, _claimed, { setClock }) => (setClock('2026-11-27T11:01'), notOpen()), { browser: true });
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'failed', lastError: NOT_OPEN });
    // Its page is kept and named however it ends (RV84-02).
    expect(screenshot()).toBe('shot.png');
    expect(alerts).toEqual([`${WHERE} ماتنشرش، ووقته خلص قبل المحاولة التالية: ${NOT_OPEN}. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني
صورة الصفحة ساعتها: shot.png`]);
  });

  it("PUB-10: a retry the database cannot record keeps the page's screenshot on the failed target and in the alert (RV84-02)", async () => {
    const { posts, publishing, sent, alerts, target, screenshot } = setup(() => notOpen(), { browser: true });
    posts.retry = (() => {
      throw new Error('database is locked');
    }) as unknown as typeof posts.retry;
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'failed', lastError: NOT_OPEN });
    expect(screenshot()).toBe('shot.png');
    expect(alerts).toEqual([`${WHERE} ماتنشرش: ${NOT_OPEN}. المحاولة التالية ماتعملتش (database is locked): اديله ميعاد جديد من البورد لو عايزه يتبعت تاني
صورة الصفحة ساعتها: shot.png`]);
  });

  it('PUB-10: the retry waits 5 minutes by default, not a moment less (RV84-03)', async () => {
    expect(BROWSER_RETRY_WAIT_MS).toBe(300_000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    cleanup.push(() => vi.useRealTimers());
    const { publishing, sent, target } = setup((attempt) => (attempt === 1 ? notOpen() : 'https://x/1'), { browser: true, browserWait: 'default' });
    const run = publishing.run();
    await vi.advanceTimersByTimeAsync(299_999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await run;
    expect(sent).toHaveLength(2);
    expect(target().state).toBe('published');
  });

  it("PUB-10: the stop cuts the retry's wait off, the target approved again", async () => {
    const { publishing, sent, target } = setup(() => notOpen(), { browser: true, browserWait: 60_000 });
    const run = publishing.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await publishing.stop();
    await run;
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
  });

  it('PUB-10: an API publisher keeps its own retries for a PageDidNotOpen (three attempts)', async () => {
    const { publishing, sent } = setup(() => notOpen());
    await publishing.run();
    expect(sent).toHaveLength(3);
  });
});

describe('PUB-06 an API publisher retries twice, only when nothing was published (ADR-016)', () => {
  it('tries twice more after its waits, then marks the target failed and tells the admin once', async () => {
    const { publishing, sent, alerts, target, events, attempts } = setup(() => refused());
    await publishing.run();
    expect(sent).toEqual([1, 1, 1]);
    expect(target()).toMatchObject({ state: 'failed', lastError: 'تليجرام مش بيرد (ECONNREFUSED)' });
    expect(attempts()).toBe(3);
    expect(events('retrying')).toEqual([{ detail: '{"attempt":2,"error":"تليجرام مش بيرد (ECONNREFUSED)"}' }, { detail: '{"attempt":3,"error":"تليجرام مش بيرد (ECONNREFUSED)"}' }]);
    expect(alerts).toEqual(['البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتنشرش بعد 3 محاولات: تليجرام مش بيرد (ECONNREFUSED). اديله ميعاد جديد من البورد لو عايزه يتبعت تاني']);
    await publishing.run();
    expect(sent).toHaveLength(3);
  });

  it('a retry that goes out is published with its link, and the admin is not told', async () => {
    const { publishing, sent, alerts, target } = setup((attempt) => (attempt === 1 ? refused() : 'https://t.me/tenders/8'));
    await publishing.run();
    expect(sent).toHaveLength(2);
    expect(target()).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/8' });
    expect(alerts).toEqual([]);
  });

  it('never retries an answer that was lost: unknown after one attempt', async () => {
    const { publishing, sent, target } = setup(() => new Error('Request timed out after 120 seconds'));
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('unknown');
  });

  it('a browser publisher is never retried: its first failure is final', async () => {
    const { publishing, sent, target, alerts } = setup(() => refused(), { browser: true });
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('failed');
    expect(alerts[0]).toContain('ماتنشرش: ');
  });

  it('the kill switch turned on before a retry drops it: the target is approved again, and goes out once the switch is off (ADR-027)', async () => {
    let switchOn: () => void = () => {};
    const { posts, publishing, sent, target, events, alerts } = setup((attempt) => {
      if (attempt > 1) return 'https://t.me/tenders/9';
      switchOn();
      return refused();
    });
    switchOn = () => posts.setKillSwitch(true);
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
    expect(events('retry dropped')).toEqual([{ detail: '{"reason":"kill switch","error":"تليجرام مش بيرد (ECONNREFUSED)"}' }]);
    expect(alerts).toEqual([]);
    await publishing.run();
    expect(sent).toHaveLength(1);
    switchOn = () => {};
    posts.setKillSwitch(false);
    await publishing.run();
    expect(sent).toHaveLength(2);
    expect(target().state).toBe('published');
  });

  it("the program's stop cuts off a retry waiting: nothing more is sent and the target is approved again", async () => {
    const { publishing, sent, target, events } = setup(() => refused(), { waits: [60_000, 60_000] });
    const run = publishing.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await publishing.stop();
    await run;
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
    expect(events('retry dropped')).toEqual([{ detail: '{"reason":"stopped","error":"تليجرام مش بيرد (ECONNREFUSED)"}' }]);
    await publishing.run();
    expect(sent).toHaveLength(1);
  });

  it('a stop while an attempt is sent waits for its answer, and makes no retry after it', async () => {
    const { publishing, sent, target } = setup(() => refused(), { waits: [60_000, 60_000] });
    const run = publishing.run();
    // The attempt is on its way (sent) but not answered yet.
    expect(sent).toHaveLength(1);
    await publishing.stop();
    await run;
    expect(sent).toHaveLength(1);
    expect(target().state).toBe('approved');
  });

  it('a run does not wait for another run\'s retries, and two runs at once send a target once', async () => {
    const { publishing, sent, target } = setup(() => new Promise<never>(() => {}) as never);
    void publishing.run();
    void publishing.run();
    await Promise.all([publishing.run(), publishing.run()]);
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 1));
    expect(sent).toEqual([1]);
    expect(target().state).toBe('publishing');
  });
});

describe('PUB-06 a post is never published twice (ADR-016)', () => {
  it('a target whose platform answered with an ID is never due nor claimed again', () => {
    const { db, posts, target } = setup(() => 'x');
    db.prepare("UPDATE post_targets SET external_id = 'https://t.me/tenders/1' WHERE id = ?").run(target().id);
    expect(posts.due().map((d) => d.platform)).toEqual(['facebook']);
    expect(posts.claim(target().id)).toBeNull();
    expect(target().state).toBe('approved');
  });

  it('a target found publishing at start is unknown, with the reason and the alert; one with its link saved is published', () => {
    const { db, posts, id, target } = setup(() => 'x');
    posts.claim(target('telegram').id);
    posts.claim(target('facebook').id);
    db.prepare("UPDATE post_targets SET external_id = 'https://facebook.com/1' WHERE id = ?").run(target('facebook').id);
    // The program stops here; at the next start:
    const found = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T10:03') }).interrupted();
    expect(found.map((f) => [f.target.platform, f.target.state, f.link])).toEqual([
      ['telegram', 'unknown', null],
      ['facebook', 'published', 'https://facebook.com/1'],
    ]);
    expect(target('telegram')).toMatchObject({ state: 'unknown', lastError: INTERRUPTED_NOTE });
    expect(interruptedText(found[0]!)).toBe(
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) كان بيتنشر لما البرنامج وقف، ومش معروف اتنشر ولا لأ: بص على تليجرام. لو لقيته سجّل لينكه في البورد، ولو مش موجود اديله ميعاد جديد. مش هيتبعت تاني لوحده',
    );
    expect(posts.due()).toEqual([]);
    expect(posts.interrupted()).toEqual([]);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['unknown', 'published']);
  });
});

describe('PUB-06 sending a failed or unknown target again needs a new time and a new approval (ADR-016)', () => {
  it('a failed target: its old time is refused; a new one is a new revision that waits for approval', async () => {
    const { posts, id, publishing, sent, target, setClock } = setup((attempt) => (attempt <= 3 ? refused() : 'https://t.me/tenders/4'));
    await publishing.run();
    expect(target().state).toBe('failed');
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-27T10:20', 'board')).toThrow(/ميعاد الموافقة على الميعاد 2026-11-27 10:20 فات/);
    posts.setTime(id, 1, 'telegram', '2026-11-27T11:00', 'board');
    expect(target()).toMatchObject({ state: 'prepared', at: '2026-11-27T11:00', lastError: null });
    expect(posts.get(id)!.revision).toBe(2);
    // Not approved yet: nothing goes out at the new time.
    setClock('2026-11-27T11:00');
    await publishing.run();
    expect(sent).toHaveLength(3);
    expect(target().state).toBe('prepared');
  });

  it('a failed target given a new time goes out at it once approved again', async () => {
    const { posts, id, publishing, sent, target, setClock } = setup((attempt) => (attempt <= 3 ? refused() : 'https://t.me/tenders/4'));
    await publishing.run();
    posts.setTime(id, 1, 'telegram', '2026-11-27T11:00', 'board');
    posts.approve(id, 2, 'board', 'admin');
    setClock('2026-11-27T11:00');
    await publishing.run();
    expect(sent).toHaveLength(4);
    expect(target()).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/4' });
  });

  it('an unknown target: the admin records its link, or sends it again with a new time', async () => {
    const lost = setup(() => new Error('socket hang up'));
    await lost.publishing.run();
    expect(() => lost.posts.markPublished(lost.id, 1, 'telegram', 'not a link', 'board')).toThrow(/مش لينك/);
    expect(() => lost.posts.markPublished(lost.id, 1, 'facebook', 'https://facebook.com/1', 'board')).toThrow(/مالوش فيسبوك مش معروف اتنشر ولا لأ/);
    lost.posts.markPublished(lost.id, 1, 'telegram', ' https://t.me/tenders/3 ', 'board');
    expect(lost.target()).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/3', lastError: null });
    expect(lost.events('marked published')).toEqual([{ detail: '{"link":"https://t.me/tenders/3"}' }]);

    const again = setup((attempt) => (attempt === 1 ? new Error('socket hang up') : 'https://t.me/tenders/5'));
    await again.publishing.run();
    again.posts.setTime(again.id, 1, 'telegram', '2026-11-27T11:00', 'board');
    again.posts.approve(again.id, 2, 'board', 'admin');
    again.setClock('2026-11-27T11:00');
    await again.publishing.run();
    expect(again.target()).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/5' });
  });

  it('APR-19 an archive post is approved again and goes out at once; failed on its day, it takes a time the next day (ADR-008, ADR-099)', async () => {
    const db = postsDb();
    let clock = new Date('2026-11-27T13:05');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T13:05' }] }));
    posts.approve(id, 1, 'board', 'admin');
    let fail = true;
    const sent: number[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { telegram: { publish: async () => (sent.push(1), fail ? Promise.reject(refused()) : 'https://t.me/tenders/6') } },
      log: { info: () => {}, error: () => {} },
      alert: () => {},
      retryWaits: [],
    });
    await publishing.run();
    expect(posts.get(id)!.targets[0]!.state).toBe('failed');
    clock = new Date('2026-11-27T20:00');
    posts.setTime(id, 1, 'telegram', '2026-11-27T20:00', 'board');
    posts.approve(id, 2, 'board', 'admin');
    fail = false;
    await publishing.run();
    expect(posts.get(id)!.targets[0]).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/6' });

    // A second archive post failed on its day is sent the next day only with a time on that day, which moves its end.
    const late = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T20:00' }] }));
    posts.approve(late, 1, 'board', 'admin');
    fail = true;
    await publishing.run();
    clock = new Date('2026-11-28T00:10');
    expect(() => posts.setTime(late, 1, 'telegram', '2026-11-27T23:00', 'board')).toThrow(/فات/);
    posts.setTime(late, 1, 'telegram', '2026-11-28T00:15', 'board');
    expect(posts.get(late)).toMatchObject({ revision: 2, endsAt: '2026-11-28T23:59' });
    posts.approve(late, 2, 'board', 'admin');
    fail = false;
    await publishing.run();
    expect(posts.get(late)!.targets[0]).toMatchObject({ state: 'published' });
  });
});

describe('PUB-06 review batch 30', () => {
  it('RV30-02 no retry once the target is more than an hour past its time: it fails, and the admin is told', async () => {
    const { publishing, sent, target, alerts } = setup((_attempt, _claimed, { setClock }) => (setClock('2026-11-27T11:01'), refused()));
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'failed', lastError: 'تليجرام مش بيرد (ECONNREFUSED)' });
    expect(alerts).toEqual([
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتنشرش، ووقته خلص قبل المحاولة التالية: تليجرام مش بيرد (ECONNREFUSED). اديله ميعاد جديد من البورد لو عايزه يتبعت تاني',
    ]);
  });

  it('RV30-02 no retry of an archive post once its day has ended', async () => {
    const db = postsDb();
    let clock = new Date('2026-11-27T23:58');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T23:58' }] }));
    posts.approve(id, 1, 'board', 'admin');
    const sent: number[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { telegram: { publish: async () => (sent.push(1), (clock = new Date('2026-11-28T00:00')), Promise.reject(refused())) } },
      log: { info: () => {}, error: () => {} },
      alert: () => {},
      retryWaits: [0, 0],
    });
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(posts.get(id)!.targets[0]!.state).toBe('failed');
  });

  it('RV30-04 a retry dropped after the post changed waits for approval again, not approved at an old revision', async () => {
    const { posts, id, publishing, target, events } = setup((attempt, _claimed, during) => {
      if (attempt === 1) {
        during.posts.setTime(id, 1, 'facebook', '2026-11-27T20:00', 'board');
        during.posts.setKillSwitch(true);
      }
      return refused();
    });
    await publishing.run();
    expect(posts.get(id)!.revision).toBe(2);
    expect(target()).toMatchObject({ state: 'prepared', approvedRevision: null });
    expect(events('retry dropped')).toEqual([{ detail: '{"reason":"kill switch","error":"تليجرام مش بيرد (ECONNREFUSED)","to":"prepared","revision":2}' }]);
  });

  it('RV30-05 a retry the database cannot record leaves the target failed, not publishing, and tells the admin', async () => {
    const { posts, publishing, sent, target, alerts } = setup(() => refused());
    posts.retry = (() => {
      throw new Error('database is locked');
    }) as unknown as typeof posts.retry;
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'failed', lastError: 'تليجرام مش بيرد (ECONNREFUSED)' });
    expect(alerts).toEqual([
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتنشرش: تليجرام مش بيرد (ECONNREFUSED). المحاولة التالية ماتعملتش (database is locked): اديله ميعاد جديد من البورد لو عايزه يتبعت تاني',
    ]);
  });

  it('RV30-05 a retry cut off by the stop that the database cannot record leaves the target failed', async () => {
    const { posts, publishing, target } = setup(() => refused(), { waits: [60_000] });
    posts.dropRetry = (() => {
      throw new Error('database is locked');
    }) as unknown as typeof posts.dropRetry;
    const run = publishing.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await publishing.stop();
    await run;
    expect(target().state).toBe('failed');
  });

  it('RV30-06 a dropped retry changes nothing when its event cannot be saved', () => {
    const { db, posts, target } = setup(() => 'x');
    posts.claim(target().id);
    db.exec("CREATE TRIGGER no_drop BEFORE INSERT ON events WHEN NEW.action = 'retry dropped' BEGIN SELECT RAISE(ABORT, 'events are read-only'); END");
    expect(() => posts.dropRetry(target().id, 'stopped')).toThrow('events are read-only');
    expect(target().state).toBe('publishing');
  });

  it('RV30-07 a restored copy keeps its targets left publishing for the restore page', () => {
    const { db, posts, target } = setup(() => 'x');
    posts.claim(target('telegram').id);
    posts.claim(target('facebook').id);
    db.prepare("UPDATE post_targets SET external_id = 'https://facebook.com/1' WHERE id = ?").run(target('facebook').id);
    db.prepare("INSERT INTO settings_state (key, value, changed_at) VALUES ('backup_copy', '2026-11-27T07:00:00.000Z', '2026-11-27T07:00:00.000Z')").run();
    expect(posts.interrupted()).toEqual([]);
    expect([target('telegram').state, target('facebook').state]).toEqual(['publishing', 'publishing']);
  });
});

describe('PUB-06 the board settles failed and unknown targets', () => {
  function board(state: 'failed' | 'unknown') {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const id = posts.create(ready());
    db.prepare("UPDATE post_targets SET state = ?, last_error = 'سبب' WHERE post_id = ? AND platform = 'telegram'").run(state, id);
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const act = (name: string, form: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/posts/${id}/${name}`,
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
        payload: new URLSearchParams(form).toString(),
      });
    return { posts, id, app, act };
  }

  it('an unknown target shows its link form and a send-again that asks first; its link is recorded', async () => {
    const { posts, id, app, act } = board('unknown');
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(html).toContain(`hx-post="/posts/${id}/published"`);
    expect(html).toContain('لقيته: اتنشر');
    expect(html).toContain('ابعته تاني في الميعاد ده');
    expect(html).toContain('لو كان اتنشر هيتنشر مرتين');
    expect(html).toContain('>شيله<');
    // RV30-07: a stale revision is refused and changes nothing.
    const stale = await act('published', { revision: '0', platform: 'telegram', link: 'https://t.me/tenders/2' });
    expect(stale.body).toContain('اتغيّر من ساعة ما فتحته');
    expect(posts.get(id)!.targets[0]).toMatchObject({ state: 'unknown', externalId: null });
    const res = await act('published', { revision: '1', platform: 'telegram', link: 'https://t.me/tenders/2' });
    expect(res.body).toContain('اتسجل إنه اتنشر على تليجرام');
    expect(posts.get(id)!.targets[0]).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/2' });
  });

  it('a failed target has a send-again with no question, and can be taken off', async () => {
    const { posts, id, app, act } = board('failed');
    const html = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(html).toContain('ابعته تاني في الميعاد ده');
    expect(html).not.toContain('لو كان اتنشر هيتنشر مرتين');
    expect(html).not.toContain(`hx-post="/posts/${id}/published"`);
    await act('reject', { revision: '1' });
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['rejected', 'rejected']);
  });
});
