import { describe, expect, it } from 'vitest';
import { page } from '../src/engine/board/page.ts';
import { BACKUP_COPY_KEY } from '../src/engine/db/backup.ts';
import type { Db } from '../src/engine/db/database.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Expired, LIMIT_NOTE, type ReadyPost, waitsForNewTime } from '../src/engine/posts/posts.ts';
import { createPublishing, type Publisher } from '../src/engine/publish/publisher.ts';
import { expiredText } from '../src/program.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const captions = { telegram: 'كابشن تليجرام', linkedin: 'كابشن لينكدإن', instagram: 'كابشن إنستجرام' };

/** A post on one tender for these platforms at these times (2026-11-27 unless said) */
const post = (id: string, targets: { platform: Platform; at: string }[], over: Partial<ReadyPost> = {}): ReadyPost =>
  ready({ captions, items: [{ kind: 'tender', id }], targets, ...over });

/** The posts component at 08:00 on 2026-11-27, LinkedIn limited to `linkedin` a day; its clock and limits can change */
function limited(linkedin = 2, db: Db = postsDb()) {
  let clock = new Date('2026-11-27T08:00');
  const told: Expired[] = [];
  const make = (limits: Partial<Record<Platform, number>>) => createPosts(db, { kinds: TEST_KINDS, now: () => clock, dailyLimits: limits, onExpired: (e) => told.push(...e) });
  const posts = make({ linkedin });
  const linkedinOf = (id: number) => posts.get(id)!.targets.find((t) => t.platform === 'linkedin')!;
  return { db, posts, make, told, linkedinOf, setClock: (to: string) => (clock = new Date(to)) };
}

describe('PUB-04 the daily limit per platform, on approval (ADR-039)', () => {
  it('refuses the approval of a post that would pass a platform\'s limit that day, approving none of its targets', () => {
    const { posts } = limited(2);
    for (const id of ['1', '2']) posts.approve(posts.create(post(id, [{ platform: 'linkedin', at: '2026-11-27T10:00' }])), 1, 'board', 'admin');
    const third = posts.create(post('3', [{ platform: 'telegram', at: '2026-11-27T12:00' }, { platform: 'linkedin', at: '2026-11-27T12:00' }]));

    expect(() => posts.approve(third, 1, 'board', 'admin')).toThrow(
      'لينكدإن عليه 2 بوست يوم 2026-11-27، وده حده في اليوم: شيل لينكدإن من البوست ده أو اديله ميعاد في يوم تاني',
    );
    expect(posts.get(third)!.targets.map((t) => t.state)).toEqual(['prepared', 'prepared']);
  });

  it('approves it once the platform is taken off, or moved to another day', () => {
    const { posts } = limited(1);
    posts.approve(posts.create(post('1', [{ platform: 'linkedin', at: '2026-11-27T10:00' }])), 1, 'board', 'admin');
    const off = posts.create(post('2', [{ platform: 'telegram', at: '2026-11-27T12:00' }, { platform: 'linkedin', at: '2026-11-27T12:00' }]));
    posts.setPlatforms(off, 1, ['telegram'], 'board');
    expect(posts.approve(off, 2, 'board', 'admin').approved.map((t) => t.platform)).toEqual(['telegram']);

    const moved = posts.create(post('3', [{ platform: 'linkedin', at: '2026-11-27T12:00' }]));
    posts.setTime(moved, 1, 'linkedin', '2026-11-28T10:00', 'board');
    expect(posts.approve(moved, 2, 'board', 'admin').approved.map((t) => t.platform)).toEqual(['linkedin']);
  });

  it('counts approved targets and those that reached publishing, whatever came of it; not prepared, rejected or expired ones', () => {
    const { db, posts, make } = limited(5);
    // Made and approved with no limit, then each put in one state.
    const free = make({});
    const ids = ['1', '2', '3', '4', '5', '6', '7', '8'].map((id) => free.create(post(id, [{ platform: 'linkedin', at: '2026-11-27T10:00' }])));
    for (const id of ids) free.approve(id, 1, 'board', 'admin');
    // Each counted state once, then three that do not count.
    const states = ['approved', 'publishing', 'published', 'failed', 'unknown', 'prepared', 'rejected', 'expired'];
    ids.forEach((id, i) => db.prepare('UPDATE post_targets SET state = ? WHERE post_id = ?').run(states[i], id));
    const next = posts.create(post('9', [{ platform: 'linkedin', at: '2026-11-27T11:00' }]));
    expect(() => posts.approve(next, 1, 'board', 'admin')).toThrow('لينكدإن عليه 5 بوست يوم 2026-11-27');

    db.prepare("UPDATE post_targets SET state = 'rejected' WHERE post_id = ?").run(ids[4]);
    expect(posts.approve(next, 1, 'board', 'admin').approved).toHaveLength(1);
  });

  it('counts the Cairo day of each target\'s time, the archive post too', () => {
    const { posts, setClock } = limited(1);
    setClock('2026-11-26T08:00');
    posts.approve(posts.create(post('1', [{ platform: 'linkedin', at: '2026-11-26T23:59' }], { endsAt: null })), 1, 'board', 'admin');
    posts.approve(posts.create(post('2', [{ platform: 'linkedin', at: '2026-11-28T00:00' }])), 1, 'board', 'admin');
    setClock('2026-11-27T08:00');
    // Neither is on the 27th.
    const archive = posts.create(post('3', [{ platform: 'linkedin', at: '2026-11-27T09:00' }], { kind: 'archive', items: [{ kind: 'archive_day', id: '2026-11-27' }] }));
    expect(posts.approve(archive, 1, 'board', 'admin').approved).toHaveLength(1);
    const after = posts.create(post('4', [{ platform: 'linkedin', at: '2026-11-27T10:00' }]));
    expect(() => posts.approve(after, 1, 'board', 'admin')).toThrow('لينكدإن عليه 1 بوست يوم 2026-11-27');
  });

  it('counts a post recorded on the restore page as published that day', () => {
    const { db, posts } = limited(1);
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-11-27T05:00:00.000Z', '2026-11-27T06:00:00.000Z');
    posts.recordRestored({ platform: 'linkedin', at: '2026-11-27T07:30', link: 'https://www.linkedin.com/feed/update/urn:li:activity:1', items: [{ kind: 'tender', id: '700' }] });
    posts.finishRestore();
    const next = posts.create(post('1', [{ platform: 'linkedin', at: '2026-11-27T10:00' }]));
    expect(() => posts.approve(next, 1, 'board', 'admin')).toThrow('لينكدإن عليه 1 بوست يوم 2026-11-27');
  });

  it('leaves a platform with no limit alone', () => {
    const { posts } = limited(1);
    for (const id of ['1', '2', '3']) {
      expect(posts.approve(posts.create(post(id, [{ platform: 'telegram', at: '2026-11-27T10:00' }])), 1, 'board', 'admin').approved).toHaveLength(1);
    }
  });
});

describe('PUB-04 the daily limit checked again when the post\'s time comes (ADR-039)', () => {
  /** Two LinkedIn posts approved under a limit of 2, at 10:00 and 14:00; then the limit is lowered to 1 */
  function lowered() {
    const setup = limited(2);
    const first = setup.posts.create(post('1', [{ platform: 'linkedin', at: '2026-11-27T10:00' }]));
    const second = setup.posts.create(post('2', [{ platform: 'linkedin', at: '2026-11-27T14:00' }]));
    setup.posts.approve(first, 1, 'board', 'admin');
    setup.posts.approve(second, 1, 'board', 'admin');
    const posts = setup.make({ linkedin: 1 });
    return { ...setup, posts, first, second, linkedinOf: (id: number) => posts.get(id)!.targets.find((t) => t.platform === 'linkedin')! };
  }

  it('publishes the day\'s first: an approved one later that day does not count against it', () => {
    const { posts, setClock, first, linkedinOf } = lowered();
    setClock('2026-11-27T10:00');
    expect(posts.claim(linkedinOf(first).id)?.target.state).toBe('publishing');
  });

  it('holds back one past the limit: not published, back on the board for a new time, and the admin is told once', () => {
    const { posts, setClock, first, second, linkedinOf, told } = lowered();
    setClock('2026-11-27T10:00');
    posts.claim(linkedinOf(first).id);
    posts.settle(linkedinOf(first).id, { state: 'published', link: 'https://www.linkedin.com/feed/update/urn:li:activity:2' });
    setClock('2026-11-27T14:00');

    expect(posts.claim(linkedinOf(second).id)).toBeNull();
    expect(linkedinOf(second)).toMatchObject({ state: 'expired', lastError: LIMIT_NOTE, approvedRevision: null });
    expect(waitsForNewTime(linkedinOf(second))).toBe(true);
    expect(told.map((e) => [e.post.id, e.reason, e.closedAt])).toEqual([[second, 'limit', '2026-11-27T14:00']]);
    expect(expiredText(told[0]!)).toBe(
      'البوست 2 على لينكدإن (ميعاده 2026-11-27 14:00) ماتنشرش: لينكدإن وصل لحده في اليوم ده (DAILY_LIMIT_LINKEDIN). اديله ميعاد في يوم تاني من البورد ووافق عليه تاني، أو شيله',
    );
    // Never claimed again, and the minute's expiry does not tell it twice.
    expect(posts.due()).toEqual([]);
    expect(posts.claim(linkedinOf(second).id)).toBeNull();
    posts.expire();
    expect(told).toHaveLength(1);
  });

  it('stays on the board with its note until given another day or taken off', () => {
    const { posts, setClock, first, second, linkedinOf } = lowered();
    setClock('2026-11-27T10:00');
    posts.claim(linkedinOf(first).id);
    setClock('2026-11-27T14:00');
    posts.claim(linkedinOf(second).id);
    // The next day it is still listed (a missed one is, ADR-031).
    setClock('2026-11-28T09:00');
    expect(posts.list().map((p) => p.id)).toContain(second);
    const html = page(posts.list(), { canRegenerate: false, canSwap: false });
    expect(html).toContain(LIMIT_NOTE);
    expect(html).toContain('شيله');

    posts.setTime(second, 1, 'linkedin', '2026-11-28T12:00', 'board');
    expect(linkedinOf(second)).toMatchObject({ state: 'prepared', lastError: null });
    expect(posts.approve(second, 2, 'board', 'admin').approved).toHaveLength(1);
  });

  it('holds back one approved before a post recorded on the restore page filled the day (RV36-01)', () => {
    const { db, posts, setClock, linkedinOf, told } = limited(1);
    const approved = posts.create(post('1', [{ platform: 'linkedin', at: '2026-11-27T10:00' }]));
    posts.approve(approved, 1, 'board', 'admin');
    // Run from a restored copy, the admin records a LinkedIn post of that day that went out from the lost database.
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-11-27T05:00:00.000Z', '2026-11-27T06:00:00.000Z');
    posts.recordRestored({ platform: 'linkedin', at: '2026-11-27T07:30', link: 'https://www.linkedin.com/feed/update/urn:li:activity:3', items: [{ kind: 'tender', id: '700' }] });
    posts.finishRestore();
    setClock('2026-11-27T10:00');

    expect(posts.due()).toEqual([{ postId: approved, targetId: linkedinOf(approved).id, platform: 'linkedin', format: 'feed' }]);
    expect(posts.claim(linkedinOf(approved).id)).toBeNull();
    expect(linkedinOf(approved)).toMatchObject({ state: 'expired', lastError: LIMIT_NOTE });
    expect(told.map((e) => [e.post.id, e.reason])).toEqual([[approved, 'limit']]);
  });

  it('can be taken off ("شيله")', () => {
    const { posts, setClock, first, second, linkedinOf } = lowered();
    setClock('2026-11-27T10:00');
    posts.claim(linkedinOf(first).id);
    setClock('2026-11-27T14:00');
    posts.claim(linkedinOf(second).id);
    posts.reject(second, 1, 'board');
    expect(linkedinOf(second)).toMatchObject({ state: 'rejected', lastError: null });
  });

  it('the publishing run never sends one held back', async () => {
    const { posts, setClock, first, second, linkedinOf } = lowered();
    const sent: number[] = [];
    const publisher: Publisher = { browser: true, publish: async ({ post }) => (sent.push(post.id), `https://www.linkedin.com/feed/update/urn:li:activity:${post.id}`) };
    const run = createPublishing({ posts, publishers: { linkedin: publisher }, log: { info() {}, error() {} }, alert() {} });
    setClock('2026-11-27T10:00');
    await run.run();
    setClock('2026-11-27T14:00');
    await run.run();
    expect(sent).toEqual([first]);
    expect(linkedinOf(second).state).toBe('expired');
  });
});
