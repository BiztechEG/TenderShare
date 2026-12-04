import { amount, ARCHIVE_SECTORS, longDate, opportunities, otherSectors } from '../content/caption.ts';
import type { Archive } from '../site/contract.ts';
import { type Design, templateFile } from './designs.ts';
import { brandSlots, escapeHtml, fillTemplate, pageClasses } from './feed.ts';

/**
 * What the day's list post shows (CNT-08, CNT-15): the count and the date from the archive endpoint, formatted as the
 * caption does, its top sectors by name, and how many of the sectors the endpoint sent are left out.
 */
export interface ArchiveText {
  date: string;
  count: string;
  /** "فرصة جديدة النهارده", agreeing with the count */
  label: string;
  /** The top sectors' names, biggest first */
  sectors: string[];
  /** "و2 قطاع تاني" or the like; null when no sector is left out */
  more: string | null;
  site: string;
}

export function archiveText(archive: Archive): ArchiveText {
  return {
    date: longDate(archive.date),
    count: amount(archive.tender_count),
    label: `${opportunities(archive.tender_count)} النهارده`,
    sectors: archive.sectors.slice(0, ARCHIVE_SECTORS).map((s) => s.name),
    more: otherSectors(archive.sectors.length - ARCHIVE_SECTORS),
    site: new URL(archive.public_url).host,
  };
}

/** The sectors after the top ones, as a count only: وقطاع تاني, وقطاعين كمان, و5 قطاعات تانية, و18 قطاع تاني */
/** The design's archive template filled for one day, ready to render with the feed's renderer (CNT-08) */
export function archiveHtml(archive: Archive, design: Design): string {
  return archiveTemplateHtml(false, archive, design);
}

/** The same design laid out tall for the archive's story (EXT-01), ready to render at STORY_SIZE */
export function archiveStoryHtml(archive: Archive, design: Design): string {
  return archiveTemplateHtml(true, archive, design);
}

function archiveTemplateHtml(story: boolean, archive: Archive, design: Design): string {
  const t = archiveText(archive);
  // A sector's name may be cut with "…" when no size shows it whole, so one name never costs the day's post (RV22-03).
  const chips = [...t.sectors.map((name) => `<span class="v cut">${escapeHtml(name)}</span>`), ...(t.more ? [`<span class="v more">${escapeHtml(t.more)}</span>`] : [])];
  const slots = { ...brandSlots(), classes: pageClasses(story), sectors: chips.length > 0 ? `<div class="secs">${chips.join('')}</div>` : '' };
  return fillTemplate(templateFile(design, 'archive'), slots, { date: t.date, count: t.count, label: t.label, site: t.site });
}
