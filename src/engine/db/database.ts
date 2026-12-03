import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/** The program's SQLite file, under the data folder (overview §3). */
export const DB_FILE = 'tendershare.db';

/** One numbered change to the database. Never edit a step once it has run anywhere: add the next one. */
export interface SchemaStep {
  step: number;
  name: string;
  sql: string;
  /**
   * A step that rebuilds a table other tables point at (SQLite changes a column's rule only by making the table again):
   * foreign keys are off while it runs, as SQLite requires, and every reference is checked before it is recorded.
   */
  foreignKeysOff?: boolean;
}

/** The engine's steps, then the idea's: each owner numbers its own from 1. */
export interface SchemaOwner {
  owner: string;
  steps: readonly SchemaStep[];
}

export class SchemaError extends Error {}

/** Opens (or makes) `<dataDir>/tendershare.db`: WAL, foreign keys on, a short wait when the file is busy. */
export function openDatabase(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, DB_FILE));
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
  } catch (err) {
    // A file that is not a database fails here; close it so the file is not left locked.
    db.close();
    throw err;
  }
  return db;
}

/**
 * Runs, in order, the steps each owner has not run yet; returns them as "owner step name". Each step runs in one
 * transaction with its record in `schema_steps`, so a step that fails leaves nothing behind. A database holding a
 * step this program does not know, or a known step under another name, is refused before anything runs.
 */
export function runSchemaSteps(db: Db, owners: readonly SchemaOwner[]): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_steps (
    owner TEXT NOT NULL,
    step INTEGER NOT NULL,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL,
    PRIMARY KEY (owner, step)
  )`);
  const applied = db.prepare('SELECT owner, step, name FROM schema_steps').all() as { owner: string; step: number; name: string }[];

  for (const { owner, steps } of owners) checkNumbers(owner, steps);
  for (const row of applied) {
    const known = owners.find((o) => o.owner === row.owner)?.steps.find((s) => s.step === row.step);
    if (!known) {
      throw new SchemaError(`The database has ${row.owner} step ${row.step} "${row.name}", unknown to this version of the program`);
    }
    if (known.name !== row.name) {
      throw new SchemaError(`${row.owner} step ${row.step} is "${row.name}" in the database but "${known.name}" in the program`);
    }
  }

  const record = db.prepare('INSERT INTO schema_steps (owner, step, name, applied_at) VALUES (?, ?, ?, ?)');
  const ran: string[] = [];
  for (const { owner, steps } of owners) {
    for (const s of steps) {
      if (applied.some((row) => row.owner === owner && row.step === s.step)) continue;
      // Foreign keys can only be turned off outside a transaction; they are put back as they were whatever happens.
      const keysBefore = s.foreignKeysOff ? db.pragma('foreign_keys', { simple: true }) : null;
      try {
        if (s.foreignKeysOff) db.pragma('foreign_keys = OFF');
        db.transaction(() => {
          db.exec(s.sql);
          if (s.foreignKeysOff) {
            const broken = db.pragma('foreign_key_check') as unknown[];
            if (broken.length > 0) throw new Error(`it would leave ${broken.length} broken reference${broken.length === 1 ? '' : 's'}`);
          }
          record.run(owner, s.step, s.name, new Date().toISOString());
        })();
      } catch (err) {
        throw new SchemaError(`${owner} step ${s.step} "${s.name}" failed: ${(err as Error).message}`);
      } finally {
        if (keysBefore !== null) db.pragma(`foreign_keys = ${keysBefore ? 'ON' : 'OFF'}`);
      }
      ran.push(`${owner} ${s.step} ${s.name}`);
    }
  }
  return ran;
}

/** Steps are numbered 1, 2, 3… in order, so a missing or repeated number is a mistake in the program. */
function checkNumbers(owner: string, steps: readonly SchemaStep[]): void {
  steps.forEach((s, i) => {
    if (s.step !== i + 1) throw new SchemaError(`${owner} steps must be numbered 1, 2, 3… in order; found ${s.step} at place ${i + 1}`);
  });
}
