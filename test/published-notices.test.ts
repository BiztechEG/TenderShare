import { Api } from 'grammy';
import { describe, expect, it } from 'vitest';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, type Who } from '../src/engine/posts/posts.ts';
import type { Publisher } from '../src/engine/publish/publisher.ts';
import type { Press } from '../src/engine/telegram/bot.ts';
import { createPublishedNotices } from '../src/engine/telegram/published.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';
import { TOKEN } from './fixtures/telegram.ts';

const ADMIN = '111';
const WHO: Who = { chat: ADMIN, name: 'Admin', username: null };
const TG_LINK = 'https://t.me/tenders/701';
const FB_LINK = 'https://www.facebook.com/102938475610293_777';

interface Call {
  method: string;
  payload: Record<string, unknown>;
}

type Remove = NonNullable<Publisher['remove']>;

/**
 * The admin's messages about published posts (APR-15) on a fake Telegram: every call recorded and answered, `refused`
 * makes Telegram refuse a method. A post the program approved by itself, at 10:00 on Telegram and Facebook; `out`
 * records one of its platforms published with its link and tells the notices, as the publishing does. `removes` gives
 * each platform's delete; Telegram and Facebook delete by default.
 */
function setup(options: { removes?: Partial<Record<Platform, Remove | null>>; chats?: string[] } = {}) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const api = new Api(TOKEN);
  const calls: Call[] = [];
  const refused = new Map<string, { code: number; description: string }>();
  let nextMessage = 700;
  api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    calls.push({ method, payload: p });
    const refusal = refused.get(method);
    if (refusal) return { ok: false, error_code: refusal.code, description: refusal.description } as never;
    const result = method === 'sendMessage' ? { message_id: nextMessage++, date: 0, chat: { id: Number(p.chat_id), type: 'private' } } : true;
    return { ok: true, result } as never;
  });
  const removed: string[] = [];
  const deletes: Remove = async ({ link }) => {
    removed.push(link);
    return true;
  };
  const publisher = (platform: Platform): Publisher => {
    const remove = options.removes?.[platform] === undefined ? deletes : options.removes[platform];
    return { publish: async () => '', ...(remove ? { remove } : {}) };
  };
  const logs: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  const notices = createPublishedNotices({ db, posts, publishers: { telegram: publisher('telegram'), facebook: publisher('facebook') }, api, chatIds: options.chats ?? [ADMIN], log });

  const id = posts.create(ready());
  posts.selfApprove();
  clock = new Date('2026-11-27T10:00');
  const target = (platform: Platform) => posts.get(id)!.targets.find((t) => t.platform === platform)!;
  const out = async (platform: Platform, link: string) => {
    publishedAt(db, target(platform).id, '2026-11-27T08:00:00.000Z', link);
    notices.published(id);
    await notices.sync();
  };
  const answers: (string | undefined)[] = [];
  /** A press on the message `messageId` (null: Telegram gave none), then the round it started */
  const press = async (data: string, messageId: number | null = 700, chat = ADMIN) => {
    const p: Press = { data, chat, messageId: messageId ?? undefined, who: { ...WHO, chat }, answer: async (text) => void answers.push(text) };
    const took = await notices.press(p);
    await notices.sync();
    return took;
  };
  const of = (method: string) => calls.filter((c) => c.method === method);
  const keys = (call: Call) => (call.payload.reply_markup as { inline_keyboard: { callback_data: string }[][] }).inline_keyboard.flat().map((b) => b.callback_data);
  const lines = (call: Call) => String(call.payload.text).split('\n');
  return { db, posts, notices, id, calls, refused, removed, logs, answers, target, out, press, of, keys, lines, clear: () => calls.splice(0) };
}

describe('APR-15 the admin gets each post that went out by itself, with a delete button (ADR-082)', () => {
  it('sends one message per post and chat when its first platform goes out, with its link and the button, and edits it as the next goes out', async () => {
    const { db, id, of, keys, lines, out } = setup({ chats: [ADMIN, '222'] });
    await out('telegram', TG_LINK);
    const sent = of('sendMessage');
    expect(sent.map((c) => c.payload.chat_id)).toEqual([ADMIN, '222']);
    expect(lines(sent[0]!)).toEqual([`✅ اتنشر: بوست ${id}`, 'tender · tender 501', '', `تليجرام: ${TG_LINK}`, 'فيسبوك: هيتنشر 2026-11-27 10:00']);
    expect(keys(sent[0]!)).toEqual([`pub-ask:${id}`]);
    expect(sent[0]!.payload.link_preview_options).toEqual({ is_disabled: true });

    await out('facebook', FB_LINK);
    expect(of('sendMessage')).toHaveLength(2);
    const edited = of('editMessageText');
    expect(edited.map((c) => [c.payload.chat_id, c.payload.message_id])).toEqual([
      [ADMIN, 700],
      ['222', 701],
    ]);
    expect(lines(edited[0]!).slice(3)).toEqual([`تليجرام: ${TG_LINK}`, `فيسبوك: ${FB_LINK}`]);
    expect(db.prepare('SELECT chat_id, message_id, pending, closed_at FROM published_messages ORDER BY id').all()).toEqual([
      { chat_id: ADMIN, message_id: 700, pending: 0, closed_at: null },
      { chat_id: '222', message_id: 701, pending: 0, closed_at: null },
    ]);
  });

  it('asks before it deletes, and back gives the button again', async () => {
    const { id, of, keys, out, press, clear, answers, removed } = setup();
    await out('telegram', TG_LINK);
    clear();
    expect(await press(`pub-ask:${id}`)).toBe(true);
    expect(keys(of('editMessageReplyMarkup')[0]!)).toEqual([`pub-del:${id}`, `pub-back:${id}`]);
    expect(await press(`pub-back:${id}`)).toBe(true);
    expect(keys(of('editMessageReplyMarkup')[1]!)).toEqual([`pub-ask:${id}`]);
    expect(answers).toEqual([undefined, undefined]);
    expect(removed).toEqual([]);
  });

  it('yes deletes it from every platform it went out on, cancels what has not gone yet, says so, and closes its message', async () => {
    const { db, posts, id, of, keys, lines, out, press, clear, answers, removed, target } = setup();
    await out('telegram', TG_LINK);
    posts.setKillSwitch(true);
    clear();
    await press(`pub-del:${id}`);
    expect(answers).toEqual(['بمسحه…']);
    expect(removed).toEqual([TG_LINK]);
    expect(target('telegram')).toMatchObject({ state: 'published', externalId: TG_LINK });
    expect(target('telegram').deletedAt).not.toBeNull();
    expect(target('facebook').state).toBe('rejected');
    const reply = of('sendMessage')[0]!;
    expect(reply.payload.reply_parameters).toEqual({ message_id: 700 });
    expect(lines(reply)).toEqual([`بوست ${id}:`, 'اتمسح من تليجرام', 'ومش هيتنشر على فيسبوك']);
    const closed = of('editMessageText')[0]!;
    expect(lines(closed)[0]).toBe(`🗑️ اتمسح: بوست ${id}`);
    expect(lines(closed)).toContain('تليجرام: اتمسح');
    expect(keys(closed)).toEqual([]);
    expect(db.prepare("SELECT action, source, detail FROM events WHERE action IN ('deleted', 'rejected') ORDER BY id").all()).toEqual([
      { action: 'rejected', source: 'bot', detail: JSON.stringify({ who: WHO }) },
      { action: 'deleted', source: 'bot', detail: JSON.stringify({ who: WHO }) },
    ]);

    await press(`pub-ask:${id}`);
    expect(answers.at(-1)).toBe(`رسالة البوست ${id} دي اتقفلت`);
  });

  it('names a platform it cannot delete from with its link, for the admin to delete by hand', async () => {
    const { id, of, keys, lines, out, press, clear, target } = setup({ removes: { telegram: async () => false, facebook: null } });
    await out('telegram', TG_LINK);
    await out('facebook', FB_LINK);
    clear();
    await press(`pub-del:${id}`);
    expect(lines(of('sendMessage')[0]!)).toEqual([`بوست ${id}:`, `امسحه بإيدك من تليجرام: ${TG_LINK}`, `امسحه بإيدك من فيسبوك: ${FB_LINK}`]);
    expect(target('telegram').deletedAt).toBeNull();
    expect(keys(of('editMessageText')[0]!)).toEqual([]);
  });

  it('keeps the button when a delete failed, so a second press tries again', async () => {
    let down = true;
    const { id, of, keys, lines, out, press, clear, logs, target } = setup({
      removes: {
        telegram: async () => {
          if (down) throw new Error('تليجرام مش بيرد');
          return true;
        },
      },
    });
    await out('telegram', TG_LINK);
    clear();
    await press(`pub-del:${id}`);
    expect(lines(of('sendMessage')[0]!)).toEqual([`بوست ${id}:`, `ماقدرتش أمسحه من تليجرام (تليجرام مش بيرد): امسحه بإيدك أو دوس امسحه تاني: ${TG_LINK}`, 'ومش هيتنشر على فيسبوك']);
    expect(target('telegram').deletedAt).toBeNull();
    expect(keys(of('editMessageText')[0]!)).toEqual([`pub-ask:${id}`]);
    expect(logs).toContain(`error Post ${id} could not be deleted from telegram: تليجرام مش بيرد`);

    down = false;
    clear();
    await press(`pub-del:${id}`);
    expect(lines(of('sendMessage')[0]!)).toEqual([`بوست ${id}:`, 'اتمسح من تليجرام']);
    expect(target('telegram').deletedAt).not.toBeNull();
    expect(keys(of('editMessageText')[0]!)).toEqual([]);
  });

  it('tells of a platform being published meanwhile and of one not known to have gone out, and opens the message again when the first goes out', async () => {
    const { db, id, of, keys, lines, out, press, clear, target } = setup();
    await out('telegram', TG_LINK);
    db.prepare("UPDATE post_targets SET state = 'publishing' WHERE id = ?").run(target('facebook').id);
    clear();
    await press(`pub-del:${id}`);
    expect(lines(of('sendMessage')[0]!)).toEqual([`بوست ${id}:`, 'اتمسح من تليجرام', 'بيتنشر دلوقتي على فيسبوك: هتوصلك رسالة لما يخلص، وامسحه منها']);
    expect(keys(of('editMessageText')[0]!)).toEqual([]);

    clear();
    await out('facebook', FB_LINK);
    const opened = of('editMessageText')[0]!;
    expect(lines(opened)[0]).toBe(`✅ اتنشر: بوست ${id}`);
    expect(lines(opened).slice(3)).toEqual(['تليجرام: اتمسح', `فيسبوك: ${FB_LINK}`]);
    expect(keys(opened)).toEqual([`pub-ask:${id}`]);

    db.prepare("UPDATE post_targets SET state = 'unknown' WHERE id = ?").run(target('facebook').id);
    clear();
    await press(`pub-del:${id}`);
    expect(lines(of('sendMessage')[0]!)).toEqual([`بوست ${id}:`, 'مش معروف اتنشر على فيسبوك ولا لأ: بص عليه، ولو لقيته امسحه بإيدك']);
  });

  it('sends a new message when the admin deleted the old one, and takes an unchanged one as edited', async () => {
    const { id, of, refused, out, notices, clear } = setup();
    await out('telegram', TG_LINK);
    refused.set('editMessageText', { code: 400, description: 'Bad Request: message is not modified' });
    clear();
    notices.published(id);
    await notices.sync();
    expect(of('editMessageText')).toHaveLength(1);
    expect(of('sendMessage')).toEqual([]);

    refused.set('editMessageText', { code: 400, description: 'Bad Request: message to edit not found' });
    clear();
    await out('facebook', FB_LINK);
    await notices.sync();
    expect(of('sendMessage').map((c) => c.payload.chat_id)).toEqual([ADMIN]);
    expect(String(of('sendMessage')[0]!.payload.text)).toContain(FB_LINK);
  });

  it('logs a message Telegram refused once, and sends it at a later round', async () => {
    const { id, of, refused, logs, out, notices } = setup();
    refused.set('sendMessage', { code: 403, description: 'Forbidden: bot was blocked by the user' });
    await out('telegram', TG_LINK);
    await notices.sync();
    expect(logs.filter((l) => l.startsWith('error'))).toEqual([
      `error Telegram: the message of published post ${id} could not be sent to chat ${ADMIN}; trying again in a minute: Call to 'sendMessage' failed! (403: Forbidden: bot was blocked by the user)`,
    ]);
    expect(of('sendMessage')).toHaveLength(3);
    refused.clear();
    await notices.sync();
    await notices.sync();
    expect(of('sendMessage')).toHaveLength(4);
  });

  it("leaves another button's press to the others, and refuses a press on a message that is not the post's open one", async () => {
    const { id, out, press, answers, removed } = setup();
    await out('telegram', TG_LINK);
    expect(await press('replies-ask:9')).toBe(false);
    expect(await press(`pub-del:${id}`, 699)).toBe(true);
    expect(await press(`pub-del:${id}`, null)).toBe(true);
    expect(await press(`pub-del:${id}`, 700, '222')).toBe(true);
    expect(answers).toEqual([`رسالة البوست ${id} دي اتقفلت`, `رسالة البوست ${id} دي اتقفلت`, `رسالة البوست ${id} دي اتقفلت`]);
    expect(removed).toEqual([]);
  });

  it('sends nothing after its stop', async () => {
    const { id, of, notices, db, target } = setup();
    await notices.stop();
    publishedAt(db, target('telegram').id, '2026-11-27T08:00:00.000Z', TG_LINK);
    notices.published(id);
    await notices.sync();
    expect(of('sendMessage')).toEqual([]);
  });
});
