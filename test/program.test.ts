import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Update } from 'grammy/types';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackup } from '../src/engine/db/backup.ts';
import { DB_FILE, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { INTERRUPTED_NOTE, MISSED_NOTE, SELF_APPROVED, createPosts } from '../src/engine/posts/posts.ts';
import { NothingPublished } from '../src/engine/publish/publisher.ts';
import { ALERT_JOB, BACKUP_JOB, BOT_JOB, COMMENTS_JOB, EXPIRY_JOB, type Program, PUBLISH_JOB, REMINDER_JOB, StartError, startProgram } from '../src/program.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';
import { BOT_INFO, TOKEN } from './fixtures/telegram.ts';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-start-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const quiet: Logger = { info: () => {}, warn: () => {}, error: () => {} };

/**
 * A temporary program folder: the repository's `src` and `node_modules` linked in (junctions need no admin on
 * Windows; removing the folder removes the links, not what they point to) and its `package.json` copied.
 */
function linkedRoot(): string {
  const root = tempDir();
  for (const name of ['src', 'node_modules']) symlinkSync(path.join(rootDir, name), path.join(root, name), 'junction');
  copyFileSync(path.join(rootDir, 'package.json'), path.join(root, 'package.json'));
  return root;
}

/** The lines of the log files in `logsDir` that name `text`. */
function linesNaming(logsDir: string, text: string): string[] {
  return readdirSync(logsDir).flatMap((name) =>
    readFileSync(path.join(logsDir, name), 'utf8').split(/\r?\n/).filter((line) => line.includes(text)),
  );
}

/** A port nobody listens on right now. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}
const answers = async (port: number) => {
  try {
    await fetch(`http://127.0.0.1:${port}/health`);
    return true;
  } catch {
    return false;
  }
};
/** On Windows an open SQLite file cannot be removed, so removing it proves the connection is closed. */
const closed = (dir: string) => {
  rmSync(path.join(dir, DB_FILE));
  return true;
};
const corrupt = (dir: string) => writeFileSync(path.join(dir, DB_FILE), 'not a database, just text '.repeat(40));

async function start(dir: string, port: number): Promise<Program> {
  const program = await startProgram({ dataDir: dir, boardPort: port, version: '0.0.0-test', log: quiet });
  cleanup.push(() => program.board.server.listening && program.stop());
  return program;
}

describe('ENV-05 the program starts on a ready database', () => {
  it('runs the schema steps, then the board answers; stop closes the board and the database', async () => {
    const dir = tempDir();
    const port = await freePort();
    const program = await start(dir, port);
    expect(program.db.prepare('SELECT step, name FROM schema_steps').all()).toEqual([
      { step: 1, name: 'settings_state' },
      { step: 2, name: 'posts, post_items, post_targets and events' },
      { step: 3, name: 'bot_messages' },
      { step: 4, name: 'stories: post_targets.format and posts.story_image' },
      { step: 5, name: 'posts.alt_text' },
      { step: 6, name: 'alerts' },
      { step: 7, name: 'comments, comment_threads and comment_marks' },
      { step: 8, name: 'comment_replies and reply_messages' },
      { step: 9, name: 'comment_hides' },
      { step: 10, name: 'messages, message_replies and message_reply_messages' },
      { step: 11, name: 'post_targets.deleted_at, bot_messages.self_approved and published_messages' },
      { step: 12, name: 'comment_hides.shown_at and shown_by' },
      { step: 13, name: 'message_replies.reminded_at' },
    ]);
    expect(await answers(port)).toBe(true);

    await program.stop();
    expect(await answers(port)).toBe(false);
    expect(program.db.open).toBe(false);
    expect(closed(dir)).toBe(true);
  });

  it('stop waits for a job still running before it closes the database (RV11-01)', async () => {
    const dir = tempDir();
    const program = await start(dir, await freePort());
    let finish = () => {};
    const held = new Promise<void>((resolve) => (finish = resolve));
    let wrote = false;
    program.scheduler.add({
      name: 'fetch',
      pattern: '0 7 * * *',
      run: async () => {
        await held;
        program.db.prepare("INSERT INTO settings_state VALUES ('last_fetch', 'x', 'now')").run();
        wrote = true;
      },
    });
    const run = program.scheduler.runNow('fetch');
    let stopped = false;
    const stopping = program.stop().then(() => (stopped = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(stopped).toBe(false);
    expect(program.db.open).toBe(true);

    finish();
    await Promise.all([run, stopping]);
    expect(wrote).toBe(true);
    expect(program.db.open).toBe(false);
  });
});

describe('ENV-05 a database that is not ready stops the start', () => {
  it('a file that is not a database: StartError, the board never listens, nothing left open', async () => {
    const dir = tempDir();
    corrupt(dir);
    const port = await freePort();
    await expect(start(dir, port)).rejects.toThrow(StartError);
    await expect(start(dir, port)).rejects.toThrow(/The database could not be opened in .*: file is not a database/);
    expect(await answers(port)).toBe(false);
    expect(closed(dir)).toBe(true);
  });

  it('a step this version does not know: StartError, the board never listens, the connection closed', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    db.exec("CREATE TABLE schema_steps (owner TEXT, step INTEGER, name TEXT, applied_at TEXT, PRIMARY KEY (owner, step))");
    db.exec("INSERT INTO schema_steps VALUES ('engine', 14, 'from a newer version', 'then')");
    db.close();
    const port = await freePort();
    await expect(start(dir, port)).rejects.toThrow(/could not be prepared: The database has engine step 14 "from a newer version"/);
    expect(await answers(port)).toBe(false);
    expect(closed(dir)).toBe(true);
  });

  it('a board port already taken: StartError, and the database is closed again', async () => {
    const dir = tempDir();
    const busy: Server = createServer();
    await new Promise<void>((resolve) => busy.listen(0, '127.0.0.1', resolve));
    cleanup.push(() => new Promise((resolve) => busy.close(resolve)));
    const { port } = busy.address() as { port: number };
    await expect(start(dir, port)).rejects.toThrow(/The board could not start on port/);
    expect(closed(dir)).toBe(true);
  });
});

/**
 * How long main may take to start and stop: about 1 s alone, 3 to 4 s under the full suite, 14 to 17 s with every core
 * busy (FIX-12). The tests that start it get 10 s more, so main's own limit is reached first and named.
 */
const MAIN_LIMIT_MS = 30_000;

/** A child killed at its limit (or never started) fails with the reason, not with an exit status of `null` (FIX-12). */
function exited(result: SpawnSyncReturns<string>, limitMs: number): SpawnSyncReturns<string> {
  if (result.error || result.signal) {
    throw new Error(`main did not exit by itself within ${limitMs / 1000} s (${result.error?.message ?? result.signal}); stderr: ${result.stderr}`);
  }
  return result;
}

describe('ENV-05 main logs why it could not start', { timeout: MAIN_LIMIT_MS + 10_000 }, () => {
  /** What Node itself needs from the environment on Windows; no setting of the program is among them. */
  const SYSTEM_VARS = new Set(['PATH', 'SYSTEMROOT', 'TEMP', 'TMP']);
  /**
   * Runs `node src/main.ts` from `root` with only these settings: the root has no `.env` and the environment holds no
   * setting of the shell's, so a developer's own `.env` or variables cannot fail the settings check first (FIX-08).
   * Main's fallback log lands in that root's `data/logs`, not the repository's (FIX-06).
   */
  const runMain = (dataDir: string, root = linkedRoot()) =>
    exited(spawnSync(process.execPath, ['--preserve-symlinks', '--preserve-symlinks-main', path.join(root, 'src', 'main.ts')], {
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([name]) => SYSTEM_VARS.has(name.toUpperCase()))),
        DATA_DIR: dataDir,
        SITE_API_URL: 'https://example.test',
        SOCIAL_API_SECRET: 'test-only',
        BOARD_PORT: '4399',
      },
      encoding: 'utf8',
      timeout: MAIN_LIMIT_MS,
    }), MAIN_LIMIT_MS);

  it('a database that cannot be opened: exit 1, the reason in the log file of DATA_DIR, whatever the repository\'s .env holds (FIX-08)', () => {
    const dir = tempDir();
    corrupt(dir);
    const result = runMain(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/The database could not be opened in .*: file is not a database/);
    const [logFile] = readdirSync(path.join(dir, 'logs'));
    expect(readFileSync(path.join(dir, 'logs', logFile!), 'utf8')).toMatch(/ERROR The database could not be opened/);
  });

  it('a DATA_DIR that is a file: exit 1, the reason logged (RV11-02) in a temporary root, not the repository\'s log (FIX-06)', () => {
    const file = path.join(tempDir(), 'a-file');
    writeFileSync(file, 'not a folder');
    const root = linkedRoot();
    const result = runMain(file, root);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/ERROR The log folder could not be made in .*a-file/);
    // The fallback is the data/logs next to the code main runs from (where the README sends an admin whose .env is
    // wrong): the temporary root here, so the repository's own log is neither written nor read (RV47-01).
    expect(linesNaming(path.join(root, 'data', 'logs'), file)).toEqual([expect.stringMatching(/ERROR The log folder could not be made in .*a-file/)]);
  });

  it('the limits stay in order: main\'s covers its slowest start under load, these tests\' is above it (FIX-12, RV72-01)', ({ task }) => {
    expect(MAIN_LIMIT_MS).toBeGreaterThan(17_000);
    expect(task.timeout).toBeGreaterThan(MAIN_LIMIT_MS);
  });

  it('a child that does not exit by itself fails with its limit named, not a null exit status (FIX-12)', () => {
    const result = spawnSync(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { encoding: 'utf8', timeout: 500 });
    expect(() => exited(result, 500)).toThrow(/main did not exit by itself within 0.5 s/);
  });
});

describe('APR-03 expiry at start', () => {
  it('closes approvals that closed while the program was off, alerts, then starts the board; the job runs every minute', async () => {
    const dir = tempDir();
    // A post made yesterday for 10:00, never approved.
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    const day = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    createPosts(db, { kinds: TEST_KINDS, now: () => new Date(`${day}T08:00`) }).create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: `${day}T10:00` }] }));
    db.close();

    const alerts: string[] = [];
    const port = await freePort();
    const program = await startProgram({ dataDir: dir, boardPort: port, version: 't', log: quiet, kinds: TEST_KINDS, alert: (text) => alerts.push(text) });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(alerts).toEqual([`البوست 1 على تليجرام (ميعاده ${day} 10:00) ماتوافقش عليه قبل ${day} 09:30: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`]);
    expect(program.posts.get(1)!.targets[0]!.state).toBe('expired');
    expect(program.scheduler.nextRun(EXPIRY_JOB)!.getTime() - Date.now()).toBeLessThanOrEqual(60_000);
  });

  it('a post whose platforms all closed while the program was off is one alert naming them, not one per platform (APR-17)', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    const day = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const targets = [{ platform: 'telegram' as const, at: `${day}T10:00` }, { platform: 'facebook' as const, at: `${day}T10:00` }, { platform: 'instagram' as const, at: `${day}T10:00` }];
    createPosts(db, { kinds: TEST_KINDS, now: () => new Date(`${day}T08:00`) }).create(ready({ endsAt: null, targets }));
    db.close();

    const alerts: string[] = [];
    const port = await freePort();
    const program = await startProgram({ dataDir: dir, boardPort: port, version: 't', log: quiet, kinds: TEST_KINDS, alert: (text) => alerts.push(text) });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(alerts).toEqual([`البوست 1 على تليجرام وفيسبوك وإنستجرام (ميعاده ${day} 10:00) ماتوافقش عليه قبل ${day} 09:30: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`]);
    expect(program.posts.get(1)!.targets.map((t) => t.state)).toEqual(['expired', 'expired', 'expired']);
  });

  it('a late approval before the job ticks is alerted once, like the job would; an alert that fails is logged, the approval kept (RV18-03)', async () => {
    const alerts: string[] = [];
    const errors: string[] = [];
    const port = await freePort();
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: port,
      version: 't',
      log: { ...quiet, error: (m) => errors.push(m) },
      kinds: TEST_KINDS,
      alert: (text) => {
        alerts.push(text);
        if (alerts.length > 1) throw new Error('telegram down');
      },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    const local = (ms: number) => {
      const d = new Date(ms);
      const p = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    const make = (id: string) => program.posts.create(ready({ endsAt: null, items: [{ kind: 'tender', id }], targets: [{ platform: 'telegram', at: local(Date.now() + 3 * 3600_000) }] }));
    // Their times are moved to 10 minutes from now, as if approval closed between two ticks of the job.
    const soon = local(Date.now() + 10 * 60_000);
    const first = make('1');
    const second = make('2');
    program.db.prepare('UPDATE post_targets SET planned_at = ?').run(soon);

    expect(program.posts.approve(first, 1, 'board', 'board').expired).toHaveLength(1);
    expect(alerts).toEqual([`البوست ${first} على تليجرام (ميعاده ${soon.replace('T', ' ')}) ماتوافقش عليه قبل ${local(new Date(soon).getTime() - 30 * 60_000).replace('T', ' ')}: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`]);
    expect(program.posts.approve(second, 1, 'board', 'board').expired).toHaveLength(1);
    expect(program.posts.get(second)!.targets[0]!.state).toBe('expired');
    expect(errors).toEqual(['An expiry alert could not be sent: telegram down']);
    expect(program.posts.expire()).toEqual([]);
    expect(alerts).toHaveLength(2);
  });
});

/** Telegram as far as the program talks to it: every method answered, getUpdates waiting a little with nothing */
function fakeTelegram() {
  const calls: { method: string; body: Record<string, unknown> | null }[] = [];
  let message = 900;
  const fetch = async (url: string, init: { body?: unknown; signal?: AbortSignal }) => {
    const method = String(url).split('/').pop()!;
    calls.push({ method, body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null });
    if (method === 'getUpdates') {
      await new Promise<void>((resolve) => {
        const wait = setTimeout(resolve, 50);
        init.signal?.addEventListener('abort', () => {
          clearTimeout(wait);
          resolve();
        });
      });
      return new Response(JSON.stringify({ ok: true, result: [] }));
    }
    const result = method === 'sendMessage' || method === 'sendPhoto' ? { message_id: message++, date: 0, chat: { id: 111, type: 'private' } } : true;
    return new Response(JSON.stringify({ ok: true, result }));
  };
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
}

describe('APR-12 the reminder in the program', () => {
  it('RV83-05: a post waiting at 09:30 for 10:00 is kept as an alert while the network is down, then sent once', async () => {
    const d = new Date(Date.now() + 24 * 3600_000);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let clock = new Date(`${day}T09:00`);
    let down = false;
    const telegram = fakeTelegram();
    const fetch = (async (url: string, init: { body?: unknown; signal?: AbortSignal }) => {
      if (down && String(url).endsWith('/sendMessage')) throw Object.assign(new Error('getaddrinfo ENOTFOUND api.telegram.org'), { code: 'ENOTFOUND' });
      return telegram.fetch(url, init as RequestInit);
    }) as unknown as typeof globalThis.fetch;
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TENDER_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch } } },
      now: () => clock,
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    const id = program.posts.create(ready({ kind: 'free', endsAt: null, targets: [{ platform: 'telegram', at: `${day}T10:00` }] }));
    down = true;
    clock = new Date(`${day}T09:30`);
    await program.scheduler.runNow(REMINDER_JOB);
    await program.scheduler.runNow(ALERT_JOB);
    const kept = program.db.prepare('SELECT text, state FROM alerts').all() as { text: string; state: string }[];
    expect(kept).toHaveLength(1);
    expect(kept[0]!.state).toBe('waiting');
    expect(kept[0]!.text).toContain(`البوستات دي ميعادها ${day} 10:00 ولسه مستنية موافقتك`);
    expect(kept[0]!.text).toContain(`• بوست ${id} · `);

    down = false;
    await program.scheduler.runNow(ALERT_JOB);
    await program.scheduler.runNow(REMINDER_JOB);
    await program.scheduler.runNow(ALERT_JOB);
    const reminders = telegram.calls.filter((c) => c.method === 'sendMessage' && String(c.body!.text).includes('ولسه مستنية موافقتك'));
    expect(reminders).toHaveLength(1);
    expect(String(reminders[0]!.body!.text)).toMatch(/^⚠️ (تنبيه متأخر، حصل [^\n]+:\n)?البوستات دي ميعادها/);
    expect((program.db.prepare('SELECT state FROM alerts').all() as { state: string }[]).map((r) => r.state)).toEqual(['sent']);
  });
});

describe('PUB-01 publishing in the program', () => {
  it('publishes what is due at start and every minute, through the publisher of its platform', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const now = new Date();
    const minute = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    // An archive post goes out as soon as it is approved.
    const id = maker.create(ready({ kind: 'archive', endsAt: null, targets: [{ platform: 'telegram', at: minute }] }));
    maker.approve(id, 1, 'board', 'admin');
    db.close();

    const sent: number[] = [];
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      alert: () => {},
      publishers: { telegram: { publish: async ({ post }) => (sent.push(post.id), 'https://t.me/tenders/1') } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    for (let i = 0; i < 100 && sent.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sent).toEqual([id]);
    await program.scheduler.runNow(PUBLISH_JOB);
    expect(sent).toEqual([id]);
    expect(program.posts.get(id)!.targets[0]).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/1' });
    expect(program.scheduler.nextRun(PUBLISH_JOB)).not.toBeNull();
  });
});

describe('PUB-06 a post left publishing at the last stop', () => {
  it('is unknown at start, the admin is told, and it is not sent again', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const now = new Date();
    const minute = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const id = maker.create(ready({ kind: 'archive', endsAt: null, targets: [{ platform: 'telegram', at: minute }] }));
    maker.approve(id, 1, 'board', 'admin');
    maker.claim(maker.get(id)!.targets[0]!.id);
    db.close();

    const sent: number[] = [];
    const alerts: string[] = [];
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      alert: (text) => alerts.push(text),
      publishers: { telegram: { publish: async ({ post }) => (sent.push(post.id), 'https://t.me/tenders/1') } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    await program.scheduler.runNow(PUBLISH_JOB);
    expect(program.posts.get(id)!.targets[0]).toMatchObject({ state: 'unknown', lastError: INTERRUPTED_NOTE });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('كان بيتنشر لما البرنامج وقف');
    expect(sent).toEqual([]);
  });
});

describe('PUB-06 review batch 30 in the program', () => {
  /** A database with an archive post approved for this minute, so it goes out as soon as the program starts */
  function dueNow() {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const now = new Date();
    const minute = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => now });
    const id = maker.create(ready({ kind: 'archive', endsAt: null, targets: [{ platform: 'telegram', at: minute }] }));
    maker.approve(id, 1, 'board', 'admin');
    db.close();
    return { dir, id };
  }
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  };

  it('RV30-01 a second program on the same database stops at its port and leaves the first one\'s send alone', async () => {
    const { dir, id } = dueNow();
    let answer: (link: string) => void = () => {};
    const port = await freePort();
    const first = await startProgram({
      dataDir: dir,
      boardPort: port,
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      alert: () => {},
      publishers: { telegram: { publish: () => new Promise<string>((resolve) => (answer = resolve)) } },
    });
    cleanup.push(() => first.board.server.listening && first.stop());
    await until(() => first.posts.get(id)!.targets[0]!.state === 'publishing');
    const alerts: string[] = [];
    await expect(startProgram({ dataDir: dir, boardPort: port, version: 't', log: quiet, kinds: TEST_KINDS, alert: (t) => alerts.push(t) })).rejects.toThrow(StartError);
    expect(first.posts.get(id)!.targets[0]!.state).toBe('publishing');
    expect(alerts).toEqual([]);
    answer('https://t.me/tenders/1');
    await until(() => first.posts.get(id)!.targets[0]!.state === 'published');
    expect(first.posts.get(id)!.targets[0]).toMatchObject({ state: 'published', externalId: 'https://t.me/tenders/1' });
  });

  it('RV30-03 the stop cuts off a waiting retry at once, even while another job is still running', async () => {
    const { dir, id } = dueNow();
    const sent: number[] = [];
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      alert: () => {},
      retryWaits: [100, 100],
      publishers: { telegram: { publish: async () => (sent.push(1), Promise.reject(new NothingPublished('تليجرام مش بيرد (ECONNREFUSED)'))) } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    await until(() => sent.length === 1);
    let release: () => void = () => {};
    program.scheduler.add({ name: 'slow', pattern: '0 0 1 1 *', run: () => new Promise<void>((resolve) => (release = resolve)) });
    void program.scheduler.runNow('slow');
    const stopping = program.stop();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(sent).toHaveLength(1);
    release();
    await stopping;
    const db = openDatabase(dir);
    expect(db.prepare('SELECT state FROM post_targets WHERE post_id = ?').get(id)).toEqual({ state: 'approved' });
    db.close();
  });
});

describe('PUB-07 posts missed while the program was off', () => {
  it('at start, an approved post more than an hour past its time is closed and the admin told, before the board opens', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    const day = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    const before = createPosts(db, { kinds: TEST_KINDS, now: () => new Date(`${day}T08:00`) });
    const id = before.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: `${day}T10:00` }] }));
    before.approve(id, 1, 'board', 'admin');
    db.close();

    const alerts: string[] = [];
    const port = await freePort();
    const program = await startProgram({ dataDir: dir, boardPort: port, version: 't', log: quiet, kinds: TEST_KINDS, alert: (text) => alerts.push(text) });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(alerts).toEqual([
      `البوست 1 على تليجرام (ميعاده ${day} 10:00) اتوافق عليه بس ماتنشرش، وعدّى على ميعاده أكتر من ساعة (الجهاز كان مقفول، أو النشر كان واقف، أو المنصة كانت مقفولة من البورد): مش هيتنشر متأخر. اديله ميعاد جديد من البورد ووافق عليه تاني`,
    ]);
    expect(program.posts.get(id)!.targets[0]).toMatchObject({ state: 'expired', lastError: MISSED_NOTE });
    expect(program.posts.due()).toEqual([]);
  });
});

describe('APR-02 the bot in the program', () => {
  it("sends the start's alerts and the posts waiting to the admin chat, takes presses, and stops with the program", async () => {
    const dir = tempDir();
    const day = (offset: number) => {
      const d = new Date(Date.now() + offset * 24 * 3600_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    // Yesterday's post was never approved (it expires at start); tomorrow's waits for approval.
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => new Date(`${day(-1)}T08:00`) });
    maker.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: `${day(-1)}T10:00` }] }));
    maker.create(ready({ endsAt: null, items: [{ kind: 'tender', id: '2' }], targets: [{ platform: 'telegram', at: `${day(1)}T10:00` }] }));
    db.close();

    const telegram = fakeTelegram();
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch: telegram.fetch } } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    await program.bot!.offer();
    // The start's expiry alert was kept before the board listened, and sent once it did (RV81-02).
    await program.scheduler.runNow(ALERT_JOB);

    const texts = telegram.calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.body!.text));
    expect(texts).toContain(`⚠️ البوست 1 على تليجرام (ميعاده ${day(-1)} 10:00) ماتوافقش عليه قبل ${day(-1)} 09:30: مش هيتنشر. تقدر تديله ميعاد جديد من البورد`);
    expect(texts.some((t) => t.startsWith('بوست 2 · نسخة 1: مستني موافقتك'))).toBe(true);
    expect(telegram.calls.some((c) => c.method === 'getUpdates')).toBe(true);
    expect(program.scheduler.nextRun(BOT_JOB)).not.toBeNull();
    // APR-11: the alerts Telegram did not take are sent again every minute, by their own job (RV81-05).
    expect(program.scheduler.nextRun(ALERT_JOB)).not.toBeNull();
    program.db.prepare("INSERT INTO alerts (chat_id, text, happened_at, state) VALUES ('111', 'مستني من بدري', ?, 'waiting')").run(new Date('2026-01-01T10:00').toISOString());
    await program.scheduler.runNow(ALERT_JOB);
    expect(telegram.calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.body!.text)).at(-1)).toBe('⚠️ تنبيه متأخر، حصل 2026-01-01 10:00:\nمستني من بدري');

    await program.stop();
    expect(program.bot!.bot.isRunning()).toBe(false);
  });

  it('without its settings there is no bot, and alerts go to the log', async () => {
    const warnings: string[] = [];
    const program = await startProgram({ dataDir: tempDir(), boardPort: await freePort(), version: 't', log: { ...quiet, warn: (m) => warnings.push(m) } });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.bot).toBeNull();
    expect(() => program.scheduler.nextRun(BOT_JOB)).toThrow(`No job named "${BOT_JOB}"`);
    expect(() => program.scheduler.nextRun(ALERT_JOB)).toThrow(`No job named "${ALERT_JOB}"`);
    // APR-12: the reminder runs every minute without the bot too, its message going to the log as the alerts do.
    expect(program.scheduler.nextRun(REMINDER_JOB)!.getTime() - Date.now()).toBeLessThanOrEqual(60_000);
    await program.scheduler.runNow(REMINDER_JOB);
    expect(warnings).toEqual([]);
    program.alert('الجلب فشل');
    expect(warnings).toEqual(['Alert: الجلب فشل']);
  });
});

describe('ENG-01 the comments in the program', () => {
  it('reads them at start and every few minutes, and the bot hands them the discussion group', async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-01-01T08:00') });
    const id = maker.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: '2026-01-01T10:00' }] }));
    publishedAt(db, maker.get(id)!.targets[0]!.id, new Date().toISOString(), 'https://t.me/TenderEgyptTest/42');
    db.close();

    const telegram = fakeTelegram();
    const channel = { id: -1001400, type: 'channel', title: 'قناة', username: 'TenderEgyptTest' };
    const group = { id: -1001500, type: 'supergroup', title: 'نقاش' };
    const chats: string[] = [];
    const fetch = (async (url: string, init: { body?: unknown; signal?: AbortSignal }) => {
      const method = String(url).split('/').pop()!;
      if (method.startsWith('getChat')) chats.push(method);
      if (method === 'getChat') return new Response(JSON.stringify({ ok: true, result: { ...channel, linked_chat_id: group.id } }));
      if (method === 'getChatMember') return new Response(JSON.stringify({ ok: true, result: { status: 'administrator', user: BOT_INFO } }));
      return telegram.fetch(url, init as RequestInit);
    }) as unknown as typeof globalThis.fetch;
    const asked: string[] = [];
    const meta = (async (url: string) => {
      asked.push(String(url));
      return new Response(JSON.stringify(String(url).includes('fields=username') ? { id: '1789000', username: 'tenderegypt_test' } : { data: [] }));
    }) as unknown as typeof globalThis.fetch;
    const logs: string[] = [];
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: { ...quiet, info: (m) => logs.push(m), warn: (m) => logs.push(m) },
      kinds: TEST_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch } } },
      comments: { everyMinutes: 5, telegramChannel: '@TenderEgyptTest', instagram: { token: 'page-token-test', version: 'v26.0', fetch: meta, accountId: '1789000' } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    // The start's check: Telegram's channel and group, then Instagram's account (no post of the program there to read).
    for (let i = 0; i < 100 && asked.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(chats).toEqual(['getChat', 'getChatMember']);
    expect(asked.map((u) => new URL(u).pathname)).toEqual(['/v26.0/1789000']);
    expect(program.scheduler.nextRun(COMMENTS_JOB)!.getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);

    const forward = { message_id: 10, date: 1, chat: group, from: { id: 777000, is_bot: false, first_name: 'Telegram' }, sender_chat: channel, is_automatic_forward: true, forward_origin: { type: 'channel', chat: channel, message_id: 42, date: 1 }, text: 'كابشن' };
    await program.bot!.bot.handleUpdate({ update_id: 1, message: forward } as unknown as Update);
    await program.bot!.bot.handleUpdate({ update_id: 2, message: { message_id: 11, date: 1, chat: group, from: { id: 9001, is_bot: false, first_name: 'سارة' }, message_thread_id: 10, reply_to_message: forward, text: 'بكام الكراسة؟' } } as unknown as Update);
    expect(program.db.prepare('SELECT post_id, text FROM comments').all()).toEqual([{ post_id: id, text: 'بكام الكراسة؟' }]);
    expect(logs.filter((l) => l.includes('not in TELEGRAM_CHAT_IDS'))).toEqual([]);
  });

  it('without their settings, or with only the channel and no bot, nothing is read', async () => {
    const none = await startProgram({ dataDir: tempDir(), boardPort: await freePort(), version: 't', log: quiet });
    cleanup.push(() => none.board.server.listening && none.stop());
    expect(() => none.scheduler.nextRun(COMMENTS_JOB)).toThrow(`No job named "${COMMENTS_JOB}"`);
    const noBot = await startProgram({ dataDir: tempDir(), boardPort: await freePort(), version: 't', log: quiet, comments: { everyMinutes: 5, telegramChannel: '@TenderEgyptTest' } });
    cleanup.push(() => noBot.board.server.listening && noBot.stop());
    expect(() => noBot.scheduler.nextRun(COMMENTS_JOB)).toThrow(`No job named "${COMMENTS_JOB}"`);
  });
});

describe('ENG-02 the replies in the program', () => {
  const instagram = () => {
    const meta = (async (url: string) =>
      new Response(JSON.stringify(String(url).includes('fields=username') ? { id: '1789000', username: 'tenderegypt_test' } : { data: [] }))) as unknown as typeof globalThis.fetch;
    return { token: 'page-token-test', version: 'v26.0', fetch: meta, accountId: '1789000' };
  };
  const writer = { unanswerable: () => null, thanks: () => 'شكرًا ليك', question: async () => ({ text: 'رد' }) };

  it('without the bot the comments are read but get no replies, and the log says why', async () => {
    const warnings: string[] = [];
    const made: unknown[] = [];
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: await freePort(),
      version: 't',
      log: { ...quiet, warn: (m) => warnings.push(m) },
      comments: { everyMinutes: 5, instagram: instagram(), replies: { writer: (db) => (made.push(db), writer), approval: true, perDay: 10 } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.scheduler.nextRun(COMMENTS_JOB)).not.toBeNull();
    expect(warnings).toContain('The comments get no replies: they need the Telegram bot and TELEGRAM_CHAT_IDS, to approve them and to tell the admin');
    expect(made).toEqual([]);
  });

  it("with the bot the writer gets the program's database, and the bot hands the replies their presses", async () => {
    const telegram = fakeTelegram();
    const made: unknown[] = [];
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch: telegram.fetch } } },
      comments: { everyMinutes: 5, instagram: instagram(), replies: { writer: (db) => (made.push(db), writer), approval: true, perDay: 10 } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(made).toEqual([program.db]);

    const admin = { id: 111, is_bot: false, first_name: 'Admin' };
    await program.bot!.bot.handleUpdate({
      update_id: 1,
      callback_query: { id: 'q1', from: admin, chat_instance: 'c', data: 'reply-ok:99', message: { message_id: 5, date: 0, chat: { id: 111, type: 'private' }, text: 'رد' } },
    } as unknown as Update);
    // The press is queued behind the replies' work: the job's check waits for it.
    await program.scheduler.runNow(COMMENTS_JOB);
    const answered = telegram.calls.filter((c) => c.method === 'answerCallbackQuery').map((c) => c.body?.text);
    expect(answered).toEqual(['الرد ده مبقاش موجود']);
  });
});

describe('ENG-07 one sorter in the program', () => {
  it("is made once with the program's database, and sorts both the comments and the messages (RV115-03)", async () => {
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-01-01T08:00') });
    const id = maker.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: '2026-01-01T10:00' }] }));
    publishedAt(db, maker.get(id)!.targets[0]!.id, new Date().toISOString(), 'https://t.me/TenderEgyptTest/42');
    db.close();

    const telegram = fakeTelegram();
    const channel = { id: -1001400, type: 'channel', title: 'قناة', username: 'TenderEgyptTest' };
    const group = { id: -1001500, type: 'supergroup', title: 'نقاش' };
    const fetch = (async (url: string, init: { body?: unknown; signal?: AbortSignal }) => {
      const method = String(url).split('/').pop()!;
      if (method === 'getChat') return new Response(JSON.stringify({ ok: true, result: { ...channel, linked_chat_id: group.id } }));
      if (method === 'getChatMember') return new Response(JSON.stringify({ ok: true, result: { status: 'administrator', user: BOT_INFO } }));
      return telegram.fetch(url, init as RequestInit);
    }) as unknown as typeof globalThis.fetch;
    // The page's Messenger has one new message; nothing else is there.
    const now = new Date().toISOString();
    const meta = (async (url: string) => {
      const asked = new URL(String(url));
      const messenger = asked.pathname.endsWith('/conversations') && asked.searchParams.get('platform') === 'messenger';
      const message = { id: 'm_1', message: 'رسالة فيها سؤال', created_time: now, from: { id: '9001', name: 'سارة' } };
      return new Response(JSON.stringify(messenger ? { data: [{ id: 't_1', updated_time: now, messages: { data: [message] } }] } : { data: [] }));
    }) as unknown as typeof globalThis.fetch;
    const made: unknown[] = [];
    const sorted: string[] = [];
    const sorter = { sort: async (input: { comment: string }) => (sorted.push(input.comment), 'question' as const) };
    const writer = { unanswerable: () => 'لا', thanks: () => 'شكرًا ليك', question: async () => ({ text: 'رد' }) };
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch } } },
      comments: {
        everyMinutes: 5,
        telegramChannel: '@TenderEgyptTest',
        facebook: { token: 'page-token-test', version: 'v26.0', fetch: meta, pageId: '1500' },
        sorter: (made_) => (made.push(made_), sorter),
        replies: { writer: () => writer, approval: true, perDay: 10, messages: () => writer },
      },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(made).toEqual([program.db]);

    const forward = { message_id: 10, date: 1, chat: group, from: { id: 777000, is_bot: false, first_name: 'Telegram' }, sender_chat: channel, is_automatic_forward: true, forward_origin: { type: 'channel', chat: channel, message_id: 42, date: 1 }, text: 'كابشن' };
    await program.bot!.bot.handleUpdate({ update_id: 1, message: forward } as unknown as Update);
    await program.bot!.bot.handleUpdate({ update_id: 2, message: { message_id: 11, date: 1, chat: group, from: { id: 9001, is_bot: false, first_name: 'سارة' }, message_thread_id: 10, reply_to_message: forward, text: 'بكام الكراسة؟' } } as unknown as Update);
    // The start's run may still be going and skip this one: run again until both were sorted.
    for (let i = 0; i < 100 && sorted.length < 2; i++) {
      await program.scheduler.runNow(COMMENTS_JOB);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(sorted).toContain('بكام الكراسة؟');
    expect(sorted).toContain('رسالة فيها سؤال');
    expect(made).toHaveLength(1);
  });
});

describe('APR-04 the kill switch in the program', () => {
  it('passes KILL_SWITCH to the posts, and says at start that publishing is stopped, by the setting or the board', async () => {
    const dir = tempDir();
    const warnings: string[] = [];
    const log = { ...quiet, warn: (m: string) => warnings.push(m) };
    const first = await startProgram({ dataDir: dir, boardPort: await freePort(), version: 't', log, killSwitch: true });
    expect(first.posts.killSwitch()).toMatchObject({ on: true, bySetting: true });
    expect(warnings).toEqual(['The kill switch is on (KILL_SWITCH=on in .env): nothing is published until it is off']);
    first.posts.setKillSwitch(true);
    await first.stop();
    warnings.length = 0;
    const again = await startProgram({ dataDir: dir, boardPort: await freePort(), version: 't', log });
    cleanup.push(() => again.board.server.listening && again.stop());
    expect(again.posts.killSwitch()).toMatchObject({ on: true, bySetting: false, byBoard: true });
    expect(warnings[0]).toMatch(/^The kill switch is on \(from the board since .+\): nothing is published until it is off$/);
  });
});

describe('ENV-06 a restored copy in the program', () => {
  it('says at start that it runs from a copy, with the restore page, and nothing is published', async () => {
    const live = tempDir();
    const db = openDatabase(live);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const copies = tempDir();
    const made = (await createBackup(db, { dir: copies, keep: 14, now: () => new Date('2026-11-27T09:00') }).run()).made!;
    db.close();
    const dataDir = path.join(tempDir(), 'restored');
    mkdirSync(dataDir);
    copyFileSync(made, path.join(dataDir, DB_FILE));
    const warnings: string[] = [];
    const port = await freePort();
    const program = await startProgram({ dataDir, boardPort: port, version: 't', log: { ...quiet, warn: (m: string) => warnings.push(m) } });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.posts.killSwitch()).toMatchObject({ on: true, restored: new Date('2026-11-27T09:00').toISOString() });
    expect(warnings).toEqual([
      `The kill switch is on (running from a database copy made at ${new Date('2026-11-27T09:00').toISOString()}: record every post since it on the board's restore page, http://127.0.0.1:${port}/restore): nothing is published until it is off`,
    ]);
  });
});

describe('ENV-04 the daily copy in the program', () => {
  const day = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  it('copies the database of a non-default DATA_DIR at start, every hour after, and makes none again that day', async () => {
    const root = tempDir();
    const dataDir = path.join(root, 'live data');
    const dir = path.join(root, 'copies');
    const infos: string[] = [];
    const log = { ...quiet, info: (m: string) => infos.push(m) };
    const first = await startProgram({ dataDir, boardPort: await freePort(), version: 't', log, kinds: TEST_KINDS, backup: { dir, keep: 14 } });
    first.posts.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: '2099-01-01T10:00' }] }));
    expect(readdirSync(dir)).toEqual([`tendershare-${day()}.db`]);
    expect(infos).toContain(`Database copied to ${path.join(dir, `tendershare-${day()}.db`)}`);
    expect(first.scheduler.nextRun(BACKUP_JOB)?.getMinutes()).toBe(0);
    await first.stop();
    infos.length = 0;
    const again = await startProgram({ dataDir, boardPort: await freePort(), version: 't', log, kinds: TEST_KINDS, backup: { dir, keep: 14 } });
    cleanup.push(() => again.board.server.listening && again.stop());
    await again.scheduler.runNow(BACKUP_JOB);
    expect(readdirSync(dir)).toEqual([`tendershare-${day()}.db`]);
    expect(infos.filter((m) => m.startsWith('Database copied'))).toEqual([]);
  });

  it('logs a failed copy each time, alerts it once a day, keeps running, and makes the copy at a later hour', async () => {
    const root = tempDir();
    const dir = path.join(root, 'copies');
    writeFileSync(dir, 'a file where the folder should be');
    const errors: string[] = [];
    const alerts: string[] = [];
    const port = await freePort();
    const program = await startProgram({
      dataDir: path.join(root, 'data'),
      boardPort: port,
      version: 't',
      log: { ...quiet, error: (m: string) => errors.push(m) },
      alert: (text) => alerts.push(text),
      backup: { dir, keep: 14 },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(await answers(port)).toBe(true);
    await program.scheduler.runNow(BACKUP_JOB);
    expect(errors).toHaveLength(2);
    expect(errors[0]!.startsWith(`The database could not be copied to ${dir}; trying again within the hour: `)).toBe(true);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('النسخة الاحتياطية للداتابيز ماتعملتش');
    rmSync(dir);
    await program.scheduler.runNow(BACKUP_JOB);
    expect(readdirSync(dir)).toEqual([`tendershare-${day()}.db`]);
  });
});

describe("CNT-10 the idea's actions in the program", () => {
  it("are made with the program's database and posts, and the board offers their buttons", async () => {
    const port = await freePort();
    const given: unknown[] = [];
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: port,
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      actions: (engine) => {
        given.push(engine);
        return { regenerate: async () => null, swap: async () => null };
      },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(given).toEqual([{ db: program.db, posts: program.posts, log: quiet }]);
    program.posts.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: '2099-01-01T10:00' }] }));
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    expect(html).toContain('hx-post="/posts/1/regenerate"');
    expect(html).toContain('hx-post="/posts/1/swap"');
  });
});

describe('APR-07 the platform switches in the program (RV50-06)', () => {
  it('the board shows a switch for each platform with a publisher, and the others as not set up', async () => {
    const port = await freePort();
    const program = await startProgram({
      dataDir: tempDir(),
      boardPort: port,
      version: 't',
      log: quiet,
      kinds: TEST_KINDS,
      publishers: { telegram: { publish: async () => 'https://t.me/tenders/1' } },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    expect(html).toContain('hx-vals=\'{"platform": "telegram", "on": "off"}\'');
    for (const name of ['فيسبوك', 'إنستجرام', 'لينكدإن', 'واتساب']) expect(html).toContain(`${name} · مش متظبطة`);
  });
});

describe("EXT-07 the idea's pages on the program's board (ADR-071)", () => {
  it("EXT-07: made once the posts exist, with the program's database and posts, and served on the board", async () => {
    const dir = tempDir();
    const port = await freePort();
    const given: unknown[] = [];
    const program = await startProgram({
      dataDir: dir,
      boardPort: port,
      version: 't',
      log: quiet,
      pages: (engine) => {
        given.push(engine.db, engine.posts);
        return [{ path: '/clicks', title: 'الإحصائيات', render: async () => ({ body: `<p>${engine.posts.list().length} posts</p>` }) }];
      },
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(given).toHaveLength(2);
    expect(given[0]).toBe(program.db);
    expect(given[1]).toBe(program.posts);
    const html = await (await fetch(`http://127.0.0.1:${port}/clicks`)).text();
    expect(html).toContain('<main id="page"><p>0 posts</p></main>');
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain('<a href="/clicks">الإحصائيات</a>');
  });
});

describe('APR-15 APPROVAL in the program (ADR-073, ADR-082)', () => {
  const tomorrow = () => {
    const d = new Date(Date.now() + 24 * 3600_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  /** A database with two posts waiting for tomorrow at 10:00 on Telegram, the second built on tender 2 */
  function twoWaiting() {
    const day = tomorrow();
    const dir = tempDir();
    const db = openDatabase(dir);
    runSchemaSteps(db, [ENGINE_SCHEMA]);
    const maker = createPosts(db, { kinds: TEST_KINDS, now: () => new Date(`${day}T08:00`) });
    const first = maker.create(ready({ endsAt: null, targets: [{ platform: 'telegram', at: `${day}T10:00` }] }));
    const second = maker.create(ready({ endsAt: null, items: [{ kind: 'tender', id: '2' }], targets: [{ platform: 'telegram', at: `${day}T10:00` }] }));
    return { day, dir, db, maker, first, second };
  }
  const logged = () => {
    const lines: string[] = [];
    return { lines, log: { info: (m: string) => lines.push(`info ${m}`), warn: (m: string) => lines.push(`warn ${m}`), error: (m: string) => lines.push(`error ${m}`) } };
  };

  it('APR-15: off, the program approves what it can at start, holds what the idea names, offers both on the bot, and tells the admin of each post once out', async () => {
    const { dir, db, maker, first, second } = twoWaiting();
    // An archive post goes out as soon as it is approved: here by the program, at start.
    const now = new Date();
    const minute = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const archive = maker.create(ready({ kind: 'archive', endsAt: null, items: [{ kind: 'tender', id: '3' }], targets: [{ platform: 'telegram', at: minute }] }));
    db.close();
    const telegram = fakeTelegram();
    const { lines, log } = logged();
    const program = await startProgram({
      dataDir: dir,
      boardPort: await freePort(),
      version: 't',
      log,
      kinds: TEST_KINDS,
      telegram: { token: TOKEN, chatIds: ['111'], config: { botInfo: BOT_INFO, client: { fetch: telegram.fetch } } },
      approval: { on: false, holds: (post) => (post.items[0]?.id === '2' ? 'صورة كلها AI' : null) },
      publishers: { telegram: { publish: async () => 'https://t.me/tenders/7' } },
      retryWaits: [],
    });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.posts.get(first)!.targets[0]).toMatchObject({ state: 'approved', approvedBy: SELF_APPROVED });
    expect(program.posts.get(second)!.targets[0]!.state).toBe('prepared');
    expect(lines).toContain(`info Post ${first} was approved by the program itself (APPROVAL=off)`);
    expect(lines).toContain(`info Post ${second} waits for the admin's approval (APPROVAL=off): صورة كلها AI`);
    // The board says why the second waits.
    expect((await program.board.inject({ method: 'GET', url: '/' })).body).toContain('✋ ماتوافقش عليه لوحده: صورة كلها AI');

    await program.bot!.offer();
    const texts = () => telegram.calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.body!.text));
    expect(texts().some((t) => t.startsWith(`بوست ${first} · نسخة 1: اتوافق عليه لوحده`))).toBe(true);
    expect(texts().some((t) => t.startsWith(`بوست ${second} · نسخة 1: مستني موافقتك`) && t.includes('ماتوافقش عليه لوحده: صورة كلها AI'))).toBe(true);

    for (let i = 0; i < 200 && !texts().some((t) => t.startsWith(`✅ اتنشر: بوست ${archive}`)); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(program.posts.get(archive)!.targets[0]).toMatchObject({ state: 'published', approvedBy: SELF_APPROVED });
    const notice = telegram.calls.find((c) => c.method === 'sendMessage' && String(c.body!.text).startsWith(`✅ اتنشر: بوست ${archive}`));
    expect(String(notice?.body!.text)).toContain('تليجرام: https://t.me/tenders/7');
    expect(JSON.stringify(notice?.body!.reply_markup)).toContain(`pub-ask:${archive}`);
  });

  it('APR-15: on again, what the program approved by itself and has not sent waits for the admin, and the log says so; what the admin approved stays', async () => {
    const { dir, db, maker, first, second } = twoWaiting();
    maker.approve(second, 1, 'board', 'admin');
    expect(maker.selfApprove().approved.map((p) => p.id)).toEqual([first]);
    db.close();
    const { lines, log } = logged();
    const program = await startProgram({ dataDir: dir, boardPort: await freePort(), version: 't', log, kinds: TEST_KINDS, approval: { on: true } });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.posts.get(first)!.targets[0]).toMatchObject({ state: 'prepared', approvedBy: null });
    expect(program.posts.get(second)!.targets[0]).toMatchObject({ state: 'approved', approvedBy: 'admin' });
    expect(lines).toContain("warn APPROVAL=on: 1 target(s) the program had approved by itself wait for the admin's approval again");
    // The expiry job does not approve it again.
    await program.scheduler.runNow(EXPIRY_JOB);
    expect(program.posts.get(first)!.targets[0]!.state).toBe('prepared');
  });

  it('APR-15: off without the bot, the posts still go by themselves, and the log says no delete button reaches the admin', async () => {
    const { dir, db, first } = twoWaiting();
    db.close();
    const { lines, log } = logged();
    const program = await startProgram({ dataDir: dir, boardPort: await freePort(), version: 't', log, kinds: TEST_KINDS, approval: { on: false } });
    cleanup.push(() => program.board.server.listening && program.stop());
    expect(program.posts.get(first)!.targets[0]!.state).toBe('approved');
    expect(lines).toContain('warn APPROVAL=off without the Telegram bot and TELEGRAM_CHAT_IDS: the posts go out by themselves and no delete button reaches the admin');
  });
});
