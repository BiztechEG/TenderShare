/**
 * Context budget: the files Claude Code sends with every request (CLAUDE.md, CLAUDE.local.md, the files they import
 * with @path) and the hand-off file read at every session start (NEXT.md). Shared by run-checks.mjs (--context),
 * the kit's SessionStart hook and /devflow:slim. Budgets: .project/config.json → context (docs/conventions.md §9).
 *
 * Tokens are estimated as bytes / 4; the real count is often about 40% higher (Arabic text and code more).
 * Node 18+, no packages.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, isAbsolute, relative } from 'node:path';
import { homedir } from 'node:os';

export const DEFAULTS = {
  instructions: { warnLines: 200, warnKB: 15, failLines: 300, failKB: 30 },
  next: { warnLines: 150, warnKB: 15, failLines: 300, failKB: 30 },
  memory: { warnLines: 100, warnKB: 10, failLines: 200, failKB: 25 },
};

/** Budgets for a project: the defaults, with .project/config.json → context on top (key by key). */
export function budgets(root) {
  let own = {};
  try { own = JSON.parse(readFileSync(join(root, '.project', 'config.json'), 'utf8')).context ?? {}; } catch { /* no config: defaults */ }
  const out = {};
  for (const [k, v] of Object.entries(DEFAULTS)) out[k] = { ...v, ...(own[k] ?? {}) };
  return out;
}

export const measureText = (text) => {
  const bytes = Buffer.byteLength(text, 'utf8');
  return { lines: text === '' ? 0 : text.replace(/\r?\n$/, '').split(/\r?\n/).length, bytes, tokens: Math.ceil(bytes / 4) };
};
export const measureFile = (file) => (existsSync(file) && statSync(file).isFile() ? measureText(readFileSync(file, 'utf8')) : null);

/** @path imports in a CLAUDE.md, outside code fences and code spans; only paths that exist count. */
export function importsOf(file, depth = 0, seen = new Set()) {
  if (depth > 4 || seen.has(file) || !existsSync(file)) return [];
  seen.add(file);
  const out = [];
  let fence = false;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence) continue;
    const line = raw.replace(/`[^`]*`/g, '');
    for (const m of line.matchAll(/(?:^|\s)@((?:~[\\/]|\.{1,2}[\\/]|[\\/]|[\w-])[^\s`'")\]]*)/g)) {
      let p = m[1].replace(/[.,;:]+$/, '');
      p = p.startsWith('~') ? join(homedir(), p.slice(2)) : isAbsolute(p) ? p : resolve(dirname(file), p);
      if (!existsSync(p) || !statSync(p).isFile() || seen.has(p)) continue;
      out.push(p, ...importsOf(p, depth + 1, seen));
    }
  }
  return out;
}

/** Every file loaded as project instructions at session start, with its size. */
export function instructionFiles(root) {
  const tops = ['CLAUDE.md', join('.claude', 'CLAUDE.md'), 'CLAUDE.local.md'].map((f) => join(root, f)).filter((f) => existsSync(f));
  const seen = new Set();
  const files = [];
  for (const t of tops) {
    if (seen.has(t)) continue;
    files.push(t);
    seen.add(t);
    for (const i of importsOf(t)) if (!seen.has(i)) { files.push(i); seen.add(i); }
  }
  return files.map((f) => ({ file: f, rel: relative(root, f).replace(/\\/g, '/') || f, ...measureFile(f) }));
}

const sum = (rows) => rows.reduce((a, r) => ({ lines: a.lines + r.lines, bytes: a.bytes + r.bytes, tokens: a.tokens + r.tokens }), { lines: 0, bytes: 0, tokens: 0 });
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;

/** ok | warn | fail for a size against a budget. */
export function level(size, b) {
  if (size.lines > b.failLines || size.bytes > b.failKB * 1024) return 'fail';
  if (size.lines > b.warnLines || size.bytes > b.warnKB * 1024) return 'warn';
  return 'ok';
}

export const describe = (size, b) => `${size.lines} lines, ${kb(size.bytes)}, ~${Math.round(size.tokens / 100) / 10}k tokens (budget ${b.warnLines} lines / ${b.warnKB} KB, hard limit ${b.failLines} / ${b.failKB} KB)`;

/**
 * Checks a project: the instruction files together, and NEXT.md. A memory file (MEMORY.md) can be added by the caller.
 * Returns rows { name, level, size, budget, files, text }.
 */
export function checkProject(root, { memoryFile } = {}) {
  const b = budgets(root);
  const rows = [];
  const inst = instructionFiles(root);
  if (inst.length) {
    const size = sum(inst);
    const name = inst.map((r) => r.rel).join(' + ');
    rows.push({ name, key: 'instructions', level: level(size, b.instructions), size, budget: b.instructions, files: inst, text: `${name}: ${describe(size, b.instructions)}` });
  }
  const next = measureFile(join(root, 'NEXT.md'));
  if (next) rows.push({ name: 'NEXT.md', key: 'next', level: level(next, b.next), size: next, budget: b.next, files: [], text: `NEXT.md: ${describe(next, b.next)}` });
  if (memoryFile) {
    const mem = measureFile(memoryFile);
    if (mem) rows.push({ name: 'MEMORY.md', key: 'memory', level: level(mem, b.memory), size: mem, budget: b.memory, files: [], text: `MEMORY.md (${memoryFile}): ${describe(mem, b.memory)}` });
  }
  return rows;
}

// ─── Auto memory: ~/.claude/projects/<slug>/memory/MEMORY.md ────────────────

export const configDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');

/** The repository root holding dir (a .git folder or file), or dir itself outside a repository. */
export function repoRoot(dir) {
  let d = resolve(dir);
  for (;;) {
    if (existsSync(join(d, '.git'))) return d;
    const up = dirname(d);
    if (up === d) return resolve(dir);
    d = up;
  }
}

/** Claude Code names a project's folder after its path, every character other than a letter or digit becoming "-". */
export const slugOf = (path) => path.replace(/[^A-Za-z0-9]/g, '-');

// Folder names are matched without case only where the file system ignores case (Windows drive letters differ).
const CASELESS = process.platform === 'win32' || process.platform === 'darwin';

/** The MEMORY.md of the project at dir, or null. */
export function memoryFileOf(dir, readdir = readdirSync) {
  const projects = join(configDir(), 'projects');
  if (!existsSync(projects)) return null;
  const candidates = [...new Set([repoRoot(dir), resolve(dir)])].map(slugOf);
  let names = null;
  for (const slug of candidates) {
    const direct = join(projects, slug, 'memory', 'MEMORY.md');
    if (existsSync(direct)) return direct;
    if (!CASELESS) continue;
    names ??= readdir(projects);
    const hit = names.find((n) => n.toLowerCase() === slug.toLowerCase());
    if (hit && existsSync(join(projects, hit, 'memory', 'MEMORY.md'))) return join(projects, hit, 'memory', 'MEMORY.md');
  }
  return null;
}
