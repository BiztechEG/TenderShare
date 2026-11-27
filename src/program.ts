import type { FastifyInstance } from 'fastify';
import { BOARD_HOST, type BoardActions, buildBoardServer } from './engine/board/server.ts';
import { type Db, openDatabase, runSchemaSteps, type SchemaOwner } from './engine/db/database.ts';
import { ENGINE_SCHEMA } from './engine/db/steps.ts';
import type { Logger } from './engine/logger.ts';
import { createPosts, type Posts } from './engine/posts/posts.ts';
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
  const { dataDir, boardPort, version, log, schema = [ENGINE_SCHEMA], actions } = options;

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
  const posts = createPosts(db);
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

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
