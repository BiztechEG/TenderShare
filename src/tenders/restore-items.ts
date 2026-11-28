import type { RestoreItem } from '../engine/board/page.ts';
import { ARCHIVE_ITEM } from './archive-post.ts';
import { TENDER_ITEM } from './day-posts.ts';

/** Arabic-Indic and Persian digits as ASCII ones, so "٩٠١" is tender 901 (RV26-04) */
export function asciiDigits(text: string): string {
  return text.trim().replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

/** A tender's ID as posts store it: a whole number above 0, as the API contract takes it (RV27-03), or null */
export function tenderId(text: string): string | null {
  const id = asciiDigits(text);
  return /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)) ? id : null;
}

/** An archive post's day as posts store it: YYYY-MM-DD and a real date, or null */
export function archiveDay(text: string): string | null {
  const day = asciiDigits(text);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null;
}

/**
 * What a post recorded on the board's restore page can be built on (ENV-06): tenders, by their IDs, or the day's
 * archive (CNT-08), by its day, so neither is selected or made again (CNT-01, RV26-03).
 */
export const RESTORE_ITEMS: readonly RestoreItem[] = [
  { kind: TENDER_ITEM, label: 'مناقصات', field: 'أرقام المناقصات', parse: tenderId },
  { kind: ARCHIVE_ITEM, label: 'أرشيف يوم', field: 'يوم الأرشيف (زي 2026-11-28)', parse: archiveDay },
];
