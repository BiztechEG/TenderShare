import type { Api } from 'grammy';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import type { Posts } from '../posts/posts.ts';
import { createGraph, form, type Graph, type GraphOptions } from '../publish/graph.ts';
import { askMeta } from './calls.ts';
import { SORT_TRIES } from './comments.ts';
import { instagramAccount, isoOf, list, rows, timeOf } from './meta.ts';
import { type Client, createReplyFlow, type DraftRow, type Drafted, REPLY_WITHIN_MS, type ReplyRow, type ReplySource, reason } from './replies.ts';
import { type CommentSorter, SortUnavailable } from './sort.ts';
import { NotSetUp } from './store.ts';

/** What a message's reply is written for (ENG-05) */
export interface MessageInput {
  platform: 'facebook' | 'instagram';
  /** The message's text */
  message: string;
  /** The message's row: a thanks picks its fixed reply by it, in turn */
  messageId: number;
}

/** Writes the messages' replies (ADR-081); the idea gives it, since only it knows what a message may ask about */
export interface MessageWriter {
  /** Why the message's question cannot be answered (it names no tender the program has); null when it can */
  unanswerable(input: MessageInput): string | null;
  /** A thanks' short fixed reply */
  thanks(input: MessageInput): string;
  /** A question's reply by the AI, checked; throws ReplyUnavailable when the AI does not answer */
  question(input: MessageInput): Promise<Drafted>;
}

export interface MessagesOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin, in the log and the bot's chats */
  alert: (text: string) => void;
  writer: MessageWriter;
  /** The AI that sorts them, as it sorts the comments */
  sorter: CommentSorter;
  /** OPENAI_REPLIES_PER_DAY: shared with the comments' replies */
  perDay: number;
  /** The approval bot's API: the admin's messages */
  telegram: Api;
  chatIds: readonly string[];
  /** The page: its messages (Messenger) read and answered with its token */
  facebook: GraphOptions & { pageId: string };
  /** The account: its messages read and answered through the page, with the page's token */
  instagram?: (GraphOptions & { accountId: string }) | undefined;
  now?: () => Date;
}

/** A reply in the last minutes of Meta's 24-hour window is not sent: it may arrive after the window closed (ADR-081) */
export const LATE_MARGIN_MS = 10 * 60_000;
/** The newest messages of a conversation read at each check */
const MESSAGES_PER_CONVERSATION = 20;
const PAGE_SIZE = 50;
/** The most messages one check sorts; the rest wait for the next */
const SORT_PER_CHECK = 20;
/** What the sorter is told in place of a post's text */
const PRIVATE_MESSAGE = 'This is not a comment under a post: it is a private message a reader sent to the page.';

type Item = Record<string, unknown>;
type MessagePlatform = 'facebook' | 'instagram';

interface MessageRow extends DraftRow {
  platform: MessagePlatform;
}

export type Messages = ReturnType<typeof createMessages>;

/**
 * The messages to the Facebook page and the Instagram account (ENG-05, ADR-081). Each check reads the conversations
 * changed in the last day, keeps the messages of the last 24 hours once, sorts them as the comments are, then drafts
 * their replies: a thanks a fixed one, a question with a tender's link the AI's, the rest the admin's. Every reply waits
 * for the admin's press, since a sent message cannot be deleted, and none goes past Meta's 24-hour window.
 */
export function createMessages(options: MessagesOptions) {
  const { db, posts, log, alert, writer, sorter, now = () => new Date() } = options;
  const { pageId } = options.facebook;
  const graphs: Partial<Record<MessagePlatform, Graph>> = { facebook: createGraph(options.facebook, PLATFORM_NAMES.facebook) };
  if (options.instagram) graphs.instagram = createGraph(options.instagram, PLATFORM_NAMES.instagram);
  const stamp = () => now().toISOString();
  const inbox = `https://business.facebook.com/latest/inbox/all?asset_id=${pageId}`;
  let account: { id: string; username: string } | null = null;
  let stopped = false;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO messages (platform, message_id, conversation_id, sender_id, sender_name, text, link, created_at, kept_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const waiting = db.prepare('SELECT id, platform, text, sort_tries FROM messages WHERE sort IS NULL AND sort_tries < ? ORDER BY id LIMIT ?');
  const sorted = db.prepare('UPDATE messages SET sort = ?, sorted_at = ?, sort_error = NULL WHERE id = ? AND sort IS NULL');
  const sortFailed = db.prepare('UPDATE messages SET sort_tries = sort_tries + 1, sort_error = ? WHERE id = ?');
  const problemOf = db.prepare('SELECT value FROM settings_state WHERE key = ?');
  const setProblem = db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at');
  const clearProblem = db.prepare('DELETE FROM settings_state WHERE key = ?');
  const problemKey = (platform: MessagePlatform) => `messages problem ${platform}`;

  // ---- Reading

  /** Keeps the messages of the last 24 hours of the conversations changed in the last day; how many were new */
  async function read(platform: MessagePlatform, graph: Graph, own: (from: Item | undefined) => boolean): Promise<number> {
    const since = new Date(now().getTime() - REPLY_WITHIN_MS);
    const fields = `id,updated_time${platform === 'facebook' ? ',link' : ''},messages.limit(${MESSAGES_PER_CONVERSATION}){id,message,created_time,from}`;
    const listed = await list(graph, `${pageId}/conversations?platform=${platform === 'facebook' ? 'messenger' : 'instagram'}&fields=${fields}&limit=${PAGE_SIZE}`, 'updated_time', since);
    let added = 0;
    for (const conversation of listed) {
      if (typeof conversation.id !== 'string') continue;
      const link = linkOf(conversation.link) ?? inbox;
      // Meta lists the newest first; kept oldest first, so the replies follow the conversation's order.
      for (const m of rows((conversation.messages as Item | undefined)?.data).reverse()) {
        const from = m.from as Item | undefined;
        if (typeof m.id !== 'string' || typeof from?.id !== 'string' || own(from)) continue;
        if (!(timeOf(m.created_time) >= since.getTime())) continue;
        const name = typeof from.name === 'string' ? from.name : typeof from.username === 'string' ? from.username : null;
        const text = typeof m.message === 'string' ? m.message : '';
        if (insert.run(platform, m.id, conversation.id, from.id, name, text, link, isoOf(m.created_time), stamp()).changes === 1) added++;
      }
    }
    return added;
  }

  /** Messenger's link to the conversation, made whole; null when Meta gave none */
  function linkOf(value: unknown): string | null {
    if (typeof value !== 'string' || value === '') return null;
    return value.startsWith('/') ? `https://www.facebook.com${value}` : value;
  }

  // A passing failure (no network, too many calls) is logged once until the platform reads again.
  const failing = new Map<MessagePlatform, string>();

  async function readOne(platform: MessagePlatform, run: () => Promise<number>): Promise<void> {
    try {
      const added = await run();
      if (added > 0) log.info(`Messages: ${added} new on ${platform}`);
      failing.delete(platform);
      if (clearProblem.run(problemKey(platform)).changes === 1) log.info(`Messages: ${platform} is read again`);
    } catch (err) {
      const why = reason(err);
      if (err instanceof NotSetUp) {
        // Told once, a restart included, until it reads again (ADR-081).
        if (problemOf.get(problemKey(platform)) !== undefined) return;
        setProblem.run(problemKey(platform), why, stamp());
        alert(`الرسايل على ${PLATFORM_NAMES[platform]} مش بتتقري: ${why}. التعليقات شغالة، وهحاول تاني كل شوية`);
        return;
      }
      if (failing.get(platform) === why) return;
      failing.set(platform, why);
      log.warn(`Messages: ${platform} could not be read; trying again at the next check: ${why}`);
    }
  }

  // ---- Sorting

  let sortDown: string | null = null;

  /** Sorts the messages waiting, oldest first, as the comments are: 3 tries, the AI not answering counting none */
  async function sortWaiting(): Promise<void> {
    for (const m of waiting.all(SORT_TRIES, SORT_PER_CHECK) as { id: number; platform: Platform; text: string; sort_tries: number }[]) {
      if (stopped) return;
      // A photo or a sticker alone: nothing to ask the AI about.
      if (m.text.trim() === '') {
        sorted.run('other', stamp(), m.id);
        continue;
      }
      try {
        const sort = await sorter.sort({ comment: m.text, post: PRIVATE_MESSAGE });
        sortDown = null;
        sorted.run(sort, stamp(), m.id);
        log.info(`Message ${m.id} (${m.platform}) sorted: ${sort}`);
      } catch (err) {
        const why = reason(err);
        if (err instanceof SortUnavailable) {
          if (sortDown !== why) log.warn(`Messages: the AI could not be asked; the messages wait for the next check: ${why}`);
          sortDown = why;
          return;
        }
        sortFailed.run(why.slice(0, 500), m.id);
        if (m.sort_tries + 1 >= SORT_TRIES) log.error(`Message ${m.id} could not be sorted after ${SORT_TRIES} tries; it goes to the admin: ${why}`);
        else log.warn(`Message ${m.id} could not be sorted; trying again at the next check: ${why}`);
      }
    }
  }

  // ---- Replies

  const clients: Partial<Record<Platform, Client>> = {};
  for (const [platform, graph] of Object.entries(graphs) as [MessagePlatform, Graph][]) clients[platform] = messageClient(graph, pageId);
  const name = (r: ReplyRow) => PLATFORM_NAMES[r.platform];
  const sender = (r: ReplyRow) => r.author_name ?? 'حد';

  const source: ReplySource<MessageRow> = {
    logName: 'Message replies',
    prefix: 'dm',
    table: 'message_replies',
    column: 'message_id',
    messages: 'message_reply_messages',
    draftable: `SELECT m.id, m.platform, m.text, m.sort FROM messages m
      WHERE m.created_at >= ? AND NOT EXISTS (SELECT 1 FROM message_replies r WHERE r.message_id = m.id)
        AND (m.sort IN ('question', 'thanks', 'negative') OR (m.sort IS NULL AND m.sort_tries >= ?))
      ORDER BY m.id LIMIT ?`,
    joined: `SELECT r.id, r.kind, r.state, r.text, r.why, r.suggested, r.auto, r.sent_id, m.platform, m.message_id AS about, NULL AS parent_id,
      NULL AS post_id, NULL AS target_id, m.sender_name AS author_name, m.text AS said, m.created_at, m.sender_id, m.link,
      (SELECT MAX(x.created_at) FROM messages x WHERE x.platform = m.platform AND x.sender_id = m.sender_id) AS last_at
      FROM message_replies r JOIN messages m ON m.id = r.message_id`,
    plan(m) {
      if (m.sort === null) return { toAdmin: `الـ AI ماقدرش يصنّف الرسالة دي بعد ${SORT_TRIES} محاولات` };
      if (m.sort === 'negative') return { toAdmin: 'الرسالة فيها شكوى أو كلام سلبي: الأحسن ترد عليها بنفسك' };
      const input: MessageInput = { platform: m.platform, message: m.text, messageId: m.id };
      if (m.sort === 'thanks') return { thanks: writer.thanks(input) };
      const cannot = writer.unanswerable(input);
      return cannot !== null ? { toAdmin: cannot } : { ask: () => writer.question(input) };
    },
    describe: (m) => `message ${m.id} (${m.platform})`,
    clients,
    late(r) {
      if (r.last_at === null) return null;
      const closes = Date.parse(r.last_at) + REPLY_WITHIN_MS;
      if (now().getTime() < closes - LATE_MARGIN_MS) return null;
      return `${PLATFORM_NAMES[r.platform]} بتسمح بالرد على الرسايل لحد 24 ساعة بس من آخر رسالة من ${sender(r)}`;
    },
    words: {
      sentTo: (r) => `message ${r.about} (${r.platform})`,
      on: (r) => ` to a message on ${r.platform}`,
      what: (r) => `رسالة من ${sender(r)} على ${name(r)}`,
      the: (r) => `الرسالة من ${sender(r)} على ${name(r)}`,
      where: (r) => `المحادثة (${r.link ?? inbox})`,
      this: 'الرسالة دي',
      intro(r, purpose) {
        const head = { approve: `رد على رسالة على ${name(r)} مستني موافقتك`, answer: `رسالة على ${name(r)} محتاجة ردك`, sent: `اترد على رسالة على ${name(r)}` }[purpose];
        return [head, `المحادثة: ${r.link ?? inbox}`];
      },
      label: 'الرسالة',
      noun: 'message',
    },
  };
  // Always the admin's press, whatever REPLY_APPROVAL says: a sent message cannot be deleted (ADR-081).
  const flow = createReplyFlow({ db, posts, log, alert, approval: true, perDay: options.perDay, telegram: options.telegram, chatIds: options.chatIds, now }, source);

  return {
    /** Reads the messages, sorts them, then drafts and sends the replies; in the comments' job, after the comments */
    async check(): Promise<void> {
      const facebook = graphs.facebook!;
      if (!stopped) await readOne('facebook', () => read('facebook', facebook, (from) => from?.id === pageId));
      const instagram = graphs.instagram;
      if (instagram && options.instagram && !stopped) {
        const accountId = options.instagram.accountId;
        await readOne('instagram', async () => {
          account ??= await instagramAccount(instagram, accountId);
          const { id, username } = account;
          return read('instagram', instagram, (from) => from?.id === id || from?.id === pageId || (typeof from?.username === 'string' && from.username.toLowerCase() === username.toLowerCase()));
        });
      }
      try {
        await sortWaiting();
      } catch (err) {
        log.error(`Messages: they could not be sorted; trying again at the next check: ${reason(err)}`);
      }
      if (!stopped) await flow.check();
    },
    press: flow.press,
    text: flow.text,
    /** No more calls to Meta or the AI; the round going on ends after the call it is in */
    stop(): Promise<void> {
      stopped = true;
      return flow.stop();
    },
  };
}

/** Sends a reply in the conversation: Messenger's and Instagram's both through the page (ADR-081); none can be deleted */
function messageClient(graph: Graph, pageId: string): Client {
  return {
    async send(reply) {
      if (reply.sender_id === null) throw new Error('the message has no sender');
      const body = form({ recipient: JSON.stringify({ id: reply.sender_id }), message: JSON.stringify({ text: reply.text }), messaging_type: 'RESPONSE' });
      const answer = await askMeta(graph, `${pageId}/messages`, body);
      const id = answer.body?.message_id;
      return typeof id === 'string' ? id : null;
    },
  };
}
