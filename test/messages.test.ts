import { Api } from 'grammy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMessages, type MessageInput, type MessageWriter } from '../src/engine/comments/messages.ts';
import type { Drafted } from '../src/engine/comments/replies.ts';
import { type CommentSort, SortUnavailable, UnclearSort } from '../src/engine/comments/sort.ts';
import type { Logger } from '../src/engine/logger.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import type { AdminText, Press } from '../src/engine/telegram/bot.ts';
import type { Db } from '../src/engine/db/database.ts';
import { postsDb, TEST_KINDS } from './fixtures/posts.ts';
import { TOKEN } from './fixtures/telegram.ts';

// Made up for the tests: no real chat, page, account or person.
const ADMIN = '111';
const OTHER_ADMIN = '222';
const PAGE = '1000001';
const ACCOUNT = '17840000001';
const NOW = new Date('2026-11-27T12:00:00Z');
const ANSWER = 'آخر موعد يوم الثلاثاء 15 ديسمبر 2026';
const INBOX = `https://business.facebook.com/latest/inbox/all?asset_id=${PAGE}`;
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

/** Telegram's API: every call recorded and answered; `before` runs first, to move the clock or fail as the network */
function fakeTelegram() {
  const api = new Api(TOKEN);
  const calls: Call[] = [];
  let next = 700;
  const hooks: { before: ((method: string) => void) | null } = { before: null };
  api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    hooks.before?.(method);
    calls.push({ method, payload: p });
    const result = method === 'sendMessage' ? { message_id: next++, date: 0, chat: { id: Number(p.chat_id), type: 'private' } } : true;
    return { ok: true, result } as never;
  });
  return { api, calls, hooks, of: (method: string) => calls.filter((c) => c.method === method) };
}

/** A message as Meta lists it in a conversation */
const said = (id: string, text: string, at: string, from: Record<string, string> = { id: '9001', name: 'سارة محمد' }) => ({ id, message: text, created_time: at.replace('Z', '+0000').replace('.000', ''), from });

/**
 * Meta's Graph API: the conversations of each platform as the test sets them, the account's username, and a POST to
 * the page's messages answering a new message ID; `answer` sets what a call answers instead
 */
function fakeMeta() {
  const calls: { method: string; path: string; query: URLSearchParams; body: Record<string, string> }[] = [];
  const conversations: Record<string, unknown[]> = { messenger: [], instagram: [] };
  const answers = new Map<string, { status: number; body: unknown } | Error>();
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const path = url.pathname.replace(/^\/v[\d.]+\//, '');
    const body: Record<string, string> = {};
    if (init?.body instanceof FormData) for (const [key, value] of init.body.entries()) body[key] = String(value);
    calls.push({ method, path, query: url.searchParams, body });
    const key = path.endsWith('/conversations') ? `${method} ${path} ${url.searchParams.get('platform')}` : `${method} ${path}`;
    const answer = answers.get(key);
    if (answer instanceof Error) throw answer;
    if (answer) return new Response(JSON.stringify(answer.body), { status: answer.status });
    if (path.endsWith('/conversations')) return Response.json({ data: conversations[url.searchParams.get('platform') ?? ''] ?? [] });
    if (path === ACCOUNT) return Response.json({ username: 'tender_test', id: ACCOUNT });
    return Response.json({ recipient_id: '9001', message_id: `mid.${calls.length}` });
  }) as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    conversations,
    answer: (key: string, said: unknown, status = 200) => void answers.set(key, { status, body: said }),
    sends: () => calls.filter((c) => c.method === 'POST'),
  };
}

/** The messages component with a writer answering every question with ANSWER and a sorter giving what the test sets */
/** `db`: the database of an earlier setup, as after a restart; `failAlerts`: how many alerts fail to be kept first */
function setup(o: { instagram?: boolean; perDay?: number; sort?: (text: string) => Promise<CommentSort>; unanswerable?: (input: MessageInput) => string | null; answer?: () => Promise<Drafted>; db?: Db; failAlerts?: number; now?: Date } = {}) {
  const db = o.db ?? postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const tg = fakeTelegram();
  const meta = fakeMeta();
  const logs: string[] = [];
  const alerts: string[] = [];
  let failing = o.failAlerts ?? 0;
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  let clock = o.now ?? NOW;
  const asked: MessageInput[] = [];
  const sorted: { comment: string; post: string }[] = [];
  const writer: MessageWriter = {
    unanswerable: o.unanswerable ?? (() => null),
    thanks: () => 'العفو 🌷',
    question: async (input) => {
      asked.push(input);
      return o.answer ? o.answer() : { text: ANSWER };
    },
  };
  const graph = { token: 'page-token-test', version: 'v26.0', fetch: meta.fetch };
  const messages = createMessages({
    db,
    posts,
    log,
    alert: (text) => {
      if (failing > 0) {
        failing--;
        throw new Error('the alert could not be kept');
      }
      alerts.push(text);
    },
    writer,
    sorter: {
      sort: async (input) => {
        sorted.push(input);
        return o.sort ? o.sort(input.comment) : input.comment.includes('شكر') ? 'thanks' : 'question';
      },
    },
    perDay: o.perDay ?? 30,
    telegram: tg.api,
    chatIds: [ADMIN, OTHER_ADMIN],
    facebook: { ...graph, pageId: PAGE },
    instagram: o.instagram === false ? undefined : { ...graph, accountId: ACCOUNT },
    now: () => clock,
  });
  const answers: (string | undefined)[] = [];
  return {
    db,
    posts,
    tg,
    meta,
    logs,
    alerts,
    asked,
    sorted,
    messages,
    answers,
    at: (iso: string) => (clock = new Date(iso)),
    kept: () => db.prepare('SELECT id, platform, message_id, conversation_id, sender_id, sender_name, text, link, created_at, sort FROM messages ORDER BY id').all() as Record<string, unknown>[],
    reply: (messageId: number) =>
      db.prepare('SELECT id, kind, state, text, why, ai_day, auto, sent_id, last_error FROM message_replies WHERE message_id = ?').get(messageId) as Record<string, unknown> | undefined,
    async press(data: string, chat = ADMIN, messageId?: number): Promise<boolean> {
      const press: Press = { data, chat, messageId, who: WHO(chat), answer: async (text) => void answers.push(text) };
      const handled = await messages.press(press);
      await messages.check();
      return handled;
    },
    async write(text: string, repliedTo: number, chat = ADMIN): Promise<string[]> {
      const told: string[] = [];
      const admin: AdminText = { chat, text, repliedTo, who: WHO(chat), reply: async (t) => void told.push(t) };
      await messages.text(admin);
      await messages.check();
      return told;
    },
    told: () => tg.of('sendMessage'),
  };
}

const keys = (call: Call) => (call.payload.reply_markup as { inline_keyboard: { callback_data: string }[][] }).inline_keyboard.flat().map((b) => b.callback_data);

/** One Messenger conversation with these messages, updated at the newest */
const messenger = (...messages: ReturnType<typeof said>[]) => ({
  id: 't_1',
  updated_time: messages[0]?.created_time ?? '2026-11-27T11:00:00+0000',
  messages: { data: messages },
});
// Meta's conversations have no link: each points to the page's inbox (RV97-01).
const LINK = INBOX;

describe('ENG-05 the messages are read and kept once', () => {
  it("ENG-05: Messenger's messages of the last 24 hours are kept once with their sender and the inbox's link; the page's own and older ones are left out", async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [
      messenger(
        said('m_3', 'شكرًا', '2026-11-27T11:30:00.000Z'),
        said('m_2', 'رد الصفحة', '2026-11-27T11:20:00.000Z', { id: PAGE, name: 'مناقصات مصر' }),
        said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'),
        said('m_0', 'رسالة قديمة', '2026-11-26T11:00:00.000Z'),
      ),
    ];
    await s.messages.check();
    await s.messages.check();

    expect(s.kept()).toEqual([
      { id: 1, platform: 'facebook', message_id: 'm_1', conversation_id: 't_1', sender_id: '9001', sender_name: 'سارة محمد', text: 'آخر ميعاد إمتى؟', link: LINK, created_at: '2026-11-27T11:00:00.000Z', sort: 'question' },
      { id: 2, platform: 'facebook', message_id: 'm_3', conversation_id: 't_1', sender_id: '9001', sender_name: 'سارة محمد', text: 'شكرًا', link: LINK, created_at: '2026-11-27T11:30:00.000Z', sort: 'thanks' },
    ]);
    const listed = s.meta.calls.filter((c) => c.path === `${PAGE}/conversations`);
    expect(listed[0]!.query.get('platform')).toBe('messenger');
    expect(listed[0]!.query.get('fields')).toBe('id,updated_time,messages.limit(20){id,message,created_time,from}');
    expect(s.logs.filter((l) => l.startsWith('info Messages: '))).toEqual(['info Messages: 2 new on facebook']);
  });

  it("ENG-05: Instagram's are read through the page, the account's own left out by its ID or username, with the inbox as the link", async () => {
    const s = setup();
    s.meta.conversations.instagram = [
      {
        id: 'ig_t_1',
        updated_time: '2026-11-27T11:30:00+0000',
        messages: {
          data: [
            said('ig_3', 'رد الحساب', '2026-11-27T11:30:00.000Z', { id: '17840000099', username: 'Tender_Test' }),
            said('ig_2', 'رد تاني', '2026-11-27T11:25:00.000Z', { id: ACCOUNT, username: 'x' }),
            said('ig_1', 'فين التفاصيل؟', '2026-11-27T11:00:00.000Z', { id: '7001', username: 'reader_test' }),
          ],
        },
      },
    ];
    await s.messages.check();

    expect(s.kept()).toEqual([expect.objectContaining({ platform: 'instagram', message_id: 'ig_1', sender_id: '7001', sender_name: 'reader_test', link: INBOX })]);
    const listed = s.meta.calls.find((c) => c.query.get('platform') === 'instagram')!;
    expect(listed.path).toBe(`${PAGE}/conversations`);
    expect(listed.query.get('fields')).toBe('id,updated_time,messages.limit(20){id,message,created_time,from}');
  });

  it('ENG-05: a missing permission is told once per platform, a restart included, and the other platform goes on', async () => {
    const s = setup();
    s.meta.conversations.instagram = [{ id: 'ig_t_1', updated_time: '2026-11-27T11:00:00+0000', messages: { data: [said('ig_1', 'سؤال؟', '2026-11-27T11:00:00.000Z', { id: '7001', username: 'r' })] } }];
    const refusal = { error: { message: '(#200) Requires pages_messaging permission', type: 'OAuthException', code: 200 } };
    s.meta.answer(`GET ${PAGE}/conversations messenger`, refusal, 403);
    await s.messages.check();
    await s.messages.check();

    expect(s.alerts.filter((a) => a.startsWith('الرسايل على فيسبوك مش بتتقري'))).toHaveLength(1);
    expect(s.alerts[0]).toContain('pages_messaging');
    expect(s.kept()).toHaveLength(1);
  });
});

describe('ENG-05 the messages are sorted and get their replies', () => {
  it('ENG-05: the sorter is told it is a private message; a message with no text is other; one the AI fails 3 times goes to the admin', async () => {
    const s = setup({ instagram: false, sort: async (text) => (text === 'مش واضح' ? Promise.reject(new UnclearSort('no sort')) : 'question') });
    s.meta.conversations.messenger = [messenger(said('m_2', 'مش واضح', '2026-11-27T11:10:00.000Z'), said('m_1', '', '2026-11-27T11:00:00.000Z'))];
    for (let i = 0; i < 3; i++) await s.messages.check();

    expect(s.sorted).toEqual(Array(3).fill({ comment: 'مش واضح', post: 'This is not a comment under a post: it is a private message a reader sent to the page.' }));
    expect(s.kept().map((m) => m.sort)).toEqual(['other', null]);
    expect(s.reply(1)).toBeUndefined();
    expect(s.reply(2)).toMatchObject({ state: 'admin', why: 'الـ AI ماقدرش يصنّف الرسالة دي بعد 3 محاولات' });
  });

  it('ENG-05: the AI not answering counts no try', async () => {
    const s = setup({ instagram: false, sort: async () => Promise.reject(new SortUnavailable('no network')) });
    s.meta.conversations.messenger = [messenger(said('m_1', 'سؤال؟', '2026-11-27T11:00:00.000Z'))];
    for (let i = 0; i < 4; i++) await s.messages.check();
    expect(s.db.prepare('SELECT sort, sort_tries FROM messages').get()).toEqual({ sort: null, sort_tries: 0 });
    expect(s.reply(1)).toBeUndefined();
  });

  it('ENG-05: a thanks gets its fixed reply, a question the AI\'s, a negative one and one the writer cannot answer go to the admin, spam none', async () => {
    const sorts: Record<string, CommentSort> = { شكرا: 'thanks', 'آخر ميعاد؟': 'question', 'خدمة وحشة': 'negative', 'اكسب فلوس': 'spam', 'سؤال من غير رابط': 'question' };
    const s = setup({ instagram: false, sort: async (text) => sorts[text]!, unanswerable: (input) => (input.message === 'سؤال من غير رابط' ? 'الرسالة مافيهاش رابط' : null) });
    s.meta.conversations.messenger = [
      messenger(...Object.keys(sorts).map((text, i) => said(`m_${i}`, text, `2026-11-27T11:0${i}:00.000Z`)).reverse()),
    ];
    await s.messages.check();

    expect(s.reply(1)).toMatchObject({ kind: 'thanks', state: 'waiting', text: 'العفو 🌷', auto: 0 });
    expect(s.reply(2)).toMatchObject({ kind: 'ai', state: 'waiting', text: ANSWER, ai_day: '2026-11-27', auto: 0 });
    expect(s.reply(3)).toMatchObject({ kind: null, state: 'admin', why: 'الرسالة فيها شكوى أو كلام سلبي: الأحسن ترد عليها بنفسك' });
    expect(s.reply(4)).toBeUndefined();
    expect(s.reply(5)).toMatchObject({ state: 'admin', why: 'الرسالة مافيهاش رابط' });
    expect(s.asked).toEqual([{ platform: 'facebook', message: 'آخر ميعاد؟', messageId: 2 }]);
  });

  it("ENG-05: the AI's daily cap is shared with the comments' replies", async () => {
    const s = setup({ instagram: false, perDay: 1 });
    s.db.prepare("INSERT INTO posts (id, kind, revision, captions, image, created_at) VALUES (9, 'tender', 1, '{}', 'x.png', 'x')").run();
    s.db.prepare("INSERT INTO post_targets (id, post_id, platform, planned_at, state) VALUES (9, 9, 'facebook', '2026-11-27T10:00', 'published')").run();
    s.db.prepare("INSERT INTO comments (id, platform, comment_id, target_id, post_id, text, created_at, kept_at) VALUES (1, 'facebook', 'c1', 9, 9, 'x', 'x', 'x')").run();
    s.db.prepare("INSERT INTO comment_replies (comment_id, kind, state, ai_day, made_at) VALUES (1, 'ai', 'sent', '2026-11-27', 'x')").run();
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();

    expect(s.reply(1)).toMatchObject({ state: 'admin', why: 'وصلنا لحد الردود بالـ AI النهارده (1)' });
    expect(s.asked).toEqual([]);
  });
});

describe('ENG-05 a reply always waits for the press and goes within the window', () => {
  it("ENG-05: each admin chat gets the reply with the sender, the message and the conversation's link, and dm- buttons", async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();

    const told = s.told();
    expect(told.map((m) => m.payload.chat_id)).toEqual([ADMIN, OTHER_ADMIN]);
    expect(told[0]!.payload.text).toBe(
      [
        `رد على رسالة على فيسبوك مستني موافقتك\nالمحادثة: ${LINK}\nمن سارة محمد · 2026-11-27 13:00\nتقدر ترد لحد 2026-11-28 12:50`,
        'الرسالة:\nآخر ميعاد إمتى؟',
        `الرد:\n${ANSWER}`,
        'لو عايز رد تاني، رد على الرسالة دي بالنص وهيتنشر هو بداله.',
      ].join('\n\n'),
    );
    expect(keys(told[0]!)).toEqual(['dm-ok:1', 'dm-no:1']);
    expect(s.meta.sends()).toEqual([]);
  });

  it('ENG-05: the press sends it to the sender in the conversation, once, with no delete button after', async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();
    expect(await s.press('reply-ok:1')).toBe(false);
    expect(await s.press('dm-ok:1')).toBe(true);
    await s.messages.check();

    expect(s.answers).toEqual(['تمام، الرد هيتنشر']);
    const sends = s.meta.sends();
    expect(sends).toHaveLength(1);
    expect(sends[0]!.path).toBe(`${PAGE}/messages`);
    expect(sends[0]!.body).toEqual({ access_token: 'page-token-test', recipient: '{"id":"9001"}', message: JSON.stringify({ text: ANSWER }), messaging_type: 'RESPONSE' });
    expect(s.reply(1)).toMatchObject({ state: 'sent', sent_id: expect.stringMatching(/^mid\./) });
    // Two approval messages, their buttons taken off; nothing more sent to the chats.
    expect(s.told()).toHaveLength(2);
    expect(s.tg.of('editMessageReplyMarkup')).toHaveLength(2);
  });

  it("ENG-05: an Instagram reply goes through the page's messages too", async () => {
    const s = setup();
    s.meta.conversations.instagram = [{ id: 'ig_t_1', updated_time: '2026-11-27T11:00:00+0000', messages: { data: [said('ig_1', 'شكرًا', '2026-11-27T11:00:00.000Z', { id: '7001', username: 'r' })] } }];
    await s.messages.check();
    await s.press('dm-ok:1');
    expect(s.meta.sends().map((c) => [c.path, c.body.recipient])).toEqual([[`${PAGE}/messages`, '{"id":"7001"}']]);
  });

  it('ENG-05: the admin answers a message that came to them by replying to its message', async () => {
    const s = setup({ instagram: false, sort: async () => 'negative' });
    s.meta.conversations.messenger = [messenger(said('m_1', 'خدمة وحشة', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();
    const message = s.told()[0]!;
    expect(String(message.payload.text)).toContain('رسالة على فيسبوك محتاجة ردك');
    expect(keys(message)).toEqual(['dm-no:1']);

    expect(await s.write('آسفين جدًا، هنتواصل معاك', 700)).toEqual(['تمام، ردك هيتنشر على فيسبوك']);
    expect(s.reply(1)).toMatchObject({ kind: 'admin', state: 'sent', text: 'آسفين جدًا، هنتواصل معاك' });
  });

  it("ENG-05: a reply not sent 10 minutes before the window closes is late: never sent, and the admin is told with the link", async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();
    s.at('2026-11-28T10:50:00Z');
    await s.press('dm-ok:1');

    expect(s.meta.sends()).toEqual([]);
    expect(s.reply(1)).toMatchObject({ state: 'late' });
    expect(s.alerts).toEqual([`الرد على رسالة من سارة محمد على فيسبوك مش هيتبعت: فيسبوك بتسمح بالرد على الرسايل لحد 24 ساعة بس من آخر رسالة من سارة محمد. رد بنفسك من المحادثة (${LINK})`]);
    expect(s.answers).toEqual(['الرد ده مش هيتبعت: فات ميعاد الرد على الرسالة دي']);
    expect(s.tg.of('editMessageReplyMarkup')).toHaveLength(2);
  });

  it("ENG-05: the window runs from the sender's newest message, so an older message's reply still goes", async () => {
    const s = setup({ instagram: false, sort: async (text) => (text === 'تمام' ? 'other' : 'question') });
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();
    s.at('2026-11-28T10:00:00Z');
    s.meta.conversations.messenger = [messenger(said('m_2', 'تمام', '2026-11-28T09:00:00.000Z'), said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.check();
    s.at('2026-11-28T11:00:00Z');
    await s.press('dm-ok:1');

    expect(s.reply(1)).toMatchObject({ state: 'sent' });
    expect(s.alerts).toEqual([]);
  });

  it('ENG-05: after the stop no Meta call nor any message is made', async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await s.messages.stop();
    await s.messages.check();
    expect(s.meta.calls).toEqual([]);
    expect(s.told()).toEqual([]);
  });
});

describe('ENG-08 a message reply shows when its window ends, with a reminder before', () => {
  const question = () => messenger(said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'));
  const reminded = (s: ReturnType<typeof setup>) => s.db.prepare('SELECT reminded_at FROM message_replies WHERE id = 1').get() as { reminded_at: string | null };
  const toApprove = 'ميعاد الرد على رسالة من سارة محمد على فيسبوك بيقفل 2026-11-28 12:50، والرد لسه مستني موافقتك: دوس "انشر الرد ✅" أو ابعت ردك على رسالة البوت قبل كده';

  it("ENG-08: the bot's message of a waiting reply says until when it can be sent, 10 minutes before 24 hours from the person's last message", async () => {
    const s = setup({ instagram: false, sort: async () => 'negative' });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    const text = String(s.told()[0]!.payload.text);
    expect(text).toContain('رسالة على فيسبوك محتاجة ردك');
    expect(text.split('\n\n')[0]!.split('\n')).toEqual(['رسالة على فيسبوك محتاجة ردك', `المحادثة: ${LINK}`, 'من سارة محمد · 2026-11-27 13:00', 'تقدر ترد لحد 2026-11-28 12:50']);
  });

  it('ENG-08: 2 hours before, a reply still waiting gets one reminder with the person and the platform, kept so it never comes twice', async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T08:49:00Z');
    await s.messages.check();
    expect(s.alerts).toEqual([]);
    s.at('2026-11-28T08:50:00Z');
    await s.messages.check();
    s.at('2026-11-28T09:30:00Z');
    await s.messages.check();

    expect(s.alerts).toEqual([toApprove]);
    expect(reminded(s).reminded_at).toBe('2026-11-28T08:50:00.000Z');
    expect(s.logs).toContain('info Message replies: reply 1 to a message on facebook reminded, its window ends 2026-11-28 12:50');
  });

  it("ENG-08: one the admin must write is reminded that it needs the admin's reply", async () => {
    const s = setup({ instagram: false, sort: async () => 'negative' });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T09:00:00Z');
    await s.messages.check();
    expect(s.alerts).toEqual(['ميعاد الرد على رسالة من سارة محمد على فيسبوك بيقفل 2026-11-28 12:50، والرسالة لسه محتاجة ردك: ابعت ردك على رسالة البوت قبل كده']);
  });

  it('ENG-08: none for a reply already decided: sent, left without a reply, or approved and held by its platform switched off', async () => {
    const sent = setup({ instagram: false });
    sent.meta.conversations.messenger = [question()];
    await sent.messages.check();
    await sent.press('dm-ok:1');
    const dropped = setup({ instagram: false });
    dropped.meta.conversations.messenger = [question()];
    await dropped.messages.check();
    await dropped.press('dm-no:1');
    const held = setup({ instagram: false });
    held.meta.conversations.messenger = [question()];
    await held.messages.check();
    held.posts.setPlatformSwitch('facebook', false);
    await held.press('dm-ok:1');

    for (const s of [sent, dropped, held]) {
      s.at('2026-11-28T09:00:00Z');
      await s.messages.check();
      expect(s.alerts).toEqual([]);
    }
    expect([sent, dropped, held].map((s) => s.reply(1)!.state)).toEqual(['sent', 'dropped', 'approved']);
  });

  it('ENG-08: a window that closed while the program was off gets no reminder, only the notice that the reply is late', async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T11:00:00Z');
    await s.messages.check();

    expect(s.alerts).toEqual([`الرد على رسالة من سارة محمد على فيسبوك مش هيتبعت: فيسبوك بتسمح بالرد على الرسايل لحد 24 ساعة بس من آخر رسالة من سارة محمد. رد بنفسك من المحادثة (${LINK})`]);
    expect(reminded(s).reminded_at).toBeNull();
  });

  it("ENG-08: a reminder moment missed while the program was off comes at the next check while the window is open; a newer message from the person moves it", async () => {
    const missed = setup({ instagram: false });
    missed.meta.conversations.messenger = [question()];
    await missed.messages.check();
    missed.at('2026-11-28T10:30:00Z');
    await missed.messages.check();
    expect(missed.alerts).toEqual([toApprove]);

    const moved = setup({ instagram: false, sort: async (text) => (text === 'تمام' ? 'other' : 'question') });
    moved.meta.conversations.messenger = [question()];
    await moved.messages.check();
    moved.at('2026-11-28T09:30:00Z');
    moved.meta.conversations.messenger = [messenger(said('m_2', 'تمام', '2026-11-28T09:00:00.000Z'), said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await moved.messages.check();
    expect(moved.alerts).toEqual([]);
    moved.at('2026-11-29T06:50:00Z');
    await moved.messages.check();
    expect(moved.alerts).toEqual([toApprove.replace('2026-11-28 12:50', '2026-11-29 10:50')]);
  });

  // Another person's message, whose reply's approval message goes out in the same round.
  const other = (at: string) => ({ ...messenger(said('m_9', 'الكراسة بكام؟', at, { id: '9002', name: 'أحمد علي' })), id: 't_2' });
  const lateNotice = `الرد على رسالة من سارة محمد على فيسبوك مش هيتبعت: فيسبوك بتسمح بالرد على الرسايل لحد 24 ساعة بس من آخر رسالة من سارة محمد. رد بنفسك من المحادثة (${LINK})`;

  it('ENG-08: a window that closes while the round waits for Telegram gets the late notice, not a reminder (RV116-01)', async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T10:49:00Z');
    s.meta.conversations.messenger = [question(), other('2026-11-28T10:40:00.000Z')];
    s.tg.hooks.before = (method) => void (method === 'sendMessage' && s.at('2026-11-28T10:51:00Z'));
    await s.messages.check();

    expect(s.alerts).toEqual([lateNotice]);
    expect(s.reply(1)!.state).toBe('late');
    expect(reminded(s).reminded_at).toBeNull();
  });

  it('ENG-08: a reminder whose alert could not be kept is not marked, and comes at the next check (RV116-02)', async () => {
    const s = setup({ instagram: false, failAlerts: 1 });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T08:50:00Z');
    await s.messages.check();
    expect(s.alerts).toEqual([]);
    expect(reminded(s).reminded_at).toBeNull();
    s.at('2026-11-28T08:55:00Z');
    await s.messages.check();

    expect(s.alerts).toEqual([toApprove]);
    expect(reminded(s).reminded_at).toBe('2026-11-28T08:55:00.000Z');
  });

  it("ENG-08: Telegram failing like the network for another reply's message still leaves the reminder (RV116-03)", async () => {
    const s = setup({ instagram: false });
    s.meta.conversations.messenger = [question()];
    await s.messages.check();
    s.at('2026-11-28T08:50:00Z');
    s.meta.conversations.messenger = [question(), other('2026-11-28T08:40:00.000Z')];
    s.tg.hooks.before = (method) => {
      if (method === 'sendMessage') throw new Error('fetch failed');
    };
    await s.messages.check();

    expect(s.alerts).toEqual([toApprove]);
    expect(s.logs.some((l) => l.includes('a round could not finish') && l.includes('fetch failed'))).toBe(true);
  });

  it('ENG-08: after a restart on the same database, or a newer message after the reminder, it does not come again (RV116-04)', async () => {
    const first = setup({ instagram: false, sort: async (text) => (text === 'تمام' ? 'other' : 'question') });
    first.meta.conversations.messenger = [question()];
    await first.messages.check();
    first.at('2026-11-28T08:50:00Z');
    await first.messages.check();
    expect(first.alerts).toEqual([toApprove]);
    await first.messages.stop();

    // Started again on the same database; the person wrote again after the reminder, moving the window a day later.
    const again = setup({ instagram: false, db: first.db, now: new Date('2026-11-28T09:30:00Z'), sort: async (text) => (text === 'تمام' ? 'other' : 'question') });
    again.meta.conversations.messenger = [messenger(said('m_2', 'تمام', '2026-11-28T09:00:00.000Z'), said('m_1', 'آخر ميعاد إمتى؟', '2026-11-27T11:00:00.000Z'))];
    await again.messages.check();
    again.at('2026-11-29T06:50:00Z');
    await again.messages.check();
    again.at('2026-11-29T08:30:00Z');
    await again.messages.check();

    expect(again.alerts).toEqual([]);
    expect(again.reply(1)!.state).toBe('waiting');
    expect(reminded(again).reminded_at).toBe('2026-11-28T08:50:00.000Z');
  });
});
