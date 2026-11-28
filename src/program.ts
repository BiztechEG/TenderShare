import type { FastifyInstance } from 'fastify';
import { BOARD_HOST, buildBoardServer } from './engine/board/server.ts';
import type { RestoreItem } from './engine/board/page.ts';
import { createBackup } from './engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps, type SchemaOwner } from './engine/db/database.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import type { Logger } from './engine/logger.ts';
import { PLATFORM_NAMES, type Platform } from './engine/platforms.ts';
import type { IdeaActions } from './engine/posts/actions.ts';
import { createPosts, type Expired, type KindRule, type Posts } from './engine/posts/posts.ts';
import { createPublishing, type Publisher } from './engine/publish/publisher.ts';
import { createScheduler, type Scheduler } from './engine/schedule/scheduler.ts';
import { type ApprovalBot, type ApprovalBotOptions, createApprovalBot } from './engine/telegram/bot.ts';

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
  /** The daily copy of the database (ENV-04, ADR-014): its folder and how many copies are kept; without it, no copy */
  backup?: { dir: string; keep: number };
  /** What a post recorded on the board's restore page is built on (ENV-06): the idea's item kind and its name there */
  restoreItems?: readonly RestoreItem[];
  /** The platforms published to (PUB-01 to PUB-05); a due target of a platform with none waits, and is missed after an hour */
  publishers?: Partial<Record<Platform, Publisher>>;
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
  // Every expired target is alerted once, whether the expiry job or a late approval on the board closed it (RV18-03).
  const onExpired = (expired: Expired[]) => {
    for (const late of expired) {
      try {
        alert(expiredText(late));
      } catch (err) {
        log.error(`An expiry alert could not be sent: ${reason(err)}`);
      }
    }
  };
  const posts = createPosts(db, { kinds, onExpired, killSwitch });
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
  // Made before expiry so the start's alerts reach the admin's chats; it takes presses only once the board listens.
  if (telegram) bot = createApprovalBot({ ...telegram, db, posts, actions, log });
  // Expiry runs before the board and the bot take any action, then every minute (APR-03).
  const expire = () => {
    posts.expire();
  };
  try {
    expire();
  } catch (err) {
    await scheduler.stop();
    db.close();
    throw new StartError(`Expired approvals could not be closed: ${reason(err)}`);
  }
  scheduler.add({ name: EXPIRY_JOB, pattern: '* * * * *', run: expire });
  const board = buildBoardServer({ version, posts, log, ...(actions ? { actions } : {}), ...(options.restoreItems ? { restoreItems: options.restoreItems } : {}) });
  try {
    await board.listen({ host: BOARD_HOST, port: boardPort });
  } catch (err) {
    await scheduler.stop();
    await board.close();
    db.close();
    throw new StartError(`The board could not start on port ${boardPort}: ${reason(err)}`);
  }
  if (bot) {
    const approvalBot = bot;
    approvalBot.start();
    // Posts waiting for approval are sent now, then every minute: a new post, or a new revision of one (APR-02).
    void approvalBot.offer();
    scheduler.add({ name: BOT_JOB, pattern: '* * * * *', run: () => approvalBot.offer() });
  }
  // What is due goes out every minute, and at start (PUB-01).
  const publishers = options.publishers ?? {};
  const publishing = createPublishing({ posts, publishers, log, alert });
  scheduler.add({ name: PUBLISH_JOB, pattern: '* * * * *', run: () => publishing.run() });
  if (Object.keys(publishers).length > 0) void scheduler.runNow(PUBLISH_JOB);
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
    async stop() {
      await scheduler.stop();
      await bot?.stop();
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

/** The admin's alert for a target that will not go out */
export function expiredText({ post, target, closedAt, reason }: Expired): string {
  const where = `البوست ${post.id} على ${PLATFORM_NAMES[target.platform]} (ميعاده ${target.at.replace('T', ' ')})`;
  if (reason === 'missed')
    return `${where} اتوافق عليه بس ماتنشرش، وعدّى على ميعاده أكتر من ساعة (الجهاز كان مقفول أو النشر كان واقف): مش هيتنشر متأخر. اديله ميعاد جديد من البورد ووافق عليه تاني`;
  return reason === 'ended'
    ? `${where} اتوافق عليه بس ماتنشرش قبل آخره ${closedAt.replace('T', ' ')}: اتشال ومش هيتنشر`
    : `${where} ماتوافقش عليه قبل ${closedAt.replace('T', ' ')}: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`;
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
