import type { Config, EntityNameMode } from '../../config.ts';
import type { Db } from '../../engine/db/database.ts';
import type { Logger } from '../../engine/logger.ts';
import { inCairo } from '../dates.ts';
import type { FetchFn } from '../render/generated-images.ts';
import type { Tender } from '../site/tender.ts';
import { GENERIC_ENTITY, longDate, openingLines, refuseHiddenFields, text } from './caption.ts';

/** One request's limit, and how long the API is left alone after a failure (ADR-062, as the images: ADR-026) */
export const TEXT_TIMEOUT_MS = 60_000;
export const PAUSE_AFTER_FAILURE_MS = 10 * 60_000;
export const OPENAI_TEXT_URL = 'https://api.openai.com/v1';
/** The longest opening the AI may write (ADR-062) */
export const OPENING_MAX_LINES = 6;
export const OPENING_MAX_CHARS = 500;
/** Room for the model's own thinking and its answer */
const MAX_OUTPUT_TOKENS = 2000;

/**
 * Why a tender's caption is the template's though `CAPTION_MODE=ai` (ADR-062): the API is off, the day's cap is reached,
 * it failed, its text failed a check, or the caption it made is over a platform's limit
 */
export type CaptionFallback = 'off' | 'cap' | 'failed' | 'rejected' | 'long' | 'changed';

/** The board's and the bot's note on a caption written by the template in place of the AI (ADR-062) */
export const CAPTION_FALLBACK_NOTES: Record<CaptionFallback, string> = {
  off: 'كابشن القالب: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)',
  cap: 'كابشن القالب: كباشن النهارده من OpenAI خلصت',
  failed: 'كابشن القالب: OpenAI ماردش بكابشن',
  rejected: 'كابشن القالب: كابشن الـ AI ماعداش الفحص',
  long: 'كابشن القالب: كابشن الـ AI أطول من حد منصة',
  changed: 'كابشن القالب: بيانات المناقصة اتغيرت بعد ما الـ AI كتب كابشنها',
};

/** Which check an AI opening failed (ADR-062, RV66-13) */
export type OpeningCheck = 'empty' | 'lines' | 'chars' | 'deadline' | 'link' | 'phone' | 'subscribers' | 'markdown' | 'date' | 'number';
/** The board's and the bot's words for the check an AI opening failed (RV66-13) */
export const OPENING_CHECK_NOTES: Record<OpeningCheck, string> = {
  empty: 'فاضي',
  lines: 'سطوره كتير',
  chars: 'حروفه كتير',
  deadline: 'آخر ميعاد مش مكتوب زي ما هو',
  link: 'فيه رابط أو هاشتاج أو منشن',
  phone: 'فيه رقم تليفون أو طلب تواصل',
  subscribers: 'بيتكلم عن المشتركين',
  markdown: 'مكتوب بـ markdown',
  date: 'فيه تاريخ غير آخر ميعاد',
  number: 'فيه رقم مش في بيانات المناقصة',
};
/** The board's and the bot's note on a caption the AI wrote: read before approving (ADR-059) */
export const AI_CAPTION_NOTE = '⚠️ كابشن AI: راجع الكلام والأرقام قبل الموافقة';

/** Writes a text from instructions and an input; throws TextApiError when it cannot */
export interface TextApi {
  write(instructions: string, input: string): Promise<string>;
}

/** The text API gave no text; the message never carries the key */
export class TextApiError extends Error {
  /** No answer came in time: OpenAI may still have written it, and billed it */
  readonly timedOut: boolean;
  /** OpenAI's HTTP status when it answered; null when no answer came */
  readonly status: number | null;
  constructor(message: string, timedOut = false, status: number | null = null) {
    super(message);
    this.timedOut = timedOut;
    this.status = status;
  }

  /**
   * OpenAI could not be asked now: no answer, too many calls, its own fault, or a key or model it does not take. Never
   * about the text sent, so the comments wait rather than count a try (ENG-01, ADR-078).
   */
  get unavailable(): boolean {
    const { status } = this;
    return status === null || status === 401 || status === 403 || status === 404 || status === 429 || status >= 500;
  }
}

export interface OpenAiTextOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  fetchFn?: FetchFn;
  baseUrl?: string;
}

/** OpenAI's Responses API (`POST /v1/responses`): one text per ask (ADR-062) */
export function openAiText(options: OpenAiTextOptions): TextApi {
  const { apiKey, model, timeoutMs = TEXT_TIMEOUT_MS, fetchFn = fetch, baseUrl = OPENAI_TEXT_URL } = options;
  // The key goes only in the Authorization header, and anything like one is taken out of every message.
  const safe = (message: string) => message.replaceAll(apiKey, '[the key]').replace(/sk-[\w*-]{4,}/g, '[the key]').slice(0, 300);
  const late = () => new TextApiError(`OpenAI gave no answer within ${timeoutMs / 1000} seconds`, true);

  return {
    async write(instructions, input) {
      const timeout = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/responses`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, instructions, input, max_output_tokens: MAX_OUTPUT_TOKENS }),
          signal: timeout,
        });
      } catch (err) {
        if (timeout.aborted) throw late();
        throw new TextApiError(safe(`OpenAI gave no answer: ${(err as Error).message}`));
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (timeout.aborted) throw late();
        throw new TextApiError(`OpenAI answered ${response.status} with no JSON`, false, response.status);
      }
      if (!response.ok) {
        const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
        throw new TextApiError(safe(`OpenAI answered ${response.status}${typeof message === 'string' ? `: ${message}` : ''}`), false, response.status);
      }
      const answer = body as { status?: unknown; output?: unknown } | null;
      if (answer?.status !== undefined && answer.status !== 'completed') throw new TextApiError(`OpenAI's answer is ${String(answer.status)}, not completed`, false, response.status);
      // An answer of another shape is no text, never an error that stops the day (RV66-10).
      const list = (value: unknown): Record<string, unknown>[] =>
        Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null) : [];
      const written = list(answer?.output)
        .filter((item) => item.type === 'message')
        .flatMap((item) => list(item.content))
        .flatMap((part) => (part.type === 'output_text' && typeof part.text === 'string' ? [part.text] : []))
        .join('')
        .trim();
      if (written === '') throw new TextApiError('OpenAI answered with no text', false, response.status);
      return written;
    },
  };
}

/** What the AI is told, for every tender (ADR-062) */
export const CAPTION_INSTRUCTIONS = [
  'You write the opening lines of a social media post announcing one public tender in Egypt, for «مناقصات مصر», a site of tender alerts.',
  'Write in plain, friendly Egyptian Arabic, in the style of the example you are given, but in your own words: 3 to 5 short lines, plain text, no markdown, at most one emoji a line.',
  'Use only the facts given. Add no amount, no other date, no number and no name that is not in the facts.',
  'Write the deadline exactly as the facts give it, word for word, with its digits as given.',
  'Write no link, no hashtag, no phone number, no question and no call to visit the site: they are added after your lines.',
  'Never mention subscribers, subscribing or a subscription, and use no word like today or tomorrow.',
  'Answer with the lines only.',
].join(' ');

/** The facts the AI is given: the tender's values as its template caption shows them, nothing it does not (ADR-062) */
export function facts(tender: Tender, entityNameMode: EntityNameMode): [string, string | null][] {
  const paid = tender.access === 'paid';
  if (paid) refuseHiddenFields(tender);
  const entity = paid ? null : ((entityNameMode === 'real' ? text(tender.entity) : null) ?? GENERIC_ENTITY);
  return [
    ['النوع', text(tender.type)],
    ['القطاع', text(tender.sector)],
    ['المحافظة', text(tender.city)],
    ['العنوان', text(tender.title)],
    ['الجهة', entity],
    ['آخر موعد', longDate(tender.deadline)],
  ];
}

/**
 * The input of a tender's ask (ADR-062): its facts, and its template caption's opening as the approved style's example.
 * A paid teaser's is made from the fields the site sends for it only (ADR-007), and says its details are on the site.
 */
export function captionInput(tender: Tender, entityNameMode: EntityNameMode): string {
  const known = facts(tender, entityNameMode).flatMap(([name, value]) => (value === null ? [] : [`- ${name}: ${value}`]));
  return [
    'Facts:',
    ...known,
    ...(tender.access === 'paid' ? ['Its other details are on the site: do not say what they are or that they are hidden.'] : []),
    '',
    'Example of the approved style (the current template for this tender):',
    ...openingLines(tender, entityNameMode),
  ].join('\n');
}

/** Arabic-Indic and Persian digits, and the Arabic decimal and thousands marks, as Western ones */
function western(value: string): string {
  return value
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/gu, '.')
    .replace(/٬/gu, ',');
}
/**
 * Whole numbers, with their decimal point and thousands commas: 500.15 is not 500 and 15 (RV66-02); a number grouped
 * in thousands is read without its commas, so 1,500 and ١٬٥٠٠ are 1500 (RV67-05), but 500,15 stays a number of its own
 */
function numbersIn(value: string): string[] {
  return (western(value).match(/[0-9]+(?:[.,][0-9]+)*/g) ?? []).map((n) => (/^[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]+)?$/.test(n) ? n.replaceAll(',', '') : n));
}
/** Dates in digits, like 15/12 or 15-12-2026 */
function digitDatesIn(value: string): string[] {
  return (western(value).match(/[0-9]+(?:\s*[/-]\s*[0-9]+)+/g) ?? []).map((date) => date.replace(/\s+/g, ''));
}
/** Without diacritics or tatweel, every alef with a hamza or madda as a plain alef: إشترك reads as اشترك (RV66-06) */
function plain(value: string): string {
  return value.replace(/[ً-ٰٟـ]/gu, '').replace(/[أإآٱ]/gu, 'ا');
}
/** The words of `pattern` in `value`, read plain, after an optional و, ب, ل or ف; never inside a longer word */
function wordsIn(value: string, pattern: string): string[] {
  return [...plain(value).matchAll(new RegExp(`(?<!\\p{L})[وبلف]?(${pattern})(?!\\p{L})`, 'gu'))].map((m) => m[1]!);
}
// Months (with their Egyptian spellings) and weekdays, read plain: a date other than the deadline (RV66-03).
const MONTHS = 'يناير|فبراير|مارس|ابريل|مايو|يونيو|يونيه|يوليو|يوليه|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر';
const WEEKDAYS = 'الاحد|الاثنين|الاتنين|الثلاثاء|التلات|الاربعاء|الاربع|الخميس|الجمعة|الجمعه|السبت';
const DATE_WORDS = `${MONTHS}|${WEEKDAYS}`;
/**
 * Each day of a month written whole, read plain with Western digits and single spaces: its weekday before it and its
 * year after it when written. Each must be one a value has as written, so "6 ديسمبر" is not passed because the city is
 * "6 أكتوبر" and the deadline says ديسمبر (RV67-03).
 */
function datePhrasesIn(value: string): string[] {
  const phrase = new RegExp(`(?:(?:${WEEKDAYS})\\s+)?[0-9]+\\s+(?:${MONTHS})(?:\\s+[0-9]{4})?(?![\\p{L}0-9])`, 'gu');
  return [...plain(western(value)).matchAll(phrase)].map((m) => m[0].replace(/\s+/g, ' '));
}
const SUBSCRIBER_WORDS = '\\p{L}*(?:مشترك|اشترا?ك)\\p{L}*';
const PHONE_WORDS = 'تليفون|تلفون|موبايل|هاتف|واتس\\p{L}*|اتصل\\p{L}*|كلمنا|كلمونا';
/** An Egyptian mobile number, its digits maybe spaced: refused even when a value has it (RV66-05) */
const MOBILE = /(?:\+|00)?(?:20)?\s?0?1[0125](?:[\s-]?[0-9]){8}/u;
/** A link with its scheme or www, a hashtag or a mention: refused even when a value has it */
const LINK = /https?:|www\.|[#@]/iu;
/**
 * A bare domain of any kind (t.me, .org, bit.ly: RV66-04); one a value has itself, like the title's ASP.NET, is the
 * value's own word, not a link the AI added (RV67-04)
 */
const DOMAIN = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![a-z])/giu;

/**
 * The AI's opening as lines, or why it is refused and which check refused it (ADR-062): the deadline must be written
 * exactly as given and no other date written; every number must be one of the facts'; no link, hashtag, mention, phone
 * number or subscriber wording; at most OPENING_MAX_LINES lines and OPENING_MAX_CHARS characters.
 */
export function checkOpening(written: string, tender: Tender, entityNameMode: EntityNameMode): { lines: string[] } | { problem: string; check: OpeningCheck } {
  const lines = written
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const all = lines.join('\n');
  const refuse = (check: OpeningCheck, problem: string) => ({ problem, check });
  if (lines.length === 0) return refuse('empty', 'it is empty');
  if (lines.length > OPENING_MAX_LINES) return refuse('lines', `it has ${lines.length} lines, over ${OPENING_MAX_LINES}`);
  if (all.length > OPENING_MAX_CHARS) return refuse('chars', `it has ${all.length} characters, over ${OPENING_MAX_CHARS}`);
  const deadline = longDate(tender.deadline);
  if (!all.includes(deadline)) return refuse('deadline', `it does not write the deadline as given (${deadline})`);
  const given = facts(tender, entityNameMode).flatMap(([, value]) => (value === null ? [] : [value]));
  const stray = strayFact(all, given);
  return stray ? refuse(stray.check, stray.problem) : { lines };
}

/** A check of strayFact: what an AI text may never add to the values it was given */
export type StrayCheck = Extract<OpeningCheck, 'link' | 'phone' | 'subscribers' | 'markdown' | 'date' | 'number'>;

/**
 * What an AI text adds to the values it was given, in this order, or null (ADR-062, ADR-079): a link, hashtag or
 * mention; a phone number or a call to phone; subscriber wording; markdown; a date none of the values has (`dateWhat`
 * names those dates in the problem); a number none of them has. A word a value has itself is no problem.
 */
export function strayFact(all: string, given: readonly string[], dateWhat = 'the deadline'): { check: StrayCheck; problem: string; found?: string[] } | null {
  const givenLower = given.map((value) => value.toLowerCase());
  const domains = (all.match(DOMAIN) ?? []).filter((domain) => !givenLower.some((value) => value.includes(domain.toLowerCase())));
  if (LINK.test(all) || domains.length > 0) return { check: 'link', problem: 'it has a link, a hashtag or a mention' };
  // A word a value has itself is no problem: a title may say "مشترك" (joint), or be about phones.
  const novel = (pattern: string) => {
    const known = new Set(given.flatMap((value) => wordsIn(value, pattern)));
    return wordsIn(all, pattern).filter((word) => !known.has(word));
  };
  if (MOBILE.test(western(all)) || novel(PHONE_WORDS).length > 0) return { check: 'phone', problem: 'it has a phone number or a call to phone' };
  if (novel(SUBSCRIBER_WORDS).length > 0) return { check: 'subscribers', problem: 'it speaks of subscribers' };
  if (/\*\*|^[-*]\s|^`/mu.test(all)) return { check: 'markdown', problem: 'it is written in markdown' };
  const givenDates = given.flatMap(digitDatesIn);
  const givenPlain = given.map((value) => plain(western(value)).replace(/\s+/g, ' '));
  const otherDates = [
    ...novel(DATE_WORDS),
    ...digitDatesIn(all).filter((date) => !givenDates.includes(date)),
    ...datePhrasesIn(all).filter((date) => !givenPlain.some((value) => value.includes(date))),
  ];
  if (otherDates.length > 0) {
    const found = [...new Set(otherDates)];
    return { check: 'date', problem: `it has a date that is not ${dateWhat} (${found.join(', ')})`, found };
  }
  const allowed = new Set(given.flatMap(numbersIn));
  const stray = numbersIn(all).filter((n) => !allowed.has(n));
  if (stray.length > 0) {
    const found = [...new Set(stray)];
    return { check: 'number', problem: `it has a number that is not in the tender's values (${found.join(', ')})`, found };
  }
  return null;
}

/** A tender's caption opening as last made (ADR-062): the AI's lines, or the template and why; a refused one's check */
export type Opening = { lines: string[] } | { fallback: CaptionFallback; why: string | null; check?: OpeningCheck };

export interface AiCaptionsOptions {
  db: Db;
  log: Logger;
  /** Null when no key is set or the cap is 0: every caption is the template's, a stored opening too (RV66-09) */
  api: TextApi | null;
  /** The model's name, recorded with each opening it wrote */
  model: string;
  /** The asks a Cairo day may make */
  perDay: number;
  entityNameMode: EntityNameMode;
  now?: () => Date;
}

export interface AiCaptions {
  /**
   * The tender's opening (ADR-062): with the API off, the template's; else its one ask's outcome, the lines kept only
   * while the tender's facts are those they were written from and `fits` (its captions within every platform's limit,
   * null when they are) says so; else a new ask. Every ask is final, failed or refused, so a tender is never paid for
   * twice; one left to the template while the API was capped or left alone is asked later.
   */
  write(tender: Tender, fits: (lines: string[]) => string | null): Promise<Opening>;
  /** The tender's opening as last made; null when none was ever asked for */
  of(tenderId: number): Opening | null;
  /** The lines the AI wrote for the tender, used or not; null when it wrote none (RV66-12) */
  written(tenderId: number): string[] | null;
}

/** No text API: every caption is the template's, as `CAPTION_MODE=template` */
export const NO_AI_CAPTIONS: AiCaptions = { write: async () => ({ fallback: 'off', why: null }), of: () => null, written: () => null };

/** What a stored row says, from `caption_openings` */
type Row = { id: number; opening: string | null; fallback: CaptionFallback | null; reason: string | null; failed_check: OpeningCheck | null; input: string | null };
const openingOf = (row: Row): Opening => {
  if (row.opening !== null) return { lines: JSON.parse(row.opening) as string[] };
  return { fallback: row.fallback!, why: row.reason, ...(row.failed_check ? { check: row.failed_check } : {}) };
};
const columnsOf = (opening: Opening) => ({
  opening: 'lines' in opening ? JSON.stringify(opening.lines) : null,
  fallback: 'fallback' in opening ? opening.fallback : null,
  reason: 'why' in opening ? opening.why : null,
  failed_check: 'check' in opening ? (opening.check ?? null) : null,
});
/** The row an ask stopped by the program leaves (RV66-08) */
const CUT_OFF = 'no answer was saved: the program stopped while asking';

/**
 * Each tender's caption opening from the text API (CNT-17, ADR-059, ADR-062), within the day's cap; each outcome is a
 * row of `caption_openings`, the tender's last row its opening. An ask is recorded before it is sent and filled in with
 * its answer, so one cut off by a stop still counts and is never sent again (RV66-08); a tender has one ask at most
 * (RV66-07). A failure leaves the API alone for 10 minutes, so the captions made meanwhile are the template's rather than
 * wait on it again.
 */
export function createAiCaptions(options: AiCaptionsOptions): AiCaptions {
  const { db, log, api, model, perDay, entityNameMode, now = () => new Date() } = options;
  const askedOn = db.prepare('SELECT COUNT(*) AS n FROM caption_openings WHERE day = ? AND asked = 1');
  const columns = 'id, opening, fallback, reason, failed_check, input';
  const last = db.prepare(`SELECT ${columns} FROM caption_openings WHERE tender_id = ? ORDER BY id DESC LIMIT 1`);
  const askOf = db.prepare(`SELECT ${columns} FROM caption_openings WHERE tender_id = ? AND asked = 1 ORDER BY id DESC LIMIT 1`);
  const record = db.prepare(
    'INSERT INTO caption_openings (tender_id, day, asked, opening, fallback, reason, failed_check, input, model, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const answered = db.prepare('UPDATE caption_openings SET opening = ?, fallback = ?, reason = ?, failed_check = ? WHERE id = ?');
  let pausedUntil = 0;
  let toldCap = '';

  const of = (tenderId: number): Opening | null => {
    const row = last.get(tenderId) as Row | undefined;
    return row ? openingOf(row) : null;
  };
  /** The tender's opening now: a new row only when it is not its last one already */
  const outcome = (tender: Tender, opening: Opening): Opening => {
    const row = last.get(tender.id) as Row | undefined;
    const c = columnsOf(opening);
    const same = row && row.opening === c.opening && row.fallback === c.fallback && row.reason === c.reason && row.failed_check === c.failed_check;
    if (!same) record.run(tender.id, inCairo(now()).day, 0, c.opening, c.fallback, c.reason, c.failed_check, null, null, now().toISOString());
    return opening;
  };
  /** An ask's outcome, written into the row recorded before it was sent */
  const answer = (id: number, opening: Opening): Opening => {
    const c = columnsOf(opening);
    answered.run(c.opening, c.fallback, c.reason, c.failed_check, id);
    return opening;
  };

  return {
    of,
    written(tenderId) {
      const row = askOf.get(tenderId) as Row | undefined;
      return row?.opening ? (JSON.parse(row.opening) as string[]) : null;
    },
    async write(tender, fits) {
      if (api === null) return outcome(tender, { fallback: 'off', why: null });
      // What the AI is told of the tender: lines written from another input (a new deadline, a tender turned paid,
      // another ENTITY_NAME_MODE) are not used (RV66-01).
      const input = captionInput(tender, entityNameMode);
      const ask = askOf.get(tender.id) as Row | undefined;
      if (ask) {
        const was = openingOf(ask);
        if (!('lines' in was)) return outcome(tender, was);
        if (ask.input !== input) return outcome(tender, { fallback: 'changed', why: null });
        // A swap may take the lines to platforms with a shorter limit.
        const long = fits(was.lines);
        if (long === null) return outcome(tender, was);
        log.warn(`The AI caption of tender ${tender.id} is too long, so the post takes the template's: ${long}`);
        return outcome(tender, { fallback: 'long', why: long });
      }
      const today = inCairo(now()).day;
      if ((askedOn.get(today) as { n: number }).n >= perDay) {
        if (toldCap !== today) log.info(`Today's ${perDay} AI captions are asked (OPENAI_CAPTIONS_PER_DAY): the next posts take the template's caption`);
        toldCap = today;
        return outcome(tender, { fallback: 'cap', why: null });
      }
      if (now().getTime() < pausedUntil) return outcome(tender, { fallback: 'failed', why: 'the text API is left alone after a failure' });
      const id = Number(record.run(tender.id, today, 1, null, 'failed', CUT_OFF, null, input, model, now().toISOString()).lastInsertRowid);
      let written: string;
      try {
        written = await api.write(CAPTION_INSTRUCTIONS, input);
      } catch (err) {
        if (!(err instanceof TextApiError)) throw err;
        pausedUntil = now().getTime() + PAUSE_AFTER_FAILURE_MS;
        log.warn(`No AI caption for tender ${tender.id}; the text API is left alone for 10 minutes and the post takes the template's caption: ${err.message}`);
        return answer(id, { fallback: 'failed', why: err.message });
      }
      const checked = checkOpening(written, tender, entityNameMode);
      if ('problem' in checked) {
        log.warn(`The AI caption of tender ${tender.id} is refused, so the post takes the template's: ${checked.problem}`);
        return answer(id, { fallback: 'rejected', why: checked.problem, check: checked.check });
      }
      const long = fits(checked.lines);
      if (long !== null) {
        log.warn(`The AI caption of tender ${tender.id} is too long, so the post takes the template's: ${long}`);
        return answer(id, { fallback: 'long', why: long });
      }
      return answer(id, checked);
    },
  };
}

/**
 * The captions reader the program makes (RV66-12, RV67-06): in either mode, so a post the AI wrote is still marked to
 * be read after a switch to the template; it asks the API only with `ai` and a key (none, or a cap of 0: no `captions`).
 */
export function programCaptions(
  config: Pick<Config, 'captionMode' | 'captions' | 'entityNameMode'>,
  db: Db,
  log: Logger,
  api: (options: OpenAiTextOptions) => TextApi = openAiText,
): AiCaptions {
  const ai = config.captionMode === 'ai' ? config.captions : null;
  return createAiCaptions({ db, log, api: ai && api(ai), model: ai?.model ?? '', perDay: ai?.perDay ?? 0, entityNameMode: config.entityNameMode });
}
