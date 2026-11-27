import { inCairo } from '../dates.ts';
import type { Money, Tender } from './tender.ts';

export interface TendersAnswer {
  tenders: Tender[];
  meta: { system: 'legacy' | 'new'; generated_at: string };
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

/** The answer breaks the contract; `problems` lists each break, at most 20. */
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
 * Checks `GET /api/social/tenders`'s answer against docs/specs/api-contract.md and returns it typed. Any break refuses
 * the whole answer, so nothing of a wrong answer is ever stored. Values from the answer are quoted short, never whole.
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

  const seen = new Set<number>();
  let newer: { at: string; published_on: string } | undefined;
  for (const [i, item] of (Array.isArray(data) ? data : []).entries()) {
    const at = isObject(item) && isId(item.id) ? `tender ${item.id}` : `tender at place ${i + 1}`;
    if (!isObject(item)) {
      problem(`${at} is not an object`);
      continue;
    }
    checkTender(item, rules, (text) => problem(`${at}: ${text}`));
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
  return { tenders: data as Tender[], meta: meta as TendersAnswer['meta'] };
}

function checkTender(t: Record<string, unknown>, rules: AnswerRules, problem: (text: string) => void): void {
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
  if (t.access !== rules.access) problem(`"access" is ${shown(t.access)}, not "${rules.access}"`);
  if (rules.access === 'paid') {
    // Any value here means the site is leaking a hidden field.
    for (const key of PAID_HIDDEN) {
      if (t[key] !== null) problem(`"${key}" must be null for a paid tender`);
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
