import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { InputFile } from 'grammy';
import { afterEach, describe, expect, it } from 'vitest';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Outcome } from '../src/engine/posts/posts.ts';
import { createPublishing, MayHavePublished, NothingPublished, type Publisher } from '../src/engine/publish/publisher.ts';
import { CAPTION_LIMITS } from '../src/engine/caption-limits.ts';
import { createTelegramPublisher } from '../src/engine/publish/telegram.ts';
import { postsDb, ready, TEST_KINDS, withCaptions } from './fixtures/posts.ts';
import { TOKEN } from './fixtures/telegram.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function imageFile(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-publish-'));
  dirs.push(dir);
  const file = path.join(dir, '501.png');
  writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return file;
}

/** A post for 10:00 on Telegram and Facebook, approved at 08:00; the clock then moves to `at`. No retries unless given their waits */
function approved(at = '2026-11-27T10:00', publishers?: (sent: string[]) => Partial<Record<Platform, Publisher>>, retryWaits: readonly number[] = []) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const id = posts.create(ready());
  posts.approve(id, 1, 'board', 'admin');
  clock = new Date(at);
  const sent: string[] = [];
  const alerts: string[] = [];
  const logs: string[] = [];
  const given = publishers?.(sent) ?? {
    telegram: {
      publish: async ({ post, target }) => {
        sent.push(`${post.id} ${target.platform}`);
        return `https://t.me/tenders/${700 + sent.length}`;
      },
    },
  };
  const publishing = createPublishing({ posts, publishers: given, log: { info: (m) => logs.push(m), error: (m) => logs.push(m) }, alert: (t) => alerts.push(t), retryWaits });
  const target = (platform: Platform) => posts.get(id)!.targets.find((t) => t.platform === platform)!;
  return { db, posts, id, publishing, sent, alerts, logs, target, setClock: (to: string) => (clock = new Date(to)) };
}

describe('PUB-01 the minute publishing', () => {
  it('sends an approved target once at its time, saves its link at once, and never sends it again', async () => {
    const { db, publishing, sent, target, alerts } = approved();
    await publishing.run();
    await publishing.run();
    expect(sent).toEqual(['1 telegram']);
    expect(target('telegram')).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/701', lastError: null });
    expect(alerts).toEqual([]);
    const events = db.prepare("SELECT action, detail FROM events WHERE target_id = ? AND action IN ('publishing', 'published') ORDER BY id").all(target('telegram').id);
    expect(events).toEqual([
      { action: 'publishing', detail: '{"revision":1}' },
      { action: 'published', detail: '{"link":"https://t.me/tenders/701"}' },
    ]);
  });

  it('sends nothing before its time, nothing while the kill switch is on, and leaves a platform with no publisher approved', async () => {
    const { posts, publishing, sent, target, setClock } = approved('2026-11-27T09:59');
    await publishing.run();
    expect(sent).toEqual([]);
    setClock('2026-11-27T10:00');
    posts.setKillSwitch(true);
    await publishing.run();
    expect(sent).toEqual([]);
    posts.setKillSwitch(false);
    await publishing.run();
    expect(sent).toEqual(['1 telegram']);
    expect(target('facebook').state).toBe('approved');
  });

  it("marks a target the platform refused failed, with the reason on the board, tells the admin, and does not send it again (ADR-016)", async () => {
    const { publishing, sent, target, alerts } = approved('2026-11-27T10:00', (sent) => ({
      telegram: {
        publish: async () => {
          sent.push('try');
          throw new NothingPublished('تليجرام رفض: Bad Request: chat not found');
        },
      },
    }));
    await publishing.run();
    await publishing.run();
    expect(sent).toEqual(['try']);
    expect(target('telegram')).toMatchObject({ state: 'failed', lastError: 'تليجرام رفض: Bad Request: chat not found', externalId: null });
    expect(alerts).toEqual(['البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتنشرش: تليجرام رفض: Bad Request: chat not found. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني']);
  });

  it('marks a target that may have gone out unknown, tells the admin to look, and never sends it by itself (ADR-016)', async () => {
    const { publishing, sent, target, alerts } = approved('2026-11-27T10:00', (sent) => ({
      telegram: {
        publish: async () => {
          sent.push('try');
          throw new Error('Request timed out after 120 seconds');
        },
      },
    }));
    await publishing.run();
    await publishing.run();
    expect(sent).toEqual(['try']);
    expect(target('telegram')).toMatchObject({ state: 'unknown', lastError: 'Request timed out after 120 seconds' });
    expect(alerts).toEqual([
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) مش معروف اتنشر ولا لأ (Request timed out after 120 seconds): بص على تليجرام، ولو لقيته سجّل لينكه في البورد. مش هيتبعت تاني لوحده',
    ]);
  });

  it('keeps an answer the database could not take, tells the admin with the link, and saves it at the next run without sending again (RV29-01)', async () => {
    const { posts, publishing, sent, target, alerts } = approved();
    const settle = posts.settle;
    let busy = true;
    posts.settle = ((id: number, outcome: Outcome) => {
      if (busy) throw new Error('database is locked');
      settle(id, outcome);
    }) as typeof settle;
    await publishing.run();
    expect(target('telegram').state).toBe('publishing');
    expect(alerts).toEqual([
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) اتنشر (https://t.me/tenders/701)، بس النتيجة ماتسجلتش في قاعدة البيانات (database is locked). هتتسجل تاني لوحدها، ومش هيتبعت تاني',
    ]);
    await publishing.run();
    expect(alerts).toHaveLength(1);
    busy = false;
    await publishing.run();
    expect(sent).toEqual(['1 telegram']);
    expect(target('telegram')).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/701' });
  });

  it('logs the answer at the revision that was sent, though the post changed while the platform answered (RV29-02)', async () => {
    let posts: ReturnType<typeof createPosts>;
    const { db, publishing, target, ...rest } = approved('2026-11-27T10:00', () => ({
      telegram: {
        publish: async ({ post }) => {
          posts.setTime(post.id, 1, 'facebook', '2026-11-27T20:00', 'board');
          return 'https://t.me/tenders/5';
        },
      },
    }));
    posts = rest.posts;
    await publishing.run();
    expect(posts.get(1)!.revision).toBe(2);
    expect(db.prepare("SELECT revision FROM events WHERE action = 'published'").get()).toEqual({ revision: 1 });
    expect(target('telegram').state).toBe('published');
  });

  it('settles only a target its publisher claimed', () => {
    const { posts, target } = approved();
    expect(() => posts.settle(target('telegram').id, { state: 'published', link: 'https://t.me/x/1' })).toThrow('is not publishing');
    expect(target('telegram').state).toBe('approved');
  });

  it('an archive post goes out at once once approved, not at a set time (CNT-08)', async () => {
    const db = postsDb();
    const clock = new Date('2026-11-27T13:07');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ kind: 'archive', endsAt: '2026-11-27T23:59', targets: [{ platform: 'telegram', at: '2026-11-27T13:05' }] }));
    const sent: number[] = [];
    const publishing = createPublishing({
      posts,
      publishers: { telegram: { publish: async ({ post }) => (sent.push(post.id), 'https://t.me/tenders/9') } },
      log: { info: () => {}, error: () => {} },
      alert: () => {},
    });
    await publishing.run();
    expect(sent).toEqual([]);
    posts.approve(id, 1, 'board', 'admin');
    await publishing.run();
    expect(sent).toEqual([id]);
  });
});

/** The channel's publisher on a fake Telegram: every call recorded and answered as `answer` says */
function telegram(options: { channel?: string; answer?: (method: string) => unknown } = {}) {
  const publisher = createTelegramPublisher({ token: TOKEN, channel: options.channel ?? '@tenders_test' });
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  publisher.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const answer = options.answer?.(method);
    if (answer !== undefined) return answer as never;
    return { ok: true, result: { message_id: 42, date: 0, chat: { id: -1001234567890, type: 'channel', title: 'Test', username: 'tenders_test' } } } as never;
  });
  const claimed = (over: Parameters<typeof ready>[0] = {}) => {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
    return { post: posts.get(posts.create(ready(over)))!, target: posts.get(1)!.targets[0]! };
  };
  return { publisher, calls, claimed };
}

describe('PUB-01 the Telegram channel publisher', () => {
  it('sends a post with an image with sendPhoto and its Telegram caption, to the channel, and gives the message link', async () => {
    const { publisher, calls, claimed } = telegram();
    const image = imageFile();
    const link = await publisher.publish(claimed({ image, captions: { telegram: 'كابشن تليجرام', facebook: 'كابشن فيسبوك' } }));
    expect(link).toBe('https://t.me/tenders_test/42');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('sendPhoto');
    expect(calls[0]!.payload).toMatchObject({ chat_id: '@tenders_test', caption: 'كابشن تليجرام' });
    expect(calls[0]!.payload.photo).toBeInstanceOf(InputFile);
  });

  it('sends a post with no image (the digest) as a text message with no link preview', async () => {
    const { publisher, calls, claimed } = telegram();
    await publisher.publish(claimed({ image: '', captions: { telegram: 'مناقصات النهارده' }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }));
    expect(calls.map((c) => c.method)).toEqual(['sendMessage']);
    expect(calls[0]!.payload).toMatchObject({ chat_id: '@tenders_test', text: 'مناقصات النهارده', link_preview_options: { is_disabled: true } });
  });

  it("gives a private channel's link from its ID", async () => {
    const { publisher, claimed } = telegram({
      channel: '-1001234567890',
      answer: () => ({ ok: true, result: { message_id: 7, date: 0, chat: { id: -1001234567890, type: 'channel', title: 'Private' } } }),
    });
    expect(await publisher.publish(claimed({ image: imageFile() }))).toBe('https://t.me/c/1234567890/7');
  });

  it('sends nothing for a caption over the limit or an image it cannot read: nothing published', async () => {
    const { publisher, calls, claimed } = telegram();
    const long = withCaptions(claimed({ image: imageFile() }), { telegram: 'ا'.repeat(1025) });
    await expect(publisher.publish(long)).rejects.toThrow(new NothingPublished('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره'));
    await expect(publisher.publish(claimed({ image: 'C:/nowhere/1.png' }))).rejects.toBeInstanceOf(NothingPublished);
    expect(calls).toEqual([]);
  });

  it('sends a text message of 4096 characters and refuses one longer, with no call (RV29-05)', async () => {
    const { publisher, calls, claimed } = telegram();
    const text = (n: number) => withCaptions(claimed({ image: '', captions: { telegram: 'x' }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }), { telegram: 'ا'.repeat(n) });
    const TELEGRAM_TEXT_LIMIT = CAPTION_LIMITS.telegram.withoutImage!;
    await publisher.publish(text(TELEGRAM_TEXT_LIMIT));
    expect(calls.map((c) => c.method)).toEqual(['sendMessage']);
    await expect(publisher.publish(text(TELEGRAM_TEXT_LIMIT + 1))).rejects.toThrow(new NothingPublished(`الرسالة ${TELEGRAM_TEXT_LIMIT + 1} حرف، وتليجرام بياخد ${TELEGRAM_TEXT_LIMIT} بس: قصّرها`));
    expect(calls).toHaveLength(1);
  });

  it("takes Telegram's refusal as nothing published, with its reason", async () => {
    const { publisher, claimed } = telegram({ answer: () => ({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }) });
    const err = await publisher.publish(claimed({ image: imageFile() })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NothingPublished);
    expect((err as Error).message).toBe('تليجرام رفض: Bad Request: chat not found');
  });

  it('takes a connection Telegram never got as nothing published, and a timeout or a lost answer as maybe published, never naming the token', async () => {
    const failing = (cause: Error) =>
      createTelegramPublisher({
        token: TOKEN,
        channel: '@tenders_test',
        client: {
          fetch: (async () => {
            throw cause;
          }) as unknown as typeof fetch,
        },
      });
    const { claimed } = telegram();
    const refused = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
    const err = await failing(refused).publish(claimed({ image: imageFile() })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NothingPublished);
    expect((err as Error).message).toBe('تليجرام مش بيرد (ECONNREFUSED)');

    const reset = Object.assign(new TypeError(`fetch failed for bot${TOKEN}`), { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) });
    const lost = await failing(reset).publish(claimed({ image: imageFile() })).catch((e: unknown) => e);
    expect(lost).not.toBeInstanceOf(NothingPublished);
    expect((lost as Error).message).not.toContain(TOKEN);
  });
});

describe('PUB-04 a browser publisher failure keeps its screenshot', () => {
  const SHOT = 'C:/data/screenshots/linkedin-2-2026-11-27T08-00-30-000Z.png';
  const failing = (err: Error) => (): Partial<Record<Platform, Publisher>> => ({
    facebook: {
      browser: true,
      publish: async () => {
        throw err;
      },
    },
  });
  const screenshotOf = (db: ReturnType<typeof postsDb>, id: number) => (db.prepare('SELECT screenshot FROM post_targets WHERE id = ?').get(id) as { screenshot: string | null }).screenshot;

  it('saves it with a failed target and gives its path in the alert', async () => {
    const { db, publishing, target, alerts } = approved('2026-11-27T10:00', failing(new NothingPublished('لينكدإن طلب تسجيل الدخول', SHOT)));
    await publishing.run();
    expect(target('facebook').state).toBe('failed');
    expect(screenshotOf(db, target('facebook').id)).toBe(SHOT);
    expect(alerts).toEqual([`البوست 1 على فيسبوك (ميعاده 2026-11-27 10:00) ماتنشرش: لينكدإن طلب تسجيل الدخول. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني\nصورة الصفحة ساعتها: ${SHOT}`]);
  });

  it('saves it with a target that may have gone out, which becomes unknown and is never retried', async () => {
    const { db, publishing, target, alerts } = approved('2026-11-27T10:00', failing(new MayHavePublished('لينكدإن ماأكدش النشر', SHOT)), [1]);
    await publishing.run();
    expect(target('facebook').state).toBe('unknown');
    expect(screenshotOf(db, target('facebook').id)).toBe(SHOT);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('مش معروف اتنشر ولا لأ (لينكدإن ماأكدش النشر)');
    expect(alerts[0]!.endsWith(`\nصورة الصفحة ساعتها: ${SHOT}`)).toBe(true);
  });

  it('names it in the alert when the answer could not be saved (RV37-04)', async () => {
    const { posts, publishing, alerts } = approved('2026-11-27T10:00', failing(new NothingPublished('لينكدإن طلب تسجيل الدخول', SHOT)));
    posts.settle = (() => {
      throw new Error('database is locked');
    }) as unknown as typeof posts.settle;
    await publishing.run();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('ماتسجلتش في قاعدة البيانات');
    expect(alerts[0]!.endsWith(`\nصورة الصفحة ساعتها: ${SHOT}`)).toBe(true);
  });

  it('saves none when the failure has no screenshot', async () => {
    const { db, publishing, target, alerts } = approved('2026-11-27T10:00', failing(new NothingPublished('رفض')));
    await publishing.run();
    expect(screenshotOf(db, target('facebook').id)).toBeNull();
    expect(alerts[0]).not.toContain('صورة الصفحة');
  });
});

describe('APR-15 deleting a published Telegram message (ADR-082)', () => {
  const CHAT = { ok: true, result: { id: -1001234567890, type: 'channel', title: 'Test', username: 'tenders_test' } };
  const refusal = (description: string) => ({ ok: false, error_code: 400, description });
  const at = (link: string) => ({ link, format: 'feed' as const });

  it('deletes a message of the channel by the link its publish gave, asking for the channel once', async () => {
    const { publisher, calls } = telegram({ answer: (method) => (method === 'getChat' ? CHAT : method === 'deleteMessage' ? { ok: true, result: true } : undefined) });
    expect(await publisher.remove!(at('https://t.me/tenders_test/42'))).toBe(true);
    expect(await publisher.remove!(at('https://t.me/tenders_test/43'))).toBe(true);
    expect(calls.map((c) => c.method)).toEqual(['getChat', 'deleteMessage', 'deleteMessage']);
    expect(calls[1]!.payload).toMatchObject({ chat_id: '@tenders_test', message_id: 42 });
    expect(calls[2]!.payload).toMatchObject({ chat_id: '@tenders_test', message_id: 43 });
  });

  it('deletes a message of a private channel by its t.me/c link', async () => {
    const { publisher, calls } = telegram({ answer: (method) => (method === 'getChat' ? { ok: true, result: { id: -1001234567890, type: 'channel', title: 'Test' } } : { ok: true, result: true }) });
    expect(await publisher.remove!(at('https://t.me/c/1234567890/42'))).toBe(true);
    expect(calls.map((c) => c.method)).toEqual(['getChat', 'deleteMessage']);
  });

  it('deletes nothing for a link of another channel or of no message: the admin deletes it by hand', async () => {
    const { publisher, calls } = telegram({ answer: (method) => (method === 'getChat' ? CHAT : undefined) });
    expect(await publisher.remove!(at('https://t.me/someone_else/42'))).toBe(false);
    expect(await publisher.remove!(at('https://t.me/tenders_test'))).toBe(false);
    expect(calls.map((c) => c.method)).toEqual(['getChat']);
  });

  it('takes a message already gone as deleted, and says in Arabic why Telegram refused, never naming the token', async () => {
    const answers: Record<string, unknown> = { getChat: CHAT };
    const { publisher } = telegram({ answer: (method) => answers[method] });
    answers.deleteMessage = refusal('Bad Request: message to delete not found');
    expect(await publisher.remove!(at('https://t.me/tenders_test/42'))).toBe(true);
    answers.deleteMessage = refusal("Bad Request: message can't be deleted");
    await expect(publisher.remove!(at('https://t.me/tenders_test/42'))).rejects.toThrow('تليجرام مش بيسيب البوت يمسح رسالة عدّى عليها أكتر من 48 ساعة');
    answers.deleteMessage = refusal(`Forbidden: not enough rights ${TOKEN}`);
    const err = await publisher.remove!(at('https://t.me/tenders_test/42')).catch((e: unknown) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('تليجرام رفض: Forbidden: not enough rights');
    expect((err as Error).message).not.toContain(TOKEN);
  });

  it('asks for the channel again after its ask failed', async () => {
    let fail = true;
    const { publisher, calls } = telegram({ answer: (method) => (method === 'getChat' ? (fail ? refusal('Bad Request: chat not found') : CHAT) : { ok: true, result: true }) });
    await expect(publisher.remove!(at('https://t.me/tenders_test/42'))).rejects.toThrow('تليجرام رفض: Bad Request: chat not found');
    fail = false;
    expect(await publisher.remove!(at('https://t.me/tenders_test/42'))).toBe(true);
    expect(calls.map((c) => c.method)).toEqual(['getChat', 'getChat', 'deleteMessage']);
  });
});

describe('APR-15 the publishing tells of each target published (ADR-082)', () => {
  /** A post for 10:00 on Telegram and Facebook, approved, its clock at 10:00; `told` gets each onPublished call */
  function telling(publishers: Partial<Record<Platform, Publisher>>, onPublished?: (p: { postId: number; targetId: number }) => void) {
    const db = postsDb();
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready());
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    const told: { postId: number; targetId: number }[] = [];
    const logs: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers,
      log: { info: (m) => logs.push(m), error: (m) => logs.push(m) },
      alert: () => {},
      retryWaits: [],
      onPublished: onPublished ?? ((p) => told.push(p)),
    });
    const target = (platform: Platform) => posts.get(id)!.targets.find((t) => t.platform === platform)!;
    return { posts, id, publishing, told, logs, target };
  }
  const link = { publish: async () => 'https://t.me/tenders/701' };

  it('tells of a target once it is saved as published, and of none that failed', async () => {
    const { id, publishing, told, target } = telling({
      telegram: link,
      facebook: {
        publish: async () => {
          throw new NothingPublished('فيسبوك رفض');
        },
      },
    });
    await publishing.run();
    await publishing.run();
    expect(told).toEqual([{ postId: id, targetId: target('telegram').id }]);
    expect(target('facebook').state).toBe('failed');
  });

  it('tells of an answer saved late when it is saved', async () => {
    const { posts, id, publishing, told, target } = telling({ telegram: link });
    const settle = posts.settle;
    let locked = true;
    posts.settle = ((...args: Parameters<typeof settle>) => {
      if (locked) throw new Error('database is locked');
      return settle(...args);
    }) as typeof posts.settle;
    await publishing.run();
    expect(told).toEqual([]);
    locked = false;
    await publishing.run();
    expect(told).toEqual([{ postId: id, targetId: target('telegram').id }]);
    expect(target('telegram').state).toBe('published');
  });

  it('logs a telling that failed and leaves the target published', async () => {
    const { publishing, logs, target } = telling({ telegram: link }, () => {
      throw new Error('bot down');
    });
    await publishing.run();
    expect(target('telegram').state).toBe('published');
    expect(logs).toContain(`The admin could not be told that target ${target('telegram').id} was published: bot down`);
  });
});
