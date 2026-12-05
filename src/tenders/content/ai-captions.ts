import type { EntityNameMode } from '../../config.ts';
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
export type CaptionFallback = 'off' | 'cap' | 'failed' | 'rejected' | 'long';

/** The board's and the bot's note on a caption written by the template in place of the AI (ADR-062) */
export const CAPTION_FALLBACK_NOTES: Record<CaptionFallback, string> = {
  off: 'كابشن القالب: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)',
  cap: 'كابشن القالب: كباشن النهارده من OpenAI خلصت',
  failed: 'كابشن القالب: OpenAI ماردش بكابشن',
  rejected: 'كابشن القالب: كابشن الـ AI ماعداش الفحص',
  long: 'كابشن القالب: كابشن الـ AI أطول من حد منصة',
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
  constructor(message: string, timedOut = false) {
    super(message);
    this.timedOut = timedOut;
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
        throw new TextApiError(`OpenAI answered ${response.status} with no JSON`);
      }
      if (!response.ok) {
        const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
        throw new TextApiError(safe(`OpenAI answered ${response.status}${typeof message === 'string' ? `: ${message}` : ''}`));
      }
      const answer = body as { status?: unknown; output?: { type?: unknown; content?: { type?: unknown; text?: unknown }[] }[] } | null;
      if (answer?.status !== undefined && answer.status !== 'completed') throw new TextApiError(`OpenAI's answer is ${String(answer.status)}, not completed`);
      const written = (answer?.output ?? [])
        .filter((item) => item.type === 'message')
        .flatMap((item) => item.content ?? [])
        .filter((part) => part.type === 'output_text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('')
        .trim();
      if (written === '') throw new TextApiError('OpenAI answered with no text');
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
function facts(tender: Tender, entityNameMode: EntityNameMode): [string, string | null][] {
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

/** Digit runs, Arabic-Indic and Persian digits read as Western ones */
function numbersIn(value: string): string[] {
  const western = value.replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x06f0));
  return western.match(/[0-9]+/g) ?? [];
}

/**
 * The AI's opening as lines, or why it is refused (ADR-062): the deadline must be written exactly as given; every number
 * must be one of the facts'; no link, hashtag, mention or subscriber wording; at most OPENING_MAX_LINES lines and
 * OPENING_MAX_CHARS characters.
 */
export function checkOpening(written: string, tender: Tender, entityNameMode: EntityNameMode): { lines: string[] } | { problem: string } {
  const lines = written
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const all = lines.join('\n');
  if (lines.length === 0) return { problem: 'it is empty' };
  if (lines.length > OPENING_MAX_LINES) return { problem: `it has ${lines.length} lines, over ${OPENING_MAX_LINES}` };
  if (all.length > OPENING_MAX_CHARS) return { problem: `it has ${all.length} characters, over ${OPENING_MAX_CHARS}` };
  const deadline = longDate(tender.deadline);
  if (!all.includes(deadline)) return { problem: `it does not write the deadline as given (${deadline})` };
  if (/https?:|www\.|\.com|wa\.me|[#@]/iu.test(all)) return { problem: 'it has a link, a hashtag or a mention' };
  const given = facts(tender, entityNameMode).flatMap(([, value]) => (value === null ? [] : [value]));
  // A title may say "مشترك" (joint) itself: only a word the facts do not have is refused.
  const subscribers = [...all.matchAll(/\p{L}*(?:مشترك|اشترا?ك)\p{L}*/gu)].map((m) => m[0]).filter((word) => !given.some((value) => value.includes(word)));
  if (subscribers.length > 0) return { problem: 'it speaks of subscribers' };
  if (/\*\*|^[-*]\s|^`/mu.test(all)) return { problem: 'it is written in markdown' };
  const allowed = new Set(given.flatMap(numbersIn));
  const stray = numbersIn(all).filter((n) => !allowed.has(n));
  if (stray.length > 0) return { problem: `it has a number that is not in the tender's values (${[...new Set(stray)].join(', ')})` };
  return { lines };
}

/** A tender's caption opening as last made (ADR-062): the AI's lines, or the template and why */
export type Opening = { lines: string[] } | { fallback: CaptionFallback; why: string | null };

export interface AiCaptionsOptions {
  db: Db;
  log: Logger;
  /** Null when no key is set: every caption is the template's */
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
   * The tender's opening: one made before, else a new one from the API, kept only when `fits` (its captions within
   * every platform's limit, null when they are) says so. A template opening made while the API was off, capped or
   * failing is asked again; one the checks refused is kept, so a tender is never paid for twice.
   */
  write(tender: Tender, fits: (lines: string[]) => string | null): Promise<Opening>;
  /** The tender's opening as last made; null when none was ever asked for */
  of(tenderId: number): Opening | null;
}

/** No text API: every caption is the template's, as `CAPTION_MODE=template` */
export const NO_AI_CAPTIONS: AiCaptions = { write: async () => ({ fallback: 'off', why: null }), of: () => null };

/**
 * Each tender's caption opening from the text API (CNT-17, ADR-059, ADR-062), within the day's cap; each ask and its
 * outcome is a row of `caption_openings`, the tender's last row its opening. A failure leaves the API alone for 10
 * minutes, so the captions made meanwhile are the template's rather than wait on it again.
 */
export function createAiCaptions(options: AiCaptionsOptions): AiCaptions {
  const { db, log, api, model, perDay, entityNameMode, now = () => new Date() } = options;
  const askedOn = db.prepare('SELECT COUNT(*) AS n FROM caption_openings WHERE day = ? AND asked = 1');
  const last = db.prepare('SELECT opening, fallback, reason FROM caption_openings WHERE tender_id = ? ORDER BY id DESC LIMIT 1');
  const record = db.prepare('INSERT INTO caption_openings (tender_id, day, asked, opening, fallback, reason, model, made_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  let pausedUntil = 0;
  let toldCap = '';

  const of = (tenderId: number): Opening | null => {
    const row = last.get(tenderId) as { opening: string | null; fallback: CaptionFallback | null; reason: string | null } | undefined;
    if (!row) return null;
    return row.opening !== null ? { lines: JSON.parse(row.opening) as string[] } : { fallback: row.fallback!, why: row.reason };
  };
  const save = (tender: Tender, asked: boolean, opening: Opening): Opening => {
    const day = inCairo(now()).day;
    const lines = 'lines' in opening ? JSON.stringify(opening.lines) : null;
    const fallback = 'fallback' in opening ? opening.fallback : null;
    const why = 'why' in opening ? opening.why : null;
    record.run(tender.id, day, asked ? 1 : 0, lines, fallback, why, asked ? model : null, now().toISOString());
    return opening;
  };

  return {
    of,
    async write(tender, fits) {
      const before = of(tender.id);
      // One written before is checked again: a swap may take it to platforms with a shorter limit.
      if (before && 'lines' in before) {
        const long = fits(before.lines);
        if (long === null) return before;
        log.warn(`The AI caption of tender ${tender.id} is too long, so the post takes the template's: ${long}`);
        return save(tender, false, { fallback: 'long', why: long });
      }
      if (before && (before.fallback === 'rejected' || before.fallback === 'long')) return before;
      if (api === null) return save(tender, false, { fallback: 'off', why: null });
      const today = inCairo(now()).day;
      if ((askedOn.get(today) as { n: number }).n >= perDay) {
        if (toldCap !== today) log.info(`Today's ${perDay} AI captions are asked (OPENAI_CAPTIONS_PER_DAY): the next posts take the template's caption`);
        toldCap = today;
        return save(tender, false, { fallback: 'cap', why: null });
      }
      if (now().getTime() < pausedUntil) return save(tender, false, { fallback: 'failed', why: 'the text API is left alone after a failure' });
      let written: string;
      try {
        written = await api.write(CAPTION_INSTRUCTIONS, captionInput(tender, entityNameMode));
      } catch (err) {
        if (!(err instanceof TextApiError)) throw err;
        pausedUntil = now().getTime() + PAUSE_AFTER_FAILURE_MS;
        log.warn(`No AI caption for tender ${tender.id}; the text API is left alone for 10 minutes and the post takes the template's caption: ${err.message}`);
        return save(tender, true, { fallback: 'failed', why: err.message });
      }
      const checked = checkOpening(written, tender, entityNameMode);
      if ('problem' in checked) {
        log.warn(`The AI caption of tender ${tender.id} is refused, so the post takes the template's: ${checked.problem}`);
        return save(tender, true, { fallback: 'rejected', why: checked.problem });
      }
      const long = fits(checked.lines);
      if (long !== null) {
        log.warn(`The AI caption of tender ${tender.id} is too long, so the post takes the template's: ${long}`);
        return save(tender, true, { fallback: 'long', why: long });
      }
      return save(tender, true, checked);
    },
  };
}
