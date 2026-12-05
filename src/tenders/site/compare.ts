// The comparison behind `npm run contract:check` (SRC-03): the two systems' answers to the same question, field by
// field. Every difference fails except the two the new site's import is allowed (ADR-011), recognised from the
// answers themselves.
import { sectorKey } from '../content/sector-names.ts';
import type { Archive } from './contract.ts';
import type { Tender } from './tender.ts';

export const COPIER = 'توريد وصيانة ماكينات تصوير';
/** Sector names as the program keys them; a sector sent with its former name matches too (CNT-12) */
export const BOOKS = 'كتب وأدوات مكتبية';
export const COMPUTERS = 'أجهزة حاسب وبرمجيات';
export const UNCATEGORIZED = 'غير مصنف';
/** The last day a tender the allowances cover was added (ADR-011); later archives match exactly */
export const LAST_AFFECTED_DAY = '2026-10-16';

export interface Comparison {
  /** Each one fails the check */
  differences: string[];
  /** Differences ADR-011 accepts, listed for the reader */
  allowed: string[];
}

const FIELDS = [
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

/** Compares the tenders both systems sent for one `access`: the same tenders, in the same order, field by field. */
export function compareTenders(access: Tender['access'], legacy: Tender[], next: Tender[]): Comparison {
  const differences: string[] = [];
  const allowed: string[] = [];
  const label = `${access} tenders`;
  const legacyIds = legacy.map((t) => t.id);
  const nextIds = next.map((t) => t.id);
  const onlyLegacy = legacyIds.filter((id) => !nextIds.includes(id));
  const onlyNew = nextIds.filter((id) => !legacyIds.includes(id));
  if (onlyLegacy.length > 0) differences.push(`${label}: only the legacy system sent ${onlyLegacy.join(', ')}`);
  if (onlyNew.length > 0) differences.push(`${label}: only the new system sent ${onlyNew.join(', ')}`);
  const bothLegacy = legacyIds.filter((id) => nextIds.includes(id));
  const bothNew = nextIds.filter((id) => legacyIds.includes(id));
  if (bothLegacy.join() !== bothNew.join()) differences.push(`${label}: the same tenders in another order (legacy ${bothLegacy.join(', ')}; new ${bothNew.join(', ')})`);

  for (const old of legacy) {
    const now = next.find((t) => t.id === old.id);
    if (!now) continue;
    const differ = FIELDS.filter((key) => !same(old[key], now[key]));
    if (differ.length === 0) continue;
    const at = `${label}: tender ${old.id}`;
    const allowance = importAllowance(old, now, differ);
    if (allowance) {
      allowed.push(`${at}: ${allowance}`);
      continue;
    }
    for (const key of differ) differences.push(`${at}: "${key}" is ${show(old[key])} on legacy, ${show(now[key])} on new`);
  }
  return { differences, allowed };
}

/** The two tender differences ADR-011 accepts, exactly; null for anything else. */
function importAllowance(old: Tender, now: Tender, differ: string[]): string | null {
  if (differ.length === 1 && differ[0] === 'sector' && old.category === COPIER && now.category === COPIER && sectorKey(old.sector) === BOOKS && sectorKey(now.sector) === COMPUTERS) {
    return `the copier category's sector, "${BOOKS}" on legacy and "${COMPUTERS}" on new (ADR-011)`;
  }
  const pair = differ.length === 2 && differ.includes('category') && differ.includes('sector');
  if (pair && old.category === null && old.sector === null && now.category === UNCATEGORIZED && sectorKey(now.sector) === COMPUTERS) {
    return `no category on legacy, "${UNCATEGORIZED}" under "${COMPUTERS}" on new (ADR-011)`;
  }
  return null;
}

/**
 * Compares a day's archive on both systems; `null` is no archive yet (404). `public_url` is each system's own page and
 * is not compared here (it is opened instead). Up to LAST_AFFECTED_DAY the sector counts, and the number of sectors by
 * one when the lists allow it, may move as ADR-011 allows.
 */
export function compareArchives(date: string, legacy: Archive | null, next: Archive | null): Comparison {
  const differences: string[] = [];
  const allowed: string[] = [];
  const at = `archive ${date}`;
  if (legacy === null || next === null) {
    if (legacy !== next) differences.push(`${at}: only the ${legacy ? 'legacy' : 'new'} system has it (the other answered 404)`);
    return { differences, allowed };
  }
  if (legacy.tender_count !== next.tender_count) {
    differences.push(`${at}: "tender_count" is ${legacy.tender_count} on legacy, ${next.tender_count} on new`);
  }
  const sectorGap = next.sector_count - legacy.sector_count;
  if (sectorGap !== 0) {
    const text = `${at}: "sector_count" is ${legacy.sector_count} on legacy, ${next.sector_count} on new`;
    if (date <= LAST_AFFECTED_DAY && sectorCountMayMove(sectorGap, legacy.sectors, next.sectors)) allowed.push(`${text} (ADR-011, up to ${LAST_AFFECTED_DAY})`);
    else differences.push(text);
  }
  const listed = (sectors: Archive['sectors']) => sectors.map((s) => `${s.name} ${s.count}`).join(', ');
  if (date > LAST_AFFECTED_DAY) {
    if (listed(legacy.sectors) !== listed(next.sectors)) {
      differences.push(`${at}: "sectors" differ (legacy: ${listed(legacy.sectors)}; new: ${listed(next.sectors)})`);
    }
    return { differences, allowed };
  }

  const moved: string[] = [];
  const count = (sectors: Archive['sectors'], name: string) => sectors.find((s) => s.name === name)?.count;
  const fifth = (sectors: Archive['sectors']) => (sectors.length === 5 ? sectors[4]!.count : undefined);
  for (const name of new Set([...legacy.sectors, ...next.sectors].map((s) => s.name))) {
    const old = count(legacy.sectors, name);
    const now = count(next.sectors, name);
    if (old !== undefined && now !== undefined) {
      if (old === now) continue;
      if ((sectorKey(name) === BOOKS && now < old) || (sectorKey(name) === COMPUTERS && now > old)) moved.push(`"${name}" ${old} on legacy, ${now} on new`);
      else differences.push(`${at}: sector "${name}" counts ${old} on legacy, ${now} on new`);
      continue;
    }
    // Listed by one system only: the other lists its five biggest, so it may have dropped out of them, never by more
    // than the other's fifth. A system that lists fewer than five lists every sector it has.
    const [where, value, other] = old !== undefined ? (['legacy', old, next.sectors] as const) : (['new', now!, legacy.sectors] as const);
    const mayVanish = (sectorKey(name) === BOOKS && where === 'legacy') || (sectorKey(name) === COMPUTERS && where === 'new');
    const limit = fifth(other);
    // A list of five bounds every sector missing from it by its fifth; a shorter list allows only the two moves (RV15-04).
    if (limit !== undefined ? value <= limit : mayVanish) moved.push(`"${name}" ${value} listed on ${where} only`);
    else differences.push(`${at}: sector "${name}" (${value}) is listed on ${where} only${limit === undefined ? '' : `, more than the other's fifth (${limit})`}`);
  }
  if (moved.length > 0) allowed.push(`${at}: ${moved.join('; ')} (ADR-011, up to ${LAST_AFFECTED_DAY})`);
  return { differences, allowed };
}

/**
 * Whether ADR-011's moves explain one sector fewer or more on the new system, as far as the two lists show (RV69-01):
 * one fewer is office supplies emptied into computers, so the new system no longer lists it, and the legacy one has it
 * and the new one has computers; one more is computers appearing on the new system, so the legacy one does not list it
 * and the new one has it. A system that lists fewer than five lists every sector it has.
 */
function sectorCountMayMove(gap: number, legacy: Archive['sectors'], next: Archive['sectors']): boolean {
  const lists = (sectors: Archive['sectors'], name: string) => sectors.some((s) => sectorKey(s.name) === name);
  const mayHave = (sectors: Archive['sectors'], name: string) => sectors.length === 5 || lists(sectors, name);
  if (gap === -1) return !lists(next, BOOKS) && mayHave(legacy, BOOKS) && mayHave(next, COMPUTERS);
  if (gap === 1) return !lists(legacy, COMPUTERS) && mayHave(next, COMPUTERS);
  return false;
}

/** Equal values; an amount's keys may come in any order. */
function same(a: unknown, b: unknown): boolean {
  const sorted = (v: unknown) => (v !== null && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v);
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

/** A value as the report shows it: short as it is, a long text by its length and start. */
function show(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length <= 80 ? text : `${text.slice(0, 60)}…" (${text.length} characters)`;
}
