import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../../src/engine/db/steps.ts';
import type { Claimed, KindRule, ReadyPost } from '../../src/engine/posts/posts.ts';

const open: Db[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A new database in a temp folder with the engine's tables, closed and removed after each test */
export function postsDb(): Db {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-posts-'));
  dirs.push(dir);
  const db = openDatabase(dir);
  open.push(db);
  runSchemaSteps(db, [ENGINE_SCHEMA]);
  return db;
}

/** The kinds the tests make: `tender` waits for its time and closes 30 minutes before it; `archive` goes out once approved */
export const TEST_KINDS: Record<string, KindRule> = { tender: { waitsForTime: true, closesBefore: 30 }, archive: { waitsForTime: false } };

/** A tender post for 2026-11-27 on Telegram and Facebook at 10:00, ending 2026-11-28 */
export const ready = (over: Partial<ReadyPost> = {}): ReadyPost => ({
  kind: 'tender',
  endsAt: '2026-11-28T23:59',
  captions: { telegram: 'كابشن تليجرام', facebook: 'كابشن فيسبوك', instagram: 'كابشن إنستجرام' },
  image: 'C:/data/images/2026-11-27/1.png',
  items: [{ kind: 'tender', id: '501' }],
  targets: [
    { platform: 'telegram', at: '2026-11-27T10:00' },
    { platform: 'facebook', at: '2026-11-27T10:00' },
  ],
  ...over,
});

/** The claimed target's post with these captions: one saved before the posts checked the platforms' limits (FIX-01) */
export const withCaptions = (claimed: Claimed, captions: ReadyPost['captions']): Claimed => ({ ...claimed, post: { ...claimed.post, captions: { ...claimed.post.captions, ...captions } } });

/** A target recorded published at `at` (ISO) with its link, as the scheduler records it, without a publisher (APR-05) */
export function publishedAt(db: Db, targetId: number, at: string, link = 'https://example.test/post'): void {
  db.prepare("UPDATE post_targets SET state = 'published', external_id = ? WHERE id = ?").run(link, targetId);
  const { post_id } = db.prepare('SELECT post_id FROM post_targets WHERE id = ?').get(targetId) as { post_id: number };
  db.prepare("INSERT INTO events (at, post_id, target_id, revision, source, action) VALUES (?, ?, ?, 1, 'scheduler', 'published')").run(at, post_id, targetId);
}
