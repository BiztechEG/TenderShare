import { sectorKey } from './sector-names.ts';
import type { Platform } from '../../engine/platforms.ts';
import { addDays } from '../dates.ts';
import type { Tender } from '../site/tender.ts';

export interface SelectionRules {
  /** Cairo date of the selection, YYYY-MM-DD */
  today: string;
  /** Tenders already in a post (CNT-01 "never posted before") */
  postedIds: ReadonlySet<number>;
  /** How many single posts each platform gets a day */
  postsPerDay: Readonly<Record<Platform, number>>;
  /** How many tenders the 09:00 Telegram digest lists (PUB-01) */
  digestSize: number;
  /** Tender types that are not an open call */
  skippedTypes: readonly string[];
  /**
   * Free tenders by default, ranked by CNT-01; paid ones (CNT-07) keep the order given, the site's: highest deposit
   * first, a deposit it does not send (ADR-007)
   */
  access?: Tender['access'];
  /**
   * The day's posts already chosen, in order, of either kind: their sectors count in the mix, so free and paid posts
   * share it (RV21-03). Give them in `postedIds` too, so none is chosen again.
   */
  after?: readonly Tender[];
}

export interface Selection {
  /** The day's single posts, best first; each with the platforms it goes to */
  posts: { tender: Tender; platforms: Platform[] }[];
  /** The 09:00 Telegram digest's tenders, best first */
  digest: Tender[];
}

/** Days a tender stays a candidate after it is published, and days its deadline must still be away (CNT-01). */
export const WINDOW_DAYS = 2;
export const MIN_DAYS_TO_DEADLINE = 5;

/** Picks the day's free (or paid) tenders by CNT-01's rules. Fewer candidates than the counts means fewer posts (CNT-06). */
export function selectTenders(tenders: readonly Tender[], rules: SelectionRules): Selection {
  const access = rules.access ?? 'free';
  const since = addDays(rules.today, -WINDOW_DAYS);
  const lastDeadline = addDays(rules.today, MIN_DAYS_TO_DEADLINE);
  const skipped = new Set(rules.skippedTypes.map(normalize));

  const candidates = tenders.filter(
    (t) =>
      t.access === access &&
      t.published_on >= since &&
      t.published_on <= rules.today &&
      t.deadline >= lastDeadline &&
      !rules.postedIds.has(t.id) &&
      !(t.type !== null && skipped.has(normalize(t.type))),
  );

  const postCount = Math.max(0, ...Object.values(rules.postsPerDay));
  const ranked = access === 'free' ? unique(candidates).sort(byRank) : unique(candidates);
  const picked = mixSectors(ranked, Math.max(postCount, rules.digestSize), rules.after ?? []);

  const platforms = Object.keys(rules.postsPerDay) as Platform[];
  return {
    posts: picked.slice(0, postCount).map((tender, i) => ({
      tender,
      platforms: platforms.filter((p) => i < rules.postsPerDay[p]),
    })),
    digest: picked.slice(0, rules.digestSize),
  };
}

/** Highest deposit first (none last), then a known entity, then the newest, then the highest ID so the order is fixed. */
function byRank(a: Tender, b: Tender): number {
  return (
    (b.deposit?.amount ?? -1) - (a.deposit?.amount ?? -1) ||
    Number(b.entity !== null) - Number(a.entity !== null) ||
    b.published_on.localeCompare(a.published_on) ||
    b.id - a.id
  );
}

/**
 * Takes `count` tenders in rank order, but a sector is used again only when every sector left has been used as often:
 * no two posts of one sector on a day while another sector is available. When a sector has to repeat, it is not the
 * one just picked if another can be, so one sector never comes twice in a row while another is left.
 * Tenders with no sector count as one sector. `after` were picked before, in order, and count as picked.
 */
function mixSectors(ranked: Tender[], count: number, after: readonly Tender[]): Tender[] {
  const left = [...ranked];
  const used = new Map<string, number>();
  // Either spelling of a sector's name is one sector (CNT-12).
  const sectorOf = (t: Tender) => sectorKey(t.sector) ?? normalize(t.sector ?? '');
  const uses = (t: Tender) => used.get(sectorOf(t)) ?? 0;
  const picked: Tender[] = [];
  let last: string | undefined;
  for (const t of after) {
    last = sectorOf(t);
    used.set(last, uses(t) + 1);
  }
  while (picked.length < count && left.length > 0) {
    const fewest = Math.min(...left.map(uses));
    const best = (t: Tender) => uses(t) === fewest;
    let i = left.findIndex((t) => best(t) && sectorOf(t) !== last);
    if (i === -1) i = left.findIndex(best);
    const [tender] = left.splice(i, 1) as [Tender];
    last = sectorOf(tender);
    used.set(last, fewest + 1);
    picked.push(tender);
  }
  return picked;
}

function unique(tenders: Tender[]): Tender[] {
  return [...new Map(tenders.map((t) => [t.id, t])).values()];
}

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
