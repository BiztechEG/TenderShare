import type { Db } from '../engine/db/database.ts';
import { PLATFORMS, type Platform } from '../engine/platforms.ts';
import type { Post, Target } from '../engine/posts/posts.ts';
import { ARCHIVE_KIND } from './archive-post.ts';
import { text } from './content/caption.ts';
import { sectorKey } from './content/sector-names.ts';
import { DIGEST_KIND, TENDER_ITEM } from './day-posts.ts';
import { DESIGN_NAMES, DESIGNS, type Design } from './render/designs.ts';
import type { ClickRow, ClicksAnswer } from './site/contract.ts';

/**
 * The clicks of a range of days, counted once for the weekly report (EXT-02, EXT-06, CNT-18) and the board's clicks
 * page (EXT-07, ADR-071); each writes them its own way.
 */

/** What a tender post showed (ADR-061, ADR-064): a design, the AI's whole image, or another image (the admin's own, or one made before CNT-15) */
export type Look = Design | 'full' | 'other';
/** The looks in the reports' order, and how they name them */
export const LOOKS: readonly Look[] = [...DESIGNS, 'full', 'other'];
export const LOOK_NAMES: Readonly<Record<Look, string>> = { ...DESIGN_NAMES, full: 'صورة AI كاملة', other: 'صورة تانية (من الأدمن أو قبل التصميمات)' };
export const NO_SECTOR = 'من غير قطاع';
/** The site system that answered the clicks: each counts only its own (ADR-063) */
export const SYSTEM_NAMES: Readonly<Record<ClicksAnswer['meta']['system'], string>> = { legacy: 'الموقع القديم', new: 'الموقع الجديد' };

export type Published = readonly { post: Post; target: Target }[];

/** One tender post published in the range, with the people's clicks of the range on its link (ADR-064) */
export interface PostClicks {
  post: Post;
  tender: string;
  look: Look;
  /** The platforms it went out on in the range, in the platforms' order */
  platforms: Platform[];
  /** Its clicks from each of those platforms; a Telegram click on a tender in the range's digest is the digest's */
  clicks: Partial<Record<Platform, number>>;
  total: number;
}

export interface ClicksByPost {
  /** Each tender post once, most clicks first */
  posts: PostClicks[];
  /** Telegram's clicks on tenders also in a digest published in the range: they count for no look (ADR-064) */
  digest: number;
  /** The people's clicks no tender post of the range took: an older post's, or a platform the post did not go out on */
  others: ClickRow[];
}

/**
 * The clicks per tender post (CNT-18, ADR-064): each tender post published in the range, once, with the people's clicks
 * of the range on its tender from the platforms it went out on then. A Telegram click on a tender also in the range's
 * digest counts for the digest, whether or not the post went out on Telegram (RV70-01). A story carries no link
 * (ADR-051): only the post's feed targets say where its link went (RV90-01).
 */
export function clicksByPost(published: Published, lookOf: (image: string) => Look, answer: ClicksAnswer): ClicksByPost {
  const inDigest = new Set(published.filter((p) => p.post.kind === DIGEST_KIND).flatMap((p) => p.post.items.filter((i) => i.kind === TENDER_ITEM).map((i) => i.id)));
  const tenderPosts = new Map<number, { post: Post; tender: string; platforms: Set<string> }>();
  for (const { post, target } of published) {
    const tender = post.kind === DIGEST_KIND || post.kind === ARCHIVE_KIND ? undefined : post.items.find((i) => i.kind === TENDER_ITEM);
    if (!tender || target.format === 'story') continue;
    const entry = tenderPosts.get(post.id) ?? { post, tender: tender.id, platforms: new Set<string>() };
    entry.platforms.add(target.platform);
    tenderPosts.set(post.id, entry);
  }
  const counted = new Set<ClickRow>();
  let digest = 0;
  const posts = [...tenderPosts.values()].map(({ post, tender, platforms }): PostClicks => {
    const clicks: Partial<Record<Platform, number>> = {};
    for (const p of PLATFORMS) if (platforms.has(p)) clicks[p] = 0;
    for (const row of answer.rows) {
      if (String(row.id) !== tender) continue;
      if (row.platform === 'telegram' && inDigest.has(tender)) {
        digest += row.clicks;
        counted.add(row);
      } else if (platforms.has(row.platform)) {
        clicks[row.platform] = (clicks[row.platform] ?? 0) + row.clicks;
        counted.add(row);
      }
    }
    const total = Object.values(clicks).reduce((sum, n) => sum + n, 0);
    return { post, tender, look: lookOf(post.image), platforms: PLATFORMS.filter((p) => platforms.has(p)), clicks, total };
  });
  posts.sort((a, b) => b.total - a.total || a.post.id - b.post.id);
  return { posts, digest, others: answer.rows.filter((r) => r.clicks > 0 && !counted.has(r)) };
}

/** The clicks per look (ADR-064): its posts, their clicks and the clicks per post, in the looks' order */
export function clicksByLook(posts: readonly PostClicks[]): { look: Look; posts: number; clicks: number; perPost: number }[] {
  return LOOKS.flatMap((look) => {
    const here = posts.filter((p) => p.look === look);
    if (here.length === 0) return [];
    const clicks = here.reduce((sum, p) => sum + p.total, 0);
    return [{ look, posts: here.length, clicks, perPost: Number((clicks / here.length).toFixed(1)) }];
  });
}

/** The people's clicks per platform (the traffic source, ADR-063): on the tenders' links, free and paid apart, and on the archive's */
export function clicksByPlatform(answer: ClicksAnswer): { platform: Platform; free: number; paid: number; archive: number }[] {
  const sum = (rows: readonly { clicks: number }[]) => rows.reduce((total, r) => total + r.clicks, 0);
  return PLATFORMS.map((platform) => {
    const here = answer.rows.filter((r) => r.platform === platform);
    return {
      platform,
      free: sum(here.filter((r) => r.access === 'free')),
      paid: sum(here.filter((r) => r.access === 'paid')),
      archive: sum((answer.archives ?? []).filter((r) => r.platform === platform)),
    };
  });
}

/** The name a click row's sector is counted under: the program's own name for it, else the site's, else none */
export const sectorName = (sector: string | null): string => {
  const name = text(sector);
  return sectorKey(name) ?? name ?? NO_SECTOR;
};

/** The people's clicks on the tenders' links per sector, the most first */
export function clicksBySector(answer: ClicksAnswer): [string, number][] {
  const bySector = new Map<string, number>();
  for (const row of answer.rows) if (row.clicks > 0) bySector.set(sectorName(row.sector), (bySector.get(sectorName(row.sector)) ?? 0) + row.clicks);
  return bySectorOrder(bySector);
}

/** The link-preview bots' opens of the tenders' and the archive's links, counted nowhere else */
export const botOpens = (answer: ClicksAnswer): number => [...answer.rows, ...(answer.archives ?? [])].reduce((sum, r) => sum + r.bots, 0);

/** The people's clicks on the tenders' links */
export const peopleClicks = (answer: ClicksAnswer): number => answer.rows.reduce((sum, r) => sum + r.clicks, 0);

/** The most first; equal counts by name, the ones with no sector last */
export function bySectorOrder(bySector: ReadonlyMap<string, number>): [string, number][] {
  return [...bySector].sort(([a, m], [b, n]) => (a === NO_SECTOR ? 1 : b === NO_SECTOR ? -1 : n - m || (a < b ? -1 : a > b ? 1 : 0)));
}

/** A post image's look from the program's records: the AI's whole image records no design (ADR-061); one with neither record is another image */
export function looksOf(db: Db): (image: string) => Look {
  const imageModeOf = db.prepare('SELECT image_mode FROM rendered_images WHERE file = ?');
  const designOf = db.prepare('SELECT design FROM post_designs WHERE file = ?');
  return (image) => {
    if ((imageModeOf.get(image) as { image_mode: string | null } | undefined)?.image_mode === 'full') return 'full';
    return (designOf.get(image) as { design: Design } | undefined)?.design ?? 'other';
  };
}

/** A tender as the program fetched it: its title and its sector by the program's name; null when it was never fetched */
export function tendersOf(db: Db): (tenderId: string) => { title: string; sector: string | null } | null {
  const recordOf = db.prepare('SELECT record FROM tenders WHERE id = ?');
  return (tenderId) => {
    const row = recordOf.get(Number(tenderId)) as { record: string } | undefined;
    if (!row) return null;
    const record = JSON.parse(row.record) as { title?: string | null; sector?: string | null };
    const sector = text(record.sector ?? null);
    return { title: text(record.title ?? null) ?? '', sector: sectorKey(sector) ?? sector };
  };
}
