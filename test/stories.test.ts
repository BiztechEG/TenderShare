import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Posts, type ReadyPost, storyTime } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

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

const STORY = 'C:/data/images/2026-11-27/1-story.png';
const on = (...platforms: Platform[]) => platforms.map((platform) => ({ platform, at: '2026-11-27T10:00' }));
/** A tender post at 10:00 with its story image, on Telegram, Facebook and Instagram unless told */
const withStory = (over: Partial<ReadyPost> = {}): ReadyPost => ready({ storyImage: STORY, targets: on('telegram', 'facebook', 'instagram'), ...over });

function setup(dailyLimits?: Partial<Record<Platform, number>>) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, ...(dailyLimits ? { dailyLimits } : {}) });
  /** The post's events, each with its target's platform and format */
  const events = (postId: number) =>
    (
      db
        .prepare('SELECT t.platform, t.format, e.revision, e.action, e.detail FROM events e LEFT JOIN post_targets t ON t.id = e.target_id WHERE e.post_id = ? ORDER BY e.id')
        .all(postId) as { platform: string | null; format: string | null; revision: number; action: string; detail: string | null }[]
    ).map((e) => ({ ...e, detail: e.detail === null ? null : JSON.parse(e.detail) }));
  /** A target's state set as its publisher or the scheduler would leave it */
  const setState = (postId: number, platform: Platform, format: 'feed' | 'story', state: string) =>
    db.prepare('UPDATE post_targets SET state = ? WHERE post_id = ? AND platform = ? AND format = ?').run(state, postId, platform, format);
  return { db, posts, events, setState, setClock: (local: string) => (clock = new Date(local)) };
}
/** Each target as "platform format HH:MM state", in the post's order */
const rows = (posts: Posts, id: number) => posts.get(id)!.targets.map((t) => `${t.platform} ${t.format} ${t.at.slice(11)} ${t.state}`);

describe('EXT-01 a post with a story (ADR-051, ADR-052)', () => {
  it('gets a story a minute after it on each platform that takes one, after its post there; the creation records them', () => {
    const { posts, events } = setup();
    const id = posts.create(withStory());
    expect(posts.get(id)!.storyImage).toBe(STORY);
    expect(rows(posts, id)).toEqual([
      'telegram feed 10:00 prepared',
      'facebook feed 10:00 prepared',
      'facebook story 10:01 prepared',
      'instagram feed 10:00 prepared',
      'instagram story 10:01 prepared',
    ]);
    expect(events(id)[0]).toMatchObject({ action: 'created', detail: { stories: ['facebook', 'instagram'] } });
  });

  it('gets no story without a story image, and none on a platform that takes none', () => {
    const { posts, events } = setup();
    const plain = posts.create(ready({ targets: on('facebook', 'instagram') }));
    expect(posts.get(plain)!.storyImage).toBeNull();
    expect(rows(posts, plain)).toEqual(['facebook feed 10:00 prepared', 'instagram feed 10:00 prepared']);
    expect(events(plain)[0]!.detail).not.toHaveProperty('stories');
    const telegram = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: on('telegram') }));
    expect(rows(posts, telegram)).toEqual(['telegram feed 10:00 prepared']);
  });

  it('a story never goes past its post\'s end', () => {
    expect(storyTime('2026-11-27T10:00', null)).toBe('2026-11-27T10:01');
    expect(storyTime('2026-11-27T10:00', '2026-11-28T23:59')).toBe('2026-11-27T10:01');
    expect(storyTime('2026-11-28T23:59', '2026-11-28T23:59')).toBe('2026-11-28T23:59');
    const { posts } = setup();
    const id = posts.create(withStory({ targets: [{ platform: 'facebook', at: '2026-11-28T23:59' }] }));
    expect(rows(posts, id)).toEqual(['facebook feed 23:59 prepared', 'facebook story 23:59 prepared']);
  });

  it('is approved with its post, and its approval closes with its post\'s', () => {
    const { posts, setClock } = setup();
    const early = posts.create(withStory({ targets: on('facebook') }));
    const late = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: on('facebook') }));
    setClock('2026-11-27T09:29');
    expect(posts.approve(early, 1, 'board', 'admin').approved.map((t) => t.format)).toEqual(['feed', 'story']);
    // The post closes 30 minutes before 10:00; its story, a minute later, closes then too.
    setClock('2026-11-27T09:30');
    expect(posts.expire().map((e) => [e.target.format, e.closedAt])).toEqual([
      ['feed', '2026-11-27T09:30'],
      ['story', '2026-11-27T09:30'],
    ]);
    expect(rows(posts, late)).toEqual(['facebook feed 10:00 expired', 'facebook story 10:01 expired']);
  });

  it('is not approved once its image is gone', () => {
    const { db, posts } = setup();
    const id = posts.create(withStory({ targets: on('facebook') }));
    db.prepare('UPDATE posts SET story_image = NULL WHERE id = ?').run(id);
    expect(() => posts.approve(id, 1, 'board', 'admin')).toThrow(`البوست ${id} مالوش صورة ستوري`);
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 prepared', 'facebook story 10:01 prepared']);
  });

  it('counts as one more toward its platform\'s daily limit, in the same approval', () => {
    const { posts } = setup({ facebook: 3 });
    posts.approve(posts.create(withStory({ targets: on('facebook') })), 1, 'board', 'admin');
    // Two already counted that day: this post would fit, its story would not.
    const second = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: [{ platform: 'facebook', at: '2026-11-27T12:00' }] }));
    expect(() => posts.approve(second, 1, 'board', 'admin')).toThrow('فيسبوك عليه 3 بوست وستوري يوم 2026-11-27، وده حده في اليوم');
    expect(rows(posts, second)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared']);
    const plain = posts.create(ready({ items: [{ kind: 'tender', id: '503' }], targets: [{ platform: 'facebook', at: '2026-11-27T12:00' }] }));
    expect(posts.approve(plain, 1, 'board', 'admin').approved).toHaveLength(1);
  });

  it('goes out a minute after its post; an archive post\'s goes at once with it once approved', () => {
    const { posts, setClock } = setup();
    const tender = posts.create(withStory({ targets: on('facebook') }));
    posts.approve(tender, 1, 'board', 'admin');
    setClock('2026-11-27T10:00');
    expect(posts.due().map((d) => [d.postId, d.platform, d.format])).toEqual([[tender, 'facebook', 'feed']]);
    setClock('2026-11-27T10:01');
    expect(posts.due().map((d) => [d.postId, d.platform, d.format])).toEqual([
      [tender, 'facebook', 'feed'],
      [tender, 'facebook', 'story'],
    ]);

    setClock('2026-11-27T08:00');
    posts.reject(tender, 1, 'board');
    const archive = posts.create(withStory({ kind: 'archive', endsAt: '2026-11-27T23:59', items: [{ kind: 'archive', id: '9' }], targets: on('facebook', 'instagram') }));
    posts.approve(archive, 1, 'board', 'admin');
    expect(posts.due().map((d) => [d.platform, d.format])).toEqual([
      ['facebook', 'feed'],
      ['instagram', 'feed'],
      ['facebook', 'story'],
      ['instagram', 'story'],
    ]);
  });

  it('a story whose answer is not known is recorded published by its own link', () => {
    const { posts, setState, events } = setup();
    const id = posts.create(withStory({ targets: on('facebook') }));
    setState(id, 'facebook', 'story', 'unknown');
    expect(() => posts.markPublished(id, 1, 'facebook', 'https://www.facebook.com/stories/1', 'board')).toThrow(`البوست ${id} مالوش فيسبوك مش معروف اتنشر ولا لأ`);
    posts.markPublished(id, 1, 'facebook', 'https://www.facebook.com/stories/1', 'board', 'story');
    expect(posts.get(id)!.targets.map((t) => [t.format, t.state, t.externalId])).toEqual([
      ['feed', 'prepared', null],
      ['story', 'published', 'https://www.facebook.com/stories/1'],
    ]);
    expect(events(id).at(-1)).toMatchObject({ platform: 'facebook', format: 'story', action: 'marked published' });
  });
});

describe('EXT-01 a change to the post takes its story with it (ADR-052)', () => {
  it('a post\'s new time moves its story a minute after it; a story given its own time moves alone', () => {
    const { posts, events } = setup();
    const id = posts.create(withStory({ targets: on('facebook', 'instagram') }));
    posts.approve(id, 1, 'board', 'admin');
    posts.setTime(id, 1, 'facebook', '2026-11-27T12:00', 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared', 'instagram feed 10:00 prepared', 'instagram story 10:01 prepared']);
    expect(events(id).at(-1)).toMatchObject({ action: 'time changed', revision: 2, detail: { platform: 'facebook', from: '2026-11-27T10:00', to: '2026-11-27T12:00', story: true } });

    posts.setTime(id, 2, 'instagram', '2026-11-27T13:30', 'board', 'story');
    expect(rows(posts, id)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared', 'instagram feed 10:00 prepared', 'instagram story 13:30 prepared']);
    expect(events(id).at(-1)!.detail).toEqual({ platform: 'instagram', format: 'story', from: '2026-11-27T10:01', to: '2026-11-27T13:30' });
    expect(() => posts.setTime(id, 3, 'telegram', '2026-11-27T13:30', 'board', 'story')).toThrow(`البوست ${id} مالوش ستوري تليجرام ينفع ميعاده يتغيّر`);
  });

  it('a failed story is sent again with its post\'s new time; one not known to have gone out is left to the admin', () => {
    const { posts, setState, events } = setup();
    const failed = posts.create(withStory({ targets: on('facebook') }));
    setState(failed, 'facebook', 'feed', 'failed');
    setState(failed, 'facebook', 'story', 'failed');
    posts.setTime(failed, 1, 'facebook', '2026-11-27T12:00', 'board');
    expect(rows(posts, failed)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared']);
    expect(events(failed).at(-1)!.detail).toEqual({ platform: 'facebook', from: '2026-11-27T10:00', to: '2026-11-27T12:00', was: 'failed', story: true, storyWas: 'failed' });

    const unknown = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: on('facebook') }));
    setState(unknown, 'facebook', 'feed', 'failed');
    setState(unknown, 'facebook', 'story', 'unknown');
    posts.setTime(unknown, 1, 'facebook', '2026-11-27T12:00', 'board');
    expect(rows(posts, unknown)).toEqual(['facebook feed 12:00 prepared', 'facebook story 10:01 unknown']);
    // The admin sends it again by its own time.
    posts.setTime(unknown, 2, 'facebook', '2026-11-27T12:05', 'board', 'story');
    expect(rows(posts, unknown)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:05 prepared']);
  });

  it('RV58-01 a story is not sent again alone while its post there expired or failed too: the post\'s time takes it', () => {
    const { posts, setState, setClock } = setup();
    const id = posts.create(withStory({ targets: on('facebook') }));
    setClock('2026-11-27T09:30');
    posts.expire();
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 expired', 'facebook story 10:01 expired']);
    const refusal = 'ستوري فيسبوك بتتبعت مع البوست: اديه ميعاد على فيسبوك الأول، والستوري هتتحرك معاه';
    expect(() => posts.setTime(id, 1, 'facebook', '2026-11-27T12:00', 'board', 'story')).toThrow(refusal);
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 expired', 'facebook story 10:01 expired']);
    posts.setTime(id, 1, 'facebook', '2026-11-27T12:00', 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 12:00 prepared', 'facebook story 12:01 prepared']);

    const failed = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: [{ platform: 'facebook', at: '2026-11-27T11:00' }] }));
    setState(failed, 'facebook', 'feed', 'failed');
    setState(failed, 'facebook', 'story', 'failed');
    expect(() => posts.setTime(failed, 1, 'facebook', '2026-11-27T12:00', 'board', 'story')).toThrow(refusal);
  });

  it('one time for the whole post puts each story a minute after it', () => {
    const { posts, events } = setup();
    const id = posts.create(withStory());
    posts.setTimes(id, 1, '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual([
      'telegram feed 15:00 prepared',
      'facebook feed 15:00 prepared',
      'facebook story 15:01 prepared',
      'instagram feed 15:00 prepared',
      'instagram story 15:01 prepared',
    ]);
    expect(events(id).at(-1)!.detail).toEqual({
      platforms: ['telegram', 'facebook', 'instagram'],
      stories: ['facebook', 'instagram'],
      from: ['2026-11-27T10:00', '2026-11-27T10:00', '2026-11-27T10:00'],
      to: '2026-11-27T15:00',
    });
  });

  it('a platform taken off takes its story; one added gets its story while the post has a story image', () => {
    const { posts, events } = setup();
    const id = posts.create(withStory({ targets: on('telegram', 'facebook') }));
    posts.setPlatforms(id, 1, ['telegram', 'instagram'], 'board');
    expect(rows(posts, id)).toEqual([
      'telegram feed 10:00 prepared',
      'facebook feed 10:00 rejected',
      'facebook story 10:01 rejected',
      'instagram feed 10:00 prepared',
      'instagram story 10:01 prepared',
    ]);
    expect(events(id).at(-1)!.detail).toEqual({ off: ['facebook'], on: ['instagram'], at: '2026-11-27T10:00', stories: ['instagram'] });
    // Put back, Facebook's post and story start again.
    posts.setPlatforms(id, 2, ['telegram', 'facebook', 'instagram'], 'board');
    expect(rows(posts, id).slice(1, 3)).toEqual(['facebook feed 10:00 prepared', 'facebook story 10:01 prepared']);

    const plain = posts.create(ready({ items: [{ kind: 'tender', id: '502' }], targets: on('telegram') }));
    posts.setPlatforms(plain, 1, ['telegram', 'facebook'], 'board');
    expect(rows(posts, plain)).toEqual(['telegram feed 10:00 prepared', 'facebook feed 10:00 prepared']);
    expect(events(plain).at(-1)!.detail).not.toHaveProperty('stories');
  });
});

describe('EXT-01 taking a post\'s stories off (ADR-052)', () => {
  it('rejects its stories, keeps its posts, and asks for their approval again', () => {
    const { posts, events } = setup();
    const id = posts.create(withStory({ targets: on('facebook', 'instagram') }));
    posts.approve(id, 1, 'board', 'admin');
    posts.dropStories(id, 1, 'board');
    const post = posts.get(id)!;
    expect(post).toMatchObject({ revision: 2, storyImage: null });
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 prepared', 'facebook story 10:01 rejected', 'instagram feed 10:00 prepared', 'instagram story 10:01 rejected']);
    expect(events(id).slice(-5).map((e) => [e.platform, e.format, e.action, e.detail])).toEqual([
      ['facebook', 'story', 'story taken off', null],
      ['instagram', 'story', 'story taken off', null],
      ['facebook', 'feed', 'back to prepared', { reason: 'stories taken off' }],
      ['instagram', 'feed', 'back to prepared', { reason: 'stories taken off' }],
      [null, null, 'stories taken off', { platforms: ['facebook', 'instagram'] }],
    ]);
    expect(() => posts.dropStories(id, 2, 'board')).toThrow(new RegExp(`^البوست ${id} مفيهوش ستوري$`));

    // A platform added later gets no story.
    const later = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: on('facebook') }));
    posts.dropStories(later, 1, 'board');
    posts.setPlatforms(later, 2, ['facebook', 'instagram'], 'board');
    expect(rows(posts, later)).toEqual(['facebook feed 10:00 prepared', 'facebook story 10:01 rejected', 'instagram feed 10:00 prepared']);
  });

  it('leaves a story that went out as it is, takes a failed one off the board, and is refused when none is left to take', () => {
    const { posts, setState, events } = setup();
    const id = posts.create(withStory({ targets: on('facebook', 'instagram') }));
    setState(id, 'facebook', 'story', 'published');
    setState(id, 'instagram', 'story', 'failed');
    posts.dropStories(id, 1, 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 prepared', 'facebook story 10:01 published', 'instagram feed 10:00 prepared', 'instagram story 10:01 rejected']);
    expect(events(id).find((e) => e.action === 'story taken off')).toMatchObject({ platform: 'instagram', detail: { was: 'failed' } });

    const out = posts.create(withStory({ items: [{ kind: 'tender', id: '502' }], targets: on('facebook') }));
    setState(out, 'facebook', 'story', 'published');
    expect(() => posts.dropStories(out, 1, 'board')).toThrow(`البوست ${out} مفيهوش ستوري لسه ينفع يتشال`);
    const plain = posts.create(ready({ items: [{ kind: 'tender', id: '503' }], targets: on('facebook') }));
    expect(() => posts.dropStories(plain, 1, 'board')).toThrow(new RegExp(`^البوست ${plain} مفيهوش ستوري$`));
  });

  it('new content gives the story its new image, or the new image itself, and none back once taken off', () => {
    const { posts } = setup();
    const id = posts.create(withStory({ targets: on('facebook') }));
    posts.replaceContent(id, 1, { image: 'C:/data/images/2.png', storyImage: 'C:/data/images/2-story.png' }, 'idea', 'image regenerated');
    expect(posts.get(id)!.storyImage).toBe('C:/data/images/2-story.png');
    // The admin's own image is the story's too.
    posts.replaceContent(id, 2, { image: 'C:/data/own/3.jpg' }, 'board', 'own image');
    expect(posts.get(id)!.storyImage).toBe('C:/data/own/3.jpg');
    posts.replaceContent(id, 3, { captions: { facebook: 'كابشن تاني' } }, 'idea', 'image regenerated');
    expect(posts.get(id)!.storyImage).toBe('C:/data/own/3.jpg');

    posts.dropStories(id, 4, 'board');
    posts.replaceContent(id, 5, { image: 'C:/data/images/4.png', storyImage: 'C:/data/images/4-story.png' }, 'idea', 'image regenerated');
    expect(posts.get(id)!.storyImage).toBeNull();
  });
});
