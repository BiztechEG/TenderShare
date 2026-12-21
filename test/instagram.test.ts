import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Claimed, createPosts } from '../src/engine/posts/posts.ts';
import { CAPTION_LIMITS } from '../src/engine/caption-limits.ts';
import { createInstagramPublisher } from '../src/engine/publish/instagram.ts';
import { createPublishing, KillSwitchOn, NothingPublished } from '../src/engine/publish/publisher.ts';
import { postsDb, ready, TEST_KINDS, withCaptions } from './fixtures/posts.ts';

/** Made up for the tests: the shape of a page token, not a real one */
const TOKEN = `EAAG${'q'.repeat(60)}`;
const PAGE = '102938475610293';
const ACCOUNT = '17841400000000001';
const BIG = 'https://scontent.xx.fbcdn.net/v/t39/big.jpg?oe=6800AAAA';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function imageFile(name = '501.png'): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-instagram-'));
  dirs.push(dir);
  const file = path.join(dir, name);
  writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  return file;
}

type Step = 'limit' | 'photo' | 'images' | 'container' | 'status' | 'publish' | 'permalink' | 'latest';
type Answer = { status: number; body: unknown } | Error | 'cut';
const OK: Record<Step, Answer> = {
  limit: { status: 200, body: { data: [{ quota_usage: 2, config: { quota_total: 50, quota_duration: 86400 } }] } },
  photo: { status: 200, body: { id: '9001' } },
  images: { status: 200, body: { images: [{ width: 720, height: 720, source: 'https://scontent.xx.fbcdn.net/v/t39/small.jpg' }, { width: 1080, height: 1080, source: BIG }] } },
  container: { status: 200, body: { id: '17890001' } },
  status: { status: 200, body: { status_code: 'FINISHED' } },
  publish: { status: 200, body: { id: '17999999' } },
  permalink: { status: 200, body: { permalink: 'https://www.instagram.com/p/ABC123/' } },
  latest: { status: 200, body: { data: [] } },
};

function stepOf(url: string): Step {
  if (url.includes('/content_publishing_limit')) return 'limit';
  if (url.endsWith(`/${PAGE}/photos`)) return 'photo';
  if (url.includes('?fields=images')) return 'images';
  if (url.endsWith(`/${ACCOUNT}/media`)) return 'container';
  if (url.includes('?fields=status_code')) return 'status';
  if (url.endsWith(`/${ACCOUNT}/media_publish`)) return 'publish';
  if (url.includes('?fields=permalink')) return 'permalink';
  if (url.includes(`/${ACCOUNT}/media?`) || url.includes(`/${ACCOUNT}/stories?`)) return 'latest';
  throw new Error(`unexpected request ${url}`);
}

/** A fetch that answers for Meta step by step: OK unless given; a list answers its calls in turn */
function meta(over: Partial<Record<Step, Answer | Answer[]>> = {}) {
  const sent: { step: Step; url: string; init: RequestInit }[] = [];
  const fake = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const step = stepOf(url);
    const calls = sent.filter((s) => s.step === step).length;
    sent.push({ step, url, init: init ?? {} });
    const given = over[step] ?? OK[step];
    const answer = Array.isArray(given) ? given[Math.min(calls, given.length - 1)]! : given;
    if (answer instanceof Error) throw answer;
    if (answer === 'cut') {
      return {
        ok: true,
        status: 200,
        text: async () => {
          throw Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
        },
      } as unknown as Response;
    }
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status });
  }) as typeof fetch;
  return { sent, fetch: fake, steps: () => sent.map((s) => s.step) };
}

const publisher = (answers: typeof fetch, statusWaits: readonly number[] = [0], lookWaits: readonly number[] = [0]) =>
  createInstagramPublisher({ accountId: ACCOUNT, pageId: PAGE, token: TOKEN, version: 'v26.0', fetch: answers, statusWaits, lookWaits });

function claimed(over: Parameters<typeof ready>[0] = {}): Claimed {
  const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }], ...over }));
  const post = posts.get(id)!;
  return { post, target: post.targets[0]! };
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('it did not fail');
}

/** Meta's refusal of media_publish on 2026-12-11 */
const LIMIT = { status: 400, body: { error: { message: '(#4) Application request limit reached', code: 4 } } };

const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

describe('PUB-03 the Instagram publisher', () => {
  it('checks the limit, uploads an unpublished page photo, makes a container with its largest image URL, publishes it and gives back the permalink', async () => {
    const { sent, fetch, steps } = meta();
    expect(await publisher(fetch).publish(claimed())).toBe('https://www.instagram.com/p/ABC123/');
    expect(steps()).toEqual(['limit', 'photo', 'images', 'container', 'status', 'publish', 'permalink']);
    for (const s of sent) {
      expect(s.url.startsWith('https://graph.facebook.com/v26.0/')).toBe(true);
      expect(s.url).not.toContain(TOKEN);
    }
    // ADR-006: the image goes to the page unpublished, with no caption.
    const photo = sent.find((s) => s.step === 'photo')!.init.body as FormData;
    expect(photo.get('published')).toBe('false');
    expect(photo.has('message')).toBe(false);
    expect((photo.get('source') as File).name).toBe('501.png');
    expect(photo.get('access_token')).toBe(TOKEN);
    const container = sent.find((s) => s.step === 'container')!.init.body as FormData;
    expect(container.get('image_url')).toBe(BIG);
    expect(container.get('caption')).toBe('كابشن إنستجرام');
    expect((sent.find((s) => s.step === 'publish')!.init.body as FormData).get('creation_id')).toBe('17890001');
    const limit = sent.find((s) => s.step === 'limit')!;
    expect(limit.init.method).toBe('GET');
    expect(limit.init.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
    expect(limit.url).toBe(`https://graph.facebook.com/v26.0/${ACCOUNT}/content_publishing_limit?fields=config,quota_usage`);
  });

  it('waits for the container while Instagram is still fetching the image', async () => {
    const inProgress = { status: 200, body: { status_code: 'IN_PROGRESS' } };
    const { fetch, steps } = meta({ status: [inProgress, inProgress, OK.status] });
    expect(await publisher(fetch, [0, 0, 0, 0]).publish(claimed())).toBe('https://www.instagram.com/p/ABC123/');
    expect(steps().filter((s) => s === 'status')).toHaveLength(3);
  });

  it('refuses when the account has used its posts for the last 24 hours, before uploading anything', async () => {
    const { fetch, steps } = meta({ limit: { status: 200, body: { data: [{ quota_usage: 50, config: { quota_total: 50 } }] } } });
    const err = await failure(publisher(fetch).publish(claimed()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('إنستجرام وصل حده: 50 من 50');
    expect(steps()).toEqual(['limit']);
  });

  it('a limit answer of another shape lets the post go on', async () => {
    const { fetch } = meta({ limit: { status: 200, body: { data: [] } } });
    expect(await publisher(fetch).publish(claimed())).toBe('https://www.instagram.com/p/ABC123/');
  });

  it('publishes nothing, and sends nothing, for a caption too long, too many hashtags, or no image', async () => {
    const { sent, fetch } = meta();
    const long = await failure(publisher(fetch).publish(withCaptions(claimed(), { instagram: 'ا'.repeat(CAPTION_LIMITS.instagram.characters + 1) })));
    expect(long).toBeInstanceOf(NothingPublished);
    const tags = await failure(publisher(fetch).publish(withCaptions(claimed(), { instagram: Array.from({ length: 31 }, (_, i) => `#وسم${i}`).join(' ') })));
    expect(tags).toBeInstanceOf(NothingPublished);
    expect(tags.message).toContain('31 هاشتاج');
    expect(sent).toEqual([]);
    const none = claimed();
    const noImage = await failure(publisher(fetch).publish({ ...none, post: { ...none.post, image: '' } }));
    expect(noImage).toBeInstanceOf(NothingPublished);
    expect(sent.map((s) => s.step)).toEqual(['limit']);
  });

  it('any failure before media_publish published nothing: NothingPublished, media_publish never called, token hidden', async () => {
    const failures: Partial<Record<Step, Answer | Answer[]>>[] = [
      { limit: { status: 500, body: 'oops' } },
      { photo: timeout() },
      { photo: { status: 503, body: 'Service Unavailable' } },
      { photo: 'cut' },
      { photo: { status: 200, body: { success: true } } },
      { images: { status: 200, body: { images: [{ width: 100, source: 'http://not-https.example/x.jpg' }] } } },
      { container: { status: 400, body: { error: { message: `(#9004) The media could not be fetched ${TOKEN}`, code: 9004 } } } },
      { container: { status: 500, body: { error: { message: 'An unknown error occurred', code: 1 } } } },
      { container: timeout() },
      { status: { status: 200, body: { status_code: 'ERROR' } } },
      { status: { status: 200, body: { status_code: 'EXPIRED' } } },
      { status: { status: 200, body: { status_code: 'IN_PROGRESS' } } },
    ];
    for (const over of failures) {
      const { fetch, steps } = meta(over);
      const err = await failure(publisher(fetch).publish(claimed()));
      expect(err, JSON.stringify(over)).toBeInstanceOf(NothingPublished);
      expect(err.message).not.toContain(TOKEN);
      expect(steps()).not.toContain('publish');
    }
  });

  it("media_publish: Meta's refusal (FIX-20), a 5xx, a timeout, a body cut off or a success without an ID may all have gone out", async () => {
    for (const answer of [LIMIT, { status: 500, body: { error: { message: 'An unknown error occurred', code: 1 } } }, { status: 502, body: 'Bad Gateway' }, timeout(), 'cut' as const, { status: 200, body: { success: true } }]) {
      const { fetch } = meta({ publish: answer });
      const lost = await failure(publisher(fetch).publish(claimed()));
      expect(lost, JSON.stringify(answer)).not.toBeInstanceOf(NothingPublished);
      expect(lost.message).not.toContain(TOKEN);
    }
  });

  it('a post published whose link cannot be read is still published, with its media ID as the link', async () => {
    for (const answer of [{ status: 500, body: 'oops' }, timeout(), { status: 200, body: {} }]) {
      const { fetch } = meta({ permalink: answer });
      expect(await publisher(fetch).publish(claimed()), JSON.stringify(answer)).toBe('https://www.instagram.com/?media=17999999');
    }
  });
});

describe('FIX-19 FIX-20 a media_publish refused but published all the same', () => {
  /** The account's latest posts: the one just made, with its caption, and another */
  function latest(caption: string, at = new Date()) {
    const stamp = at.toISOString().replace(/\.\d{3}Z$/, '+0000');
    return {
      status: 200,
      body: {
        data: [
          { id: '17999998', permalink: 'https://www.instagram.com/p/OTHER/', caption: 'another post', timestamp: stamp },
          { id: '17999999', permalink: 'https://www.instagram.com/p/SAME/', caption, timestamp: stamp },
        ],
      },
    };
  }
  const NONE = { status: 200, body: { data: [] } };
  /** What Meta answered posts 49, 50 and 52 on 2026-12-11, each time publishing them */
  const BLOCKED = { status: 400, body: { error: { message: 'Application request limit reached', code: 4, error_subcode: 2207051 } } };

  it('FIX-19 a refused post found on the account is published, with the link of the only post with its caption since the attempt', async () => {
    const post = claimed();
    const caption = post.post.captions.instagram!;
    const { fetch, steps } = meta({ publish: LIMIT, latest: latest(caption) });
    expect(await publisher(fetch).publish(post)).toBe('https://www.instagram.com/p/SAME/');
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
  });

  it('FIX-20 the post shows on the account only at a later look: published with its link, media_publish sent once', async () => {
    const post = claimed();
    const caption = post.post.captions.instagram!;
    const { fetch, steps } = meta({ publish: BLOCKED, latest: [NONE, NONE, latest(caption)] });
    expect(await publisher(fetch, [0], [0, 0, 0, 0]).publish(post)).toBe('https://www.instagram.com/p/SAME/');
    expect(steps().filter((s) => s === 'latest')).toHaveLength(3);
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
  });

  it('FIX-22 the account gives the caption back with CRLF line breaks (as for posts 84 to 99): the post is still found by it', async () => {
    const caption = 'عملية نقل 100000 طن سكر\n📅 آخر موعد: السبت 9 يناير 2027\nhttps://tenderegypt.com/s/476854?s=instagram';
    const post = withCaptions(claimed(), { instagram: caption });
    for (const back of [caption.replace(/\n/g, '\r\n'), caption.replace(/\n/g, '\r'), `${caption.replace(/\n/g, '\r\n')} \r\n`]) {
      const { fetch, steps } = meta({ publish: BLOCKED, latest: latest(back) });
      expect(await publisher(fetch).publish(post), JSON.stringify(back)).toBe('https://www.instagram.com/p/SAME/');
      expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    }
  });

  it('FIX-22 a post whose caption differs by more than its line breaks is still not taken; two that match leave it unknown', async () => {
    const caption = 'عملية نقل 100000 طن سكر\n📅 آخر موعد: السبت 9 يناير 2027';
    const post = withCaptions(claimed(), { instagram: caption });
    const other = meta({ publish: BLOCKED, latest: latest('عملية نقل 200000 طن سكر\r\n📅 آخر موعد: السبت 9 يناير 2027') });
    expect((await failure(publisher(other.fetch).publish(post))).message).toContain('مالقيتش البوست');
    // The line breaks alone do not make two posts one: the same caption with and without CRLF is two candidates.
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, '+0000');
    const two = { status: 200, body: { data: [caption, caption.replace(/\n/g, '\r\n')].map((c, n) => ({ id: `1799999${n}`, permalink: `https://www.instagram.com/p/SAME${n}/`, caption: c, timestamp: stamp })) } };
    const both = meta({ publish: BLOCKED, latest: two });
    expect((await failure(publisher(both.fetch).publish(post))).message).toContain('أكتر من بوست');
  });

  it('FIX-20 the container is not read after the refusal: on 2026-12-11 it was not PUBLISHED yet while the post was out', async () => {
    const post = claimed();
    const { fetch, steps } = meta({ publish: BLOCKED, latest: latest(post.post.captions.instagram!) });
    await publisher(fetch).publish(post);
    expect(steps().slice(steps().indexOf('publish'))).toEqual(['publish', 'latest']);
  });

  it('FIX-19 a refused story found on the account is published, with the link of its only story since the attempt', async () => {
    const post = claimed({ storyImage: imageFile('501-story.png') });
    const story: Claimed = { ...post, target: { ...post.target, format: 'story' } };
    const found = { status: 200, body: { data: [{ id: '18000001', permalink: 'https://www.instagram.com/stories/tender.egypt/18000001', timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, '+0000') }] } };
    const { fetch, sent } = meta({ publish: LIMIT, latest: [NONE, found] });
    expect(await publisher(fetch, [0], [0, 0]).publish(story)).toBe('https://www.instagram.com/stories/tender.egypt/18000001');
    expect(sent.some((s) => s.url.includes(`/${ACCOUNT}/stories?`))).toBe(true);
  });

  it('RV103-02 a story this publisher made public itself, for another post at the same time, is not taken for the refused one', async () => {
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, '+0000');
    const asStory = (c: Claimed): Claimed => ({ ...c, target: { ...c.target, format: 'story' } });
    const first = asStory(claimed({ storyImage: imageFile('501-story.png') }));
    const second = asStory(claimed({ storyImage: imageFile('502-story.png') }));
    const theirs = { id: '18000001', permalink: 'https://www.instagram.com/stories/tender.egypt/18000001', timestamp: stamp };
    const its = { id: '18000002', permalink: 'https://www.instagram.com/stories/tender.egypt/18000002', timestamp: stamp };

    const alone = meta({ publish: [{ status: 200, body: { id: '18000001' } }, LIMIT], latest: { status: 200, body: { data: [theirs] } } });
    const once = publisher(alone.fetch);
    await once.publish(first);
    const err = await failure(once.publish(second));
    expect(err).not.toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('مالقيتش البوست');

    const both = meta({ publish: [{ status: 200, body: { id: '18000001' } }, LIMIT], latest: { status: 200, body: { data: [its, theirs] } } });
    const twice = publisher(both.fetch);
    await twice.publish(first);
    expect(await twice.publish(second)).toBe('https://www.instagram.com/stories/tender.egypt/18000002');
  });

  it('RV109-01 a post or story found after a refusal is not taken again for a second refused one', async () => {
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, '+0000');
    const caption = 'عملية نقل\n📅 آخر موعد';
    const feedPost = withCaptions(claimed(), { instagram: caption });
    const firstOut = { id: '17999990', permalink: 'https://www.instagram.com/p/FIRST/', caption: caption.replace(/\n/g, '\r\n'), timestamp: stamp };
    const feed = meta({ publish: BLOCKED, latest: { status: 200, body: { data: [firstOut] } } });
    const feedOnce = publisher(feed.fetch);
    expect(await feedOnce.publish(feedPost)).toBe('https://www.instagram.com/p/FIRST/');
    expect((await failure(feedOnce.publish(feedPost))).message).toContain('مالقيتش البوست');

    const asStory = (c: Claimed): Claimed => ({ ...c, target: { ...c.target, format: 'story' } });
    const first = asStory(claimed({ storyImage: imageFile('501-story.png') }));
    const second = asStory(claimed({ storyImage: imageFile('502-story.png') }));
    const out = { id: '18000001', permalink: 'https://www.instagram.com/stories/tender.egypt/18000001', timestamp: stamp };
    const stories = meta({ publish: BLOCKED, latest: { status: 200, body: { data: [out] } } });
    const once = publisher(stories.fetch);
    expect(await once.publish(first)).toBe('https://www.instagram.com/stories/tender.egypt/18000001');
    const err = await failure(once.publish(second));
    expect(err).not.toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('مالقيتش البوست');
  });

  it('FIX-20 not found at any look (only older posts, none, or the lookup refused): unknown with the container named, never NothingPublished, never sent again', async () => {
    const post = claimed();
    const caption = post.post.captions.instagram!;
    for (const answer of [latest(caption, new Date(Date.now() - 3_600_000)), NONE, { status: 400, body: { error: { message: 'nope', code: 10 } } }, timeout()]) {
      const { fetch, steps } = meta({ publish: BLOCKED, latest: answer });
      const err = await failure(publisher(fetch, [0], [0, 0, 0]).publish(post));
      expect(err, String(answer)).not.toBeInstanceOf(NothingPublished);
      expect(err.message).toContain('Application request limit reached (subcode 2207051)');
      expect(err.message).toContain('يمكن يكون اتنشر');
      expect(err.message).toContain('17890001');
      expect(err.message).not.toContain(TOKEN);
      expect(steps().filter((s) => s === 'latest')).toHaveLength(3);
      expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    }
  });

  it('RV102-01 two posts or stories that could be it since the attempt: unknown, no link guessed', async () => {
    const post = claimed();
    const caption = post.post.captions.instagram!;
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, '+0000');
    const twice = { status: 200, body: { data: [1, 2].map((n) => ({ id: `1799999${n}`, permalink: `https://www.instagram.com/p/SAME${n}/`, caption, timestamp: stamp })) } };
    const feed = meta({ publish: LIMIT, latest: twice });
    const err = await failure(publisher(feed.fetch).publish(post));
    expect(err).not.toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('أكتر من بوست');

    const storyPost = claimed({ storyImage: imageFile('501-story.png') });
    const story: Claimed = { ...storyPost, target: { ...storyPost.target, format: 'story' } };
    const two = { status: 200, body: { data: [1, 2].map((n) => ({ id: `1800000${n}`, permalink: `https://www.instagram.com/stories/tender.egypt/1800000${n}`, timestamp: stamp })) } };
    const stories = meta({ publish: LIMIT, latest: two });
    expect(await failure(publisher(stories.fetch).publish(story))).not.toBeInstanceOf(NothingPublished);
  });

  it('FIX-19 in the minute publishing: published once, saved published with its link, no retry and no alert', async () => {
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { fetch, steps } = meta({ publish: LIMIT, latest: latest(posts.get(id)!.captions.instagram!) });
    const alerts: string[] = [];
    const publishing = createPublishing({ posts, publishers: { instagram: publisher(fetch) }, log: { info: () => {}, error: () => {} }, alert: (t) => alerts.push(t), retryWaits: [0, 0] });
    await publishing.run();
    await publishing.run();
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    expect(posts.get(id)!.targets[0]).toMatchObject({ state: 'published', externalId: 'https://www.instagram.com/p/SAME/' });
    expect(alerts).toEqual([]);
  });

  it('FIX-20 in the minute publishing: a refused post not found is unknown at once, sent once, the admin told once', async () => {
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { fetch, steps } = meta({ publish: BLOCKED });
    const alerts: string[] = [];
    const publishing = createPublishing({ posts, publishers: { instagram: publisher(fetch) }, log: { info: () => {}, error: () => {} }, alert: (t) => alerts.push(t), retryWaits: [0, 0] });
    await publishing.run();
    await publishing.run();
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    expect(posts.get(id)!.targets[0]!.state).toBe('unknown');
    expect(alerts).toHaveLength(1);
  });

  it("FIX-19 Meta's error_subcode is in the refusal's message", async () => {
    const { fetch } = meta({ container: { status: 400, body: { error: { message: 'Action is blocked', code: 9, error_subcode: 2207051 } } } });
    const err = await failure(publisher(fetch).publish(claimed()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toBe('إنستجرام رفض: Action is blocked (subcode 2207051)');
  });
});

describe('PUB-03 Instagram in the minute publishing', () => {
  function approved(over: Partial<Record<Step, Answer | Answer[]>> = {}, killSwitch = false) {
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock, killSwitch });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { fetch, steps } = meta(over);
    const alerts: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { instagram: publisher(fetch) },
      log: { info: () => {}, error: () => {} },
      alert: (t) => alerts.push(t),
      retryWaits: [0, 0],
    });
    return { posts, publishing, steps, alerts, target: () => posts.get(id)!.targets[0]! };
  }

  it('APR-07: publishes with Facebook switched off, the photo uploaded unpublished to the page; sends nothing with Instagram switched off (ADR-047)', async () => {
    const facebookOff = approved();
    facebookOff.posts.setPlatformSwitch('facebook', false);
    await facebookOff.publishing.run();
    expect(facebookOff.steps()).toEqual(['limit', 'photo', 'images', 'container', 'status', 'publish', 'permalink']);
    expect(facebookOff.target().state).toBe('published');

    const instagramOff = approved();
    instagramOff.posts.setPlatformSwitch('instagram', false);
    await instagramOff.publishing.run();
    expect(instagramOff.steps()).toEqual([]);
    expect(instagramOff.target().state).toBe('approved');
  });

  it('publishes an approved post once at its time, with its link saved', async () => {
    const { publishing, steps, target } = approved();
    await publishing.run();
    await publishing.run();
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'published', externalId: 'https://www.instagram.com/p/ABC123/' });
  });

  it('sends nothing to Meta while the kill switch is on (APR-04)', async () => {
    const { publishing, steps, target } = approved({}, true);
    await publishing.run();
    expect(steps()).toEqual([]);
    expect(target().state).toBe('approved');
  });

  it('a failure before publishing is tried twice more, then failed with one alert; a lost media_publish is unknown and never sent again', async () => {
    const refused = approved({ container: { status: 400, body: { error: { message: '(#9004) The media could not be fetched', code: 9004 } } } });
    await refused.publishing.run();
    expect(refused.steps().filter((s) => s === 'container')).toHaveLength(3);
    expect(refused.target().state).toBe('failed');
    expect(refused.alerts).toHaveLength(1);

    const lost = approved({ publish: timeout() });
    await lost.publishing.run();
    await lost.publishing.run();
    expect(lost.steps().filter((s) => s === 'publish')).toHaveLength(1);
    expect(lost.target().state).toBe('unknown');
  });
});

describe('PUB-03 review batch 32', () => {
  it('RV32-01 the kill switch turned on while the container gets ready stops the post before media_publish; it is approved again and goes out once the switch is off', async () => {
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { fetch: answers, steps } = meta();
    let switchOn = true;
    const watching = (async (input: string | URL | Request, init?: RequestInit) => {
      // The admin turns the kill switch on while Instagram is still fetching the image.
      if (switchOn && String(input).includes('?fields=status_code')) posts.setKillSwitch(true);
      return answers(input, init);
    }) as typeof fetch;
    const alerts: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { instagram: publisher(watching) },
      log: { info: () => {}, error: () => {} },
      alert: (t) => alerts.push(t),
      retryWaits: [0, 0],
    });

    await publishing.run();
    expect(steps()).toEqual(['limit', 'photo', 'images', 'container', 'status']);
    expect(posts.get(id)!.targets[0]!.state).toBe('approved');
    expect(alerts).toEqual([]);

    switchOn = false;
    posts.setKillSwitch(false);
    await publishing.run();
    expect(steps().filter((s) => s === 'publish')).toHaveLength(1);
    expect(posts.get(id)!.targets[0]!).toMatchObject({ state: 'published', externalId: 'https://www.instagram.com/p/ABC123/' });
  });

  it('RV32-01 a check of the kill switch that fails sends nothing and is NothingPublished', async () => {
    const { fetch: answers, steps } = meta();
    const err = await failure(
      publisher(answers).publish(claimed(), () => {
        throw new Error('database is locked');
      }),
    );
    expect(err).toBeInstanceOf(NothingPublished);
    expect(steps()).not.toContain('publish');
  });

  it("RV32-02 a token written with JSON escapes in Meta's error is hidden too", async () => {
    // The same token with its first letter written as E, as JSON may: the raw text never holds the token.
    const escaped = `{"error":{"message":"Invalid token \\u0045${TOKEN.slice(1)}","code":100}}`;
    const { fetch: answers } = meta({ container: { status: 400, body: escaped } });
    const err = await failure(publisher(answers).publish(claimed()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toBe('إنستجرام رفض: Invalid token <token>');
  });
});

describe('EXT-01 the Instagram story (ADR-051)', () => {
  /** The story target of an Instagram post with its story image */
  function story(): Claimed {
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
    const id = posts.create(ready({ image: imageFile(), storyImage: imageFile('501-story.png'), targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    const post = posts.get(id)!;
    return { post, target: post.targets.find((t) => t.format === 'story')! };
  }

  it("takes the post's steps with its story image and a STORIES container, with no caption", async () => {
    const { sent, fetch, steps } = meta();
    expect(await publisher(fetch).publish(story())).toBe('https://www.instagram.com/p/ABC123/');
    expect(steps()).toEqual(['limit', 'photo', 'images', 'container', 'status', 'publish', 'permalink']);
    const photo = sent.find((s) => s.step === 'photo')!.init.body as FormData;
    expect(photo.get('published')).toBe('false');
    expect((photo.get('source') as File).name).toBe('501-story.png');
    const container = sent.find((s) => s.step === 'container')!.init.body as FormData;
    expect(container.get('media_type')).toBe('STORIES');
    expect(container.get('image_url')).toBe(BIG);
    expect(container.has('caption')).toBe(false);
  });

  it("goes out whatever its post's caption; without its image it publishes nothing and sends nothing", async () => {
    const { sent, fetch } = meta();
    // A caption Instagram would refuse holds back the post, not its story.
    expect(await publisher(fetch).publish(withCaptions(story(), { instagram: 'ا'.repeat(CAPTION_LIMITS.instagram.characters + 1) }))).toBe('https://www.instagram.com/p/ABC123/');
    sent.length = 0;
    const target = story();
    const none = await failure(publisher(fetch).publish({ ...target, post: { ...target.post, storyImage: null } }));
    expect(none).toBeInstanceOf(NothingPublished);
    expect(none.message).toBe('البوست ده مالوش صورة ستوري');
    expect(sent).toEqual([]);
  });

  it('a failure before media_publish is NothingPublished under the story\'s name; the kill switch stops it before media_publish', async () => {
    const failed = meta({ container: { status: 500, body: { error: { message: 'An unknown error occurred', code: 1 } } } });
    const err = await failure(publisher(failed.fetch).publish(story()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('ما اتنشرش على ستوري إنستجرام: إنستجرام رد بخطأ 500');
    expect(failed.steps()).not.toContain('publish');

    const { fetch, steps } = meta();
    const stopped = await failure(publisher(fetch).publish(story(), () => false));
    expect(stopped).toBeInstanceOf(KillSwitchOn);
    expect(steps()).not.toContain('publish');
  });
});

describe('CNT-14 the alt text on Instagram (ADR-053)', () => {
  const ALT = 'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر. مناقصات مصر';

  it("CNT-14 a post's container carries its alt text; a post without one has none", async () => {
    const withAlt = meta();
    await publisher(withAlt.fetch).publish(claimed({ altText: ALT }));
    expect((withAlt.sent.find((s) => s.step === 'container')!.init.body as FormData).get('alt_text')).toBe(ALT);

    const without = meta();
    expect(await publisher(without.fetch).publish(claimed())).toBe('https://www.instagram.com/p/ABC123/');
    expect((without.sent.find((s) => s.step === 'container')!.init.body as FormData).has('alt_text')).toBe(false);
  });

  it("CNT-14 a story's container takes none: Instagram does not take it there", async () => {
    const { sent, fetch } = meta();
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
    const id = posts.create(ready({ image: imageFile(), storyImage: imageFile('501-story.png'), altText: ALT, targets: [{ platform: 'instagram', at: '2026-11-27T10:00' }] }));
    const post = posts.get(id)!;
    await publisher(fetch).publish({ post, target: post.targets.find((t) => t.format === 'story')! });
    const container = sent.find((s) => s.step === 'container')!.init.body as FormData;
    expect(container.get('media_type')).toBe('STORIES');
    expect(container.has('alt_text')).toBe(false);
  });
});

describe('APR-15 deleting an Instagram post (ADR-082)', () => {
  /** A fetch that answers Meta by the end of each address; any other address is a failed test */
  function answers(by: Record<string, { status: number; body: unknown }>) {
    const sent: { url: string; init: RequestInit }[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      sent.push({ url, init: init ?? {} });
      const key = Object.keys(by).find((k) => url.endsWith(k));
      if (!key) throw new Error(`unexpected request ${url}`);
      const answer = by[key]!;
      return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status });
    }) as typeof fetch;
    return { sent, fetch: fake };
  }
  const DELETED = { status: 200, body: { success: true } };
  const LATEST = { status: 200, body: { data: [{ id: '17990001', permalink: 'https://www.instagram.com/p/OLD/' }, { id: '17990002', permalink: 'https://www.instagram.com/p/ABC123/' }] } };

  it('deletes a post by the media ID in the link its publish gave when Meta gave no permalink', async () => {
    const { sent, fetch } = answers({ '/17999999': DELETED });
    expect(await publisher(fetch).remove!({ link: 'https://www.instagram.com/?media=17999999', format: 'feed' })).toBe(true);
    expect(sent.map((s) => `${s.init.method} ${s.url}`)).toEqual(['DELETE https://graph.facebook.com/v26.0/17999999']);
    expect(sent[0]!.init.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
  });

  it("finds a post's ID by its permalink among the account's latest posts, and a story's among its stories", async () => {
    const post = answers({ '/media?fields=id,permalink&limit=50': LATEST, '/17990002': DELETED });
    expect(await publisher(post.fetch).remove!({ link: 'https://www.instagram.com/p/ABC123/', format: 'feed' })).toBe(true);
    expect(post.sent.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      `GET https://graph.facebook.com/v26.0/${ACCOUNT}/media?fields=id,permalink&limit=50`,
      'DELETE https://graph.facebook.com/v26.0/17990002',
    ]);
    const story = answers({ '/stories?fields=id,permalink&limit=50': { status: 200, body: { data: [{ id: '17990003', permalink: 'https://www.instagram.com/stories/tenderegypt/17990003/' }] } }, '/17990003': DELETED });
    expect(await publisher(story.fetch).remove!({ link: 'https://www.instagram.com/stories/tenderegypt/17990003/', format: 'story' })).toBe(true);
    expect(story.sent.map((s) => s.url)).toEqual([`https://graph.facebook.com/v26.0/${ACCOUNT}/stories?fields=id,permalink&limit=50`, 'https://graph.facebook.com/v26.0/17990003']);
  });

  it('leaves a post not among the latest to the admin to delete by hand', async () => {
    const { sent, fetch } = answers({ '/media?fields=id,permalink&limit=50': LATEST });
    expect(await publisher(fetch).remove!({ link: 'https://www.instagram.com/p/GONE/', format: 'feed' })).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('says in Arabic why Meta refused the lookup or the delete, never naming the token', async () => {
    const lookup = answers({ '/media?fields=id,permalink&limit=50': { status: 400, body: { error: { message: `(#10) Application does not have permission ${TOKEN}`, code: 10 } } } });
    expect((await failure(publisher(lookup.fetch).remove!({ link: 'https://www.instagram.com/p/ABC123/', format: 'feed' }))).message).toBe('إنستجرام رفض: (#10) Application does not have permission <token>');
    const remove = answers({ '/17999999': { status: 400, body: { error: { message: '(#200) Permissions error', code: 200 } } } });
    expect((await failure(publisher(remove.fetch).remove!({ link: 'https://www.instagram.com/?media=17999999', format: 'feed' }))).message).toBe('إنستجرام رفض: (#200) Permissions error');
  });
});
