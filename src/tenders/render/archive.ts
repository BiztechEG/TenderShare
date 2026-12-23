import { amount, ARCHIVE_SECTORS, archiveWhen, longDate, opportunities, otherSectors } from '../content/caption.ts';
import type { Archive } from '../site/contract.ts';
import { type Design, templateFile } from './designs.ts';
import { brandSlots, escapeHtml, fillTemplate, pageClasses } from './feed.ts';

/**
 * What the day's list post shows (CNT-08, CNT-15): the count and the date from the archive endpoint, formatted as the
 * caption does, its top sectors by name, and how many of the day's sectors are left out (`sector_count`, SRC-09).
 */
export interface ArchiveText {
  date: string;
  count: string;
  /** "فرصة جديدة النهارده", agreeing with the count; "فرصة جديدة يوم الخميس 26 نوفمبر" out after its day (APR-19) */
  label: string;
  /** The top sectors' names, biggest first */
  sectors: string[];
  /** "و2 قطاع تاني" or the like; null when no sector is left out */
  more: string | null;
  site: string;
}

/** `on`: the day the post goes out, as archiveWhen takes it */
export function archiveText(archive: Archive, on: string = archive.date): ArchiveText {
  return {
    date: longDate(archive.date),
    count: amount(archive.tender_count),
    label: `${opportunities(archive.tender_count)} ${archiveWhen(archive, on)}`,
    sectors: archive.sectors.slice(0, ARCHIVE_SECTORS).map((s) => s.name),
    more: otherSectors(archive.sector_count - Math.min(archive.sectors.length, ARCHIVE_SECTORS)),
    site: new URL(archive.public_url).host,
  };
}

/** The design's archive template filled for one day, ready to render with the feed's renderer (CNT-08) */
export function archiveHtml(archive: Archive, design: Design, on: string = archive.date): string {
  return archiveTemplateHtml(false, archive, design, on);
}

/** The same design laid out tall for the archive's story (EXT-01), ready to render at STORY_SIZE */
export function archiveStoryHtml(archive: Archive, design: Design, on: string = archive.date): string {
  return archiveTemplateHtml(true, archive, design, on);
}

function archiveTemplateHtml(story: boolean, archive: Archive, design: Design, on: string): string {
  const t = archiveText(archive, on);
  // A sector's name may be cut with "…" when no size shows it whole, so one name never costs the day's post (RV22-03).
  const chips = [...t.sectors.map((name) => `<span class="v cut">${escapeHtml(name)}</span>`), ...(t.more ? [`<span class="v more">${escapeHtml(t.more)}</span>`] : [])];
  const slots = { ...brandSlots(), classes: pageClasses(story), sectors: chips.length > 0 ? `<div class="secs">${chips.join('')}</div>` : '' };
  // Out after its day, its day goes to the next line whole, never split from its month (APR-19).
  const when = archiveWhen(archive, on);
  const label = t.label.replace(when, () => when.replaceAll(' ', '\u00A0'));
  return fillTemplate(templateFile(design, 'archive'), slots, { date: t.date, count: t.count, label, site: t.site });
}
