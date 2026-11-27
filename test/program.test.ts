import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { DB_FILE, openDatabase } from '../src/engine/db/database.ts';
import type { Logger } from '../src/engine/logger.ts';
import { type Program, StartError, startProgram } from '../src/program.ts';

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
    db.exec("INSERT INTO schema_steps VALUES ('engine', 9, 'from a newer version', 'then')");
    db.close();
    const port = await freePort();
    await expect(start(dir, port)).rejects.toThrow(/could not be prepared: The database has engine step 9 "from a newer version"/);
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

describe('ENV-05 main logs why it could not start', () => {
  /** Runs `node src/main.ts` with only these settings (no `.env` value can pass the check without them). */
  const runMain = (dataDir: string) =>
    spawnSync(process.execPath, [path.join(rootDir, 'src', 'main.ts')], {
      env: { ...process.env, DATA_DIR: dataDir, SITE_API_URL: 'https://example.test', SOCIAL_API_SECRET: 'test-only', BOARD_PORT: '4399' },
      encoding: 'utf8',
      timeout: 20_000,
    });

  it('a database that cannot be opened: exit 1, the reason in the log file of DATA_DIR', () => {
    const dir = tempDir();
    corrupt(dir);
    const result = runMain(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/The database could not be opened in .*: file is not a database/);
    const [logFile] = readdirSync(path.join(dir, 'logs'));
    expect(readFileSync(path.join(dir, 'logs', logFile!), 'utf8')).toMatch(/ERROR The database could not be opened/);
  });

  it('a DATA_DIR that is a file: exit 1, the reason logged (RV11-02)', () => {
    const file = path.join(tempDir(), 'a-file');
    writeFileSync(file, 'not a folder');
    const result = runMain(file);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/ERROR The log folder could not be made in .*a-file/);
  });
});
