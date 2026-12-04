import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ImageQuality } from '../../config.ts';
import type { Db } from '../../engine/db/database.ts';
import type { Logger } from '../../engine/logger.ts';
import { text } from '../content/caption.ts';
import { inCairo } from '../dates.ts';
import type { Tender } from '../site/tender.ts';
import { feedText } from './feed.ts';

/** The fixed style of every post image: the library's, word for word (assets/sectors/README.md, a test checks it) */
export const IMAGE_STYLE =
  'Photorealistic editorial photograph, landscape 3:2. Natural daylight, clean and uncluttered composition, a calm professional mood. Cool tones with navy blue and white accents. Set in Egypt. No text, no letters, no numbers, no logos, no watermarks, no brand names, no flags. People, if any, seen from behind or at a distance, faces not recognizable.';
/** Landscape, as the library's images (ADR-026) */
export const IMAGE_SIZE = '1536x1024';
/** The whole post's image (CNT-16): portrait 2:3, cut to the post's 4:5 and shown whole in the story */
export const FULL_IMAGE_SIZE = '1024x1536';
export type ImageSize = typeof IMAGE_SIZE | typeof FULL_IMAGE_SIZE;
/** The longest title the image API is asked to write: a longer one is cut at a word with "…" (CNT-16) */
export const FULL_HOOK_MAX = 90;
/** Who an image the AI writes all of is from (CNT-16): the brand's name, in its style line */
const BRAND = 'مناقصات مصر';
/** One request's limit, and how long the API is left alone after a failure (ADR-026) */
export const IMAGE_TIMEOUT_MS = 120_000;
export const PAUSE_AFTER_FAILURE_MS = 10 * 60_000;
export const OPENAI_URL = 'https://api.openai.com/v1';

/** Why a post's image came from the library (ADR-026): the API is off, the day's cap is reached, or it failed */
export type Fallback = 'off' | 'cap' | 'failed';

/** Digits, and numbers written with separators (dates, amounts, references), taken out of a text (ADR-023) */
export function withoutNumbers(value: string): string {
  return value
    .replace(/[0-9٠-٩۰-۹]+(?:[\/\-.,:،]+[0-9٠-٩۰-۹]+)*/gu, ' ')
    .replace(/[(\[]\s*[)\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The prompt of a tender's image (CNT-09, ADR-023): its title, category and sector, never a number, a date or the
 * entity, then the library's fixed style.
 */
export function imagePrompt(tender: Tender): string {
  const part = (value: string | null) => {
    const clean = value === null ? null : text(withoutNumbers(value));
    return clean === null || clean === '' ? null : clean;
  };
  const title = part(tender.title);
  const category = part(tender.category);
  const sector = part(tender.sector);
  // The Arabic is given for its meaning only, never quoted: an image model tends to write out a quoted text (RV23-06).
  const about = title || category || sector;
  return [
    'An illustrative photograph for a public tender in Egypt.',
    about && 'What it is about is given in Arabic, for its meaning only; write none of these words in the image.',
    title && `Title: ${title}.`,
    category && `Category: ${category}.`,
    sector && `Sector: ${sector}.`,
    'Show the work, the goods or the place the tender is about.',
    IMAGE_STYLE,
  ]
    .filter(Boolean)
    .join(' ');
}

/** The title cut at a word to at most `max` characters, with "…" when cut */
export function cutAtWord(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The prompt of a whole post's image (CNT-16, ADR-059): the scene as imagePrompt describes it, and the post's text
 * exactly as the template shows it, from the API's values (the title, the city, the deadline and the site), for the
 * image API to write. Its numbers and dates are the narrow exception to ADR-003: the admin checks them before
 * approving. A paid tender's teaser is made only from the fields the site sends for it (CNT-07).
 */
export function fullImagePrompt(tender: Tender): string {
  const t = feedText(tender);
  const part = (value: string | null) => {
    const clean = value === null ? null : text(withoutNumbers(value));
    return clean === null || clean === '' ? null : clean;
  };
  const scene = [part(tender.title), part(tender.category), part(tender.sector)].filter(Boolean).join('، ');
  const lines = [
    `the headline, large and bold: «${cutAtWord(t.hook, FULL_HOOK_MAX)}»`,
    t.city && `«المحافظة: ${t.city}»`,
    `«آخر موعد: ${t.date}»`,
    `small, at the bottom: «${t.site}»`,
  ].filter(Boolean);
  return [
    `A social media post for a public tender in Egypt, from the tender alerts brand «${BRAND}»; portrait 2:3.`,
    `A photorealistic editorial scene of the work, the goods or the place the tender is about fills the image${scene ? ` (in Arabic, for its meaning: ${scene})` : ''}, set in Egypt, with a deep navy blue shade behind the text.`,
    `Write exactly these Arabic texts, right to left, each spelled exactly as given, every letter and digit as written: ${lines.join('; ')}.`,
    'Write no other word, letter or number. A modern Arabic sans-serif type, white and orange on navy, high contrast, easy to read on a phone.',
    'Keep every word at least an eighth of the height away from the top and bottom edges and a twelfth of the width away from the sides, and leave the top-right corner empty: a logo is put there.',
    'No logos, no watermarks, no brand marks, no flags. People, if any, seen from behind or at a distance, faces not recognizable.',
  ].join(' ');
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** Makes one image from a prompt, landscape unless a size is given; throws ImageApiError when it cannot */
export interface ImageApi {
  generate(prompt: string, size?: ImageSize): Promise<Buffer>;
}

/** The image API gave no image; the message never carries the key */
export class ImageApiError extends Error {
  /** No answer came in time: OpenAI may still have made the image, and billed it */
  readonly timedOut: boolean;
  constructor(message: string, timedOut = false) {
    super(message);
    this.timedOut = timedOut;
  }
}

export interface OpenAiImagesOptions {
  apiKey: string;
  model: string;
  quality: ImageQuality;
  timeoutMs?: number;
  fetchFn?: FetchFn;
  baseUrl?: string;
}

/** OpenAI's image API (`POST /v1/images/generations`): one JPEG per prompt, landscape by default (ADR-026) */
export function openAiImages(options: OpenAiImagesOptions): ImageApi {
  const { apiKey, model, quality, timeoutMs = IMAGE_TIMEOUT_MS, fetchFn = fetch, baseUrl = OPENAI_URL } = options;
  // The key goes only in the Authorization header. OpenAI's own messages may quote part of a key: anything like one
  // is taken out of every message too.
  const safe = (message: string) => message.replaceAll(apiKey, '[the key]').replace(/sk-[\w*-]{4,}/g, '[the key]').slice(0, 300);

  return {
    async generate(prompt, size = IMAGE_SIZE) {
      const timeout = AbortSignal.timeout(timeoutMs);
      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/images/generations`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt, size, quality, n: 1, output_format: 'jpeg' }),
          signal: timeout,
        });
      } catch (err) {
        if (timeout.aborted) throw new ImageApiError(`OpenAI gave no answer within ${timeoutMs / 1000} seconds`, true);
        throw new ImageApiError(safe(`OpenAI gave no answer: ${(err as Error).message}`));
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (timeout.aborted) throw new ImageApiError(`OpenAI gave no answer within ${timeoutMs / 1000} seconds`, true);
        throw new ImageApiError(`OpenAI answered ${response.status} with no JSON`);
      }
      if (!response.ok) {
        const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
        throw new ImageApiError(safe(`OpenAI answered ${response.status}${typeof message === 'string' ? `: ${message}` : ''}`));
      }
      const b64 = (body as { data?: { b64_json?: unknown }[] } | null)?.data?.[0]?.b64_json;
      if (typeof b64 !== 'string' || b64 === '') throw new ImageApiError('OpenAI answered with no image');
      const image = Buffer.from(b64, 'base64');
      if (extension(image) === null) throw new ImageApiError('OpenAI answered with something that is not a JPEG, PNG or WebP image');
      return image;
    },
  };
}

/** The file extension of an image by its first bytes; null when it is none of the three */
function extension(image: Buffer): string | null {
  if (image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff) return '.jpg';
  if (image.subarray(0, 4).toString('latin1') === '\x89PNG') return '.png';
  if (image.subarray(0, 4).toString('latin1') === 'RIFF' && image.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  return null;
}

export interface GeneratedImagesOptions {
  db: Db;
  dataDir: string;
  log: Logger;
  /** Null when no key is set: every post takes a library image */
  api: ImageApi | null;
  /** The images a Cairo day may make */
  perDay: number;
  now?: () => Date;
}

export interface GeneratedImages {
  /** The API would be asked now: it is set, today's cap is not reached and it is not paused after a failure */
  ready(): boolean;
  /**
   * A new image for the tender, saved under the day's folder: its scene, or with `full` its whole post (CNT-16); or why
   * the post takes the template with a library image instead
   */
  make(tender: Tender, day: string, mode?: 'scene' | 'full'): Promise<{ file: string } | { fallback: Fallback }>;
}

/** No image API: every post takes a library image */
export const NO_GENERATED_IMAGES: GeneratedImages = { ready: () => false, make: async () => ({ fallback: 'off' }) };

/**
 * Each post's own image from the image API (CNT-09, ADR-023, ADR-026), within the day's cap. A failure leaves the API
 * alone for 10 minutes, so the posts made meanwhile take library images rather than wait on it again.
 */
export function createGeneratedImages(options: GeneratedImagesOptions): GeneratedImages {
  const { db, dataDir, log, api, perDay, now = () => new Date() } = options;
  const madeOn = db.prepare('SELECT COUNT(*) AS n FROM generated_images WHERE day = ?');
  const record = db.prepare('INSERT INTO generated_images (day, tender_id, file, made_at) VALUES (?, ?, ?, ?)');
  let pausedUntil = 0;
  let toldCap = '';
  const capped = () => (madeOn.get(inCairo(now()).day) as { n: number }).n >= perDay;

  return {
    ready: () => api !== null && !capped() && now().getTime() >= pausedUntil,
    async make(tender, day, mode = 'scene') {
      if (api === null) return { fallback: 'off' };
      const today = inCairo(now()).day;
      if (capped()) {
        if (toldCap !== today) log.info(`Today's ${perDay} generated images are made (OPENAI_IMAGES_PER_DAY): the next posts take library images`);
        toldCap = today;
        return { fallback: 'cap' };
      }
      if (now().getTime() < pausedUntil) return { fallback: 'failed' };
      try {
        const image = mode === 'full' ? await api.generate(fullImagePrompt(tender), FULL_IMAGE_SIZE) : await api.generate(imagePrompt(tender));
        const dir = path.join(dataDir, 'images', day, 'generated');
        mkdirSync(dir, { recursive: true });
        const ext = extension(image)!;
        const name = mode === 'full' ? `${tender.id}-full` : String(tender.id);
        let file = path.join(dir, `${name}${ext}`);
        for (let n = 2; existsSync(file); n++) file = path.join(dir, `${name}-${n}${ext}`);
        writeFileSync(file, image);
        record.run(today, tender.id, file, now().toISOString());
        return { file };
      } catch (err) {
        // A request that timed out counts in the cap: OpenAI may have made the image and billed it (RV23-04).
        if (err instanceof ImageApiError && err.timedOut) record.run(today, tender.id, null, now().toISOString());
        pausedUntil = now().getTime() + PAUSE_AFTER_FAILURE_MS;
        const why = err instanceof ImageApiError ? err.message : `the image could not be saved: ${(err as Error).message}`;
        log.warn(`No generated image for tender ${tender.id}; the image API is left alone for 10 minutes and the post takes a library image: ${why}`);
        return { fallback: 'failed' };
      }
    },
  };
}
