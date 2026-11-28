import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { createBackup } from '../src/engine/db/backup.ts';
import { DB_FILE, openDatabase } from '../src/engine/db/database.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { selectTenders } from '../src/tenders/content/select.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';
import { tender } from './fixtures/tenders.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-restore-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * A post approved for 10:00 on Telegram and Facebook, then the day's copy made at 09:00, then that copy restored as the
 * program's database, opened at 12:00 on a clock the test moves
 */
async function restored() {
  const live = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const before = createPosts(live, { kinds: TEST_KINDS, now: () => clock });
  const id = before.create(ready());
  before.approve(id, 1, 'board', 'admin');
  clock = new Date('2026-11-27T09:00');
  const backups = tempDir();
  const made = (await createBackup(live, { dir: backups, keep: 14, now: () => clock }).run()).made!;
  const dataDir = tempDir();
  copyFileSync(made, path.join(dataDir, DB_FILE));
  const db = openDatabase(dataDir);
  cleanup.push(() => db.open && db.close());
  clock = new Date('2026-11-27T12:00');
  const make = (killSwitch = false) => createPosts(db, { kinds: TEST_KINDS, now: () => clock, killSwitch });
  const posts = make();
  const target = (platform: 'telegram' | 'facebook') => posts.get(id)!.targets.find((t) => t.platform === platform)!;
  return { db, posts, make, id, target, madeAt: new Date('2026-11-27T09:00').toISOString(), setClock: (at: string) => (clock = new Date(at)) };
}

describe('ENV-06 a restored copy stops publishing until the restore page is done (ADR-028)', () => {
  it('knows it runs from a copy: nothing is due or claimed, over a restart too, until the restore is marked done', async () => {
    const { posts, make, target, madeAt } = await restored();
    expect(posts.killSwitch()).toEqual({ on: true, bySetting: false, byBoard: false, changedAt: null, restored: madeAt });
    expect(posts.due()).toEqual([]);
    expect(posts.claim(target('telegram').id)).toBeNull();
    expect(make().killSwitch()).toMatchObject({ on: true, restored: madeAt });
    expect(posts.finishRestore()).toMatchObject({ on: false, restored: null });
    expect(posts.due().map((d) => d.platform)).toEqual(['telegram', 'facebook']);
  });

  it('keeps the setting and the board switch when the restore is done', async () => {
    const { posts, make } = await restored();
    posts.setKillSwitch(true);
    expect(posts.finishRestore()).toMatchObject({ on: true, byBoard: true, restored: null });
    expect(make(true).killSwitch()).toMatchObject({ on: true, bySetting: true });
  });

  it('a database that is not a copy has nothing to restore', () => {
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS });
    expect(posts.killSwitch().restored).toBeNull();
    expect(posts.restoreCandidates()).toEqual([]);
    expect(() => posts.finishRestore()).toThrow('البرنامج مش شغال من نسخة احتياطية');
    expect(() => posts.recordRestored({ platform: 'telegram', at: '2026-11-27T10:00', link: 'https://t.me/c/1', items: [{ kind: 'tender', id: '9' }] })).toThrow(
      'البرنامج مش شغال من نسخة احتياطية',
    );
  });
});

describe('ENV-06 recording on the restore page', () => {
  it('a post of the copy found on its platform is published with its link and never sent again', async () => {
    const { db, posts, id, target } = await restored();
    expect(posts.restoreCandidates().map((p) => p.id)).toEqual([id]);
    posts.recordPublished(target('telegram').id, ' https://t.me/tendershare/77 ');
    expect(target('telegram')).toMatchObject({ state: 'published', externalId: 'https://t.me/tendershare/77' });
    const event = db.prepare("SELECT source, action FROM events WHERE target_id = ? ORDER BY id DESC LIMIT 1").get(target('telegram').id);
    expect(event).toEqual({ source: 'restore', action: 'recorded published' });
    expect(() => posts.recordPublished(target('facebook').id, 'https://t.me/tendershare/77')).toThrow('اللينك ده متسجل قبل كده');
    expect(() => posts.recordPublished(target('telegram').id, 'https://t.me/tendershare/78')).toThrow('ده مش بوست مستني النشر في النسخة');
    posts.finishRestore();
    expect(posts.due().map((d) => d.platform)).toEqual(['facebook']);
    expect(posts.claim(target('telegram').id)).toBeNull();
  });

  it('a target the copy shows publishing, not found on its platform, goes back to approved', async () => {
    const { db, posts, target } = await restored();
    db.prepare("UPDATE post_targets SET state = 'publishing' WHERE id = ?").run(target('telegram').id);
    posts.recordNotPublished(target('telegram').id);
    expect(target('telegram').state).toBe('approved');
    expect(() => posts.recordNotPublished(target('facebook').id)).toThrow('ده مش بوست كان بيتنشر في النسخة');
  });

  it('a post made and published after the copy is saved as published: its tenders are not selected again (CNT-01) and it is never sent', async () => {
    const { posts } = await restored();
    const id = posts.recordRestored({ platform: 'facebook', at: '2026-11-27T11:00', link: 'https://facebook.com/p/9', items: [{ kind: 'tender', id: '901' }, { kind: 'tender', id: '902' }] });
    expect(posts.get(id)).toMatchObject({ kind: 'restored', image: '', items: [{ kind: 'tender', id: '901' }, { kind: 'tender', id: '902' }] });
    expect(posts.get(id)!.targets).toMatchObject([{ platform: 'facebook', at: '2026-11-27T11:00', state: 'published', externalId: 'https://facebook.com/p/9' }]);
    expect(posts.restoredPosts().map((p) => p.id)).toEqual([id]);
    const postedIds = new Set([...posts.itemsInPosts('tender')].map(Number));
    const rules = { today: '2026-11-27', postedIds, postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 }, digestSize: 5, skippedTypes: [] };
    const picked = selectTenders([tender({ id: 901 }), tender({ id: 902 }), tender({ id: 903 })], rules).posts.map((p) => p.tender.id);
    expect(picked).toEqual([903]);
    posts.finishRestore();
    expect(posts.due().map((d) => d.postId)).not.toContain(id);
    expect(posts.claim(posts.get(id)!.targets[0]!.id)).toBeNull();
  });

  it('refuses a time not come yet, a link that is not one, no tender, the same tender twice, and a platform that is not one', async () => {
    const { posts } = await restored();
    const good = { platform: 'telegram' as const, at: '2026-11-27T11:00', link: 'https://t.me/c/5', items: [{ kind: 'tender', id: '7' }] };
    expect(() => posts.recordRestored({ ...good, at: '2026-11-27T13:00' })).toThrow('لسه مجاش');
    expect(() => posts.recordRestored({ ...good, at: 'yesterday' })).toThrow('مش ميعاد صحيح');
    expect(() => posts.recordRestored({ ...good, link: 'javascript:alert(1)' })).toThrow('مش لينك');
    expect(() => posts.recordRestored({ ...good, items: [] })).toThrow('رقم مناقصة واحد على الأقل');
    expect(() => posts.recordRestored({ ...good, items: [good.items[0]!, good.items[0]!] })).toThrow('فيه حاجة متكررة');
    expect(() => posts.recordRestored({ ...good, platform: 'x' as 'telegram' })).toThrow('مش منصة');
    expect(posts.restoredPosts()).toEqual([]);
  });
});

describe('ENV-06 the restore page on the board', () => {
  async function board() {
    const ctx = await restored();
    const errors: string[] = [];
    const warnings: string[] = [];
    const log = { info: () => {}, warn: (m: string) => warnings.push(m), error: (m: string) => errors.push(m) };
    const app = buildBoardServer({ version: 't', posts: ctx.posts, log, restoreItem: { kind: 'tender', label: 'أرقام المناقصات' } });
    cleanup.push(() => app.close());
    const post = (url: string, payload = '', headers: Record<string, string> = {}) =>
      app.inject({ method: 'POST', url, headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300', ...headers }, payload });
    const get = async (url: string) => (await app.inject({ method: 'GET', url })).body;
    return { ...ctx, post, get, warnings, errors };
  }

  it("shows on the board that the program runs from a copy, with the copy's time and the way to the restore page", async () => {
    const { get } = await board();
    const html = await get('/');
    expect(html).toContain('البرنامج شغال من نسخة احتياطية اتعملت 2026-11-27 09:00');
    expect(html).toContain('<a href="/restore">افتح صفحة الاسترجاع</a>');
    expect(html).not.toContain('رجّع النشر');
  });

  it("lists the copy's waiting posts, records one found, one not in the copy, and then the restore is done", async () => {
    const { get, post, posts, target, warnings } = await board();
    const page = await get('/restore');
    expect(page).toContain('بوستات النسخة اللي كانت مستنية النشر');
    expect(page).toContain(`hx-post="/restore/targets/${target('telegram').id}/published"`);
    expect(page).toContain('أرقام المناقصات (افصل بينهم بفاصلة)');
    expect((await post(`/restore/targets/${target('telegram').id}/published`, 'link=https%3A%2F%2Ft.me%2Fc%2F1')).body).toContain('اتسجل إنه اتنشر');
    const recorded = await post('/restore/record', 'platform=facebook&at=2026-11-27T11%3A30&link=https%3A%2F%2Ffacebook.com%2Fp%2F2&items=901%D8%8C+902');
    expect(recorded.body).toContain('اتسجل (بوست 2)');
    expect(posts.get(2)!.items.map((i) => i.id)).toEqual(['901', '902']);
    expect(recorded.body).toContain('href="https://facebook.com/p/2"');
    const done = await post('/restore/done');
    expect(done.body).toContain('الاسترجاع خلص والنشر رجع');
    expect(warnings).toEqual(['The restore was marked done from the board; publishing resumes']);
    expect(posts.killSwitch().on).toBe(false);
    expect(await get('/restore')).toContain('البرنامج مش شغال من نسخة احتياطية');
  });

  it('shows a refusal as it is, and takes actions only from the board page', async () => {
    const { post, posts } = await board();
    expect((await post('/restore/record', 'platform=telegram&at=2026-11-27T11%3A30&link=nope&items=5')).body).toContain('&quot;nope&quot; مش لينك');
    expect((await post('/restore/done', '', { 'hx-request': 'false' })).statusCode).toBe(403);
    expect((await post('/restore/done', '', { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect(posts.killSwitch().restored).not.toBeNull();
  });
});
