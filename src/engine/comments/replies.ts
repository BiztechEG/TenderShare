import { type Api, GrammyError, InlineKeyboard } from 'grammy';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import { localTime, type Post, type Posts, type Who } from '../posts/posts.ts';
import { createGraph, form, type Graph, type GraphAnswer, type GraphOptions } from '../publish/graph.ts';
import { NothingPublished } from '../publish/publisher.ts';
import { type AdminText, type Press, telegramNotConnected } from '../telegram/bot.ts';
import { SORT_TRIES } from './comments.ts';

/** What a reply is written for */
export interface ReplyInput {
  platform: Platform;
  /** The comment's text */
  comment: string;
  /** The program's post it is on */
  post: Post;
  /** The comment's row: a thanks picks its fixed reply by it, in turn */
  commentId: number;
}

/** A reply that passed its check, or why the admin answers instead, with the reply that was refused when there is one */
export type Drafted = { text: string } | { toAdmin: string; suggested?: string | null | undefined };

/** Writes the replies (ADR-079); the idea gives it, since only it knows what the post is built on */
export interface ReplyWriter {
  /** Why the post's questions cannot be answered (no tender behind it); null when they can */
  unanswerable(post: Post): string | null;
  /** A thanks' short fixed reply */
  thanks(input: ReplyInput): string;
  /** A question's reply by the AI from the post's data, checked; throws ReplyUnavailable when the AI does not answer */
  question(input: ReplyInput): Promise<Drafted>;
}

/** The AI did not answer (no network, a limit, its error): the comment waits for the next check, nothing counted */
export class ReplyUnavailable extends Error {}

export interface RepliesOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin, in the log and the bot's chats */
  alert: (text: string) => void;
  writer: ReplyWriter;
  /** REPLY_APPROVAL (ADR-075): on, each reply waits for the admin's press; off, it goes at once */
  approval: boolean;
  /** OPENAI_REPLIES_PER_DAY: the questions the AI may answer on a Cairo day */
  perDay: number;
  /** The approval bot's API (grammY's `Api`): the admin's messages, and the replies on Telegram */
  telegram: Api;
  /** The admin's chats */
  chatIds: readonly string[];
  /** The page's replies, with its token */
  facebook?: GraphOptions | undefined;
  /** The account's replies, with the page's token */
  instagram?: GraphOptions | undefined;
  now?: () => Date;
}

/** A comment older than this gets no reply: a late reply reads oddly (ADR-079) */
const REPLY_WITHIN_MS = 24 * 60 * 60_000;
/** The most comments one check drafts a reply for; the rest wait for the next */
const DRAFT_PER_CHECK = 10;
/** The most replies one round sends */
const SEND_PER_ROUND = 20;
/** The comment's text in the admin's message is cut to this */
const COMMENT_SHOWN = 1000;
/** An admin's reply longer than this is refused: no platform's reply needs more */
const ADMIN_TEXT_LIMIT = 2000;
const TEXT_LIMIT = 4096;
const PRESS = /^reply-(ok|no|ask-del|del|back):(\d+)$/;
const UNEXPECTED = 'حصل خطأ مش متوقع. التفاصيل في اللوج.';
const GONE = 'الرد ده مبقاش موجود';

/** What the admin's message about a reply is for: approving it, answering the comment, or deleting what went */
type Purpose = 'approve' | 'answer' | 'sent';
type Action = 'ok' | 'no' | 'ask-del' | 'del' | 'back';
type State = 'waiting' | 'admin' | 'approved' | 'sending' | 'sent' | 'failed' | 'unknown' | 'dropped' | 'deleted';

/** A comment that may get a reply */
interface CommentRow {
  id: number;
  platform: Platform;
  post_id: number;
  text: string;
  sort: string | null;
}

/** A reply with its comment */
interface ReplyRow {
  id: number;
  kind: string | null;
  state: State;
  text: string | null;
  why: string | null;
  suggested: string | null;
  auto: number;
  sent_id: string | null;
  platform: Platform;
  comment_id: string;
  parent_id: string | null;
  post_id: number;
  target_id: number;
  author_name: string | null;
  comment: string;
  created_at: string;
}

interface MessageRow {
  id: number;
  reply_id: number;
  purpose: Purpose;
  chat_id: string;
  message_id: number;
  state: State;
  auto: number;
}

/** The platform never got it (no network, too many requests): tried again at the next round */
class NotReached extends Error {}
/** The platform refused it: nothing went out */
class Refused extends Error {}

/** A platform's replies: sends one and gives its ID there, or deletes one by that ID */
interface Client {
  send(reply: ReplyRow & { text: string }): Promise<string | null>;
  remove(sentId: string): Promise<void>;
}

export type Replies = ReturnType<typeof createReplies>;

/**
 * Answers the questions and thanks in the comments (ENG-02, ADR-079). Each check drafts a reply to the comments sorted
 * since the last: a thanks gets a fixed reply, a question the AI's from the post's data, checked; what cannot be
 * answered goes to the admin to answer on Telegram. With REPLY_APPROVAL on a reply waits for the admin's press; off,
 * it goes at once and the admin can delete it. A comment gets one reply at most, a restart included.
 */
export function createReplies(options: RepliesOptions) {
  const { db, posts, log, alert, writer, approval, perDay, telegram: api, chatIds, now = () => new Date() } = options;
  const stamp = () => now().toISOString();
  // One round at a time, in the order asked; none after the stop, and a round going on ends after the call it is in.
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;
  const queue = (work: () => Promise<void>): Promise<void> => {
    if (stopped) return chain;
    chain = chain.then(work).catch((err: unknown) => log.error(`Replies: ${reason(err)}`));
    return chain;
  };

  const JOINED = `SELECT r.id, r.kind, r.state, r.text, r.why, r.suggested, r.auto, r.sent_id, c.platform, c.comment_id, c.parent_id,
    c.post_id, c.target_id, c.author_name, c.text AS comment, c.created_at FROM comment_replies r JOIN comments c ON c.id = r.comment_id`;
  const draftable = db.prepare(
    `SELECT c.id, c.platform, c.post_id, c.text, c.sort FROM comments c
     WHERE c.created_at >= ? AND NOT EXISTS (SELECT 1 FROM comment_replies r WHERE r.comment_id = c.id)
       AND (c.sort IN ('question', 'thanks') OR (c.sort IS NULL AND c.sort_tries >= ?))
     ORDER BY c.id LIMIT ?`,
  );
  const insert = db.prepare(
    'INSERT OR IGNORE INTO comment_replies (comment_id, kind, state, text, why, suggested, ai_day, auto, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const askedOn = db.prepare('SELECT COUNT(*) AS n FROM comment_replies WHERE ai_day = ?');
  const one = db.prepare(`${JOINED} WHERE r.id = ?`);
  const approved = db.prepare(`${JOINED} WHERE r.state = 'approved' ORDER BY r.id LIMIT ?`);
  const cutOff = db.prepare(`${JOINED} WHERE r.state = 'sending' ORDER BY r.id`);
  // Taken only while still `approved`: a reply another round took is never sent twice.
  const claim = db.prepare("UPDATE comment_replies SET state = 'sending' WHERE id = ? AND state = 'approved'");
  const setState = db.prepare('UPDATE comment_replies SET state = ?, last_error = ? WHERE id = ?');
  const markSent = db.prepare("UPDATE comment_replies SET state = 'sent', sent_at = ?, sent_id = ?, last_error = NULL WHERE id = ?");
  const approve = db.prepare("UPDATE comment_replies SET state = 'approved', decided_at = ?, decided_by = ? WHERE id = ? AND state = 'waiting'");
  const drop = db.prepare("UPDATE comment_replies SET state = 'dropped', decided_at = ?, decided_by = ? WHERE id = ? AND state IN ('waiting', 'admin')");
  const write = db.prepare(
    "UPDATE comment_replies SET kind = 'admin', text = ?, state = 'approved', auto = 0, decided_at = ?, decided_by = ? WHERE id = ? AND state IN ('waiting', 'admin')",
  );
  const markDeleted = db.prepare("UPDATE comment_replies SET state = 'deleted', deleted_at = ?, deleted_by = ? WHERE id = ? AND state = 'sent'");
  const toTell = db.prepare(`${JOINED} WHERE r.state IN ('waiting', 'admin') OR (r.state = 'sent' AND r.auto = 1 AND r.sent_at >= ?) ORDER BY r.id`);
  const openMessages = db.prepare(
    'SELECT m.id, m.reply_id, m.purpose, m.chat_id, m.message_id, r.state, r.auto FROM reply_messages m JOIN comment_replies r ON r.id = m.reply_id WHERE m.closed_at IS NULL ORDER BY m.id',
  );
  const hadMessage = db.prepare('SELECT 1 FROM reply_messages WHERE reply_id = ? AND purpose = ? AND chat_id = ?');
  const keepMessage = db.prepare('INSERT INTO reply_messages (reply_id, purpose, chat_id, message_id, sent_at) VALUES (?, ?, ?, ?, ?)');
  const closeMessage = db.prepare('UPDATE reply_messages SET closed_at = ? WHERE id = ?');
  const messageOf = db.prepare('SELECT reply_id FROM reply_messages WHERE chat_id = ? AND message_id = ?');
  const openSent = db.prepare(
    "SELECT 1 FROM reply_messages m JOIN comment_replies r ON r.id = m.reply_id WHERE m.chat_id = ? AND m.message_id = ? AND m.reply_id = ? AND m.purpose = 'sent' AND m.closed_at IS NULL AND r.state = 'sent'",
  );

  const clients: Partial<Record<Platform, Client>> = { telegram: telegramClient(api) };
  if (options.facebook) clients.facebook = metaClient(createGraph(options.facebook, PLATFORM_NAMES.facebook), 'comments');
  if (options.instagram) clients.instagram = metaClient(createGraph(options.instagram, PLATFORM_NAMES.instagram), 'replies');

  // A passing failure is logged once until it changes or things work again.
  const told = new Map<string, string>();
  const once = (key: string, text: string) => {
    if (told.get(key) === text) return;
    told.set(key, text);
    log.warn(text);
  };

  /** Where the reply waits, when it cannot go now: the kill switch on, or its platform switched off */
  function waitNote(platform: Platform): string {
    if (posts.killSwitch().on) return ' لما مفتاح الإيقاف يتقفل';
    if (!posts.platformSwitches()[platform].on) return ` لما ${PLATFORM_NAMES[platform]} تتفتح من البورد`;
    return '';
  }

  // ---- Drafting

  /** The AI not answering is logged once until it answers again */
  let aiDown: string | null = null;

  /** Drafts a reply to the comments sorted since the last check, oldest first; stops when the AI does not answer */
  async function draft(): Promise<void> {
    const since = new Date(now().getTime() - REPLY_WITHIN_MS).toISOString();
    for (const c of draftable.all(since, SORT_TRIES, DRAFT_PER_CHECK) as CommentRow[]) {
      if (stopped || posts.killSwitch().on) return;
      if (!(await draftOne(c))) return;
    }
  }

  /** False when the AI did not answer, so the rest wait for the next check */
  async function draftOne(c: CommentRow): Promise<boolean> {
    // With REPLY_APPROVAL off a reply is approved as it is made, and the admin gets it with the delete button.
    const ready = approval ? { state: 'waiting' as const, auto: 0 } : { state: 'approved' as const, auto: 1 };
    const reply = (kind: 'ai' | 'thanks', text: string, aiDay: string | null) => {
      insert.run(c.id, kind, ready.state, text, null, null, aiDay, ready.auto, stamp());
      log.info(`Replies: comment ${c.id} on post ${c.post_id} (${c.platform}) has a ${kind} reply`);
    };
    const toAdmin = (why: string, suggested: string | null = null, aiDay: string | null = null) => {
      insert.run(c.id, null, 'admin', null, why, suggested, aiDay, 0, stamp());
      log.info(`Replies: comment ${c.id} on post ${c.post_id} (${c.platform}) goes to the admin: ${why}`);
    };

    if (c.sort === null) {
      toAdmin(`الـ AI ماقدرش يصنّف التعليق ده بعد ${SORT_TRIES} محاولات`);
      return true;
    }
    const post = posts.get(c.post_id);
    if (!post) {
      toAdmin('البوست بتاع التعليق مش موجود في البرنامج');
      return true;
    }
    const input: ReplyInput = { platform: c.platform, comment: c.text, post, commentId: c.id };
    if (c.sort === 'thanks') {
      reply('thanks', writer.thanks(input), null);
      return true;
    }
    const cannot = writer.unanswerable(post);
    const day = localTime(now()).slice(0, 10);
    if (cannot !== null) toAdmin(cannot);
    else if (perDay === 0) toAdmin('الردود بالـ AI مقفولة (OPENAI_REPLIES_PER_DAY=0)');
    else if ((askedOn.get(day) as { n: number }).n >= perDay) toAdmin(`وصلنا لحد الردود بالـ AI النهارده (${perDay})`);
    else {
      let drafted: Drafted;
      try {
        drafted = await writer.question(input);
      } catch (err) {
        const why = reason(err);
        if (err instanceof ReplyUnavailable) {
          if (aiDown !== why) log.warn(`Replies: the AI could not be asked; the questions wait for the next check: ${why}`);
          aiDown = why;
          return false;
        }
        drafted = { toAdmin: `الـ AI ماعرفش يكتب رد: ${why}` };
      }
      aiDown = null;
      // Asked and answered: counted in the day's cap, whatever the answer was.
      if ('text' in drafted) reply('ai', drafted.text, day);
      else toAdmin(drafted.toAdmin, drafted.suggested ?? null, day);
    }
    return true;
  }

  // ---- Sending

  let settled = false;
  /** A reply left `sending` by a stop may have gone: never sent again by itself, and the admin is told */
  function settleCutOff(): void {
    if (settled) return;
    settled = true;
    for (const r of cutOff.all() as ReplyRow[]) {
      setState.run('unknown', 'the program stopped while it was sent', r.id);
      const name = PLATFORM_NAMES[r.platform];
      log.warn(`Replies: reply ${r.id} on post ${r.post_id} (${r.platform}) was being sent when the program stopped; unknown, never sent again by itself`);
      alert(`الرد على تعليق على البوست ${r.post_id} (${name}) كان بيتبعت لما البرنامج وقف، ومش معروف اتنشر ولا لأ: بص على التعليق على ${name}. مش هيتبعت تاني لوحده`);
    }
  }

  /** Sends the approved replies; the kill switch and each platform's switch are read again before each */
  async function sendApproved(): Promise<void> {
    const skip = new Set<Platform>();
    for (const r of approved.all(SEND_PER_ROUND) as ReplyRow[]) {
      // Nothing is awaited from these reads to the platform's call, so a switch turned during the last send holds this one (RV95-01).
      if (stopped || posts.killSwitch().on) return;
      if (skip.has(r.platform) || !posts.platformSwitches()[r.platform].on) continue;
      const client = clients[r.platform];
      if (!client || r.text === null) {
        once(`client ${r.platform}`, `Replies: the replies on ${r.platform} cannot be sent, its settings are missing; they wait`);
        continue;
      }
      if (claim.run(r.id).changes !== 1) continue;
      const name = PLATFORM_NAMES[r.platform];
      try {
        const sentId = await client.send({ ...r, text: r.text });
        markSent.run(stamp(), sentId, r.id);
        told.delete(`send ${r.platform}`);
        log.info(`Replies: reply ${r.id} sent to comment ${r.comment_id} on post ${r.post_id} (${r.platform})`);
      } catch (err) {
        const why = reason(err);
        if (err instanceof NotReached) {
          setState.run('approved', why, r.id);
          skip.add(r.platform);
          once(`send ${r.platform}`, `Replies: ${r.platform} could not be reached; the replies wait for the next check: ${why}`);
        } else if (err instanceof Refused) {
          setState.run('failed', why, r.id);
          log.error(`Replies: reply ${r.id} on post ${r.post_id} (${r.platform}) refused: ${why}`);
          alert(`الرد على تعليق على البوست ${r.post_id} (${name}) ماتنشرش: ${why}. مش هيتبعت تاني`);
        } else {
          setState.run('unknown', why, r.id);
          log.error(`Replies: reply ${r.id} on post ${r.post_id} (${r.platform}) may have gone or not: ${why}`);
          alert(`الرد على تعليق على البوست ${r.post_id} (${name}) مش معروف اتنشر ولا لأ (${why}): بص على التعليق على ${name}. مش هيتبعت تاني لوحده`);
        }
      }
    }
  }

  // ---- The admin's messages

  const purposeOf = (r: { state: State; auto: number }): Purpose | null =>
    r.state === 'waiting' ? 'approve' : r.state === 'admin' ? 'answer' : r.state === 'sent' && r.auto === 1 ? 'sent' : null;

  const keyboard = (purpose: Purpose, id: number): InlineKeyboard => {
    if (purpose === 'approve') return new InlineKeyboard().text('انشر الرد ✅', `reply-ok:${id}`).text('متردش', `reply-no:${id}`);
    if (purpose === 'answer') return new InlineKeyboard().text('سيبه', `reply-no:${id}`);
    return new InlineKeyboard().text('امسح', `reply-ask-del:${id}`);
  };
  const confirmDelete = (id: number) => new InlineKeyboard().text('أيوه، امسحه', `reply-del:${id}`).text('رجوع', `reply-back:${id}`);

  function messageText(r: ReplyRow, purpose: Purpose): string {
    const name = PLATFORM_NAMES[r.platform];
    const link = posts.get(r.post_id)?.targets.find((t) => t.id === r.target_id)?.externalId;
    const head = {
      approve: `رد على تعليق على ${name} مستني موافقتك`,
      answer: `تعليق على ${name} محتاج ردك`,
      sent: `اترد على تعليق على ${name}`,
    }[purpose];
    const comment = r.comment.length > COMMENT_SHOWN ? `${r.comment.slice(0, COMMENT_SHOWN)}…` : r.comment;
    const parts = [
      [head, `البوست ${r.post_id}${link ? `: ${link}` : ''}`, `من ${r.author_name ?? 'مش معروف'} · ${localTime(new Date(r.created_at)).replace('T', ' ')}`].join('\n'),
      `التعليق:\n${comment || '(من غير نص)'}`,
    ];
    if (purpose === 'answer') {
      parts.push(`ليه: ${r.why ?? ''}`);
      if (r.suggested) parts.push(`رد الـ AI اللي اترفض:\n${r.suggested}`);
      parts.push('رد على الرسالة دي بالنص اللي عايزه يتنشر، أو دوس "سيبه" لو مش هترد.');
    } else {
      parts.push(`الرد:\n${r.text ?? ''}`);
      if (purpose === 'approve') parts.push('لو عايز رد تاني، رد على الرسالة دي بالنص وهيتنشر هو بداله.');
    }
    const text = parts.join('\n\n');
    return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text;
  }

  /** Takes a message's buttons off; false when Telegram may take it later */
  async function takeOff(chat: string, messageId: number): Promise<boolean> {
    try {
      await api.editMessageReplyMarkup(chat, messageId, { reply_markup: new InlineKeyboard() });
      return true;
    } catch (err) {
      // 400 and 403: the message is gone, has no buttons already, or the chat blocked the bot.
      if (err instanceof GrammyError && (err.error_code === 400 || err.error_code === 403)) return true;
      once(`close ${chat}:${messageId}`, `Replies: the buttons of message ${messageId} in chat ${chat} could not be taken off; trying again at the next round: ${reason(err)}`);
      return false;
    }
  }

  /**
   * Takes the buttons off the messages whose reply was decided, sent or deleted, then sends each chat the replies it has
   * not had a message for: to approve, to answer, or sent with the delete button. None is sent twice for one purpose.
   */
  async function sync(): Promise<void> {
    for (const m of openMessages.all() as MessageRow[]) {
      if (stopped) return;
      if (purposeOf(m) === m.purpose) continue;
      if (await takeOff(m.chat_id, m.message_id)) closeMessage.run(stamp(), m.id);
    }
    const since = new Date(now().getTime() - REPLY_WITHIN_MS).toISOString();
    for (const r of toTell.all(since) as ReplyRow[]) {
      const purpose = purposeOf(r);
      if (purpose === null) continue;
      for (const chat of chatIds) {
        if (stopped) return;
        if (hadMessage.get(r.id, purpose, chat)) continue;
        try {
          const sent = await api.sendMessage(chat, messageText(r, purpose), { reply_markup: keyboard(purpose, r.id) });
          keepMessage.run(r.id, purpose, chat, sent.message_id, stamp());
          told.delete(`chat ${chat}`);
        } catch (err) {
          // Telegram's refusal is this chat's (it never started the bot); anything else waits for the next round.
          if (!(err instanceof GrammyError)) throw err;
          once(`chat ${chat}`, `Replies: a comment could not be sent to chat ${chat}; trying again at the next round: ${reason(err)}`);
        }
      }
    }
  }

  /** One round, in turn: the cut-off replies settled, the approved ones sent, the admin's messages brought up to date */
  async function round(): Promise<void> {
    try {
      settleCutOff();
      await sendApproved();
      await sync();
      told.delete('round');
    } catch (err) {
      once('round', `Replies: a round could not finish; trying again at the next one: ${reason(err)}`);
    }
  }

  // ---- Presses and texts

  /** Sends a message in a chat under the pressed message; a failure is logged */
  async function say(chat: string, under: number | undefined, text: string): Promise<void> {
    try {
      await api.sendMessage(chat, text, under === undefined ? {} : { reply_parameters: { message_id: under, allow_sending_without_reply: true } });
    } catch (err) {
      log.error(`Replies: a message could not be sent to chat ${chat}: ${reason(err)}`);
    }
  }

  /** Puts a sent reply's buttons back on its message, while it is still open and the reply still out */
  async function setButtons(chat: string, messageId: number, id: number, buttons: InlineKeyboard): Promise<void> {
    if (!openSent.get(chat, messageId, id)) return;
    try {
      await api.editMessageReplyMarkup(chat, messageId, { reply_markup: buttons });
    } catch (err) {
      // The message is gone or already shows them.
      if (!(err instanceof GrammyError)) throw err;
    }
  }

  /** Deletes a sent reply on its platform, then tells the chat it was pressed in; works with the kill switch on */
  async function remove(id: number, chat: string, messageId: number, who: Who): Promise<void> {
    const r = one.get(id) as ReplyRow | undefined;
    // Deleted from another chat meanwhile: its buttons come off.
    if (!r || r.state !== 'sent') return sync();
    const name = PLATFORM_NAMES[r.platform];
    const client = clients[r.platform];
    if (!client || r.sent_id === null) {
      await say(chat, messageId, `ماقدرتش أمسح الرد ده من هنا: امسحه من ${name} نفسها`);
      return setButtons(chat, messageId, id, keyboard('sent', id));
    }
    try {
      await client.remove(r.sent_id);
    } catch (err) {
      log.warn(`Replies: reply ${id} on post ${r.post_id} (${r.platform}) could not be deleted: ${reason(err)}`);
      await say(chat, messageId, `ماقدرتش أمسح الرد على التعليق على البوست ${r.post_id} (${name}): ${reason(err)}. جرّب تاني أو امسحه من ${name} نفسها`);
      return setButtons(chat, messageId, id, keyboard('sent', id));
    }
    markDeleted.run(stamp(), JSON.stringify(who), id);
    log.info(`Replies: reply ${id} on post ${r.post_id} (${r.platform}) deleted from the bot`);
    await say(chat, messageId, `اتمسح الرد على التعليق على البوست ${r.post_id} (${name})`);
    await sync();
  }

  /** What a press does now (in the database), its answer, and what follows in turn */
  function decide(action: Action, id: number, p: Press): { answer: string; then?: () => Promise<void> } {
    const r = one.get(id) as ReplyRow | undefined;
    if (!r) return { answer: GONE };
    const who = JSON.stringify(p.who);
    if (action === 'ok') {
      if (approve.run(stamp(), who, id).changes !== 1) return { answer: 'الرد ده اتاخد فيه قرار قبل كده', then: round };
      log.info(`Replies: reply ${id} on post ${r.post_id} (${r.platform}) approved from the bot`);
      return { answer: `تمام، الرد هيتنشر${waitNote(r.platform)}`, then: round };
    }
    if (action === 'no') {
      if (drop.run(stamp(), who, id).changes !== 1) return { answer: 'الرد ده اتاخد فيه قرار قبل كده', then: round };
      log.info(`Replies: comment on post ${r.post_id} (${r.platform}) left with no reply from the bot`);
      return { answer: 'تمام، مش هنرد على التعليق ده', then: round };
    }
    const messageId = p.messageId;
    if (messageId === undefined || !openSent.get(p.chat, messageId, id)) return { answer: GONE, then: round };
    if (action === 'del') return { answer: 'بمسح الرد…', then: () => remove(id, p.chat, messageId, p.who) };
    return { answer: '', then: () => setButtons(p.chat, messageId, id, action === 'ask-del' ? confirmDelete(id) : keyboard('sent', id)) };
  }

  return {
    /** Drafts the replies to the comments sorted, then sends and brings the admin's messages up to date; after each comments' check */
    async check(): Promise<void> {
      if (stopped) return;
      try {
        if (!posts.killSwitch().on) await draft();
      } catch (err) {
        log.error(`Replies: the comments could not be answered; trying again at the next check: ${reason(err)}`);
      }
      await queue(round);
    },
    /**
     * A press on a reply's button (ENG-02). Its decision is written at once and answered; what follows goes in turn, not
     * waited for, since the bot handles one update at a time. False for a button that is not a reply's.
     */
    async press(p: Press): Promise<boolean> {
      const match = PRESS.exec(p.data);
      if (!match) return false;
      let decided: ReturnType<typeof decide>;
      try {
        decided = decide(match[1] as Action, Number(match[2]), p);
      } catch (err) {
        log.error(`Replies: the press ${p.data} failed: ${reason(err)}`);
        decided = { answer: UNEXPECTED };
      }
      await p.answer(decided.answer === '' ? undefined : decided.answer);
      if (decided.then) void queue(decided.then);
      return true;
    },
    /** An admin's text replying to a reply's message: published as the reply when the comment waits for one. False when not one */
    async text(t: AdminText): Promise<boolean> {
      const message = messageOf.get(t.chat, t.repliedTo) as { reply_id: number } | undefined;
      if (!message) return false;
      let answer: string;
      let go = false;
      try {
        const r = one.get(message.reply_id) as ReplyRow | undefined;
        const text = t.text.trim();
        if (!r) answer = GONE;
        else if (text === '') answer = 'الرد فاضي: ابعت النص اللي عايزه يتنشر';
        else if (text.length > ADMIN_TEXT_LIMIT) answer = `الرد أطول من ${ADMIN_TEXT_LIMIT} حرف: اختصره وابعته تاني`;
        else if (write.run(text, stamp(), JSON.stringify(t.who), r.id).changes !== 1) answer = 'التعليق ده اتاخد فيه قرار قبل كده، فالنص ده مش هيتنشر';
        else {
          log.info(`Replies: the admin wrote the reply to a comment on post ${r.post_id} (${r.platform})`);
          answer = `تمام، ردك هيتنشر على ${PLATFORM_NAMES[r.platform]}${waitNote(r.platform)}`;
          go = true;
        }
      } catch (err) {
        log.error(`Replies: an admin's text could not be taken: ${reason(err)}`);
        answer = UNEXPECTED;
      }
      await t.reply(answer);
      if (go) void queue(round);
      return true;
    },
    /** No new round, nor any call to the platforms or the AI; the round going on ends after the call it is in */
    stop(): Promise<void> {
      stopped = true;
      return chain;
    },
  };
}

/** Telegram's replies: in the discussion group, under the comment's message */
function telegramClient(api: Api): Client {
  const split = (id: string) => {
    const at = id.lastIndexOf(':');
    return { chat: id.slice(0, at), message: Number(id.slice(at + 1)) };
  };
  return {
    async send(reply) {
      const { chat, message } = split(reply.comment_id);
      try {
        const sent = await api.sendMessage(chat, reply.text, { reply_parameters: { message_id: message } });
        return `${chat}:${sent.message_id}`;
      } catch (err) {
        throw telegramFailure(err);
      }
    },
    async remove(sentId) {
      const { chat, message } = split(sentId);
      try {
        await api.deleteMessage(chat, message);
      } catch (err) {
        // Deleted already: what was asked is done.
        if (err instanceof GrammyError && err.error_code === 400 && /not found/i.test(err.description)) return;
        throw telegramFailure(err);
      }
    },
  };
}

function telegramFailure(err: unknown): unknown {
  if (err instanceof GrammyError) return err.error_code === 429 ? new NotReached(`تليجرام: ${err.description}`) : new Refused(`تليجرام رفض: ${err.description}`);
  if (telegramNotConnected(err)) return new NotReached(`تليجرام مش بيرد: ${reason(err)}`);
  return err;
}

/**
 * Meta's replies: Facebook's under the comment (`/comments`), Instagram's on it (`/replies`). Both keep two levels, so a
 * reply to a reply goes under its top-level comment.
 */
function metaClient(graph: Graph, edge: 'comments' | 'replies'): Client {
  const ask = async (path: string, body?: FormData | 'DELETE'): Promise<GraphAnswer> => {
    let answer: GraphAnswer;
    try {
      answer = await graph.request(path, body);
    } catch (err) {
      if (err instanceof NothingPublished) throw new NotReached(err.message);
      throw err;
    }
    if (!answer.ok) {
      const refused = graph.refused(answer);
      throw refused ? new Refused(refused.message) : graph.failed(answer);
    }
    return answer;
  };
  return {
    async send(reply) {
      const answer = await ask(`${reply.parent_id ?? reply.comment_id}/${edge}`, form({ message: reply.text }));
      const id = answer.body?.id;
      return typeof id === 'string' ? id : null;
    },
    async remove(sentId) {
      await ask(sentId, 'DELETE');
    },
  };
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
