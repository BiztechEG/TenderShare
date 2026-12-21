import { Api, HttpError } from 'grammy';
import type { Update } from 'grammy/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SORT_TRIES } from '../src/engine/comments/comments.ts';
import { createCommentStore } from '../src/engine/comments/store.ts';
import { createReplies, type Drafted, type ReplyInput, ReplyUnavailable, type ReplyWriter } from '../src/engine/comments/replies.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Post } from '../src/engine/posts/posts.ts';
import { type AdminText, createApprovalBot, type Press } from '../src/engine/telegram/bot.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';
import { BOT_INFO, TOKEN } from './fixtures/telegram.ts';

// Made up for the tests: no real chat, group, page, account or person.
const ADMIN = '111';
const OTHER_ADMIN = '222';
const GROUP = '-1001500';
const FB_POST = '1000001_2000002';
const NOW = new Date('2026-11-27T12:00:00Z');
const ANSWER = 'آخر موعد يوم الثلاثاء 15 ديسمبر 2026';
const WHO = (chat: string) => ({ chat, name: 'Admin', username: 'admin_test' });

let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

interface Call {
  method: string;
  payload: Record<string, unknown>;
}

/** A database with one post published at 10:00 on Telegram, Facebook and Instagram, and its comments as the test adds them */
function world() {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const at = '2026-11-27T10:00';
  const postId = posts.create(
    ready({
      targets: [
        { platform: 'telegram', at },
        { platform: 'facebook', at },
        { platform: 'instagram', at },
      ],
    }),
  );
  const target = (p: Platform) => posts.get(postId)!.targets.find((t) => t.platform === p)!;
  publishedAt(db, target('telegram').id, '2026-11-27T08:00:00.000Z', 'https://t.me/TenderEgyptTest/42');
  publishedAt(db, target('facebook').id, '2026-11-27T08:00:00.000Z', `https://www.facebook.com/${FB_POST}`);
  publishedAt(db, target('instagram').id, '2026-11-27T08:00:00.000Z', 'https://www.instagram.com/p/TEST123/');

  let next = 77;
  const store = db.prepare(
    `INSERT INTO comments (platform, comment_id, target_id, post_id, parent_id, author_id, author_name, text, created_at, kept_at, sort, sorted_at, sort_tries)
     VALUES (?, ?, ?, ?, ?, '5001', ?, ?, ?, ?, ?, ?, ?)`,
  );
  /** A comment as the comments' check keeps it: a question on Telegram, sorted, unless the test says otherwise */
  const comment = (o: { platform?: Platform; commentId?: string; parent?: string; text?: string; sort?: string | null; tries?: number; at?: string; kept?: string; targetId?: number; postId?: number } = {}): number => {
    const platform = o.platform ?? 'telegram';
    const n = next++;
    const commentId = o.commentId ?? (platform === 'telegram' ? `${GROUP}:${n}` : platform === 'facebook' ? `2000002_${n}` : `1790${n}`);
    const sort = o.sort === undefined ? 'question' : o.sort;
    const made = o.at ?? '2026-11-27T10:10:00.000Z';
    const kept = o.kept ?? made;
    const result = store.run(platform, commentId, o.targetId ?? target(platform).id, o.postId ?? postId, o.parent ?? null, 'سارة محمد', o.text ?? 'آخر ميعاد إمتى؟', made, kept, sort, sort === null ? null : made, o.tries ?? (sort === null ? 0 : 1));
    return Number(result.lastInsertRowid);
  };
  return { db, posts, postId, target, comment };
}

/** Telegram's API: every call recorded and answered; `fails` makes a method (or a method in a chat) fail */
function fakeTelegram() {
  const api = new Api(TOKEN);
  const calls: Call[] = [];
  const fails = new Map<string, { code: number; description: string } | Error>();
  let next = 700;
  api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    calls.push({ method, payload: p });
    const fail = fails.get(`${method} ${String(p.chat_id)}`) ?? fails.get(method);
    if (fail instanceof Error) throw fail;
    if (fail) return { ok: false, error_code: fail.code, description: fail.description } as never;
    const result = method === 'sendMessage' ? { message_id: next++, date: 0, chat: { id: Number(p.chat_id), type: 'private' } } : true;
    return { ok: true, result } as never;
  });
  const of = (method: string, chat?: string) => calls.filter((c) => c.method === method && (chat === undefined || String(c.payload.chat_id) === chat));
  return { api, calls, fails, of, clear: () => void calls.splice(0) };
}

/** Meta's Graph API: a POST answers a new ID and a DELETE success, unless the test set what a call answers */
function fakeMeta() {
  const calls: { method: string; path: string; body: Record<string, string>; auth: string | null; url: string }[] = [];
  const answers = new Map<string, { status: number; body: unknown } | Error>();
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const path = new URL(url).pathname.replace(/^\/v[\d.]+\//, '');
    const body: Record<string, string> = {};
    if (init?.body instanceof FormData) for (const [key, value] of init.body.entries()) body[key] = String(value);
    calls.push({ method, path, body, auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null, url });
    const answer = answers.get(`${method} ${path}`);
    if (answer instanceof Error) throw answer;
    const { status, body: said } = answer ?? { status: 200, body: method === 'DELETE' ? { success: true } : { id: `r${calls.length}` } };
    return new Response(JSON.stringify(said), { status });
  }) as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    answer: (key: string, body: unknown, status = 200) => void answers.set(key, { status, body }),
    fail: (key: string, err: Error) => void answers.set(key, err),
    clear: () => void answers.clear(),
  };
}

const keys = (call: Call) => (call.payload.reply_markup as { inline_keyboard: { callback_data: string }[][] }).inline_keyboard.flat().map((b) => b.callback_data);

/** The replies on the world's database, with a writer answering every question with ANSWER unless the test says otherwise */
function setup(o: { approval?: boolean; perDay?: number; meta?: boolean; answer?: (input: ReplyInput) => Promise<Drafted>; unanswerable?: (post: Post) => string | null } = {}) {
  const w = world();
  const tg = fakeTelegram();
  const meta = fakeMeta();
  const logs: string[] = [];
  const alerts: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  let clock = NOW;
  const asked: ReplyInput[] = [];
  const writer: ReplyWriter = {
    unanswerable: o.unanswerable ?? (() => null),
    thanks: () => 'العفو 🌷',
    question: async (input) => {
      asked.push(input);
      return o.answer ? o.answer(input) : { text: ANSWER };
    },
  };
  const graph = o.meta === false ? undefined : { token: 'page-token-test', version: 'v26.0', fetch: meta.fetch };
  const make = () =>
    createReplies({ db: w.db, posts: w.posts, log, alert: (text) => alerts.push(text), writer, approval: o.approval ?? true, perDay: o.perDay ?? 30, telegram: tg.api, chatIds: [ADMIN, OTHER_ADMIN], facebook: graph, instagram: graph, now: () => clock });
  const replies = make();
  const answers: (string | undefined)[] = [];
  return {
    ...w,
    tg,
    meta,
    logs,
    alerts,
    asked,
    replies,
    answers,
    make,
    at: (iso: string) => (clock = new Date(iso)),
    /** The comment's reply, as kept */
    reply: (commentId: number) =>
      w.db.prepare('SELECT id, kind, state, text, why, suggested, ai_day, auto, sent_id, last_error, decided_by, deleted_by FROM comment_replies WHERE comment_id = ?').get(commentId) as Record<string, unknown> | undefined,
    count: () => (w.db.prepare('SELECT COUNT(*) AS n FROM comment_replies').get() as { n: number }).n,
    /** Presses a reply's button, then waits for what follows (a check's round comes after it) */
    async press(data: string, chat = ADMIN, messageId?: number): Promise<boolean> {
      const press: Press = { data, chat, messageId, who: WHO(chat), answer: async (text) => void answers.push(text) };
      const handled = await replies.press(press);
      await replies.check();
      return handled;
    },
    /** The admin's text replying to a message, then what follows */
    async write(text: string, repliedTo: number, chat = ADMIN): Promise<{ handled: boolean; said: string[] }> {
      const said: string[] = [];
      const admin: AdminText = { chat, text, repliedTo, who: WHO(chat), reply: async (t) => void said.push(t) };
      const handled = await replies.text(admin);
      await replies.check();
      return { handled, said };
    },
    /** The admin chats' messages, in order */
    told: () => tg.of('sendMessage').filter((c) => c.payload.chat_id !== GROUP),
    edits: () => tg.of('editMessageReplyMarkup').map((c) => [c.payload.chat_id, c.payload.message_id]),
  };
}

/** The head of an admin message about a comment on the world's Telegram post */
const head = (title: string, link = 'https://t.me/TenderEgyptTest/42') => `${title}\nالبوست 1: ${link}\nمن سارة محمد · 2026-11-27 12:10`;

describe('ENG-02 a reply is drafted for each question and thanks', () => {
  it('a thanks gets its fixed reply; with REPLY_APPROVAL on it waits, and each admin chat gets it once with its buttons', async () => {
    const s = setup();
    const c = s.comment({ sort: 'thanks', text: 'شكرًا جدًا' });
    await s.replies.check();
    await s.replies.check();

    expect(s.reply(c)).toMatchObject({ kind: 'thanks', state: 'waiting', text: 'العفو 🌷', ai_day: null, auto: 0 });
    expect(s.asked).toEqual([]);
    const told = s.told();
    expect(told.map((m) => m.payload.chat_id)).toEqual([ADMIN, OTHER_ADMIN]);
    expect(told[0]!.payload.text).toBe(
      [head('رد على تعليق على تليجرام مستني موافقتك'), 'التعليق:\nشكرًا جدًا', 'الرد:\nالعفو 🌷', 'لو عايز رد تاني، رد على الرسالة دي بالنص وهيتنشر هو بداله.'].join('\n\n'),
    );
    expect(keys(told[0]!)).toEqual(['reply-ok:1', 'reply-no:1']);
    expect(s.tg.of('sendMessage', GROUP)).toEqual([]);
    expect(s.logs).toContain(`info Replies: comment ${c} on post 1 (telegram) has a thanks reply`);
  });

  it("a question gets the AI's reply from its post, counted on the Cairo day", async () => {
    const s = setup();
    const c = s.comment({ text: 'آخر ميعاد إمتى؟' });
    await s.replies.check();

    expect(s.asked).toEqual([{ platform: 'telegram', comment: 'آخر ميعاد إمتى؟', post: s.posts.get(s.postId), commentId: c }]);
    expect(s.reply(c)).toMatchObject({ kind: 'ai', state: 'waiting', text: ANSWER, ai_day: '2026-11-27' });
    expect(s.told()[0]!.payload.text).toContain(`الرد:\n${ANSWER}`);
  });

  it("one the AI cannot answer goes to the admin with why and the AI's refused reply, and is counted", async () => {
    const why = 'رد الـ AI ماعداش الفحص: فيه رقم مش في بيانات المناقصة (500)';
    const s = setup({ answer: async () => ({ toAdmin: why, suggested: 'الكراسة بـ 500 جنيه' }) });
    const c = s.comment({ text: 'بكام الكراسة؟' });
    await s.replies.check();

    expect(s.reply(c)).toMatchObject({ kind: null, state: 'admin', text: null, why, suggested: 'الكراسة بـ 500 جنيه', ai_day: '2026-11-27' });
    const told = s.told();
    expect(told[0]!.payload.text).toBe(
      [
        head('تعليق على تليجرام محتاج ردك'),
        'التعليق:\nبكام الكراسة؟',
        `ليه: ${why}`,
        'رد الـ AI اللي اترفض:\nالكراسة بـ 500 جنيه',
        'رد على الرسالة دي بالنص اللي عايزه يتنشر، أو دوس "سيبه" لو مش هترد.',
      ].join('\n\n'),
    );
    expect(keys(told[0]!)).toEqual(['reply-no:1']);
  });

  it("a post the writer cannot answer, an error of the AI, and a comment the AI could not sort go to the admin", async () => {
    const s = setup({ unanswerable: () => 'البوست ده مش مبني على مناقصة' });
    const question = s.comment();
    const thanks = s.comment({ sort: 'thanks' });
    await s.replies.check();
    expect(s.asked).toEqual([]);
    expect(s.reply(question)).toMatchObject({ state: 'admin', why: 'البوست ده مش مبني على مناقصة', ai_day: null });
    expect(s.reply(thanks)).toMatchObject({ kind: 'thanks', state: 'waiting' });

    const broken = setup({ answer: async () => Promise.reject(new Error('رد غريب')) });
    const asked = broken.comment();
    const unsorted = broken.comment({ sort: null, tries: SORT_TRIES });
    const sorting = broken.comment({ sort: null, tries: SORT_TRIES - 1 });
    const others = ['negative', 'spam', 'other'].map((sort) => broken.comment({ sort }));
    await broken.replies.check();
    expect(broken.reply(asked)).toMatchObject({ state: 'admin', why: 'الـ AI ماعرفش يكتب رد: رد غريب', ai_day: '2026-11-27' });
    expect(broken.reply(unsorted)).toMatchObject({ state: 'admin', why: `الـ AI ماقدرش يصنّف التعليق ده بعد ${SORT_TRIES} محاولات`, ai_day: null });
    expect(broken.reply(sorting)).toBeUndefined();
    for (const c of others) expect(broken.reply(c)).toBeUndefined();
  });

  it('a comment whose post the program no longer has goes to the admin', async () => {
    const s = setup();
    s.db.pragma('foreign_keys = OFF');
    const c = s.comment({ postId: 999 });
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'admin', why: 'البوست بتاع التعليق مش موجود في البرنامج' });
  });

  it('OPENAI_REPLIES_PER_DAY caps the questions the AI answers on a Cairo day; a thanks is not counted', async () => {
    const s = setup({ perDay: 1 });
    s.comment({ sort: 'thanks' });
    const first = s.comment();
    const second = s.comment({ text: 'فين مكان التسليم؟' });
    await s.replies.check();
    expect(s.asked.map((a) => a.commentId)).toEqual([first]);
    expect(s.reply(second)).toMatchObject({ state: 'admin', why: 'وصلنا لحد الردود بالـ AI النهارده (1)', ai_day: null });

    // Cairo's next day starts at 22:00 UTC.
    s.at('2026-11-27T22:30:00Z');
    const third = s.comment({ at: '2026-11-27T22:20:00.000Z' });
    await s.replies.check();
    expect(s.asked.map((a) => a.commentId)).toEqual([first, third]);
    expect(s.reply(third)).toMatchObject({ kind: 'ai', ai_day: '2026-11-28' });
  });

  it('OPENAI_REPLIES_PER_DAY=0 sends every question to the admin, the AI never asked', async () => {
    const s = setup({ perDay: 0 });
    const c = s.comment();
    await s.replies.check();
    expect(s.asked).toEqual([]);
    expect(s.reply(c)).toMatchObject({ state: 'admin', why: 'الردود بالـ AI مقفولة (OPENAI_REPLIES_PER_DAY=0)', ai_day: null });
  });

  it('when the AI cannot be asked the comments wait, logged once, and are answered at the next check', async () => {
    let down = true;
    const s = setup({ answer: async () => (down ? Promise.reject(new ReplyUnavailable('OpenAI مش بيرد')) : { text: ANSWER }) });
    const question = s.comment();
    const thanks = s.comment({ sort: 'thanks' });
    await s.replies.check();
    await s.replies.check();
    expect(s.count()).toBe(0);
    expect(s.logs.filter((l) => l.includes('could not be asked'))).toEqual(['warn Replies: the AI could not be asked; the questions wait for the next check: OpenAI مش بيرد']);

    down = false;
    await s.replies.check();
    expect(s.reply(question)).toMatchObject({ kind: 'ai', ai_day: '2026-11-27' });
    expect(s.reply(thanks)).toMatchObject({ kind: 'thanks' });
  });

  it('a comment older than 24 hours gets none, and a comment gets one reply at most, a restart included', async () => {
    const s = setup();
    const old = s.comment({ at: '2026-11-26T11:59:00.000Z' });
    const c = s.comment();
    await s.replies.check();
    await s.replies.check();
    await s.make().check();
    expect(s.reply(old)).toBeUndefined();
    expect(s.asked.map((a) => a.commentId)).toEqual([c]);
    expect(s.count()).toBe(1);
    expect(() => s.db.prepare("INSERT INTO comment_replies (comment_id, state, made_at) VALUES (?, 'admin', 'x')").run(c)).toThrow(/UNIQUE/);
  });

  it('ENG-09 RV111-05 a LinkedIn comment gets a reply up to 24 hours from when the program read it, not from when it was written', async () => {
    const s = setup();
    // Both written 30 hours ago and read now: LinkedIn's comments are read once a day.
    const linkedin = s.comment({ platform: 'linkedin', commentId: 'urn:li:comment:(urn:li:activity:1,7000)', targetId: s.target('facebook').id, at: '2026-11-26T06:00:00.000Z', kept: NOW.toISOString() });
    const facebook = s.comment({ platform: 'facebook', at: '2026-11-26T06:00:00.000Z', kept: NOW.toISOString() });
    await s.replies.check();
    expect(s.asked.map((a) => a.commentId)).toEqual([linkedin]);
    expect(s.reply(facebook)).toBeUndefined();
  });

  it('ENG-09 RV112-03 a LinkedIn comment read more than 24 hours ago gets none, read again or after a restart', async () => {
    const s = setup();
    const urn = 'urn:li:comment:(urn:li:activity:1,7001)';
    const targetId = s.target('facebook').id;
    const kept = new Date(NOW.getTime() - 24 * 60 * 60_000 - 60_000).toISOString();
    const old = s.comment({ platform: 'linkedin', commentId: urn, targetId, at: '2026-11-25T12:00:00.000Z', kept });
    // Exactly 24 hours from its read: still answered.
    const edge = s.comment({ platform: 'linkedin', commentId: 'urn:li:comment:(urn:li:activity:1,7002)', targetId, at: '2026-11-25T12:00:00.000Z', kept: new Date(NOW.getTime() - 24 * 60 * 60_000).toISOString() });
    await s.replies.check();
    expect(s.asked.map((a) => a.commentId)).toEqual([edge]);
    // The next read finds it again: its read time stays the first.
    const store = createCommentStore(s.db, () => NOW);
    store.keepRead([{ platform: 'linkedin', commentId: urn, targetId, postId: s.postId, parentId: null, authorId: '/in/sara', authorName: 'سارة', text: 'آخر ميعاد إمتى؟', createdAt: '2026-11-25T12:00:00.000Z' }], targetId, '2');
    expect((s.db.prepare('SELECT kept_at FROM comments WHERE id = ?').get(old) as { kept_at: string }).kept_at).toBe(kept);
    await s.replies.check();
    await s.make().check();
    expect(s.reply(old)).toBeUndefined();
    expect(s.asked.map((a) => a.commentId)).toEqual([edge]);
  });

  it('nothing is drafted or sent while the kill switch is on', async () => {
    const s = setup({ approval: false });
    s.posts.setKillSwitch(true);
    const c = s.comment();
    await s.replies.check();
    expect(s.count()).toBe(0);
    expect(s.asked).toEqual([]);
    expect(s.tg.calls).toEqual([]);

    s.posts.setKillSwitch(false);
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'sent' });
  });

  it('a switch turned while a reply is sent holds the next ones of the same round (RV95-01)', async () => {
    const s = setup({ approval: false });
    const all = [s.comment(), s.comment(), s.comment()];
    let turn: (() => void) | null = () => s.posts.setKillSwitch(true);
    s.tg.api.config.use(async (prev, method, payload, signal) => {
      const answer = await prev(method, payload, signal);
      if (method === 'sendMessage' && String((payload as { chat_id?: unknown }).chat_id) === GROUP && turn) {
        turn();
        turn = null;
      }
      return answer;
    });
    await s.replies.check();
    expect(all.map((c) => s.reply(c)!.state)).toEqual(['sent', 'approved', 'approved']);

    s.posts.setKillSwitch(false);
    turn = () => s.posts.setPlatformSwitch('telegram', false);
    await s.replies.check();
    expect(all.map((c) => s.reply(c)!.state)).toEqual(['sent', 'sent', 'approved']);
    expect(s.tg.of('sendMessage', GROUP)).toHaveLength(2);
  });

  it('after the stop nothing more is drafted, sent or told', async () => {
    const s = setup({ approval: false });
    await s.replies.stop();
    s.comment();
    await s.replies.check();
    expect(s.count()).toBe(0);
    expect(s.tg.calls).toEqual([]);
  });
});

describe('ENG-02 the admin approves, drops or writes a reply', () => {
  it('"انشر الرد" sends it under the comment and takes the buttons off in every chat; a second press is told it was decided', async () => {
    const s = setup();
    const c = s.comment();
    await s.replies.check();
    s.tg.clear();

    expect(await s.press('reply-ok:1', OTHER_ADMIN, 701)).toBe(true);
    expect(s.answers).toEqual(['تمام، الرد هيتنشر']);
    expect(s.tg.of('sendMessage').map((m) => [m.payload.chat_id, m.payload.text, m.payload.reply_parameters])).toEqual([[GROUP, ANSWER, { message_id: 77 }]]);
    expect(s.reply(c)).toMatchObject({ state: 'sent', sent_id: `${GROUP}:702`, auto: 0, last_error: null });
    expect(JSON.parse(String(s.reply(c)!.decided_by))).toEqual(WHO(OTHER_ADMIN));
    expect(s.edits()).toEqual([
      [ADMIN, 700],
      [OTHER_ADMIN, 701],
    ]);
    expect(s.logs).toContain(`info Replies: reply 1 sent to comment ${GROUP}:77 on post 1 (telegram)`);

    s.tg.clear();
    await s.press('reply-ok:1', ADMIN, 700);
    expect(s.answers.at(-1)).toBe('الرد ده اتاخد فيه قرار قبل كده');
    expect(s.tg.of('sendMessage')).toEqual([]);
  });

  it('"متردش" leaves the comment with no reply', async () => {
    const s = setup();
    const c = s.comment();
    await s.replies.check();
    s.tg.clear();
    await s.press('reply-no:1', ADMIN, 700);
    expect(s.answers).toEqual(['تمام، مش هنرد على التعليق ده']);
    expect(s.reply(c)).toMatchObject({ state: 'dropped' });
    expect(s.tg.of('sendMessage')).toEqual([]);
    expect(s.edits()).toEqual([
      [ADMIN, 700],
      [OTHER_ADMIN, 701],
    ]);
  });

  it("the admin's text answering a comment is published as its reply; an empty, too long or late one is refused", async () => {
    const s = setup({ answer: async () => ({ toAdmin: 'المعلومات اللي عندنا عن المناقصة مش بتجاوب السؤال ده' }) });
    const c = s.comment({ text: 'فين مكان التسليم؟' });
    await s.replies.check();

    expect(await s.write('   ', 700)).toEqual({ handled: true, said: ['الرد فاضي: ابعت النص اللي عايزه يتنشر'] });
    expect(await s.write('ر'.repeat(2001), 700)).toEqual({ handled: true, said: ['الرد أطول من 2000 حرف: اختصره وابعته تاني'] });
    expect(await s.write('نص', 999)).toEqual({ handled: false, said: [] });
    expect(s.reply(c)).toMatchObject({ state: 'admin' });

    s.tg.clear();
    expect(await s.write('  هتلاقي مكان التسليم في التفاصيل على الموقع  ', 701, OTHER_ADMIN)).toEqual({ handled: true, said: ['تمام، ردك هيتنشر على تليجرام'] });
    expect(s.reply(c)).toMatchObject({ kind: 'admin', state: 'sent', text: 'هتلاقي مكان التسليم في التفاصيل على الموقع' });
    expect(s.tg.of('sendMessage', GROUP).map((m) => m.payload.text)).toEqual(['هتلاقي مكان التسليم في التفاصيل على الموقع']);
    expect(s.edits()).toEqual([
      [ADMIN, 700],
      [OTHER_ADMIN, 701],
    ]);

    expect(await s.write('رد تاني', 700)).toEqual({ handled: true, said: ['التعليق ده اتاخد فيه قرار قبل كده، فالنص ده مش هيتنشر'] });
  });

  it("a text answering a reply waiting for approval takes the AI's place", async () => {
    const s = setup();
    const c = s.comment();
    await s.replies.check();
    await s.write('آخر موعد 15 ديسمبر، وبالتوفيق', 700);
    expect(s.reply(c)).toMatchObject({ kind: 'admin', state: 'sent', text: 'آخر موعد 15 ديسمبر، وبالتوفيق', auto: 0 });
  });

  it("a press on a button that is not a reply's is left to the bot, and one on a reply gone is answered", async () => {
    const s = setup();
    expect(await s.press('approve:1:1')).toBe(false);
    expect(await s.press('reply-ok:99', ADMIN, 700)).toBe(true);
    expect(s.answers).toEqual(['الرد ده مبقاش موجود']);
  });

  it('an approved reply waits for the kill switch and its platform switch, and the press says so', async () => {
    const s = setup();
    const c = s.comment();
    const other = s.comment();
    await s.replies.check();
    s.posts.setKillSwitch(true);
    await s.press('reply-ok:1', ADMIN, 700);
    expect(s.answers).toEqual(['تمام، الرد هيتنشر لما مفتاح الإيقاف يتقفل']);
    expect(s.reply(c)).toMatchObject({ state: 'approved' });
    expect(s.tg.of('sendMessage', GROUP)).toEqual([]);

    s.posts.setKillSwitch(false);
    s.posts.setPlatformSwitch('telegram', false);
    await s.press('reply-ok:2', ADMIN, 702);
    expect(s.answers.at(-1)).toBe('تمام، الرد هيتنشر لما تليجرام تتفتح من البورد');
    expect(s.reply(other)).toMatchObject({ state: 'approved' });
    expect(s.tg.of('sendMessage', GROUP)).toEqual([]);

    s.posts.setPlatformSwitch('telegram', true);
    await s.replies.check();
    expect([s.reply(c)!.state, s.reply(other)!.state]).toEqual(['sent', 'sent']);
  });
});

describe('ENG-02 REPLY_APPROVAL off: each reply goes at once, with a delete button', () => {
  it('the reply is sent under the comment, and every admin chat gets it with "امسح"', async () => {
    const s = setup({ approval: false });
    const c = s.comment();
    await s.replies.check();
    await s.replies.check();

    expect(s.tg.of('sendMessage', GROUP).map((m) => [m.payload.text, m.payload.reply_parameters])).toEqual([[ANSWER, { message_id: 77 }]]);
    expect(s.reply(c)).toMatchObject({ state: 'sent', auto: 1, sent_id: `${GROUP}:700`, decided_by: null });
    const told = s.told();
    expect(told.map((m) => m.payload.chat_id)).toEqual([ADMIN, OTHER_ADMIN]);
    expect(told[0]!.payload.text).toBe([head('اترد على تعليق على تليجرام'), 'التعليق:\nآخر ميعاد إمتى؟', `الرد:\n${ANSWER}`].join('\n\n'));
    expect(keys(told[0]!)).toEqual(['reply-ask-del:1']);
  });

  it('"امسح" asks first; "رجوع" puts it back; "أيوه، امسحه" deletes the reply and takes the buttons off in every chat', async () => {
    const s = setup({ approval: false });
    const c = s.comment();
    await s.replies.check();
    s.tg.clear();

    await s.press('reply-ask-del:1', ADMIN, 701);
    expect(s.answers).toEqual([undefined]);
    const [ask] = s.tg.of('editMessageReplyMarkup');
    expect(ask!.payload).toMatchObject({ chat_id: ADMIN, message_id: 701 });
    expect(keys(ask!)).toEqual(['reply-del:1', 'reply-back:1']);
    s.tg.clear();
    await s.press('reply-back:1', ADMIN, 701);
    expect(keys(s.tg.of('editMessageReplyMarkup')[0]!)).toEqual(['reply-ask-del:1']);

    s.tg.clear();
    await s.press('reply-del:1', ADMIN, 701);
    expect(s.answers.at(-1)).toBe('بمسح الرد…');
    expect(s.tg.of('deleteMessage').map((m) => m.payload)).toEqual([{ chat_id: GROUP, message_id: 700 }]);
    expect(s.reply(c)).toMatchObject({ state: 'deleted' });
    expect(JSON.parse(String(s.reply(c)!.deleted_by))).toEqual(WHO(ADMIN));
    expect(s.tg.of('sendMessage').map((m) => [m.payload.chat_id, m.payload.text])).toEqual([[ADMIN, 'اتمسح الرد على التعليق على البوست 1 (تليجرام)']]);
    expect(s.edits()).toEqual([
      [ADMIN, 701],
      [OTHER_ADMIN, 702],
    ]);

    // The other chat's message has no buttons any more: nothing is deleted twice.
    s.tg.clear();
    await s.press('reply-del:1', OTHER_ADMIN, 702);
    expect(s.answers.at(-1)).toBe('الرد ده مبقاش موجود');
    expect(s.tg.of('deleteMessage')).toEqual([]);
  });

  it('a reply Telegram deleted already counts as deleted; one it will not delete stays, and the admin is told', async () => {
    const s = setup({ approval: false });
    const gone = s.comment();
    const kept = s.comment();
    await s.replies.check();
    // The group got 700 and 701; the admins 702-705.
    s.tg.fails.set('deleteMessage', { code: 400, description: 'Bad Request: message to delete not found' });
    await s.press('reply-del:1', ADMIN, 702);
    expect(s.reply(gone)).toMatchObject({ state: 'deleted' });

    s.tg.fails.set('deleteMessage', { code: 400, description: "Bad Request: message can't be deleted" });
    s.tg.clear();
    await s.press('reply-del:2', ADMIN, 704);
    expect(s.reply(kept)).toMatchObject({ state: 'sent' });
    expect(s.tg.of('sendMessage').map((m) => m.payload.text)).toEqual([
      "ماقدرتش أمسح الرد على التعليق على البوست 1 (تليجرام): تليجرام رفض: Bad Request: message can't be deleted. جرّب تاني أو امسحه من تليجرام نفسها",
    ]);
    expect(keys(s.tg.of('editMessageReplyMarkup', ADMIN).at(-1)!)).toEqual(['reply-ask-del:2']);
  });

  it("Facebook's reply is deleted by its ID, the token in the header and never in the address", async () => {
    const s = setup({ approval: false });
    const c = s.comment({ platform: 'facebook', commentId: '2000002_3001' });
    s.meta.answer('POST 2000002_3001/comments', { id: '2000002_4001' });
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'sent', sent_id: '2000002_4001' });
    expect(s.told()[0]!.payload.text).toContain(`اترد على تعليق على فيسبوك\nالبوست 1: https://www.facebook.com/${FB_POST}`);

    await s.press('reply-del:1', ADMIN, 700);
    const deleted = s.meta.calls.find((call) => call.method === 'DELETE')!;
    expect(deleted).toMatchObject({ path: '2000002_4001', auth: 'Bearer page-token-test', body: {} });
    expect(deleted.url).not.toContain('page-token-test');
    expect(s.reply(c)).toMatchObject({ state: 'deleted' });
    expect(s.tg.of('sendMessage', ADMIN).at(-1)!.payload.text).toBe('اتمسح الرد على التعليق على البوست 1 (فيسبوك)');
  });

  it("Instagram's reply is deleted by its ID the same way (RV95-02)", async () => {
    const s = setup({ approval: false });
    const c = s.comment({ platform: 'instagram', commentId: '1790101' });
    s.meta.answer('POST 1790101/replies', { id: '1790201' });
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'sent', sent_id: '1790201' });

    await s.press('reply-del:1', ADMIN, 700);
    const deleted = s.meta.calls.filter((call) => call.method === 'DELETE');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]).toMatchObject({ path: '1790201', auth: 'Bearer page-token-test', body: {} });
    expect(deleted[0]!.url).not.toContain('page-token-test');
    expect(s.reply(c)).toMatchObject({ state: 'deleted' });
    expect(s.tg.of('sendMessage', ADMIN).at(-1)!.payload.text).toBe('اتمسح الرد على التعليق على البوست 1 (إنستجرام)');
  });
});

describe('ENG-02 sending the replies', () => {
  it("Facebook's goes under the comment, or under its top-level one for a reply to a reply; Instagram's on the comment", async () => {
    const s = setup({ approval: false });
    const top = s.comment({ platform: 'facebook', commentId: '2000002_3001' });
    const under = s.comment({ platform: 'facebook', commentId: '2000002_3002', parent: '2000002_3001' });
    const ig = s.comment({ platform: 'instagram', commentId: '1790101' });
    await s.replies.check();

    expect(s.meta.calls.map((c) => [c.method, c.path, c.body.message, c.body.access_token, c.url.includes('page-token-test')])).toEqual([
      ['POST', '2000002_3001/comments', ANSWER, 'page-token-test', false],
      ['POST', '2000002_3001/comments', ANSWER, 'page-token-test', false],
      ['POST', '1790101/replies', ANSWER, 'page-token-test', false],
    ]);
    expect([top, under, ig].map((c) => s.reply(c)!.sent_id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('one that never reached Telegram waits, and the rest of its platform this round; it goes at the next check', async () => {
    const s = setup({ approval: false });
    const first = s.comment();
    const second = s.comment();
    s.tg.fails.set(`sendMessage ${GROUP}`, { code: 429, description: 'Too Many Requests: retry after 5' });
    await s.replies.check();
    expect(s.tg.of('sendMessage', GROUP)).toHaveLength(1);
    expect(s.reply(first)).toMatchObject({ state: 'approved', last_error: 'تليجرام: Too Many Requests: retry after 5' });
    expect(s.reply(second)).toMatchObject({ state: 'approved' });

    const offline = new HttpError("Network request for 'sendMessage' failed!", Object.assign(new Error('request failed, reason: ENOTFOUND'), { code: 'ENOTFOUND' }));
    s.tg.fails.set(`sendMessage ${GROUP}`, offline);
    await s.replies.check();
    expect(s.reply(first)).toMatchObject({ state: 'approved' });
    expect(s.alerts).toEqual([]);

    s.tg.fails.clear();
    await s.replies.check();
    expect([s.reply(first)!.state, s.reply(second)!.state]).toEqual(['sent', 'sent']);
  });

  it('one Telegram refused fails and the admin is told; one whose answer was lost is unknown; neither is sent again', async () => {
    const s = setup({ approval: false });
    const refused = s.comment();
    s.tg.fails.set(`sendMessage ${GROUP}`, { code: 400, description: 'Bad Request: message to be replied not found' });
    await s.replies.check();
    expect(s.reply(refused)).toMatchObject({ state: 'failed', last_error: 'تليجرام رفض: Bad Request: message to be replied not found' });
    expect(s.alerts).toEqual(['الرد على تعليق على البوست 1 (تليجرام) ماتنشرش: تليجرام رفض: Bad Request: message to be replied not found. مش هيتبعت تاني']);

    const lost = s.comment();
    s.tg.fails.set(`sendMessage ${GROUP}`, new Error('socket hang up'));
    await s.replies.check();
    s.tg.fails.clear();
    await s.replies.check();
    expect(s.reply(lost)).toMatchObject({ state: 'unknown', last_error: 'socket hang up' });
    expect(s.alerts[1]).toBe('الرد على تعليق على البوست 1 (تليجرام) مش معروف اتنشر ولا لأ (socket hang up): بص على التعليق على تليجرام. مش هيتبعت تاني لوحده');
    expect(s.tg.of('sendMessage', GROUP)).toHaveLength(2);
  });

  it("Meta not reached waits; Meta's refusal fails; its server error is unknown", async () => {
    const s = setup({ approval: false });
    const waiting = s.comment({ platform: 'facebook', commentId: '2000002_3001' });
    s.meta.fail('POST 2000002_3001/comments', Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    await s.replies.check();
    expect(s.reply(waiting)).toMatchObject({ state: 'approved', last_error: 'فيسبوك مش بيرد (ECONNREFUSED)' });

    s.meta.answer('POST 2000002_3001/comments', { error: { message: 'Unsupported post request', code: 100 } }, 400);
    await s.replies.check();
    expect(s.reply(waiting)).toMatchObject({ state: 'failed', last_error: 'فيسبوك رفض: Unsupported post request' });

    const lost = s.comment({ platform: 'instagram', commentId: '1790101' });
    s.meta.answer('POST 1790101/replies', { error: { message: 'An unknown error occurred', code: 1 } }, 500);
    await s.replies.check();
    expect(s.reply(lost)).toMatchObject({ state: 'unknown' });
    expect(s.alerts).toHaveLength(2);
  });

  it('a reply cut off while it was sent is unknown at the start, the admin told, and never sent again', async () => {
    const s = setup();
    const c = s.comment();
    s.db.prepare("INSERT INTO comment_replies (comment_id, kind, state, text, made_at) VALUES (?, 'ai', 'sending', ?, ?)").run(c, ANSWER, NOW.toISOString());
    await s.replies.check();
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'unknown', last_error: 'the program stopped while it was sent' });
    expect(s.alerts).toEqual(['الرد على تعليق على البوست 1 (تليجرام) كان بيتبعت لما البرنامج وقف، ومش معروف اتنشر ولا لأ: بص على التعليق على تليجرام. مش هيتبعت تاني لوحده']);
    expect(s.tg.of('sendMessage', GROUP)).toEqual([]);
  });

  it("a platform with no settings keeps its replies waiting, logged once", async () => {
    const s = setup({ approval: false, meta: false });
    const c = s.comment({ platform: 'facebook' });
    await s.replies.check();
    await s.replies.check();
    expect(s.reply(c)).toMatchObject({ state: 'approved' });
    expect(s.logs.filter((l) => l.includes('settings are missing'))).toEqual(['warn Replies: the replies on facebook cannot be sent, its settings are missing; they wait']);
  });

  it('a chat Telegram refuses gets the message at a later round; the others get it once', async () => {
    const s = setup();
    s.comment();
    s.tg.fails.set(`sendMessage ${OTHER_ADMIN}`, { code: 403, description: 'Forbidden: bot was blocked by the user' });
    await s.replies.check();
    await s.replies.check();
    expect(s.told().map((m) => m.payload.chat_id)).toEqual([ADMIN, OTHER_ADMIN, OTHER_ADMIN]);
    expect(s.logs.filter((l) => l.includes(`chat ${OTHER_ADMIN}`))).toHaveLength(1);

    s.tg.fails.clear();
    s.tg.clear();
    await s.replies.check();
    await s.replies.check();
    expect(s.told().map((m) => m.payload.chat_id)).toEqual([OTHER_ADMIN]);
  });
});

describe('ENG-02 the bot hands the replies their presses and the admin texts', () => {
  function bot() {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS });
    const log: Logger = { info: () => {}, warn: () => {}, error: () => {} };
    const approval = createApprovalBot({ token: TOKEN, chatIds: [ADMIN], db, posts, log, config: { botInfo: BOT_INFO } });
    const calls: Call[] = [];
    approval.bot.api.config.use(async (_prev, method, payload) => {
      calls.push({ method, payload: payload as Record<string, unknown> });
      return { ok: true, result: method === 'sendMessage' ? { message_id: 900, date: 0, chat: { id: 111, type: 'private' } } : true } as never;
    });
    const presses: Press[] = [];
    const texts: AdminText[] = [];
    approval.takeReplies(
      async (p) => {
        presses.push(p);
        if (!p.data.startsWith('reply-')) return false;
        await p.answer('تمام');
        return true;
      },
      async (t) => {
        texts.push(t);
        await t.reply('تمام، ردك هيتنشر');
        return true;
      },
    );
    const from = { id: 111, is_bot: false, first_name: 'Admin' };
    const chat = { id: 111, type: 'private' as const, first_name: 'Admin' };
    let update = 1;
    const press = (data: string) =>
      approval.bot.handleUpdate({ update_id: update++, callback_query: { id: 'q', from, chat_instance: 'c', data, message: { message_id: 500, date: 0, chat, text: 'x' } } } as Update);
    const text = (said: string, repliedFrom: number | null) =>
      approval.bot.handleUpdate({
        update_id: update++,
        message: {
          message_id: 600,
          date: 0,
          chat,
          from,
          text: said,
          ...(repliedFrom === null ? {} : { reply_to_message: { message_id: 500, date: 0, chat, from: { id: repliedFrom, is_bot: repliedFrom === BOT_INFO.id, first_name: 'x' }, text: 'x' } }),
        },
      } as Update);
    return { calls, presses, texts, press, text };
  }

  it("a press on a button the approval does not know goes to the replies, answered by them or left empty", async () => {
    const b = bot();
    await b.press('reply-ok:1');
    expect(b.presses).toMatchObject([{ data: 'reply-ok:1', chat: ADMIN, messageId: 500, who: { chat: ADMIN, name: 'Admin' } }]);
    expect(b.calls.map((c) => [c.method, c.payload.text])).toEqual([['answerCallbackQuery', 'تمام']]);

    await b.press('something-else');
    expect(b.calls.at(-1)).toMatchObject({ method: 'answerCallbackQuery', payload: { callback_query_id: 'q' } });
    expect(b.calls.at(-1)!.payload.text).toBeUndefined();
  });

  it("a text replying to the bot's own message goes to the replies; any other text does not", async () => {
    const b = bot();
    await b.text('  الرد بتاعي  ', BOT_INFO.id);
    expect(b.texts).toMatchObject([{ chat: ADMIN, text: '  الرد بتاعي  ', repliedTo: 500, who: { chat: ADMIN } }]);
    expect(b.calls.map((c) => [c.method, c.payload.text, c.payload.reply_parameters])).toEqual([['sendMessage', 'تمام، ردك هيتنشر', { message_id: 600 }]]);

    await b.text('رد على رسالة تانية', 111);
    await b.text('من غير رد', null);
    expect(b.texts).toHaveLength(1);
  });
});

describe('ENG-06 deleting a sent reply from the board (ADR-084)', () => {
  it('ENG-06: a sent reply is deleted on its platform, recorded as deleted by the board, and its delete button comes off in every chat', async () => {
    const s = setup({ approval: false });
    const c = s.comment();
    await s.replies.check();
    s.tg.clear();
    expect(await s.replies.deleteReply(1)).toBe('اتمسح الرد على التعليق على البوست 1 (تليجرام)');
    expect(s.tg.of('deleteMessage').map((m) => m.payload)).toEqual([{ chat_id: GROUP, message_id: 700 }]);
    expect(s.reply(c)).toMatchObject({ state: 'deleted', deleted_by: '"board"' });
    expect(s.logs).toContain('info Replies: reply 1 on post 1 (telegram) deleted from the board');
    await s.replies.check();
    expect(s.edits()).toEqual([
      [ADMIN, 701],
      [OTHER_ADMIN, 702],
    ]);
    // The bot's chats are not told: the admin is on the board.
    expect(s.told()).toEqual([]);
    await expect(s.replies.deleteReply(1)).rejects.toThrow('الرد ده اتمسح قبل كده');
  });

  it('ENG-06: works with the kill switch on, as it publishes nothing', async () => {
    const s = setup({ approval: false });
    const c = s.comment({ platform: 'facebook', commentId: '2000002_3001' });
    s.meta.answer('POST 2000002_3001/comments', { id: '2000002_4001' });
    await s.replies.check();
    s.posts.setKillSwitch(true);
    await s.replies.deleteReply(1);
    expect(s.meta.calls.filter((call) => call.method === 'DELETE').map((call) => call.path)).toEqual(['2000002_4001']);
    expect(s.reply(c)).toMatchObject({ state: 'deleted', deleted_by: '"board"' });
  });

  it('ENG-06: a reply not sent, or one the platform will not delete, is refused with the reason and stays as it was', async () => {
    const s = setup();
    const waiting = s.comment();
    await s.replies.check();
    await expect(s.replies.deleteReply(1)).rejects.toThrow('الرد ده ماتنشرش، فمفيش حاجة تتمسح');
    await expect(s.replies.deleteReply(99)).rejects.toThrow('الرد ده مبقاش موجود');
    expect(s.reply(waiting)).toMatchObject({ state: 'waiting' });

    const auto = setup({ approval: false });
    const kept = auto.comment();
    await auto.replies.check();
    auto.tg.fails.set('deleteMessage', { code: 400, description: "Bad Request: message can't be deleted" });
    await expect(auto.replies.deleteReply(1)).rejects.toThrow(
      "ماقدرتش أمسح الرد على التعليق على البوست 1 (تليجرام): تليجرام رفض: Bad Request: message can't be deleted. جرّب تاني أو امسحه من تليجرام نفسها",
    );
    expect(auto.reply(kept)).toMatchObject({ state: 'sent', deleted_by: null });
    expect(auto.logs.some((l) => l.startsWith('warn Replies: reply 1 on post 1 (telegram) could not be deleted from the board'))).toBe(true);
  });

  it('ENG-06: after the stop nothing is deleted', async () => {
    const s = setup({ approval: false });
    const c = s.comment();
    await s.replies.check();
    await s.replies.stop();
    await expect(s.replies.deleteReply(1)).rejects.toThrow('البرنامج بيقفل دلوقتي: جرّب تاني بعد ما يشتغل');
    expect(s.reply(c)).toMatchObject({ state: 'sent' });
  });
});
