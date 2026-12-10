import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HttpError } from 'grammy';
import type { Update } from 'grammy/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../src/engine/db/database.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { IdeaActions } from '../src/engine/posts/actions.ts';
import { createPosts, type Post } from '../src/engine/posts/posts.ts';
import { createApprovalBot, whoOf } from '../src/engine/telegram/bot.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';
import { BOT_INFO, TOKEN } from './fixtures/telegram.ts';

const ADMIN = 111;
const OTHER_ADMIN = 222;

interface Call {
  method: string;
  payload: Record<string, unknown>;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * A bot on a fake Telegram: every call is recorded and answered; `refused` makes Telegram refuse a method for a chat
 * (403 unless `codes` gives another), `incoming` holds the updates its polling gets next, `hold` keeps every sendMessage
 * waiting until the function it returns is called. Alerts are sent as once the program's board listens, unless `held`.
 */
function setup(options: { actions?: IdeaActions; image?: boolean; chats?: number[]; db?: Db; held?: boolean; selfApprove?: true | ((post: Post) => string | null) } = {}) {
  const db = options.db ?? postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const logs: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  const holds = options.selfApprove;
  // APPROVAL=off (APR-15): the program approves what it can before each offer, held by `selfApprove` when it is a function.
  const selfApprove = holds ? { selfApprove: () => void posts.selfApprove(holds === true ? undefined : holds) } : {};
  const approval = createApprovalBot({ token: TOKEN, chatIds: (options.chats ?? [ADMIN, OTHER_ADMIN]).map(String), db, posts, actions: options.actions, log, config: { botInfo: BOT_INFO }, now: () => clock, ...selfApprove });

  const calls: Call[] = [];
  const refused = new Map<string, string>();
  const codes = new Map<string, number>();
  const incoming: Update[] = [];
  let confirmFails = false;
  let down: Error | null = null;
  let gate: Promise<void> | null = null;
  let nextMessage = 500;
  approval.bot.api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    calls.push({ method, payload: p });
    if (gate && method === 'sendMessage') await gate;
    if (down) throw down;
    if (method === 'getUpdates') {
      // The stop confirms the updates taken with one last call of limit 1.
      if (p.limit === 1 && confirmFails) throw new Error('network down');
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: true, result: incoming.splice(0) } as never;
    }
    const key = `${method} ${String(p.chat_id)}`;
    const description = refused.get(key);
    if (description) return { ok: false, error_code: codes.get(key) ?? 403, description } as never;
    const result = method === 'sendMessage' || method === 'sendPhoto' ? { message_id: nextMessage++, date: 0, chat: { id: Number(p.chat_id), type: 'private' } } : true;
    return { ok: true, result } as never;
  });
  if (!options.held) approval.openAlerts();

  let image = 'C:/nowhere/1.png';
  if (options.image) {
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-bot-'));
    dirs.push(dir);
    image = path.join(dir, '1.png');
    writeFileSync(image, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }
  const create = (over = {}) => posts.create(ready({ image, ...over }));

  let update = 1;
  const chatOf = (id: number) => ({ id, type: 'private' as const, first_name: 'Admin' });
  const pressUpdate = (data: string, chat = ADMIN, messageId = 500) =>
    ({
      update_id: update++,
      callback_query: { id: `q${update}`, from: { id: chat, is_bot: false, first_name: 'Admin' }, chat_instance: 'c', data, message: { message_id: messageId, date: 0, chat: chatOf(chat), text: 'x' } },
    }) as Update;
  const press = (data: string, chat = ADMIN, messageId = 500) => approval.bot.handleUpdate(pressUpdate(data, chat, messageId));
  const say = (text: string, chat = ADMIN) =>
    approval.bot.handleUpdate({
      update_id: update++,
      message: { message_id: 1, date: 0, chat: chatOf(chat), from: { id: chat, is_bot: false, first_name: 'Admin' }, text, entities: [{ type: 'bot_command', offset: 0, length: text.length }] },
    } as Update);

  const of = (method: string) => calls.filter((c) => c.method === method);
  const states = (id: number) => Object.fromEntries(posts.get(id)!.targets.map((t) => [t.platform, t.state]));
  const keys = (call: Call) =>
    ((call.payload.reply_markup as { inline_keyboard: { text: string; callback_data: string }[][] }).inline_keyboard.flat()).map((b) => b.callback_data);
  return {
    db, posts, approval, calls, logs, refused, codes, incoming, of, states, keys, create, press, pressUpdate, say,
    failConfirm: () => (confirmFails = true),
    at: (local: string) => (clock = new Date(local)),
    goDown: (err: Error | null) => (down = err),
    clear: () => calls.splice(0),
    hold: () => {
      let release = () => {};
      gate = new Promise<void>((resolve) => (release = resolve));
      return () => {
        gate = null;
        release();
      };
    },
  };
}

describe('APR-02 the bot sends each post waiting for approval', () => {
  it('to every admin chat, once per revision: the image, then the post with its times, captions and buttons', async () => {
    const { approval, of, keys, create } = setup({ image: true, actions: { swap: async () => null } });
    const id = create();
    await approval.offer();
    await approval.offer();

    expect(of('sendPhoto').map((c) => [c.payload.chat_id, c.payload.caption])).toEqual([
      ['111', `بوست ${id} · نسخة 1`],
      ['222', `بوست ${id} · نسخة 1`],
    ]);
    const messages = of('sendMessage');
    expect(messages.map((c) => c.payload.chat_id)).toEqual(['111', '222']);
    expect(messages[0]!.payload.text).toBe(
      [
        `بوست ${id} · نسخة 1: مستني موافقتك`,
        'tender · tender 501',
        'تليجرام: 2026-11-27 10:00',
        'فيسبوك: 2026-11-27 10:00',
        'آخره 2026-11-28 23:59',
        '',
        '— تليجرام —',
        'كابشن تليجرام',
        '',
        '— فيسبوك —',
        'كابشن فيسبوك',
      ].join('\n'),
    );
    expect(keys(messages[0]!)).toEqual([`approve:${id}:1`, `ask-reject:${id}:1`, `swap:${id}:1`]);
  });

  it('PUB-01 sends a post made with no image (the digest) as its message alone, with no note of a missing image', async () => {
    const { approval, of, create } = setup();
    create({ image: '', captions: { telegram: 'مناقصات النهارده' }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] });
    await approval.offer();
    expect(of('sendPhoto')).toEqual([]);
    const text = String(of('sendMessage')[0]!.payload.text);
    expect(text).not.toContain('صورة البوست');
    expect(text).toContain('مناقصات النهارده');
  });

  it('names the post as the idea describes it, shows a caption shared by platforms once, and has no swap button without the idea', async () => {
    const { approval, of, keys, create } = setup({ actions: { describe: (p) => `مناقصة ${p.items[0]!.id}` } });
    const id = create({ captions: { telegram: 'نفس الكابشن', facebook: 'نفس الكابشن' } });
    await approval.offer();
    const text = String(of('sendMessage')[0]!.payload.text);
    expect(text).toContain('مناقصة 501');
    expect(text).toContain('(صورة البوست مش موجودة على الجهاز: بص عليه في البورد)');
    expect(text.endsWith('— تليجرام، فيسبوك —\nنفس الكابشن')).toBe(true);
    expect(of('sendPhoto')).toEqual([]);
    expect(keys(of('sendMessage')[0]!)).toEqual([`approve:${id}:1`, `ask-reject:${id}:1`]);
  });

  it('cuts a post longer than a Telegram message, and says the rest is on the board', async () => {
    const { approval, of, create } = setup({ chats: [ADMIN] });
    // Each caption within its platform's limit (FIX-01), the message with them all longer than Telegram takes.
    create({ captions: { telegram: 'ك', facebook: 'ف'.repeat(5000) } });
    await approval.offer();
    const text = String(of('sendMessage')[0]!.payload.text);
    expect(text).toHaveLength(4096);
    expect(text.endsWith('\n… (الباقي على البورد)')).toBe(true);
  });

  it('sends nothing for a post with nothing waiting', async () => {
    const { approval, posts, calls, create } = setup();
    const id = create();
    posts.approve(id, 1, 'board', 'board');
    await approval.offer();
    expect(calls).toEqual([]);
  });
});

describe('APR-02 a press updates the same post the board shows', () => {
  it('approve: the post is approved by the bot, the admin is told, and the buttons come off in every chat', async () => {
    const { db, approval, of, states, create, press, clear } = setup();
    const id = create();
    await approval.offer();
    clear();
    await press(`approve:${id}:1`);

    expect(states(id)).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(db.prepare("SELECT source FROM events WHERE action = 'approved'").all()).toEqual([{ source: 'bot' }, { source: 'bot' }]);
    expect(of('answerCallbackQuery')[0]!.payload.text).toBe(`البوست ${id} اتوافق عليه على تليجرام، فيسبوك`);
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([[ADMIN, `البوست ${id} اتوافق عليه على تليجرام، فيسبوك`]]);
    expect(of('editMessageReplyMarkup').map((c) => [c.payload.chat_id, c.payload.message_id])).toEqual([
      ['111', 500],
      ['222', 501],
    ]);
    await approval.offer();
    expect(of('editMessageReplyMarkup')).toHaveLength(2);
  });

  it('reject asks first; back gives the buttons again; yes rejects', async () => {
    const { approval, of, keys, states, create, press, clear } = setup();
    const id = create();
    await approval.offer();
    clear();
    await press(`ask-reject:${id}:1`);
    expect(keys(of('editMessageReplyMarkup')[0]!)).toEqual([`reject:${id}:1`, `back:${id}:1`]);
    await press(`back:${id}:1`);
    expect(keys(of('editMessageReplyMarkup')[1]!)).toEqual([`approve:${id}:1`, `ask-reject:${id}:1`]);
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    await press(`reject:${id}:1`);
    expect(states(id)).toEqual({ telegram: 'rejected', facebook: 'rejected' });
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id} اترفض`);
  });

  it('a change on the board sends the new revision and takes the old buttons off; an old button is refused and told', async () => {
    const { approval, posts, of, keys, states, create, press, clear } = setup({ chats: [ADMIN] });
    const id = create();
    await approval.offer();
    posts.setCaption(id, 1, 'telegram', 'كابشن جديد', 'board');
    clear();
    await approval.offer();
    expect(of('editMessageReplyMarkup').map((c) => c.payload.message_id)).toEqual([500]);
    expect(keys(of('sendMessage')[0]!)[0]).toBe(`approve:${id}:2`);
    expect(String(of('sendMessage')[0]!.payload.text)).toContain('كابشن جديد');

    await press(`approve:${id}:1`);
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id} اتغيّر من ساعة ما فتحته (بقى نسخة 2 مش 1): بص عليه تاني`);
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    await press(`ask-reject:${id}:1`);
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id} اتغيّر: بص على آخر رسالة ليه`);
  });

  it("swap: the idea's new tender becomes a new revision, sent again", async () => {
    const { approval, posts, of, keys, create, press, clear } = setup({
      chats: [ADMIN],
      actions: { swap: async () => ({ items: [{ kind: 'tender', id: '777' }], captions: { telegram: 'بديل', facebook: 'بديل' } }) },
    });
    const id = create();
    await approval.offer();
    clear();
    await press(`swap:${id}:1`);
    expect(posts.get(id)!.items).toEqual([{ kind: 'tender', id: '777' }]);
    expect(of('answerCallbackQuery')[0]!.payload.text).toBe(`البوست ${id} اتبدّل`);
    const sent = of('sendMessage').filter((c) => c.payload.reply_markup);
    expect(keys(sent[0]!)[0]).toBe(`approve:${id}:2`);
  });

  it('an approval after its deadline is refused and told, as on the board (APR-03)', async () => {
    const { approval, states, of, create, press, at } = setup();
    const id = create();
    await approval.offer();
    at('2026-11-27T09:45');
    await press(`approve:${id}:1`);
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id}: فات ميعاد الموافقة على تليجرام، فيسبوك، فمتوافقش عليه`);
    expect(states(id)).toEqual({ telegram: 'expired', facebook: 'expired' });
  });

  it('a button the bot never made is answered and does nothing', async () => {
    const { of, states, create, press } = setup();
    const id = create();
    await press(`approve:${id}`);
    expect(of('answerCallbackQuery')).toHaveLength(1);
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
  });
});

describe('APR-14 a press through the bot records who pressed it', () => {
  const asPerson = (update: Update, from: Record<string, unknown>) =>
    ({ ...update, callback_query: { ...update.callback_query!, from: { id: OTHER_ADMIN, is_bot: false, ...from } } }) as Update;
  const detailsOf = (db: Db, action: string) =>
    (db.prepare('SELECT detail FROM events WHERE action = ? ORDER BY id').all(action) as { detail: string | null }[]).map((r) => (r.detail ? JSON.parse(r.detail) : null));

  it('APR-14 approve and reject record the Telegram name, @username and chat of the person who pressed', async () => {
    const { db, approval, states, create, pressUpdate } = setup();
    const approved = create();
    const rejected = create();
    await approval.offer();
    await approval.bot.handleUpdate(asPerson(pressUpdate(`approve:${approved}:1`, OTHER_ADMIN), { first_name: 'أحمد', last_name: 'علي', username: 'ahmed_x' }));
    await approval.bot.handleUpdate(asPerson(pressUpdate(`reject:${rejected}:1`, OTHER_ADMIN), { first_name: 'منى' }));
    expect(states(approved)).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(states(rejected)).toEqual({ telegram: 'rejected', facebook: 'rejected' });
    const who = { chat: '222', name: 'أحمد علي', username: 'ahmed_x' };
    expect(detailsOf(db, 'approved')).toEqual([{ by: 'bot', who }, { by: 'bot', who }]);
    expect(detailsOf(db, 'rejected')).toEqual([{ who: { chat: '222', name: 'منى', username: null } }, { who: { chat: '222', name: 'منى', username: null } }]);
  });

  it('APR-14 a swap records who pressed it; the same bot then records the next person, not the first', async () => {
    const { db, approval, create, pressUpdate } = setup({
      chats: [ADMIN, OTHER_ADMIN],
      actions: { swap: async () => ({ items: [{ kind: 'tender', id: '777' }], captions: { telegram: 'بديل', facebook: 'بديل' } }) },
    });
    const id = create();
    await approval.offer();
    await approval.bot.handleUpdate(asPerson(pressUpdate(`swap:${id}:1`, OTHER_ADMIN), { first_name: 'أحمد', username: 'ahmed_x' }));
    await approval.bot.handleUpdate({ ...pressUpdate(`approve:${id}:2`) });
    expect(detailsOf(db, 'item swapped').at(-1)).toMatchObject({ who: { chat: '222', name: 'أحمد', username: 'ahmed_x' } });
    expect(detailsOf(db, 'approved')[0]).toEqual({ by: 'bot', who: { chat: '111', name: 'Admin', username: null } });
  });

  it('APR-14 an approval on the board records no person', async () => {
    const { db, posts, create } = setup();
    const id = create();
    posts.approve(id, 1, 'board', 'board');
    expect(detailsOf(db, 'approved')).toEqual([{ by: 'board' }, { by: 'board' }]);
  });
});

describe('APR-14 whoOf', () => {
  const ctx = (from: Record<string, unknown> | undefined, chat?: number) =>
    ({ from: from ? { id: 5, is_bot: false, first_name: '', ...from } : undefined, chat: chat === undefined ? undefined : { id: chat, type: 'private', first_name: 'x' } }) as Parameters<typeof whoOf>[0];

  it('APR-14 joins the first and last name, collapses spaces and cuts a long name to 64 characters', () => {
    expect(whoOf(ctx({ first_name: '  أحمد \n', last_name: ' علي  ', username: 'ahmed_x' }, 222))).toEqual({ chat: '222', name: 'أحمد علي', username: 'ahmed_x' });
    const long = whoOf(ctx({ first_name: '😀'.repeat(100) }, 222));
    expect([...long.name!]).toHaveLength(64);
  });

  it('APR-14 no name nor username gives nulls; no chat falls back to the person ID', () => {
    expect(whoOf(ctx({ first_name: '   ' }, 222))).toEqual({ chat: '222', name: null, username: null });
    expect(whoOf(ctx({ first_name: 'منى' }))).toEqual({ chat: '5', name: 'منى', username: null });
  });
});

describe('APR-02 only the admin chats are answered', () => {
  it('a press or a message from another chat changes nothing, gets no answer, and its ID is logged', async () => {
    const { calls, logs, states, create, press, say } = setup();
    const id = create();
    await press(`approve:${id}:1`, 999);
    await say('/start', 999);
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    expect(calls).toEqual([]);
    expect(logs).toEqual(['warn Telegram: ignored an update from chat 999, not in TELEGRAM_CHAT_IDS', 'warn Telegram: ignored an update from chat 999, not in TELEGRAM_CHAT_IDS']);
  });

  it('/start from an admin chat is answered', async () => {
    const { of, say } = setup();
    await say('/start');
    expect(of('sendMessage').map((c) => c.payload.chat_id)).toEqual([ADMIN]);
  });
});

describe('APR-02 when Telegram fails', () => {
  it('a chat Telegram refuses is logged once and the other chat still gets the post; it is sent once the chat works', async () => {
    const { approval, logs, of, refused, create, clear } = setup();
    const id = create();
    refused.set('sendMessage 111', 'Forbidden: bot was blocked by the user');
    await approval.offer();
    await approval.offer();
    expect(of('sendMessage').filter((c) => c.payload.chat_id === '222')).toHaveLength(1);
    expect(logs.filter((l) => l.startsWith('error'))).toEqual([
      `error Telegram: post ${id} could not be sent to chat 111: Call to 'sendMessage' failed! (403: Forbidden: bot was blocked by the user)`,
    ]);
    refused.clear();
    clear();
    await approval.offer();
    expect(of('sendMessage').map((c) => c.payload.chat_id)).toEqual(['111']);
  });

  it('no network: nothing is recorded as sent, it is logged once, and the post goes when the network is back', async () => {
    const { db, approval, logs, of, create, goDown, clear } = setup({ chats: [ADMIN] });
    create();
    goDown(new Error(`request to https://api.telegram.org/bot${TOKEN}/sendMessage failed`));
    await approval.offer();
    await approval.offer();
    expect(db.prepare('SELECT COUNT(*) AS n FROM bot_messages').get()).toEqual({ n: 0 });
    const errors = logs.filter((l) => l.startsWith('error'));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('bot<token>/sendMessage');
    expect(errors.join('\n')).not.toContain(TOKEN);
    goDown(null);
    clear();
    await approval.offer();
    expect(of('sendMessage')).toHaveLength(1);
  });

  it('alerts go to every admin chat; a chat that cannot be reached is logged', async () => {
    const { approval, of, logs, refused } = setup();
    refused.set('sendMessage 222', 'Bad Request: chat not found');
    await approval.alert('الجلب فشل');
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([
      ['111', '⚠️ الجلب فشل'],
      ['222', '⚠️ الجلب فشل'],
    ]);
    expect(logs).toEqual(["error Telegram: an alert could not be sent to chat 222; kept and tried again every minute: Call to 'sendMessage' failed! (403: Bad Request: chat not found)"]);
  });

  it('EXT-02: a plain message goes to every admin chat with no alert mark; it is taken while any chat got it', async () => {
    const { approval, of, logs, refused } = setup();
    refused.set('sendMessage 222', 'Bad Request: chat not found');
    expect(await approval.tell('📊 تقرير الأسبوع')).toBe(true);
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([
      ['111', '📊 تقرير الأسبوع'],
      ['222', '📊 تقرير الأسبوع'],
    ]);
    expect(logs).toEqual(["error Telegram: a message could not be sent to chat 222: Call to 'sendMessage' failed! (403: Bad Request: chat not found)"]);
    refused.set('sendMessage 111', 'Bad Request: chat not found');
    expect(await approval.tell('📊 تقرير الأسبوع')).toBe(false);
  });
});

describe('APR-02 review batch 19', () => {
  it('stop waits for a press still being handled, and nothing is sent after it (RV19-01)', async () => {
    let started = false;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { approval, posts, calls, incoming, create, pressUpdate, clear } = setup({
      chats: [ADMIN],
      actions: {
        swap: async () => {
          started = true;
          await held;
          return { items: [{ kind: 'tender', id: '777' }], captions: { telegram: 'بديل', facebook: 'بديل' } };
        },
      },
    });
    const id = create();
    await approval.offer();
    incoming.push(pressUpdate(`swap:${id}:1`));
    approval.start();
    await vi.waitFor(() => expect(started).toBe(true));

    let stopped = false;
    const stopping = approval.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(stopped).toBe(false);
    release();
    await stopping;
    expect(posts.get(id)!.items).toEqual([{ kind: 'tender', id: '777' }]);

    clear();
    await approval.offer();
    expect(calls).toEqual([]);
  });

  it('Telegram not answering the stop is logged and the stop still ends (RV19-06)', async () => {
    const { approval, logs, failConfirm } = setup();
    approval.start();
    await vi.waitFor(() => expect(logs).toContain('info Telegram bot @tendershare_test_bot started'));
    failConfirm();
    await approval.stop();
    expect(logs.at(-1)).toMatch(/^warn Telegram: stopping could not tell Telegram which updates were taken; .*network down/);
  });

  it('buttons Telegram could not take off for now (429) stay to do, and come off at the next round; a gone message is done (RV19-02)', async () => {
    const { db, approval, posts, of, refused, codes, create, clear } = setup();
    const id = create();
    await approval.offer();
    posts.approve(id, 1, 'board', 'board');
    refused.set('editMessageReplyMarkup 111', 'Too Many Requests: retry after 5');
    codes.set('editMessageReplyMarkup 111', 429);
    refused.set('editMessageReplyMarkup 222', 'Bad Request: message to edit not found');
    codes.set('editMessageReplyMarkup 222', 400);
    await approval.offer();
    const open = () => db.prepare('SELECT chat_id FROM bot_messages WHERE closed_at IS NULL').all();
    expect(open()).toEqual([{ chat_id: '111' }]);

    refused.clear();
    clear();
    await approval.offer();
    expect(of('editMessageReplyMarkup').map((c) => c.payload.chat_id)).toEqual(['111']);
    expect(open()).toEqual([]);
  });

  it('a photo sent whose message failed is not sent again with the message (RV19-03)', async () => {
    const { approval, of, refused, codes, create, clear } = setup({ image: true, chats: [ADMIN] });
    create();
    refused.set('sendMessage 111', 'Internal Server Error');
    codes.set('sendMessage 111', 500);
    await approval.offer();
    expect(of('sendPhoto')).toHaveLength(1);
    refused.clear();
    clear();
    await approval.offer();
    expect(of('sendPhoto')).toHaveLength(0);
    expect(of('sendMessage')).toHaveLength(1);
  });

  it('an image that cannot be read costs only its photo: the post goes without it, and the next post still goes (RV19-04)', async () => {
    const { approval, of, logs, create } = setup({ chats: [ADMIN] });
    const folder = mkdtempSync(path.join(tmpdir(), 'tendershare-bot-'));
    dirs.push(folder);
    const unreadable = path.join(folder, 'a-folder.png');
    mkdirSync(unreadable);
    const first = create({ image: unreadable });
    const second = create({ items: [{ kind: 'tender', id: '502' }] });
    await approval.offer();
    await approval.offer();
    const texts = of('sendMessage').map((c) => String(c.payload.text));
    expect(texts.map((t) => t.split(' ')[1])).toEqual([String(first), String(second)]);
    expect(texts[0]).toContain('(صورة البوست مش موجودة على الجهاز: بص عليه في البورد)');
    expect(logs.filter((l) => l.startsWith('error'))).toEqual([expect.stringMatching(new RegExp(`^error Telegram: the image of post ${first} could not be read; sent without it: `))]);
  });

  it('a late "back" on a message whose buttons came off does not give them back (RV19-05)', async () => {
    const { approval, posts, of, keys, create, press, clear } = setup({ chats: [ADMIN] });
    const id = create();
    await approval.offer();
    await press(`ask-reject:${id}:1`);
    posts.approve(id, 1, 'board', 'board');
    await approval.offer();
    clear();
    await press(`back:${id}:1`);
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id} مبقاش مستني موافقتك`);
    expect(of('editMessageReplyMarkup').map(keys)).toEqual([[]]);
  });
});

describe("EXT-01 the bot shows a post's story (ADR-051, ADR-052)", () => {
  it("lists each story's time under its post's, gives it no caption of its own, and approves it with its post", async () => {
    const { approval, posts, of, create, press, clear } = setup({ image: true, chats: [ADMIN] });
    const id = create({
      storyImage: 'C:/nowhere/1-story.png',
      targets: [
        { platform: 'telegram', at: '2026-11-27T10:00' },
        { platform: 'facebook', at: '2026-11-27T10:00' },
        { platform: 'instagram', at: '2026-11-27T10:00' },
      ],
    });
    await approval.offer();
    expect(of('sendPhoto')).toHaveLength(1);
    expect(of('sendMessage')[0]!.payload.text).toBe(
      [
        `بوست ${id} · نسخة 1: مستني موافقتك`,
        'tender · tender 501',
        'تليجرام: 2026-11-27 10:00',
        'فيسبوك: 2026-11-27 10:00',
        'ستوري فيسبوك: 2026-11-27 10:01',
        'إنستجرام: 2026-11-27 10:00',
        'ستوري إنستجرام: 2026-11-27 10:01',
        'آخره 2026-11-28 23:59',
        '',
        '— تليجرام —',
        'كابشن تليجرام',
        '',
        '— فيسبوك —',
        'كابشن فيسبوك',
        '',
        '— إنستجرام —',
        'كابشن إنستجرام',
      ].join('\n'),
    );
    clear();
    await press(`approve:${id}:1`);
    expect(of('answerCallbackQuery')[0]!.payload.text).toBe(`البوست ${id} اتوافق عليه على تليجرام، فيسبوك، ستوري فيسبوك، إنستجرام، ستوري إنستجرام`);
    expect(posts.get(id)!.targets.map((t) => `${t.platform} ${t.format} ${t.state} ${t.approvedBy}`)).toEqual([
      'telegram feed approved bot',
      'facebook feed approved bot',
      'facebook story approved bot',
      'instagram feed approved bot',
      'instagram story approved bot',
    ]);
  });
});

/** A network failure as grammY gives it, with node-fetch's system error inside */
const offline = (code: string) => new HttpError("Network request for 'sendMessage' failed!", Object.assign(new Error(`request failed, reason: ${code}`), { code }));
const alertRows = (db: Db) => db.prepare('SELECT chat_id AS chat, text, state, tries FROM alerts ORDER BY id').all();

describe('APR-11 alerts are kept until Telegram answers (ADR-070)', () => {
  it('APR-11 network down then back: kept, logged once, then sent in order, each saying it is late and when it happened', async () => {
    const { db, approval, logs, of, at, goDown, clear } = setup({ chats: [ADMIN] });
    goDown(offline('ENOTFOUND'));
    at('2026-11-27T08:30');
    await approval.alert('الأول');
    at('2026-11-27T09:30');
    await approval.alert('التاني');
    await approval.alert('التالت');
    await approval.sendKept();
    expect(alertRows(db)).toEqual([
      { chat: '111', text: 'الأول', state: 'waiting', tries: 4 },
      { chat: '111', text: 'التاني', state: 'waiting', tries: 0 },
      { chat: '111', text: 'التالت', state: 'waiting', tries: 0 },
    ]);
    expect(logs).toEqual(["error Telegram: an alert could not be sent to chat 111; kept and tried again every minute: Network request for 'sendMessage' failed!"]);

    goDown(null);
    clear();
    at('2026-11-27T11:30');
    await approval.sendKept();
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual([
      '⚠️ تنبيه متأخر، حصل 2026-11-27 08:30:\nالأول',
      '⚠️ تنبيه متأخر، حصل 2026-11-27 09:30:\nالتاني',
      '⚠️ تنبيه متأخر، حصل 2026-11-27 09:30:\nالتالت',
    ]);
    expect(logs.at(-1)).toBe('info Telegram: 3 alert(s) kept since 2026-11-27 08:30 went to chat 111 at 2026-11-27 11:30');
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sent', 'sent', 'sent']);

    clear();
    await approval.sendKept();
    await approval.alert('جديد');
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ جديد']);
  });

  it('APR-11 a restart between: the alerts not sent go after it; one the stop cut off while sending is never sent again', async () => {
    const first = setup({ chats: [ADMIN] });
    first.goDown(offline('EAI_AGAIN'));
    first.at('2026-11-27T09:30');
    await first.approval.alert('قبل الريستارت');
    await first.approval.alert('اتقطع وهو بيتبعت');
    first.db.prepare("UPDATE alerts SET state = 'sending' WHERE text = 'اتقطع وهو بيتبعت'").run();
    await first.approval.stop();
    await first.approval.alert('بعد الوقفة');
    expect(first.logs.at(-1)).toBe('warn Telegram: an alert came after the bot stopped and was not sent: بعد الوقفة');

    const second = setup({ chats: [ADMIN], db: first.db });
    expect(second.logs).toEqual([
      'warn Telegram: an alert to chat 111 was being sent when the program stopped, and may have reached it or not; not sent again by itself: اتقطع وهو بيتبعت',
    ]);
    second.at('2026-11-27T10:00');
    await second.approval.sendKept();
    expect(second.of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ تنبيه متأخر، حصل 2026-11-27 09:30:\nقبل الريستارت']);
    expect(alertRows(first.db).map((r) => (r as { state: string }).state)).toEqual(['sent', 'unknown']);
  });

  it('APR-11 two chats with one failing: the other gets it at once; the failing one is logged once and gets it when it works', async () => {
    const { db, approval, logs, of, refused, codes, at, clear } = setup();
    refused.set('sendMessage 222', 'Too Many Requests: retry after 30');
    codes.set('sendMessage 222', 429);
    at('2026-11-27T09:30');
    await approval.alert('الجلب فشل');
    at('2026-11-27T09:31');
    await approval.sendKept();
    await approval.sendKept();
    expect(of('sendMessage').filter((c) => c.payload.chat_id === '111').map((c) => c.payload.text)).toEqual(['⚠️ الجلب فشل']);
    expect(logs.filter((l) => l.startsWith('error'))).toHaveLength(1);

    refused.clear();
    clear();
    at('2026-11-27T09:40');
    await approval.sendKept();
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([['222', '⚠️ تنبيه متأخر، حصل 2026-11-27 09:30:\nالجلب فشل']]);
    expect(alertRows(db)).toEqual([
      { chat: '111', text: 'الجلب فشل', state: 'sent', tries: 1 },
      { chat: '222', text: 'الجلب فشل', state: 'sent', tries: 4 },
    ]);
  });

  it('APR-11 a send whose answer was lost is not repeated by itself; the next alert still goes', async () => {
    for (const lost of [offline('ECONNRESET'), new Error("Request to 'sendMessage' timed out after 500 seconds")]) {
      const { db, approval, logs, of, at, goDown, clear } = setup({ chats: [ADMIN] });
      at('2026-11-27T09:30');
      goDown(lost);
      await approval.alert('يمكن وصل');
      goDown(null);
      clear();
      await approval.sendKept();
      expect(of('sendMessage')).toEqual([]);
      expect(logs.at(-1)).toMatch(/^error Telegram: an alert to chat 111 may have reached it or not \(.+\); not sent again by itself: ⚠️ يمكن وصل$/);
      await approval.alert('بعده');
      expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ بعده']);
      expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['unknown', 'sent']);
    }
  });

  it('APR-11 alerts kept more than 24 hours go in one summary message, the newer ones one by one after it', async () => {
    const { approval, of, at, goDown, clear } = setup({ chats: [ADMIN] });
    goDown(offline('ENETUNREACH'));
    at('2026-11-26T09:00');
    await approval.alert('قديم ١');
    at('2026-11-26T09:30');
    await approval.alert('قديم ٢');
    at('2026-11-27T09:00');
    await approval.alert('جديد');
    goDown(null);
    clear();
    at('2026-11-27T09:45');
    await approval.sendKept();
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual([
      '⚠️ تنبيهات اتأخرت أكتر من يوم (2):\n\n2026-11-26 09:00: قديم ١\n\n2026-11-26 09:30: قديم ٢',
      '⚠️ تنبيه متأخر، حصل 2026-11-27 09:00:\nجديد',
    ]);
  });

  it('APR-11 a summary longer than a Telegram message is cut and says the rest is in the log', async () => {
    const { approval, of, at, goDown, clear } = setup({ chats: [ADMIN] });
    goDown(offline('ENOTFOUND'));
    at('2026-11-25T09:00');
    for (let i = 0; i < 3; i++) await approval.alert('ن'.repeat(2000));
    goDown(null);
    clear();
    at('2026-11-27T09:00');
    await approval.sendKept();
    const [text] = of('sendMessage').map((c) => String(c.payload.text));
    expect(text).toHaveLength(4096);
    expect(text!.endsWith('\n… (الباقي في اللوج)')).toBe(true);
  });

  it('APR-11 RV81-02 nothing is sent nor settled before sending is opened: a second program only keeps', async () => {
    const { db, approval, logs, of, at } = setup({ chats: [ADMIN], held: true });
    db.prepare("INSERT INTO alerts (chat_id, text, happened_at, state) VALUES ('111', 'الأولاني بيبعته', '2026-11-27T07:59:00.000Z', 'sending')").run();
    at('2026-11-27T09:30');
    await approval.alert('من الانتهاء');
    expect(of('sendMessage')).toEqual([]);
    expect(logs).toEqual([]);
    await approval.sendKept();
    expect(of('sendMessage')).toEqual([]);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sending', 'waiting']);

    approval.openAlerts();
    approval.openAlerts();
    await approval.sendKept();
    expect(logs).toEqual(['warn Telegram: an alert to chat 111 was being sent when the program stopped, and may have reached it or not; not sent again by itself: الأولاني بيبعته']);
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ من الانتهاء']);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['unknown', 'sent']);
  });

  it('APR-11 RV82-04 a stopped bot opens nothing: the alerts a stop cut off are left for the next program', async () => {
    const { db, approval, logs } = setup({ chats: [ADMIN], held: true });
    db.prepare("INSERT INTO alerts (chat_id, text, happened_at, state) VALUES ('111', 'اتقطع', '2026-11-27T07:59:00.000Z', 'sending')").run();
    await approval.stop();
    approval.openAlerts();
    expect(logs).toEqual([]);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sending']);
  });

  it('APR-11 RV82-04 a row another program took is not sent; the summary it was in is left whole, and the other chat goes on', async () => {
    const { db, approval, of, at } = setup();
    for (const [chat, text, state] of [['111', 'قديم ١', 'waiting'], ['111', 'قديم ٢', 'sending'], ['222', 'للتاني', 'waiting']] as const) {
      db.prepare('INSERT INTO alerts (chat_id, text, happened_at, state) VALUES (?, ?, ?, ?)').run(chat, text, new Date('2026-11-25T09:00').toISOString(), state);
    }
    db.prepare("UPDATE alerts SET state = 'waiting' WHERE text = 'قديم ٢'").run();
    // Read as waiting, then taken by another program before this one claims it.
    db.exec("CREATE TRIGGER taken AFTER UPDATE OF state ON alerts WHEN NEW.text = 'قديم ١' AND NEW.state = 'sending' BEGIN UPDATE alerts SET state = 'sending' WHERE text = 'قديم ٢'; END");
    at('2026-11-27T09:00');
    await approval.sendKept();
    db.exec('DROP TRIGGER taken');
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([['222', '⚠️ تنبيه متأخر، حصل 2026-11-25 09:00:\nللتاني']]);
    expect(alertRows(db)).toEqual([
      { chat: '111', text: 'قديم ١', state: 'waiting', tries: 0 },
      { chat: '111', text: 'قديم ٢', state: 'waiting', tries: 0 },
      { chat: '222', text: 'للتاني', state: 'sent', tries: 1 },
    ]);
  });

  it('APR-11 RV81-05 rounds asked at once send each alert once, in order', async () => {
    const { db, approval, of, at, goDown, clear, hold } = setup({ chats: [ADMIN] });
    goDown(offline('ENOTFOUND'));
    at('2026-11-27T09:30');
    await approval.alert('أ');
    await approval.alert('ب');
    goDown(null);
    clear();
    const release = hold();
    const rounds = [approval.sendKept(), approval.sendKept(), approval.alert('ج')];
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all(rounds);
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ أ', '⚠️ ب', '⚠️ ج']);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sent', 'sent', 'sent']);
  });

  it('APR-11 RV81-05 the stop waits for an alert being sent', async () => {
    const { db, approval, hold } = setup({ chats: [ADMIN] });
    const release = hold();
    const alerted = approval.alert('بيتبعت');
    let stopped = false;
    const stopping = approval.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(false);
    release();
    await Promise.all([alerted, stopping]);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sent']);
  });

  it('APR-11 RV81-03 an alert that could not be kept is sent once, in turn, and the stop waits for it', async () => {
    const { db, approval, logs, of, hold } = setup({ chats: [ADMIN] });
    db.exec("CREATE TRIGGER no_keep BEFORE INSERT ON alerts BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    const release = hold();
    const alerted = approval.alert('مااتحفظش');
    let stopped = false;
    const stopping = approval.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped).toBe(false);
    release();
    await Promise.all([alerted, stopping]);
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ مااتحفظش']);
    expect(logs).toEqual(['error Telegram: an alert could not be kept, so it is sent once only: disk full']);
  });

  it('APR-11 RV81-01 an alert Telegram did not take whose state could not be written is tried again once the database works', async () => {
    const { db, approval, logs, of, at, goDown, clear } = setup({ chats: [ADMIN] });
    db.exec("CREATE TRIGGER no_mark BEFORE UPDATE OF state ON alerts WHEN NEW.state = 'waiting' BEGIN SELECT RAISE(ABORT, 'database is locked'); END");
    goDown(offline('ENOTFOUND'));
    at('2026-11-27T09:30');
    await approval.alert('اتعلّق');
    expect(logs).toEqual(['error Telegram: the kept alerts of chat 111 could not be sent; trying again in a minute: database is locked']);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sending']);

    db.exec('DROP TRIGGER no_mark');
    goDown(null);
    clear();
    await approval.sendKept();
    expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ اتعلّق']);
    expect(alertRows(db).map((r) => (r as { state: string }).state)).toEqual(['sent']);
  });

  it("APR-11 RV81-04 a chat failing is logged once until a send works, even when Telegram's words change", async () => {
    const { approval, logs, refused, codes, at } = setup({ chats: [ADMIN] });
    codes.set('sendMessage 111', 429);
    at('2026-11-27T09:30');
    for (const wait of [30, 25, 12]) {
      refused.set('sendMessage 111', `Too Many Requests: retry after ${wait}`);
      await approval.alert(`بعد ${wait}`);
    }
    expect(logs).toEqual(["error Telegram: an alert could not be sent to chat 111; kept and tried again every minute: Call to 'sendMessage' failed! (429: Too Many Requests: retry after 30)"]);

    // RV82-04: once a send works, the next failure is logged again.
    refused.clear();
    await approval.sendKept();
    refused.set('sendMessage 111', 'Too Many Requests: retry after 5');
    await approval.alert('تاني');
    expect(logs.filter((l) => l.startsWith('error'))).toHaveLength(2);
  });

  it('APR-11 RV82-01 a row whose waiting could not be written is written at the stop, so the next program sends it', async () => {
    const first = setup({ chats: [ADMIN] });
    first.db.exec("CREATE TRIGGER no_mark BEFORE UPDATE OF state ON alerts WHEN NEW.state = 'waiting' BEGIN SELECT RAISE(ABORT, 'database is locked'); END");
    first.goDown(offline('ENOTFOUND'));
    first.at('2026-11-27T09:30');
    await first.approval.alert('اتعلّق قبل الوقفة');
    first.db.exec('DROP TRIGGER no_mark');
    await first.approval.stop();
    expect(alertRows(first.db).map((r) => (r as { state: string }).state)).toEqual(['waiting']);

    const second = setup({ chats: [ADMIN], db: first.db });
    second.at('2026-11-27T10:00');
    await second.approval.sendKept();
    expect(second.logs.filter((l) => l.startsWith('warn'))).toEqual([]);
    expect(second.of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ تنبيه متأخر، حصل 2026-11-27 09:30:\nاتعلّق قبل الوقفة']);
  });

  it('APR-11 RV82-03 a row that still cannot be marked holds its own chat only', async () => {
    const { db, approval, of, refused, clear } = setup();
    db.exec("CREATE TRIGGER no_mark BEFORE UPDATE OF state ON alerts WHEN NEW.state = 'waiting' AND NEW.chat_id = '111' BEGIN SELECT RAISE(ABORT, 'database is locked'); END");
    refused.set('sendMessage 111', 'Too Many Requests: retry after 30');
    await approval.alert('الأول');
    refused.clear();
    clear();
    await approval.alert('التاني');
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([['222', '⚠️ التاني']]);
    db.exec('DROP TRIGGER no_mark');
    clear();
    await approval.sendKept();
    expect(of('sendMessage').map((c) => [c.payload.chat_id, c.payload.text])).toEqual([['111', '⚠️ الأول'], ['111', '⚠️ التاني']]);
  });

  it('APR-11 RV82-02 an alert that could not be kept before sending is opened waits for it; a stop before it only logs it', async () => {
    for (const opened of [true, false]) {
      const { db, approval, logs, of } = setup({ chats: [ADMIN], held: true });
      db.exec("CREATE TRIGGER no_keep BEFORE INSERT ON alerts BEGIN SELECT RAISE(ABORT, 'disk full'); END");
      await approval.alert('مبكر');
      expect(of('sendMessage')).toEqual([]);
      if (opened) {
        approval.openAlerts();
        await approval.sendKept();
        expect(of('sendMessage').map((c) => c.payload.text)).toEqual(['⚠️ مبكر']);
      } else {
        await approval.stop();
        expect(of('sendMessage')).toEqual([]);
        expect(logs.at(-1)).toBe('warn Telegram: an alert that could not be kept came before sending was opened, and was not sent: مبكر');
      }
    }
  });
});

describe('APR-15 the bot with APPROVAL=off (ADR-082)', () => {
  const swap = { swap: async () => ({ items: [{ kind: 'tender', id: '777' }], captions: { telegram: 'بديل', facebook: 'بديل' } }) };

  it('offers a post the program approved by itself once, with reject and swap only, saying it goes at its time unless rejected', async () => {
    const { db, approval, of, keys, states, create, press, clear } = setup({ chats: [ADMIN], selfApprove: true, actions: swap });
    const id = create();
    await approval.offer();
    await approval.offer();
    expect(states(id)).toEqual({ telegram: 'approved', facebook: 'approved' });
    expect(db.prepare("SELECT DISTINCT source FROM events WHERE action = 'approved'").all()).toEqual([{ source: 'scheduler' }]);
    const sent = of('sendMessage');
    expect(sent).toHaveLength(1);
    const text = String(sent[0]!.payload.text).split('\n');
    expect(text[0]).toBe(`بوست ${id} · نسخة 1: اتوافق عليه لوحده، وهيتنشر في ميعاده لو مارفضتوش`);
    expect(text).toContain('تليجرام: 2026-11-27 10:00');
    expect(keys(sent[0]!)).toEqual([`ask-reject:${id}:1`, `swap:${id}:1`]);
    expect(db.prepare('SELECT self_approved FROM bot_messages').all()).toEqual([{ self_approved: 1 }]);

    clear();
    await press(`ask-reject:${id}:1`);
    expect(keys(of('editMessageReplyMarkup')[0]!)).toEqual([`reject:${id}:1`, `back:${id}:1`]);
    await press(`back:${id}:1`);
    expect(keys(of('editMessageReplyMarkup')[1]!)).toEqual([`ask-reject:${id}:1`, `swap:${id}:1`]);
    await press(`reject:${id}:1`);
    expect(states(id)).toEqual({ telegram: 'rejected', facebook: 'rejected' });
    expect(of('answerCallbackQuery').at(-1)!.payload.text).toBe(`البوست ${id} اترفض`);
  });

  it('offers a post it held with the approve button, saying why it waits for the admin', async () => {
    const { approval, of, keys, states, create } = setup({ chats: [ADMIN], selfApprove: () => 'الصورة كلها معمولة بالـ AI' });
    const id = create();
    await approval.offer();
    expect(states(id)).toEqual({ telegram: 'prepared', facebook: 'prepared' });
    const text = String(of('sendMessage')[0]!.payload.text).split('\n');
    expect(text.slice(0, 2)).toEqual([`بوست ${id} · نسخة 1: مستني موافقتك`, 'ماتوافقش عليه لوحده: الصورة كلها معمولة بالـ AI']);
    expect(keys(of('sendMessage')[0]!)).toEqual([`approve:${id}:1`, `ask-reject:${id}:1`]);
  });

  it('replaces a message sent while the post waited once the program approves it, and the other way once its approval is taken back', async () => {
    let hold: string | null = 'وصل للحد اليومي';
    const { db, approval, of, keys, create, clear } = setup({ chats: [ADMIN], selfApprove: () => hold });
    const id = create();
    await approval.offer();
    hold = null;
    clear();
    await approval.offer();
    expect(of('editMessageReplyMarkup').map((c) => c.payload.message_id)).toEqual([500]);
    expect(of('sendMessage')).toHaveLength(1);
    expect(keys(of('sendMessage')[0]!)).toEqual([`ask-reject:${id}:1`]);
    expect(String(of('sendMessage')[0]!.payload.text)).not.toContain('ماتوافقش عليه لوحده');

    // APPROVAL back on: the start took the program's approvals back, and the bot approves nothing by itself.
    const on = setup({ chats: [ADMIN], db });
    on.posts.takeBackSelfApprovals();
    await on.approval.offer();
    expect(on.of('editMessageReplyMarkup').map((c) => c.payload.message_id)).toEqual([501]);
    expect(on.keys(on.of('sendMessage')[0]!)).toEqual([`approve:${id}:1`, `ask-reject:${id}:1`]);
    expect(String(on.of('sendMessage')[0]!.payload.text).split('\n')[0]).toBe(`بوست ${id} · نسخة 1: مستني موافقتك`);
  });

  it('sends the post again the other way only once the old buttons are off, and once only', async () => {
    let hold: string | null = 'وصل للحد اليومي';
    const { db, approval, of, refused, codes, create, clear } = setup({ chats: [ADMIN], selfApprove: () => hold });
    const id = create();
    await approval.offer();
    hold = null;
    refused.set(`editMessageReplyMarkup ${ADMIN}`, 'Too Many Requests: retry after 5');
    codes.set(`editMessageReplyMarkup ${ADMIN}`, 429);
    clear();
    await approval.offer();
    expect(of('editMessageReplyMarkup')).toHaveLength(1);
    expect(of('sendMessage')).toEqual([]);
    refused.clear();
    await approval.offer();
    await approval.offer();
    expect(of('editMessageReplyMarkup').map((c) => c.payload.message_id)).toEqual([500, 500]);
    expect(of('sendMessage')).toHaveLength(1);
    expect(db.prepare('SELECT post_id, revision, message_id, self_approved, closed_at FROM bot_messages').all()).toEqual([
      { post_id: id, revision: 1, message_id: 501, self_approved: 1, closed_at: null },
    ]);
  });

  it('logs a self-approval that failed once, and still offers what waits', async () => {
    const { approval, posts, logs, of, create } = setup({ chats: [ADMIN], selfApprove: true });
    const id = create();
    posts.selfApprove = () => {
      throw new Error('database is locked');
    };
    await approval.offer();
    await approval.offer();
    expect(logs.filter((l) => l.includes('could not be approved by the program itself'))).toEqual([
      'error The posts could not be approved by the program itself; trying again in a minute: database is locked',
    ]);
    expect(String(of('sendMessage')[0]!.payload.text).split('\n')[0]).toBe(`بوست ${id} · نسخة 1: مستني موافقتك`);
  });

  it('hands a press it does not know to each taker in turn, until one takes it', async () => {
    const { approval, of, press } = setup({ chats: [ADMIN] });
    const got: string[] = [];
    approval.takeReplies(
      async (p) => {
        got.push(`replies ${p.data}`);
        return false;
      },
      async () => false,
    );
    approval.takePresses(async (p) => {
      got.push(`published ${p.data} ${p.chat} ${p.messageId}`);
      await p.answer('تمام');
      return true;
    });
    await press('pub-ask:7', ADMIN, 640);
    expect(got).toEqual(['replies pub-ask:7', `published pub-ask:7 ${ADMIN} 640`]);
    expect(of('answerCallbackQuery').map((c) => c.payload.text)).toEqual(['تمام']);
  });
});
