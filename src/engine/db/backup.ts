import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from './database.ts';

/** The day of the last copy that succeeded, "YYYY-MM-DD" local (Cairo) time, in `settings_state` */
export const LAST_BACKUP_KEY = 'last_backup';
/** Set only inside a copy: when it was made, ISO. A database holding it runs from a copy (ADR-028) */
export const BACKUP_COPY_KEY = 'backup_copy';

const COPY_NAME = /^tendershare-\d{4}-\d{2}-\d{2}\.db$/;
const PART_NAME = /^tendershare-\d{4}-\d{2}-\d{2}\.db\.part$/;

export interface BackupOptions {
  /** The folder the copies go to (`BACKUP_DIR`) */
  dir: string;
  /** How many copies are kept; older ones are deleted from `dir` only */
  keep: number;
  now?: () => Date;
}

/**
 * What one check did: the copy it made (null when today's was made already), the old copies and leftover parts it
 * deleted, and those it could not delete, which the next check tries again
 */
export interface BackupResult {
  made: string | null;
  day: string;
  deleted: string[];
  notDeleted: { file: string; reason: string }[];
}

/**
 * The daily copy of the database (ENV-04, ADR-014, ADR-028). `run` makes one when none has succeeded yet this local
 * day, with SQLite's online backup so it is consistent while the program runs; it throws only when the copy fails,
 * and the next run tries again. The copy is written to a temporary name and renamed once whole, so a copy in the
 * folder is never half written. Every run then deletes what is past `keep`, so a delete that failed is tried again.
 */
export function createBackup(db: Db, options: BackupOptions) {
  const { dir, keep, now = () => new Date() } = options;
  const read = db.prepare('SELECT value FROM settings_state WHERE key = ?');
  const write = (target: Db, key: string, value: string, at: string) =>
    target
      .prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at')
      .run(key, value, at);
  const lastDay = (): string | null => (read.get(LAST_BACKUP_KEY) as { value: string } | undefined)?.value ?? null;

  const copy = async (at: Date, day: string): Promise<string> => {
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `tendershare-${day}.db`);
    const part = `${file}.part`;
    rmSync(part, { force: true });
    try {
      await db.backup(part);
      // The copy says it is one, and that today is copied, so a program started on it knows (ADR-028).
      const made = new Database(part);
      try {
        made.pragma('journal_mode = DELETE');
        write(made, BACKUP_COPY_KEY, at.toISOString(), at.toISOString());
        write(made, LAST_BACKUP_KEY, day, at.toISOString());
      } finally {
        made.close();
      }
      renameSync(part, file);
    } catch (err) {
      rmSync(part, { force: true });
      throw err;
    }
    write(db, LAST_BACKUP_KEY, day, at.toISOString());
    return file;
  };

  return {
    /** The day of the last copy that succeeded, or null if none */
    lastDay,

    async run(): Promise<BackupResult> {
      const at = now();
      const day = localDay(at);
      const made = lastDay() === day ? null : await copy(at, day);
      return { made, day, ...prune(dir, keep) };
    },
  };
}

export type Backup = ReturnType<typeof createBackup>;

/**
 * Deletes the program's copies past the newest `keep`, and parts a stopped copy left (no copy is running while this
 * runs: one check at a time). A file is the program's copy only if its name is a copy's and it holds the mark every
 * copy has, so a file of the same name put there by hand is never deleted. Never throws.
 */
function prune(dir: string, keep: number): Pick<BackupResult, 'deleted' | 'notDeleted'> {
  const done: Pick<BackupResult, 'deleted' | 'notDeleted'> = { deleted: [], notDeleted: [] };
  if (!existsSync(dir)) return done;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    done.notDeleted.push({ file: dir, reason: reason(err) });
    return done;
  }
  const copies = names
    .filter((name) => COPY_NAME.test(name) && isCopy(path.join(dir, name)))
    .sort()
    .reverse();
  const old = [...names.filter((name) => PART_NAME.test(name)), ...copies.slice(keep)].map((name) => path.join(dir, name));
  for (const file of old) {
    try {
      rmSync(file, { force: true });
      done.deleted.push(file);
    } catch (err) {
      done.notDeleted.push({ file, reason: reason(err) });
    }
  }
  return done;
}

/** True when the file is a database holding the copy's mark; anything else, or a file that cannot be read, is not */
function isCopy(file: string): boolean {
  try {
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      return db.prepare('SELECT 1 FROM settings_state WHERE key = ?').get(BACKUP_COPY_KEY) !== undefined;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** "YYYY-MM-DD" of a moment in local time (the program runs in Cairo time) */
function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
