import { rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HiddenFieldsError } from '../src/tenders/content/caption.ts';
import { DESIGNS } from '../src/tenders/render/designs.ts';
import { createRenderer, FEED_SIZE, feedHtml, feedText, fullHtml, RenderError, type Renderer, STORY_SIZE, storyHtml, WHATSAPP_NUMBER } from '../src/tenders/render/feed.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';

/** A 2×3 portrait PNG, as the image API's 1024×1536 is (CNT-16) */
const PORTRAIT_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGMQUHAAIgYUCgAahQKhfGljhgAAAABJRU5ErkJggg==';

const egp = (amount: number) => ({ amount, currency: 'ج.م' });

const example = (over: Partial<Tender> = {}) =>
  tender({
    id: 184233,
    title: 'توريد أجهزة كمبيوتر ومستلزماتها',
    type: 'مناقصة عامة',
    sector: 'أجهزة حاسب وبرمجيات',
    entity: 'الهيئة القومية للأنفاق',
    city: 'القاهرة',
    deposit: egp(50000),
    document_price: egp(500),
    deadline: '2026-12-10',
    public_url: 'https://tenderegypt.com/s/184233',
    ...over,
  });

/** The contract's example as a paid tender: the site sends no entity, deposit, booklet or details (ADR-007) */
const paidExample = (over: Partial<Tender> = {}) =>
  example({ details: null, entity: null, deposit: null, document_price: null, access: 'paid', ...over });

const LONG_TITLE =
  'توريد وتركيب وتشغيل وصيانة محطة معالجة مياه الصرف الصحي بقرية الرياينة مركز أبو تيج محافظة أسيوط شاملة الأعمال المدنية والكهروميكانيكية والتجارب';
const LONG_CITY = 'مدينة السادس من أكتوبر الجديدة';

const inA = { image: null, design: 'a' } as const;

/** The text a reader sees: the body without its script, tags removed, entities decoded. */
function shownText(html: string): string {
  const body = html.slice(html.indexOf('<body'), html.lastIndexOf('<script>'));
  return body
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ');
}

const numbers = (html: string) => shownText(html).match(/\d[\d,.]*\d|\d/g);

/** PNG width and height from its header */
const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

describe('CNT-15 the post shows only a hook, the city and the deadline (ADR-058)', () => {
  it('takes the title as the hook, the city, the deadline and the site, from the API', () => {
    expect(feedText(example())).toEqual({
      hook: 'توريد أجهزة كمبيوتر ومستلزماتها',
      city: 'القاهرة',
      date: 'الخميس 10 ديسمبر',
      weekday: 'الخميس',
      day: '10',
      month: 'ديسمبر',
      site: 'tenderegypt.com',
    });
  });

  it('takes the type, then the generic type, as the hook when there is no title, and no city for an unknown one', () => {
    expect(feedText(example({ title: ' ', city: 'غير محدد' }))).toMatchObject({ hook: 'مناقصة عامة', city: null });
    expect(feedText(example({ title: '', type: null })).hook).toBe('عملية');
  });

  it.each(DESIGNS)('design %s, post and story: the hook, city, deadline and site, and nothing more', (design) => {
    for (const html of [feedHtml(example(), { image: null, design }), storyHtml(example(), { image: null, design })]) {
      const shown = shownText(html);
      for (const value of ['توريد أجهزة كمبيوتر ومستلزماتها', 'القاهرة', '10', 'ديسمبر', 'tenderegypt.com']) expect(shown).toContain(value);
      // No entity, sector, deposit or booklet price, no WhatsApp number (in the caption only), no subscriber wording.
      for (const hidden of ['الهيئة القومية للأنفاق', 'أجهزة حاسب وبرمجيات', '50,000', '500', WHATSAPP_NUMBER, 'مشترك']) expect(shown).not.toContain(hidden);
      // The only number shown is the API's deadline, with no Arabic-Indic digits (RV14-06).
      expect(numbers(html)).toEqual(['10']);
      expect(shown).not.toMatch(/[٠-٩۰-۹]/);
    }
  });

  it.each(DESIGNS)('design %s: a tender with no city shows only its deadline', (design) => {
    const html = feedHtml(example({ city: null }), { image: null, design });
    expect(html).toMatch(/<body class="[^"]*\bno-city\b/);
    expect(feedHtml(example(), { image: null, design })).not.toMatch(/<body class="[^"]*\bno-city\b/);
  });

  it('marks the story, so the same template is laid out tall (EXT-01, ADR-051)', () => {
    expect(storyHtml(example(), inA)).toMatch(/<body class="[^"]*\bstory\b/);
    expect(feedHtml(example(), inA)).not.toMatch(/<body class="[^"]*\bstory\b/);
  });

  it('escapes the API text, so a tag in a title is shown as text', () => {
    const html = feedHtml(example({ title: 'صيانة <b>مباني</b> & "أسوار"' }), inA);
    expect(html).not.toContain('<b>مباني</b>');
    expect(shownText(html)).toContain('صيانة <b>مباني</b> & "أسوار"');
  });

  it('never reads braces in an API value as a slot (RV14-01)', () => {
    const shown = shownText(feedHtml(example({ city: 'مدينة {{hook}}', title: 'توريد {{{head}}} {{missing}}' }), inA));
    expect(shown).toContain('مدينة {{hook}}');
    expect(shown).toContain('توريد {{{head}}} {{missing}}');
  });
});

describe('CNT-15 a paid tender looks the same, with no subscriber wording', () => {
  it.each(DESIGNS)('design %s: the hook, city and deadline, no lock and no "مشترك"', (design) => {
    for (const html of [feedHtml(paidExample(), { image: null, design }), storyHtml(paidExample(), { image: null, design })]) {
      const shown = shownText(html);
      expect(shown).toContain('توريد أجهزة كمبيوتر ومستلزماتها');
      expect(shown).not.toMatch(/مشترك|🔒/);
      expect(numbers(html)).toEqual(['10']);
    }
  });

  it('refuses a paid tender that came with a hidden field (ADR-007)', () => {
    expect(() => feedHtml(paidExample({ deposit: egp(50000) }), inA)).toThrow(HiddenFieldsError);
    expect(() => storyHtml(paidExample({ entity: 'جهة' }), inA)).toThrow(HiddenFieldsError);
  });
});

describe('CNT-03 the image', () => {
  it('shows the placeholder while there is no sector image, with the "صورة توضيحية" label', () => {
    const html = feedHtml(example(), inA);
    expect(html).toContain('class="placeholder"');
    expect(shownText(html)).toContain('صورة توضيحية');
  });

  it('embeds the sector image when given one', () => {
    const file = path.join(os.tmpdir(), `cnt03-${process.pid}.png`);
    writeFileSync(file, Buffer.from('89504e470d0a1a0a', 'hex'));
    const html = feedHtml(example(), { image: file, design: 'b' });
    expect(html).toContain('<img src="data:image/png;base64,iVBORw0KGgo=" alt="">');
    expect(html).not.toContain('class="placeholder"');
  });
});

describe('CNT-15 rendering every design', () => {
  let renderer: Renderer;
  beforeAll(async () => {
    renderer = await createRenderer();
  }, 60_000);
  afterAll(async () => {
    await renderer?.close();
  });

  it.each(DESIGNS)('design %s: the post at 1080×1350 and the story at 1080×1920, a long title and a long city kept whole', async (design) => {
    for (const t of [example(), example({ title: LONG_TITLE, city: LONG_CITY }), paidExample({ city: null })]) {
      const post = await renderer.render(feedHtml(t, { image: null, design }));
      expect(size(post.png)).toEqual(FEED_SIZE);
      expect(post.titleLines).toBeGreaterThanOrEqual(1);
      expect(post.titleLines).toBeLessThanOrEqual(3);
      const story = await renderer.render(storyHtml(t, { image: null, design }), STORY_SIZE);
      expect(size(story.png)).toEqual(STORY_SIZE);
      expect(story.titleLines).toBeLessThanOrEqual(3);
    }
  }, 60_000);

  it('refuses a post whose text cannot be shown whole, and still renders the next one (RV14-03, RV14-07)', async () => {
    await expect(renderer.render(feedHtml(example({ title: 'ك'.repeat(400) }), inA))).rejects.toThrow(RenderError);
    await expect(renderer.render(storyHtml(example({ title: 'ك'.repeat(400) }), inA), STORY_SIZE)).rejects.toThrow(RenderError);
    await expect(renderer.render('<html><body></body></html>')).rejects.toThrow(/fitPost/);
    const { png } = await renderer.render(feedHtml(example(), inA));
    expect(size(png)).toEqual(FEED_SIZE);
  });

  it("CNT-16: the AI's whole portrait image in its frame, in the post and in the story; refused when it does not load", async () => {
    const image = path.join(os.tmpdir(), `tendershare-full-${process.pid}.png`);
    writeFileSync(image, Buffer.from(PORTRAIT_PNG, 'base64'));
    expect(size((await renderer.render(fullHtml(image, false))).png)).toEqual(FEED_SIZE);
    expect(size((await renderer.render(fullHtml(image, true), STORY_SIZE)).png)).toEqual(STORY_SIZE);
    const broken = path.join(os.tmpdir(), `tendershare-broken-${process.pid}.png`);
    writeFileSync(broken, 'not an image');
    await expect(renderer.render(fullHtml(broken, false))).rejects.toThrow("the AI's image did not load");
    rmSync(image);
    rmSync(broken);
  });

  it("CNT-16 RV65-02: refuses an image the API's check passed, a JPEG's start and end with nothing whole between", async () => {
    const corrupt = path.join(os.tmpdir(), `tendershare-corrupt-${process.pid}.jpg`);
    writeFileSync(corrupt, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('not a picture'.repeat(20)), Buffer.from([0xff, 0xd9])]));
    await expect(renderer.render(fullHtml(corrupt, false))).rejects.toThrow(RenderError);
    rmSync(corrupt);
  });

  it("CNT-16 RV65-04: shows the AI's image whole, never cut: the whole post's height, and the story's safe area; the logo on its top-right corner", async () => {
    const image = path.join(os.tmpdir(), `tendershare-geometry-${process.pid}.png`);
    writeFileSync(image, Buffer.from(PORTRAIT_PNG, 'base64'));
    const browser = await chromium.launch();
    try {
      // The story's top 250 and bottom 300 pixels lie under the platforms' bars, as in the designs (EXT-01).
      for (const [story, size, top, bottom] of [[false, FEED_SIZE, 0, FEED_SIZE.height], [true, STORY_SIZE, 250, STORY_SIZE.height - 300]] as const) {
        const page = await browser.newPage({ viewport: size });
        await page.setContent(fullHtml(image, story), { waitUntil: 'load' });
        const box = (await page.evaluate(`(() => {
          const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
          return { image: r('.frame img'), logo: r('.logo') };
        })()`)) as Record<'image' | 'logo', { left: number; top: number; right: number; bottom: number }>;
        await page.close();
        const { image: shown, logo } = box;
        // Its own 2:3, top to bottom of the area, in the middle: nothing of it is outside the page.
        expect([shown.top, shown.bottom]).toEqual([top, bottom]);
        expect((shown.right - shown.left) / (shown.bottom - shown.top)).toBeCloseTo(2 / 3, 2);
        expect(shown.left).toBeGreaterThan(0);
        expect(shown.left + shown.right).toBeCloseTo(size.width, 0);
        // The logo in the top-right corner the prompt leaves empty.
        expect(logo.top).toBeGreaterThan(shown.top);
        expect(logo.right).toBeLessThan(shown.right);
        expect(logo.left).toBeGreaterThan((shown.left + shown.right) / 2);
        expect(logo.bottom).toBeLessThan(shown.top + (shown.bottom - shown.top) / 8);
      }
    } finally {
      await browser.close();
      rmSync(image);
    }
  });
});

// Runs in the page: the hook's lines counted from the text's own boxes, apart from fitPost(); and the words of the hook
// and the values that are split over two lines, from each word's own boxes (RV63-04).
const MEASURE = `(() => {
  const hook = document.querySelector('.hook');
  const range = document.createRange();
  range.selectNodeContents(hook);
  const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 10)));
  const values = [...document.querySelectorAll('.v')].filter((v) => v.offsetParent);
  const split = [];
  for (const el of [hook, ...values]) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const m of node.textContent.matchAll(/\\S+/g)) {
        const word = document.createRange();
        word.setStart(node, m.index);
        word.setEnd(node, m.index + m[0].length);
        if (new Set([...word.getClientRects()].map((r) => Math.round(r.top / 10))).size > 1) split.push(m[0]);
      }
    }
  }
  return { lines: tops.size, hook: hook.textContent, values: values.map((v) => v.textContent), split };
})()`;

async function fitted(browser: Browser, html: string, viewport = FEED_SIZE) {
  const page = await browser.newPage({ viewport });
  try {
    await page.setContent(html);
    await page.evaluate('document.fonts.ready.then(() => true)');
    const fit = (await page.evaluate('fitPost()')) as { titleLines: number; problems: string[] };
    const seen = (await page.evaluate(MEASURE)) as { lines: number; hook: string; values: string[]; split: string[] };
    return { fit, seen };
  } finally {
    await page.close();
  }
}

describe('CNT-15 fitting the hook', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  it.each(DESIGNS)('design %s: counts the hook lines right and cuts a long one only between whole words (RV14-02, RV14-07)', async (design) => {
    const title = `${LONG_TITLE} رقم 1250 لسنة 2026 بقيمة 3,500,000 ${LONG_TITLE}`;
    const { fit, seen } = await fitted(browser, feedHtml(example({ title }), { image: null, design }));
    expect(fit.problems).toEqual([]);
    expect(seen.lines).toBe(fit.titleLines);
    expect(seen.hook.endsWith(' …')).toBe(true);
    expect(title.startsWith(`${seen.hook.slice(0, -2)} `)).toBe(true);
  });

  it.each(DESIGNS)('design %s: never splits a long word or number over two lines in the post or its story (RV63-04)', async (design) => {
    const word = 'والاستشاراتالهندسيةوالتصميمات';
    const title = `توريد ${word} رقم 12345678901234567890 لمبنى الإدارة`;
    for (const [html, size] of [[feedHtml(example({ title }), { image: null, design }), FEED_SIZE], [storyHtml(example({ title }), { image: null, design }), STORY_SIZE]] as const) {
      const { fit, seen } = await fitted(browser, html, size);
      expect(seen.split).toEqual([]);
      // Shown whole, or refused: never cut inside it.
      if (fit.problems.length === 0) expect(seen.hook).toContain(word);
    }
    // One word too wide for any size is refused, not broken.
    const { fit, seen } = await fitted(browser, feedHtml(example({ title: 'ك'.repeat(60) }), { image: null, design }));
    expect(fit.problems).toContain('the title does not fit');
    expect(seen.split).toEqual([]);
  });

  it.each(DESIGNS)("design %s: refuses a site's address too long for its line rather than let it leave the post (RV63-04, second read)", async (design) => {
    const long = example({ public_url: `https://${'tenders'.repeat(24)}.example.com/s/184233` });
    for (const [html, size] of [[feedHtml(long, { image: null, design }), FEED_SIZE], [storyHtml(long, { image: null, design }), STORY_SIZE]] as const) {
      const { fit } = await fitted(browser, html, size);
      expect(fit.problems).toContain("the post's parts do not fit its page");
    }
  });

  it.each(DESIGNS)('design %s: shows a long city and the deadline whole (RV14-04)', async (design) => {
    const { fit, seen } = await fitted(browser, feedHtml(example({ city: LONG_CITY }), { image: null, design }));
    expect(fit.problems).toEqual([]);
    expect(seen.values).toContain(LONG_CITY);
    expect(seen.split).toEqual([]);
  });
});
