import { describe, expect, it } from 'vitest';
import { createPosts, PostRefused } from '../src/engine/posts/posts.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';

function setup() {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
  const events = (postId: number) =>
    db.prepare('SELECT target_id, revision, source, action FROM events WHERE post_id = ? ORDER BY id').all(postId) as {
      target_id: number | null;
      revision: number;
      source: string;
      action: string;
    }[];
  return { db, posts, events };
}
const states = (post: { targets: { platform: string; state: string }[] } | null) => Object.fromEntries(post!.targets.map((t) => [t.platform, t.state]));

describe('APR-01 a new post', () => {
  it('is stored with its items and one prepared target per platform, at revision 1, and the creation recorded', () => {
    const { posts, events } = setup();
    const id = posts.create(ready());
    const post = posts.get(id)!;
    expect(post).toMatchObject({ kind: 'tender', endsAt: '2026-11-28T23:59', revision: 1, items: [{ kind: 'tender', id: '501' }], createdAt: '2026-11-27T06:00:00.000Z' });
    expect(post.targets.map((t) => [t.platform, t.at, t.state])).toEqual([
      ['telegram', '2026-11-27T10:00', 'prepared'],
      ['facebook', '2026-11-27T10:00', 'prepared'],
    ]);
    expect(events(id)).toEqual([{ target_id: null, revision: 1, source: 'idea', action: 'created' }]);
  });

  it('is refused without items, without platforms, with a platform twice, without its caption, or with a bad time', () => {
    const { posts } = setup();
    expect(() => posts.create(ready({ items: [] }))).toThrow(PostRefused);
    expect(() => posts.create(ready({ targets: [] }))).toThrow(PostRefused);
    expect(() => posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'telegram', at: '2026-11-27T14:30' }] }))).toThrow(/متكررة/);
    expect(() => posts.create(ready({ targets: [{ platform: 'linkedin', at: '2026-11-27T10:00' }] }))).toThrow(/مفيش كابشن لـ لينكدإن/);
    expect(() => posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27 10:00' }] }))).toThrow(/مش ميعاد صحيح/);
    expect(posts.list()).toEqual([]);
  });

  it('is refused with a time after its end (endsAt)', () => {
    const { posts } = setup();
    expect(() => posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-29T10:00' }] }))).toThrow(/بعد آخر البوست/);
    expect(posts.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: '2026-12-30T10:00' }] }))).toBeGreaterThan(0);
  });
});

describe('APR-01 the list and the items already posted', () => {
  it('lists posts by their first time and leaves out a post only rejected', () => {
    const { posts } = setup();
    const late = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T20:00' }] }));
    const early = posts.create(ready({ items: [{ kind: 'tender', id: '502' }], targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    const gone = posts.create(ready({ items: [{ kind: 'tender', id: '503' }] }));
    posts.reject(gone, 1, 'board');
    expect(posts.list().map((p) => p.id)).toEqual([early, late]);
  });

  it('itemsInPosts gives every item of a kind in any post, rejected ones too (CNT-01 "never posted before")', () => {
    const { posts } = setup();
    posts.create(ready());
    const gone = posts.create(ready({ items: [{ kind: 'tender', id: '502' }, { kind: 'tender', id: '503' }] }));
    posts.reject(gone, 1, 'board');
    posts.create(ready({ kind: 'archive', items: [{ kind: 'archive-day', id: '2026-11-26' }] }));
    expect(posts.itemsInPosts('tender')).toEqual(new Set(['501', '502', '503']));
    expect(posts.itemsInPosts('archive-day')).toEqual(new Set(['2026-11-26']));
  });
});

describe('APR-01 approve and reject', () => {
  it('approves every prepared target at the revision shown, with who and when', () => {
    const { posts, events } = setup();
    const id = posts.create(ready());
    expect(posts.approve(id, 1, 'board', 'board').approved.map((t) => t.platform)).toEqual(['telegram', 'facebook']);
    const post = posts.get(id)!;
    expect(states(post)).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(post.targets[0]).toMatchObject({ approvedRevision: 1, approvedBy: 'board', approvedAt: '2026-11-27T06:00:00.000Z' });
    expect(events(id).map((e) => e.action)).toEqual(['created', 'approved', 'approved']);
  });

  it('refuses an approval for another revision than the post has now, and changes nothing', () => {
    const { posts } = setup();
    const id = posts.create(ready());
    posts.setCaption(id, 1, 'telegram', 'كابشن جديد', 'board');
    expect(() => posts.approve(id, 1, 'board', 'board')).toThrow(/اتغيّر من ساعة ما فتحته \(بقى نسخة 2 مش 1\)/);
    expect(states(posts.get(id))).toEqual({ telegram: 'prepared', facebook: 'prepared' });
  });

  it('refuses an approval when nothing waits for one, and a post that does not exist', () => {
    const { posts } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    expect(() => posts.approve(id, 1, 'board', 'board')).toThrow(/مفيهوش حاجة مستنية موافقة/);
    expect(() => posts.approve(999, 1, 'board', 'board')).toThrow(/البوست 999 مش موجود/);
  });

  it('rejects every target not published yet, approved ones too; a published one stays', () => {
    const { db, posts } = setup();
    const id = posts.create(ready({ targets: [...ready().targets, { platform: 'instagram', at: '2026-11-27T14:30' }] }));
    posts.approve(id, 1, 'board', 'board');
    db.prepare("UPDATE post_targets SET state = 'published' WHERE post_id = ? AND platform = 'telegram'").run(id);
    posts.reject(id, 1, 'bot');
    expect(states(posts.get(id))).toEqual({ telegram: 'published', facebook: 'rejected', instagram: 'rejected' });
    expect(() => posts.reject(id, 1, 'bot')).toThrow(/مفيهوش حاجة لسه ينفع تترفض/);
  });
});

describe('APR-01 an edit makes a new revision and takes back the approval', () => {
  it('a caption edit: revision 2, approved targets back to prepared, each recorded', () => {
    const { posts, events } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    posts.setCaption(id, 1, 'facebook', '  كابشن\r\nجديد  ', 'board');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(post.captions.facebook).toBe('كابشن\nجديد');
    expect(states(post)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    expect(post.targets[0]).toMatchObject({ approvedRevision: null, approvedBy: null, approvedAt: null });
    expect(events(id).slice(3).map((e) => [e.action, e.revision])).toEqual([
      ['back to prepared', 2],
      ['back to prepared', 2],
      ['caption edited', 2],
    ]);
  });

  it('the same caption again changes nothing; an empty one, or one for a platform the post does not go to, is refused', () => {
    const { posts } = setup();
    const id = posts.create(ready());
    posts.setCaption(id, 1, 'telegram', 'كابشن تليجرام', 'board');
    expect(posts.get(id)!.revision).toBe(1);
    expect(() => posts.setCaption(id, 1, 'telegram', '   ', 'board')).toThrow(/فاضي/);
    expect(() => posts.setCaption(id, 1, 'instagram', 'x', 'board')).toThrow(/مش رايح إنستجرام/);
  });

  it('a time change: a new revision; a time past the end, or not a time, is refused', () => {
    const { posts } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    posts.setTime(id, 1, 'telegram', '2026-11-27T14:30', 'board');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(post.targets[0]!.at).toBe('2026-11-27T14:30');
    expect(states(post)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    expect(() => posts.setTime(id, 2, 'telegram', '2026-11-29T10:00', 'board')).toThrow(/بعد آخر البوست/);
    expect(() => posts.setTime(id, 2, 'telegram', 'بكرة', 'board')).toThrow(/مش ميعاد صحيح/);
  });

  it('a platform taken off is rejected; one added takes the first open time; a new revision', () => {
    const { posts, events } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    posts.setPlatforms(id, 1, ['facebook', 'instagram'], 'board');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(post.targets.map((t) => [t.platform, t.state, t.at])).toEqual([
      ['telegram', 'rejected', '2026-11-27T10:00'],
      ['facebook', 'prepared', '2026-11-27T10:00'],
      ['instagram', 'prepared', '2026-11-27T10:00'],
    ]);
    expect(events(id).slice(3).map((e) => e.action)).toEqual(['platform taken off', 'back to prepared', 'platforms changed']);

    posts.setPlatforms(id, 2, ['telegram', 'facebook', 'instagram'], 'board');
    expect(states(posts.get(id))).toEqual({ telegram: 'prepared', facebook: 'prepared', instagram: 'prepared' });
  });

  it('a platform added at the same time another is taken off takes the time of one that stays', () => {
    const { posts } = setup();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T20:00' }] }));
    posts.setPlatforms(id, 1, ['facebook', 'instagram'], 'board');
    expect(posts.get(id)!.targets.find((t) => t.platform === 'instagram')!.at).toBe('2026-11-27T20:00');
  });

  it('platforms: none, one without a caption, or taking off one already published are refused', () => {
    const { db, posts } = setup();
    const id = posts.create(ready());
    expect(() => posts.setPlatforms(id, 1, [], 'board')).toThrow(/منصة واحدة على الأقل/);
    expect(() => posts.setPlatforms(id, 1, ['telegram', 'linkedin'], 'board')).toThrow(/مفيش كابشن لـ لينكدإن/);
    db.prepare("UPDATE post_targets SET state = 'published' WHERE post_id = ? AND platform = 'telegram'").run(id);
    expect(() => posts.setPlatforms(id, 1, ['facebook'], 'board')).toThrow(/تليجرام حالته "اتنشر"/);
    expect(posts.get(id)!.revision).toBe(1);
  });

  it('a regenerated image or a swapped item replaces the content; what is left out stays', () => {
    const { posts, events } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    posts.replaceContent(id, 1, { image: 'C:/data/images/2026-11-27/1b.png' }, 'board', 'image regenerated');
    expect(posts.get(id)).toMatchObject({ revision: 2, image: 'C:/data/images/2026-11-27/1b.png', captions: ready().captions });
    expect(states(posts.get(id))).toEqual({ telegram: 'prepared', facebook: 'prepared' });

    const captions = { telegram: 'تليجرام 502', facebook: 'فيسبوك 502' };
    posts.replaceContent(id, 2, { items: [{ kind: 'tender', id: '502' }], captions, image: 'C:/x/502.png' }, 'board', 'item swapped');
    expect(posts.get(id)).toMatchObject({ revision: 3, items: [{ kind: 'tender', id: '502' }], captions, image: 'C:/x/502.png' });
    expect(posts.itemsInPosts('tender')).toEqual(new Set(['502']));
    expect(events(id).map((e) => e.action).filter((a) => a !== 'back to prepared')).toEqual(['created', 'approved', 'approved', 'image regenerated', 'item swapped']);
  });

  it('new content without a caption for a platform still open is refused', () => {
    const { posts } = setup();
    const id = posts.create(ready());
    expect(() => posts.replaceContent(id, 1, { captions: { telegram: 'x' } }, 'board', 'item swapped')).toThrow(/مفيش كابشن لـ فيسبوك/);
    expect(() => posts.replaceContent(id, 1, { items: [] }, 'board', 'item swapped')).toThrow(PostRefused);
  });
});

describe('APR-01 the content is fixed once a target starts publishing', () => {
  for (const started of ['publishing', 'published', 'unknown']) {
    it(`a target ${started}: caption, image and item can no longer change`, () => {
      const { db, posts } = setup();
      const id = posts.create(ready());
      db.prepare('UPDATE post_targets SET state = ? WHERE post_id = ? AND platform = ?').run(started, id, 'telegram');
      expect(() => posts.setCaption(id, 1, 'facebook', 'جديد', 'board')).toThrow(/بدأ يتنشر على تليجرام/);
      expect(() => posts.replaceContent(id, 1, { image: 'x.png' }, 'board', 'image regenerated')).toThrow(/بدأ يتنشر/);
      // An unknown target is sent again with a new time (PUB-06): a new revision, approved again.
      if (started !== 'unknown') expect(() => posts.setTime(id, 1, 'telegram', '2026-11-27T14:30', 'board')).toThrow(/ينفع ميعاده يتغيّر/);
      expect(posts.get(id)!.revision).toBe(1);
    });
  }

  it('the other platforms can still be timed, approved and rejected', () => {
    const { db, posts } = setup();
    const id = posts.create(ready());
    db.prepare("UPDATE post_targets SET state = 'published' WHERE post_id = ? AND platform = 'telegram'").run(id);
    posts.setTime(id, 1, 'facebook', '2026-11-27T20:00', 'board');
    posts.approve(id, 2, 'board', 'board');
    expect(states(posts.get(id))).toEqual({ telegram: 'published', facebook: 'approved' });
  });
});

describe('APR-01 times and items are checked', () => {
  it('a day or minute that does not exist is refused (RV16-04)', () => {
    const { posts } = setup();
    const id = posts.create(ready({ endsAt: null }));
    for (const at of ['2026-02-30T10:00', '2026-04-31T10:00', '2025-02-29T10:00', '2026-13-01T10:00', '2026-11-00T10:00', '2026-11-27T24:00', '2026-11-27T10:60']) {
      expect(() => posts.setTime(id, 1, 'telegram', at, 'board'), at).toThrow(/مش ميعاد صحيح/);
    }
    posts.setTime(id, 1, 'telegram', '2028-02-29T23:59', 'board');
    expect(posts.get(id)!.targets[0]!.at).toBe('2028-02-29T23:59');
  });

  it('the same item twice in a post is refused', () => {
    const { posts } = setup();
    expect(() => posts.create(ready({ items: [{ kind: 'tender', id: '1' }, { kind: 'tender', id: '1' }] }))).toThrow(/متكررة/);
    const id = posts.create(ready());
    expect(() => posts.replaceContent(id, 1, { items: [{ kind: 'tender', id: '2' }, { kind: 'tender', id: '2' }] }, 'board', 'item swapped')).toThrow(/متكررة/);
  });
});

describe('APR-01 a change that fails part way leaves nothing behind (RV16-05)', () => {
  const failOn = (db: ReturnType<typeof postsDb>, action: string) =>
    db.exec(`CREATE TRIGGER fail_on BEFORE INSERT ON events WHEN NEW.action = '${action}' BEGIN SELECT RAISE(ABORT, 'disk full'); END`);

  it('an approval whose event cannot be written approves nothing', () => {
    const { db, posts, events } = setup();
    const id = posts.create(ready());
    failOn(db, 'approved');
    expect(() => posts.approve(id, 1, 'board', 'board')).toThrow(/disk full/);
    expect(states(posts.get(id))).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    expect(events(id).map((e) => e.action)).toEqual(['created']);
  });

  it('a swap that fails after its items were written keeps the old content, revision and approvals', () => {
    const { db, posts, events } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    failOn(db, 'item swapped');
    expect(() => posts.replaceContent(id, 1, { items: [{ kind: 'tender', id: '502' }], image: 'new.png' }, 'board', 'item swapped')).toThrow(/disk full/);
    expect(posts.get(id)).toMatchObject({ revision: 1, image: ready().image, items: [{ kind: 'tender', id: '501' }] });
    expect(states(posts.get(id))).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(events(id).map((e) => e.action)).toEqual(['created', 'approved', 'approved']);
  });

  it('a new post whose creation event cannot be written leaves no post, item or target', () => {
    const { db, posts } = setup();
    failOn(db, 'created');
    expect(() => posts.create(ready())).toThrow(/disk full/);
    for (const table of ['posts', 'post_items', 'post_targets', 'events']) expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
  });
});

describe('APR-05 what the board needs from the posts', () => {
  function clocked(start: string) {
    let clock = new Date(start);
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    return { db, posts, at: (t: string) => (clock = new Date(t)) };
  }

  it('lists a published post only the day it went out; older ones are history', () => {
    const { db, posts, at } = clocked('2026-11-27T08:00');
    const id = posts.create(ready());
    for (const t of posts.get(id)!.targets) publishedAt(db, t.id, new Date('2026-11-27T10:00').toISOString());
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    expect(posts.publishedToday()).toEqual(new Set(posts.get(id)!.targets.map((t) => t.id)));
    at('2026-11-28T08:00');
    expect(posts.list()).toEqual([]);
    expect(posts.publishedToday()).toEqual(new Set());
  });

  it('RV44-02: a post due at 23:50 and published at 00:10 goes out the next day, not the day of its time', () => {
    const { db, posts, at } = clocked('2026-11-27T20:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T23:50' }] }));
    const target = posts.get(id)!.targets[0]!;
    at('2026-11-28T00:10');
    publishedAt(db, target.id, new Date('2026-11-28T00:10').toISOString());
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    expect(posts.publishedToday()).toEqual(new Set([target.id]));
  });

  it('RV44-02: a post recorded on the restore page went out earlier, so it is not published today', () => {
    const { db, posts } = clocked('2026-11-27T08:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    const target = posts.get(id)!.targets[0]!;
    db.prepare("UPDATE post_targets SET state = 'published' WHERE id = ?").run(target.id);
    db.prepare("INSERT INTO events (at, post_id, target_id, revision, source, action) VALUES (?, ?, ?, 1, 'restore', 'recorded published')").run(new Date().toISOString(), id, target.id);
    expect(posts.list()).toEqual([]);
    expect(posts.publishedToday()).toEqual(new Set());
  });

  it('still lists, whatever its day, a post with a target to approve, to go out, or failed', () => {
    const { db, posts, at } = clocked('2026-11-27T08:00');
    const id = posts.create(ready());
    db.prepare("UPDATE post_targets SET state = 'published' WHERE platform = 'telegram'").run();
    db.prepare("UPDATE post_targets SET state = 'failed', last_error = 'x' WHERE platform = 'facebook'").run();
    at('2026-11-29T08:00');
    expect(posts.list().map((p) => p.id)).toEqual([id]);
  });

  it('says when approval closes: 30 minutes before the first waiting time; null when none waits or it never closes', () => {
    const { posts } = clocked('2026-11-27T08:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T14:30' }, { platform: 'facebook', at: '2026-11-27T10:00' }] }));
    expect(posts.approvalClosesAt(posts.get(id)!)).toBe('2026-11-27T09:30');
    posts.approve(id, 1, 'board', 'admin');
    expect(posts.approvalClosesAt(posts.get(id)!)).toBeNull();
    const archive = posts.create(ready({ kind: 'archive', endsAt: null }));
    expect(posts.approvalClosesAt(posts.get(archive)!)).toBeNull();
  });

  it('gives every waiting or approved platform one time in one revision, approved again', () => {
    const { db, posts } = clocked('2026-11-27T08:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T11:00' }, { platform: 'instagram', at: '2026-11-27T12:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    db.prepare("UPDATE post_targets SET state = 'failed', last_error = 'x' WHERE platform = 'instagram'").run();
    posts.setTimes(id, 1, '2026-11-27T15:00', 'board');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(post.targets.map((t) => [t.platform, t.state, t.at])).toEqual([
      ['telegram', 'prepared', '2026-11-27T15:00'],
      ['facebook', 'prepared', '2026-11-27T15:00'],
      ['instagram', 'failed', '2026-11-27T12:00'],
    ]);
    const changed = db.prepare("SELECT detail FROM events WHERE post_id = ? AND action = 'time changed'").all(id) as { detail: string }[];
    expect(changed.map((e) => JSON.parse(e.detail))).toEqual([{ platforms: ['telegram', 'facebook'], from: ['2026-11-27T10:00', '2026-11-27T11:00'], to: '2026-11-27T15:00' }]);
    posts.setTimes(id, 2, '2026-11-27T15:00', 'board');
    expect(posts.get(id)!.revision).toBe(2);
  });

  it('refuses one time whose approval has closed, past the end, or from an old page', () => {
    const { posts } = clocked('2026-11-27T08:00');
    const id = posts.create(ready());
    expect(() => posts.setTimes(id, 1, '2026-11-27T08:20', 'board')).toThrow(PostRefused);
    expect(() => posts.setTimes(id, 1, '2026-11-29T10:00', 'board')).toThrow(/بعد آخر البوست/);
    expect(() => posts.setTimes(id, 2, '2026-11-27T12:00', 'board')).toThrow(/بقى نسخة 1 مش 2/);
    expect(posts.get(id)!.revision).toBe(1);
  });
});

describe('CNT-14 a post keeps its alt text (ADR-053)', () => {
  const ALT = 'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر. مناقصات مصر';

  it('CNT-14 is saved with the post, trimmed; none when not given or empty', () => {
    const { posts } = setup();
    expect(posts.get(posts.create(ready({ altText: `  ${ALT} ` })))!.altText).toBe(ALT);
    expect(posts.get(posts.create(ready()))!.altText).toBeNull();
    expect(posts.get(posts.create(ready({ altText: '  ' })))!.altText).toBeNull();
  });

  it("CNT-14 a swap writes the new item's; a new image or the admin's own image keeps it", () => {
    const { posts } = setup();
    const id = posts.create(ready({ altText: ALT }));
    posts.replaceContent(id, 1, { image: 'C:/x/1b.png' }, 'board', 'image regenerated');
    expect(posts.get(id)!.altText).toBe(ALT);
    posts.replaceContent(id, 2, { image: 'C:/x/own.png' }, 'board', 'own image');
    expect(posts.get(id)!.altText).toBe(ALT);
    posts.replaceContent(id, 3, { items: [{ kind: 'tender', id: '502' }], image: 'C:/x/502.png', altText: 'مناقصة 502. مناقصات مصر' }, 'board', 'item swapped');
    expect(posts.get(id)).toMatchObject({ revision: 4, altText: 'مناقصة 502. مناقصات مصر' });
  });
});
