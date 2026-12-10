import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Claimed, createPosts } from '../src/engine/posts/posts.ts';
import { createFacebookPublisher, FACEBOOK_GRAPH_VERSION } from '../src/engine/publish/facebook.ts';
import { createPublishing, KillSwitchOn, NothingPublished, TooLate } from '../src/engine/publish/publisher.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

/** Made up for the tests: the shape of a page token, not a real one */
const TOKEN = `EAAG${'x'.repeat(60)}`;
const PAGE = '102938475610293';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function imageFile(name = '501.png'): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-facebook-'));
  dirs.push(dir);
  const file = path.join(dir, name);
  writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  return file;
}

interface Sent {
  url: string;
  init: RequestInit;
}

/** A fetch that answers for Meta with `answer` (a status and a body, or an error it throws) and keeps each request */
function meta(answer: { status: number; body: unknown } | Error = { status: 200, body: { id: '555', post_id: `${PAGE}_777` } }) {
  const sent: Sent[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), init: init ?? {} });
    if (answer instanceof Error) throw answer;
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status });
  }) as typeof fetch;
  return { sent, fetch: fake };
}

/** The Facebook target of an approved post with an image, as a run would claim it */
function claimed(over: Parameters<typeof ready>[0] = {}): Claimed {
  const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const id = posts.create(ready({ image: imageFile(), ...over }));
  const post = posts.get(id)!;
  return { post, target: post.targets.find((t) => t.platform === 'facebook')! };
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('it did not fail');
}

describe('PUB-02 the Facebook page publisher', () => {
  it('uploads the image to the page as a published photo with its Facebook caption, the token in the body only, and gives back the post link', async () => {
    const { sent, fetch } = meta();
    const publisher = createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: FACEBOOK_GRAPH_VERSION, fetch });
    const target = claimed();

    expect(await publisher.publish(target)).toBe(`https://www.facebook.com/${PAGE}_777`);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`https://graph.facebook.com/v26.0/${PAGE}/photos`);
    expect(sent[0]!.url).not.toContain(TOKEN);
    expect(sent[0]!.init.method).toBe('POST');
    expect(sent[0]!.init.signal).toBeInstanceOf(AbortSignal);
    const form = sent[0]!.init.body as FormData;
    expect(form.get('message')).toBe('كابشن فيسبوك');
    // ADR-015: published now, never scheduled inside Facebook.
    expect(form.get('published')).toBe('true');
    expect(form.has('scheduled_publish_time')).toBe(false);
    expect(form.get('access_token')).toBe(TOKEN);
    const source = form.get('source') as File;
    expect(source.name).toBe('501.png');
    expect(source.type).toBe('image/png');
    expect(Buffer.from(await source.arrayBuffer())).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    expect(publisher.browser).toBeUndefined();
  });

  it("takes the photo's ID as the link when Meta gives no post ID", async () => {
    const { fetch } = meta({ status: 200, body: { id: '555' } });
    expect(await createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed())).toBe('https://www.facebook.com/555');
  });

  it('publishes nothing for a post with no image or an image that cannot be read, and sends nothing', async () => {
    const { sent, fetch } = meta();
    const publisher = createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch });
    const none = claimed();
    expect(await failure(publisher.publish({ ...none, post: { ...none.post, image: '' } }))).toBeInstanceOf(NothingPublished);
    const missing = await failure(publisher.publish({ ...none, post: { ...none.post, image: path.join(tmpdir(), 'no-such-image.png') } }));
    expect(missing).toBeInstanceOf(NothingPublished);
    expect(missing.message).toContain('صورة البوست مش موجودة');
    expect(sent).toEqual([]);
  });

  it('FIX-01 publishes a caption of 63,206 characters, and nothing for one longer, sending nothing', async () => {
    const { sent, fetch } = meta();
    const publisher = createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch });
    const target = claimed();
    // A caption saved before FIX-01 could be longer than the platform takes.
    const caption = (n: number): Claimed => ({ ...target, post: { ...target.post, captions: { ...target.post.captions, facebook: 'ا'.repeat(n) } } });
    const long = await failure(publisher.publish(caption(63_207)));
    expect(long).toBeInstanceOf(NothingPublished);
    expect(long.message).toBe('الكابشن 63207 حرف، وفيسبوك بياخد 63206 بس: قصّره');
    expect(sent).toEqual([]);
    await publisher.publish(caption(63_206));
    expect(sent).toHaveLength(1);
  });

  it("a 4xx answer with Meta's error is NothingPublished with its message, the token hidden", async () => {
    const { fetch } = meta({ status: 400, body: { error: { message: `(#200) Permissions error for ${TOKEN}`, type: 'OAuthException', code: 200 } } });
    const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toBe('فيسبوك رفض: (#200) Permissions error for <token>');
  });

  it('an expired or revoked page token says to make a new one', async () => {
    const { fetch } = meta({ status: 400, body: { error: { message: 'Error validating access token: Session has expired', type: 'OAuthException', code: 190 } } });
    const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('FACEBOOK_PAGE_TOKEN');
    expect(err.message).toContain('Session has expired');
  });

  it('a 5xx answer, a 4xx with no error, a success with no ID, a timeout and a lost answer may have gone out: not NothingPublished, token hidden', async () => {
    const answers = [
      { status: 500, body: { error: { message: 'An unknown error occurred', code: 1 } } },
      { status: 503, body: 'Service Unavailable' },
      { status: 404, body: '<html>Not found</html>' },
      { status: 200, body: { success: true } },
      Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }),
      Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(`socket hang up ${TOKEN}`), { code: 'ECONNRESET' }) }),
    ];
    for (const answer of answers) {
      const { fetch } = meta(answer);
      const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
      expect(err, JSON.stringify(answer)).not.toBeInstanceOf(NothingPublished);
      expect(err.message).not.toContain(TOKEN);
    }
  });

  it('a connection that never reached Meta is NothingPublished', async () => {
    for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']) {
      const { fetch } = meta(Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) }));
      const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
      expect(err, code).toBeInstanceOf(NothingPublished);
      expect(err.message).toBe(`فيسبوك مش بيرد (${code})`);
    }
  });
});

describe('PUB-02 Facebook in the minute publishing', () => {
  function approved(answer?: Parameters<typeof meta>[0], killSwitch = false) {
    const db = postsDb();
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, killSwitch });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { sent, fetch } = meta(answer);
    const alerts: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { facebook: createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }) },
      log: { info: () => {}, error: () => {} },
      alert: (t) => alerts.push(t),
      retryWaits: [0, 0],
    });
    return { publishing, sent, alerts, target: () => posts.get(id)!.targets[0]! };
  }

  it('publishes an approved post at its time once, with its link saved', async () => {
    const { publishing, sent, target } = approved();
    await publishing.run();
    await publishing.run();
    expect(sent).toHaveLength(1);
    expect(target()).toMatchObject({ state: 'published', externalId: `https://www.facebook.com/${PAGE}_777` });
  });

  it('sends nothing to Facebook while the kill switch is on (APR-04)', async () => {
    const { publishing, sent, target } = approved(undefined, true);
    await publishing.run();
    expect(sent).toEqual([]);
    expect(target().state).toBe('approved');
  });

  it('a refusal is tried twice more, then failed with one alert; a 5xx is unknown at once and never sent again (ADR-016, ADR-033)', async () => {
    const refused = approved({ status: 400, body: { error: { message: '(#368) temporarily blocked', code: 368 } } });
    await refused.publishing.run();
    expect(refused.sent).toHaveLength(3);
    expect(refused.target()).toMatchObject({ state: 'failed', lastError: 'فيسبوك رفض: (#368) temporarily blocked' });
    expect(refused.alerts).toHaveLength(1);

    const lost = approved({ status: 502, body: 'Bad Gateway' });
    await lost.publishing.run();
    await lost.publishing.run();
    expect(lost.sent).toHaveLength(1);
    expect(lost.target().state).toBe('unknown');
  });
});

describe('PUB-02 review batch 31', () => {
  /** Meta answers with `status`, then the body cannot be read: the connection drops with `code` */
  const cutOff = (status: number, code: string) => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      return {
        ok: status < 300,
        status,
        text: async () => {
          throw Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error(code), { code }) });
        },
      } as unknown as Response;
    }) as typeof fetch;
    return { fetch: fake, calls: () => calls };
  };

  it('RV31-01 an answer whose body is cut off may have gone out, even with a never-sent code, and is not retried', async () => {
    for (const status of [200, 400]) {
      const { fetch } = cutOff(status, 'EHOSTUNREACH');
      const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
      expect(err, String(status)).not.toBeInstanceOf(NothingPublished);
      expect(err.message).toContain('اتقطع');
    }

    const db = postsDb();
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ image: imageFile(), targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const { fetch, calls } = cutOff(200, 'ECONNREFUSED');
    const publishing = createPublishing({
      posts,
      publishers: { facebook: createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }) },
      log: { info: () => {}, error: () => {} },
      alert: () => {},
      retryWaits: [0, 0],
    });
    await publishing.run();
    await publishing.run();
    expect(calls()).toBe(1);
    expect(posts.get(id)!.targets[0]!.state).toBe('unknown');
  });

  it('RV31-04 a token across the cut of a long answer leaves no part of it in the message', async () => {
    for (const status of [200, 500]) {
      const { fetch } = meta({ status, body: `${'-'.repeat(190)}${TOKEN}${'-'.repeat(50)}` });
      const err = await failure(createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch }).publish(claimed()));
      expect(err.message, String(status)).not.toContain('EAAG');
      expect(err.message).toContain('<token>');
    }
  });
});

describe('EXT-01 the Facebook page story (ADR-051)', () => {
  type Step = 'photo' | 'story' | 'stories';
  type Answer = { status: number; body: unknown } | Error;
  const OK: Record<Step, Answer> = {
    photo: { status: 200, body: { id: '555' } },
    story: { status: 200, body: { success: true, post_id: '888' } },
    stories: {
      status: 200,
      body: { data: [{ post_id: '111', url: 'https://www.facebook.com/stories/x/111' }, { post_id: '888', media_id: '555', url: `https://www.facebook.com/stories/${PAGE}/888` }] },
    },
  };
  function stepOf(url: string): Step {
    if (url.endsWith(`/${PAGE}/photos`)) return 'photo';
    if (url.endsWith(`/${PAGE}/photo_stories`)) return 'story';
    if (url.includes(`/${PAGE}/stories?`)) return 'stories';
    throw new Error(`unexpected request ${url}`);
  }
  /** A fetch that answers for Meta step by step, OK unless given, and keeps each request */
  function stories(over: Partial<Record<Step, Answer>> = {}) {
    const sent: { step: Step; url: string; init: RequestInit }[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const step = stepOf(url);
      sent.push({ step, url, init: init ?? {} });
      const answer = over[step] ?? OK[step];
      if (answer instanceof Error) throw answer;
      return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status });
    }) as typeof fetch;
    return { sent, fetch: fake, steps: () => sent.map((s) => s.step) };
  }
  const publisher = (answers: typeof fetch) => createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch: answers });
  /** The story target of a Facebook post with its story image */
  function story(): Claimed {
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
    const id = posts.create(ready({ image: imageFile(), storyImage: imageFile('501-story.png'), targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    const post = posts.get(id)!;
    return { post, target: post.targets.find((t) => t.format === 'story')! };
  }
  const timeout = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

  it("uploads the story image as an unpublished photo with no caption, makes it the page's story, and gives back the story's link", async () => {
    const { sent, fetch, steps } = stories();
    const target = story();
    // The post's caption is not the story's: one Facebook would refuse holds back the post only.
    const long = { ...target, post: { ...target.post, captions: { facebook: 'ا'.repeat(63_207) } } };
    expect(await publisher(fetch).publish(long)).toBe(`https://www.facebook.com/stories/${PAGE}/888`);
    expect(steps()).toEqual(['photo', 'story', 'stories']);
    for (const s of sent) expect(s.url).not.toContain(TOKEN);
    const photo = sent[0]!.init.body as FormData;
    expect(photo.get('published')).toBe('false');
    expect(photo.has('message')).toBe(false);
    expect((photo.get('source') as File).name).toBe('501-story.png');
    const made = sent[1]!.init.body as FormData;
    expect(made.get('photo_id')).toBe('555');
    expect(made.get('access_token')).toBe(TOKEN);
    expect(sent[2]!.init.method).toBe('GET');
  });

  it('is out once Meta says so: when its link cannot be read, its post ID stands in', async () => {
    for (const answer of [
      { status: 500, body: 'oops' },
      timeout(),
      { status: 200, body: { data: [] } },
      { status: 200, body: { data: [{ post_id: '888', url: 'http://not-https.example/x' }] } },
    ]) {
      const { fetch } = stories({ stories: answer });
      expect(await publisher(fetch).publish(story()), JSON.stringify(answer)).toBe('https://www.facebook.com/888');
    }
  });

  it('nothing is public before photo_stories: a failed upload, no story image or the kill switch publish nothing and never make the story', async () => {
    for (const answer of [
      { status: 400, body: { error: { message: `(#324) Requires upload file ${TOKEN}`, code: 324 } } },
      { status: 503, body: 'Service Unavailable' },
      timeout(),
      { status: 200, body: { success: true } },
    ]) {
      const { fetch, steps } = stories({ photo: answer });
      const err = await failure(publisher(fetch).publish(story()));
      expect(err, JSON.stringify(answer)).toBeInstanceOf(NothingPublished);
      expect(err.message).not.toContain(TOKEN);
      expect(steps()).toEqual(['photo']);
    }
    const lost = await failure(publisher(stories({ photo: { status: 503, body: 'Service Unavailable' } }).fetch).publish(story()));
    expect(lost.message).toContain('ما اتنشرش على ستوري فيسبوك: فيسبوك رد بخطأ 503');

    const { fetch, steps } = stories();
    const target = story();
    const none = await failure(publisher(fetch).publish({ ...target, post: { ...target.post, storyImage: null } }));
    expect(none).toBeInstanceOf(NothingPublished);
    expect(none.message).toBe('البوست ده مالوش صورة ستوري');
    expect(steps()).toEqual([]);
    expect(await failure(publisher(fetch).publish(story(), () => false))).toBeInstanceOf(KillSwitchOn);
    expect(steps()).toEqual(['photo']);
    // RV58-02: its time ran out while the image went up.
    const late = await failure(publisher(fetch).publish(story(), () => 'late'));
    expect(late).toBeInstanceOf(TooLate);
    expect(late).toBeInstanceOf(NothingPublished);
    expect(steps()).toEqual(['photo', 'photo']);
  });

  it("photo_stories: Meta's refusal is NothingPublished; a 5xx, a timeout or a success without the story's ID may have gone out", async () => {
    const refused = stories({ story: { status: 400, body: { error: { message: '(#200) Permissions error', code: 200 } } } });
    const err = await failure(publisher(refused.fetch).publish(story()));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toBe('فيسبوك رفض: (#200) Permissions error');
    for (const answer of [
      { status: 500, body: { error: { message: 'An unknown error occurred', code: 1 } } },
      { status: 502, body: 'Bad Gateway' },
      timeout(),
      { status: 200, body: { success: true } },
      { status: 200, body: { post_id: '888' } },
    ]) {
      const { fetch, steps } = stories({ story: answer });
      const lost = await failure(publisher(fetch).publish(story()));
      expect(lost, JSON.stringify(answer)).not.toBeInstanceOf(NothingPublished);
      expect(lost.message).not.toContain(TOKEN);
      expect(steps()).toEqual(['photo', 'story']);
    }
  });

  describe('in the minute publishing', () => {
    /** `during` runs as each request is sent, as the clock goes on while Meta answers */
    function approved(over: Partial<Record<Step, Answer>> = {}, during?: (step: Step, setClock: (local: string) => void) => void, endsAt?: string) {
      let clock = new Date('2026-11-27T08:00');
      const setClock = (local: string) => (clock = new Date(local));
      const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => clock });
      const id = posts.create(ready({ image: imageFile(), storyImage: imageFile('501-story.png'), targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }], ...(endsAt ? { endsAt } : {}) }));
      posts.approve(id, 1, 'board', 'admin');
      const answers = stories(over);
      const steps = answers.steps;
      const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        during?.(stepOf(String(input)), setClock);
        return answers.fetch(input, init);
      }) as typeof globalThis.fetch;
      const alerts: string[] = [];
      const publishing = createPublishing({ posts, publishers: { facebook: publisher(fetch) }, log: { info: () => {}, error: () => {} }, alert: (t) => alerts.push(t), retryWaits: [0, 0] });
      const targets = () => posts.get(id)!.targets.map((t) => [t.format, t.state, t.externalId]);
      return { publishing, steps, alerts, targets, setClock };
    }

    it("RV58-02 is not made public once its missed hour or its post's end passed while its image went up; failed, with no retry", async () => {
      // Claimed at 11:01, an hour after its time: the upload ends at 11:02.
      const missed = approved({}, (step, setClock) => step === 'photo' && setClock('2026-11-27T11:02'));
      missed.setClock('2026-11-27T11:01');
      await missed.publishing.run();
      await missed.publishing.run();
      expect(missed.steps()).toEqual(['photo']);
      // Its post, missed, was never claimed.
      expect(missed.targets()).toEqual([
        ['feed', 'approved', null],
        ['story', 'failed', null],
      ]);
      expect(missed.alerts.filter((a) => a.includes('على ستوري فيسبوك (ميعاده 2026-11-27 10:01) ماتنشرش: ما اتنشرش: وقته خلص وهو بيتجهز'))).toHaveLength(1);

      // Its post goes out at 10:00; the story's upload, from 10:01, ends past the post's end.
      let storyTurn = false;
      const ended = approved({}, (step, setClock) => storyTurn && step === 'photo' && setClock('2026-11-27T10:03'), '2026-11-27T10:02');
      ended.setClock('2026-11-27T10:00');
      await ended.publishing.run();
      storyTurn = true;
      ended.setClock('2026-11-27T10:01');
      await ended.publishing.run();
      await ended.publishing.run();
      expect(ended.steps()).toEqual(['photo', 'photo']);
      expect(ended.targets()).toEqual([
        ['feed', 'published', 'https://www.facebook.com/555'],
        ['story', 'failed', null],
      ]);
    });

    it('goes out a minute after its post, once, with its link saved', async () => {
      const { publishing, steps, targets, setClock } = approved();
      setClock('2026-11-27T10:00');
      await publishing.run();
      expect(steps()).toEqual(['photo']);
      setClock('2026-11-27T10:01');
      await publishing.run();
      await publishing.run();
      expect(steps()).toEqual(['photo', 'photo', 'story', 'stories']);
      expect(targets()).toEqual([
        ['feed', 'published', 'https://www.facebook.com/555'],
        ['story', 'published', `https://www.facebook.com/stories/${PAGE}/888`],
      ]);
    });

    it('a story lost on photo_stories is unknown, never sent again, and its alert names the story', async () => {
      const { publishing, steps, alerts, targets, setClock } = approved({ story: { status: 502, body: 'Bad Gateway' } });
      setClock('2026-11-27T10:01');
      await publishing.run();
      await publishing.run();
      expect(steps()).toEqual(['photo', 'photo', 'story']);
      expect(targets()).toEqual([
        ['feed', 'published', 'https://www.facebook.com/555'],
        ['story', 'unknown', null],
      ]);
      expect(alerts.filter((a) => a.includes('على ستوري فيسبوك (ميعاده 2026-11-27 10:01) مش معروف اتنشر ولا لأ'))).toHaveLength(1);
    });
  });
});

describe('CNT-14 the alt text on Facebook (ADR-053)', () => {
  const ALT = 'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر. مناقصات مصر';
  const publisher = (answers: typeof fetch) => createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: 'v26.0', fetch: answers });

  it("CNT-14 sends the post's alt text with its photo, and none for a post without one", async () => {
    const withAlt = meta();
    await publisher(withAlt.fetch).publish(claimed({ altText: ALT }));
    expect((withAlt.sent[0]!.init.body as FormData).get('alt_text_custom')).toBe(ALT);

    const without = meta();
    expect(await publisher(without.fetch).publish(claimed())).toBe(`https://www.facebook.com/${PAGE}_777`);
    expect((without.sent[0]!.init.body as FormData).has('alt_text_custom')).toBe(false);
  });

  it("CNT-14 sends it with the story's photo too", async () => {
    const sent: FormData[] = [];
    const answers = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.body instanceof FormData) sent.push(init.body);
      if (url.endsWith('/photos')) return new Response(JSON.stringify({ id: '555' }));
      if (url.endsWith('/photo_stories')) return new Response(JSON.stringify({ success: true, post_id: '888' }));
      return new Response(JSON.stringify({ data: [] }));
    }) as typeof fetch;
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
    const id = posts.create(ready({ image: imageFile(), storyImage: imageFile('501-story.png'), altText: ALT, targets: [{ platform: 'facebook', at: '2026-11-27T10:00' }] }));
    const post = posts.get(id)!;
    await publisher(answers).publish({ post, target: post.targets.find((t) => t.format === 'story')! });
    expect(sent[0]!.get('published')).toBe('false');
    expect(sent[0]!.get('alt_text_custom')).toBe(ALT);
  });
});

describe('APR-15 deleting a Facebook post (ADR-082)', () => {
  const publisher = (fetch: typeof globalThis.fetch) => createFacebookPublisher({ pageId: PAGE, token: TOKEN, version: FACEBOOK_GRAPH_VERSION, fetch });

  it('deletes a page post by the link its publish gave, the token in a header only', async () => {
    const { sent, fetch } = meta({ status: 200, body: { success: true } });
    expect(await publisher(fetch).remove!({ link: `https://www.facebook.com/${PAGE}_777`, format: 'feed' })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`https://graph.facebook.com/v26.0/${PAGE}_777`);
    expect(sent[0]!.init.method).toBe('DELETE');
    expect(sent[0]!.init.headers).toEqual({ Authorization: `Bearer ${TOKEN}` });
    expect(sent[0]!.init.body).toBeUndefined();
  });

  it('leaves a story, or a link of another shape, to the admin to delete by hand', async () => {
    const { sent, fetch } = meta();
    expect(await publisher(fetch).remove!({ link: `https://www.facebook.com/${PAGE}_777`, format: 'story' })).toBe(false);
    expect(await publisher(fetch).remove!({ link: `https://www.facebook.com/stories/${PAGE}/1`, format: 'feed' })).toBe(false);
    expect(await publisher(fetch).remove!({ link: `https://evil.example/${PAGE}_777`, format: 'feed' })).toBe(false);
    expect(sent).toEqual([]);
  });

  it("says in Arabic why Meta refused or failed, never naming the token", async () => {
    const refused = await failure(publisher(meta({ status: 400, body: { error: { message: `(#100) Object does not exist ${TOKEN}`, code: 100 } } }).fetch).remove!({ link: `https://www.facebook.com/${PAGE}_777`, format: 'feed' }));
    expect(refused.message).toBe('فيسبوك رفض: (#100) Object does not exist <token>');
    const no = await failure(publisher(meta({ status: 200, body: { success: false } }).fetch).remove!({ link: `https://www.facebook.com/${PAGE}_777`, format: 'feed' }));
    expect(no.message).toBe('فيسبوك رد بخطأ 200: {"success":false}');
    const down = await failure(publisher(meta({ status: 503, body: 'Service Unavailable' }).fetch).remove!({ link: `https://www.facebook.com/${PAGE}_777`, format: 'feed' }));
    expect(down.message).toBe('فيسبوك رد بخطأ 503: Service Unavailable');
  });
});
