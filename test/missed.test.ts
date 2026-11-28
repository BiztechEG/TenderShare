import { describe, expect, it } from 'vitest';
import { page } from '../src/engine/board/page.ts';
import { createPosts, type Expired, MISSED_NOTE } from '../src/engine/posts/posts.ts';
import { expiredText } from '../src/program.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

/**
 * A tender post for 10:00 on Telegram and Facebook, approved at 08:00; then the clock jumps to `at`, as when the PC was
 * off, and the program starts again (a new posts component on the same database)
 */
function missedAt(at: string) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const before = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const id = before.create(ready());
  before.approve(id, 1, 'board', 'admin');
  clock = new Date(at);
  const told: Expired[] = [];
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, onExpired: (e) => told.push(...e) });
  const target = (platform: 'telegram' | 'facebook') => posts.get(id)!.targets.find((t) => t.platform === platform)!;
  return { db, posts, id, target, told, setClock: (to: string) => (clock = new Date(to)) };
}

describe('PUB-07 a post more than one hour past its time is not published late', () => {
  it('at start, goes back to the board for a new time, and the admin is told once', () => {
    const { posts, target, told } = missedAt('2026-11-27T11:01');
    expect(posts.due()).toEqual([]);
    expect(posts.claim(target('telegram').id)).toBeNull();
    const closed = posts.expire();
    expect(closed.map((e) => [e.target.platform, e.reason, e.closedAt])).toEqual([
      ['telegram', 'missed', '2026-11-27T11:00'],
      ['facebook', 'missed', '2026-11-27T11:00'],
    ]);
    expect(told).toHaveLength(2);
    expect(target('telegram')).toMatchObject({ state: 'expired', lastError: MISSED_NOTE, approvedRevision: null });
    expect(expiredText(told[0]!)).toBe(
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) اتوافق عليه بس ماتنشرش، وعدّى على ميعاده أكتر من ساعة (الجهاز كان مقفول أو النشر كان واقف): مش هيتنشر متأخر. اديله ميعاد جديد من البورد ووافق عليه تاني',
    );
    // Told once: the next minute's run finds nothing.
    expect(posts.expire()).toEqual([]);
    expect(told).toHaveLength(2);
  });

  it('shows on the board why it did not go out, with a way to give it a new time', () => {
    const { posts } = missedAt('2026-11-27T11:01');
    posts.expire();
    const html = page(posts.list(), { canRegenerate: false, canSwap: false });
    expect(html).toContain(MISSED_NOTE);
    expect(html).toContain('غيّر الميعاد');
  });

  it('at exactly one hour past its time it still goes out', () => {
    const { posts, target } = missedAt('2026-11-27T11:00');
    expect(posts.expire()).toEqual([]);
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook']);
    expect(posts.claim(target('telegram').id)?.target.state).toBe('publishing');
  });

  it('a second past one hour it is missed, even before the minute job closes it', () => {
    const { posts, target } = missedAt('2026-11-27T11:00:01');
    expect(posts.due()).toEqual([]);
    expect(posts.claim(target('telegram').id)).toBeNull();
    expect(target('telegram').state).toBe('approved');
  });

  it('a new time is a new revision, approved again, and goes out at that time', () => {
    const { posts, id, target, setClock } = missedAt('2026-11-27T11:30');
    posts.expire();
    posts.setTime(id, 1, 'telegram', '2026-11-27T15:00', 'board');
    expect(posts.get(id)!.revision).toBe(2);
    expect(target('telegram')).toMatchObject({ state: 'prepared', at: '2026-11-27T15:00', lastError: null });
    expect(posts.due()).toEqual([]);
    posts.approve(id, 2, 'board', 'admin');
    expect(target('telegram').state).toBe('approved');
    expect(posts.due()).toEqual([]);
    setClock('2026-11-27T15:00');
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram']);
    expect(posts.claim(target('telegram').id)?.target.state).toBe('publishing');
    // Facebook was not given a new time: it stays on the board.
    expect(target('facebook').state).toBe('expired');
  });

  it('does not touch a kind that does not wait for its time: an archive post goes out once approved, until its end', () => {
    const db = postsDb();
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T08:00' }] }));
    clock = new Date('2026-11-27T13:00');
    posts.approve(id, 1, 'board', 'admin');
    expect(posts.expire()).toEqual([]);
    expect(posts.due().map((d) => d.postId)).toEqual([id]);
  });
});

describe('PUB-07 targets the kill switch held past their time (ADR-027)', () => {
  function held(offAt: string) {
    const ctx = missedAt('2026-11-27T09:50');
    ctx.posts.setKillSwitch(true);
    ctx.setClock(offAt);
    return ctx;
  }

  it('turned off less than an hour past their time, they go out at once', () => {
    const { posts } = held('2026-11-27T10:40');
    posts.setKillSwitch(false);
    expect(posts.expire()).toEqual([]);
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook']);
  });

  it('more than an hour past, they are not published when it goes off: back to the board for a new time, the admin told', () => {
    const { posts, target, told } = held('2026-11-27T11:20');
    posts.setKillSwitch(false);
    expect(posts.due()).toEqual([]);
    expect(posts.claim(target('facebook').id)).toBeNull();
    posts.expire();
    expect(told.map((e) => e.reason)).toEqual(['missed', 'missed']);
    expect(target('facebook').state).toBe('expired');
  });
});
