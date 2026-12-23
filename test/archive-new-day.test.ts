import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from '../src/engine/board/page.ts';
import { buildBoardServer } from '../src/engine/board/server.ts';
import type { IdeaActions } from '../src/engine/posts/actions.ts';
import { createPosts, type Posts, type ReadyPost } from '../src/engine/posts/posts.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';

// The engine's times are Cairo's, as `main` sets them.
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

const STORY = 'C:/data/images/2026-11-27/archive-story.png';
/** The archive post of 2026-11-27 (goes out once approved), on Telegram and Facebook at 12:00 with Facebook's story */
const archive = (over: Partial<ReadyPost> = {}) =>
  ready({
    kind: 'archive',
    endsAt: '2026-11-27T23:59',
    items: [{ kind: 'archive_day', id: '2026-11-27' }],
    storyImage: STORY,
    targets: [
      { platform: 'telegram', at: '2026-11-27T12:00' },
      { platform: 'facebook', at: '2026-11-27T12:00' },
    ],
    ...over,
  });

/** Posts on a clock the test moves, from 2026-11-27 12:00 */
function setup() {
  const db = postsDb();
  let clock = new Date('2026-11-27T12:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const events = (postId: number) =>
    (db.prepare('SELECT action, revision, detail FROM events WHERE post_id = ? ORDER BY id').all(postId) as { action: string; revision: number; detail: string | null }[]).map((e) => ({
      ...e,
      detail: e.detail === null ? null : JSON.parse(e.detail),
    }));
  const setState = (id: number, platform: string, state: string) => db.prepare("UPDATE post_targets SET state = ? WHERE post_id = ? AND platform = ? AND format = 'feed'").run(state, id, platform);
  return { db, posts, events, setState, now: () => clock, setClock: (local: string) => (clock = new Date(local)) };
}

/** The archive post made at 12:00, not approved by the end of its day, and the clock two days later (post 105's case) */
function expiredArchive() {
  const s = setup();
  const id = s.posts.create(archive());
  s.setClock('2026-11-27T23:59');
  expect(s.posts.expire().map((e) => [e.target.platform, e.target.format, e.reason])).toEqual([
    ['telegram', 'feed', 'approval'],
    ['facebook', 'feed', 'approval'],
    ['facebook', 'story', 'approval'],
  ]);
  s.setClock('2026-11-29T09:00');
  return { ...s, id };
}

/** Each target as "platform format day time state" */
const rows = (posts: Posts, id: number) => posts.get(id)!.targets.map((t) => `${t.platform} ${t.format} ${t.at.replace('T', ' ')} ${t.state}`);
const boardPage = (posts: Posts, now: () => Date) => page(posts.list(), { canRegenerate: false, canSwap: false, timeRange: posts.timeRange, now });
/** The days a picker offers, from its form on */
const days = (html: string, form: string) => {
  const start = html.indexOf(form);
  expect(start).toBeGreaterThan(-1);
  const select = html.slice(start, html.indexOf('</select>', start));
  return [...select.matchAll(/<option value="(\d{4}-\d\d-\d\d)"/g)].map((m) => m[1]);
};

describe('APR-19 an archive post not approved by the end of its day (ADR-099)', () => {
  it('APR-19 stays on the board the days after, with a time to give it from today and a button to take it off', () => {
    const { posts, id, now } = expiredArchive();
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    const html = boardPage(posts, now);
    expect(html).toContain('شيله');
    const offered = days(html, `hx-post="/posts/${id}/times-again"`);
    expect(offered[0]).toBe('2026-11-29');
    expect(offered).not.toContain('2026-11-27');
    expect(offered.length).toBeGreaterThan(7);
    expect(posts.timeRange(posts.get(id)!, { save: 'again' })).toEqual({ first: null, lastDay: null });
  });

  it('APR-19 given a time on a later day, it ends with that day, waits for approval again, and goes out as soon as approved', () => {
    const { posts, id, events, setClock } = expiredArchive();
    const done = posts.setTimesAgain(id, 1, '2026-11-30T18:00', 'board');
    // Its story goes with its post there.
    expect(done.lines.map((t) => `${t.platform} ${t.format}`)).toEqual(['telegram feed', 'facebook feed']);
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-30T23:59' });
    expect(rows(posts, id)).toEqual(['telegram feed 2026-11-30 18:00 prepared', 'facebook feed 2026-11-30 18:00 prepared', 'facebook story 2026-11-30 18:01 prepared']);
    expect(events(id).at(-1)).toMatchObject({ action: 'time changed', revision: 2, detail: { to: '2026-11-30T18:00', ends: { from: '2026-11-27T23:59', to: '2026-11-30T23:59' } } });
    // Nothing goes out before it is approved; once approved, at once, not at its time (ADR-008).
    expect(posts.due()).toEqual([]);
    setClock('2026-11-29T09:05');
    expect(posts.approve(id, 2, 'board', 'admin').approved).toHaveLength(3);
    expect(posts.due().map((d) => d.platform)).toContain('telegram');
    expect(posts.list().map((p) => p.id)).toEqual([id]);
  });

  it('APR-19 with APPROVAL=off, given another day, the program approves it by itself and it goes out at once (APR-15)', () => {
    const { posts, id } = expiredArchive();
    // Its approval passed: nothing approves it again until it has a new time.
    expect(posts.selfApprove()).toEqual({ approved: [], held: [] });
    posts.setTimesAgain(id, 1, '2026-11-30T18:00', 'board');
    expect(posts.selfApprove().approved.map((p) => p.id)).toEqual([id]);
    expect(rows(posts, id)).toEqual(['telegram feed 2026-11-30 18:00 approved', 'facebook feed 2026-11-30 18:00 approved', 'facebook story 2026-11-30 18:01 approved']);
    expect(posts.due().map((d) => d.platform)).toContain('telegram');
  });

  it('APR-19 moved again, before or after its approval, it ends with the latest day of its waiting and approved times', () => {
    const { posts, id } = expiredArchive();
    posts.setTimesAgain(id, 1, '2026-11-30T18:00', 'board');
    posts.setTime(id, 2, 'telegram', '2026-12-01T10:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 3, endsAt: '2026-12-01T23:59' });
    posts.approve(id, 3, 'board', 'admin');
    posts.setTime(id, 3, 'telegram', '2026-11-29T10:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 4, endsAt: '2026-11-30T23:59' });
    // A new revision waits for approval again, all of it.
    expect(rows(posts, id)).toEqual(['telegram feed 2026-11-29 10:00 prepared', 'facebook feed 2026-11-30 18:00 prepared', 'facebook story 2026-11-30 18:01 prepared']);
    posts.setTimes(id, 4, '2026-11-29T20:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 5, endsAt: '2026-11-29T23:59' });
  });

  it('APR-19 takes any time of today, an earlier one too; a day already over is refused, and nothing changes', () => {
    const { posts, id } = expiredArchive();
    expect(() => posts.setTimesAgain(id, 1, '2026-11-28T10:00', 'board')).toThrow(/فات/);
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-27T20:00', 'board')).toThrow(/فات/);
    expect(posts.get(id)).toMatchObject({ revision: 1, endsAt: '2026-11-27T23:59' });
    expect(rows(posts, id).every((r) => r.endsWith('expired'))).toBe(true);
    posts.setTimesAgain(id, 1, '2026-11-29T08:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-29T23:59' });
    posts.approve(id, 2, 'board', 'admin');
    expect(posts.due().map((d) => d.platform)).toContain('telegram');
  });

  it('APR-19 one out on a platform keeps its day: a time on another day is refused, one on its day is taken', () => {
    const { db, posts, setState, setClock } = setup();
    const id = posts.create(archive({ storyImage: null }));
    posts.approve(id, 1, 'board', 'admin');
    publishedAt(db, posts.get(id)!.targets[0]!.id, '2026-11-27T12:00:30.000Z');
    setState(id, 'facebook', 'failed');
    setClock('2026-11-27T13:00');
    expect(() => posts.setTime(id, 1, 'facebook', '2026-11-28T10:00', 'board')).toThrow(/بدأ يتنشر على تليجرام: يومه مبقاش ينفع يتغيّر/);
    expect(posts.timeRange(posts.get(id)!, { save: 'time', platform: 'facebook', format: 'feed' })).toEqual({ first: null, lastDay: '2026-11-27' });
    posts.setTime(id, 1, 'facebook', '2026-11-27T20:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-27T23:59' });
    // Its day over, it can take no time: no picker, only the button to take it off.
    setState(id, 'facebook', 'failed');
    setClock('2026-11-28T00:30');
    expect(posts.timeRange(posts.get(id)!, { save: 'time', platform: 'facebook', format: 'feed' })).toBeNull();
  });

  it.each([
    ['publishing', 'feed'],
    ['unknown', 'feed'],
    ['publishing', 'story'],
    ['unknown', 'story'],
  ])('APR-19 Facebook %s on its %s keeps its day too: another day is refused, all again or one platform (RV120-03)', (state, format) => {
    const { db, posts, id } = expiredArchive();
    db.prepare("UPDATE post_targets SET state = ? WHERE post_id = ? AND platform = 'facebook' AND format = ?").run(state, id, format);
    const kept = /بدأ يتنشر على [^:]*فيسبوك[^:]*: يومه مبقاش ينفع يتغيّر/;
    expect(() => posts.setTimesAgain(id, 1, '2026-11-30T18:00', 'board')).toThrow(kept);
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-30T18:00', 'board')).toThrow(kept);
    expect(posts.get(id)).toMatchObject({ revision: 1, endsAt: '2026-11-27T23:59' });
  });

  it('APR-19 a tender post keeps its end: a time after it is refused', () => {
    const { posts } = setup();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T14:00' }] }));
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-29T10:00', 'board')).toThrow(/بعد آخر البوست/);
    expect(posts.get(id)).toMatchObject({ revision: 1, endsAt: '2026-11-28T23:59' });
    expect(posts.timeRange(posts.get(id)!)).toEqual({ first: '2026-11-27T12:31', lastDay: '2026-11-28' });
  });

  it('APR-19 its stories, then the post, can be taken off', () => {
    const { posts, id } = expiredArchive();
    posts.dropStories(id, 1, 'board');
    expect(rows(posts, id)).toEqual(['telegram feed 2026-11-27 12:00 expired', 'facebook feed 2026-11-27 12:00 expired', 'facebook story 2026-11-27 12:01 rejected']);
    posts.reject(id, 2, 'board');
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(posts.list()).toEqual([]);
  });

  it('APR-19 a tender post that can take no time left shows no picker, only the button to take it off', () => {
    const { posts, setClock, now } = setup();
    setClock('2026-11-28T20:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-28T23:50' }] }));
    setClock('2026-11-28T23:30');
    posts.expire();
    expect(posts.timeRange(posts.get(id)!, { save: 'time', platform: 'telegram', format: 'feed' })).toBeNull();
    const html = boardPage(posts, now);
    expect(html).toContain(`data-post="${id}"`);
    expect(html).toContain('شيله');
    expect(html).not.toContain(`hx-post="/posts/${id}/time"`);
  });
});

describe('APR-19 the board asks the idea for the wording of the new day, saved with the time', () => {
  function board(endMoved: IdeaActions['endMoved']) {
    const s = expiredArchive();
    const calls: string[] = [];
    const actions: IdeaActions = endMoved ? { endMoved: async (post, endsAt) => (calls.push(endsAt), endMoved(post, endsAt)) } : {};
    const app = buildBoardServer({ version: 't', posts: s.posts, actions });
    cleanup.push(() => app.close());
    const send = async (url: string, form: Record<string, string>) =>
      (
        await app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
          payload: new URLSearchParams(form).toString(),
        })
      ).body;
    const get = async (url: string) => (await app.inject({ method: 'GET', url })).body;
    return { ...s, calls, send, get };
  }
  const said = (post: { captions: Partial<Record<string, string>> }, endsAt: string) => ({
    captions: Object.fromEntries(Object.entries(post.captions).map(([p, text]) => [p, `${text} · ${endsAt}`])),
    altText: `يوم ${endsAt}`,
  });

  it('APR-19 all again on a later day: the new wording in the same revision, and the answer and the history say so', async () => {
    const { posts, id, calls, send, get, events } = board(async (post, endsAt) => said(post, endsAt));
    const body = await send(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-30', time: '18:00' });
    expect(body).toContain('اتغيّر ومستني موافقتك تاني، والكابشن بقى يقول يومه بالاسم');
    expect(calls).toEqual(['2026-11-30T23:59']);
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-30T23:59', captions: { telegram: 'كابشن تليجرام · 2026-11-30T23:59' }, altText: 'يوم 2026-11-30T23:59' });
    expect(events(id).at(-1)!.detail).toMatchObject({ reworded: true, ends: { to: '2026-11-30T23:59' } });
    const history = await get('/history?from=2026-11-27&to=2026-11-30');
    expect(history).toContain('وآخره بقى');
    expect(history).toContain('وكلامه اتكتب تاني بيومه');
  });

  it('APR-19 one platform: its new image is said too, the story taking the new story image', async () => {
    const { posts, id, send } = board(async () => ({ image: 'C:/data/images/2026-11-27/archive-2.png', storyImage: 'C:/data/images/2026-11-27/archive-2-story.png' }));
    const body = await send(`/posts/${id}/time`, { revision: '1', platform: 'facebook', format: 'feed', day: '2026-11-29', time: '15:00' });
    expect(body).toContain('والكابشن والصورة بقوا يقولوا يومه بالاسم');
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-29T23:59', image: 'C:/data/images/2026-11-27/archive-2.png', storyImage: 'C:/data/images/2026-11-27/archive-2-story.png' });
  });

  it('APR-19 the idea saying nothing changes leaves the wording; a refused time asks it nothing', async () => {
    const { posts, id, calls, send, events } = board(async () => null);
    const before = posts.get(id)!;
    const refused = await send(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-28', time: '18:00' });
    expect(refused).toContain('class="flash err"');
    expect(calls).toEqual([]);
    const body = await send(`/posts/${id}/times-again`, { revision: '1', day: '2026-11-29', time: '18:00' });
    expect(body).not.toContain('يقول يومه');
    expect(calls).toEqual(['2026-11-29T23:59']);
    expect(posts.get(id)).toMatchObject({ revision: 2, captions: before.captions, image: before.image, altText: before.altText });
    expect(events(id).at(-1)!.detail).not.toHaveProperty('reworded');
  });

  it('APR-19 a platform starting to go out while the new wording is made: the save is refused, and nothing changes (RV120-03)', async () => {
    let setState: ((id: number, platform: string, state: string) => unknown) | undefined;
    const b = board(async (post, endsAt) => {
      setState!(post.id, 'facebook', 'publishing');
      return said(post, endsAt);
    });
    setState = b.setState;
    const before = b.posts.get(b.id)!;
    const body = await b.send(`/posts/${b.id}/times-again`, { revision: '1', day: '2026-11-30', time: '18:00' });
    expect(body).toContain('class="flash err"');
    expect(body).toContain('بدأ يتنشر');
    expect(b.calls).toEqual(['2026-11-30T23:59']);
    expect(b.posts.get(b.id)).toMatchObject({ revision: 1, endsAt: '2026-11-27T23:59', captions: before.captions, altText: before.altText });
  });

  it('APR-19 a time that keeps the day asks nothing; without the idea the time is saved as it is', async () => {
    const asked = board(async (post, endsAt) => said(post, endsAt));
    await asked.send(`/posts/${asked.id}/times-again`, { revision: '1', day: '2026-11-29', time: '18:00' });
    await asked.send(`/posts/${asked.id}/times`, { revision: '2', day: '2026-11-29', time: '20:00' });
    expect(asked.calls).toEqual(['2026-11-29T23:59']);
    expect(asked.posts.get(asked.id)!.revision).toBe(3);

    const none = board(undefined);
    const body = await none.send(`/posts/${none.id}/times-again`, { revision: '1', day: '2026-11-30', time: '18:00' });
    expect(body).not.toContain('يقول يومه');
    expect(none.posts.get(none.id)).toMatchObject({ revision: 2, endsAt: '2026-11-30T23:59', captions: { telegram: 'كابشن تليجرام' } });
  });
});
