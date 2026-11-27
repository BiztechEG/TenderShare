import type { EntityNameMode } from '../../config.ts';
import type { Money, Tender } from '../site/tender.ts';
import { SECTORS } from './sectors.ts';

export interface Caption {
  /** Facebook, Instagram, LinkedIn and WhatsApp */
  feed: string;
  /** The same content without the hashtag line */
  telegram: string;
}

/** Written instead of the entity's name in `generic` mode, or when the API has none (ADR-005). */
export const GENERIC_ENTITY = 'جهة كبيرة';
/** Fixed lines of the approved template (publishing specification, section 5). */
export const CTA_LINE = 'التفاصيل كاملة مجانًا على موقعنا 👇';
export const WHATSAPP_LINE = '💬 واتساب: wa.me/201211117218';
const HASHTAG_FIRST = '#مناقصات_مصر';
const HASHTAG_LAST = '#مناقصات';
/** Used in the opening sentence when the API has no type, so the sentence still reads (ADR-018). */
export const GENERIC_TYPE = 'عملية';
/** Written by people for an unknown value; treated as no value. */
const UNKNOWN = 'غير محدد';

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/**
 * Writes a tender's caption with the approved template (CNT-02). A line with no value is dropped, or only its part
 * of the line; nothing is written as "غير محدد". Every number and date is the API's value, only formatted.
 */
export function buildCaption(tender: Tender, entityNameMode: EntityNameMode): Caption {
  const type = text(tender.type);
  const sector = text(tender.sector);
  const entity = (entityNameMode === 'real' ? text(tender.entity) : null) ?? GENERIC_ENTITY;
  const title = text(tender.title)?.replace(/[.،\s]+$/u, '');
  const city = text(tender.city);
  const wording = sector === null ? undefined : SECTORS[sector];

  const header = known([type, sector], ' | ');
  const money = known([price('التأمين', tender.deposit), price('الكراسة', tender.document_price)], ' | ');

  const lines = [
    header && `⚡ ${header}`,
    title && `${entity} طارحة ${type ?? GENERIC_TYPE} لـ${title}.`,
    city && `📍 ${city}`,
    `📅 متاحة لحد: ${longDate(tender.deadline)}`,
    money && `💰 ${money}`,
    wording?.audience,
    CTA_LINE,
    tender.public_url,
    WHATSAPP_LINE,
  ].filter((line): line is string => Boolean(line));

  const hashtags = [HASHTAG_FIRST, wording && `#${wording.hashtag}`, HASHTAG_LAST].filter(Boolean).join(' ');
  return { feed: [...lines, hashtags].join('\n'), telegram: lines.join('\n') };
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
