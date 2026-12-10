import type { Db } from '../db/database.ts';
import type { Platform } from '../platforms.ts';
import type { CommentSort } from './sort.ts';

/**
 * A platform's comments cannot be read until the admin sets something up (no discussion group, a missing permission):
 * told once (ENG-01). Any other failure (no network, a rate limit) is only logged and tried again at the next check.
 */
export class NotSetUp extends Error {}

/** The program's post a comment can be on: a published target, by the platform's links to it */
export type FindTarget = (links: readonly string[]) => { targetId: number; postId: number } | null;

/** A comment as a platform gave it, tied to the program's post it is on */
export interface NewComment {
  platform: Platform;
  /** The platform's own ID; Telegram's is "<group chat>:<message>" */
  commentId: string;
  targetId: number;
  postId: number;
  /** The comment it answers, when it is a reply to one */
  parentId: string | null;
  authorId: string | null;
  authorName: string | null;
  text: string;
  /** ISO */
  createdAt: string;
}

/** A Telegram channel post's automatic forward to its discussion group: its comments are the replies in its thread */
export interface Thread {
  chatId: string;
  messageId: number;
  channelId: string;
  channelUsername: string | null;
  channelMessageId: number;
}

/** A kept comment waiting for its sort */
export interface WaitingComment {
  id: number;
  platform: Platform;
  postId: number;
  text: string;
  sortTries: number;
}

export type CommentStore = ReturnType<typeof createCommentStore>;

/** The comments' tables (engine step 7, ADR-078) */
export function createCommentStore(db: Db, now: () => Date) {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO comments (platform, comment_id, target_id, post_id, parent_id, author_id, author_name, text, created_at, kept_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const has = db.prepare('SELECT 1 FROM comments WHERE platform = ? AND comment_id = ?');
  const ofComment = db.prepare('SELECT target_id, post_id FROM comments WHERE platform = ? AND comment_id = ?');
  const markOf = db.prepare('SELECT mark FROM comment_marks WHERE target_id = ?');
  const setMark = db.prepare('INSERT INTO comment_marks (target_id, mark, read_at) VALUES (?, ?, ?) ON CONFLICT (target_id) DO UPDATE SET mark = excluded.mark, read_at = excluded.read_at');
  const insertThread = db.prepare('INSERT OR IGNORE INTO comment_threads (chat_id, message_id, channel_id, channel_username, channel_message_id, kept_at) VALUES (?, ?, ?, ?, ?, ?)');
  const threadOf = db.prepare('SELECT chat_id, message_id, channel_id, channel_username, channel_message_id FROM comment_threads WHERE chat_id = ? AND message_id = ?');
  const threadChat = db.prepare('SELECT 1 FROM comment_threads WHERE chat_id = ? LIMIT 1');
  const waiting = db.prepare('SELECT id, platform, post_id, text, sort_tries FROM comments WHERE sort IS NULL AND sort_tries < ? ORDER BY id LIMIT ?');
  const sorted = db.prepare('UPDATE comments SET sort = ?, sorted_at = ?, sort_error = NULL WHERE id = ? AND sort IS NULL');
  const sortFailed = db.prepare('UPDATE comments SET sort_tries = sort_tries + 1, sort_error = ? WHERE id = ?');
  const problemOf = db.prepare('SELECT value FROM settings_state WHERE key = ?');
  const setProblem = db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at');
  const clearProblem = db.prepare('DELETE FROM settings_state WHERE key = ?');
  const stamp = () => now().toISOString();
  const problemKey = (platform: Platform) => `comments problem ${platform}`;

  const keepOne = (c: NewComment): boolean =>
    insert.run(c.platform, c.commentId, c.targetId, c.postId, c.parentId, c.authorId, c.authorName, c.text, c.createdAt, stamp()).changes === 1;

  return {
    /** Keeps a comment; false when it was kept before (ENG-01: each once, a restart included) */
    keep: keepOne,
    /**
     * Keeps a post's comments read in one go, then its mark, in one transaction: a read cut off keeps nothing, so the
     * next one starts again from the newest. How many were new.
     */
    keepRead: db.transaction((comments: readonly NewComment[], targetId: number, mark: string): number => {
      let added = 0;
      for (const c of comments) if (keepOne(c)) added++;
      setMark.run(targetId, mark, stamp());
      return added;
    }),
    has(platform: Platform, commentId: string): boolean {
      return has.get(platform, commentId) !== undefined;
    },
    /** The post a kept comment is on */
    postOf(platform: Platform, commentId: string): { targetId: number; postId: number } | null {
      const row = ofComment.get(platform, commentId) as { target_id: number; post_id: number } | undefined;
      return row ? { targetId: row.target_id, postId: row.post_id } : null;
    },
    /** What the post's comments looked like when they were last read; null when never */
    mark(targetId: number): string | null {
      return (markOf.get(targetId) as { mark: string } | undefined)?.mark ?? null;
    },
    keepThread(t: Thread): void {
      insertThread.run(t.chatId, t.messageId, t.channelId, t.channelUsername, t.channelMessageId, stamp());
    },
    thread(chatId: string, messageId: number): Thread | null {
      const row = threadOf.get(chatId, messageId) as { chat_id: string; message_id: number; channel_id: string; channel_username: string | null; channel_message_id: number } | undefined;
      return row ? { chatId: row.chat_id, messageId: row.message_id, channelId: row.channel_id, channelUsername: row.channel_username, channelMessageId: row.channel_message_id } : null;
    },
    /** True for a chat that holds a channel post's thread: the channel's discussion group */
    isThreadChat(chatId: string): boolean {
      return threadChat.get(chatId) !== undefined;
    },
    /** The comments still to sort, oldest first, leaving out those that failed `tries` times */
    waiting(tries: number, limit: number): WaitingComment[] {
      const rows = waiting.all(tries, limit) as { id: number; platform: Platform; post_id: number; text: string; sort_tries: number }[];
      return rows.map((r) => ({ id: r.id, platform: r.platform, postId: r.post_id, text: r.text, sortTries: r.sort_tries }));
    },
    sorted(id: number, sort: CommentSort): void {
      sorted.run(sort, stamp(), id);
    },
    sortFailed(id: number, error: string): void {
      sortFailed.run(error.slice(0, 500), id);
    },
    /** The platform's reading problem already told the admin, until it reads again */
    problem(platform: Platform): string | null {
      return (problemOf.get(problemKey(platform)) as { value: string } | undefined)?.value ?? null;
    },
    setProblem(platform: Platform, text: string): void {
      setProblem.run(problemKey(platform), text, stamp());
    },
    /** True when there was a problem to clear */
    clearProblem(platform: Platform): boolean {
      return clearProblem.run(problemKey(platform)).changes === 1;
    },
  };
}
