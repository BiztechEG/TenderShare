#!/usr/bin/env node
// How much of Codex's usage limits is left, per Codex account, from the last figures Codex wrote in its session files.
//   node tools/review/usage.mjs                              each account's 5-hour and weekly figures
//   node tools/review/usage.mjs --pick 25 [--skip <folder>]  print the account folder with the most room (over 25%
//                                                            left in both windows); exit 1 with the earliest reset if none
//   node tools/review/usage.mjs --homes                      the account folders, one per line
// Rule: send a batch only when what is left of BOTH limits is above its estimated use
// (a small batch about 5-15%, a normal one 15-25%); otherwise wait for the reset.
//
// Accounts: each Codex account is its own CODEX_HOME folder, logged in once with `CODEX_HOME=<folder> codex login`.
// The list: CODEX_HOMES (folders joined by ";" on Windows, ":" elsewhere), else "codexHomes" in ~/.claude/devflow.json,
// else CODEX_HOME, else ~/.codex. "~" is expanded. Only <folder>/sessions is read: never auth.json, tokens or emails.
// A folder without session files yet (a fresh login) has unknown usage and is picked last.
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const SEP = process.platform === 'win32' ? ';' : ':';
const expand = (p) => resolve(/^~(?=$|[\\/])/.test(p) ? homedir() + p.slice(1) : p);
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** True for an existing folder (a file of that name is not an account). */
export const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

/** The account folders and where the list came from: { homes, from, problem }. A list with no folder in it is ignored. */
export function codexHomes(env = process.env) {
  const uniq = (list) => list.map((s) => s.trim()).filter(Boolean).map(expand).filter((h, i, a) => a.findIndex((x) => same(x, h)) === i);
  let problem = null;
  const note = (p) => { problem = problem ? `${problem}; ${p}` : p; };
  if (env.CODEX_HOMES?.trim()) {
    const homes = uniq(env.CODEX_HOMES.split(SEP));
    if (homes.length) return { homes, from: 'CODEX_HOMES', problem: null };
    note('CODEX_HOMES lists no folder (ignored)');
  }
  const file = join(homedir(), '.claude', 'devflow.json');
  if (existsSync(file)) {
    try {
      const list = JSON.parse(readFileSync(file, 'utf8') || '{}').codexHomes;
      const homes = Array.isArray(list) && list.every((s) => typeof s === 'string') ? uniq(list) : [];
      if (homes.length) return { homes, from: file, problem };
      if (list !== undefined) note(`${file}: "codexHomes" is not a list of folders (ignored)`);
    } catch (e) { note(`${file} is not valid JSON (${e.message})`); }
  }
  return { homes: [env.CODEX_HOME?.trim() ? expand(env.CODEX_HOME.trim()) : join(homedir(), '.codex')], from: env.CODEX_HOME?.trim() ? 'CODEX_HOME' : 'default', problem };
}

// The last rate_limits block of the codex limit inside one session line.
function find(node) {
  let found = null;
  if (Array.isArray(node)) for (const v of node) found = find(v) ?? found;
  else if (node && typeof node === 'object') {
    if (node.limit_id === 'codex' && 'primary' in node) found = node;
    for (const v of Object.values(node)) found = find(v) ?? found;
  }
  return found;
}

/** The last Codex limit figures under <home>/sessions: the rate_limits object, 'no-sessions' or 'no-figures'. */
function lastFigures(home) {
  const root = join(home, 'sessions');
  if (!existsSync(root)) return 'no-sessions';
  const files = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (/^rollout-.*\.jsonl$/.test(name)) files.push({ full, mtime: st.mtimeMs });
    }
  })(root);
  files.sort((a, b) => b.mtime - a.mtime);
  let last = null;
  for (const f of files.slice(0, 20)) {
    for (const line of readFileSync(f.full, 'utf8').split('\n')) {
      if (!line.includes('"limit_id":"codex"')) continue;
      try { last = find(JSON.parse(line)) ?? last; } catch { /* partial line */ }
    }
    if (last) break;
  }
  return last ?? 'no-figures';
}

const fmt = (t) => new Date(t * 1000).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
// Rounded up to the next whole minute, so `--at` never wakes before the reset.
const hhmm = (t) => { const d = new Date(Math.ceil(t / 60) * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * One account: { home, state: 'missing'|'unreadable'|'no-sessions'|'no-figures'|'ok', windows: [{ name, used, left, reset, when }],
 * room } where room is what is left of the tighter window; null when unknown, also when one of the two windows has no figures.
 */
export function accountUsage(home, now = Date.now() / 1000) {
  if (!isDir(home)) return { home, state: 'missing', windows: [], room: null };
  let last;
  try { last = lastFigures(home); } catch (e) { return { home, state: 'unreadable', error: e.code ?? e.message, windows: [], room: null }; }
  if (typeof last === 'string') return { home, state: last, windows: [], room: null };
  const windows = [];
  for (const [name, key] of [['5-hour', 'primary'], ['weekly', 'secondary']]) {
    const w = last[key] ?? {};
    let used = w.used_percent;
    const reset = w.resets_at;
    if (used == null) continue;
    if (reset && reset <= now) used = 0; // the window has reset since these figures
    windows.push({ name, used, left: 100 - used, reset: reset && reset > now ? reset : null, when: reset && reset > now ? fmt(reset) : 'already reset' });
  }
  return { home, state: 'ok', windows, room: windows.length === 2 ? Math.min(...windows.map((w) => w.left)) : null };
}

/** When an account with too little room has room again: the latest reset among its windows at or under min. */
const freeAt = (a, min) => {
  const low = a.windows.filter((w) => w.left <= min);
  return low.some((w) => !w.reset) ? null : Math.max(...low.map((w) => w.reset));
};

/**
 * The folder to use, or null with the earliest time one has room again: { home, earliest }.
 * Known room above min first; then an account with unknown room, unless a window it does have is at or under min.
 */
export function pick(accounts, min, skip = []) {
  const usable = accounts.filter((a) => !['missing', 'unreadable'].includes(a.state) && !skip.some((s) => same(expand(s), a.home)));
  const blocked = (a) => a.windows.some((w) => w.left <= min);
  const known = usable.filter((a) => a.room != null).sort((a, b) => b.room - a.room);
  const best = known.find((a) => a.room > min) ?? usable.find((a) => a.room == null && !blocked(a));
  if (best) return { home: best.home, earliest: null };
  const times = usable.filter(blocked).map((a) => freeAt(a, min)).filter(Boolean);
  return { home: null, earliest: times.length ? Math.min(...times) : null };
}

const lines = (a) => a.windows.map((w) => `${w.name.padEnd(7)} used ${w.used.toFixed(1).padStart(5)}%  left ${w.left.toFixed(1).padStart(5)}%  resets ${w.when}`);

function main(argv) {
  const opt = (n) => { const i = argv.indexOf(`--${n}`); return i === -1 ? undefined : argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    if (['--pick', '--skip'].includes(argv[i])) { i++; continue; }
    if (argv[i] !== '--homes') { console.error(`Unknown argument "${argv[i]}". Options: --pick <percent> [--skip <folder>] | --homes`); return 2; }
  }
  const { homes, problem } = codexHomes();
  if (problem) console.error(`note: ${problem}`);
  if (argv.includes('--homes')) { for (const h of homes) console.log(h); return 0; }

  if (argv.includes('--pick')) {
    const min = Number(opt('pick'));
    if (!Number.isFinite(min) || min < 0 || min >= 100) { console.error('--pick needs a percent from 0 to 99'); return 2; }
    const skip = argv.flatMap((a, i) => (a === '--skip' && argv[i + 1] ? [argv[i + 1]] : []));
    // Skipped accounts are never read.
    const r = pick(homes.filter((h) => !skip.some((s) => same(expand(s), h))).map((h) => accountUsage(h)), min);
    if (r.home) { console.log(r.home); return 0; }
    console.error(`No Codex account has more than ${min}% left in both windows${skip.length ? ` (skipped: ${skip.join(', ')})` : ''}.${r.earliest
      ? ` The earliest reset is ${fmt(r.earliest)}${r.earliest - Date.now() / 1000 < 86400 ? ` (run-review.sh --at ${hhmm(r.earliest)} <batch>)` : ''}.`
      : ''}`);
    return 1;
  }

  // One account: the same report as before accounts were added.
  if (homes.length === 1) {
    const a = accountUsage(homes[0]);
    if (a.state === 'missing' || a.state === 'no-sessions') { console.log('No Codex session files found.'); return 0; }
    if (a.state === 'unreadable') { console.log(`Codex session files could not be read (${a.error}).`); return 0; }
    if (a.state === 'no-figures') { console.log('No Codex usage figures found.'); return 0; }
    for (const l of lines(a)) console.log(l);
    const lowest = a.windows.reduce((m, w) => (!m || w.left < m.left ? w : m), null);
    if (lowest) console.log(`  -> a batch goes only if its estimated use is under ${Math.round(lowest.left)}% (${lowest.name}): small batch about 5-15%, normal 15-25%. Otherwise wait for the reset at ${lowest.when}.`);
    return 0;
  }

  const accounts = homes.map((h) => accountUsage(h));
  for (const a of accounts) {
    console.log(`account ${a.home}`);
    if (a.state === 'missing') console.log('  folder not found (or not a folder): log in with CODEX_HOME=<folder> codex login');
    else if (a.state === 'unreadable') console.log(`  session files could not be read (${a.error}): never picked`);
    else if (a.state !== 'ok' || !a.windows.length) console.log('  usage unknown (no Codex usage figures yet, for example a fresh login): picked last');
    else {
      for (const l of lines(a)) console.log(`  ${l}`);
      if (a.room == null) console.log('  one window has no figures: picked after the accounts with full figures');
    }
  }
  const known = accounts.filter((a) => a.room != null).sort((x, y) => y.room - x.room);
  if (known.length) console.log(`  -> most room: ${known[0].home} (${Math.round(known[0].room)}% left in its tighter window). A batch goes only on an account whose room is above its estimate: small batch about 5-15%, normal 15-25%. run-review.sh picks the account by itself.`);
  else console.log('  -> no usage figures yet: run-review.sh uses the first account that has a folder.');
  return 0;
}

const norm = (p) => { const r = resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
if (process.argv[1] && norm(fileURLToPath(import.meta.url)) === norm(process.argv[1])) process.exitCode = main(process.argv.slice(2));
