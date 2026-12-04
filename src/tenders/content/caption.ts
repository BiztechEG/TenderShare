import type { EntityNameMode, Follow } from '../../config.ts';
import { PLATFORM_NAMES, PLATFORMS, type Platform } from '../../engine/platforms.ts';
import { type Archive, PAID_HIDDEN } from '../site/contract.ts';
import type { Money, Tender } from '../site/tender.ts';
import { sectorKey } from './sector-names.ts';
import { SECTORS } from './sectors.ts';

export interface Caption {
  /** Facebook, Instagram, LinkedIn and WhatsApp */
  feed: string;
  /** The same content without the hashtag line */
  telegram: string;
}

/**
 * A tender's link for one platform (EXT-03, ADR-036): the site's `public_url` with `s=<platform>`, so the site can
 * record which platform a click came from. A query the URL already has is kept.
 */
export function trackedUrl(publicUrl: string, platform: Platform): string {
  const url = new URL(publicUrl);
  url.searchParams.set('s', platform);
  return url.toString();
}

/** Written instead of the entity's name in `generic` mode, or when the API has none (ADR-005). */
export const GENERIC_ENTITY = 'جهة كبيرة';
/** Fixed lines of the approved template (publishing specification, section 5). */
export const CTA_LINE = 'التفاصيل كاملة مجانًا على موقعنا 👇';
export const WHATSAPP_LINE = '💬 واتساب: wa.me/201211117218';
/** A paid tender's teaser (ADR-024): its opening, and its call to subscribe in place of the free call */
export const TEASER_OPENING = '🔥 فرصة جديدة';
export const SUBSCRIBE_LINE = '🔒 تفاصيل المناقصة كاملة للمشتركين، اشترك وشوفها 👇';
const HASHTAG_FIRST = '#مناقصات_مصر';
const HASHTAG_LAST = '#مناقصات';
/** Used in the opening sentence when the API has no type, so the sentence still reads (ADR-018, kept by ADR-049). */
export const GENERIC_TYPE = 'عملية';
/** A sector's wording, for either spelling of its name (CNT-12) */
const wordingOf = (sector: string | null) => {
  const key = sectorKey(sector);
  return key === null ? undefined : SECTORS[key];
};
/** The call to follow the other platforms (CNT-11) */
export const FOLLOW_OPENING = 'تابعنا كمان على:';

/**
 * The line asking a reader on one platform to follow the others (CNT-11): each other platform's name and its link, or
 * on Instagram, where a caption's links do not open, its account name (its link as text when no name is set). A platform
 * with nothing to show is left out; null when none is left.
 */
export function followLine(platform: Platform, follow: Follow | undefined): string | null {
  if (!follow) return null;
  const parts = PLATFORMS.filter((p) => p !== platform).flatMap((p) => {
    const { url, name } = follow[p];
    const shown = platform === 'instagram' ? (name ?? url?.replace(/^https?:\/\//i, '')) : url;
    return shown ? [`${PLATFORM_NAMES[p]} ${shown}`] : [];
  });
  return parts.length === 0 ? null : `${FOLLOW_OPENING} ${parts.join(' | ')}`;
}

/** Written by people for an unknown value; treated as no value. */
const UNKNOWN = 'غير محدد';

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/**
 * Writes a tender's caption with the approved template (CNT-02), or a paid tender's teaser (CNT-07). A line with no
 * value is dropped, or only its part of the line; nothing is written as "غير محدد". Every number and date is the
 * API's value, only formatted. `follow` is the platform's line asking to follow the others (CNT-11), before the hashtags.
 */
export function buildCaption(tender: Tender, entityNameMode: EntityNameMode, follow: string | null = null): Caption {
  if (tender.access === 'paid') return buildTeaser(tender, follow);
  const type = text(tender.type);
  const sector = text(tender.sector);
  const entity = (entityNameMode === 'real' ? text(tender.entity) : null) ?? GENERIC_ENTITY;
  const title = text(tender.title)?.replace(/[.،\s]+$/u, '');
  const city = text(tender.city);
  const wording = wordingOf(sector);

  // The first line names where too, so a search for a city finds it (CNT-14, ADR-053); the city's own line went.
  const header = known([type, sector, city], ' | ');
  const money = known([price('التأمين', tender.deposit), price('الكراسة', tender.document_price)], ' | ');

  const lines = [
    header && `⚡ ${header}`,
    title && `${type ?? GENERIC_TYPE} من ${entity} ${forTitle(title)}.`,
    `📅 متاحة لحد: ${longDate(tender.deadline)}`,
    money && `💰 ${money}`,
    wording?.audience,
    CTA_LINE,
    tender.public_url,
    WHATSAPP_LINE,
    follow,
  ].filter((line): line is string => Boolean(line));

  return withHashtags(lines, wording?.hashtag, city);
}

/**
 * A paid tender's teaser (ADR-007, ADR-024): only the fields the site sends for it, and a call to subscribe. One that
 * came with a hidden field filled is refused, though the contract check already refuses such an answer.
 */
function buildTeaser(tender: Tender, follow: string | null): Caption {
  refuseHiddenFields(tender);
  const type = text(tender.type);
  const sector = text(tender.sector);
  const title = text(tender.title)?.replace(/[.،\s]+$/u, '');
  const city = text(tender.city);
  const wording = wordingOf(sector);
  const header = known([type, sector, city], ' | ');

  const lines = [
    header && `⚡ ${header}`,
    title && `${TEASER_OPENING}: ${title}.`,
    `📅 متاحة لحد: ${longDate(tender.deadline)}`,
    wording?.audience,
    SUBSCRIBE_LINE,
    tender.public_url,
    WHATSAPP_LINE,
    follow,
  ].filter((line): line is string => Boolean(line));
  return withHashtags(lines, wording?.hashtag, city);
}

/**
 * "ل" joined to the title, for the opening sentence (CNT-13, ADR-049): a leading "عملية" is dropped (the type already says what
 * it is), "ال" becomes "لل" as Arabic writes it, and a title that does not start with an Arabic letter (a digit, a
 * Latin name) keeps "لـ" so the letter stays visible. Invisible direction marks before the first word are dropped
 * first, so they hide neither "عملية" nor "ال" (RV55-01).
 */
export function forTitle(title: string): string {
  const rest = title.replace(/^[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF\s]+/u, '').replace(/^عملي[ةه]\s+/u, '');
  if (rest.startsWith('ال')) return `ل${rest.slice(1)}`;
  return /^(?=\p{Script=Arabic})\p{L}/u.test(rest) ? `ل${rest}` : `لـ${rest}`;
}

/** A paid tender came with a field only subscribers see: nothing is made of it (ADR-007) */
export class HiddenFieldsError extends Error {}

/** A paid tender must come with its entity, deposit, booklet and details empty (ADR-007) */
export function refuseHiddenFields(tender: Tender): void {
  const filled = PAID_HIDDEN.filter((key) => tender[key] !== null);
  if (filled.length > 0) throw new HiddenFieldsError(`Paid tender ${tender.id} came with ${filled.join(', ')}, which the site must never send for it: it is not posted`);
}

/** The archive post's fixed lines (ADR-025) */
export const ARCHIVE_OPENING = '📚 أرشيف مناقصات النهارده جاهز';
export const ARCHIVE_CTA = 'شوف كل مناقصات اليوم على موقعنا 👇';
const ARCHIVE_HASHTAG = 'أرشيف_المناقصات';
/** Sectors the archive post names: the biggest first (CNT-08) */
export const ARCHIVE_SECTORS = 3;

/** The day's archive post caption (CNT-08, ADR-025): every number and the date from the archive endpoint; `follow` as buildCaption's. */
export function buildArchiveCaption(archive: Archive, follow: string | null = null): Caption {
  const sectors = archive.sectors.slice(0, ARCHIVE_SECTORS);
  const lines = [
    ARCHIVE_OPENING,
    `📅 ${longDate(archive.date)}`,
    `🔢 ${amount(archive.tender_count)} مناقصة`,
    ...(sectors.length > 0 ? ['أكتر القطاعات:', ...sectors.map((s) => `• ${s.name}: ${amount(s.count)}`)] : []),
    ARCHIVE_CTA,
    archive.public_url,
    WHATSAPP_LINE,
    ...(follow ? [follow] : []),
  ];
  return withHashtags(lines, ARCHIVE_HASHTAG);
}

/** The 09:00 Telegram digest's fixed lines (PUB-01, ADR-032) */
export const DIGEST_OPENING = '📋 مناقصات النهارده';
export const DIGEST_CTA = 'التفاصيل كاملة مجانًا على موقعنا 👆';
const DIGEST_NUMBERS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];

/**
 * The 09:00 Telegram digest (PUB-01, ADR-032): a numbered line per tender (its type and sector, then its title) with its
 * link (marked as Telegram's, EXT-03), then the call and the WhatsApp line. Free tenders only; no entity, so the
 * entity mode does not apply. `follow` (Telegram's line, CNT-11) ends it.
 */
export function buildDigestCaption(tenders: readonly Tender[], follow: string | null = null): string {
  const items = tenders.map((t, i) => {
    const line = known([known([text(t.type), text(t.sector)], ' | '), text(t.title)?.replace(/[.،\s]+$/u, '') ?? null], ': ') ?? `مناقصة رقم ${t.id}`;
    return `${DIGEST_NUMBERS[i] ?? `${i + 1}.`} ${line}\n🔗 ${trackedUrl(t.public_url, 'telegram')}`;
  });
  return [DIGEST_OPENING, ...items, [DIGEST_CTA, WHATSAPP_LINE, follow].filter(Boolean).join('\n')].join('\n\n');
}

/** The hashtag line ends the feed caption; Telegram's has none (CNT-02). A tender's city has its own after the sector (CNT-14). */
function withHashtags(lines: string[], hashtag: string | undefined, city: string | null = null): Caption {
  const hashtags = [HASHTAG_FIRST, hashtag && `#${hashtag}`, city && cityHashtag(city), HASHTAG_LAST].filter(Boolean).join(' ');
  return { feed: [...lines, hashtags].join('\n'), telegram: lines.join('\n') };
}

/** "#مناقصات_<city>", anything not a letter or a digit as "_" (CNT-14, ADR-053); null when nothing is left */
export function cityHashtag(city: string): string | null {
  const word = city.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
  return word === '' ? null : `#مناقصات_${word}`;
}

/** The longest alt text (ADR-053): well within what Facebook and Instagram take */
export const ALT_TEXT_MAX = 400;
/** Every alt text ends with the site's name (ADR-053) */
export const ALT_TEXT_END = 'مناقصات مصر';
/** A paid teaser's alt text says where its details are (ADR-007, ADR-053) */
export const ALT_TEXT_PAID = 'تفاصيلها للمشتركين';

/**
 * A tender's alt text (CNT-14, ADR-053): what it is, from whom (free only, as its caption), where and until when, from
 * the API's values only. It describes the post, not the drawing, so it stays true for any image. A part with no value
 * is dropped. Longer than ALT_TEXT_MAX, its parts are shortened with "…" in turn, title, entity, sector, city, then
 * type, until it fits; the deadline, the paid line and the site's name are never cut (RV59-02).
 */
export function buildAltText(tender: Tender, entityNameMode: EntityNameMode): string {
  const paid = tender.access === 'paid';
  if (paid) refuseHiddenFields(tender);
  const shown = {
    type: text(tender.type) ?? GENERIC_TYPE,
    entity: paid ? null : ((entityNameMode === 'real' ? text(tender.entity) : null) ?? GENERIC_ENTITY),
    title: text(tender.title)?.replace(/[.،\s]+$/u, '') ?? null,
    sector: text(tender.sector),
    city: text(tender.city),
  };
  const write = () => {
    const { type, entity, title, sector, city } = shown;
    // A sector named "قطاع …" on the site keeps its own word, never "قطاع قطاع".
    const where = known([sector && (sector.startsWith('قطاع') ? sector : `قطاع ${sector}`), city && `في ${city}`], '، ');
    return [known([type, entity && `من ${entity}`, title && forTitle(title)], ' '), where, `متاحة لحد ${longDate(tender.deadline)}`, paid ? ALT_TEXT_PAID : null, ALT_TEXT_END]
      .filter((part): part is string => Boolean(part))
      .join('. ');
  };
  let alt = write();
  const steps: ((over: number) => void)[] = [
    (over) => (shown.title = shown.title && shorten(shown.title, over)),
    (over) => (shown.entity = shown.entity && (shorten(shown.entity, over) ?? GENERIC_ENTITY)),
    (over) => (shown.sector = shown.sector && shorten(shown.sector, over)),
    (over) => (shown.city = shown.city && shorten(shown.city, over)),
    (over) => (shown.type = shorten(shown.type, over) ?? GENERIC_TYPE),
  ];
  for (const step of steps) {
    if (alt.length <= ALT_TEXT_MAX) break;
    step(alt.length - ALT_TEXT_MAX);
    alt = write();
  }
  return alt;
}

/**
 * The archive post's alt text (CNT-14, ADR-053): its day, count and biggest sectors, from the archive endpoint. Longer
 * than ALT_TEXT_MAX, its last sectors are left out, never the day, the count or the site's name (RV59-02).
 */
export function buildArchiveAltText(archive: Archive): string {
  const sectors = archive.sectors.slice(0, ARCHIVE_SECTORS).map((s) => `${s.name} (${amount(s.count)})`);
  const write = (named: string[]) =>
    [`أرشيف مناقصات ${longDate(archive.date)}: ${amount(archive.tender_count)} مناقصة`, named.length > 0 ? `أكتر القطاعات: ${named.join('، ')}` : null, ALT_TEXT_END]
      .filter((part): part is string => Boolean(part))
      .join('. ');
  let alt = write(sectors);
  while (alt.length > ALT_TEXT_MAX && sectors.length > 0) {
    sectors.pop();
    alt = write(sectors);
  }
  return alt;
}

/**
 * A value made `over` characters shorter, with "…", cut between words when it can; null when too little would be left
 * to say anything (RV59-02).
 */
function shorten(value: string, over: number, least = 12): string | null {
  const room = value.length - over - 1;
  if (room < least) return null;
  const cut = value.slice(0, room);
  const space = cut.lastIndexOf(' ');
  return `${(space >= least ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** YYYY-MM-DD as "الخميس 10 ديسمبر 2026", Western digits. */
export function longDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]} ${year}`;
}

/** Trimmed, spaces collapsed; empty or "غير محدد" is no value. */
export function text(value: string | null): string | null {
  const clean = value?.trim().replace(/\s+/g, ' ') ?? '';
  return clean === '' || clean === UNKNOWN ? null : clean;
}

function price(label: string, money: Money | null): string | null {
  if (money === null) return null;
  const currency = text(money.currency);
  return `${label}: ${amount(money.amount)}${currency === null ? '' : ` ${currency}`}`;
}

/** The API's amount with thousands commas; the fraction is kept exactly as sent, never rounded (RV10-01). */
export function amount(value: number): string {
  const [whole = '', fraction] = String(value).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

function known(parts: (string | null)[], separator: string): string | null {
  const values = parts.filter((p): p is string => p !== null);
  return values.length === 0 ? null : values.join(separator);
}
