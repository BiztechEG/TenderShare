import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKUP_COPY_KEY, createBackup, LAST_BACKUP_KEY } from '../src/engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-backup-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A database with one post in it, a backup folder, and a clock the test moves */
function setup(keep = 14) {
  const root = tempDir();
  const db = openDatabase(path.join(root, 'data'));
  cleanup.push(() => db.open && db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA]);
  let clock = new Date('2026-11-27T09:00');
  createPosts(db, { kinds: TEST_KINDS, now: () => clock }).create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T14:30' }] }));
  const dir = path.join(root, 'backups');
  const backup = createBackup(db, { dir, keep, now: () => clock });
  const setClock = (at: string) => {
    clock = new Date(at);
  };
  const files = () => (existsSync(dir) ? readdirSync(dir).sort() : []);
  return { db, dir, backup, setClock, files };
}

/** A setting of a copy, read from its file */
function settingOf(file: string, key: string): string | null {
  const copy = new Database(file, { readonly: true });
  try {
    return (copy.prepare('SELECT value FROM settings_state WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  } finally {
    copy.close();
  }
}
const setting = (db: Db, key: string) => (db.prepare('SELECT value FROM settings_state WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;

describe('ENV-04 the daily copy of the database', () => {
  it('makes the day its copy with the date in its name, whole and in one file, holding the posts', async () => {
    const { db, dir, backup, files } = setup();
    expect(backup.lastDay()).toBeNull();
    const done = await backup.run();
    const file = path.join(dir, 'tendershare-2026-11-27.db');
    expect(done).toEqual({ made: file, day: '2026-11-27', deleted: [], notDeleted: [] });
    expect(files()).toEqual(['tendershare-2026-11-27.db']);
    const copy = new Database(file, { readonly: true });
    expect((copy.prepare('SELECT COUNT(*) AS n FROM posts').get() as { n: number }).n).toBe(1);
    expect(copy.pragma('journal_mode', { simple: true })).toBe('delete');
    copy.close();
    expect(backup.lastDay()).toBe('2026-11-27');
    expect(setting(db, LAST_BACKUP_KEY)).toBe('2026-11-27');
  });

  it('marks the copy as one, and only the copy (ADR-028)', async () => {
    const { db, dir, backup } = setup();
    await backup.run();
    const file = path.join(dir, 'tendershare-2026-11-27.db');
    expect(settingOf(file, BACKUP_COPY_KEY)).toBe(new Date('2026-11-27T09:00').toISOString());
    expect(settingOf(file, LAST_BACKUP_KEY)).toBe('2026-11-27');
    expect(setting(db, BACKUP_COPY_KEY)).toBeNull();
  });

  it("makes no second copy once today's is made, and the next one on a new day", async () => {
    const { backup, setClock, files } = setup();
    await backup.run();
    setClock('2026-11-27T23:00');
    expect(await backup.run()).toEqual({ made: null, day: '2026-11-27', deleted: [], notDeleted: [] });
    expect(files()).toEqual(['tendershare-2026-11-27.db']);
    setClock('2026-11-28T00:00');
    expect((await backup.run()).made).toMatch(/tendershare-2026-11-28\.db$/);
    expect(files()).toEqual(['tendershare-2026-11-27.db', 'tendershare-2026-11-28.db']);
  });

  it('fails when the copy cannot be made, leaves no part of it and no mark, and the next run makes it', async () => {
    const { dir, backup, setClock, files } = setup();
    // A file where the folder should be: the folder cannot be made.
    writeFileSync(dir, 'not a folder');
    await expect(backup.run()).rejects.toThrow();
    expect(backup.lastDay()).toBeNull();
    rmSync(dir);
    setClock('2026-11-27T10:00');
    expect((await backup.run()).made).toMatch(/tendershare-2026-11-27\.db$/);
    expect(files()).toEqual(['tendershare-2026-11-27.db']);
  });

  it('keeps the newest copies it is told to, and deletes no other file in the folder', async () => {
    const { dir, backup, setClock, files } = setup(2);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'notes.txt'), 'mine');
    writeFileSync(path.join(dir, 'tendershare.db'), 'a copy by hand');
    for (const day of ['2026-11-25', '2026-11-26', '2026-11-27']) {
      setClock(`${day}T09:00`);
      await backup.run();
    }
    expect(files()).toEqual(['notes.txt', 'tendershare-2026-11-26.db', 'tendershare-2026-11-27.db', 'tendershare.db']);
  });

  it("never deletes a file named like a copy that is not the program's, nor counts it (RV25-03)", async () => {
    const { dir, backup, setClock, files } = setup(1);
    mkdirSync(dir, { recursive: true });
    // A file put there by hand under a copy's name, and a database with no copy's mark.
    writeFileSync(path.join(dir, 'tendershare-2026-11-01.db'), 'not a database');
    const other = new Database(path.join(dir, 'tendershare-2026-11-02.db'));
    other.exec('CREATE TABLE settings_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, changed_at TEXT NOT NULL)');
    other.close();
    await backup.run();
    setClock('2026-11-28T09:00');
    await backup.run();
    expect(files()).toEqual(['tendershare-2026-11-01.db', 'tendershare-2026-11-02.db', 'tendershare-2026-11-28.db']);
  });

  it('deletes the part a stopped copy left on an earlier day (RV25-04)', async () => {
    const { dir, backup, files } = setup();
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'tendershare-2026-11-26.db.part'), 'half a copy');
    const done = await backup.run();
    expect(done.deleted).toEqual([path.join(dir, 'tendershare-2026-11-26.db.part')]);
    expect(files()).toEqual(['tendershare-2026-11-27.db']);
  });

  it('tries again at the next check an old copy it could not delete, once today is copied (RV25-05)', async () => {
    const { dir, backup, setClock, files } = setup(1);
    await backup.run();
    // A connection holds the old copy open, so Windows refuses to delete it.
    const held = new Database(path.join(dir, 'tendershare-2026-11-27.db'), { readonly: true });
    setClock('2026-11-28T09:00');
    const first = await backup.run();
    held.close();
    expect(first.made).toMatch(/tendershare-2026-11-28\.db$/);
    if (process.platform === 'win32') {
      expect(first.notDeleted.map((n) => n.file)).toEqual([path.join(dir, 'tendershare-2026-11-27.db')]);
      setClock('2026-11-28T10:00');
      const next = await backup.run();
      expect(next).toMatchObject({ made: null, deleted: [path.join(dir, 'tendershare-2026-11-27.db')], notDeleted: [] });
    }
    expect(files()).toEqual(['tendershare-2026-11-28.db']);
  });

  it('started on a restored copy, makes no second copy that day over the one it came from', async () => {
    const { dir, backup } = setup();
    await backup.run();
    const restoredDir = tempDir();
    const restored = new Database(path.join(dir, 'tendershare-2026-11-27.db'));
    await restored.backup(path.join(restoredDir, 'tendershare.db'));
    restored.close();
    const db = openDatabase(restoredDir);
    cleanup.push(() => db.close());
    const again = createBackup(db, { dir, keep: 14, now: () => new Date('2026-11-27T15:00') });
    expect((await again.run()).made).toBeNull();
  });
});
