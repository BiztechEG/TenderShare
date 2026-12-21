import { type Api, GrammyError, InlineKeyboard } from 'grammy';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import { localTime, type Post, PostRefused, type Posts, type Who } from '../posts/posts.ts';
import { createGraph, form, type Graph, type GraphOptions } from '../publish/graph.ts';
import type { AdminText, Press } from '../telegram/bot.ts';
import { askMeta, NotReached, Refused, telegramFailure, telegramGone, telegramMessage } from './calls.ts';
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
  /** The company page's replies through the program's browser (ENG-04, ADR-083) */
  linkedin?: Client | undefined;
  now?: () => Date;
}

/**
 * A comment or message older than this gets no reply: a late reply reads oddly (ADR-079). A LinkedIn comment counts
 * from when the program read it, as its comments are read once or twice a day (ADR-093)
 */
export const REPLY_WITHIN_MS = 24 * 60 * 60_000;
/** A reply still waiting for the admin this long before its window ends gets one reminder (ENG-08, ADR-097) */
export const REMIND_BEFORE_MS = 2 * 60 * 60_000;
/** The most comments one check drafts a reply for; the rest wait for the next */
const DRAFT_PER_CHECK = 10;
/** The most replies one round sends */
const SEND_PER_ROUND = 20;
/** The comment's text in the admin's message is cut to this */
const COMMENT_SHOWN = 1000;
/** An admin's reply longer than this is refused: no platform's reply needs more */
const ADMIN_TEXT_LIMIT = 2000;
const TEXT_LIMIT = 4096;
const UNEXPECTED = 'حصل خطأ مش متوقع. التفاصيل في اللوج.';
const GONE = 'الرد ده مبقاش موجود';

/** What the admin's message about a reply is for: approving it, answering the comment, or deleting what went */
type Purpose = 'approve' | 'answer' | 'sent';
type Action = 'ok' | 'no' | 'ask-del' | 'del' | 'back';
type State = 'waiting' | 'admin' | 'approved' | 'sending' | 'sent' | 'failed' | 'unknown' | 'dropped' | 'deleted' | 'late';

/** A comment or message that may get a reply: at least these columns */
export interface DraftRow {
  id: number;
  platform: Platform;
  text: string;
  sort: string | null;
}

/** A reply with what it answers, as each source's `joined` gives it */
export interface ReplyRow {
  id: number;
  kind: string | null;
  state: State;
  text: string | null;
  why: string | null;
  suggested: string | null;
  auto: number;
  sent_id: string | null;
  platform: Platform;
  /** The platform's ID of the comment or message answered */
  about: string;
  parent_id: string | null;
  post_id: number | null;
  target_id: number | null;
  author_name: string | null;
  /** The comment's or message's text */
  said: string;
  created_at: string;
  /** A message's sender, its conversation's link and the sender's newest message (ENG-05); null for a comment */
  sender_id: string | null;
  link: string | null;
  last_at: string | null;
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

/** A platform's replies: sends one and gives its ID there, or deletes one by that ID where the platform can */
export interface Client {
  send(reply: ReplyRow & { text: string }): Promise<string | null>;
  remove?(sentId: string): Promise<void>;
  /** Why it sends no more today (LinkedIn's daily cap, ENG-04); null when it can */
  held?(): string | null;
}

/** What one check does with a comment or message: the admin answers it, it gets a fixed thanks, or the AI is asked */
export type Plan = { toAdmin: string } | { thanks: string } | { ask: () => Promise<Drafted> };

/**
 * What the replies answer (ADR-081): the comments on the posts (ENG-02) or the messages to the page and the account
 * (ENG-05). Each has its own tables, its buttons' prefix and its words.
 */
export interface ReplySource<T extends DraftRow> {
  /** The log's name: `Replies` */
  logName: string;
  /** The buttons' prefix: `reply` for the comments */
  prefix: string;
  /** The replies' table, its column of what it answers, and the table of the bot's messages about them */
  table: string;
  column: string;
  messages: string;
  /** What may get a reply: `?` for the oldest time, the tries an unsorted one failed, and how many */
  draftable: string;
  /** The replies (aliased `r`) joined with what they answer, as ReplyRow's columns; no WHERE */
  joined: string;
  plan(row: T): Plan;
  /** The row in English, for the log: "comment 5 on post 3 (facebook)" */
  describe(row: T): string;
  clients: Partial<Record<Platform, Client>>;
  /** Why the reply can no longer go (ENG-05's 24-hour window); null when it can */
  late?(r: ReplyRow): string | null;
  /**
   * Until when the reply can still go (ENG-08): shown in the admin's message, and a reminder 2 hours before. A source
   * that has it keeps `reminded_at` in its replies' table
   */
  until?(r: ReplyRow): Date | null;
  words: {
    /** "comment 12:3 on post 3 (telegram)" */
    sentTo(r: ReplyRow): string;
    /** " on post 3 (facebook)" */
    on(r: ReplyRow): string;
    /** "تعليق على البوست 3 (فيسبوك)" */
    what(r: ReplyRow): string;
    /** "التعليق على البوست 3 (فيسبوك)" */
    the(r: ReplyRow): string;
    /** Where the admin looks: "التعليق على فيسبوك" */
    where(r: ReplyRow): string;
    /** "التعليق ده" */
    this: string;
    /** The admin's message's first lines for a purpose: what it is, then where */
    intro(r: ReplyRow, purpose: Purpose): [string, string];
    /** "التعليق" */
    label: string;
    /** "comment", for the log */
    noun: string;
  };
}

export interface FlowOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  alert: (text: string) => void;
  approval: boolean;
  perDay: number;
  telegram: Api;
  chatIds: readonly string[];
  now?: (() => Date) | undefined;
}

export type Replies = ReturnType<typeof createReplyFlow>;

/** The AI's answers on a Cairo day, to comments and messages together: one daily cap (ADR-081) */
export function askedOn(db: Db): (day: string) => number {
  const count = db.prepare('SELECT (SELECT COUNT(*) FROM comment_replies WHERE ai_day = ?) + (SELECT COUNT(*) FROM message_replies WHERE ai_day = ?) AS n');
  return (day) => (count.get(day, day) as { n: number }).n;
}

/**
 * Answers the questions and thanks in the comments (ENG-02, ADR-079). Each check drafts a reply to the comments sorted
 * since the last: a thanks gets a fixed reply, a question the AI's from the post's data, checked; what cannot be
 * answered goes to the admin to answer on Telegram. With REPLY_APPROVAL on a reply waits for the admin's press; off,
 * it goes at once and the admin can delete it. A comment gets one reply at most, a restart included.
 */
export function createReplies(options: RepliesOptions) {
  const { posts, writer } = options;
  const clients: Partial<Record<Platform, Client>> = { telegram: telegramClient(options.telegram) };
  if (options.facebook) clients.facebook = metaClient(createGraph(options.facebook, PLATFORM_NAMES.facebook), 'comments');
  if (options.instagram) clients.instagram = metaClient(createGraph(options.instagram, PLATFORM_NAMES.instagram), 'replies');
  if (options.linkedin) clients.linkedin = options.linkedin;
  const name = (r: ReplyRow) => PLATFORM_NAMES[r.platform];

  const source: ReplySource<DraftRow & { post_id: number }> = {
    logName: 'Replies',
    prefix: 'reply',
    table: 'comment_replies',
    column: 'comment_id',
    messages: 'reply_messages',
    draftable: `SELECT c.id, c.platform, c.post_id, c.text, c.sort FROM comments c
      WHERE (CASE c.platform WHEN 'linkedin' THEN c.kept_at ELSE c.created_at END) >= ? AND NOT EXISTS (SELECT 1 FROM comment_replies r WHERE r.comment_id = c.id)
        AND (c.sort IN ('question', 'thanks') OR (c.sort IS NULL AND c.sort_tries >= ?))
      ORDER BY c.id LIMIT ?`,
    joined: `SELECT r.id, r.kind, r.state, r.text, r.why, r.suggested, r.auto, r.sent_id, c.platform, c.comment_id AS about, c.parent_id,
      c.post_id, c.target_id, c.author_name, c.text AS said, c.created_at, NULL AS sender_id, NULL AS link, NULL AS last_at
      FROM comment_replies r JOIN comments c ON c.id = r.comment_id`,
    plan(c) {
      if (c.sort === null) return { toAdmin: `الـ AI ماقدرش يصنّف التعليق ده بعد ${SORT_TRIES} محاولات` };
      const post = posts.get(c.post_id);
      if (!post) return { toAdmin: 'البوست بتاع التعليق مش موجود في البرنامج' };
      const input: ReplyInput = { platform: c.platform, comment: c.text, post, commentId: c.id };
      if (c.sort === 'thanks') return { thanks: writer.thanks(input) };
      const cannot = writer.unanswerable(post);
      return cannot !== null ? { toAdmin: cannot } : { ask: () => writer.question(input) };
    },
    describe: (c) => `comment ${c.id} on post ${c.post_id} (${c.platform})`,
    clients,
    words: {
      sentTo: (r) => `comment ${r.about} on post ${r.post_id} (${r.platform})`,
      on: (r) => ` on post ${r.post_id} (${r.platform})`,
      what: (r) => `تعليق على البوست ${r.post_id} (${name(r)})`,
      the: (r) => `التعليق على البوست ${r.post_id} (${name(r)})`,
      where: (r) => `التعليق على ${name(r)}`,
      this: 'التعليق ده',
      intro(r, purpose) {
        const link = r.post_id === null ? undefined : posts.get(r.post_id)?.targets.find((t) => t.id === r.target_id)?.externalId;
        const head = { approve: `رد على تعليق على ${name(r)} مستني موافقتك`, answer: `تعليق على ${name(r)} محتاج ردك`, sent: `اترد على تعليق على ${name(r)}` }[purpose];
        return [head, `البوست ${r.post_id}${link ? `: ${link}` : ''}`];
      },
      label: 'التعليق',
      noun: 'comment',
    },
  };
  return createReplyFlow(options, source);
}

/**
 * The replies' flow for one source (ADR-079, ADR-081): drafting, sending, the admin's messages, presses and texts.
 * One round at a time, in the order asked; none after the stop.
 */
export function createReplyFlow<T extends DraftRow>(options: FlowOptions, source: ReplySource<T>) {
  const { db, posts, log, alert, approval, perDay, telegram: api, chatIds, now = () => new Date() } = options;
  const { table, column, messages, logName, clients, words } = source;
  const stamp = () => now().toISOString();
  const press = new RegExp(`^${source.prefix}-(ok|no|ask-del|del|back):(\\d+)$`);
  // One round at a time, in the order asked; none after the stop, and a round going on ends after the call it is in.
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;
  const queue = (work: () => Promise<void>): Promise<void> => {
    if (stopped) return chain;
    chain = chain.then(work).catch((err: unknown) => log.error(`${logName}: ${reason(err)}`));
    return chain;
  };

  const JOINED = source.joined;
  const draftable = db.prepare(source.draftable);
  const insert = db.prepare(`INSERT OR IGNORE INTO ${table} (${column}, kind, state, text, why, suggested, ai_day, auto, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const asked = askedOn(db);
  const one = db.prepare(`${JOINED} WHERE r.id = ?`);
  const approved = db.prepare(`${JOINED} WHERE r.state = 'approved' ORDER BY r.id LIMIT ?`);
  const cutOff = db.prepare(`${JOINED} WHERE r.state = 'sending' ORDER BY r.id`);
  const open = db.prepare(`${JOINED} WHERE r.state IN ('waiting', 'admin', 'approved') ORDER BY r.id`);
  // Taken only while still `approved`: a reply another round took is never sent twice.
  const claim = db.prepare(`UPDATE ${table} SET state = 'sending' WHERE id = ? AND state = 'approved'`);
  const setState = db.prepare(`UPDATE ${table} SET state = ?, last_error = ? WHERE id = ?`);
  const holdForAdmin = db.prepare(`UPDATE ${table} SET state = 'admin', why = ?, suggested = ?, auto = 0 WHERE id = ? AND state = 'approved'`);
  const markLate = db.prepare(`UPDATE ${table} SET state = 'late', last_error = ? WHERE id = ? AND state IN ('waiting', 'admin', 'approved')`);
  const markSent = db.prepare(`UPDATE ${table} SET state = 'sent', sent_at = ?, sent_id = ?, last_error = NULL WHERE id = ?`);
  const approve = db.prepare(`UPDATE ${table} SET state = 'approved', decided_at = ?, decided_by = ? WHERE id = ? AND state = 'waiting'`);
  const drop = db.prepare(`UPDATE ${table} SET state = 'dropped', decided_at = ?, decided_by = ? WHERE id = ? AND state IN ('waiting', 'admin')`);
  const write = db.prepare(
    `UPDATE ${table} SET kind = 'admin', text = ?, state = 'approved', auto = 0, decided_at = ?, decided_by = ? WHERE id = ? AND state IN ('waiting', 'admin')`,
  );
  const markDeleted = db.prepare(`UPDATE ${table} SET state = 'deleted', deleted_at = ?, deleted_by = ? WHERE id = ? AND state = 'sent'`);
  const toTell = db.prepare(`${JOINED} WHERE r.state IN ('waiting', 'admin') OR (r.state = 'sent' AND r.auto = 1 AND r.sent_at >= ?) ORDER BY r.id`);
  // Only a source with a window keeps when a reply was reminded (ENG-08): comment_replies has no reminded_at.
  const toRemind = source.until ? db.prepare(`${JOINED} WHERE r.state IN ('waiting', 'admin') AND r.reminded_at IS NULL ORDER BY r.id`) : null;
  const markReminded = source.until ? db.prepare(`UPDATE ${table} SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL AND state IN ('waiting', 'admin')`) : null;
  const openMessages = db.prepare(
    `SELECT m.id, m.reply_id, m.purpose, m.chat_id, m.message_id, r.state, r.auto FROM ${messages} m JOIN ${table} r ON r.id = m.reply_id WHERE m.closed_at IS NULL ORDER BY m.id`,
  );
  const hadMessage = db.prepare(`SELECT 1 FROM ${messages} WHERE reply_id = ? AND purpose = ? AND chat_id = ?`);
  const keepMessage = db.prepare(`INSERT INTO ${messages} (reply_id, purpose, chat_id, message_id, sent_at) VALUES (?, ?, ?, ?, ?)`);
  const closeMessage = db.prepare(`UPDATE ${messages} SET closed_at = ? WHERE id = ?`);
  const messageOf = db.prepare(`SELECT reply_id FROM ${messages} WHERE chat_id = ? AND message_id = ?`);
  const openSent = db.prepare(
    `SELECT 1 FROM ${messages} m JOIN ${table} r ON r.id = m.reply_id WHERE m.chat_id = ? AND m.message_id = ? AND m.reply_id = ? AND m.purpose = 'sent' AND m.closed_at IS NULL AND r.state = 'sent'`,
  );

  // A passing failure is logged once until it changes or things work again.
  const told = new Map<string, string>();
  const once = (key: string, text: string) => {
    if (told.get(key) === text) return;
    told.set(key, text);
    log.warn(text);
  };

  /** Where the reply waits, when it cannot go now: the kill switch on, its platform switched off, or its day full */
  function waitNote(platform: Platform): string {
    if (posts.killSwitch().on) return ' لما مفتاح الإيقاف يتقفل';
    if (!posts.platformSwitches()[platform].on) return ` لما ${PLATFORM_NAMES[platform]} تتفتح من البورد`;
    const held = clients[platform]?.held?.() ?? null;
    return held === null ? '' : ` لما ${PLATFORM_NAMES[platform]} تسمح تاني (${held})`;
  }

  // ---- Drafting

  /** The AI not answering is logged once until it answers again */
  let aiDown: string | null = null;

  /** Drafts a reply to the comments sorted since the last check, oldest first; stops when the AI does not answer */
  async function draft(): Promise<void> {
    const since = new Date(now().getTime() - REPLY_WITHIN_MS).toISOString();
    for (const c of draftable.all(since, SORT_TRIES, DRAFT_PER_CHECK) as T[]) {
      if (stopped || posts.killSwitch().on) return;
      if (!(await draftOne(c))) return;
    }
  }

  /** False when the AI did not answer, so the rest wait for the next check */
  async function draftOne(c: T): Promise<boolean> {
    // With REPLY_APPROVAL off a reply is approved as it is made, and the admin gets it with the delete button.
    const ready = approval ? { state: 'waiting' as const, auto: 0 } : { state: 'approved' as const, auto: 1 };
    const reply = (kind: 'ai' | 'thanks', text: string, aiDay: string | null) => {
      insert.run(c.id, kind, ready.state, text, null, null, aiDay, ready.auto, stamp());
      log.info(`${logName}: ${source.describe(c)} has a ${kind} reply`);
    };
    const toAdmin = (why: string, suggested: string | null = null, aiDay: string | null = null) => {
      insert.run(c.id, null, 'admin', null, why, suggested, aiDay, 0, stamp());
      log.info(`${logName}: ${source.describe(c)} goes to the admin: ${why}`);
    };

    const plan = source.plan(c);
    if ('toAdmin' in plan) {
      toAdmin(plan.toAdmin);
      return true;
    }
    if ('thanks' in plan) {
      reply('thanks', plan.thanks, null);
      return true;
    }
    const day = localTime(now()).slice(0, 10);
    if (perDay === 0) toAdmin('الردود بالـ AI مقفولة (OPENAI_REPLIES_PER_DAY=0)');
    else if (asked(day) >= perDay) toAdmin(`وصلنا لحد الردود بالـ AI النهارده (${perDay})`);
    else {
      let drafted: Drafted;
      try {
        drafted = await plan.ask();
      } catch (err) {
        const why = reason(err);
        if (err instanceof ReplyUnavailable) {
          if (aiDown !== why) log.warn(`${logName}: the AI could not be asked; the questions wait for the next check: ${why}`);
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
      log.warn(`${logName}: reply ${r.id}${words.on(r)} was being sent when the program stopped; unknown, never sent again by itself`);
      alert(`الرد على ${words.what(r)} كان بيتبعت لما البرنامج وقف، ومش معروف اتنشر ولا لأ: بص على ${words.where(r)}. مش هيتبعت تاني لوحده`);
    }
  }

  /** Marks a reply that can no longer go `late` and tells the admin; true when it was */
  function lapse(r: ReplyRow): boolean {
    const why = source.late?.(r) ?? null;
    if (why === null) return false;
    if (markLate.run(why, r.id).changes === 1) {
      log.warn(`${logName}: reply ${r.id}${words.on(r)} is late and is not sent: ${why}`);
      alert(`الرد على ${words.what(r)} مش هيتبعت: ${why}. رد بنفسك من ${words.where(r)}`);
    }
    return true;
  }

  /** The replies waiting, to write or to send that can no longer go (ENG-05) */
  function lapseAll(): void {
    if (!source.late) return;
    for (const r of open.all() as ReplyRow[]) lapse(r);
  }

  /**
   * A reply still waiting for the admin 2 hours before its window ends gets one reminder (ENG-08, ADR-097). A window
   * that closed, while the program was off or while the round waited for Telegram, gets only the late notice
   * (RV116-01). The mark and the alert are kept together, so a stop between them loses no reminder (RV116-02).
   */
  function remindAll(): void {
    if (!source.until || !toRemind || !markReminded) return;
    for (const r of toRemind.all() as ReplyRow[]) {
      const until = source.until(r);
      if (until === null || now().getTime() < until.getTime() - REMIND_BEFORE_MS) continue;
      if (lapse(r)) continue;
      const ends = shownTime(until);
      const left = r.state === 'waiting'
        ? 'والرد لسه مستني موافقتك: دوس "انشر الرد ✅" أو ابعت ردك على رسالة البوت قبل كده'
        : `و${words.label} لسه محتاجة ردك: ابعت ردك على رسالة البوت قبل كده`;
      // The alert keeps its text in the same database first, before any network (APR-11).
      const reminded = db.transaction(() => {
        if (markReminded.run(stamp(), r.id).changes !== 1) return false;
        alert(`ميعاد الرد على ${words.what(r)} بيقفل ${ends}، ${left}`);
        return true;
      })();
      if (reminded) log.info(`${logName}: reply ${r.id}${words.on(r)} reminded, its window ends ${ends}`);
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
        once(`client ${r.platform}`, `${logName}: the replies on ${r.platform} cannot be sent, its settings are missing; they wait`);
        continue;
      }
      // The platform's day is full (LinkedIn's cap, ENG-04, ADR-083): a reply that would have gone by itself goes to the
      // admin with its text; one the admin approved or wrote waits until it can go (the next day).
      const held = client.held?.() ?? null;
      if (held !== null) {
        if (r.auto === 1 && holdForAdmin.run(`${held}، فالرد ماتبعتش لوحده: ابعته هنا بنصه (أو بنص تاني) ويتنشر لما ${PLATFORM_NAMES[r.platform]} تسمح تاني، أو رد بنفسك من ${words.where(r)}`, r.text, r.id).changes === 1) {
          log.info(`${logName}: reply ${r.id}${words.on(r)} goes to the admin, the day's cap on ${r.platform} is reached`);
        } else once(`held ${r.platform}`, `${logName}: the day's cap on ${r.platform} is reached; its replies wait: ${held}`);
        continue;
      }
      if (lapse(r)) continue;
      if (claim.run(r.id).changes !== 1) continue;
      try {
        const sentId = await client.send({ ...r, text: r.text });
        markSent.run(stamp(), sentId, r.id);
        told.delete(`send ${r.platform}`);
        log.info(`${logName}: reply ${r.id} sent to ${words.sentTo(r)}`);
      } catch (err) {
        const why = reason(err);
        if (err instanceof NotReached) {
          setState.run('approved', why, r.id);
          skip.add(r.platform);
          once(`send ${r.platform}`, `${logName}: ${r.platform} could not be reached; the replies wait for the next check: ${why}`);
        } else if (err instanceof Refused) {
          setState.run('failed', why, r.id);
          log.error(`${logName}: reply ${r.id}${words.on(r)} refused: ${why}`);
          alert(`الرد على ${words.what(r)} ماتنشرش: ${why}. مش هيتبعت تاني`);
        } else {
          setState.run('unknown', why, r.id);
          log.error(`${logName}: reply ${r.id}${words.on(r)} may have gone or not: ${why}`);
          alert(`الرد على ${words.what(r)} مش معروف اتنشر ولا لأ (${why}): بص على ${words.where(r)}. مش هيتبعت تاني لوحده`);
        }
      }
    }
  }

  // ---- The admin's messages

  const purposeOf = (r: { state: State; auto: number }): Purpose | null =>
    r.state === 'waiting' ? 'approve' : r.state === 'admin' ? 'answer' : r.state === 'sent' && r.auto === 1 ? 'sent' : null;

  const button = (action: Action, id: number) => `${source.prefix}-${action}:${id}`;
  const keyboard = (purpose: Purpose, id: number): InlineKeyboard => {
    if (purpose === 'approve') return new InlineKeyboard().text('انشر الرد ✅', button('ok', id)).text('متردش', button('no', id));
    if (purpose === 'answer') return new InlineKeyboard().text('سيبه', button('no', id));
    return new InlineKeyboard().text('امسح', button('ask-del', id));
  };
  const confirmDelete = (id: number) => new InlineKeyboard().text('أيوه، امسحه', button('del', id)).text('رجوع', button('back', id));

  function messageText(r: ReplyRow, purpose: Purpose): string {
    const [head, where] = words.intro(r, purpose);
    const said = r.said.length > COMMENT_SHOWN ? `${r.said.slice(0, COMMENT_SHOWN)}…` : r.said;
    const first = [head, where, `من ${r.author_name ?? 'مش معروف'} · ${shownTime(new Date(r.created_at))}`];
    // A reply the admin still decides shows until when it can go (ENG-08); the time is the one when the message was sent.
    const until = purpose === 'sent' ? null : (source.until?.(r) ?? null);
    if (until !== null) first.push(`تقدر ترد لحد ${shownTime(until)}`);
    const parts = [
      first.join('\n'),
      `${words.label}:\n${said || '(من غير نص)'}`,
    ];
    if (purpose === 'answer') {
      parts.push(`ليه: ${r.why ?? ''}`);
      // A reply held by the platform's daily cap keeps its kind and shows its text (ENG-04).
      if (r.suggested) parts.push(`${r.kind === null ? 'رد الـ AI اللي اترفض' : 'الرد اللي كان هيتبعت'}:\n${r.suggested}`);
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
      once(`close ${chat}:${messageId}`, `${logName}: the buttons of message ${messageId} in chat ${chat} could not be taken off; trying again at the next round: ${reason(err)}`);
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
          once(`chat ${chat}`, `${logName}: a ${words.noun} could not be sent to chat ${chat}; trying again at the next round: ${reason(err)}`);
        }
      }
    }
  }

  /**
   * One round, in turn: the cut-off replies settled, the late ones told, the approved ones sent, the admin's messages
   * brought up to date, then the reminders of the windows ending
   */
  async function round(): Promise<void> {
    try {
      settleCutOff();
      lapseAll();
      await sendApproved();
      // A message Telegram does not take now holds no reminder back (RV116-03).
      try {
        await sync();
      } finally {
        remindAll();
      }
      told.delete('round');
    } catch (err) {
      once('round', `${logName}: a round could not finish; trying again at the next one: ${reason(err)}`);
    }
  }

  // ---- Presses and texts

  /** Sends a message in a chat under the pressed message; a failure is logged */
  async function say(chat: string, under: number | undefined, text: string): Promise<void> {
    try {
      await api.sendMessage(chat, text, under === undefined ? {} : { reply_parameters: { message_id: under, allow_sending_without_reply: true } });
    } catch (err) {
      log.error(`${logName}: a message could not be sent to chat ${chat}: ${reason(err)}`);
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

  /**
   * Deletes a sent reply on its platform and records who asked (the bot's admin, or the board: ENG-06, ADR-084); the
   * answer for the admin. Nothing is recorded when the platform could not delete it.
   */
  async function deleteSent(r: ReplyRow, who: Who | 'board'): Promise<{ ok: boolean; text: string }> {
    const name = PLATFORM_NAMES[r.platform];
    const client = clients[r.platform];
    if (!client?.remove || r.sent_id === null) return { ok: false, text: `ماقدرتش أمسح الرد ده من هنا: امسحه من ${name} نفسها` };
    const from = who === 'board' ? 'the board' : 'the bot';
    try {
      await client.remove(r.sent_id);
    } catch (err) {
      log.warn(`${logName}: reply ${r.id}${words.on(r)} could not be deleted from ${from}: ${reason(err)}`);
      return { ok: false, text: `ماقدرتش أمسح الرد على ${words.the(r)}: ${reason(err)}. جرّب تاني أو امسحه من ${name} نفسها` };
    }
    markDeleted.run(stamp(), JSON.stringify(who), r.id);
    log.info(`${logName}: reply ${r.id}${words.on(r)} deleted from ${from}`);
    return { ok: true, text: `اتمسح الرد على ${words.the(r)}` };
  }

  /** Deletes a sent reply on its platform, then tells the chat it was pressed in; works with the kill switch on */
  async function remove(id: number, chat: string, messageId: number, who: Who): Promise<void> {
    const r = one.get(id) as ReplyRow | undefined;
    // Deleted from another chat meanwhile: its buttons come off.
    if (!r || r.state !== 'sent') return sync();
    const done = await deleteSent(r, who);
    await say(chat, messageId, done.text);
    if (!done.ok) return setButtons(chat, messageId, id, keyboard('sent', id));
    await sync();
  }

  /** What a press does now (in the database), its answer, and what follows in turn */
  function decide(action: Action, id: number, p: Press): { answer: string; then?: () => Promise<void> } {
    const r = one.get(id) as ReplyRow | undefined;
    if (!r) return { answer: GONE };
    const who = JSON.stringify(p.who);
    if (action === 'ok') {
      // Past its window: never approved, so the answer does not promise it goes out.
      if (r.state === 'waiting' && lapse(r)) return { answer: `الرد ده مش هيتبعت: فات ميعاد الرد على ${words.this}`, then: round };
      if (approve.run(stamp(), who, id).changes !== 1) return { answer: 'الرد ده اتاخد فيه قرار قبل كده', then: round };
      log.info(`${logName}: reply ${id}${words.on(r)} approved from the bot`);
      return { answer: `تمام، الرد هيتنشر${waitNote(r.platform)}`, then: round };
    }
    if (action === 'no') {
      if (drop.run(stamp(), who, id).changes !== 1) return { answer: 'الرد ده اتاخد فيه قرار قبل كده', then: round };
      log.info(`${logName}: ${words.noun}${words.on(r)} left with no reply from the bot`);
      return { answer: `تمام، مش هنرد على ${words.this}`, then: round };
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
        log.error(`${logName}: the ${words.noun}s could not be answered; trying again at the next check: ${reason(err)}`);
      }
      await queue(round);
    },
    /**
     * A press on a reply's button (ENG-02). Its decision is written at once and answered; what follows goes in turn, not
     * waited for, since the bot handles one update at a time. False for a button that is not a reply's.
     */
    async press(p: Press): Promise<boolean> {
      const match = press.exec(p.data);
      if (!match) return false;
      let decided: ReturnType<typeof decide>;
      try {
        decided = decide(match[1] as Action, Number(match[2]), p);
      } catch (err) {
        log.error(`${logName}: the press ${p.data} failed: ${reason(err)}`);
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
        else if (write.run(text, stamp(), JSON.stringify(t.who), r.id).changes !== 1) answer = `${words.this} اتاخد فيه قرار قبل كده، فالنص ده مش هيتنشر`;
        else {
          log.info(`${logName}: the admin wrote the reply to a ${words.noun}${words.on(r)}`);
          answer = `تمام، ردك هيتنشر على ${PLATFORM_NAMES[r.platform]}${waitNote(r.platform)}`;
          go = true;
        }
      } catch (err) {
        log.error(`${logName}: an admin's text could not be taken: ${reason(err)}`);
        answer = UNEXPECTED;
      }
      await t.reply(answer);
      if (go) void queue(round);
      return true;
    },
    /**
     * Deletes a sent reply as the admin asked from the board (ENG-06, ADR-084), in turn with the rounds, so it may wait
     * for one going on; the bot's delete button comes off its messages. The answer for the admin; a refusal or a failure
     * is a PostRefused. Works with the kill switch on: it publishes nothing.
     */
    deleteReply(id: number): Promise<string> {
      return new Promise<string>((resolve, reject) => {
        if (stopped) {
          reject(new PostRefused('البرنامج بيقفل دلوقتي: جرّب تاني بعد ما يشتغل'));
          return;
        }
        void queue(async () => {
          try {
            const r = one.get(id) as ReplyRow | undefined;
            if (!r) throw new PostRefused(GONE);
            if (r.state === 'deleted') throw new PostRefused('الرد ده اتمسح قبل كده');
            if (r.state !== 'sent') throw new PostRefused('الرد ده ماتنشرش، فمفيش حاجة تتمسح');
            const done = await deleteSent(r, 'board');
            if (!done.ok) throw new PostRefused(done.text);
            resolve(done.text);
          } catch (err) {
            reject(err);
            return;
          }
          await sync();
        });
      });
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
  return {
    async send(reply) {
      const { chat, message } = telegramMessage(reply.about);
      try {
        const sent = await api.sendMessage(chat, reply.text, { reply_parameters: { message_id: message } });
        return `${chat}:${sent.message_id}`;
      } catch (err) {
        throw telegramFailure(err);
      }
    },
    async remove(sentId) {
      const { chat, message } = telegramMessage(sentId);
      try {
        await api.deleteMessage(chat, message);
      } catch (err) {
        // Deleted already: what was asked is done.
        if (telegramGone(err)) return;
        throw telegramFailure(err);
      }
    },
  };
}

/**
 * Meta's replies: Facebook's under the comment (`/comments`), Instagram's on it (`/replies`). Both keep two levels, so a
 * reply to a reply goes under its top-level comment.
 */
function metaClient(graph: Graph, edge: 'comments' | 'replies'): Client {
  return {
    async send(reply) {
      const answer = await askMeta(graph, `${reply.parent_id ?? reply.about}/${edge}`, form({ message: reply.text }));
      const id = answer.body?.id;
      return typeof id === 'string' ? id : null;
    },
    async remove(sentId) {
      await askMeta(graph, sentId, 'DELETE');
    },
  };
}

/** A time as the admin reads it: Cairo's, `2026-11-28 12:50` */
function shownTime(date: Date): string {
  return localTime(date).replace('T', ' ');
}

export function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
