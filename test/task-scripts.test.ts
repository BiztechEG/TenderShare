import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The task scripts themselves are tried by hand on a task of their own (FIX-15's card); these tests keep them parsing
// and keep the step that stops the program in one place.
const scriptsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');
const scripts = readdirSync(scriptsDir).filter((f) => f.endsWith('.ps1'));
const read = (name: string) => readFileSync(path.join(scriptsDir, name), 'utf8');

describe('task scripts', () => {
  it.runIf(process.platform === 'win32')('FIX-15: every script parses in Windows PowerShell', () => {
    const files = scripts.map((f) => `'${path.join(scriptsDir, f).replace(/'/g, "''")}'`).join(',');
    const command =
      `foreach ($f in @(${files})) { $e = $null; ` +
      `[void][System.Management.Automation.Language.Parser]::ParseFile($f, [ref]$null, [ref]$e); ` +
      `foreach ($x in $e) { Write-Output "$f $($x.Extent.StartLineNumber): $($x.Message)" } }`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8' });
    expect(out.trim()).toBe('');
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
