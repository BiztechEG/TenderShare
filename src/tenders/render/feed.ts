import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import type { EntityNameMode } from '../../config.ts';
import { amount, GENERIC_ENTITY, GENERIC_TYPE, longDate, refuseHiddenFields, text } from '../content/caption.ts';
import type { Money, Tender } from '../site/tender.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const FEED_TEMPLATE = path.join(ROOT, 'templates', 'feed.html');
/** A tender's story, the feed post's design laid out tall (EXT-01, ADR-051) */
export const STORY_TEMPLATE = path.join(ROOT, 'templates', 'story.html');
export const FONT_FILE = path.join(ROOT, 'assets', 'fonts', 'Cairo.ttf');
/** The company logo; until it is added, the post shows the name as a wordmark */
export const LOGO_FILES = ['logo.svg', 'logo.png'].map((name) => path.join(ROOT, 'assets', 'brand', name));
export const FEED_SIZE = { width: 1080, height: 1350 };
export const STORY_SIZE = { width: 1080, height: 1920 };
/** The number in the caption's WhatsApp line (CNT-02), written the way Egyptians dial it */
export const WHATSAPP_NUMBER = '01211117218';

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

export interface FeedOptions {
  entityNameMode: EntityNameMode;
  /** The sector image's file (CNT-04); null shows a plain placeholder */
  image: string | null;
}

/** What the post says, each value from the API, only formatted as the caption formats it */
export interface FeedText {
  badge: string;
  title: string;
  sub: string;
  /** A locked card stands in for what only subscribers see (CNT-07) */
  cards: { label: string; value: string; locked?: true }[];
  /** A paid tender's teaser: the "للمشتركين" lock badge */
  lock: boolean;
  site: string;
  whatsapp: string;
}

/** A teaser's locked card, in place of the deposit (ADR-007) */
export const LOCKED_CARD = { label: 'التأمين والكراسة', value: 'للمشتركين', locked: true } as const;

export function feedText(tender: Tender, entityNameMode: EntityNameMode): FeedText {
  if (tender.access === 'paid') return teaserText(tender);
  const entity = (entityNameMode === 'real' ? text(tender.entity) : null) ?? GENERIC_ENTITY;
  // Formatted as the caption formats it: an unknown currency is left out, the amount stays (RV14-05).
  const money = (label: string, value: Money | null) =>
    value === null ? null : { label, value: [amount(value.amount), text(value.currency)].filter(Boolean).join(' ') };
  const city = text(tender.city);
  // The caption's date, its weekday moved to the label so the date fits the card.
  const [weekday, ...date] = longDate(tender.deadline).split(' ');
  const cards = [
    city && { label: 'المحافظة', value: city },
    { label: `آخر موعد · ${weekday}`, value: date.join(' ') },
    // The deposit when there is one, else the booklet's price (the approved design has room for three cards).
    money('التأمين', tender.deposit) ?? money('سعر الكراسة', tender.document_price),
  ].filter((card): card is { label: string; value: string } => Boolean(card));
  return {
    badge: text(tender.type) ?? GENERIC_TYPE,
    title: text(tender.title) ?? '',
    sub: [entity, text(tender.sector)].filter(Boolean).join(' · '),
    cards,
    lock: false,
    site: new URL(tender.public_url).host,
    whatsapp: WHATSAPP_NUMBER,
  };
}

/** A paid tender's teaser (CNT-07): only the fields the site sends for it; its entity, deposit and booklet are locked */
function teaserText(tender: Tender): FeedText {
  refuseHiddenFields(tender);
  const city = text(tender.city);
  const [weekday, ...date] = longDate(tender.deadline).split(' ');
  return {
    badge: text(tender.type) ?? GENERIC_TYPE,
    title: text(tender.title) ?? '',
    sub: text(tender.sector) ?? '',
    cards: [...(city ? [{ label: 'المحافظة', value: city }] : []), { label: `آخر موعد · ${weekday}`, value: date.join(' ') }, { ...LOCKED_CARD }],
    lock: true,
    site: new URL(tender.public_url).host,
    whatsapp: WHATSAPP_NUMBER,
  };
}

const LOCK_ICON =
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2h-1V6a5 5 0 0 0-5-5zm-3 8V6a3 3 0 0 1 6 0v3H9zm3 4a2 2 0 0 1 1 3.73V19h-2v-2.27A2 2 0 0 1 12 13z"/></svg>';

/** The template filled for one tender, ready to render */
export function feedHtml(tender: Tender, options: FeedOptions): string {
  return tenderHtml(FEED_TEMPLATE, tender, options);
}

/** The story template filled for one tender with the same values as its post (EXT-01), ready to render at STORY_SIZE */
export function storyHtml(tender: Tender, options: FeedOptions): string {
  return tenderHtml(STORY_TEMPLATE, tender, options);
}

function tenderHtml(template: string, tender: Tender, options: FeedOptions): string {
  const t = feedText(tender, options.entityNameMode);
  const slots: Record<string, string> = {
    ...brandSlots(),
    photo: options.image ? `<img src="${dataUrl(options.image)}" alt="">` : '<div class="placeholder">مناقصات مصر</div>',
    cards: t.cards
      .map((c) => `<div class="card${c.locked ? ' locked' : ''}"><div class="k">${escapeHtml(c.label)}</div><div class="v">${c.locked ? LOCK_ICON : ''}${escapeHtml(c.value)}</div></div>`)
      .join(''),
    lock: t.lock ? `<span class="lock">${LOCK_ICON}للمشتركين</span>` : '',
  };
  const values: Record<string, string> = { badge: t.badge, title: t.title, sub: t.sub, site: t.site, whatsapp: t.whatsapp };
  return fillTemplate(template, slots, values);
}

/** The font and the logo every post template embeds */
export function brandSlots(): { font: string; logo: string } {
  const logo = LOGO_FILES.find((file) => existsSync(file));
  return {
    font: fontData(),
    logo: logo ? `<img src="${dataUrl(logo)}" alt="">` : '<div class="wordmark">مناقصات <span>مصر</span></div>',
  };
}

/**
 * Fills a post template: a slot in three braces with markup the code built, one in two braces with text (escaped).
 * One pass over the template only: braces in an API value are never read as a slot (RV14-01).
 */
export function fillTemplate(file: string, slots: Record<string, string>, values: Record<string, string>): string {
  return readFileSync(file, 'utf8').replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g, (_, markup?: string, plain?: string) =>
    markup !== undefined ? slot(slots, markup) : escapeHtml(slot(values, plain!)),
  );
}


/** The post's text cannot be shown whole: it is not made rather than shown cut. */
export class RenderError extends Error {}

export interface Renderer {
  /**
   * The post as a PNG of `size` (FEED_SIZE by default; STORY_SIZE for a story), and how many lines its title takes;
   * RenderError when its text cannot be shown
   */
  render(html: string, size?: { width: number; height: number }): Promise<{ png: Buffer; titleLines: number }>;
  close(): Promise<void>;
}

/** One browser for many posts; close it when done. */
export async function createRenderer(): Promise<Renderer> {
  const browser: Browser = await chromium.launch();
  return {
    async render(html, size = FEED_SIZE) {
      const page = await browser.newPage({ viewport: size, deviceScaleFactor: 1 });
      try {
        await page.setContent(html, { waitUntil: 'load' });
        // Strings, not functions: the page's code runs in the browser, outside this project's types.
        await page.evaluate('document.fonts.ready.then(() => true)');
        const fit = (await page.evaluate('fitPost()')) as { titleLines: number; problems: string[] };
        if (fit.problems.length > 0) throw new RenderError(`The post cannot show its text: ${fit.problems.join('; ')}`);
        const titleLines = fit.titleLines;
        return { png: await page.screenshot({ type: 'png' }), titleLines };
      } finally {
        await page.close();
      }
    },
    close: () => browser.close(),
  };
}

let font: string | undefined;
function fontData(): string {
  font ??= readFileSync(FONT_FILE).toString('base64');
  return font;
}

function dataUrl(file: string): string {
  const mime = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`;
}

function slot(slots: Record<string, string>, name: string): string {
  const value = slots[name];
  if (value === undefined) throw new Error(`The post template has an unknown slot "${name}"`);
  return value;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
