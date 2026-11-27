import type { FastifyInstance } from 'fastify';
import { BOARD_HOST, type BoardActions, buildBoardServer } from './engine/board/server.ts';
import { type Db, openDatabase, runSchemaSteps, type SchemaOwner } from './engine/db/database.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import type { Logger } from './engine/logger.ts';
import { PLATFORM_NAMES } from './engine/platforms.ts';
import { createPosts, type Expired, type KindRule, type Posts } from './engine/posts/posts.ts';
import { createScheduler, type Scheduler } from './engine/schedule/scheduler.ts';

export interface ProgramOptions {
  dataDir: string;
  boardPort: number;
  version: string;
  log: Logger;
  /** The engine's schema steps first, then the tender idea's (overview §3); the idea's come with SRC-04. */
  schema?: readonly SchemaOwner[];
  /** What the idea does for the board's "new image" and "swap" buttons (CNT-10) */
  actions?: BoardActions;
  /** The rule of each post kind the idea makes (APR-03); a post of another kind is refused */
  kinds?: Readonly<Record<string, KindRule>>;
  /** Tells the admin something went wrong; the log until the Telegram bot comes (APR-02) */
  alert?: (text: string) => void;
}

export interface Program {
  db: Db;
  posts: Posts;
  scheduler: Scheduler;
  board: FastifyInstance;
  /** Stops the jobs and waits for a run still going, then closes the board and the database */
  stop(): Promise<void>;
}

/** Why the program could not start; the reason is logged by `main`. */
export class StartError extends Error {}

/**
 * Opens the database and runs its schema steps, then starts the scheduler and the board. Any failure closes what
 * was already open and throws a StartError, so the board never answers on a database that is not ready.
 */
export async function startProgram(options: ProgramOptions): Promise<Program> {
  const { dataDir, boardPort, version, log, schema = [ENGINE_SCHEMA], actions, kinds = {}, alert = (text: string) => log.warn(`Alert: ${text}`) } = options;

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
  const posts = createPosts(db, { kinds, onExpired });
  // Expiry runs before the board takes any action, then every minute (APR-03).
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
  const board = buildBoardServer({ version, posts, log, ...(actions ? { actions } : {}) });
  try {
    await board.listen({ host: BOARD_HOST, port: boardPort });
  } catch (err) {
    await scheduler.stop();
    await board.close();
    db.close();
    throw new StartError(`The board could not start on port ${boardPort}: ${reason(err)}`);
  }

  return {
    db,
    posts,
    scheduler,
    board,
    async stop() {
      await scheduler.stop();
      await board.close();
      db.close();
    },
  };
}

/** The one-minute job that closes targets whose approval has closed (APR-03) */
export const EXPIRY_JOB = 'approval-expiry';

/** The admin's alert for a target that will not go out */
export function expiredText({ post, target, closedAt }: Expired): string {
  const where = `البوست ${post.id} على ${PLATFORM_NAMES[target.platform]} (ميعاده ${target.at.replace('T', ' ')})`;
  return target.state === 'approved'
    ? `${where} اتوافق عليه بس ماتنشرش قبل آخره ${closedAt.replace('T', ' ')}: اتشال ومش هيتنشر`
    : `${where} ماتوافقش عليه قبل ${closedAt.replace('T', ' ')}: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`;
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
