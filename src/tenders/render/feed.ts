import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { GENERIC_TYPE, longDate, refuseHiddenFields, text } from '../content/caption.ts';
import type { Tender } from '../site/tender.ts';
import { type Design, templateFile, TEMPLATES_DIR } from './designs.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const FONT_FILE = path.join(ROOT, 'assets', 'fonts', 'Cairo.ttf');
/** The company logo; until it is added, the post shows the name as a wordmark */
export const LOGO_FILES = ['logo.svg', 'logo.png'].map((name) => path.join(ROOT, 'assets', 'brand', name));
export const FEED_SIZE = { width: 1080, height: 1350 };
export const STORY_SIZE = { width: 1080, height: 1920 };
/** The number in the caption's WhatsApp line (CNT-02), written the way Egyptians dial it; never on an image (ADR-060) */
export const WHATSAPP_NUMBER = '01211117218';

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

const PIN =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>';
const CLOCK =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M12 6.5V12l3.5 2.2"/></svg>';

export interface FeedOptions {
  /** The sector image's file (CNT-04); null shows a plain placeholder */
  image: string | null;
  /** The post's design (CNT-15, ADR-060) */
  design: Design;
}

/**
 * What a tender's image shows (CNT-15, ADR-058): only the title as the hook, the city and the deadline, each from the
 * API, formatted as the caption formats it. A paid tender's teaser shows the same, so nothing on it is locked.
 */
export interface FeedText {
  hook: string;
  city: string | null;
  /** The deadline without its year: "الأحد 7 ديسمبر" */
  date: string;
  weekday: string;
  day: string;
  month: string;
  site: string;
}

export function feedText(tender: Tender): FeedText {
  // A teaser is made only from the fields the site sends for a paid tender (CNT-07).
  if (tender.access === 'paid') refuseHiddenFields(tender);
  const [weekday = '', day = '', month = ''] = longDate(tender.deadline).split(' ');
  return {
    hook: text(tender.title) ?? text(tender.type) ?? GENERIC_TYPE,
    city: text(tender.city),
    date: `${weekday} ${day} ${month}`,
    weekday,
    day,
    month,
    site: new URL(tender.public_url).host,
  };
}

/** The design's tender template filled for one tender, ready to render */
export function feedHtml(tender: Tender, options: FeedOptions): string {
  return tenderHtml(false, tender, options);
}

/** The same design laid out tall for the tender's story (EXT-01), ready to render at STORY_SIZE */
export function storyHtml(tender: Tender, options: FeedOptions): string {
  return tenderHtml(true, tender, options);
}

function tenderHtml(story: boolean, tender: Tender, options: FeedOptions): string {
  const t = feedText(tender);
  const slots = {
    ...brandSlots(),
    classes: pageClasses(story, t.city === null ? ['no-city'] : []),
    photo: options.image ? `<img src="${dataUrl(options.image)}" alt="">` : '<div class="placeholder">مناقصات مصر</div>',
  };
  const { hook, date, weekday, day, month, site } = t;
  return fillTemplate(templateFile(options.design, 'tender'), slots, { hook, city: t.city ?? '', date, weekday, day, month, site });
}

/**
 * A tender's post whose whole image the image API made (CNT-16, ADR-059): the image with the logo, for the post, or
 * with `story` for its story; ready to render. The text is the AI's, so nothing is fitted.
 */
export function fullHtml(image: string, story: boolean): string {
  const { head, logo } = brandSlots();
  const slots = { head, logo, classes: pageClasses(story), photo: `<img src="${dataUrl(image)}" alt="">` };
  return fillTemplate(path.join(TEMPLATES_DIR, 'full.html'), slots, {});
}

/** The body's classes: "story" lays a design out tall */
export function pageClasses(story: boolean, more: string[] = []): string {
  return [...(story ? ['story'] : []), ...more].join(' ');
}

/** What every post template embeds: the font with the shared styles, the logo, the fitting script and the icons */
export function brandSlots(): { head: string; logo: string; fit: string; pin: string; clock: string } {
  const logo = LOGO_FILES.find((file) => existsSync(file));
  return {
    head: `<style>@font-face { font-family: 'Cairo'; src: url(data:font/ttf;base64,${fontData()}) format('truetype'); font-weight: 200 1000; } ${shared('base.css')}</style>`,
    logo: logo ? `<img src="${dataUrl(logo)}" alt="">` : '<div class="wordmark">مناقصات <span>مصر</span></div>',
    fit: `<script>${shared('fit.js')}</script>`,
    pin: PIN,
    clock: CLOCK,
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

/** base.css or fit.js, read once */
const sharedFiles = new Map<string, string>();
function shared(name: string): string {
  if (!sharedFiles.has(name)) sharedFiles.set(name, readFileSync(path.join(TEMPLATES_DIR, name), 'utf8'));
  return sharedFiles.get(name)!;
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
