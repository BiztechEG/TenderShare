import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { BOARD_HOST, type BoardBrowser, type BoardPage, buildBoardServer } from './engine/board/server.ts';
import { type Comments, createComments } from './engine/comments/comments.ts';
import { createLinkedInComments, type LinkedInCommentsSettings } from './engine/comments/linkedin.ts';
import { createMessages, type Messages, type MessageWriter } from './engine/comments/messages.ts';
import { createReplies, type Replies, type ReplyWriter } from './engine/comments/replies.ts';
import type { CommentSorter } from './engine/comments/sort.ts';
import type { RestoreItem } from './engine/board/page.ts';
import { createBackup } from './engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps, type SchemaOwner } from './engine/db/database.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import type { Logger } from './engine/logger.ts';
import { PLATFORM_NAMES, type Platform, targetName, targetNames } from './engine/platforms.ts';
import type { GraphOptions } from './engine/publish/graph.ts';
import type { IdeaActions } from './engine/posts/actions.ts';
import { createPosts, type Expired, type Interrupted, type KindRule, type Post, type Posts } from './engine/posts/posts.ts';
import { createPublishing, type Publisher } from './engine/publish/publisher.ts';
import { createReminders } from './engine/schedule/reminders.ts';
import { createScheduler, type Scheduler } from './engine/schedule/scheduler.ts';
import { type ApprovalBot, type ApprovalBotOptions, createApprovalBot } from './engine/telegram/bot.ts';
import { createPublishedNotices, type PublishedNotices } from './engine/telegram/published.ts';

export interface ProgramOptions {
  dataDir: string;
  boardPort: number;
  version: string;
  log: Logger;
  /** The engine's schema steps first, then the tender idea's (overview §3); the idea's come with SRC-04. */
  schema?: readonly SchemaOwner[];
  /** What the idea does for the board's and the bot's "new image" and "swap" buttons, made once the posts exist (CNT-10) */
  actions?: (engine: { db: Db; posts: Posts; log: Logger }) => IdeaActions;
  /** The rule of each post kind the idea makes (APR-03); a post of another kind is refused */
  kinds?: Readonly<Record<string, KindRule>>;
  /** The approval bot's token and the admin's chats (APR-02); without it the bot is off and alerts go to the log only */
  telegram?: Pick<ApprovalBotOptions, 'token' | 'chatIds' | 'config'> | undefined;
  /** Tells the admin something went wrong; by default the log, and the bot's chats when it is on */
  alert?: (text: string) => void;
  /** The kill switch in the settings (APR-04, ADR-027): publishing stays stopped whatever the board says */
  killSwitch?: boolean;
  /**
   * APPROVAL (APR-03, APR-15, ADR-073, ADR-082): on by default, each post waits for the admin. Off, the program
   * approves each by itself, except one `holds` gives a reason for (a full AI image, ADR-077); with the bot, the admin
   * is offered it with reject and swap, and gets it once out with its links and a delete button. Back on, what the
   * program approved and has not sent waits for the admin again.
   */
  approval?: { on: boolean; holds?: ((post: Post) => string | null) | undefined } | undefined;
  /** The daily copy of the database (ENV-04, ADR-014): its folder and how many copies are kept; without it, no copy */
  backup?: { dir: string; keep: number };
  /** What a post recorded on the board's restore page is built on (ENV-06): the idea's item kind and its name there */
  restoreItems?: readonly RestoreItem[];
  /** How the history page's search names an item's ID (APR-06), such as "رقم المناقصة"; it reads the IDs as restoreItems do */
  searchLabel?: string;
  /** The idea's own read-only pages on the board, such as its clicks report, made once the posts exist (ADR-071) */
  pages?: (engine: { db: Db; posts: Posts; log: Logger }) => readonly BoardPage[];
  /** The platforms published to (PUB-01 to PUB-05); a due target of a platform with none waits, and is missed after an hour */
  publishers?: Partial<Record<Platform, Publisher>>;
  /** The most targets a platform may have on one Cairo day (PUB-04, ADR-039); a platform not named has no limit */
  dailyLimits?: Partial<Record<Platform, number>>;
  /** The waits before an API publisher's retries (PUB-06); RETRY_WAITS_MS by default, shorter in tests */
  retryWaits?: readonly number[];
  /** The reminders' and the comments' clock (APR-12, ENG-01); the tests give their own */
  now?: () => Date;
  /**
   * Reading the comments on the program's posts every few minutes, and sorting them (ENG-01, ADR-078): Telegram's
   * through the bot from the channel's discussion group, Facebook's and Instagram's with the page's token. Without it,
   * or with no platform, none are read.
   */
  comments?: CommentsSettings | undefined;
  /** The board's page that opens the program's browser on the screen (PUB-11, ADR-091), when a browser platform is set up */
  browser?: BoardBrowser | undefined;
}

export interface CommentsSettings {
  /** Minutes between two checks: 1 to 60 */
  everyMinutes: number;
  /** The channel whose discussion group holds the comments; read only with the bot on */
  telegramChannel?: string | undefined;
  facebook?: (GraphOptions & { pageId: string }) | undefined;
  instagram?: (GraphOptions & { accountId: string }) | undefined;
  /** The company page's, through the program's browser (ENG-04, ADR-083): read, answered and deleted as the page */
  linkedin?: LinkedInCommentsSettings | undefined;
  /**
   * The AI that sorts them and the messages, given the database once it is open (ENG-07: the idea's links); without it
   * they are kept unsorted
   */
  sorter?: ((db: Db) => CommentSorter) | undefined;
  /**
   * The replies to their questions and thanks (ENG-02, ADR-079): who writes them, given the database once it is open;
   * whether each waits for the admin's approval (REPLY_APPROVAL, ADR-075); and the questions the AI may answer on a
   * Cairo day. They need the bot and the admin's chats; without them none is written. With `messages` and the page,
   * the messages to the page and the account are read and answered too, always after the admin's press (ENG-05, ADR-081).
   */
  replies?: { writer: (db: Db) => ReplyWriter; approval: boolean; perDay: number; messages?: ((db: Db) => MessageWriter) | undefined } | undefined;
}

export interface Program {
  db: Db;
  posts: Posts;
  scheduler: Scheduler;
  board: FastifyInstance;
  /** The approval bot, when its settings are given (APR-02) */
  bot: ApprovalBot | null;
  /** Tells the admin something went wrong, as the program does; the idea's jobs use it too */
  alert: (text: string) => void;
  /**
   * Sends the admin a plain message, such as the weekly report (EXT-02): to the bot's chats, or to the log when the
   * bot is off; false when no chat got it, so it can be sent again
   */
  tell: (text: string) => Promise<boolean>;
  /** Stops the jobs and waits for a run still going, then stops the bot, closes the board and the database */
  stop(): Promise<void>;
}

/** Why the program could not start; the reason is logged by `main`. */
export class StartError extends Error {}

/**
 * Opens the database and runs its schema steps, then starts the scheduler and the board. Any failure closes what
 * was already open and throws a StartError, so the board never answers on a database that is not ready.
 */
export async function startProgram(options: ProgramOptions): Promise<Program> {
  const { dataDir, boardPort, version, log, schema = [ENGINE_SCHEMA], kinds = {}, telegram, killSwitch = false } = options;
  let bot: ApprovalBot | null = null;
  const alert =
    options.alert ??
    ((text: string) => {
      log.warn(`Alert: ${text}`);
      void bot?.alert(text);
    });

  let db: Db;
  try {
    db = openDatabase(dataDir);
  } catch (err) {
    throw new StartError(`The database could not be opened in ${dataDir}: ${reason(err)}`);
  }
  try {
    for (const step of runSchemaSteps(db, schema)) log.info(`Database step done: ${step}`);
  } catch (err) {
    db.close();
    throw new StartError(`The database in ${dataDir} could not be prepared: ${reason(err)}`);
  }

  const scheduler = createScheduler(log);
  // Every expired target is alerted once, whether the expiry job or a late approval on the board closed it (RV18-03);
  // the targets of one post closed for one reason in the same call are one alert (APR-17).
  const onExpired = (expired: Expired[]) => {
    for (const text of expiredTexts(expired)) {
      try {
        alert(text);
      } catch (err) {
        log.error(`An expiry alert could not be sent: ${reason(err)}`);
      }
    }
  };
  const posts = createPosts(db, { kinds, onExpired, killSwitch, ...(options.dailyLimits ? { dailyLimits: options.dailyLimits } : {}) });
  // A stop outlasts a restart (ADR-027): said at start, so the log shows why nothing goes out.
  const stopped = posts.killSwitch();
  if (stopped.on) {
    const why = [
      stopped.restored !== null && `running from a database copy made at ${stopped.restored}: record every post since it on the board's restore page, http://${BOARD_HOST}:${boardPort}/restore`,
      stopped.bySetting && 'KILL_SWITCH=on in .env',
      stopped.byBoard && `from the board since ${stopped.changedAt}`,
    ].filter((reason) => reason !== false);
    log.warn(`The kill switch is on (${why.join('; ')}): nothing is published until it is off`);
  }
  const actions = options.actions?.({ db, posts, log });
  const pages = options.pages?.({ db, posts, log });
  const publishers = options.publishers ?? {};
  // APPROVAL=off (APR-15): the program approves by itself what it can; what it holds is logged once per reason.
  const selfApproving = options.approval?.on === false;
  const holds = options.approval?.holds;
  const selfApprove = () => {
    const { approved, held } = posts.selfApprove(holds);
    for (const post of approved) log.info(`Post ${post.id} was approved by the program itself (APPROVAL=off)`);
    for (const { post, reason: why } of held) log.info(`Post ${post.id} waits for the admin's approval (APPROVAL=off): ${why}`);
  };
  // Made before expiry so the start's alerts are kept for the admin's chats; it takes presses and sends them only once
  // the board listens (RV81-02).
  if (telegram) bot = createApprovalBot({ ...telegram, db, posts, actions, log, ...(selfApproving ? { selfApprove } : {}) });
  // The admin's message for each post that went out by itself, with its delete button (APR-15, ADR-082).
  let notices: PublishedNotices | null = null;
  if (bot && selfApproving && telegram && telegram.chatIds.length > 0) {
    const describe = actions?.describe;
    notices = createPublishedNotices({ db, posts, publishers, api: bot.bot.api, chatIds: telegram.chatIds, log, describe: describe ? (post) => describe(post) : undefined });
    const take = notices;
    bot.takePresses((press) => take.press(press));
  } else if (selfApproving) {
    log.warn('APPROVAL=off without the Telegram bot and TELEGRAM_CHAT_IDS: the posts go out by themselves and no delete button reaches the admin');
  }
  const comments = commentsOf(options.comments, { db, posts, log, alert, bot, adminIds: telegram?.chatIds ?? [], now: options.now });
  // Expiry runs before the board and the bot take any action, then every minute (APR-03); with APPROVAL=off the
  // program then approves what it can (APR-15).
  const expire = () => {
    posts.expire();
    if (selfApproving) selfApprove();
  };
  try {
    expire();
    // APPROVAL back on: what the program approved by itself and has not sent waits for the admin, before anything is
    // published (APR-03, APR-15).
    if (!selfApproving) {
      const taken = posts.takeBackSelfApprovals();
      if (taken.length > 0) log.warn(`APPROVAL=on: ${taken.length} target(s) the program had approved by itself wait for the admin's approval again`);
    }
  } catch (err) {
    await scheduler.stop();
    db.close();
    throw new StartError(`Expired approvals could not be closed: ${reason(err)}`);
  }
  scheduler.add({ name: EXPIRY_JOB, pattern: '* * * * *', run: expire });
  // The comments page (ENG-06, ADR-084): a sent reply deleted and a hidden comment shown again from it.
  const replies = comments?.replies;
  const boardComments = comments
    ? { db, deleteReply: replies ? (id: number) => replies.deleteReply(id) : undefined, showComment: (id: number, by: string) => comments.show(id, by) }
    : undefined;
  const board = buildBoardServer({ version, posts, log, ...(actions ? { actions } : {}), ...(boardComments ? { comments: boardComments } : {}), ...(options.restoreItems ? { restoreItems: options.restoreItems } : {}), ...(options.searchLabel ? { searchLabel: options.searchLabel } : {}), ...(pages ? { pages } : {}), ...(options.browser ? { browser: options.browser } : {}), setUp: Object.keys(publishers) as Platform[], imageDir: path.join(dataDir, 'images', 'own'), screenshotDir: path.join(dataDir, 'screenshots'), selfApproving });
  try {
    await board.listen({ host: BOARD_HOST, port: boardPort });
  } catch (err) {
    await scheduler.stop();
    await board.close();
    db.close();
    throw new StartError(`The board could not start on port ${boardPort}: ${reason(err)}`);
  }
  // A target left `publishing` by a stop while it was sent is settled before anything is published (PUB-06, ADR-016).
  // Only once the board listens: a second program started on the same database stops at its port before it touches a
  // target the first is sending (RV30-01). Nothing is published, nor any board request served, before this runs.
  let interrupted: Interrupted[];
  try {
    interrupted = posts.interrupted();
  } catch (err) {
    await scheduler.stop();
    await board.close();
    db.close();
    throw new StartError(`The posts left publishing at the last stop could not be settled: ${reason(err)}`);
  }
  for (const found of interrupted) {
    if (found.link !== null) log.info(`Post ${found.post.id} on ${found.target.platform}${found.target.format === 'story' ? ' story' : ''} was being published at the last stop and had its link: published, ${found.link}`);
    else {
      log.warn(`Post ${found.post.id} on ${found.target.platform}${found.target.format === 'story' ? ' story' : ''} was being published at the last stop: unknown, never sent again by itself`);
      alert(interruptedText(found));
    }
  }
  if (bot) {
    const approvalBot = bot;
    approvalBot.start();
    // Posts waiting for approval are sent now, then every minute: a new post, or a new revision of one (APR-02). The
    // alerts Telegram did not take yet, kept over a restart, have their own job, so a slow one never holds the other (APR-11).
    void approvalBot.offer();
    approvalBot.openAlerts();
    void approvalBot.sendKept();
    // The published posts' messages Telegram did not take yet go with the same job (APR-15).
    const published = notices;
    void published?.sync();
    scheduler.add({
      name: BOT_JOB,
      pattern: '* * * * *',
      run: async () => {
        await Promise.all([approvalBot.offer(), published?.sync()]);
      },
    });
    scheduler.add({ name: ALERT_JOB, pattern: '* * * * *', run: () => approvalBot.sendKept() });
  }
  // What is due goes out every minute, and at start (PUB-01). A run is not waited for: its retries wait minutes
  // (PUB-06), and the next minute's run must not be skipped for them; a target being sent is not due again.
  const told = notices;
  const publishing = createPublishing({
    posts,
    publishers,
    log,
    alert,
    ...(options.retryWaits ? { retryWaits: options.retryWaits } : {}),
    ...(told ? { onPublished: ({ postId }: { postId: number }) => told.published(postId) } : {}),
  });
  scheduler.add({
    name: PUBLISH_JOB,
    pattern: '* * * * *',
    run: () => {
      publishing.run().catch((err: unknown) => log.error(`Publishing failed: ${reason(err)}`));
    },
  });
  if (Object.keys(publishers).length > 0) void scheduler.runNow(PUBLISH_JOB);
  if (comments) {
    // Every few minutes and at start, once the board holds its port (ENG-01); a check still going skips the next.
    // The replies are drafted from what the check sorted, then sent, in the same run (ENG-02).
    scheduler.add({
      name: COMMENTS_JOB,
      pattern: `*/${comments.everyMinutes} * * * *`,
      run: async () => {
        await comments.check();
        await comments.replies?.check();
        // The messages to the page and the account, after the comments (ENG-05).
        await comments.messages?.check();
      },
    });
    void scheduler.runNow(COMMENTS_JOB);
  }
  // The posts still waiting 30 minutes before their time are told every minute, through the alerts, so a message
  // Telegram does not take now is kept (APR-12, APR-11); counted from now, none for a moment passed while off.
  // A message that fails is logged by the job, after the others went (RV83-05).
  const reminders = createReminders({
    list: () => posts.list(),
    kinds,
    deadline: (post, target) => posts.targetDeadline(post, target),
    describe: actions?.describe ? (post) => actions.describe!(post) : undefined,
    send: (text) => alert(text),
    now: options.now,
  });
  scheduler.add({ name: REMINDER_JOB, pattern: '* * * * *', run: () => reminders.run() });
  if (options.backup) {
    // A copy at start, then a check every hour until one succeeds that day (ADR-014). A failure is logged each time
    // and told once a day; it never stops the program.
    const { dir } = options.backup;
    const backup = createBackup(db, options.backup);
    let failedDay = '';
    scheduler.add({
      name: BACKUP_JOB,
      pattern: '0 * * * *',
      run: async () => {
        try {
          const done = await backup.run();
          if (done.made) log.info(`Database copied to ${done.made}`);
          if (done.deleted.length > 0) log.info(`Old database copies deleted: ${done.deleted.join(', ')}`);
          // The copy is made; a file that could not be deleted is tried again at the next check.
          for (const { file, reason: why } of done.notDeleted) log.warn(`An old database copy could not be deleted, trying again within the hour: ${file}: ${why}`);
        } catch (err) {
          log.error(`The database could not be copied to ${dir}; trying again within the hour: ${reason(err)}`);
          const day = new Date().toDateString();
          if (failedDay !== day) alert(`النسخة الاحتياطية للداتابيز ماتعملتش في ${dir}، وهحاول تاني كل ساعة: ${reason(err)}`);
          failedDay = day;
        }
      },
    });
    await scheduler.runNow(BACKUP_JOB);
  }

  return {
    db,
    posts,
    scheduler,
    board,
    bot,
    alert,
    async tell(text) {
      if (bot) return bot.tell(text);
      log.info(`For the admin (the Telegram bot is off): ${text}`);
      return true;
    },
    async stop() {
      // Both stop at once: a slow job must not let a waiting retry run out and send after the stop (RV30-03). Retries
      // waiting are cut off (their targets approved again) and the sends going are waited for (PUB-06).
      comments?.stop();
      // No round of replies starts after this; the one going on is waited for with the bot, before the database closes.
      const repliesStopped = Promise.all([comments?.replies?.stop(), comments?.messages?.stop()]);
      await Promise.all([scheduler.stop(), publishing.stop()]);
      await bot?.stop();
      await notices?.stop();
      await repliesStopped;
      await board.close();
      db.close();
    },
  };
}

/** The one-minute job that closes targets whose approval has closed (APR-03) */
export const EXPIRY_JOB = 'approval-expiry';
/** The hourly job that copies the database when today has no copy yet (ENV-04) */
export const BACKUP_JOB = 'database-backup';
/** The one-minute job that publishes the targets due (PUB-01) */
export const PUBLISH_JOB = 'publish';
/** The one-minute job that sends the bot's chats the posts waiting for approval (APR-02) */
export const BOT_JOB = 'telegram-offer';
/** The one-minute job that sends the bot's chats the alerts Telegram did not take yet (APR-11) */
export const ALERT_JOB = 'telegram-alerts';
/** The one-minute job that reminds the admin of the posts still waiting 30 minutes before their time (APR-12) */
export const REMINDER_JOB = 'approval-reminder';
/** The job that reads the comments on the program's posts and sorts them, then answers them, every few minutes (ENG-01, ENG-02) */
export const COMMENTS_JOB = 'comments';

/**
 * The comments component with its platforms, and the bot handing it the group's messages (ENG-01); null when no
 * platform is read. Telegram's need the bot: a channel set with the bot off is left out. With it, the replies (ENG-02),
 * when they are set and the bot has the admin's chats: the bot hands them the presses and texts that are theirs.
 */
function commentsOf(
  settings: CommentsSettings | undefined,
  engine: { db: Db; posts: Posts; log: Logger; alert: (text: string) => void; bot: ApprovalBot | null; adminIds: readonly string[]; now: (() => Date) | undefined },
): (Comments & { everyMinutes: number; replies: Replies | null; messages: Messages | null }) | null {
  if (!settings) return null;
  const { bot } = engine;
  const telegram = bot && settings.telegramChannel ? { api: bot.bot.api, channel: settings.telegramChannel, adminIds: engine.adminIds } : undefined;
  if (!telegram && !settings.facebook && !settings.instagram && !settings.linkedin) return null;
  // One for the comments' reads and deletes and for the replies, so they share LinkedIn's daily cap.
  // One sorter for the comments and the messages (ENG-07).
  const sorter = settings.sorter?.(engine.db);
  const linkedin = settings.linkedin && createLinkedInComments({ ...settings.linkedin, db: engine.db, posts: engine.posts, log: engine.log, alert: engine.alert, now: engine.now });
  const comments = createComments({
    db: engine.db,
    posts: engine.posts,
    log: engine.log,
    alert: engine.alert,
    telegram,
    facebook: settings.facebook,
    instagram: settings.instagram,
    linkedin,
    sorter,
    ...(engine.now ? { now: engine.now } : {}),
  });
  if (telegram) bot?.takeGroupMessages((message) => comments.take(message));
  let replies: Replies | null = null;
  let messages: Messages | null = null;
  if (settings.replies && (!bot || engine.adminIds.length === 0)) {
    // Nothing could be approved or told (ADR-079).
    engine.log.warn('The comments get no replies: they need the Telegram bot and TELEGRAM_CHAT_IDS, to approve them and to tell the admin');
  } else if (settings.replies && bot) {
    replies = createReplies({
      db: engine.db,
      posts: engine.posts,
      log: engine.log,
      alert: engine.alert,
      writer: settings.replies.writer(engine.db),
      approval: settings.replies.approval,
      perDay: settings.replies.perDay,
      telegram: bot.bot.api,
      chatIds: engine.adminIds,
      facebook: settings.facebook,
      instagram: settings.instagram,
      linkedin: linkedin?.client,
      ...(engine.now ? { now: engine.now } : {}),
    });
    if (settings.replies.messages && settings.facebook && sorter) {
      messages = createMessages({
        db: engine.db,
        posts: engine.posts,
        log: engine.log,
        alert: engine.alert,
        writer: settings.replies.messages(engine.db),
        sorter,
        perDay: settings.replies.perDay,
        telegram: bot.bot.api,
        chatIds: engine.adminIds,
        facebook: settings.facebook,
        instagram: settings.instagram,
        ...(engine.now ? { now: engine.now } : {}),
      });
    }
    // A press or a text is the comments' replies' when its button or message is theirs, otherwise the messages' (ENG-05).
    const both = { replies, messages };
    bot.takeReplies(
      async (press) => (await both.replies.press(press)) || ((await both.messages?.press(press)) ?? false),
      async (text) => (await both.replies.text(text)) || ((await both.messages?.text(text)) ?? false),
    );
  }
  return { ...comments, everyMinutes: settings.everyMinutes, replies, messages };
}

/** The admin's alert for a target found `publishing` at start, with no link saved (PUB-06) */
export function interruptedText({ post, target }: Interrupted): string {
  const where = `البوست ${post.id} على ${targetName(target)} (ميعاده ${target.at.replace('T', ' ')})`;
  return `${where} كان بيتنشر لما البرنامج وقف، ومش معروف اتنشر ولا لأ: بص على ${targetName(target)}. لو لقيته سجّل لينكه في البورد، ولو مش موجود اديله ميعاد جديد. مش هيتبعت تاني لوحده`;
}

/** The admin's alert for a target that will not go out */
export function expiredText(late: Expired): string {
  return expiredTexts([late])[0]!;
}

/**
 * The admin's alerts for targets that will not go out: one per post and reason, in the order they came, naming all its
 * platforms with their times (APR-17)
 */
export function expiredTexts(expired: readonly Expired[]): string[] {
  const groups = new Map<string, Expired[]>();
  for (const late of expired) {
    const key = `${late.post.id} ${late.reason}`;
    groups.set(key, [...(groups.get(key) ?? []), late]);
  }
  return [...groups.values()].map(oneAlert);
}

function oneAlert(group: Expired[]): string {
  const { post, closedAt, reason } = group[0]!;
  const time = (at: string) => at.replace('T', ' ');
  // Approvals that closed at different moments name each moment beside its time, so targets are put together only
  // when both their time and their close are the same: a story's close can differ from its feed's at one time (RV113-01).
  const eachClose = reason === 'approval' && !group.every((late) => late.closedAt === closedAt);
  const byTime = new Map<string, Expired[]>();
  for (const late of group) {
    const key = eachClose ? `${late.target.at} ${late.closedAt}` : late.target.at;
    byTime.set(key, [...(byTime.get(key) ?? []), late]);
  }
  const parts = [...byTime.values()].map((same) => {
    const closed = eachClose ? `، الموافقة قفلت ${time(same[0]!.closedAt)}` : '';
    return `${targetNames(same.map((late) => late.target))} (ميعاده ${time(same[0]!.target.at)}${closed})`;
  });
  const where = `البوست ${post.id} على ${parts.join(' و')}`;
  if (reason === 'limit') {
    const platforms = [...new Set(group.map((late) => late.target.platform))];
    const names = platforms.map((p) => PLATFORM_NAMES[p]).join(' و');
    const settings = platforms.map((p) => `DAILY_LIMIT_${p.toUpperCase()}`).join(' و ');
    const reached = platforms.length === 1 ? 'وصل لحده' : 'وصلوا لحدهم';
    return `${where} ماتنشرش: ${names} ${reached} في اليوم ده (${settings}). اديله ميعاد في يوم تاني من البورد ووافق عليه تاني، أو شيله`;
  }
  if (reason === 'missed')
    return `${where} اتوافق عليه بس ماتنشرش، وعدّى على ميعاده أكتر من ساعة (الجهاز كان مقفول، أو النشر كان واقف، أو المنصة كانت مقفولة من البورد): مش هيتنشر متأخر. اديله ميعاد جديد من البورد ووافق عليه تاني`;
  if (reason === 'ended') return `${where} اتوافق عليه بس ماتنشرش قبل آخره ${time(closedAt)}: اتشال ومش هيتنشر`;
  const before = eachClose ? 'قبل ما الموافقة تقفل' : `قبل ${time(closedAt)}`;
  return `${where} ماتوافقش عليه ${before}: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`;
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
