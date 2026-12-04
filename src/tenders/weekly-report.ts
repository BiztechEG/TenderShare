import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORM_NAMES, PLATFORMS } from '../engine/platforms.ts';
import type { Post, Posts, Target } from '../engine/posts/posts.ts';
import type { Job } from '../engine/schedule/scheduler.ts';
import { ARCHIVE_KIND } from './archive-post.ts';
import { longDate, text } from './content/caption.ts';
import { sectorKey } from './content/sector-names.ts';
import { addDays, inCairo } from './dates.ts';
import { DIGEST_KIND, TENDER_ITEM } from './day-posts.ts';
import { LESSON_KIND } from './lesson-post.ts';

export interface WeeklyReportOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Sends the admin the report (the bot's chats, or the log); false when no chat got it, so it is sent again */
  tell: (text: string) => Promise<boolean>;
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
export const CLICKS_LINE = 'الكليكات: لسه مش بتتعد في التقرير، هتتضاف لما الموقع يبعتها.';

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
 * apart); per sector, the tender posts that went out anywhere, each once; and the clicks line until EXT-06.
 */
export function buildReport(week: { from: string; until: string }, published: readonly { post: Post; target: Target }[], sectorOf: (tenderId: string) => string | null): string {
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
      // The most first; equal counts by name, the posts with no sector last.
      const sorted = [...bySector].sort(([a, m], [b, n]) => (a === NO_SECTOR ? 1 : b === NO_SECTOR ? -1 : n - m || (a < b ? -1 : a > b ? 1 : 0)));
      lines.push('', `بوستات المناقصات حسب القطاع (${tenderPosts.size}، كل بوست مرة واحدة):`);
      for (const [sector, count] of sorted) lines.push(`• ${sector}: ${count}`);
    }
  }
  lines.push('', CLICKS_LINE);
  return lines.join('\n');
}

/**
 * Sends the admin last week's report every Sunday at 10:00 (EXT-02, ADR-056), or at the first check after it when the
 * program was off or Telegram did not take it; each week once, starting with the first Sunday after the first start.
 */
export function createWeeklyReport(options: WeeklyReportOptions): WeeklyReport {
  const { db, posts, log, tell, now = () => new Date() } = options;
  const sent = db.prepare('SELECT 1 FROM weekly_reports WHERE week = ?');
  const anyWeek = db.prepare('SELECT 1 FROM weekly_reports LIMIT 1');
  const record = db.prepare('INSERT INTO weekly_reports (week, outcome, at) VALUES (?, ?, ?)');
  const recordOf = db.prepare('SELECT record FROM tenders WHERE id = ?');
  const sectorOf = (tenderId: string): string | null => {
    const row = recordOf.get(Number(tenderId)) as { record: string } | undefined;
    const sector = row ? text((JSON.parse(row.record) as { sector?: string | null }).sector ?? null) : null;
    return sectorKey(sector) ?? sector;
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
    const report = buildReport(week, published, sectorOf);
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
