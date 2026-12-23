import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPosts } from '../src/engine/posts/posts.ts';
import { expiredText } from '../src/program.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

/** Posts on a clock the test moves; times are local, as the program's are (Cairo, set by main) */
function setup(start = '2026-11-27T08:00') {
  const db = postsDb();
  let clock = new Date(start);
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const at = (local: string) => {
    clock = new Date(local);
  };
  const states = (id: number) => Object.fromEntries(posts.get(id)!.targets.map((t) => [t.platform, t.state]));
  const actions = (id: number) => (db.prepare('SELECT action FROM events WHERE post_id = ? ORDER BY id').all(id) as { action: string }[]).map((e) => e.action);
  return { db, posts, at, states, actions };
}

/** An archive post (goes out once approved) for 2026-11-27, ending at the end of that day */
const archive = (over = {}) =>
  ready({ kind: 'archive', endsAt: '2026-11-27T23:59', items: [{ kind: 'archive_day', id: '2026-11-27' }], targets: [{ platform: 'telegram', at: '2026-11-27T12:00' }], ...over });

describe('APR-03 the tender kinds', () => {
  it('free, paid, digest and lesson (EXT-04) wait for their time and close 1 minute before it (APR-13); archive goes out once approved', () => {
    expect(TENDER_KINDS).toEqual({
      free: { waitsForTime: true, closesBefore: 1 },
      paid: { waitsForTime: true, closesBefore: 1 },
      digest: { waitsForTime: true, closesBefore: 1 },
      archive: { waitsForTime: false },
      lesson: { waitsForTime: true, closesBefore: 1 },
    });
  });

  it('a post of a kind the idea did not give is refused', () => {
    const { posts } = setup();
    expect(() => posts.create(ready({ kind: 'teaser' }))).toThrow(/نوع البوست "teaser" مش معروف/);
    expect(() => posts.create(ready({ kind: 'toString' }))).toThrow(/مش معروف/);
  });
});

describe('APR-03 approval closes 30 minutes before the time', () => {
  it('approved at 09:29 for 10:00; at 09:30 it is refused and expired in the same transaction', () => {
    const { posts, at, states, actions } = setup();
    const early = posts.create(ready());
    const late = posts.create(ready({ items: [{ kind: 'tender', id: '502' }] }));
    at('2026-11-27T09:29');
    expect(posts.approve(early, 1, 'board', 'board').approved).toHaveLength(2);
    at('2026-11-27T09:30');
    const result = posts.approve(late, 1, 'bot', 'bot');
    expect(result.approved).toEqual([]);
    expect(result.expired.map((t) => t.platform)).toEqual(['telegram', 'facebook']);
    expect(states(late)).toEqual({ telegram: 'expired', facebook: 'expired' });
    expect(actions(late)).toEqual(['created', 'expired', 'expired']);
    expect(states(early)).toEqual({ telegram: 'approved', facebook: 'approved' });
  });

  it('each platform by its own time: 14:30 is approved at 09:45, 10:00 is not', () => {
    const { posts, at, states } = setup();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T14:30' }] }));
    at('2026-11-27T09:45');
    const { approved, expired } = posts.approve(id, 1, 'board', 'board');
    expect([approved.map((t) => t.platform), expired.map((t) => t.platform)]).toEqual([['facebook'], ['telegram']]);
    expect(states(id)).toEqual({ telegram: 'expired', facebook: 'approved' });
  });

  it('the board and the bot approving the same post at once: one approval per target, the second told', () => {
    const { db, posts } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    expect(() => posts.approve(id, 1, 'bot', 'bot')).toThrow(/مفيهوش حاجة مستنية موافقة/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM events WHERE action = 'approved'").get()).toEqual({ n: 2 });
  });

  it('a bot button of an older revision is refused', () => {
    const { posts, states } = setup();
    const id = posts.create(ready());
    posts.setCaption(id, 1, 'telegram', 'جديد', 'board');
    expect(() => posts.approve(id, 1, 'bot', 'bot')).toThrow(/بقى نسخة 2 مش 1/);
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
  });
});

describe('APR-03 every new time keeps the rule', () => {
  it('a new post, a new time or an added platform whose approval has closed is refused', () => {
    const { posts, at } = setup();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    at('2026-11-27T09:45');
    expect(() => posts.create(ready({ items: [{ kind: 'tender', id: '9' }] }))).toThrow(/ميعاد الموافقة على الميعاد 2026-11-27 10:00 فات \(كان 2026-11-27 09:30\)/);
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-27T10:14', 'board')).toThrow(/فات/);
    expect(() => posts.setPlatforms(id, 1, ['telegram', 'facebook'], 'board')).toThrow(/فات/);
    posts.setTime(id, 1, 'telegram', '2026-11-27T10:16', 'board');
    expect(posts.get(id)!.targets[0]!.at).toBe('2026-11-27T10:16');
  });

  it('an expired target given a time still open waits for approval again, a new revision; it shows on the board that day', () => {
    const { posts, at, states } = setup();
    const id = posts.create(ready());
    at('2026-11-27T09:30');
    posts.expire();
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    posts.setTime(id, 1, 'telegram', '2026-11-27T14:30', 'board');
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'expired' });
    expect(posts.get(id)!.revision).toBe(2);
    // The 14:30 time is left unapproved: it expires on the 28th's first tick, so it shows that day, not the next (RV18-04).
    at('2026-11-28T08:00');
    expect(posts.expire().map((e) => e.target.platform)).toEqual(['telegram']);
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    at('2026-11-29T08:00');
    expect(posts.list()).toEqual([]);
  });

  it("a post's end that is not a real minute is refused (RV18-02)", () => {
    const { posts } = setup();
    for (const endsAt of ['2026-11-27T23:59:00', 'tomorrow', '2026-02-30T10:00', '2026-11-27 23:59']) {
      expect(() => posts.create(archive({ endsAt })), endsAt).toThrow(`آخر البوست "${endsAt}" مش ميعاد صحيح`);
    }
    expect(posts.get(posts.create(archive()))!.endsAt).toBe('2026-11-27T23:59');
  });
});

describe('APR-03 the expired target the board shows (RV18-04)', () => {
  it("a post from yesterday that expires at today's start shows today, so the admin can give it a new time", () => {
    const { posts, at, states } = setup('2026-11-26T08:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-26T20:00' }] }));
    at('2026-11-27T07:00');
    expect(posts.expire()).toHaveLength(1);
    expect(posts.list().map((p) => p.id)).toEqual([id]);
    posts.setTime(id, 1, 'telegram', '2026-11-27T12:00', 'board');
    expect(states(id)).toEqual({ telegram: 'prepared' });
  });
});

describe('APR-03 every expired target is told once (RV18-03)', () => {
  function told(start = '2026-11-27T08:00') {
    const db = postsDb();
    let clock = new Date(start);
    const calls: string[][] = [];
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, onExpired: (e) => calls.push(e.map((x) => `${x.post.id} ${x.target.platform} ${x.closedAt}`)) });
    return { posts, calls, at: (local: string) => (clock = new Date(local)) };
  }

  it('a late approval before the expiry tick is told once, and the tick does not tell it again', () => {
    const { posts, calls, at } = told();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T14:30' }] }));
    at('2026-11-27T09:45');
    posts.approve(id, 1, 'board', 'board');
    expect(calls).toEqual([[`${id} telegram 2026-11-27T09:30`]]);
    expect(posts.expire()).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('the tick tells what it closed; a tick that closes nothing, and an approval on time, tell nothing', () => {
    const { posts, calls, at } = told();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    const other = posts.create(ready({ items: [{ kind: 'tender', id: '9' }], targets: [{ platform: 'telegram', at: '2026-11-27T20:00' }] }));
    posts.approve(other, 1, 'board', 'board');
    expect(posts.expire()).toEqual([]);
    expect(calls).toEqual([]);
    at('2026-11-27T09:30');
    posts.expire();
    expect(calls).toEqual([[`${id} telegram 2026-11-27T09:30`]]);
  });
});

describe('APR-03 Cairo clock changes (RV18-01)', () => {
  // In 2026 Cairo skips 2026-04-24 00:00-00:59, and has 2026-10-29 23:00-23:59 twice (+03:00, then +02:00).
  let saved: string | undefined;
  beforeAll(() => {
    saved = process.env.TZ;
    process.env.TZ = 'Africa/Cairo';
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });

  it('a minute the clock skips going forward is not a time; the next real one is', () => {
    const { posts } = setup('2026-04-23T08:00');
    const target = (at: string) => ready({ targets: [{ platform: 'telegram', at }] });
    expect(() => posts.create(target('2026-04-24T00:30'))).toThrow('"2026-04-24T00:30" مش ميعاد صحيح');
    expect(() => posts.create(archive({ endsAt: '2026-04-24T00:00', targets: [{ platform: 'telegram', at: '2026-04-23T12:00' }] }))).toThrow(/مش ميعاد صحيح/);
    expect(posts.get(posts.create(target('2026-04-24T01:00')))!.targets[0]!.at).toBe('2026-04-24T01:00');
  });

  it('a time just after the clock goes back closes 30 real minutes before it, in the second 23:45, not the first', () => {
    // 00:15 on the 30th (+02:00) is 22:15Z; approval closes at 21:45Z, the second 23:45.
    const { posts, at, states } = setup('2026-10-29T12:00');
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-10-30T00:15' }] }));
    const late = posts.create(ready({ items: [{ kind: 'tender', id: '9' }], targets: [{ platform: 'telegram', at: '2026-10-30T00:15' }] }));
    at('2026-10-29T20:45:00Z'); // the first 23:45
    expect(posts.expire()).toEqual([]);
    expect(posts.approve(id, 1, 'board', 'board').approved).toHaveLength(1);
    at('2026-10-29T21:45:00Z'); // the second 23:45
    expect(posts.expire().map((e) => e.post.id)).toEqual([late]);
    expect(states(late)).toEqual({ telegram: 'expired' });
  });

  it('a time in the repeated hour is its first one: closed and due by real minutes, even read in the second hour', () => {
    // 23:40 on the 29th is its first one, 20:40Z: approval closed at 20:10Z, and it is due from 20:40Z.
    const { posts, at, states } = setup('2026-10-29T12:00');
    const due = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-10-29T23:40' }] }));
    const late = posts.create(ready({ items: [{ kind: 'tender', id: '9' }], targets: [{ platform: 'telegram', at: '2026-10-29T23:40' }] }));
    posts.approve(due, 1, 'board', 'board');
    at('2026-10-29T21:05:00Z'); // the second 23:05, as after the program was off over the change
    expect(posts.approve(late, 1, 'board', 'board').expired).toHaveLength(1);
    expect(states(late)).toEqual({ telegram: 'expired' });
    expect(posts.due().map((d) => d.postId)).toEqual([due]);
    expect(posts.claim(posts.get(due)!.targets[0]!.id)?.target.state).toBe('publishing');
  });
});

describe('APR-03 expiry', () => {
  it('closes every prepared target past its deadline once, and leaves an approved one waiting for its time', () => {
    const { posts, at, states } = setup();
    const approved = posts.create(ready());
    const waiting = posts.create(ready({ items: [{ kind: 'tender', id: '502' }] }));
    const later = posts.create(ready({ items: [{ kind: 'tender', id: '503' }], targets: [{ platform: 'telegram', at: '2026-11-27T20:00' }] }));
    posts.approve(approved, 1, 'board', 'board');
    at('2026-11-27T09:30');
    const expired = posts.expire();
    expect(expired.map((e) => [e.post.id, e.target.platform, e.closedAt])).toEqual([
      [waiting, 'telegram', '2026-11-27T09:30'],
      [waiting, 'facebook', '2026-11-27T09:30'],
    ]);
    expect(posts.expire()).toEqual([]);
    expect(states(approved)).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(states(later)).toEqual({ telegram: 'prepared' });
  });

  it("the admin's alert names the post, the platform, its time and when approval closed", () => {
    const { posts, at } = setup();
    posts.create(ready({ targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    at('2026-11-27T09:31');
    const [late] = posts.expire();
    expect(expiredText(late!)).toBe('البوست 1 على فيسبوك (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: مش هيتنشر. تقدر تديله ميعاد جديد من البورد');
  });
});

describe('APR-03 the archive post goes out once approved, until the end of its day (ADR-008)', () => {
  it('approved before and after its time goes out at once; at the end of its day it is refused', () => {
    const { posts, at, states } = setup('2026-11-27T11:00');
    const before = posts.create(archive());
    expect(posts.approve(before, 1, 'board', 'board').approved).toHaveLength(1);
    expect(posts.due().map((d) => d.postId)).toEqual([before]);

    at('2026-11-27T18:00');
    const after = posts.create(archive({ items: [{ kind: 'archive_day', id: 'x' }] }));
    const tooLate = posts.create(archive({ items: [{ kind: 'archive_day', id: 'y' }] }));
    posts.approve(after, 1, 'bot', 'bot');
    expect(posts.due().map((d) => d.postId)).toEqual([before, after]);

    at('2026-11-27T23:59');
    expect(posts.approve(tooLate, 1, 'board', 'board').expired).toHaveLength(1);
    expect(states(tooLate)).toEqual({ telegram: 'expired' });
    expect(() => posts.create(archive({ items: [{ kind: 'archive_day', id: 'z' }] }))).toThrow(/فات/);
  });

  it('approved but not published by the end of its day: dropped, not carried over', () => {
    const { posts, at, states } = setup('2026-11-27T12:00');
    const id = posts.create(archive());
    posts.approve(id, 1, 'board', 'board');
    at('2026-11-27T23:59');
    expect(posts.due()).toEqual([]);
    expect(posts.claim(posts.get(id)!.targets[0]!.id)).toBeNull();
    const [dropped] = posts.expire();
    expect(dropped!.closedAt).toBe('2026-11-27T23:59');
    expect(expiredText(dropped!)).toContain('اتوافق عليه بس ماتنشرش قبل آخره 2026-11-27 23:59');
    expect(states(id)).toEqual({ telegram: 'expired' });
  });

  it('APR-19 a new time on the next day moves its end to that day (ADR-099)', () => {
    const { posts } = setup('2026-11-27T12:00');
    const id = posts.create(archive());
    posts.setTime(id, 1, 'telegram', '2026-11-28T09:00', 'board');
    expect(posts.get(id)).toMatchObject({ revision: 2, endsAt: '2026-11-28T23:59', targets: [{ state: 'prepared', at: '2026-11-28T09:00' }] });
  });
});

describe('APR-03 only an approved post reaches a publisher', () => {
  it('due lists approved targets whose time has come; claim moves one to publishing at the current revision, once', () => {
    const { db, posts, at, states, actions } = setup();
    const id = posts.create(ready());
    const [telegram, facebook] = posts.get(id)!.targets;
    expect(posts.claim(telegram!.id)).toBeNull();
    posts.approve(id, 1, 'board', 'board');
    expect(posts.due()).toEqual([]);
    expect(posts.claim(telegram!.id)).toBeNull();

    at('2026-11-27T10:00');
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook']);
    const claimed = posts.claim(telegram!.id)!;
    expect(claimed.target).toMatchObject({ platform: 'telegram', state: 'publishing' });
    expect(claimed.post.revision).toBe(1);
    expect(posts.claim(telegram!.id)).toBeNull();
    expect(posts.due().map((d) => d.platform)).toEqual(['facebook']);
    expect(states(id)).toEqual({ telegram: 'publishing', facebook: 'approved' });
    expect(actions(id).at(-1)).toBe('publishing');
    expect(db.prepare('SELECT attempts FROM post_targets WHERE id = ?').get(telegram!.id)).toEqual({ attempts: 1 });
    expect(facebook).toBeDefined();
  });

  it('a target approved at an older revision is never claimed', () => {
    const { db, posts, at } = setup();
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'board');
    db.prepare('UPDATE posts SET revision = 2 WHERE id = ?').run(id);
    at('2026-11-27T10:00');
    expect(posts.due()).toEqual([]);
    expect(posts.claim(posts.get(id)!.targets[0]!.id)).toBeNull();
  });

  it('while a target is publishing, edits are refused; after one platform published, a swap is refused and only the other gets a new time', () => {
    const { db, posts, at, states } = setup();
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T14:30' }] }));
    posts.approve(id, 1, 'board', 'board');
    at('2026-11-27T10:00');
    const telegram = posts.claim(posts.get(id)!.targets[0]!.id)!.target;
    expect(() => posts.setCaption(id, 1, 'facebook', 'جديد', 'board')).toThrow(/بدأ يتنشر على تليجرام/);
    db.prepare("UPDATE post_targets SET state = 'published' WHERE id = ?").run(telegram.id);
    expect(() => posts.replaceContent(id, 1, { items: [{ kind: 'tender', id: '9' }] }, 'board', 'item swapped')).toThrow(/بدأ يتنشر/);
    expect(() => posts.setTime(id, 1, 'telegram', '2026-11-27T20:00', 'board')).toThrow(/ينفع ميعاده يتغيّر/);
    posts.setTime(id, 1, 'facebook', '2026-11-27T20:00', 'board');
    expect(states(id)).toEqual({ telegram: 'published', facebook: 'prepared' });
  });
});

describe('APR-13 approval until a minute before the time (ADR-068)', () => {
  /** The tender idea's kinds on a clock the test moves */
  function tenderPosts(start = '2026-11-27T08:00') {
    let clock = new Date(start);
    const posts = createPosts(postsDb(), { kinds: TENDER_KINDS, now: () => clock });
    return { posts, at: (local: string) => (clock = new Date(local)) };
  }
  const free = (over = {}) => ready({ kind: 'free', ...over });

  it('APR-13: a free post approved at 09:58 goes out at 10:00; one approved at 09:59 is refused and expired', () => {
    const { posts, at } = tenderPosts();
    const early = posts.create(free());
    const late = posts.create(free({ items: [{ kind: 'tender', id: '502' }] }));
    at('2026-11-27T09:58');
    expect(posts.approve(early, 1, 'board', 'board').approved).toHaveLength(2);
    at('2026-11-27T09:59');
    const result = posts.approve(late, 1, 'bot', 'bot');
    expect(result.approved).toEqual([]);
    expect(result.expired.map((t) => t.platform)).toEqual(['telegram', 'facebook']);
    at('2026-11-27T10:00');
    expect(posts.due().map((d) => [d.postId, d.platform])).toEqual([
      [early, 'telegram'],
      [early, 'facebook'],
    ]);
  });

  it('APR-13: each tender kind closes a minute before; the archive post still never closes before its end', () => {
    const { posts, at } = tenderPosts();
    const ids = (['free', 'paid', 'digest', 'lesson'] as const).map((kind, i) => posts.create(ready({ kind, items: [{ kind: 'tender', id: String(600 + i) }] })));
    for (const id of ids) expect(posts.approvalClosesAt(posts.get(id)!)).toBe('2026-11-27T09:59');
    const archive = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', items: [{ kind: 'archive_day', id: '2026-11-27' }], targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    at('2026-11-27T12:00');
    expect(posts.approve(archive, 1, 'board', 'board').approved).toHaveLength(1);
  });

  it("APR-13: a story closes with its feed post, a minute before the post's time", () => {
    const { posts, at } = tenderPosts();
    const id = posts.create(free({ storyImage: 'C:/data/images/2026-11-27/1-story.png', targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    at('2026-11-27T09:59');
    expect(posts.expire().map((e) => [e.target.format, e.target.at, e.closedAt])).toEqual([
      ['feed', '2026-11-27T10:00', '2026-11-27T09:59'],
      ['story', '2026-11-27T10:01', '2026-11-27T09:59'],
    ]);
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['expired', 'expired']);
  });

  it('APR-13: the first new time is the minute after now plus one (10:13 → 10:15); 10:14 is refused naming why', () => {
    const { posts, at } = tenderPosts();
    const id = posts.create(free());
    at('2026-11-27T10:13:40');
    posts.expire();
    expect(posts.firstTime(posts.get(id)!)).toBe('2026-11-27T10:15');
    expect(() => posts.setTimesAgain(id, 1, '2026-11-27T10:14', 'board')).toThrow('ميعاد الموافقة على الميعاد 2026-11-27 10:14 فات (كان 2026-11-27 10:13)');
    posts.setTimesAgain(id, 1, '2026-11-27T10:15', 'board');
    const moved = posts.get(id)!;
    expect(moved.targets.map((t) => [t.platform, t.state, t.at])).toEqual([
      ['telegram', 'prepared', '2026-11-27T10:15'],
      ['facebook', 'prepared', '2026-11-27T10:15'],
    ]);
    expect(posts.approve(id, moved.revision, 'board', 'board').approved).toHaveLength(2);
  });

  it('RV78-01: a story alone gets its own first time, a minute later; a post whose story is held at its end gets none at the end', () => {
    const { posts, at } = tenderPosts();
    const story = 'C:/data/images/2026-11-27/1-story.png';
    const alone = posts.create(free({ storyImage: story, targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    const held = posts.create(free({ storyImage: story, endsAt: '2026-11-27T10:15', items: [{ kind: 'tender', id: '9' }], targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    at('2026-11-27T10:13:40');
    posts.expire();
    expect(posts.firstTime(posts.get(alone)!, { save: 'time', platform: 'facebook', format: 'story' })).toBe('2026-11-27T10:16');
    expect(() => posts.setTime(alone, 1, 'facebook', '2026-11-27T10:15', 'board', 'story')).toThrow(/فات/);
    // At 10:15, the end, its story is held at 10:15 too and closes two minutes before: 10:13.
    expect(posts.firstTime(posts.get(held)!, { save: 'again' })).toBeNull();
    expect(() => posts.setTimesAgain(held, 1, '2026-11-27T10:15', 'board')).toThrow(/فات \(كان 2026-11-27 10:13\)/);
  });

  it('RV79-01: stories taken off do not count; the first time near the end is the one the saves take', () => {
    const { posts, at } = tenderPosts();
    const story = 'C:/data/images/2026-11-27/1-story.png';
    const end = { storyImage: story, endsAt: '2026-11-27T10:15', targets: [{ platform: 'facebook' as const, at: '2026-11-27T10:00' }] };
    const passed = posts.create(free(end));
    const waiting = posts.create(free({ ...end, items: [{ kind: 'tender', id: '9' }], targets: [{ platform: 'facebook', at: '2026-11-27T10:15' }] }));
    posts.dropStories(passed, 1, 'board');
    posts.dropStories(waiting, 1, 'board');
    at('2026-11-27T10:13:40');
    posts.expire();
    expect(posts.firstTime(posts.get(passed)!, { save: 'again' })).toBe('2026-11-27T10:15');
    posts.setTimesAgain(passed, 2, '2026-11-27T10:15', 'board');
    expect(posts.get(passed)!.targets.map((t) => [t.format, t.state, t.at])).toEqual([
      ['feed', 'prepared', '2026-11-27T10:15'],
      ['story', 'rejected', '2026-11-27T10:01'],
    ]);
    expect(posts.firstTime(posts.get(waiting)!)).toBe('2026-11-27T10:15');
    expect(posts.firstTime(posts.get(waiting)!, { save: 'time', platform: 'facebook', format: 'feed' })).toBe('2026-11-27T10:15');
  });

  it("RV79-01: a platform with no story is not held back by another platform's story near the end", () => {
    const { posts, at } = tenderPosts();
    const id = posts.create(free({ storyImage: 'C:/data/images/2026-11-27/1-story.png', endsAt: '2026-11-27T10:15' }));
    at('2026-11-27T10:13:40');
    posts.expire();
    const post = posts.get(id)!;
    expect(post.targets.map((t) => `${t.platform} ${t.format}`)).toEqual(['telegram feed', 'facebook feed', 'facebook story']);
    expect(posts.firstTime(post, { save: 'time', platform: 'telegram', format: 'feed' })).toBe('2026-11-27T10:15');
    expect(posts.firstTime(post, { save: 'time', platform: 'facebook', format: 'feed' })).toBeNull();
    expect(() => posts.setTime(id, 1, 'facebook', '2026-11-27T10:15', 'board')).toThrow(/فات \(كان 2026-11-27 10:13\)/);
    posts.setTime(id, 1, 'telegram', '2026-11-27T10:15', 'board');
    expect(posts.get(id)!.targets.map((t) => [t.platform, t.format, t.state, t.at])).toEqual([
      ['telegram', 'feed', 'prepared', '2026-11-27T10:15'],
      ['facebook', 'feed', 'expired', '2026-11-27T10:00'],
      ['facebook', 'story', 'expired', '2026-11-27T10:01'],
    ]);
  });

  it('RV78-02: in the hour Cairo repeats, the first time is the one the checks read as still open, then taken', () => {
    const { posts, at } = tenderPosts('2026-10-29T12:00');
    const id = posts.create(free({ endsAt: null, targets: [{ platform: 'telegram', at: '2026-10-29T23:30' }] }));
    at('2026-10-29T20:13:40Z'); // the first 23:13
    expect(posts.firstTime(posts.get(id)!)).toBe('2026-10-29T23:15');
    at('2026-10-29T21:13:40Z'); // the second 23:13: every 23:xx is read as the first, long past
    expect(posts.firstTime(posts.get(id)!)).toBe('2026-10-30T00:00');
    posts.setTimes(id, 1, posts.firstTime(posts.get(id)!)!, 'board');
    expect(posts.get(id)!.targets[0]!.at).toBe('2026-10-30T00:00');
  });

  it('APR-13: a waiting post moved to the first time too; none for a kind that does not wait, nor past the post\'s end', () => {
    const { posts, at } = tenderPosts();
    const id = posts.create(free());
    at('2026-11-27T09:50');
    expect(() => posts.setTimes(id, 1, '2026-11-27T09:51', 'board')).toThrow(/ميعاد الموافقة على الميعاد 2026-11-27 09:51 فات/);
    posts.setTimes(id, 1, '2026-11-27T09:52', 'board');
    expect(posts.get(id)!.targets.map((t) => t.at)).toEqual(['2026-11-27T09:52', '2026-11-27T09:52']);
    expect(posts.firstTime({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [] })).toBeNull();
    expect(posts.firstTime({ kind: 'free', endsAt: '2026-11-27T09:51', targets: [] })).toBeNull();
    expect(posts.firstTime({ kind: 'free', endsAt: '2026-11-27T09:52', targets: [] })).toBe('2026-11-27T09:52');
  });
});
