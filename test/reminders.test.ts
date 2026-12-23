import { describe, expect, it } from 'vitest';
import { createPosts, type Post } from '../src/engine/posts/posts.ts';
import { createReminders } from '../src/engine/schedule/reminders.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { postsDb, ready } from './fixtures/posts.ts';

/** Posts of the tender kinds (closing 1 minute before, APR-13) and the reminders, on one clock the test moves */
function setup(start = '2026-11-27T07:01') {
  const db = postsDb();
  let clock = new Date(start);
  const now = () => clock;
  const posts = createPosts(db, { kinds: TENDER_KINDS, now });
  const sent: string[] = [];
  let list = () => posts.list();
  let send: (text: string) => void = (text) => void sent.push(text);
  const reminders = createReminders({
    list: () => list(),
    kinds: TENDER_KINDS,
    deadline: (post, target) => posts.targetDeadline(post, target),
    describe: (post: Post) => `${post.kind} ${post.items[0]!.id}`,
    send: (text) => send(text),
    now,
  });
  /** Moves the clock to a local time and runs the job, as its minute tick would */
  const tick = (local: string) => {
    clock = new Date(local);
    reminders.run();
  };
  return {
    posts,
    sent,
    tick,
    at: (local: string) => (clock = new Date(local)),
    /** Makes the posts' reading or the sending fail, as the test says */
    failWith: (next: { list?: () => Post[]; send?: (text: string) => void }) => {
      if (next.list) list = next.list;
      if (next.send) send = next.send;
    },
    restore: () => {
      list = () => posts.list();
      send = (text: string) => void sent.push(text);
    },
  };
}

const free = (id: string, at = '2026-11-27T10:00', platforms: ('telegram' | 'facebook' | 'instagram')[] = ['telegram', 'facebook']) =>
  ready({ kind: 'free', items: [{ kind: 'tender', id }], targets: platforms.map((platform) => ({ platform, at })) });

describe('APR-12 a reminder 30 minutes before a post\'s time', () => {
  it('APR-12: one waiting post is told once at 09:30 with its number, kind, time and platforms', () => {
    const { posts, sent, tick } = setup();
    const id = posts.create(free('501'));
    tick('2026-11-27T09:29');
    expect(sent).toEqual([]);
    tick('2026-11-27T09:30');
    expect(sent).toEqual([`البوستات دي ميعادها 2026-11-27 10:00 ولسه مستنية موافقتك، والموافقة بتقفل 09:59:\n• بوست ${id} · free 501 · تليجرام وفيسبوك\nوافق أو ارفض من البورد أو من رسايل البوت.`]);
    tick('2026-11-27T09:31');
    tick('2026-11-27T09:45');
    expect(sent).toHaveLength(1);
  });

  it('APR-12: two posts with the same time are in one message; another time gets its own', () => {
    const { posts, sent, tick } = setup();
    const a = posts.create(free('501'));
    const b = posts.create(free('502', '2026-11-27T10:00', ['instagram']));
    const c = posts.create(free('503', '2026-11-27T12:00'));
    tick('2026-11-27T09:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`• بوست ${a} · free 501 · تليجرام وفيسبوك\n• بوست ${b} · free 502 · إنستجرام`);
    expect(sent[0]).not.toContain(`بوست ${c}`);
    tick('2026-11-27T11:30');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('ميعادها 2026-11-27 12:00');
    expect(sent[1]).toContain(`• بوست ${c} · free 503`);
  });

  it('APR-12: none when all are approved or rejected', () => {
    const { posts, sent, tick, at } = setup();
    const approved = posts.create(free('501'));
    const rejected = posts.create(free('502'));
    at('2026-11-27T08:00');
    posts.approve(approved, 1, 'board', 'board');
    posts.reject(rejected, 1, 'bot');
    tick('2026-11-27T09:30');
    expect(sent).toEqual([]);
  });

  it('APR-12: a post with two times is listed under each with only the platforms of that time', () => {
    const { posts, sent, tick } = setup();
    const id = posts.create(ready({ kind: 'free', targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }, { platform: 'facebook', at: '2026-11-27T14:00' }] }));
    tick('2026-11-27T09:30');
    tick('2026-11-27T13:30');
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain(`• بوست ${id} · free 501 · تليجرام\n`);
    expect(sent[1]).toContain(`• بوست ${id} · free 501 · فيسبوك\n`);
  });

  it('APR-12: a post whose time is changed is reminded for the new time, not the old', () => {
    const { posts, sent, tick, at } = setup();
    const id = posts.create(free('501'));
    at('2026-11-27T09:00');
    posts.setTimes(id, 1, '2026-11-27T11:00', 'board');
    tick('2026-11-27T09:30');
    expect(sent).toEqual([]);
    tick('2026-11-27T10:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('ميعادها 2026-11-27 11:00');
  });

  it('APR-12: a post reminded and then moved later is reminded again for its new time', () => {
    const { posts, sent, tick, at } = setup();
    const id = posts.create(free('501'));
    tick('2026-11-27T09:30');
    at('2026-11-27T09:40');
    const revision = posts.get(id)!.revision;
    posts.setTimes(id, revision, '2026-11-27T10:30', 'bot');
    tick('2026-11-27T10:00');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('ميعادها 2026-11-27 10:30');
  });

  it('APR-12: the program started after the moment sends nothing for it', () => {
    const { posts, sent, tick } = setup('2026-11-27T09:31');
    posts.create(free('501'));
    tick('2026-11-27T09:32');
    tick('2026-11-27T09:58');
    expect(sent).toEqual([]);
  });

  it('APR-12: a tick that came late still covers the moments since the last one', () => {
    const { posts, sent, tick } = setup();
    posts.create(free('501'));
    tick('2026-11-27T09:29');
    tick('2026-11-27T09:32');
    expect(sent).toHaveLength(1);
  });

  it('APR-12: an archive post (no time, published on approval, ADR-008) gets no reminder before its time, only APR-18\'s', () => {
    const { posts, sent, tick } = setup();
    posts.create(archive());
    tick('2026-11-27T07:30');
    expect(sent).toEqual([]);
    tick('2026-11-27T09:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('اتعملت 2026-11-27 07:01');
  });

  it('APR-12: a post and its stories are one entry under the post\'s time (ADR-051)', () => {
    const { posts, sent, tick } = setup();
    const id = posts.create({ ...free('501', '2026-11-27T10:00', ['facebook', 'instagram']), storyImage: 'C:/data/images/2026-11-27/1-story.png' });
    expect(posts.get(id)!.targets.some((t) => t.format === 'story')).toBe(true);
    tick('2026-11-27T09:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`• بوست ${id} · free 501 · فيسبوك وإنستجرام وستوري فيسبوك وإنستجرام`);
    tick('2026-11-27T09:31');
    expect(sent).toHaveLength(1);
  });
});

describe('APR-12 the review of batch 83', () => {
  const withStory = (endsAt = '2026-11-28T23:59') => ({ ...free('501', '2026-11-27T10:00', ['facebook']), endsAt, storyImage: 'C:/data/images/2026-11-27/1-story.png' });

  it('RV83-01: a story given its own time is reminded under it, not under the time of its post', () => {
    const { posts, sent, tick, at } = setup();
    const id = posts.create(withStory());
    at('2026-11-27T08:00');
    posts.setTime(id, 1, 'facebook', '2026-11-27T14:01', 'board', 'story');
    tick('2026-11-27T09:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(`• بوست ${id} · free 501 · فيسبوك
`);
    tick('2026-11-27T13:31');
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('ميعادها 2026-11-27 14:01');
    expect(sent[1]).toContain('بتقفل 13:59');
    expect(sent[1]).toContain(`• بوست ${id} · free 501 · ستوري فيسبوك
`);
  });

  it('RV83-02: a story held at the end of its post closes when the posts say (09:58), and is left out once closed', () => {
    const { posts, sent, tick } = setup();
    const id = posts.create(withStory('2026-11-27T10:00'));
    expect(posts.get(id)!.targets.find((t) => t.format === 'story')!.at).toBe('2026-11-27T10:00');
    tick('2026-11-27T09:30');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('والموافقة بتقفل 09:58:');
    expect(sent[0]).toContain(`• بوست ${id} · free 501 · فيسبوك وستوري فيسبوك
`);

    // A tick that came at 09:58: the story closed, the post still open till 09:59.
    const late = setup();
    const other = late.posts.create(withStory('2026-11-27T10:00'));
    late.tick('2026-11-27T09:29');
    late.tick('2026-11-27T09:58');
    expect(late.sent).toHaveLength(1);
    expect(late.sent[0]).toContain('والموافقة بتقفل 09:59:');
    expect(late.sent[0]).toContain(`• بوست ${other} · free 501 · فيسبوك
`);
  });

  it('RV83-03: a run whose reading fails leaves its moments to the next run', () => {
    const { posts, sent, tick, failWith, restore } = setup();
    posts.create(free('501'));
    failWith({
      list: () => {
        throw new Error('database is locked');
      },
    });
    expect(() => tick('2026-11-27T09:30')).toThrow('database is locked');
    restore();
    tick('2026-11-27T09:31');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('ميعادها 2026-11-27 10:00');
  });

  it('RV83-05: a message that throws does not stop the others; the run throws after them, and nothing is sent twice', () => {
    const { posts, sent, tick, failWith, restore } = setup();
    posts.create(free('501'));
    posts.create(free('502', '2026-11-27T10:01'));
    tick('2026-11-27T09:29');
    let first = true;
    failWith({
      send: (text) => {
        if (first) {
          first = false;
          throw new Error('alert refused');
        }
        sent.push(text);
      },
    });
    expect(() => tick('2026-11-27T09:31')).toThrow('alert refused');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('ميعادها 2026-11-27 10:01');
    restore();
    tick('2026-11-27T09:32');
    expect(sent).toHaveLength(1);
  });
});

/** The day's archive post, made at the clock's time (ADR-008): it goes out once approved */
const archive = (platforms: ('telegram' | 'facebook')[] = ['telegram']) =>
  ready({ kind: 'archive', endsAt: '2026-11-27T23:59', items: [{ kind: 'archive_day', id: '2026-11-27' }], targets: platforms.map((platform) => ({ platform, at: '2026-11-27T10:00' })) });

describe('APR-18 a reminder for an archive post still waiting', () => {
  it('APR-18: one waiting 30 minutes after it was made is told once, in the form of APR-12', () => {
    const { posts, sent, tick } = setup();
    const id = posts.create(archive(['telegram', 'facebook']));
    tick('2026-11-27T07:30');
    expect(sent).toEqual([]);
    tick('2026-11-27T07:31');
    expect(sent).toEqual([`البوستات دي اتعملت 2026-11-27 07:01 ولسه مستنية موافقتك، وبتتنشر أول ما توافق عليها:\n• بوست ${id} · archive 2026-11-27 · تليجرام وفيسبوك\nوافق أو ارفض من البورد أو من رسايل البوت.`]);
    tick('2026-11-27T07:32');
    tick('2026-11-27T12:00');
    expect(sent).toHaveLength(1);
  });

  it('APR-18: none when it was approved or rejected before then', () => {
    const { posts, sent, tick, at } = setup();
    const approved = posts.create(archive());
    const rejected = posts.create(archive());
    at('2026-11-27T07:20');
    posts.approve(approved, 1, 'board', 'board');
    posts.reject(rejected, 1, 'bot');
    tick('2026-11-27T07:31');
    expect(sent).toEqual([]);
  });

  it('APR-18: the program started after the moment sends nothing for it; one started before it does', () => {
    const late = setup('2026-11-27T07:40');
    late.at('2026-11-27T07:01');
    late.posts.create(archive());
    late.tick('2026-11-27T07:41');
    expect(late.sent).toEqual([]);

    const early = setup('2026-11-27T07:10');
    early.at('2026-11-27T07:01');
    early.posts.create(archive());
    early.tick('2026-11-27T07:31');
    expect(early.sent).toHaveLength(1);
  });

  it('APR-18: it still goes out as soon as it is approved, before or after the reminder (ADR-008)', () => {
    const { posts, sent, tick, at } = setup();
    const id = posts.create(archive());
    tick('2026-11-27T07:31');
    expect(sent).toHaveLength(1);
    at('2026-11-27T07:40');
    posts.approve(id, 1, 'board', 'board');
    expect(posts.due().map((d) => d.postId)).toEqual([id]);
  });

  it('APR-18: none once its end has passed', () => {
    const { posts, sent, tick, at } = setup('2026-11-27T23:00');
    at('2026-11-27T23:40');
    posts.create(archive());
    tick('2026-11-28T00:10');
    expect(sent).toEqual([]);
  });
});
