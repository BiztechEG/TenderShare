import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scriptsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const scripts = readdirSync(scriptsDir).filter((f) => f.endsWith('.ps1'));
const read = (name: string) => readFileSync(path.join(scriptsDir, name), 'utf8');
const onWindows = process.platform === 'win32';

// FIX-16: a cold powershell.exe on a busy Windows runner took 7.8 s, past Vitest's default 5 s then.
// PowerShell is killed at its own limit, below the test's, so a hung start fails with its reason.
const POWERSHELL_LIMIT_MS = 30_000;
const PARSE_TEST_LIMIT_MS = POWERSHELL_LIMIT_MS + 10_000;

/** Runs a program and returns its output; a run killed at limitMs fails with that limit named. */
function runLimited(file: string, args: string[], limitMs: number): string {
  const result = spawnSync(file, args, { encoding: 'utf8', timeout: limitMs });
  if (result.error || result.signal) {
    throw new Error(`${path.basename(file)} did not finish within ${limitMs / 1000} s (${result.error?.message ?? result.signal}): ${result.stderr}`);
  }
  if (result.status !== 0) throw new Error(`${path.basename(file)} exited with status ${result.status}: ${result.stderr}`);
  return result.stdout;
}

/** One line per parse error in the given files; empty when they all parse. */
function parseErrors(files: string[]): string {
  const list = files.map((f) => `'${f.replace(/'/g, "''")}'`).join(',');
  const command =
    `foreach ($f in @(${list})) { $e = $null; ` +
    `[void][System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$null, [ref]$e); ` +
    `foreach ($x in $e) { Write-Output "$f $($x.Extent.StartLineNumber): $($x.Message)" } }`;
  return runLimited('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], POWERSHELL_LIMIT_MS).trim();
}

describe('task scripts', () => {
  // Each parse test checks that its limit stays above PowerShell's (RV85-01), its own or the default of
  // vitest.config.ts (FIX-17).
  it.runIf(onWindows)(
    'FIX-15: every script parses in Windows PowerShell',
    ({ task }) => {
      expect(task.timeout).toBeGreaterThan(POWERSHELL_LIMIT_MS);
      expect(parseErrors(scripts.map((f) => path.join(scriptsDir, f)))).toBe('');
    },
    PARSE_TEST_LIMIT_MS,
  );

  it.runIf(onWindows)(
    'FIX-16: a script with a parse error still fails the parse check',
    ({ task }) => {
      expect(task.timeout).toBeGreaterThan(POWERSHELL_LIMIT_MS);
      const dir = mkdtempSync(path.join(tmpdir(), 'ts-parse-'));
      try {
        const broken = path.join(dir, 'broken.ps1');
        writeFileSync(broken, 'function Get-Thing {\n  Write-Output "open"\n');
        expect(parseErrors([broken])).toContain(`${broken} `);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    PARSE_TEST_LIMIT_MS,
  );

  it("FIX-16: PowerShell's limit covers the slowest start measured under load", () => {
    expect(POWERSHELL_LIMIT_MS).toBeGreaterThan(3 * 7_848);
  });

  // parseErrors runs PowerShell through runLimited, so this shows its spawn is killed at the limit (RV85-01).
  it('FIX-16: a program killed at its limit fails with the reason', () => {
    expect(() => runLimited(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], 500)).toThrow(/did not finish within 0.5 s/);
  });

  it('FIX-15: the program is stopped only by common.ps1, which the remove and restart scripts use', () => {
    expect(scripts).toEqual(expect.arrayContaining(['common.ps1', 'task-install.ps1', 'task-remove.ps1', 'task-restart.ps1']));
    for (const name of scripts.filter((f) => f !== 'common.ps1')) {
      expect(read(name), name).not.toMatch(/Stop-Process|Stop-ScheduledTask|Win32_Process -Filter "Name='node\.exe'"/);
    }
    for (const name of ['task-remove.ps1', 'task-restart.ps1']) {
      expect(read(name), name).toContain(". (Join-Path $PSScriptRoot 'common.ps1')");
      expect(read(name), name).toMatch(/Stop-TenderShare -TaskName \$TaskName/);
    }
  });

  it('FIX-15: the board port is read in one place', () => {
    for (const name of scripts.filter((f) => f !== 'common.ps1')) {
      expect(read(name), name).not.toMatch(/Select-String[^\n]*BOARD_PORT/);
    }
  });
});

// The scripts run for real on a fake program in a folder of its own. The scheduled task cmdlets are replaced by
// functions: Stop-ScheduledTask, like the real one, leaves the node process running (FIX-15), and Start-ScheduledTask
// starts the fake src\main.ts, which serves /health on BOARD_PORT and logs its start like src/log.ts.
describe.runIf(onWindows)('task scripts on a fake program (FIX-15, RV77-05)', () => {
  let root = '';
  let port = 0;
  const main = () => path.join(root, 'src', 'main.ts');

  const FAKE_MAIN = `
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const port = Number(/BOARD_PORT=(\\d+)/.exec(fs.readFileSync(path.join(root, '.env'), 'utf8'))[1]);
const p = (n) => String(n).padStart(2, '0');
const d = new Date();
const day = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
const dir = path.join(root, 'data', 'logs');
fs.mkdirSync(dir, { recursive: true });
const log = (m) => fs.appendFileSync(path.join(dir, 'tendershare-' + day + '.log'), day + ' 00:00:00 INFO ' + m + '\\n');
const server = http.createServer((q, r) => r.end(JSON.stringify({ status: 'ok', version: 'fake-' + process.pid })));
server.on('error', (e) => { log('The board could not start on port ' + port + ': ' + e.message); process.exit(1); });
server.listen(port, '127.0.0.1', () => log('TenderShare fake started'));
`;

  const MOCKS = `
$global:FakeStarted = $null
function global:Get-ScheduledTask { [CmdletBinding()] param([string]$TaskName)
    $state = 'Ready'
    if ($global:FakeStarted -and -not $global:FakeStarted.HasExited) { $state = 'Running' }
    [pscustomobject]@{ TaskName = $TaskName; State = $state } }
function global:Disable-ScheduledTask { [CmdletBinding()] param([string]$TaskName) }
function global:Enable-ScheduledTask { [CmdletBinding()] param([string]$TaskName) }
function global:Stop-ScheduledTask { [CmdletBinding()] param([string]$TaskName) }
function global:Unregister-ScheduledTask { [CmdletBinding()] param([string]$TaskName, [switch]$Confirm)
    Write-Output 'UNREGISTERED' }
function global:Start-ScheduledTask { [CmdletBinding()] param([string]$TaskName)
    $global:FakeStarted = Start-Process -FilePath node -ArgumentList ('"' + $env:FAKE_MAIN + '"') -WindowStyle Hidden -PassThru }
if ($env:FAKE_STUCK) {
    function global:Stop-Process { [CmdletBinding()] param($InputObject, [switch]$Force) }
}
`;

  const run = (script: string, args: string[], extraEnv: Record<string, string> = {}) => {
    const wrapper = path.join(root, 'run.ps1');
    writeFileSync(
      wrapper,
      `. '${path.join(root, 'mocks.ps1')}'\n& '${path.join(root, 'scripts', script)}' ${args.join(' ')}\nexit $LASTEXITCODE\n`,
    );
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', wrapper], {
      encoding: 'utf8',
      env: { ...process.env, FAKE_MAIN: main(), ...extraEnv },
      timeout: 90_000,
    });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };

  const alive = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const health = async () => {
    for (let i = 0; i < 50; i++) {
      try {
        return (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as { version: string };
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error('the fake program never answered');
  };

  // The task's command line: node's path in quotes, then the script's.
  const startOld = async () => {
    const child = spawn(process.execPath, [main()], { stdio: 'ignore', detached: true, windowsHide: true });
    child.unref();
    await health();
    return child.pid!;
  };

  const killFakes = () =>
    spawnSync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*${root}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ]);

  beforeAll(async () => {
    // The long form of the folder: a runner's temp folder can be the short 8.3 form (RUNNER~1), and $PSScriptRoot
    // gives the long one, as does the task's command line, which task-install.ps1 builds from it.
    root = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'tendershare-task-')));
    port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    mkdirSync(path.join(root, 'scripts'));
    mkdirSync(path.join(root, 'src'));
    for (const f of ['common.ps1', 'task-restart.ps1', 'task-remove.ps1']) copyFileSync(path.join(scriptsDir, f), path.join(root, 'scripts', f));
    writeFileSync(path.join(root, '.env'), `BOARD_PORT=${port}\nDATA_DIR=data\n`);
    writeFileSync(path.join(root, 'package.json'), '{"type":"commonjs"}');
    writeFileSync(main(), FAKE_MAIN);
    writeFileSync(path.join(root, 'mocks.ps1'), MOCKS);
  });

  afterAll(() => {
    killFakes();
    rmSync(root, { recursive: true, force: true });
  });

  it('a restart stops the copy the stopped task left running and says it runs only from a new process, twice in a row', async () => {
    const old = await startOld();
    const first = run('task-restart.ps1', ['-TaskName', 'Fake', '-TimeoutSeconds', '40']);
    expect(first.out).toContain(`Stopped 'Fake' (process ${old})`);
    expect(first.code, first.out).toBe(0);
    const pid1 = Number(/runs: process (\d+)/.exec(first.out)?.[1]);
    expect(pid1).not.toBe(old);
    expect(alive(old)).toBe(false);
    expect((await health()).version).toBe(`fake-${pid1}`);
    expect(first.out).toContain('TenderShare fake started');

    const second = run('task-restart.ps1', ['-TaskName', 'Fake', '-TimeoutSeconds', '40']);
    expect(second.code, second.out).toBe(0);
    const pid2 = Number(/runs: process (\d+)/.exec(second.out)?.[1]);
    expect(pid2).not.toBe(pid1);
    expect((await health()).version).toBe(`fake-${pid2}`);
  }, 120_000);

  it('a port answering /health from a process that is not the new copy is a failure, and a node that only names src\\main.ts further on is left running (RV77-03)', async () => {
    killFakes();
    const other = spawn(
      process.execPath,
      ['-e', `require('http').createServer((q,r)=>r.end('{"status":"ok","version":"old"}')).listen(${port},'127.0.0.1')`, main()],
      { stdio: 'ignore', detached: true, windowsHide: true },
    );
    other.unref();
    await health();
    const r = run('task-restart.ps1', ['-TaskName', 'Fake', '-TimeoutSeconds', '40']);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(`port ${port} is held by another process: ${other.pid}`);
    expect(r.out).toContain('EADDRINUSE');
    expect(r.out).not.toContain('runs: process');
    expect(alive(other.pid!)).toBe(true);
    killFakes();
  }, 120_000);

  it('a process that cannot be stopped fails the remove before the task is removed, and the restart before it starts anything (RV77-02)', async () => {
    killFakes();
    const old = await startOld();
    const remove = run('task-remove.ps1', ['-TaskName', 'Fake'], { FAKE_STUCK: '1' });
    expect(remove.code, remove.out).not.toBe(0);
    expect(remove.out).toContain(`process ${old} could not be stopped`);
    expect(remove.out).not.toContain('UNREGISTERED');
    expect(remove.out).not.toContain('Stopped and removed');

    const restart = run('task-restart.ps1', ['-TaskName', 'Fake'], { FAKE_STUCK: '1' });
    expect(restart.code, restart.out).toBe(1);
    expect(restart.out).toContain(`process ${old} could not be stopped`);
    expect(restart.out).toContain(`The task is enabled again; the old program still runs (process ${old})`);
    expect(restart.out).not.toContain('Started');
    killFakes();
  }, 120_000);

  it("BOARD_PORT is read as src/config.ts reads it (RV77-04)", () => {
    const values = ['', '4300', '004300', '4300.0', '4.3e3', '+4300', '0x10CC', '4300.5', '1023', '65536', 'abc', '43 00'];
    // No .env behind it: the value comes from the environment only.
    const command = `. '${path.join(root, 'scripts', 'common.ps1')}'; $TenderShareRoot = '${path.join(root, 'no-such-folder')}'; foreach ($v in $env:PORT_VALUES -split '\\|') { $env:BOARD_PORT = $v; $p = Get-TenderSharePort; if ($null -eq $p) { 'null' } else { "$p" } }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8',
      env: { ...process.env, PORT_VALUES: values.join('|') },
    });
    // src/config.ts: an empty value is unset (4300); otherwise Number(text), a whole number from 1024 to 65535.
    const expected = values.map((v) => {
      if (v.trim() === '') return '4300';
      const n = Number(v);
      return Number.isInteger(n) && n >= 1024 && n <= 65535 ? String(n) : 'null';
    });
    expect(out.trim().split(/\r?\n/)).toEqual(expected);
  });
});
