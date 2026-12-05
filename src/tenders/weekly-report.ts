import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORM_NAMES, PLATFORMS } from '../engine/platforms.ts';
import type { Post, Posts, Target } from '../engine/posts/posts.ts';
import type { Job } from '../engine/schedule/scheduler.ts';
import { ARCHIVE_KIND } from './archive-post.ts';
import { longDate, text } from './content/caption.ts';
import { sectorKey } from './content/sector-names.ts';
import { addDays, inCairo } from './dates.ts';
import { DIGEST_KIND, DIGEST_TIME, TENDER_ITEM } from './day-posts.ts';
import { LESSON_KIND } from './lesson-post.ts';
import { DESIGN_NAMES, DESIGNS, type Design } from './render/designs.ts';
import type { ArchiveClickRow, ClicksAnswer } from './site/contract.ts';

export interface WeeklyReportOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Sends the admin the report (the bot's chats, or the log); false when no chat got it, so it is sent again */
  tell: (text: string) => Promise<boolean>;
  /** The site's clicks over the week's days, both included (`GET /api/social/clicks`, EXT-06); throws when it cannot */
  clicks: (week: { from: string; until: string }) => Promise<ClicksAnswer>;
  now?: () => Date;
}

export interface WeeklyReport {
  /** Every hour; the report is due from Sunday 10:00 */
  job: Job;
  /** Sends the latest week's report if it is due and not sent yet; what came of it */
  check(): Promise<'sent' | 'done' | 'failed'>;
}

export const WEEKLY_REPORT_JOB = 'weekly-report';
/**
 * On the hour, every hour: at 10:00 on Sunday it sends the week's report, and any other hour sends one that is due and
 * was not sent (the program was off, or Telegram did not take it) (ADR-056)
 */
export const WEEKLY_REPORT_PATTERN = '0 * * * *';
const REPORT_HOUR = 10;
const NO_SECTOR = 'من غير قطاع';
/** A feed post's kind in the per-platform line, in this order; another kind is named as it is */
const KIND_NAMES: Readonly<Record<string, string>> = { free: 'مجانية', paid: 'مدفوعة', [DIGEST_KIND]: 'ملخص', [ARCHIVE_KIND]: 'أرشيف', [LESSON_KIND]: 'تعليمي' };
/** The report's clicks when the site did not answer them (ADR-063): the report still goes out */
export const ARCHIVE_CLICKS = 'الكليكات على لينك الأرشيف';
export const NO_CLICKS_LINE = 'الكليكات: الموقع ماردّش عليها الأسبوع ده، فمش في التقرير (التفاصيل في اللوج).';
const SYSTEM_NAMES: Readonly<Record<ClicksAnswer['meta']['system'], string>> = { legacy: 'الموقع القديم', new: 'الموقع الجديد' };

/** What a tender post showed (ADR-061, ADR-064): a design, the AI's whole image, or another image (the admin's own, or one made before CNT-15) */
export type Look = Design | 'full' | 'other';
/** The looks in the report's order, and how it names them */
const LOOKS: readonly Look[] = [...DESIGNS, 'full', 'other'];
const LOOK_NAMES: Readonly<Record<Look, string>> = { ...DESIGN_NAMES, full: 'صورة AI كاملة', other: 'صورة تانية (من الأدمن أو قبل التصميمات)' };

/** The week the latest report is about, by Cairo dates: its Sunday (the report's day) and the seven days before it */
export function reportWeek(instant: Date): { sunday: string; from: string; until: string } {
  const { day, hour } = inCairo(instant);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  // Before 10:00 on a Sunday, the latest report due is last Sunday's.
  const sunday = addDays(day, weekday === 0 && hour < REPORT_HOUR ? -7 : -weekday);
  return { sunday, from: addDays(sunday, -7), until: addDays(sunday, -1) };
}

/** The instant a Cairo day starts, whatever the process time zone (Cairo is UTC+2, or UTC+3 in summer time) */
export function cairoMidnight(day: string): Date {
  for (const hours of [2, 3]) {
    const instant = new Date(Date.parse(`${day}T00:00:00Z`) - hours * 3_600_000);
    const at = inCairo(instant);
    if (at.day === day && at.hour === 0 && at.minute === 0) return instant;
  }
  throw new Error(`No Cairo midnight found for ${day}`);
}

/**
 * The week's report (EXT-02, ADR-056): per platform, the posts that went out there (feed posts by kind, stories
 * apart); per sector, the tender posts that went out anywhere, each once; then the week's clicks from the site, with the
 * clicks per look (`lookOf` a post's image, CNT-18, ADR-064), or a line that it did not answer (`clicks` null) (EXT-06, ADR-063).
 */
export function buildReport(
  week: { from: string; until: string },
  published: readonly { post: Post; target: Target }[],
  sectorOf: (tenderId: string) => string | null,
  lookOf: (image: string) => Look,
  clicks: ClicksAnswer | null,
): string {
  const lines = [`📊 تقرير الأسبوع: من ${longDate(week.from)} لحد ${longDate(week.until)}`, ''];
  if (published.length === 0) {
    lines.push('مفيش ولا بوست اتنشر الأسبوع ده.');
  } else {
    lines.push('اللي اتنشر على كل منصة:');
    for (const platform of PLATFORMS) {
      const here = published.filter((p) => p.target.platform === platform);
      const feeds = here.filter((p) => p.target.format === 'feed');
      const stories = here.length - feeds.length;
      if (here.length === 0) {
        lines.push(`• ${PLATFORM_NAMES[platform]}: مفيش`);
        continue;
      }
      const byKind = new Map<string, number>();
      for (const { post } of feeds) byKind.set(post.kind, (byKind.get(post.kind) ?? 0) + 1);
      const kinds = [...Object.keys(KIND_NAMES).filter((k) => byKind.has(k)), ...[...byKind.keys()].filter((k) => !(k in KIND_NAMES))];
      const parts = kinds.map((k) => `${KIND_NAMES[k] ?? k} ${byKind.get(k)}`).join('، ');
      lines.push(`• ${PLATFORM_NAMES[platform]}: ${feeds.length} بوست${parts ? ` (${parts})` : ''}${stories > 0 ? ` + ${stories} ستوري` : ''}`);
    }

    // A tender post counts once in its sector, whatever its platforms; the digest and the archive are no one sector.
    const tenderPosts = new Map<number, Post>();
    for (const { post } of published) if (post.kind !== DIGEST_KIND && post.kind !== ARCHIVE_KIND && post.items.some((i) => i.kind === TENDER_ITEM)) tenderPosts.set(post.id, post);
    if (tenderPosts.size > 0) {
      const bySector = new Map<string, number>();
      for (const post of tenderPosts.values()) {
        const tender = post.items.find((i) => i.kind === TENDER_ITEM)!;
        const sector = sectorOf(tender.id) ?? NO_SECTOR;
        bySector.set(sector, (bySector.get(sector) ?? 0) + 1);
      }
      lines.push('', `بوستات المناقصات حسب القطاع (${tenderPosts.size}، كل بوست مرة واحدة):`);
      for (const [sector, count] of bySectorOrder(bySector)) lines.push(`• ${sector}: ${count}`);
    }
  }
  lines.push('', ...(clicks === null ? [NO_CLICKS_LINE] : clicksLines(clicks, lookLines(published, lookOf, clicks))));
  return lines.join('\n');
}

/**
 * The clicks per look (CNT-18, ADR-064): each tender post published in the week, once, with the people's clicks of the
 * week on its tender from the platforms it went out on that week, and the clicks per post. A Telegram click on a tender
 * also in the week's digest counts for no look, as it may be the digest's (one line). None when no post of the week
 * has a design or the AI's whole image.
 */
function lookLines(published: readonly { post: Post; target: Target }[], lookOf: (image: string) => Look, answer: ClicksAnswer): string[] {
  const inDigest = new Set(published.filter((p) => p.post.kind === DIGEST_KIND).flatMap((p) => p.post.items.filter((i) => i.kind === TENDER_ITEM).map((i) => i.id)));
  const tenderPosts = new Map<number, { tender: string; look: Look; platforms: Set<string> }>();
  for (const { post, target } of published) {
    const tender = post.kind === DIGEST_KIND || post.kind === ARCHIVE_KIND ? undefined : post.items.find((i) => i.kind === TENDER_ITEM);
    if (!tender) continue;
    const entry = tenderPosts.get(post.id) ?? { tender: tender.id, look: lookOf(post.image), platforms: new Set<string>() };
    entry.platforms.add(target.platform);
    tenderPosts.set(post.id, entry);
  }
  if (![...tenderPosts.values()].some((p) => p.look !== 'other')) return [];
  const byLook = new Map<Look, { posts: number; clicks: number }>();
  let digestClicks = 0;
  for (const { tender, look, platforms } of tenderPosts.values()) {
    const sum = byLook.get(look) ?? { posts: 0, clicks: 0 };
    sum.posts += 1;
    for (const row of answer.rows) {
      if (String(row.id) !== tender) continue;
      // The digest's tender: its Telegram clicks go on the digest's line, whether or not the post went out there (RV70-01).
      if (row.platform === 'telegram' && inDigest.has(tender)) digestClicks += row.clicks;
      else if (platforms.has(row.platform)) sum.clicks += row.clicks;
    }
    byLook.set(look, sum);
  }
  const lines = ['', 'الكليكات حسب شكل البوست (بوستات المناقصات اللي اتنشرت الأسبوع ده، وكليكاتها في الأسبوع):'];
  for (const look of LOOKS) {
    const sum = byLook.get(look);
    if (sum) lines.push(`• ${LOOK_NAMES[look]}: ${sum.posts} بوست، ${sum.clicks} كليك (${Number((sum.clicks / sum.posts).toFixed(1))} للبوست)`);
  }
  if (digestClicks > 0) lines.push(`وكليكات تليجرام على مناقصات كانت كمان في ملخص ${DIGEST_TIME} (مش محسوبة للتصميمات): ${digestClicks}`);
  return lines;
}

/**
 * The week's clicks (ADR-063): the visitors' clicks per platform (free and paid apart) and per sector, then the archive
 * link's on their own line when the site sends them (EXT-05, ADR-065), then the bots' opens of both on one line, not
 * counted; the system that answered is named, since each counts only its own clicks.
 */
function clicksLines(answer: ClicksAnswer, looks: readonly string[]): string[] {
  const people = answer.rows.filter((r) => r.clicks > 0);
  const total = people.reduce((sum, r) => sum + r.clicks, 0);
  const archives = answer.archives ?? [];
  const bots = [...answer.rows, ...archives].reduce((sum, r) => sum + r.bots, 0);
  const lines = [`الكليكات على لينكات المناقصات (من ${SYSTEM_NAMES[answer.meta.system]}): ${total === 0 ? 'مفيش ولا كليك الأسبوع ده.' : total}`];
  if (total > 0) {
    for (const platform of PLATFORMS) {
      const here = people.filter((r) => r.platform === platform);
      const count = (access: 'free' | 'paid') => here.filter((r) => r.access === access).reduce((sum, r) => sum + r.clicks, 0);
      const [free, paid] = [count('free'), count('paid')];
      const parts = [free > 0 ? `مجانية ${free}` : '', paid > 0 ? `مدفوعة ${paid}` : ''].filter(Boolean).join('، ');
      lines.push(`• ${PLATFORM_NAMES[platform]}: ${free + paid === 0 ? 'مفيش' : `${free + paid} (${parts})`}`);
    }
    const bySector = new Map<string, number>();
    for (const row of people) {
      const name = text(row.sector);
      const sector = sectorKey(name) ?? name ?? NO_SECTOR;
      bySector.set(sector, (bySector.get(sector) ?? 0) + row.clicks);
    }
    lines.push('', 'الكليكات حسب القطاع:');
    for (const [sector, count] of bySectorOrder(bySector)) lines.push(`• ${sector}: ${count}`);
  }
  lines.push(...looks);
  if (answer.archives) lines.push('', archiveLine(answer.archives));
  if (bots > 0) lines.push(`وفتحات بوتات معاينة اللينك (مش محسوبة فوق): ${bots}`);
  return lines;
}

/** The visitors' clicks on the archive post's link, per platform (EXT-05, ADR-065) */
function archiveLine(rows: readonly ArchiveClickRow[]): string {
  const total = rows.reduce((sum, r) => sum + r.clicks, 0);
  if (total === 0) return `${ARCHIVE_CLICKS}: مفيش ولا كليك الأسبوع ده.`;
  const parts = PLATFORMS.map((p) => [p, rows.filter((r) => r.platform === p).reduce((sum, r) => sum + r.clicks, 0)] as const)
    .filter(([, count]) => count > 0)
    .map(([p, count]) => `${PLATFORM_NAMES[p]} ${count}`);
  return `${ARCHIVE_CLICKS}: ${total} (${parts.join('، ')})`;
}

/** The most first; equal counts by name, the ones with no sector last */
function bySectorOrder(bySector: ReadonlyMap<string, number>): [string, number][] {
  return [...bySector].sort(([a, m], [b, n]) => (a === NO_SECTOR ? 1 : b === NO_SECTOR ? -1 : n - m || (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * Sends the admin last week's report every Sunday at 10:00 (EXT-02, ADR-056), or at the first check after it when the
 * program was off or Telegram did not take it; each week once, starting with the first Sunday after the first start.
 */
export function createWeeklyReport(options: WeeklyReportOptions): WeeklyReport {
  const { db, posts, log, tell, clicks, now = () => new Date() } = options;
  const sent = db.prepare('SELECT 1 FROM weekly_reports WHERE week = ?');
  const anyWeek = db.prepare('SELECT 1 FROM weekly_reports LIMIT 1');
  const record = db.prepare('INSERT INTO weekly_reports (week, outcome, at) VALUES (?, ?, ?)');
  const recordOf = db.prepare('SELECT record FROM tenders WHERE id = ?');
  const sectorOf = (tenderId: string): string | null => {
    const row = recordOf.get(Number(tenderId)) as { record: string } | undefined;
    const sector = row ? text((JSON.parse(row.record) as { sector?: string | null }).sector ?? null) : null;
    return sectorKey(sector) ?? sector;
  };
  const imageModeOf = db.prepare('SELECT image_mode FROM rendered_images WHERE file = ?');
  const designOf = db.prepare('SELECT design FROM post_designs WHERE file = ?');
  /** A post image's look: the AI's whole image records no design (ADR-061); one with neither record is another image */
  const lookOf = (image: string): Look => {
    if ((imageModeOf.get(image) as { image_mode: string | null } | undefined)?.image_mode === 'full') return 'full';
    return (designOf.get(image) as { design: Design } | undefined)?.design ?? 'other';
  };

  async function checkOnce(): Promise<'sent' | 'done' | 'failed'> {
    const week = reportWeek(now());
    if (sent.get(week.sunday)) return 'done';
    // The first start is not a Sunday's report: the week before it was not the program's, so nothing is sent for it.
    if (!anyWeek.get()) {
      record.run(week.sunday, 'skipped', now().toISOString());
      log.info(`Weekly report: the first goes out on Sunday ${addDays(week.sunday, 7)} at 10:00`);
      return 'done';
    }
    const published = posts.publishedBetween(cairoMidnight(week.from), cairoMidnight(week.sunday));
    // The site not answering the clicks does not hold the report back (ADR-063).
    const weekClicks = await clicks(week).catch((err: unknown) => {
      log.warn(`The weekly report for ${week.from} to ${week.until} goes without clicks: the site did not answer them (${err instanceof Error ? err.message : String(err)})`);
      return null;
    });
    const report = buildReport(week, published, sectorOf, lookOf, weekClicks);
    if (!(await tell(report))) {
      log.warn(`The weekly report for ${week.from} to ${week.until} reached no Telegram chat; trying again within the hour`);
      return 'failed';
    }
    record.run(week.sunday, 'sent', now().toISOString());
    log.info(`Weekly report sent for ${week.from} to ${week.until}: ${published.length} published`);
    return 'sent';
  }

  // The job and the start may check at once: one check at a time, so a week is never sent twice.
  let checking: Promise<'sent' | 'done' | 'failed'> | null = null;
  const check = () => {
    checking ??= checkOnce().finally(() => {
      checking = null;
    });
    return checking;
  };

  return {
    job: {
      name: WEEKLY_REPORT_JOB,
      pattern: WEEKLY_REPORT_PATTERN,
      run: async () => {
        await check();
      },
    },
    check,
  };
}
