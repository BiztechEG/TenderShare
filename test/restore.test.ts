import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { createBackup } from '../src/engine/db/backup.ts';
import { DB_FILE, openDatabase } from '../src/engine/db/database.ts';
import { adminActions, type IdeaActions } from '../src/engine/posts/actions.ts';
import { createPosts, type NewContent } from '../src/engine/posts/posts.ts';
import { selectTenders } from '../src/tenders/content/select.ts';
import { LESSONS } from '../src/tenders/content/lessons.ts';
import { archiveDay, lessonId, RESTORE_ITEMS, tenderId } from '../src/tenders/restore-items.ts';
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
 * A post approved for 11:30 on Telegram and Facebook (and with `prepared`, a second one on tender 601 for Telegram at
 * 11:00 not approved yet), then the day's copy made at 09:00, then that copy restored as the program's database,
 * opened at 12:00 on a clock the test moves. At 12:00 the approved post is half an hour past its time, so not missed
 * (PUB-07); past 12:30 it is
 */
async function restored(options: { prepared?: boolean } = {}) {
  const live = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const before = createPosts(live, { kinds: TEST_KINDS, now: () => clock });
  const id = before.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T11:30' }, { platform: 'facebook', at: '2026-11-27T11:30' }] }));
  before.approve(id, 1, 'board', 'admin');
  const waiting = options.prepared ? before.create(ready({ items: [{ kind: 'tender', id: '601' }], targets: [{ platform: 'telegram', at: '2026-11-27T11:00' }] })) : null;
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
  return { db, posts, make, id, waiting, target, madeAt: new Date('2026-11-27T09:00').toISOString(), setClock: (at: string) => (clock = new Date(at)) };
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

describe('ENV-06 review batch 26', () => {
  it("lists a copy's post still waiting for approval, records it as published, and refuses a new record of its tender on its platform (RV26-01)", async () => {
    const { posts, waiting } = await restored({ prepared: true });
    expect(posts.restoreCandidates().map((p) => p.id)).toContain(waiting);
    const link = 'https://t.me/c/601';
    expect(() => posts.recordRestored({ platform: 'telegram', at: '2026-11-27T11:00', link, items: [{ kind: 'tender', id: '601' }] })).toThrow(
      `601 في بوست ${waiting} من النسخة على تليجرام`,
    );
    const telegram = posts.get(waiting!)!.targets[0]!;
    posts.recordPublished(telegram.id, link);
    expect(posts.get(waiting!)!.targets[0]).toMatchObject({ state: 'published', externalId: link });
    // On another platform the tender is a post of its own.
    expect(posts.recordRestored({ platform: 'facebook', at: '2026-11-27T11:00', link: 'https://facebook.com/p/601', items: [{ kind: 'tender', id: '601' }] })).toBeGreaterThan(0);
  });

  it('makes no post and swaps no item while restoring, and does once the restore is done (RV26-01)', async () => {
    const { posts, id } = await restored();
    const later = ready({ items: [{ kind: 'tender', id: '777' }], targets: [{ platform: 'telegram', at: '2026-11-27T15:00' }] });
    expect(() => posts.create(later)).toThrow('مفيش بوستات جديدة ولا تبديل لحد ما تخلص صفحة الاسترجاع');
    expect(() => posts.replaceContent(id, posts.get(id)!.revision, { items: [{ kind: 'tender', id: '778' }] }, 'board', 'item swapped')).toThrow('مفيش بوستات جديدة');
    expect(posts.get(id)!.items).toEqual([{ kind: 'tender', id: '501' }]);
    posts.finishRestore();
    expect(posts.create(later)).toBeGreaterThan(0);
  });

  it('keeps a publishing target the platform answered with an ID from going back to approved (RV26-02)', async () => {
    const { db, posts, target } = await restored();
    db.prepare("UPDATE post_targets SET state = 'publishing', external_id = 'tg-9' WHERE id = ?").run(target('telegram').id);
    expect(() => posts.recordNotPublished(target('telegram').id)).toThrow('المنصة ردت على البوست ده بـ tg-9، يعني اتنشر');
    expect(target('telegram')).toMatchObject({ state: 'publishing', externalId: 'tg-9' });
    posts.recordPublished(target('telegram').id, 'https://t.me/c/9');
    expect(target('telegram')).toMatchObject({ state: 'published', externalId: 'https://t.me/c/9' });
  });

  it('leaves nothing behind when a record fails part way (RV26-05)', async () => {
    const { db, posts, target } = await restored();
    db.prepare("UPDATE post_targets SET state = 'publishing' WHERE id = ?").run(target('facebook').id);
    const counts = () => ['posts', 'post_items', 'post_targets', 'events'].map((t) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
    const before = counts();
    db.exec("CREATE TRIGGER no_events BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'events refused'); END");
    expect(() => posts.recordRestored({ platform: 'telegram', at: '2026-11-27T11:00', link: 'https://t.me/c/5', items: [{ kind: 'tender', id: '7' }] })).toThrow('events refused');
    expect(() => posts.recordPublished(target('telegram').id, 'https://t.me/c/6')).toThrow('events refused');
    expect(() => posts.recordNotPublished(target('facebook').id)).toThrow('events refused');
    expect(counts()).toEqual(before);
    expect(target('telegram')).toMatchObject({ state: 'approved', externalId: null });
    expect(target('facebook').state).toBe('publishing');
  });

  it('reads a tender ID or an archive day, Arabic digits too, and nothing else (RV26-04)', () => {
    expect(tenderId(' ٩٠١ ')).toBe('901');
    expect(tenderId('۹۰۲')).toBe('902');
    expect(tenderId('12345678901')).toBe('12345678901');
    for (const bad of ['0', '012', 'abc', '9.5', '-3', '9007199254740993']) expect(tenderId(bad)).toBeNull();
    expect(archiveDay('٢٠٢٦-١١-٢٧')).toBe('2026-11-27');
    for (const bad of ['2026-02-30', '2026-13-45', '27-11-2026', 'today']) expect(archiveDay(bad)).toBeNull();
  });

  it('EXT-04 RV64-01: reads a lesson by its place in the library, Arabic digits too, or by its ID', () => {
    expect(lessonId('1')).toBe(LESSONS[0]!.id);
    expect(lessonId(' ٣ ')).toBe(LESSONS[2]!.id);
    expect(lessonId(String(LESSONS.length))).toBe(LESSONS.at(-1)!.id);
    expect(lessonId(' Full-Details ')).toBe('full-details');
    for (const bad of ['0', '01', String(LESSONS.length + 1), 'full', 'lesson', '']) expect(lessonId(bad)).toBeNull();
  });
});

describe('ENV-06 review batch 27', () => {
  it("closes nothing by itself while restoring, so a copy's post past its approval stays on the restore page (RV27-01)", async () => {
    const { posts, waiting } = await restored({ prepared: true });
    // Its approval closed at 10:30; it is 12:00.
    expect(posts.expire()).toEqual([]);
    expect(posts.get(waiting!)!.targets[0]!.state).toBe('prepared');
    expect(posts.restoreCandidates().map((p) => p.id)).toContain(waiting);
    posts.finishRestore();
    expect(posts.expire().map((e) => e.post.id)).toEqual([waiting]);
  });

  it('PUB-07 keeps a target more than an hour past its time from going out while restoring and after, and closes it once the restore is done (RV28-02)', async () => {
    const { posts, target, setClock } = await restored();
    setClock('2026-11-27T12:31');
    expect(posts.expire()).toEqual([]);
    expect(target('telegram').state).toBe('approved');
    posts.finishRestore();
    // Before the minute job runs, nothing may publish it.
    expect(posts.due()).toEqual([]);
    expect(posts.claim(target('telegram').id)).toBeNull();
    expect(posts.expire().map((e) => [e.target.platform, e.reason])).toEqual([
      ['telegram', 'missed'],
      ['facebook', 'missed'],
    ]);
    expect(posts.expire()).toEqual([]);
    expect(target('telegram').state).toBe('expired');
  });

  it("never approves again an item recorded as published on that platform, even on a copy's target revived after (RV27-01)", async () => {
    const { db, posts, waiting, setClock } = await restored({ prepared: true });
    const telegram = posts.get(waiting!)!.targets[0]!;
    // Expired in the copy, so not listed; found on Telegram, it is recorded as a post of its own.
    db.prepare("UPDATE post_targets SET state = 'expired' WHERE id = ?").run(telegram.id);
    const recorded = posts.recordRestored({ platform: 'telegram', at: '2026-11-27T11:00', link: 'https://t.me/c/601', items: [{ kind: 'tender', id: '601' }] });
    posts.finishRestore();
    setClock('2026-11-27T12:05');
    posts.setTime(waiting!, 1, 'telegram', '2026-11-27T18:00', 'board');
    expect(posts.get(waiting!)!.targets[0]!.state).toBe('prepared');
    expect(() => posts.approve(waiting!, 2, 'board', 'admin')).toThrow(`601 اتسجل إنه اتنشر على تليجرام من صفحة الاسترجاع (بوست ${recorded})`);
    expect(posts.get(waiting!)!.targets[0]!.state).toBe('prepared');
  });

  it('refuses a swap on a copy before the idea picks, and never swaps in an item recorded on one of its platforms (RV27-02)', async () => {
    const { posts, id } = await restored();
    let picked = 0;
    let gives: NewContent = { items: [{ kind: 'tender', id: '901' }] };
    const idea: IdeaActions = {
      swap: async () => {
        picked++;
        return gives;
      },
    };
    const board = adminActions(posts, idea, 'board');
    await expect(board.swap(id, 1)).rejects.toThrow('مفيش بوستات جديدة ولا تبديل');
    expect(picked).toBe(0);
    posts.recordRestored({ platform: 'telegram', at: '2026-11-27T11:00', link: 'https://t.me/c/901', items: [{ kind: 'tender', id: '901' }] });
    posts.finishRestore();
    await expect(board.swap(id, 1)).rejects.toThrow('901 اتسجل إنه اتنشر على تليجرام من صفحة الاسترجاع');
    expect(posts.get(id)!.items).toEqual([{ kind: 'tender', id: '501' }]);
    gives = { items: [{ kind: 'tender', id: '902' }] };
    expect(await board.swap(id, 1)).toContain('اتبدّل');
  });
});

describe('ENV-06 the restore page on the board', () => {
  async function board() {
    const ctx = await restored();
    const errors: string[] = [];
    const warnings: string[] = [];
    const log = { info: () => {}, warn: (m: string) => warnings.push(m), error: (m: string) => errors.push(m) };
    const app = buildBoardServer({ version: 't', posts: ctx.posts, log, restoreItems: RESTORE_ITEMS });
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
    expect(page).toContain('<option value="archive_day">أرشيف يوم</option>');
    expect(page).toContain('<option value="lesson">بوست تعليمي</option>');
    expect(page).toContain(`أرقام المناقصات، أو يوم الأرشيف (زي 2026-11-28)، أو رقم الدرس في المكتبة (من 1 لـ ${LESSONS.length}) أو اسمه زي full-details (افصل بينهم بفاصلة)`);
    expect((await post(`/restore/targets/${target('telegram').id}/published`, 'link=https%3A%2F%2Ft.me%2Fc%2F1')).body).toContain('اتسجل إنه اتنشر');
    const recorded = await post('/restore/record', 'kind=tender&platform=facebook&at=2026-11-27T11%3A30&link=https%3A%2F%2Ffacebook.com%2Fp%2F2&items=901%D8%8C+%D9%A9%D9%A0%D9%A2');
    expect(recorded.body).toContain('اتسجل (بوست 2)');
    expect(posts.get(2)!.items.map((i) => i.id)).toEqual(['901', '902']);
    expect(recorded.body).toContain('href="https://facebook.com/p/2"');
    const done = await post('/restore/done');
    expect(done.body).toContain('الاسترجاع خلص والنشر رجع');
    expect(warnings).toEqual(['The restore was marked done from the board; publishing resumes']);
    expect(posts.killSwitch().on).toBe(false);
    expect(await get('/restore')).toContain('البرنامج مش شغال من نسخة احتياطية');
  });

  it('offers "not published" only for a publishing target with no platform ID (RV26-02)', async () => {
    const { db, get, target } = await board();
    db.prepare("UPDATE post_targets SET state = 'publishing' WHERE id IN (?, ?)").run(target('telegram').id, target('facebook').id);
    db.prepare("UPDATE post_targets SET external_id = 'fb-1' WHERE id = ?").run(target('facebook').id);
    const page = await get('/restore');
    expect(page).toContain(`/restore/targets/${target('telegram').id}/not-published`);
    expect(page).not.toContain(`/restore/targets/${target('facebook').id}/not-published`);
  });

  it('shows a refusal as it is, and takes actions only from the board page', async () => {
    const { post, posts } = await board();
    expect((await post('/restore/record', 'kind=tender&platform=telegram&at=2026-11-27T11%3A30&link=nope&items=5')).body).toContain('&quot;nope&quot; مش لينك');
    const form = (over: Record<string, string>) => new URLSearchParams({ kind: 'tender', platform: 'telegram', at: '2026-11-27T11:30', link: 'https://t.me/c/8', items: '5', ...over }).toString();
    expect((await post('/restore/record', form({ items: '5، abc' }))).body).toContain('&quot;abc&quot; ماينفعش في أرقام المناقصات');
    expect((await post('/restore/record', form({ kind: 'archive_day', items: '2026-02-30' }))).body).toContain('ماينفعش في يوم الأرشيف');
    expect((await post('/restore/record', form({ kind: 'nothing' }))).body).toContain('&quot;nothing&quot; مش نوع بوست');
    expect(posts.restoredPosts()).toEqual([]);
    expect((await post('/restore/record', form({ kind: 'archive_day', items: '٢٠٢٦-١١-٢٧' }))).body).toContain('اتسجل (بوست');
    expect(posts.restoredPosts()[0]!.items).toEqual([{ kind: 'archive_day', id: '2026-11-27' }]);
    expect((await post('/restore/done', '', { 'hx-request': 'false' })).statusCode).toBe(403);
    expect((await post('/restore/done', '', { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect(posts.killSwitch().restored).not.toBeNull();
  });
});
