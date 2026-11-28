import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

/** A tender post due at 10:00 and approved, on a clock the test moves; `bySetting` is KILL_SWITCH=on */
function setup(bySetting = false) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const make = (setting: boolean) => createPosts(db, { kinds: TEST_KINDS, now: () => clock, killSwitch: setting });
  const posts = make(bySetting);
  const id = posts.create(ready());
  posts.approve(id, 1, 'board', 'admin');
  clock = new Date('2026-11-27T10:00');
  const telegram = () => posts.get(id)!.targets.find((t) => t.platform === 'telegram')!;
  const actions = () => (db.prepare('SELECT action FROM events WHERE post_id = ? ORDER BY id').all(id) as { action: string }[]).map((e) => e.action);
  return { db, posts, id, telegram, actions, make };
}

describe('APR-04 the kill switch stops all publishing', () => {
  it('turned on from the board: no target is due and none can be claimed; turned off, they are again', () => {
    const { posts, telegram } = setup();
    expect(posts.killSwitch()).toEqual({ on: false, bySetting: false, byBoard: false, changedAt: null, restored: null });
    expect(posts.due()).toHaveLength(2);
    expect(posts.setKillSwitch(true)).toMatchObject({ on: true, byBoard: true, changedAt: new Date('2026-11-27T10:00').toISOString() });
    expect(posts.due()).toEqual([]);
    expect(posts.claim(telegram().id)).toBeNull();
    expect(telegram().state).toBe('approved');
    posts.setKillSwitch(false);
    expect(posts.due()).toHaveLength(2);
    expect(posts.claim(telegram().id)?.target.state).toBe('publishing');
  });

  it('set in the settings: publishing stays stopped whatever the board does', () => {
    const { posts, telegram } = setup(true);
    expect(posts.killSwitch()).toEqual({ on: true, bySetting: true, byBoard: false, changedAt: null, restored: null });
    expect(posts.setKillSwitch(false)).toMatchObject({ on: true, bySetting: true, byBoard: false });
    expect(posts.due()).toEqual([]);
    expect(posts.claim(telegram().id)).toBeNull();
  });

  it("keeps the board's switch over a restart, so starting again never lifts a stop (ADR-027)", () => {
    const { posts, make } = setup();
    posts.setKillSwitch(true);
    const again = make(false);
    expect(again.killSwitch()).toMatchObject({ on: true, byBoard: true });
    expect(again.due()).toEqual([]);
  });

  it('does not stop approval or editing: a post approved while it is on waits, approved, until it is off', () => {
    const { posts } = setup();
    posts.setKillSwitch(true);
    const id = posts.create(ready({ targets: [{ platform: 'telegram', at: '2026-11-27T12:00' }] }));
    posts.setCaption(id, 1, 'telegram', 'كابشن جديد', 'board');
    posts.approve(id, 2, 'board', 'admin');
    expect(posts.get(id)!.targets[0]!.state).toBe('approved');
    expect(posts.due().map((d) => d.postId)).not.toContain(id);
  });
});

describe('APR-04 the switch turned on between an attempt and its retry (ADR-016)', () => {
  it('drops the retry and puts the target back to approved, as nothing was published', () => {
    const { posts, telegram, actions } = setup();
    expect(posts.claim(telegram().id)?.target.state).toBe('publishing');
    // The first attempt failed with nothing published; before the retry the switch goes on.
    posts.setKillSwitch(true);
    expect(posts.beforeRetry(telegram().id)).toBe(false);
    expect(telegram().state).toBe('approved');
    expect(actions().slice(-2)).toEqual(['publishing', 'retry dropped']);
    // Nothing takes it while the switch is on; once off it is due again.
    expect(posts.claim(telegram().id)).toBeNull();
    posts.setKillSwitch(false);
    expect(posts.due().map((d) => d.targetId)).toContain(telegram().id);
  });

  it('lets the retry go on while the switch is off, and leaves the target publishing', () => {
    const { posts, telegram } = setup();
    posts.claim(telegram().id);
    expect(posts.beforeRetry(telegram().id)).toBe(true);
    expect(telegram().state).toBe('publishing');
  });

  it('stops a target that already has a platform ID but leaves it publishing, so it is never sent twice (RV24-02)', () => {
    const { db, posts, telegram, actions } = setup();
    posts.claim(telegram().id);
    db.prepare("UPDATE post_targets SET external_id = 'c-1' WHERE id = ?").run(telegram().id);
    posts.setKillSwitch(true);
    expect(posts.beforeRetry(telegram().id)).toBe(false);
    expect(telegram()).toMatchObject({ state: 'publishing', externalId: 'c-1' });
    expect(actions()).not.toContain('retry dropped');
  });

  it.each(['approved', 'published', 'unknown'])('moves no %s target and records nothing, with the switch on (RV24-08)', (state) => {
    const { db, posts, telegram, actions } = setup();
    db.prepare('UPDATE post_targets SET state = ? WHERE id = ?').run(state, telegram().id);
    posts.setKillSwitch(true);
    const before = actions();
    expect(posts.beforeRetry(telegram().id)).toBe(false);
    expect(telegram().state).toBe(state);
    expect(actions()).toEqual(before);
  });
});

describe('APR-04 turning the switch to what it already is', () => {
  it('keeps the time it was turned on (RV24-09)', () => {
    const { db, posts } = setup();
    const turnedOn = posts.setKillSwitch(true).changedAt;
    const later = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T11:30') });
    expect(later.setKillSwitch(true).changedAt).toBe(turnedOn);
    expect(later.setKillSwitch(false)).toMatchObject({ on: false, changedAt: new Date('2026-11-27T11:30').toISOString() });
    expect(later.setKillSwitch(false).changedAt).toBe(new Date('2026-11-27T11:30').toISOString());
  });

  it('writes nothing when the board turns off a switch that was never on', () => {
    const { posts } = setup();
    expect(posts.setKillSwitch(false)).toEqual({ on: false, bySetting: false, byBoard: false, changedAt: null, restored: null });
  });
});

describe('APR-04 the kill switch on the board', () => {
  function board(bySetting = false) {
    const { posts } = setup(bySetting);
    const logged: string[] = [];
    const log = { info: (m: string) => logged.push(m), warn: (m: string) => logged.push(m), error: (m: string) => logged.push(m) };
    const app = buildBoardServer({ version: 't', posts, log });
    cleanup.push(() => app.close());
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-kill-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(path.join(dir, '1.png'), 'png');
    const turn = (on: string, headers: Record<string, string> = {}) =>
      app.inject({
        method: 'POST',
        url: '/kill-switch',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300', ...headers },
        payload: `on=${on}`,
      });
    const page = async () => (await app.inject({ method: 'GET', url: '/' })).body;
    return { posts, logged, turn, page };
  }

  it('offers one press to stop; once on, says so clearly with a way back that asks first', async () => {
    const { posts, turn, page, logged } = board();
    expect(await page()).toContain('⛔ وقّف كل النشر');
    expect(await page()).not.toContain('النشر واقف');
    const stopped = await turn('on');
    expect(stopped.statusCode).toBe(200);
    expect(stopped.body).toContain('النشر وقف: مفيش حاجة هتتنشر لحد ما ترجّعه');
    expect(posts.killSwitch().on).toBe(true);
    const shown = await page();
    expect(shown).toContain('class="kill on" role="alert"');
    expect(shown).toContain('⛔ النشر واقف: مفيش حاجة بتتنشر على أي منصة.');
    expect(shown).toContain('رجّع النشر');
    expect(shown).toContain('hx-confirm="النشر هيرجع');
    expect(logged).toEqual(['The kill switch was turned on from the board']);
    expect((await turn('off')).body).toContain('النشر رجع');
    expect(posts.killSwitch().on).toBe(false);
  });

  it('cannot lift a stop set in .env, and says how to', async () => {
    const { posts, turn, page } = board(true);
    const shown = await page();
    expect(shown).toContain('متوقف من الإعدادات (KILL_SWITCH=on في .env)');
    expect(shown).not.toContain('رجّع النشر');
    await turn('on');
    expect(await page()).toContain('شيل إيقاف البورد');
    expect((await turn('off')).body).toContain('إيقاف البورد اتشال، بس النشر لسه واقف من الإعدادات');
    expect(posts.killSwitch().on).toBe(true);
  });

  it('takes the switch only from the board page, and refuses any other value', async () => {
    const { posts, turn } = board();
    expect((await turn('on', { 'hx-request': 'false' })).statusCode).toBe(403);
    expect((await turn('on', { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await turn('yes')).body).toContain('&quot;yes&quot; مش on ولا off');
    expect(posts.killSwitch().on).toBe(false);
  });
});
