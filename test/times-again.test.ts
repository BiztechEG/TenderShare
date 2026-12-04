import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from '../src/engine/board/page.ts';
import { buildBoardServer } from '../src/engine/board/server.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, MISSED_NOTE, type Posts, PostRefused, type ReadyPost } from '../src/engine/posts/posts.ts';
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
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

const STORY = 'C:/data/images/2026-11-27/1-story.png';
const on = (...platforms: Platform[]) => platforms.map((platform) => ({ platform, at: '2026-11-27T10:00' }));

/** A post for 10:00 made and approved at 08:00 */
function setup(over: Partial<ReadyPost> = {}) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const id = posts.create(ready(over));
  posts.approve(id, 1, 'board', 'admin');
  const events = (postId: number) =>
    (db.prepare('SELECT action, revision, detail FROM events WHERE post_id = ? ORDER BY id').all(postId) as { action: string; revision: number; detail: string | null }[]).map((e) => ({
      ...e,
      detail: e.detail === null ? null : JSON.parse(e.detail),
    }));
  /** A target's state set as its publisher would leave it */
  const setState = (platform: Platform, format: 'feed' | 'story', state: string) =>
    db.prepare('UPDATE post_targets SET state = ?, last_error = ? WHERE post_id = ? AND platform = ? AND format = ?').run(state, state === 'failed' ? 'خطأ' : null, id, platform, format);
  return { db, posts, id, events, setState, setClock: (local: string) => (clock = new Date(local)) };
}
/** Each target as "platform format HH:MM state" */
const rows = (posts: Posts, id: number) => posts.get(id)!.targets.map((t) => `${t.platform} ${t.format} ${t.at.slice(11)} ${t.state}`);

describe('APR-10 one new time for every platform whose time passed', () => {
  it('APR-10 several missed targets get the same time in one new revision, each waiting for approval again', () => {
    const { posts, id, events, setClock } = setup({ targets: on('telegram', 'facebook', 'instagram') });
    setClock('2026-11-27T11:30');
    posts.expire();
    expect(posts.get(id)!.targets.every((t) => t.state === 'expired' && t.lastError === MISSED_NOTE)).toBe(true);
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(rows(posts, id)).toEqual(['telegram feed 15:00 prepared', 'facebook feed 15:00 prepared', 'instagram feed 15:00 prepared']);
    expect(post.targets.every((t) => t.lastError === null && t.approvedRevision === null)).toBe(true);
    const changed = events(id).filter((e) => e.action === 'time changed');
    expect(changed).toEqual([
      {
        action: 'time changed',
        revision: 2,
        detail: {
          platforms: ['telegram', 'facebook', 'instagram'],
          from: ['2026-11-27T10:00', '2026-11-27T10:00', '2026-11-27T10:00'],
          to: '2026-11-27T15:00',
          was: ['expired', 'expired', 'expired'],
        },
      },
    ]);
    // Nothing goes out before it is approved again.
    setClock('2026-11-27T15:00');
    expect(posts.due()).toEqual([]);
    setClock('2026-11-27T14:00');
    posts.approve(id, 2, 'board', 'admin');
    setClock('2026-11-27T15:00');
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook', 'instagram']);
  });

  it('APR-10 each post takes its story a minute after it (ADR-052)', () => {
    const { posts, id, events, setClock } = setup({ storyImage: STORY, targets: on('facebook', 'instagram') });
    setClock('2026-11-27T11:30');
    posts.expire();
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 15:00 prepared', 'facebook story 15:01 prepared', 'instagram feed 15:00 prepared', 'instagram story 15:01 prepared']);
    expect(events(id).at(-1)!.detail).toEqual({
      platforms: ['facebook', 'instagram'],
      stories: ['facebook', 'instagram'],
      from: ['2026-11-27T10:00', '2026-11-27T10:00'],
      to: '2026-11-27T15:00',
      was: ['expired', 'expired'],
    });
  });

  it('APR-10 a mix: a published one is left as it is; failed and expired ones move; a story goes alone after its post went out', () => {
    const { posts, id, setState } = setup({ storyImage: STORY, targets: on('telegram', 'facebook', 'instagram') });
    setState('telegram', 'feed', 'published');
    setState('facebook', 'feed', 'published');
    setState('facebook', 'story', 'failed');
    setState('instagram', 'feed', 'failed');
    setState('instagram', 'story', 'expired');
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual([
      'telegram feed 10:00 published',
      'facebook feed 10:00 published',
      'facebook story 15:01 prepared',
      'instagram feed 15:00 prepared',
      'instagram story 15:01 prepared',
    ]);
  });

  it('APR-10 an unknown target is left out with its own time, and a post with only unknown ones is refused', () => {
    const { posts, id, setState } = setup({ targets: on('telegram', 'facebook', 'instagram') });
    setState('telegram', 'feed', 'unknown');
    setState('facebook', 'feed', 'failed');
    setState('instagram', 'feed', 'failed');
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual(['telegram feed 10:00 unknown', 'facebook feed 15:00 prepared', 'instagram feed 15:00 prepared']);

    const only = setup({ targets: on('telegram', 'facebook') });
    only.setState('telegram', 'feed', 'unknown');
    only.setState('facebook', 'feed', 'published');
    expect(() => only.posts.setTimesAgain(only.id, 1, '2026-11-27T15:00', 'board')).toThrow(`البوست ${only.id} مالوش منصة ميعادها فات`);
    // An unknown story whose post went out is left out too: it may be out already.
    const story = setup({ storyImage: STORY, targets: on('facebook', 'instagram') });
    story.setState('facebook', 'feed', 'failed');
    story.setState('instagram', 'feed', 'published');
    story.setState('instagram', 'story', 'unknown');
    story.posts.setTimesAgain(story.id, 1, '2026-11-27T15:00', 'board');
    expect(rows(story.posts, story.id)).toEqual(['facebook feed 15:00 prepared', 'facebook story 15:01 prepared', 'instagram feed 10:00 published', 'instagram story 10:01 unknown']);
  });

  it('APR-10 a refused time names the reason and changes nothing', () => {
    const { posts, id, setClock } = setup({ targets: on('telegram', 'facebook') });
    setClock('2026-11-27T11:30');
    posts.expire();
    const before = rows(posts, id);
    expect(() => posts.setTimesAgain(id, 1, '2026-11-27T11:45', 'board')).toThrow(/ميعاد الموافقة على الميعاد 2026-11-27 11:45 فات/);
    expect(() => posts.setTimesAgain(id, 1, '2026-11-29T10:00', 'board')).toThrow(/بعد آخر البوست/);
    expect(() => posts.setTimesAgain(id, 1, 'بكره', 'board')).toThrow(PostRefused);
    expect(() => posts.setTimesAgain(id, 2, '2026-11-27T15:00', 'board')).toThrow(/بقى نسخة 1 مش 2/);
    expect(rows(posts, id)).toEqual(before);
    expect(posts.get(id)!.revision).toBe(1);
    expect(posts.get(id)!.targets.every((t) => t.lastError === MISSED_NOTE)).toBe(true);
  });

  it('APR-10 stories alone, their posts out already, take the time as given, as a story\'s own time does', () => {
    const { posts, id, events, setState } = setup({ storyImage: STORY, targets: on('facebook', 'instagram') });
    setState('facebook', 'feed', 'published');
    setState('instagram', 'feed', 'published');
    setState('facebook', 'story', 'failed');
    setState('instagram', 'story', 'failed');
    // The board offers their own time, 10:01: sent as it is, it is kept as it is.
    expect(page(posts.list(), { canRegenerate: false, canSwap: false })).toContain('<option value="10:01" selected>');
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 10:00 published', 'facebook story 15:00 prepared', 'instagram feed 10:00 published', 'instagram story 15:00 prepared']);
    // Recorded as a story's own time: the posts' approval still shows in the record.
    expect(events(id).at(-1)!.detail).toEqual({
      platforms: [],
      stories: ['facebook', 'instagram'],
      format: 'story',
      from: ['2026-11-27T10:01', '2026-11-27T10:01'],
      to: '2026-11-27T15:00',
      was: ['failed', 'failed'],
    });
    // At the post's last minute, not a minute past it.
    const late = setup({ storyImage: STORY, endsAt: '2026-11-27T23:59', targets: on('facebook', 'instagram') });
    for (const p of ['facebook', 'instagram'] as const) {
      late.setState(p, 'feed', 'published');
      late.setState(p, 'story', 'failed');
    }
    late.posts.setTimesAgain(late.id, 1, '2026-11-27T23:59', 'board');
    expect(rows(late.posts, late.id).filter((r) => r.includes('story'))).toEqual(['facebook story 23:59 prepared', 'instagram story 23:59 prepared']);
  });

  it('APR-10 a story held at the post\'s end closes a minute before its post; a time it cannot be approved for is refused (RV60-01)', () => {
    const { posts, id, events, setClock } = setup({ storyImage: STORY, endsAt: '2026-11-27T23:59', targets: on('facebook', 'instagram') });
    setClock('2026-11-27T11:30');
    posts.expire();
    const before = rows(posts, id);
    const changes = events(id).length;
    // The posts' approval closes at 23:29; their stories, held at 23:59, at 23:28.
    setClock('2026-11-27T23:28:30');
    expect(() => posts.setTimesAgain(id, 1, '2026-11-27T23:59', 'board')).toThrow(/ميعاد الموافقة على الميعاد 2026-11-27 23:59 فات \(كان 2026-11-27 23:28\)/);
    expect(rows(posts, id)).toEqual(before);
    expect(posts.get(id)!.revision).toBe(1);
    expect(events(id)).toHaveLength(changes);
  });

  it('APR-10 a failed target sent again keeps no approval of its own (RV60-02)', () => {
    const { posts, id, setState } = setup({ storyImage: STORY, targets: on('facebook', 'instagram') });
    setState('facebook', 'feed', 'failed');
    setState('facebook', 'story', 'failed');
    setState('instagram', 'feed', 'published');
    setState('instagram', 'story', 'failed');
    expect(posts.get(id)!.targets.filter((t) => t.state === 'failed').every((t) => t.approvedRevision === 1)).toBe(true);
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    const sent = posts.get(id)!.targets.filter((t) => t.state === 'prepared');
    expect(sent).toHaveLength(3);
    expect(sent.every((t) => t.approvedRevision === null && t.approvedBy === null && t.approvedAt === null)).toBe(true);
  });
});

describe('FIX-10 a platform\'s own new time', () => {
  /** A Facebook post and story ending 23:59, approved at 08:00; the clock at 23:28:30, when only the post's approval is open */
  const lateSetup = () => {
    const late = setup({ storyImage: STORY, endsAt: '2026-11-27T23:59', targets: on('facebook') });
    late.setClock('2026-11-27T23:28:30');
    return { ...late, before: rows(late.posts, late.id), changes: late.events(late.id).length };
  };
  const unchanged = ({ posts, id, events, before, changes }: ReturnType<typeof lateSetup>) => {
    expect(rows(posts, id)).toEqual(before);
    expect(posts.get(id)!.revision).toBe(1);
    expect(events(id)).toHaveLength(changes);
  };
  const STORY_CLOSED = /ميعاد الموافقة على الميعاد 2026-11-27 23:59 فات \(كان 2026-11-27 23:28\)/;

  it('FIX-10 setTime refuses a time its story, held at the post\'s end, cannot be approved for, and changes nothing', () => {
    const late = lateSetup();
    expect(() => late.posts.setTime(late.id, 1, 'facebook', '2026-11-27T23:59', 'board')).toThrow(STORY_CLOSED);
    unchanged(late);
  });

  it('FIX-10 setTimes refuses a time a story it moves cannot be approved for, and changes nothing', () => {
    const late = lateSetup();
    expect(() => late.posts.setTimes(late.id, 1, '2026-11-27T23:59', 'board')).toThrow(STORY_CLOSED);
    unchanged(late);
  });

  it('FIX-10 a failed post and story sent again by the post\'s own time keep no approval', () => {
    const { posts, id, setState } = setup({ storyImage: STORY, targets: on('facebook') });
    setState('facebook', 'feed', 'failed');
    setState('facebook', 'story', 'failed');
    expect(posts.get(id)!.targets.every((t) => t.approvedRevision === 1)).toBe(true);
    posts.setTime(id, 1, 'facebook', '2026-11-27T15:00', 'board');
    expect(rows(posts, id)).toEqual(['facebook feed 15:00 prepared', 'facebook story 15:01 prepared']);
    expect(posts.get(id)!.targets.every((t) => t.approvedRevision === null && t.approvedBy === null && t.approvedAt === null)).toBe(true);
  });

  it('FIX-10 a failed story sent again by its own time keeps no approval', () => {
    const { posts, id, setState } = setup({ storyImage: STORY, targets: on('facebook') });
    setState('facebook', 'feed', 'published');
    setState('facebook', 'story', 'failed');
    posts.setTime(id, 1, 'facebook', '2026-11-27T15:00', 'board', 'story');
    const story = posts.get(id)!.targets.find((t) => t.format === 'story')!;
    expect([story.state, story.at.slice(11)]).toEqual(['prepared', '15:00']);
    expect([story.approvedRevision, story.approvedBy, story.approvedAt]).toEqual([null, null, null]);
  });
});

describe('APR-10 on the board', () => {
  /** The board's attention item of the post */
  const itemOf = (html: string, id: number) => {
    const start = html.indexOf(`data-post="${id}"`, html.indexOf('<section class="group attention">'));
    return start < 0 ? '' : html.slice(start, html.indexOf('</li></ul>', start));
  };

  it('APR-10 two platforms or more whose time passed get one form above their own ones; one alone does not', () => {
    const { posts, id, setClock } = setup({ targets: on('telegram', 'facebook') });
    setClock('2026-11-27T11:30');
    posts.expire();
    const html = page(posts.list(), { canRegenerate: false, canSwap: false, now: () => new Date('2026-11-27T11:30') });
    const item = itemOf(html, id);
    expect(item).toContain(`hx-post="/posts/${id}/times-again"`);
    expect(item).toContain('غيّر الميعاد لكل المنصات');
    expect(item).toContain('تليجرام وفيسبوك: كلهم يستنوا موافقتك تاني</span>');
    // Above the platforms' lines, each keeping its own form.
    expect(item.indexOf('times-again')).toBeLessThan(item.indexOf('<ul class="targets">'));
    expect(item.match(new RegExp(`hx-post="/posts/${id}/time"`, 'g'))).toHaveLength(2);

    const one = setup({ targets: on('telegram', 'facebook') });
    one.setState('telegram', 'feed', 'published');
    one.setState('facebook', 'feed', 'failed');
    expect(itemOf(page(one.posts.list(), { canRegenerate: false, canSwap: false }), one.id)).not.toContain('times-again');
  });

  it('APR-10 a story going with its post is not counted again, and an unknown one is not counted', () => {
    const { posts, id, setState } = setup({ storyImage: STORY, targets: on('telegram', 'facebook') });
    setState('telegram', 'feed', 'unknown');
    setState('facebook', 'feed', 'failed');
    setState('facebook', 'story', 'failed');
    expect(itemOf(page(posts.list(), { canRegenerate: false, canSwap: false }), id)).not.toContain('times-again');
  });

  it('APR-10 the form moves them all and the post goes back to waiting; a refusal is shown and changes nothing', async () => {
    const { posts, id, setClock } = setup({ targets: on('telegram', 'facebook') });
    setClock('2026-11-27T11:30');
    posts.expire();
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const send = (form: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: `/posts/${id}/times-again`,
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
        payload: new URLSearchParams(form).toString(),
      });
    const refused = await send({ revision: '1', day: '2026-11-29', time: '10:00' });
    expect(refused.statusCode).toBe(200);
    expect(refused.body).toContain('class="flash err"');
    expect(refused.body).toContain('بعد آخر البوست');
    expect(posts.get(id)!.revision).toBe(1);

    const res = await send({ revision: '1', day: '2026-11-27', time: '15:00' });
    expect(res.body).toContain(`البوست ${id}: ميعاد تليجرام وفيسبوك اتغيّر ومستني موافقتك تاني</p>`);
    expect(rows(posts, id)).toEqual(['telegram feed 15:00 prepared', 'facebook feed 15:00 prepared']);
    expect(res.body.slice(res.body.indexOf('<section class="group waiting'), res.body.indexOf('<aside'))).toContain(`data-post="${id}"`);
  });

  it('APR-10 the board says before and after what is left as it is and what waits for approval again without moving', async () => {
    const { posts, id, setState } = setup({
      captions: { telegram: 'كابشن تليجرام', facebook: 'كابشن فيسبوك', instagram: 'كابشن إنستجرام', linkedin: 'كابشن لينكدإن' },
      targets: on('telegram', 'facebook', 'instagram', 'linkedin'),
    });
    setState('telegram', 'feed', 'unknown');
    setState('facebook', 'feed', 'failed');
    setState('instagram', 'feed', 'failed');
    expect(posts.get(id)!.targets.find((t) => t.platform === 'linkedin')!.state).toBe('approved');
    expect(itemOf(page(posts.list(), { canRegenerate: false, canSwap: false }), id)).toContain(
      'فيسبوك وإنستجرام: كلهم يستنوا موافقتك تاني، ولينكدإن هيرجع يستنى موافقتك هو كمان عشان البوست هيتغيّر</span>',
    );
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const res = await app.inject({
      method: 'POST',
      url: `/posts/${id}/times-again`,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
      payload: 'revision=1&day=2026-11-27&time=15:00',
    });
    expect(res.body).toContain(
      `البوست ${id}: ميعاد فيسبوك وإنستجرام اتغيّر ومستني موافقتك تاني. تليجرام ماتغيّرش: ممكن يكون اتنشر، اديله ميعاده لوحده. لينكدإن رجع يستنى موافقتك هو كمان عشان البوست اتغيّر</p>`,
    );
    expect(rows(posts, id)).toEqual(['telegram feed 10:00 unknown', 'facebook feed 15:00 prepared', 'instagram feed 15:00 prepared', 'linkedin feed 10:00 prepared']);
  });

  it('APR-10 the post\'s record shows one time change for all the platforms (APR-06)', async () => {
    const { posts, id, setClock } = setup({ targets: on('telegram', 'facebook') });
    setClock('2026-11-27T11:30');
    posts.expire();
    posts.setTimesAgain(id, 1, '2026-11-27T15:00', 'board');
    const app = buildBoardServer({ version: 't', posts });
    cleanup.push(() => app.close());
    const html = (await app.inject({ method: 'GET', url: '/history?from=2026-11-27&to=2026-11-27' })).body;
    const changes = [...html.matchAll(/<li class="[^"]*"><span class="at">[^<]*<\/span>(.*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, '')).filter((l) => l.includes('اتغيّر'));
    expect(changes).toEqual(['ميعاد تليجرام وفيسبوك اتغيّر من النهارده 10:00 ص لـ النهارده 3:00 م من البورد واتبعت تاني للموافقة']);
  });
});
