// `npm run contract:check` (SRC-03): asks the legacy and the new system the same questions and reports every
// difference. Read only: it sends GET requests and writes nothing.
import type { CheckConfig } from '../../config.ts';
import { sectorKey, unknownSectors } from '../content/sector-names.ts';
import { addDays } from '../dates.ts';
import { type FetchFn, getArchive, getClicks, getTenders } from './client.ts';
import { BOOKS, compareArchives, compareTenders, COMPUTERS } from './compare.ts';
import type { ArchiveAnswer, ClicksAnswer, TendersAnswer } from './contract.ts';
import type { Tender } from './tender.ts';

export const CHECK_LIMIT = 200;
/** The clicks are asked from `since` to today, at most this many days back (the sites refuse more than 92) */
export const CLICK_DAYS = 92;

/** The clicks' range the check asks: `since` to today, cut to the last CLICK_DAYS days */
export function clicksRange(since: string, today: string): { from: string; to: string } {
  const earliest = addDays(today, -(CLICK_DAYS - 1));
  return { from: since < earliest ? earliest : since > today ? today : since, to: today };
}

export interface CheckOptions {
  config: CheckConfig;
  /** The tenders' `since`, the same for both systems and both `access` values */
  since: string;
  /** The archive days asked of both systems */
  dates: string[];
  /** Today in Cairo, for the contract's date checks */
  today: string;
  fetchFn: FetchFn;
  timeoutMs: number;
}

export interface CheckReport {
  /** No difference, and nothing left unchecked */
  ok: boolean;
  differences: string[];
  allowed: string[];
  /** What could not be checked; the check does not pass while any is left (RV15-06) */
  unchecked: string[];
  /** What was opened and seen, for the reader */
  notes: string[];
}

type System = 'legacy' | 'new';
const SYSTEMS: System[] = ['legacy', 'new'];

export async function runContractCheck(options: CheckOptions): Promise<CheckReport> {
  const { config, since, dates, today, fetchFn, timeoutMs } = options;
  const differences: string[] = [];
  const allowed: string[] = [];
  const unchecked: string[] = [];
  const notes: string[] = [];
  const scrub = scrubber([config.legacy.secret, config.new.secret]);
  const site = (system: System) => ({ baseUrl: config[system].url, secret: config[system].secret, timeoutMs, fetchFn });
  // Each system must say which one it is: two addresses that reach the same system would compare equal.
  const answered = <T extends { meta: TendersAnswer['meta'] }>(system: System, what: string, answer: T): T => {
    if (answer.meta.system !== system) differences.push(`${system} ${what}: "meta.system" is "${answer.meta.system}", not "${system}"`);
    return answer;
  };
  const ask = async <T>(system: System, what: string, question: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await question();
    } catch (err) {
      differences.push(`${system} ${what}: ${describe(err)}`);
      return undefined;
    }
  };

  const tenders: Partial<Record<Tender['access'], Partial<Record<System, TendersAnswer>>>> = {};
  for (const access of ['free', 'paid'] as const) {
    const what = `${access} tenders since ${since}`;
    const both: Partial<Record<System, TendersAnswer>> = {};
    for (const system of SYSTEMS) {
      const answer = await ask(system, what, () => getTenders({ ...site(system), access, since, today, limit: CHECK_LIMIT }));
      if (!answer) continue;
      // A secret echoed in a value is hidden before anything is compared or shortened (RV15-01).
      both[system] = answered(system, what, scrub.value(answer));
      for (const name of unknownSectors(both[system].tenders.map((t) => t.sector))) differences.push(unknown(system, what, name));
      for (const out of answer.leftOut) differences.push(`${system} ${what}: ${out.at} breaks the contract: ${out.problems.join(', ')}`);
      if (answer.tenders.length + answer.leftOut.length === CHECK_LIMIT) notes.push(`${system} ${what}: ${CHECK_LIMIT} tenders, the limit; more may exist`);
    }
    if (both.legacy && both.new) {
      const result = compareTenders(access, both.legacy.tenders, both.new.tenders);
      differences.push(...result.differences);
      allowed.push(...result.allowed);
      notes.push(`${what}: legacy sent ${both.legacy.tenders.length}, new sent ${both.new.tenders.length}`);
    }
    tenders[access] = both;
  }

  const archives: { date: string; both: Partial<Record<System, ArchiveAnswer | null>> }[] = [];
  for (const date of dates) {
    const what = `archive ${date}`;
    const both: Partial<Record<System, ArchiveAnswer | null>> = {};
    for (const system of SYSTEMS) {
      const answer = await ask(system, what, () => getArchive({ ...site(system), date }));
      if (answer !== undefined) both[system] = answer && answered(system, what, scrub.value(answer));
      for (const name of unknownSectors(both[system]?.archive.sectors.map((s) => s.name) ?? [])) differences.push(unknown(system, what, name));
    }
    if (both.legacy !== undefined && both.new !== undefined) {
      const result = compareArchives(date, both.legacy?.archive ?? null, both.new?.archive ?? null);
      differences.push(...result.differences);
      allowed.push(...result.allowed);
      if (both.legacy === null && both.new === null) notes.push(`${what}: neither system has it yet (404)`);
    }
    archives.push({ date, both });
  }

  // The clicks (EXT-06, ADR-063): each system counts only the clicks it recorded, so the counts may differ and are
  // shown; a break of the contract, or a tender both answer with different sectors, is a difference.
  const range = clicksRange(since, today);
  const what = `clicks ${range.from} to ${range.to}`;
  const clicks: Partial<Record<System, ClicksAnswer>> = {};
  for (const system of SYSTEMS) {
    const answer = await ask(system, what, () => getClicks({ ...site(system), ...range }));
    if (!answer) continue;
    clicks[system] = answered(system, what, scrub.value(answer));
    for (const name of unknownSectors(answer.rows.map((r) => r.sector))) differences.push(unknown(system, what, name));
    const sum = (key: 'clicks' | 'bots') => answer.rows.reduce((total, r) => total + r[key], 0);
    notes.push(`${system} ${what}: ${sum('clicks')} by visitors and ${sum('bots')} by bots on ${new Set(answer.rows.map((r) => r.id)).size} tenders (each system counts only its own)`);
    // The archive link's clicks (EXT-05, ADR-065): TenderShare still reads an answer without them, the check does not.
    if (answer.archives === null) {
      differences.push(`${system} ${what}: "archives" is missing in "data" (ADR-065)`);
    } else {
      const of = (key: 'clicks' | 'bots') => answer.archives!.reduce((total, r) => total + r[key], 0);
      notes.push(`${system} ${what}: ${of('clicks')} by visitors and ${of('bots')} by bots on the archive links of ${new Set(answer.archives.map((r) => r.date)).size} days`);
    }
  }
  if (clicks.legacy && clicks.new) {
    const sectors = new Map(clicks.legacy.rows.map((r) => [r.id, r.sector]));
    const differs = new Set<number>();
    for (const row of clicks.new.rows) {
      if (!sectors.has(row.id) || differs.has(row.id)) continue;
      const legacy = sectors.get(row.id) ?? null;
      // A sector under its current or its corrected name is the same sector (CNT-12).
      const [old, now] = [sectorKey(legacy) ?? legacy, sectorKey(row.sector) ?? row.sector];
      if (old === now) continue;
      differs.add(row.id);
      // The import's two sector moves (ADR-011); a click row has no category, so the sectors alone are matched.
      if (now === COMPUTERS && (old === BOOKS || old === null)) {
        allowed.push(`${what}: tender ${row.id}'s sector, ${JSON.stringify(legacy)} on legacy and "${COMPUTERS}" on new (ADR-011)`);
      } else {
        differences.push(`${what}: tender ${row.id}'s "sector" is ${JSON.stringify(legacy)} on legacy and ${JSON.stringify(row.sector)} on new`);
      }
    }
  }

  // Each system's own pages: its links opened on CHECK_<SYSTEM>_SITE_URL when set, since both systems send the
  // same production address for a tender (RV15-03).
  const onSite = (system: System, link: string) => {
    const base = config[system].site;
    if (base === null) return link;
    const url = new URL(link);
    return `${base}${url.pathname}${url.search}`;
  };
  const shared = (['free', 'paid'] as const)
    .map((access) => tenders[access])
    .map((both) => both?.legacy?.tenders.find((t) => both.new?.tenders.some((n) => n.id === t.id)))
    .find((t) => t !== undefined);
  if (!shared) {
    unchecked.push('no tender was sent by both systems, so no tender link was opened');
  } else {
    const links = SYSTEMS.map((system) => {
      const all = [...(tenders.free?.[system]?.tenders ?? []), ...(tenders.paid?.[system]?.tenders ?? [])];
      const own = all.find((t) => t.id === shared.id)!;
      return { system, tender: own, url: onSite(system, own.public_url) };
    });
    if (links[0]!.url === links[1]!.url) {
      unchecked.push(`both systems' links to tender ${shared.id} open the same address (${links[0]!.url}), so the new system's page was not seen: set CHECK_NEW_SITE_URL`);
    }
    for (const { system, tender, url } of links) {
      const seen = await openPage(url, { id: tender.id, title: tender.title }, fetchFn, timeoutMs);
      if (!seen.ok) differences.push(`${system} tender ${tender.id}: its link ${url} ${seen.problem}`);
      else notes.push(`${system} tender ${tender.id}: its link ${url} ${seen.note}`);
    }
  }
  for (const { date, both } of archives) {
    for (const system of SYSTEMS) {
      const archive = both[system]?.archive;
      if (!archive) continue;
      const url = onSite(system, archive.public_url);
      const seen = await openPage(url, { date }, fetchFn, timeoutMs);
      if (!seen.ok) differences.push(`${system} archive ${date}: its link ${url} ${seen.problem}`);
      else notes.push(`${system} archive ${date}: its link ${url} ${seen.note}`);
    }
  }

  const clean = (lines: string[]) => lines.map(scrub.text);
  return {
    ok: differences.length === 0 && unchecked.length === 0,
    differences: clean(differences),
    allowed: clean(allowed),
    unchecked: clean(unchecked),
    notes: clean(notes),
  };
}

type Seen = { ok: true; note: string } | { ok: false; problem: string };
const MAX_REDIRECTS = 10;

/**
 * Opens a page as a visitor would, following each redirect by hand to see every address it passes:
 * - a tender's: the last address has the tender's id as a path part (the old site's short link sends a missing
 *   tender back to the home page) and its title is in the page's <title> or an <h1>, not just anywhere (RV15-02).
 *   The old site's tender page asks a visitor to log in: a redirect through that tender's page to /login on the same
 *   site is that page as a visitor sees it (ADR-021);
 * - an archive's: an HTML page at the same path, not sent elsewhere (a login or home page); its short link `/s/a/<date>`
 *   (EXT-05, ADR-065) is sent on to a day's archive page: `…/archive/<slug>` (the old site), or
 *   `…/archive/<yyyy>/<mm>/<dd>` of that date (the new one), not the archive list.
 */
async function openPage(url: string, page: { id: number; title: string } | { date: string }, fetchFn: FetchFn, timeoutMs: number): Promise<Seen> {
  const hops = [url];
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  for (;;) {
    try {
      response = await fetchFn(hops.at(-1)!, { method: 'GET', headers: { Accept: 'text/html' }, redirect: 'manual', signal });
    } catch (err) {
      return { ok: false, problem: `does not open: ${describe(err)}` };
    }
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (location === null) break;
    response.body?.cancel().catch(() => {});
    if (hops.length > MAX_REDIRECTS) return { ok: false, problem: `is sent on more than ${MAX_REDIRECTS} times` };
    hops.push(new URL(location, hops.at(-1)).href);
  }
  const landed = hops.at(-1)!;
  const done = (problem: string | null, note = 'opens its page'): Seen => {
    response.body?.cancel().catch(() => {});
    return problem === null ? { ok: true, note } : { ok: false, problem };
  };
  if (response.status !== 200) return done(`answers ${response.status}`);
  if (!(response.headers.get('content-type') ?? '').includes('text/html')) return done('is not an HTML page');
  const end = new URL(landed);
  if ('date' in page) {
    const asked = new URL(url).pathname;
    // The short link always sends on: a page answered at /s/a/<date> itself is not the day's archive (RV71-01).
    if (asked.replace(/\/$/, '').endsWith(`/s/a/${page.date}`)) {
      if (isDayPage(end.pathname, page.date)) return done(null, `opens the day's archive page ${landed}`);
      return done(end.pathname === asked ? "is not sent on to the day's archive page" : `is sent on to ${landed}`);
    }
    if (end.pathname === asked) return done(null);
    return done(`is sent on to ${landed}`);
  }
  const tender = page;
  const isTenderPage = (address: string) => new URL(address).pathname.split('/').includes(String(tender.id));
  if (!isTenderPage(landed)) {
    // Through the tender's own page (not just the short link asked), then to the same site's login page.
    const page = hops.slice(1, -1).find((hop) => isTenderPage(hop) && new URL(hop).origin === end.origin);
    if (page && end.pathname === '/login') return done(null, `opens the tender's page ${page}, which asks a visitor to log in (ADR-021)`);
    return done(`ends at ${landed}, not a page of tender ${tender.id}`);
  }
  const text = await response.text().catch(() => '');
  const headings = [...text.matchAll(/<(title|h1)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => decode(m[2]!.replace(/<[^>]+>/g, ' ')));
  return headings.some((h) => h.includes(tender.title)) ? { ok: true, note: "opens the tender's page" } : { ok: false, problem: "has the tender's title in neither its <title> nor an <h1>" };
}

/** A day's archive page: `archive` then one slug (not a number), or then the date's year, month and day (EXT-05, RV71-01) */
function isDayPage(pathname: string, date: string): boolean {
  const parts = pathname.split('/').filter((p) => p !== '');
  if (!parts.includes('archive')) return false;
  const rest = parts.slice(parts.lastIndexOf('archive') + 1);
  if (rest.length === 3 && rest.every((p) => /^\d+$/.test(p))) return rest.join('-') === date;
  return rest.length === 1 && !/^\d+$/.test(rest[0]!);
}

/** HTML text as read: the common entities decoded, spaces collapsed */
function decode(html: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return html
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all, code: string) =>
      code[0] === '#' ? String.fromCodePoint(Number(code[1]?.toLowerCase() === 'x' ? `0${code.slice(1)}` : code.slice(1))) : (named[code.toLowerCase()] ?? all),
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Hides both systems' secrets, written plain or as JSON writes them, from texts and from answers. */
function scrubber(secrets: string[]) {
  const forms = [...new Set(secrets.filter((s) => s !== '').flatMap((s) => [s, JSON.stringify(s).slice(1, -1)]))]
    // The longest first, so a secret inside another is not half replaced.
    .sort((a, b) => b.length - a.length);
  const text = (value: string) => forms.reduce((out, form) => out.split(form).join('[the secret]'), value);
  return {
    text,
    value: <T>(value: T): T => JSON.parse(forms.reduce((out, form) => out.split(JSON.stringify(form).slice(1, -1)).join('[the secret]'), JSON.stringify(value))) as T,
  };
}

/** An error as the report shows it, with its cause */
/** A sector neither name of which the program knows: its posts would lose their sector wording and images (CNT-12) */
function unknown(system: System, what: string, name: string): string {
  return `${system} ${what}: sector "${name}" is not one the program knows (under its current or its corrected name), so its posts get no "who is it for" line, no sector hashtag and the general images (CNT-12)`;
}

function describe(err: unknown): string {
  const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
  return (err instanceof Error ? err.message : String(err)) + cause;
}

/** The report as printed */
export function formatReport(report: CheckReport, asked: { since: string; dates: string[]; clicks: { from: string; to: string }; config: CheckConfig }): string {
  const section = (title: string, lines: string[]) => (lines.length === 0 ? [] : ['', `${title} (${lines.length}):`, ...lines.map((l) => `- ${l}`)]);
  const verdict = report.ok
    ? 'The two systems answer the same.'
    : report.differences.length > 0
      ? `The two systems differ: ${report.differences.length} differences.`
      : `Not everything could be checked: ${report.unchecked.length} left.`;
  return [
    `Contract check: legacy ${asked.config.legacy.url}, new ${asked.config.new.url}`,
    `Asked: tenders since ${asked.since} (free and paid, limit ${CHECK_LIMIT}); archive ${asked.dates.join(', ')}; clicks ${asked.clicks.from} to ${asked.clicks.to}`,
    ...section('Differences', report.differences),
    ...section('Not checked', report.unchecked),
    ...section('Allowed by ADR-011', report.allowed),
    ...section('Seen', report.notes),
    '',
    verdict,
  ].join('\n');
}
