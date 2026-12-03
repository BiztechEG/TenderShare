import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { amount, ARCHIVE_SECTORS, longDate } from '../content/caption.ts';
import type { Archive } from '../site/contract.ts';
import { brandSlots, escapeHtml, fillTemplate, WHATSAPP_NUMBER } from './feed.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const ARCHIVE_TEMPLATE = path.join(ROOT, 'templates', 'archive.html');
/** The archive post's story, its design laid out tall (EXT-01, ADR-051) */
export const ARCHIVE_STORY_TEMPLATE = path.join(ROOT, 'templates', 'story-archive.html');

/** What the archive post shows, each number and the date from the archive endpoint, formatted as the caption does */
export interface ArchiveText {
  date: string;
  count: string;
  /** The top sectors, biggest first; `share` is the bar's length against the biggest, in percent */
  sectors: { name: string; count: string; share: number }[];
  site: string;
  whatsapp: string;
}

export function archiveText(archive: Archive): ArchiveText {
  const top = archive.sectors.slice(0, ARCHIVE_SECTORS);
  const biggest = top[0]?.count ?? 0;
  return {
    date: longDate(archive.date),
    count: amount(archive.tender_count),
    sectors: top.map((s) => ({ name: s.name, count: amount(s.count), share: biggest > 0 ? Math.round((s.count / biggest) * 100) : 0 })),
    site: new URL(archive.public_url).host,
    whatsapp: WHATSAPP_NUMBER,
  };
}

/** The archive template filled for one day, ready to render with the feed's renderer (CNT-08) */
export function archiveHtml(archive: Archive): string {
  return archiveTemplateHtml(ARCHIVE_TEMPLATE, archive);
}

/** The archive story filled with the same values as its post (EXT-01), ready to render at STORY_SIZE */
export function archiveStoryHtml(archive: Archive): string {
  return archiveTemplateHtml(ARCHIVE_STORY_TEMPLATE, archive);
}

function archiveTemplateHtml(template: string, archive: Archive): string {
  const t = archiveText(archive);
  const rows = t.sectors
    .map(
      (s) =>
        `<div class="row"><div class="line"><span class="name">${escapeHtml(s.name)}</span><span class="count">${escapeHtml(s.count)}</span></div>` +
        `<div class="bar"><span style="width: ${s.share}%"></span></div></div>`,
    )
    .join('');
  const slots = { ...brandSlots(), sectors: rows.length > 0 ? `<h2>أكتر القطاعات</h2>${rows}` : '' };
  return fillTemplate(template, slots, { date: t.date, count: t.count, site: t.site, whatsapp: t.whatsapp });
}
