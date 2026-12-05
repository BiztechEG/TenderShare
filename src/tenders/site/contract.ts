import { inCairo } from '../dates.ts';
import type { Money, Tender } from './tender.ts';

export interface TendersAnswer {
  /** The tenders that meet the contract, in the answer's order */
  tenders: Tender[];
  meta: { system: 'legacy' | 'new'; generated_at: string };
  /** The tenders left out for their own problems (ADR-020), in the answer's order */
  leftOut: LeftOut[];
}

/** A tender left out, named by its id (or its place when the id is wrong), with what is wrong */
export interface LeftOut {
  at: string;
  problems: string[];
}

export interface AnswerRules {
  access: Tender['access'];
  /** The `since` asked for, YYYY-MM-DD */
  since: string;
  /** Today in Cairo, YYYY-MM-DD */
  today: string;
  /** The `limit` asked for */
  limit: number;
}

/** The answer as a whole breaks the contract, or shows a leak (ADR-020); `problems` lists each break, at most 20. */
export class ContractError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`The site's answer breaks the contract: ${problems.join('; ')}`);
    this.name = 'ContractError';
    this.problems = problems;
  }
}

const KEYS = [
  'id',
  'title',
  'details',
  'type',
  'category',
  'sector',
  'entity',
  'city',
  'deposit',
  'document_price',
  'published_on',
  'deadline',
  'public_url',
  'access',
] as const satisfies readonly (keyof Tender)[];
/** One-line fields that may be unknown; `title` is one-line too but always known */
const OPTIONAL_LINES = ['type', 'category', 'sector', 'entity', 'city'] as const;
/** The site empties these for a paid tender (ADR-007) */
export const PAID_HIDDEN = ['details', 'entity', 'deposit', 'document_price'] as const;
const MAX_PROBLEMS = 20;

/**
 * Checks `GET /api/social/tenders`'s answer against docs/specs/api-contract.md and returns it typed (ADR-020):
 * - a tender with a problem of its own is left out and listed in `leftOut`; nothing of it is cleaned up or kept;
 * - a break of the answer's shape (its keys, `meta`, the limit, the order, a tender listed twice) or any sign of a leak
 *   (`access` not the one asked, a paid tender's hidden field filled) throws ContractError: nothing is kept.
 * Values from the answer are quoted short, never whole.
 */
export function readTendersAnswer(body: unknown, rules: AnswerRules): TendersAnswer {
  const problems: string[] = [];
  const problem = (text: string) => {
    if (problems.length < MAX_PROBLEMS) problems.push(text);
  };

  if (!isObject(body)) throw new ContractError(['the answer is not a JSON object']);
  exactKeys(body, ['data', 'meta'], 'the answer', problem);
  const { data, meta } = body;
  if (!Array.isArray(data)) problem('"data" is not a list');
  else if (data.length > rules.limit) problem(`"data" has ${data.length} tenders, more than the limit of ${rules.limit}`);
  checkMeta(meta, problem);

  const tenders: Tender[] = [];
  const leftOut: LeftOut[] = [];
  const seen = new Set<number>();
  let newer: { at: string; published_on: string } | undefined;
  for (const [i, item] of (Array.isArray(data) ? data : []).entries()) {
    const at = isObject(item) && isId(item.id) ? `tender ${item.id}` : `tender at place ${i + 1}`;
    if (!isObject(item)) {
      leftOut.push({ at, problems: ['it is not an object'] });
      continue;
    }
    const own: string[] = [];
    checkTender(item, rules, (text) => own.push(text), (text) => problem(`${at}: ${text}`));
    if (own.length > 0) leftOut.push({ at, problems: own });
    else tenders.push(item as unknown as Tender);
    if (isId(item.id)) {
      if (seen.has(item.id)) problem(`${at} is listed twice`);
      seen.add(item.id);
    }
    // A free answer is newest first; a paid one is ordered by a deposit the site does not send.
    if (rules.access === 'free' && isDate(item.published_on)) {
      if (newer && item.published_on > newer.published_on) {
        problem(`the tenders are not newest first: ${at} (${item.published_on}) comes after ${newer.at} (${newer.published_on})`);
      }
      newer = { at, published_on: item.published_on };
    }
  }

  if (problems.length > 0) throw new ContractError(problems);
  return { tenders, meta: meta as TendersAnswer['meta'], leftOut };
}

/** A day's archive (`GET /api/social/archive`, ADR-008) */
export interface Archive {
  date: string;
  tender_count: number;
  /** The five biggest sectors at most, biggest first */
  sectors: { name: string; count: number }[];
  /** How many sectors have at least one of the day's tenders, counted like `sectors` (SRC-09) */
  sector_count: number;
  public_url: string;
}

export interface ArchiveAnswer {
  archive: Archive;
  meta: TendersAnswer['meta'];
}

/** Checks `GET /api/social/archive`'s answer for `date` against docs/specs/api-contract.md; throws ContractError. */
export function readArchiveAnswer(body: unknown, date: string): ArchiveAnswer {
  const problems: string[] = [];
  const problem = (text: string) => {
    if (problems.length < MAX_PROBLEMS) problems.push(text);
  };
  if (!isObject(body)) throw new ContractError(['the answer is not a JSON object']);
  exactKeys(body, ['data', 'meta'], 'the answer', problem);
  checkMeta(body.meta, problem);
  const data = body.data;
  if (!isObject(data)) {
    problem('"data" is not an object');
  } else {
    exactKeys(data, ['date', 'tender_count', 'sectors', 'sector_count', 'public_url'], '"data"', problem);
    if (data.date !== date) problem(`"date" is ${shown(data.date)}, not the day asked (${date})`);
    const total = data.tender_count;
    if (!Number.isInteger(total) || (total as number) < 0) problem('"tender_count" is not a whole number of 0 or more');
    let sum = 0;
    if (!Array.isArray(data.sectors)) {
      problem('"sectors" is not a list');
    } else {
      if (data.sectors.length > 5) problem(`"sectors" lists ${data.sectors.length}, more than 5`);
      let before: { name: string; count: number } | undefined;
      const names = new Set<string>();
      for (const [i, s] of data.sectors.entries()) {
        const at = `sector at place ${i + 1}`;
        if (!isObject(s) || Object.keys(s).length !== 2 || !isText(s.name) || !Number.isInteger(s.count) || (s.count as number) < 1) {
          problem(`${at} is not {name, count above 0}`);
          continue;
        }
        const sector = { name: s.name, count: s.count as number };
        if (/\s{2,}|[^\S ]/.test(sector.name)) problem(`${at} has repeated spaces or a line break in its name`);
        if (names.has(sector.name)) problem(`${at} lists ${shown(sector.name)} again`);
        names.add(sector.name);
        // Biggest first; a tie in code point order of the name.
        if (before && (sector.count > before.count || (sector.count === before.count && !(before.name < sector.name)))) {
          problem(`${at} is out of order: biggest first, a tie by name`);
        }
        sum += sector.count;
        before = sector;
      }
      if (Number.isInteger(total) && sum > (total as number)) problem(`the sectors count ${sum} tenders, more than "tender_count" (${total})`);
    }
    // Every sector counted has a tender, so the ones not listed need one each beyond the listed ones' (RV69-02), and a
    // list shorter than five is every sector there is (SRC-09).
    const many = data.sector_count;
    if (!Number.isInteger(many) || (many as number) < 0) {
      problem('"sector_count" is not a whole number of 0 or more');
    } else if (Array.isArray(data.sectors)) {
      const listed = data.sectors.length;
      if ((many as number) < listed) problem(`"sector_count" is ${many}, fewer than the ${listed} sectors listed`);
      else if (listed < 5 && many !== listed) problem(`"sector_count" is ${many}, but "sectors" lists all ${listed} there are`);
      const unlisted = (many as number) - listed;
      if (Number.isInteger(total) && unlisted > 0 && sum + unlisted > (total as number)) {
        problem(`"sector_count" is ${many}: its ${unlisted} sectors not listed need a tender each, but the listed ones leave ${Math.max(0, (total as number) - sum)} of "tender_count" (${total})`);
      }
    }
    if (!isHttpUrlText(data.public_url)) problem('"public_url" is not an http(s) address');
  }
  if (problems.length > 0) throw new ContractError(problems);
  return { archive: data as unknown as Archive, meta: body.meta as TendersAnswer['meta'] };
}

/** The platforms a post link names in `s` (ADR-036), the only ones the sites record */
export const CLICK_PLATFORMS = ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const;

/** One tender's clicks on one platform with one access, over the range asked (`GET /api/social/clicks`, ADR-063) */
export interface ClickRow {
  id: number;
  /** The tender's sector now; null when it has none or is gone */
  sector: string | null;
  platform: (typeof CLICK_PLATFORMS)[number];
  /** As recorded at the click */
  access: Tender['access'];
  /** The visitors' clicks */
  clicks: number;
  /** The link-preview bots' and crawlers' opens */
  bots: number;
}

/** One archive day's clicks on one platform (`archives`, EXT-05, ADR-065): its post's short link `/s/a/<date>` */
export interface ArchiveClickRow {
  /** The archive's day, YYYY-MM-DD */
  date: string;
  platform: (typeof CLICK_PLATFORMS)[number];
  clicks: number;
  bots: number;
}

export interface ClicksAnswer {
  rows: ClickRow[];
  /** The archive post's clicks; null when the site does not send them yet (ADR-065: a site not updated is still read) */
  archives: ArchiveClickRow[] | null;
  meta: TendersAnswer['meta'];
}

/**
 * Checks `GET /api/social/clicks`'s answer for `from` to `to` against docs/specs/api-contract.md (ADR-063); throws
 * ContractError. Every row must be whole: a count is a report's number, so nothing is left out quietly.
 */
export function readClicksAnswer(body: unknown, range: { from: string; to: string }): ClicksAnswer {
  const problems: string[] = [];
  const problem = (text: string) => {
    if (problems.length < MAX_PROBLEMS) problems.push(text);
  };
  if (!isObject(body)) throw new ContractError(['the answer is not a JSON object']);
  exactKeys(body, ['data', 'meta'], 'the answer', problem);
  checkMeta(body.meta, problem);
  const data = body.data;
  const rows: ClickRow[] = [];
  let archives: ArchiveClickRow[] | null = null;
  if (!isObject(data)) {
    problem('"data" is not an object');
  } else {
    exactKeys(data, 'archives' in data ? ['from', 'to', 'tenders', 'archives'] : ['from', 'to', 'tenders'], '"data"', problem);
    if (data.from !== range.from) problem(`"from" is ${shown(data.from)}, not the day asked (${range.from})`);
    if (data.to !== range.to) problem(`"to" is ${shown(data.to)}, not the day asked (${range.to})`);
    if (!Array.isArray(data.tenders)) problem('"tenders" is not a list');
    let before: ClickRow | undefined;
    for (const [i, row] of (Array.isArray(data.tenders) ? data.tenders : []).entries()) {
      const at = isObject(row) && isId(row.id) ? `row of tender ${row.id} at place ${i + 1}` : `row at place ${i + 1}`;
      if (!isObject(row)) {
        problem(`${at} is not an object`);
        continue;
      }
      const own = problems.length;
      exactKeys(row, ['id', 'sector', 'platform', 'access', 'clicks', 'bots'], at, problem);
      if (!isId(row.id)) problem(`${at}: "id" is not a whole number above 0`);
      checkLine(row.sector, 'sector', true, (text) => problem(`${at}: ${text}`));
      if (!CLICK_PLATFORMS.includes(row.platform as ClickRow['platform'])) problem(`${at}: "platform" is ${shown(row.platform)}, not one of ${CLICK_PLATFORMS.join(', ')}`);
      if (row.access !== 'free' && row.access !== 'paid') problem(`${at}: "access" is ${shown(row.access)}, not "free" or "paid"`);
      for (const key of ['clicks', 'bots'] as const) {
        if (!Number.isInteger(row[key]) || (row[key] as number) < 0) problem(`${at}: "${key}" is not a whole number of 0 or more`);
      }
      if (problems.length > own) continue;
      const clicks = row as unknown as ClickRow;
      if (clicks.clicks + clicks.bots === 0) problem(`${at} counts no click`);
      // By id, then platform, then access, each once.
      if (before && !(sortKey(before) < sortKey(clicks))) problem(`${at} is out of order or listed twice: by id, then platform, then access`);
      // A tender has one sector now, so all its rows (next to each other by the order) carry it (RV68-01).
      if (before?.id === clicks.id && before.sector !== clicks.sector) {
        problem(`${at}: "sector" is ${JSON.stringify(clicks.sector)}, not ${JSON.stringify(before.sector)} as in its row before`);
      }
      before = clicks;
      rows.push(clicks);
    }
    if ('archives' in data) archives = readArchiveClicks(data.archives, problem);
  }
  if (problems.length > 0) throw new ContractError(problems);
  return { rows, archives, meta: body.meta as TendersAnswer['meta'] };
}

/** `archives` (EXT-05, ADR-065): whole rows, by date then platform, each pair once */
function readArchiveClicks(list: unknown, problem: (text: string) => void): ArchiveClickRow[] {
  const rows: ArchiveClickRow[] = [];
  if (!Array.isArray(list)) {
    problem('"archives" is not a list');
    return rows;
  }
  let before: ArchiveClickRow | undefined;
  let found = 0;
  const own = (text: string) => {
    found += 1;
    problem(text);
  };
  for (const [i, row] of list.entries()) {
    const at = isObject(row) && isDate(row.date) ? `archive row of ${row.date} at place ${i + 1}` : `archive row at place ${i + 1}`;
    if (!isObject(row)) {
      problem(`${at} is not an object`);
      continue;
    }
    found = 0;
    exactKeys(row, ['date', 'platform', 'clicks', 'bots'], at, own);
    if (!isDate(row.date)) own(`${at}: "date" is not a YYYY-MM-DD date`);
    if (!CLICK_PLATFORMS.includes(row.platform as ArchiveClickRow['platform'])) own(`${at}: "platform" is ${shown(row.platform)}, not one of ${CLICK_PLATFORMS.join(', ')}`);
    for (const key of ['clicks', 'bots'] as const) {
      if (!Number.isInteger(row[key]) || (row[key] as number) < 0) own(`${at}: "${key}" is not a whole number of 0 or more`);
    }
    if (found > 0) continue;
    const clicks = row as unknown as ArchiveClickRow;
    if (clicks.clicks + clicks.bots === 0) problem(`${at} counts no click`);
    if (before && !(`${before.date} ${before.platform}` < `${clicks.date} ${clicks.platform}`)) problem(`${at} is out of order or listed twice: by date, then platform`);
    before = clicks;
    rows.push(clicks);
  }
  return rows;
}

/** A row's place in the answer's order, comparable as a text: the id padded, then platform and access */
function sortKey(row: ClickRow): string {
  return `${String(row.id).padStart(16, '0')} ${row.platform} ${row.access}`;
}

function isHttpUrlText(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
  } catch {
    return false;
  }
}

/** `problem` gets the tender's own problems, `leak` the signs that the site sends what it must not. */
function checkTender(t: Record<string, unknown>, rules: AnswerRules, problem: (text: string) => void, leak: (text: string) => void): void {
  exactKeys(t, KEYS, null, problem);

  if (!isId(t.id)) problem('"id" is not a whole number above 0');
  checkLine(t.title, 'title', false, problem);
  for (const key of OPTIONAL_LINES) if (key in t) checkLine(t[key], key, true, problem);
  if ('details' in t && t.details !== null) {
    if (!isText(t.details)) problem('"details" is neither null nor a text with letters');
    else if (/<\/?[a-z][^>]*>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(t.details)) problem('"details" has HTML');
  }
  checkMoney(t.deposit, 'deposit', problem);
  checkMoney(t.document_price, 'document_price', problem);

  if (!isDate(t.published_on)) problem('"published_on" is not a YYYY-MM-DD date');
  else if (t.published_on < rules.since || t.published_on > rules.today) {
    problem(`"published_on" ${t.published_on} is not from ${rules.since} to ${rules.today}`);
  }
  if (!isDate(t.deadline)) problem('"deadline" is not a YYYY-MM-DD date');
  else if (t.deadline < rules.today) problem(`"deadline" ${t.deadline} has passed`);

  if (!isTenderUrl(t.public_url, t.id)) problem(`"public_url" is not an http(s) address ending in /s/${isId(t.id) ? t.id : '{id}'}`);
  if (t.access !== rules.access) leak(`"access" is ${shown(t.access)}, not "${rules.access}"`);
  if (rules.access === 'paid') {
    // Any value here means the site is leaking a hidden field.
    for (const key of PAID_HIDDEN) {
      // A missing one is the tender's own problem (exactKeys), not a leak.
      if (key in t && t[key] !== null) leak(`"${key}" must be null for a paid tender`);
    }
  }
}

/** The contract's one-line fields: spaces inside are collapsed to one, none at the ends. */
function checkLine(value: unknown, key: string, optional: boolean, problem: (text: string) => void): void {
  if (optional && value === null) return;
  if (!isText(value)) problem(optional ? `"${key}" is neither null nor a text with letters` : `"${key}" is not a text with letters`);
  else if (/\s{2,}|[^\S ]/.test(value)) problem(`"${key}" has repeated spaces or a line break`);
}

function checkMoney(value: unknown, key: string, problem: (text: string) => void): void {
  if (value === null || value === undefined) return;
  const money = value as Partial<Money>;
  const ok =
    isObject(value) &&
    Object.keys(value).length === 2 &&
    typeof money.amount === 'number' &&
    Number.isFinite(money.amount) &&
    money.amount > 0 &&
    typeof money.currency === 'string' &&
    // Any one-line mark, "ج.م" or "$" alike
    /^\S+(?: \S+)*$/.test(money.currency);
  // The contract sends null, never 0, for an empty amount.
  if (!ok) problem(`"${key}" is neither null nor {amount above 0, currency}`);
}

function checkMeta(meta: unknown, problem: (text: string) => void): void {
  if (!isObject(meta)) return problem('"meta" is not an object');
  exactKeys(meta, ['system', 'generated_at'], '"meta"', problem);
  if (meta.system !== 'legacy' && meta.system !== 'new') problem(`"meta.system" is ${shown(meta.system)}, not "legacy" or "new"`);
  if (!isCairoTime(meta.generated_at)) problem('"meta.generated_at" is not an ISO 8601 time in Cairo');
}

/** Every key present and none other; `where` names the object, or null inside a tender (already labelled). */
function exactKeys(value: Record<string, unknown>, keys: readonly string[], where: string | null, problem: (text: string) => void): void {
  const of = where ? ` in ${where}` : '';
  for (const key of keys) if (!(key in value)) problem(`"${key}" is missing${of}`);
  for (const key of Object.keys(value)) if (!keys.includes(key)) problem(`${shown(key)} is not in the contract${of}`);
}

/** A time written in Cairo's own offset at that instant: +02:00 in winter, +03:00 in summer. */
function isCairoTime(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):\d{2}(?:\.\d+)?\+0[23]:00$/.exec(value);
  if (!m) return false;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return false;
  // An impossible day or hour, or the other season's offset, gives another Cairo time than the one written.
  const cairo = inCairo(instant);
  return cairo.day === m[1] && cairo.hour === Number(m[2]) && cairo.minute === Number(m[3]);
}

function isId(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A trimmed text with at least one letter or digit; the contract sends null, not "", for an unknown value. */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value === value.trim() && /[\p{L}\p{N}]/u.test(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  // 2026-02-30 is not a day: Date rolls it over to March or gives an invalid date.
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** The contract's link: http(s), its path ending in `/s/{id}` (the host is each system's own). */
function isTenderUrl(value: unknown, id: unknown): boolean {
  if (typeof value !== 'string' || !isId(id)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.pathname.endsWith(`/s/${id}`) && !url.search && !url.hash;
  } catch {
    return false;
  }
}

/**
 * A value from the answer as a problem quotes it: a short one as it is, a long one only by its length, so a problem
 * never repeats a long text, a secret included, even in part.
 */
function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length <= 18 ? text : `a value of ${text.length} characters`;
}
