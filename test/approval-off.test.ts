import { describe, expect, it } from 'vitest';
import type { Db } from '../src/engine/db/database.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type ReadyPost, SELF_APPROVED } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

/** The posts component at 08:00 on 2026-11-27, its clock movable; `limits` are the platforms' daily limits */
function setup(options: { limits?: Partial<Record<Platform, number>>; killSwitch?: boolean; db?: Db } = {}) {
  const db = options.db ?? postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, ...(options.limits ? { dailyLimits: options.limits } : {}), ...(options.killSwitch ? { killSwitch: true } : {}) });
  const events = (id: number) =>
    (db.prepare('SELECT source, action, detail FROM events WHERE post_id = ? ORDER BY id').all(id) as { source: string; action: string; detail: string | null }[]).map((e) => ({
      ...e,
      detail: e.detail === null ? null : JSON.parse(e.detail),
    }));
  const states = (id: number) => posts.get(id)!.targets.map((t) => t.state);
  return { db, posts, events, states, setClock: (to: string) => (clock = new Date(to)) };
}

const on = (id: string, targets: ReadyPost['targets'] = [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T10:00' }]) =>
  ready({ items: [{ kind: 'tender', id }], targets });

describe('APR-15 the program approves a post by itself with APPROVAL=off (ADR-073)', () => {
  it('APR-15: a prepared post is approved as the admin would, by the scheduler, its event saying so; nothing is left to approve after', () => {
    const { posts, events, states } = setup();
    const id = posts.create(on('501'));

    const done = posts.selfApprove();
    expect(done.approved.map((p) => p.id)).toEqual([id]);
    expect(done.held).toEqual([]);
    expect(states(id)).toEqual(['approved', 'approved']);
    expect(posts.get(id)!.targets.every((t) => t.approvedBy === SELF_APPROVED)).toBe(true);
    expect(events(id).filter((e) => e.action === 'approved')).toEqual([
      { source: 'scheduler', action: 'approved', detail: { by: SELF_APPROVED } },
      { source: 'scheduler', action: 'approved', detail: { by: SELF_APPROVED } },
    ]);
    expect(posts.selfApprove()).toEqual({ approved: [], held: [] });
  });

  it('APR-15: a post the hook holds (a full AI image, ADR-077) waits for the admin; its reason is recorded once per revision, and the admin can still approve it', () => {
    const { posts, events, states } = setup();
    const held = posts.create(on('501'));
    const free = posts.create(on('502'));
    const holds = (post: { id: number }) => (post.id === held ? 'الصورة كلها AI' : null);

    const first = posts.selfApprove(holds);
    expect(first.approved.map((p) => p.id)).toEqual([free]);
    expect(first.held.map((h) => ({ id: h.post.id, reason: h.reason }))).toEqual([{ id: held, reason: 'الصورة كلها AI' }]);
    expect(states(held)).toEqual(['prepared', 'prepared']);
    expect(posts.heldReason(posts.get(held)!)).toBe('الصورة كلها AI');
    expect(posts.heldReason(posts.get(free)!)).toBeNull();
    // Asked again every minute, it says nothing new and records nothing new.
    expect(posts.selfApprove(holds)).toEqual({ approved: [], held: [] });
    expect(events(held).filter((e) => e.action === 'held')).toEqual([{ source: 'scheduler', action: 'held', detail: { reason: 'الصورة كلها AI' } }]);

    posts.approve(held, 1, 'board', 'admin');
    expect(states(held)).toEqual(['approved', 'approved']);
    expect(posts.get(held)!.targets.every((t) => t.approvedBy === 'admin')).toBe(true);
  });

  it('APR-15: a hook that throws holds the post, as it may be one the admin must see', () => {
    const { posts, states } = setup();
    const id = posts.create(on('501'));
    const done = posts.selfApprove(() => {
      throw new Error('الملف مش موجود');
    });
    expect(done.held.map((h) => h.reason)).toEqual(['ماقدرتش أتأكد إنه ينفع يتنشر لوحده: الملف مش موجود']);
    expect(states(id)).toEqual(['prepared', 'prepared']);
  });

  it('APR-15: a post failing an approval rule (a daily limit) waits for the admin with that rule\'s reason, and goes by itself once the rule lets it', () => {
    const { posts, states } = setup({ limits: { telegram: 1 } });
    const first = posts.create(on('501', [{ platform: 'telegram', at: '2026-11-27T10:00' }]));
    const second = posts.create(on('502', [{ platform: 'telegram', at: '2026-11-27T12:00' }]));

    const done = posts.selfApprove();
    expect(done.approved.map((p) => p.id)).toEqual([first]);
    expect(done.held.map((h) => h.post.id)).toEqual([second]);
    expect(done.held[0]!.reason).toContain('وده حده في اليوم');
    expect(states(second)).toEqual(['prepared']);

    // The first is rejected: the day has room again, and the next run approves the second.
    posts.reject(first, 1, 'bot');
    expect(posts.selfApprove().approved.map((p) => p.id)).toEqual([second]);
    expect(states(second)).toEqual(['approved']);
  });

  it('APR-15: the kill switch (APR-04) stops the program\'s own approval too', () => {
    const { posts, states } = setup({ killSwitch: true });
    const id = posts.create(on('501'));
    expect(posts.selfApprove()).toEqual({ approved: [], held: [] });
    expect(states(id)).toEqual(['prepared', 'prepared']);
  });

  it('APR-15: a post whose approval closed is expired, not approved', () => {
    const { posts, states, setClock } = setup();
    const id = posts.create(on('501'));
    setClock('2026-11-27T09:45');
    const done = posts.selfApprove();
    expect(done.approved).toEqual([]);
    expect(states(id)).toEqual(['expired', 'expired']);
  });

  it('APR-15: before its time the admin can still edit, swap or reject a post the program approved; an edit is approved again by itself', () => {
    const { posts, states, events } = setup();
    const id = posts.create(on('501'));
    posts.selfApprove();

    posts.setCaption(id, 1, 'telegram', 'كابشن متعدّل', 'board');
    expect(states(id)).toEqual(['prepared', 'prepared']);
    expect(posts.selfApprove().approved.map((p) => p.id)).toEqual([id]);
    expect(states(id)).toEqual(['approved', 'approved']);
    expect(posts.get(id)!.revision).toBe(2);

    posts.replaceContent(id, 2, { items: [{ kind: 'tender', id: '777' }] }, 'bot', 'item swapped');
    expect(states(id)).toEqual(['prepared', 'prepared']);
    posts.selfApprove();

    posts.reject(id, 3, 'bot');
    expect(states(id)).toEqual(['rejected', 'rejected']);
    expect(posts.selfApprove()).toEqual({ approved: [], held: [] });
    expect(events(id).filter((e) => e.action === 'approved')).toHaveLength(6);
  });
});

describe('APR-15 APPROVAL back on brings back APR-03 for the posts not yet published', () => {
  it('APR-15: what the program approved and has not sent waits for the admin again; what the admin approved, or what went out, stays', () => {
    const { db, posts, states, events } = setup();
    const byAdmin = posts.create(on('501'));
    posts.approve(byAdmin, 1, 'board', 'admin');
    const byProgram = posts.create(on('502'));
    const sent = posts.create(on('503', [{ platform: 'telegram', at: '2026-11-27T10:00' }]));
    posts.selfApprove();
    const sentTarget = posts.get(sent)!.targets[0]!;
    db.prepare("UPDATE post_targets SET state = 'published', external_id = 'https://t.me/c/1' WHERE id = ?").run(sentTarget.id);

    const taken = posts.takeBackSelfApprovals();
    expect(taken.map((t) => t.id)).toEqual(posts.get(byProgram)!.targets.map((t) => t.id));
    expect(states(byProgram)).toEqual(['prepared', 'prepared']);
    expect(posts.get(byProgram)!.targets.every((t) => t.approvedBy === null)).toBe(true);
    expect(events(byProgram).at(-1)).toEqual({ source: 'scheduler', action: 'approval taken back', detail: { reason: 'APPROVAL=on' } });
    expect(states(byAdmin)).toEqual(['approved', 'approved']);
    expect(states(sent)).toEqual(['published']);
    expect(posts.takeBackSelfApprovals()).toEqual([]);
  });
});

describe('APR-15 a published post deleted from the bot', () => {
  it('APR-15: keeps its state and link, with when it was deleted; only once, and only a published one', () => {
    const { db, posts, events } = setup();
    const id = posts.create(on('501'));
    posts.selfApprove();
    const [telegram, facebook] = posts.get(id)!.targets;
    db.prepare("UPDATE post_targets SET state = 'published', external_id = 'https://t.me/tenders/5' WHERE id = ?").run(telegram!.id);

    expect(posts.markDeleted(telegram!.id, 'bot', { chat: '111', name: 'أحمد', username: null })).toBe(true);
    const after = posts.get(id)!.targets[0]!;
    expect(after).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/5' });
    expect(after.deletedAt).not.toBeNull();
    expect(events(id).at(-1)).toEqual({ source: 'bot', action: 'deleted', detail: { who: { chat: '111', name: 'أحمد', username: null } } });
    expect(posts.markDeleted(telegram!.id, 'bot')).toBe(false);
    expect(posts.markDeleted(facebook!.id, 'bot')).toBe(false);
  });
});
