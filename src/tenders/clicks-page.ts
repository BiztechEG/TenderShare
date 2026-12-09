import { esc, fullDay, image, platformName } from '../engine/board/page.ts';
import type { BoardPage } from '../engine/board/server.ts';
import type { Db } from '../engine/db/database.ts';
import type { Logger } from '../engine/logger.ts';
import { PLATFORMS, type Platform } from '../engine/platforms.ts';
import type { Posts } from '../engine/posts/posts.ts';
import {
  botOpens,
  clicksByLook,
  clicksByPlatform,
  clicksByPost,
  clicksBySector,
  LOOK_NAMES,
  looksOf,
  peopleClicks,
  type Published,
  sectorName,
  SYSTEM_NAMES,
  tendersOf,
} from './clicks.ts';
import { addDays, inCairo, isDay } from './dates.ts';
import { DIGEST_TIME } from './day-posts.ts';
import type { ClicksAnswer, ClickRow } from './site/contract.ts';
import { cairoMidnight } from './weekly-report.ts';

export const CLICKS_PATH = '/clicks';
export const CLICKS_TITLE = 'الإحصائيات';
/** The days shown when none are asked: the last week, today included (the supervisor, 2026-12-09) */
export const DEFAULT_CLICKS_DAYS = 7;
/** The longest range the site answers at once (`GET /api/social/clicks`) */
export const MAX_CLICKS_DAYS = 92;
export const NO_ANSWER = 'الموقع ماردّش على الكليكات دلوقتي، فمفيش أرقام. التفاصيل في اللوج، وجرّب تاني بعد شوية.';

export interface ClicksPageOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** The site's clicks over the days, both included (`GET /api/social/clicks`, EXT-06); throws when it cannot */
  clicks: (range: { from: string; until: string }) => Promise<ClicksAnswer>;
  now?: () => Date;
}

/** The days the page shows, and what it says about what it was asked */
export interface ClicksRange {
  from: string;
  to: string;
  note: string | null;
}

/**
 * The page's days (EXT-07): the last DEFAULT_CLICKS_DAYS up to today by default; `from` alone runs to today, `to` alone
 * starts a week before it; a range longer than the site answers keeps its last MAX_CLICKS_DAYS.
 */
export function clicksRange(query: Record<string, string>, today: string): ClicksRange {
  const notes: string[] = [];
  const asked = (key: string) => {
    const value = (query[key] ?? '').trim();
    if (value === '') return null;
    if (isDay(value)) return value;
    notes.push('فيه تاريخ مش صحيح: اتعرض اللي ينفع منه');
    return null;
  };
  const askedFrom = asked('from');
  const askedTo = asked('to');
  let to = askedTo ?? today;
  let from = askedFrom ?? addDays(to, -(DEFAULT_CLICKS_DAYS - 1));
  if (from > to) [from, to] = [to, from];
  if (addDays(from, MAX_CLICKS_DAYS - 1) < to) {
    from = addDays(to, -(MAX_CLICKS_DAYS - 1));
    notes.push(`المدى أطول من ${MAX_CLICKS_DAYS} يوم: اتعرض آخر ${MAX_CLICKS_DAYS} يوم منه`);
  }
  return { from, to, note: notes.length > 0 ? [...new Set(notes)].join('، ') : null };
}

/**
 * The board's clicks page (EXT-07, ADR-071): for a range of Cairo days, the people's clicks on every tracked link from
 * the site (never its database, ADR-003), per platform, per look (ADR-064), per tender post, per sector and on the
 * archive link, counted as the weekly report counts them (`clicks.ts`); read each time it opens, nothing stored.
 */
export function createClicksPage(options: ClicksPageOptions): BoardPage {
  const { db, posts, log, clicks, now = () => new Date() } = options;
  const lookOf = looksOf(db);
  const tenderOf = tendersOf(db);
  return {
    path: CLICKS_PATH,
    title: CLICKS_TITLE,
    async render(query) {
      const today = inCairo(now()).day;
      const range = clicksRange(query, today);
      const answer = await clicks({ from: range.from, until: range.to }).catch((err: unknown) => {
        log.warn(`The clicks page for ${range.from} to ${range.to} has no numbers: the site did not answer them (${err instanceof Error ? err.message : String(err)})`);
        return null;
      });
      const published = answer ? posts.publishedBetween(cairoMidnight(range.from), cairoMidnight(addDays(range.to, 1))) : [];
      return { body: clicksBody(range, today, answer, published, { lookOf, tenderOf }), style: STYLE };
    },
  };
}

interface Lookups {
  lookOf: Parameters<typeof clicksByPost>[1];
  tenderOf: ReturnType<typeof tendersOf>;
}

/** The page's content: the range's form, then the numbers, or a line that the site did not answer (`answer` null) */
export function clicksBody(range: ClicksRange, today: string, answer: ClicksAnswer | null, published: Published, lookups: Lookups): string {
  const quick = (days: number, label: string) => `<a href="${esc(`/clicks?from=${addDays(today, -(days - 1))}&to=${today}`)}">${esc(label)}</a>`;
  const form = `<form class="filters" method="get" action="/clicks">
<label>من<input type="date" name="from" value="${esc(range.from)}"></label>
<label>لحد<input type="date" name="to" value="${esc(range.to)}"></label>
<button class="go">اعرض</button><span class="quick">${quick(7, 'آخر 7 أيام')}${quick(30, 'آخر 30 يوم')}${quick(MAX_CLICKS_DAYS, `آخر ${MAX_CLICKS_DAYS} يوم`)}</span>
</form>`;
  const note = range.note ? `<p class="flash err" role="status">${esc(range.note)}</p>` : '';
  const heading = `<h2 class="range">الكليكات من ${esc(dayName(range.from))} لحد ${esc(dayName(range.to))}</h2>`;
  if (!answer) return `${form}${note}${heading}<p class="flash err" role="status">${esc(NO_ANSWER)}</p>`;

  const byPost = clicksByPost(published, lookups.lookOf, answer);
  const byPlatform = clicksByPlatform(answer);
  const total = peopleClicks(answer);
  const archive = byPlatform.reduce((sum, p) => sum + p.archive, 0);
  const bots = botOpens(answer);
  const pills = [
    `<span class="pill big">لينكات المناقصات: ${total}</span>`,
    answer.archives ? `<span class="pill big">لينك الأرشيف: ${archive}</span>` : '',
    `<span class="pill">بوستات المناقصات اللي اتنشرت: ${byPost.posts.length}</span>`,
    bots > 0 ? `<span class="pill muted">فتحات بوتات معاينة اللينك (مش محسوبة): ${bots}</span>` : '',
    `<span class="pill muted">الأرقام من ${esc(SYSTEM_NAMES[answer.meta.system])}</span>`,
  ].join('');
  return [
    form,
    note,
    heading,
    `<div class="summary">${pills}</div>`,
    platformSection(byPlatform, answer.archives !== null),
    lookSection(byPost),
    postsSection(byPost, published, lookups.tenderOf),
    othersSection(byPost.others, lookups.tenderOf),
    answer.archives ? archiveSection(answer) : '<section class="box"><h3>لينك الأرشيف</h3><p class="empty">الموقع لسه مابيبعتش كليكات لينك الأرشيف.</p></section>',
    sectorSection(answer),
  ].join('');
}

const dayName = (day: string) => `${fullDay(day)} ${day.slice(0, 4)}`;
const num = (n: number) => (n === 0 ? '<span class="zero">0</span>' : String(n));
/** A bar as wide as the count's share of the most, beside the count */
const bar = (n: number, most: number) => `<span class="bar"><i style="width:${most > 0 ? Math.round((n / most) * 100) : 0}%"></i></span>${num(n)}`;

/** Where the visitors came from (ADR-063): each platform's clicks on the tenders' links, free and paid apart, and the archive's */
function platformSection(rows: ReturnType<typeof clicksByPlatform>, withArchive: boolean): string {
  const totals = rows.map((r) => r.free + r.paid + (withArchive ? r.archive : 0));
  const most = Math.max(0, ...totals);
  const body = rows
    .map((r, i) => `<tr><td>${platformName(r.platform)}</td><td>${num(r.free)}</td><td>${num(r.paid)}</td>${withArchive ? `<td>${num(r.archive)}</td>` : ''}<td class="total">${bar(totals[i]!, most)}</td></tr>`)
    .join('');
  const sum = (key: 'free' | 'paid' | 'archive') => rows.reduce((s, r) => s + r[key], 0);
  const foot = `<tr class="foot"><td>الإجمالي</td><td>${sum('free')}</td><td>${sum('paid')}</td>${withArchive ? `<td>${sum('archive')}</td>` : ''}<td class="total">${totals.reduce((s, n) => s + n, 0)}</td></tr>`;
  return `<section class="box"><h3>مصادر الزيارات: الكليكات من كل منصة</h3><table><thead><tr><th>المنصة</th><th>مناقصات مجانية</th><th>مناقصات مدفوعة</th>${withArchive ? '<th>لينك الأرشيف</th>' : ''}<th>الإجمالي</th></tr></thead><tbody>${body}${foot}</tbody></table></section>`;
}

/** The designs compared (CNT-18, ADR-064): posts, clicks, and clicks per post, the best per post marked */
function lookSection(byPost: ReturnType<typeof clicksByPost>): string {
  const head = '<h3>أحسن تصميم: الكليكات حسب شكل البوست</h3><p class="hint">بوستات المناقصات اللي اتنشرت في المدى ده، وكليكاتها فيه من المنصات اللي اتنشرت عليها. المقارنة بالكليكات للبوست، مش بالإجمالي.</p>';
  const looks = clicksByLook(byPost.posts);
  if (looks.length === 0) return `<section class="box">${head}<p class="empty">مفيش بوست مناقصة اتنشر في المدى ده.</p></section>`;
  const compared = looks.filter((l) => l.look !== 'other');
  const best = Math.max(0, ...compared.map((l) => l.perPost));
  const most = Math.max(0, ...looks.map((l) => l.perPost));
  const body = looks
    .map((l) => {
      const top = l.look !== 'other' && best > 0 && l.perPost === best;
      return `<tr${top ? ' class="best"' : ''}><td>${esc(LOOK_NAMES[l.look])}${top ? ' <span class="tag">⭐ الأعلى للبوست</span>' : ''}</td><td>${l.posts}</td><td>${num(l.clicks)}</td><td class="total">${bar(l.perPost, most)}</td></tr>`;
    })
    .join('');
  const digest = byPost.digest > 0 ? `<p class="hint">وكليكات تليجرام على مناقصات كانت كمان في ملخص ${esc(DIGEST_TIME)} (مش محسوبة للتصميمات): ${byPost.digest}</p>` : '';
  return `<section class="box">${head}<table><thead><tr><th>الشكل</th><th>البوستات</th><th>الكليكات</th><th>للبوست</th></tr></thead><tbody>${body}</tbody></table>${digest}</section>`;
}

/** Every tender post's link: its clicks from each platform it went out on, most first */
function postsSection(byPost: ReturnType<typeof clicksByPost>, published: Published, tenderOf: Lookups['tenderOf']): string {
  if (byPost.posts.length === 0) return '';
  // The post's first platform time in the range, as the history shows it
  const firstAt = new Map<number, string>();
  for (const { post, target } of published) if (!firstAt.has(post.id) || target.at < firstAt.get(post.id)!) firstAt.set(post.id, target.at);
  const body = byPost.posts
    .map((p) => {
      const at = firstAt.get(p.post.id) ?? '';
      const cells = PLATFORMS.map((platform) => `<td>${p.platforms.includes(platform) ? num(p.clicks[platform] ?? 0) : '<span class="none">—</span>'}</td>`).join('');
      const title = tenderOf(p.tender)?.title;
      return `<tr><td class="day">${esc(at ? fullDay(at.slice(0, 10)) : '')}</td><td>${image(p.post, 'thumb')}</td><td class="what"><b>${p.post.kind === 'paid' ? '🔒 ' : ''}مناقصة ${esc(p.tender)}</b>${title ? `<span>${esc(title)}</span>` : ''}<span class="look">${esc(LOOK_NAMES[p.look])}</span></td>${cells}<td class="total">${num(p.total)}</td></tr>`;
    })
    .join('');
  return `<section class="box"><h3>كل لينك: كليكات كل بوست مناقصة</h3><p class="hint">"—" يعني البوست ماتنشرش على المنصة دي في المدى ده.</p><table><thead><tr><th>اليوم</th><th></th><th>المناقصة</th>${platformHeads()}<th>الإجمالي</th></tr></thead><tbody>${body}</tbody></table></section>`;
}

/** The people's clicks no tender post of the range took, per tender: an older post's, or a platform it did not go out on */
function othersSection(rows: readonly ClickRow[], tenderOf: Lookups['tenderOf']): string {
  if (rows.length === 0) return '';
  const byTender = new Map<number, { sector: string; clicks: Partial<Record<Platform, number>>; total: number }>();
  for (const row of rows) {
    const entry = byTender.get(row.id) ?? { sector: sectorName(row.sector), clicks: {}, total: 0 };
    entry.clicks[row.platform] = (entry.clicks[row.platform] ?? 0) + row.clicks;
    entry.total += row.clicks;
    byTender.set(row.id, entry);
  }
  const body = [...byTender]
    .sort(([a, x], [b, y]) => y.total - x.total || a - b)
    .map(([id, t]) => {
      const title = tenderOf(String(id))?.title;
      return `<tr><td class="what"><b>مناقصة ${id}</b>${title ? `<span>${esc(title)}</span>` : ''}</td><td>${esc(t.sector)}</td>${PLATFORMS.map((p) => `<td>${num(t.clicks[p] ?? 0)}</td>`).join('')}<td class="total">${num(t.total)}</td></tr>`;
    })
    .join('');
  return `<section class="box"><h3>كليكات تانية على لينكات المناقصات</h3><p class="hint">مناقصات بوستها اتنشر قبل المدى ده، أو كليكات من منصة البوست ماتنشرش عليها في المدى ده (حد شارك اللينك مثلًا). محسوبة في مصادر الزيارات، ومش محسوبة للتصميمات.</p><table><thead><tr><th>المناقصة</th><th>القطاع</th>${platformHeads()}<th>الإجمالي</th></tr></thead><tbody>${body}</tbody></table></section>`;
}

/** The archive post's link, each day's clicks per platform (EXT-05, ADR-065) */
function archiveSection(answer: ClicksAnswer): string {
  const rows = answer.archives ?? [];
  const byDay = new Map<string, Partial<Record<Platform, number>>>();
  for (const row of rows) {
    if (row.clicks === 0) continue;
    const day = byDay.get(row.date) ?? {};
    day[row.platform] = (day[row.platform] ?? 0) + row.clicks;
    byDay.set(row.date, day);
  }
  const head = '<h3>لينك الأرشيف: كليكات كل يوم</h3>';
  if (byDay.size === 0) return `<section class="box">${head}<p class="empty">مفيش ولا كليك على لينك الأرشيف في المدى ده.</p></section>`;
  const body = [...byDay]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([day, clicks]) => {
      const total = Object.values(clicks).reduce((s, n) => s + n, 0);
      return `<tr><td class="day">${esc(dayName(day))}</td>${PLATFORMS.map((p) => `<td>${num(clicks[p] ?? 0)}</td>`).join('')}<td class="total">${num(total)}</td></tr>`;
    })
    .join('');
  return `<section class="box">${head}<p class="hint">اليوم هو يوم الأرشيف اللي اللينك بيفتحه.</p><table><thead><tr><th>أرشيف يوم</th>${platformHeads()}<th>الإجمالي</th></tr></thead><tbody>${body}</tbody></table></section>`;
}

/** The people's clicks on the tenders' links per sector */
function sectorSection(answer: ClicksAnswer): string {
  const sectors = clicksBySector(answer);
  if (sectors.length === 0) return '';
  const most = Math.max(0, ...sectors.map(([, n]) => n));
  const body = sectors.map(([sector, n]) => `<tr><td>${esc(sector)}</td><td class="total">${bar(n, most)}</td></tr>`).join('');
  return `<section class="box"><h3>الكليكات حسب القطاع</h3><table class="narrow"><thead><tr><th>القطاع</th><th>الكليكات</th></tr></thead><tbody>${body}</tbody></table></section>`;
}

const platformHeads = () => PLATFORMS.map((p) => `<th>${platformName(p)}</th>`).join('');

const STYLE = `
#page { max-width: 1280px; margin: 0 auto; }
.filters { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 12px 14px; display: flex; gap: 14px; align-items: end; flex-wrap: wrap; }
.filters label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; opacity: .85; margin: 0; }
.filters .go { background: #1F2A44; color: #fff; border-color: #1F2A44; padding-inline: 22px; }
.filters .go:hover { background: #2C3B60; }
.filters .quick { display: flex; gap: 12px; align-self: center; font-size: 14px; }
#page > .flash { margin-top: 12px; }
.range { font-size: 20px; margin: 22px 0 10px; }
.summary { display: flex; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }
.pill { font-size: 13px; padding: 3px 12px; border-radius: 999px; background: #EEF1F8; color: #2C3B60; }
.pill.big { font-size: 15px; font-weight: 700; padding: 5px 14px; background: #1F2A44; color: #fff; }
.pill.muted { background: #F3F1EC; color: #4B5563; }
.box { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 14px 16px; margin-bottom: 16px; }
.box h3 { margin: 0 0 6px; font-size: 17px; }
.box .hint { margin: 0 0 10px; font-size: 13px; opacity: .75; }
.box .empty { margin: 6px 0; opacity: .75; }
.box table { width: 100%; border-collapse: collapse; }
.box table.narrow { max-width: 560px; }
.box th { text-align: right; font-size: 13px; opacity: .75; font-weight: 600; padding: 8px 10px; background: #FAF8F3; border-bottom: 1px solid #E8DFD0; }
.box td { padding: 8px 10px; border-bottom: 1px solid #F0ECE4; font-size: 14px; vertical-align: middle; }
.box tr.foot td { font-weight: 700; background: #FAF8F3; }
.box tr.best td { background: #E7F4EC; }
.box .tag { font-size: 12px; color: #1F7A3A; font-weight: 700; }
.box .total { font-weight: 700; white-space: nowrap; }
.box .day { white-space: nowrap; }
.box .what b { display: block; }
.box .what span { display: block; opacity: .65; font-size: 13px; max-width: 420px; }
.box .what span.look { color: #2C3B60; opacity: .9; }
.box .zero, .box .none { opacity: .4; }
.box td img { width: 44px; height: 44px; object-fit: cover; border-radius: 6px; border: 1px solid #E8DFD0; display: block; }
.bar { display: inline-block; width: 90px; height: 8px; background: #F0ECE4; border-radius: 4px; margin-inline-end: 8px; vertical-align: middle; overflow: hidden; }
.bar i { display: block; height: 100%; background: #2C3B60; border-radius: 4px; }
`;
