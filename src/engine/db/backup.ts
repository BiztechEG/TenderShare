import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from './database.ts';

/** The day of the last copy that succeeded, "YYYY-MM-DD" local (Cairo) time, in `settings_state` */
export const LAST_BACKUP_KEY = 'last_backup';
/** Set only inside a copy: when it was made, ISO. A database holding it runs from a copy (ADR-028) */
export const BACKUP_COPY_KEY = 'backup_copy';

const COPY_NAME = /^tendershare-(\d{4}-\d{2}-\d{2})\.db$/;

export interface BackupOptions {
  /** The folder the copies go to (`BACKUP_DIR`) */
  dir: string;
  /** How many copies are kept; older ones are deleted from `dir` only */
  keep: number;
  now?: () => Date;
}

/** What one check did: a new copy and the copies it deleted, or nothing since today's copy exists */
export type BackupResult = { made: string; deleted: string[] } | { made: null; day: string };

/**
 * The daily copy of the database (ENV-04, ADR-014, ADR-028). `run` makes one when none has succeeded yet this local
 * day, with SQLite's online backup so it is consistent while the program runs; it throws when the copy fails, and the
 * next run tries again. The copy is written to a temporary name and renamed once whole, so a copy in the folder is
 * never half written.
 */
export function createBackup(db: Db, options: BackupOptions) {
  const { dir, keep, now = () => new Date() } = options;
  const read = db.prepare('SELECT value FROM settings_state WHERE key = ?');
  const write = (target: Db, key: string, value: string, at: string) =>
    target
      .prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at')
      .run(key, value, at);

  const lastDay = (): string | null => (read.get(LAST_BACKUP_KEY) as { value: string } | undefined)?.value ?? null;

  return {
    /** The day of the last copy that succeeded, or null if none */
    lastDay,

    async run(): Promise<BackupResult> {
      const at = now();
      const day = localDay(at);
      if (lastDay() === day) return { made: null, day };
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `tendershare-${day}.db`);
      const part = `${file}.part`;
      rmSync(part, { force: true });
      try {
        await db.backup(part);
        // The copy says it is one, and that today is copied, so a program started on it knows (ADR-028).
        const copy = new Database(part);
        try {
          copy.pragma('journal_mode = DELETE');
          write(copy, BACKUP_COPY_KEY, at.toISOString(), at.toISOString());
          write(copy, LAST_BACKUP_KEY, day, at.toISOString());
        } finally {
          copy.close();
        }
        renameSync(part, file);
      } catch (err) {
        rmSync(part, { force: true });
        throw err;
      }
      write(db, LAST_BACKUP_KEY, day, at.toISOString());
      return { made: file, deleted: prune(dir, keep) };
    },
  };
}

export type Backup = ReturnType<typeof createBackup>;

/** Deletes the program's copies past the newest `keep`; any other file in the folder is left alone */
function prune(dir: string, keep: number): string[] {
  const copies = readdirSync(dir)
    .filter((name) => COPY_NAME.test(name))
    .sort()
    .reverse();
  const old = copies.slice(keep).map((name) => path.join(dir, name));
  for (const file of old) rmSync(file, { force: true });
  return old;
}

/** "YYYY-MM-DD" of a moment in local time (the program runs in Cairo time) */
function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
