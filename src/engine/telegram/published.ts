import { type Api, GrammyError, InlineKeyboard } from 'grammy';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { type Platform, targetName, targetNames } from '../platforms.ts';
import { type Post, PostRefused, type Posts, type Target, type Who } from '../posts/posts.ts';
import type { Publisher } from '../publish/publisher.ts';
import type { Press } from './bot.ts';

export interface PublishedNoticesOptions {
  db: Db;
  posts: Posts;
  /** The platforms published to: each one's `remove` deletes what it published (ADR-082) */
  publishers: Partial<Record<Platform, Publisher>>;
  /** The approval bot's Telegram client */
  api: Api;
  /** The admin's chats */
  chatIds: readonly string[];
  log: Logger;
  /** What the post is, as the bot says it; its kind and items by default */
  describe?: ((post: Post) => string) | undefined;
}

export type PublishedNotices = ReturnType<typeof createPublishedNotices>;

/** Telegram's limit on a message's text */
const TEXT_LIMIT = 4096;
/** A press on a published post's message: ask to delete it, delete it, or go back (APR-15) */
const PRESS = /^pub-(ask|del|back):(\d+)$/;
const UNEXPECTED = 'حصل خطأ مش متوقع، والتفاصيل في اللوج.';

interface NoticeRow {
  id: number;
  post_id: number;
  chat_id: string;
  message_id: number | null;
  pending: number;
  closed_at: string | null;
}

/**
 * The admin's message for each post that went out with APPROVAL=off (APR-15, ADR-073, ADR-082): one per post and
 * chat, edited as more of its platforms go out, with each one's link and a delete button. A press asks once more, then
 * takes the post down: what was not published yet is rejected, and each platform's publisher deletes what it
 * published; one that cannot (LinkedIn, WhatsApp, a story's link) is named for the admin to delete by hand, with its
 * link. A post is still taken down while the kill switch is on: a delete publishes nothing.
 */
export function createPublishedNotices({ db, posts, publishers, api, chatIds, log, describe }: PublishedNoticesOptions) {
  const chats = new Set(chatIds);
  const describeOf = (post: Post) => (describe ? describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);

  const ask = db.prepare(
    'INSERT INTO published_messages (post_id, chat_id, made_at) VALUES (?, ?, ?) ON CONFLICT (post_id, chat_id) DO UPDATE SET pending = pending + 1, closed_at = NULL',
  );
  const waiting = db.prepare('SELECT id, post_id, chat_id, message_id, pending, closed_at FROM published_messages WHERE pending > 0 ORDER BY id');
  const sentAs = db.prepare('UPDATE published_messages SET message_id = ?, sent_at = COALESCE(sent_at, ?) WHERE id = ?');
  const done = db.prepare('UPDATE published_messages SET pending = 0 WHERE id = ? AND pending = ?');
  const lost = db.prepare('UPDATE published_messages SET message_id = NULL WHERE id = ?');
  const openRow = db.prepare('SELECT id FROM published_messages WHERE post_id = ? AND chat_id = ? AND message_id = ? AND closed_at IS NULL');
  const again = db.prepare('UPDATE published_messages SET pending = pending + 1, closed_at = COALESCE(closed_at, ?) WHERE post_id = ?');
  const reopen = db.prepare('UPDATE published_messages SET pending = pending + 1, closed_at = NULL WHERE post_id = ?');

  // A refusal is logged once per chat until a send works, not every minute.
  const failing = new Map<string, string>();
  const report = (key: string, text: string) => {
    if (failing.get(key) === text) return;
    failing.set(key, text);
    log.error(text);
  };

  /** The message: each platform the post went out on with its link, or that it was deleted; what is still to go */
  function noticeText(post: Post): string {
    const out = post.targets.filter((t) => t.state === 'published');
    const gone = out.length > 0 && out.every((t) => t.deletedAt !== null);
    const lines = [`${gone ? '🗑️ اتمسح' : '✅ اتنشر'}: بوست ${post.id}`, describeOf(post), ''];
    for (const t of out) lines.push(`${targetName(t)}: ${t.deletedAt !== null ? 'اتمسح' : (t.externalId ?? '')}`);
    for (const t of post.targets.filter((w) => w.state === 'approved' || w.state === 'publishing')) lines.push(`${targetName(t)}: هيتنشر ${t.at.replace('T', ' ')}`);
    const text = lines.join('\n');
    return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text;
  }

  /** The delete button while something of the post is out and not deleted, and its message is open */
  const keyboard = (post: Post, open: boolean) =>
    open && post.targets.some((t) => t.state === 'published' && t.deletedAt === null) ? new InlineKeyboard().text('امسحه 🗑️', `pub-ask:${post.id}`) : new InlineKeyboard();
  const confirm = (postId: number) => new InlineKeyboard().text('أيوه، امسحه من كل مكان', `pub-del:${postId}`).text('رجوع', `pub-back:${postId}`);

  /** Sends or edits every message asked for; one Telegram refuses is tried again at the next round */
  async function sync(): Promise<void> {
    for (const row of waiting.all() as NoticeRow[]) {
      if (!chats.has(row.chat_id)) continue;
      const post = posts.get(row.post_id);
      if (!post) {
        done.run(row.id, row.pending);
        continue;
      }
      const text = noticeText(post);
      const reply_markup = keyboard(post, row.closed_at === null);
      try {
        if (row.message_id === null) {
          const sent = await api.sendMessage(row.chat_id, text, { reply_markup, link_preview_options: { is_disabled: true } });
          sentAs.run(sent.message_id, new Date().toISOString(), row.id);
        } else {
          try {
            await api.editMessageText(row.chat_id, row.message_id, text, { reply_markup, link_preview_options: { is_disabled: true } });
          } catch (err) {
            // The same text and buttons: nothing to change.
            if (!(err instanceof GrammyError && /message is not modified/i.test(err.description))) throw err;
          }
        }
        done.run(row.id, row.pending);
        failing.delete(row.chat_id);
      } catch (err) {
        // The admin deleted the message: a new one is sent at the next round.
        if (err instanceof GrammyError && /message to edit not found/i.test(err.description)) {
          lost.run(row.id);
          continue;
        }
        report(row.chat_id, `Telegram: the message of published post ${row.post_id} could not be sent to chat ${row.chat_id}; trying again in a minute: ${problem(err)}`);
        if (!(err instanceof GrammyError)) return;
      }
    }
  }

  /**
   * Takes the post down (APR-15): rejects what is not out yet, then deletes what is, one platform at a time. The
   * summary for the admin, and whether a delete failed (its button stays, to try again).
   */
  async function takeDown(postId: number, who: Who): Promise<{ summary: string; retry: boolean }> {
    const before = posts.get(postId);
    if (!before) return { summary: `البوست ${postId} مش موجود`, retry: false };
    try {
      posts.reject(before.id, before.revision, 'bot', who);
    } catch (err) {
      // Nothing left to reject: it is all out, or over.
      if (!(err instanceof PostRefused)) throw err;
    }
    const after = posts.get(postId) ?? before;
    const was = new Map(before.targets.map((t) => [t.id, t.state]));
    const cancelled = after.targets.filter((t) => t.state === 'rejected' && (was.get(t.id) === 'prepared' || was.get(t.id) === 'approved'));
    const unknown = before.targets.filter((t) => t.state === 'unknown');
    const going = after.targets.filter((t) => t.state === 'publishing');
    const deleted: Target[] = [];
    const byHand: string[] = [];
    let retry = false;
    for (const t of after.targets.filter((o) => o.state === 'published' && o.deletedAt === null)) {
      const link = t.externalId ?? '';
      const remove = publishers[t.platform]?.remove;
      if (!remove || link === '') {
        byHand.push(`امسحه بإيدك من ${targetName(t)}: ${link}`);
        continue;
      }
      try {
        if (await remove({ link, format: t.format })) {
          posts.markDeleted(t.id, 'bot', who);
          deleted.push(t);
        } else byHand.push(`امسحه بإيدك من ${targetName(t)}: ${link}`);
      } catch (err) {
        retry = true;
        byHand.push(`ماقدرتش أمسحه من ${targetName(t)} (${problem(err)}): امسحه بإيدك أو دوس امسحه تاني: ${link}`);
        log.error(`Post ${postId} could not be deleted from ${t.platform}${t.format === 'story' ? ' story' : ''}: ${problem(err)}`);
      }
    }
    const lines = [`بوست ${postId}:`];
    if (deleted.length > 0) lines.push(`اتمسح من ${targetNames(deleted)}`);
    lines.push(...byHand);
    if (cancelled.length > 0) lines.push(`ومش هيتنشر على ${targetNames(cancelled)}`);
    if (going.length > 0) lines.push(`بيتنشر دلوقتي على ${targetNames(going)}: هتوصلك رسالة لما يخلص، وامسحه منها`);
    for (const t of unknown) lines.push(`مش معروف اتنشر على ${targetName(t)} ولا لأ: بص عليه، ولو لقيته امسحه بإيدك`);
    if (lines.length === 1) lines.push('مفيش حاجة منه منشورة ولا مستنية تتنشر');
    log.info(`Post ${postId} taken down from the bot: deleted from ${deleted.map((t) => t.platform).join(', ') || 'nothing'}; ${byHand.length} to delete by hand; ${cancelled.length} target(s) rejected`);
    return { summary: lines.join('\n'), retry };
  }

  // One round at a time: a press never edits a message a sync is sending, nor two deletes run at once. None after the stop.
  let running: Promise<void> = Promise.resolve();
  let closed = false;
  const queue = (work: () => Promise<void>): Promise<void> =>
    closed ? running : (running = running.then(work).catch((err: unknown) => log.error(`Telegram: the published posts' messages failed: ${problem(err)}`)));

  /** The press as the admin made it: its message must still be the post's open one */
  async function press(p: Press): Promise<boolean> {
    const match = PRESS.exec(p.data);
    if (!match) return false;
    const action = match[1] as 'ask' | 'del' | 'back';
    const postId = Number(match[2]);
    const messageId = p.messageId;
    if (messageId === undefined || !openRow.get(postId, p.chat, messageId)) {
      await p.answer(`رسالة البوست ${postId} دي اتقفلت`);
      return true;
    }
    if (action !== 'del') {
      await p.answer();
      const post = posts.get(postId);
      if (post) void queue(async () => void (await api.editMessageReplyMarkup(p.chat, messageId, { reply_markup: action === 'ask' ? confirm(postId) : keyboard(post, true) })));
      return true;
    }
    await p.answer('بمسحه…');
    // Not waited for: the bot takes the other presses meanwhile; the stop waits for it.
    void queue(async () => {
      let result: { summary: string; retry: boolean };
      try {
        result = await takeDown(postId, p.who);
      } catch (err) {
        log.error(`Post ${postId} could not be taken down: ${problem(err)}`);
        result = { summary: `بوست ${postId}: ${UNEXPECTED}`, retry: true };
      }
      if (result.retry) reopen.run(postId);
      else again.run(new Date().toISOString(), postId);
      try {
        await api.sendMessage(p.chat, result.summary, { reply_parameters: { message_id: messageId }, link_preview_options: { is_disabled: true } });
      } catch (err) {
        log.error(`Telegram: the take-down of post ${postId} could not be told in chat ${p.chat}: ${problem(err)}\n${result.summary}`);
      }
      await sync();
    });
    return true;
  }

  return {
    /** A target of the post was saved as published (APR-15): its message is sent, or edited with the new link */
    published(postId: number): void {
      const at = new Date().toISOString();
      db.transaction(() => {
        for (const chat of chats) ask.run(postId, chat, at);
      })();
      void queue(sync);
    },
    /** Sends what is waiting; every minute, so a message Telegram did not take goes later */
    sync: (): Promise<void> => queue(sync),
    press,
    /** Waits for the round going; none after it */
    async stop(): Promise<void> {
      closed = true;
      await running;
    },
  };
}

function problem(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
