import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GENERIC_ENTITY, HiddenFieldsError } from '../src/tenders/content/caption.ts';
import { createRenderer, feedHtml, feedText, LOCKED_CARD, RenderError, type Renderer, STORY_SIZE, storyHtml, WHATSAPP_NUMBER } from '../src/tenders/render/feed.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';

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

const LONG_TITLE =
  'توريد وتركيب وتشغيل وصيانة محطة معالجة مياه الصرف الصحي بقرية الرياينة مركز أبو تيج محافظة أسيوط شاملة الأعمال المدنية والكهروميكانيكية والتجارب';

const plain = { entityNameMode: 'real' as const, image: null };

/** The text a reader sees: the body without its style and script, tags removed, entities decoded. */
function shownText(html: string): string {
  const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>'));
  return body
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ');
}

/** PNG width and height from its header */
const size = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

describe('CNT-03 the post shows only the API values', () => {
  it('puts the type, title, entity, sector, city, deadline, deposit and site on the post', () => {
    expect(feedText(example(), 'real')).toEqual({
      badge: 'مناقصة عامة',
      title: 'توريد أجهزة كمبيوتر ومستلزماتها',
      sub: 'الهيئة القومية للأنفاق · أجهزة حاسب وبرمجيات',
      cards: [
        { label: 'المحافظة', value: 'القاهرة' },
        { label: 'آخر موعد · الخميس', value: '10 ديسمبر 2026' },
        { label: 'التأمين', value: '50,000 ج.م' },
      ],
      lock: false,
      site: 'tenderegypt.com',
      whatsapp: '01211117218',
    });
  });

  it.each([
    ['the deposit', { deposit: egp(1250000.75) }, ['25', '3', '10', '2026', '1,250,000.75', WHATSAPP_NUMBER]],
    ['the booklet price', { deposit: null, document_price: egp(1500.5), deadline: '2027-01-05' }, ['25', '3', '5', '2027', '1,500.5', WHATSAPP_NUMBER]],
  ])('shows exactly the API numbers, in order, with %s, and no Arabic-Indic digits (RV14-06)', (_, over, expected) => {
    const shown = shownText(feedHtml(example({ title: 'توريد 25 جهاز تكييف لمبنى 3', ...over }), plain));
    expect(shown.match(/\d[\d,.]*\d|\d/g)).toEqual(expected);
    expect(shown).not.toMatch(/[٠-٩۰-۹]/);
  });

  it('shows the booklet price when there is no deposit', () => {
    expect(feedText(example({ deposit: null }), 'real').cards.at(-1)).toEqual({ label: 'سعر الكراسة', value: '500 ج.م' });
  });

  it('leaves out an unknown currency and keeps the amount, as the caption does (RV14-05)', () => {
    const t = example({ deposit: { amount: 500, currency: 'غير محدد' } });
    expect(feedText(t, 'real').cards.at(-1)).toEqual({ label: 'التأمين', value: '500' });
  });

  it('drops the card of a missing city, or of a missing deposit and booklet price, instead of writing "غير محدد"', () => {
    const { cards } = feedText(example({ city: 'غير محدد', deposit: null, document_price: null }), 'real');
    expect(cards).toEqual([{ label: 'آخر موعد · الخميس', value: '10 ديسمبر 2026' }]);
  });

  it('uses the generic type and leaves out an unknown sector', () => {
    const t = feedText(example({ type: null, sector: ' ' }), 'real');
    expect(t.badge).toBe('عملية');
    expect(t.sub).toBe('الهيئة القومية للأنفاق');
  });

  it('writes the generic entity when the entity name is hidden', () => {
    const t = example();
    expect(feedText(t, 'generic').sub).toBe(`${GENERIC_ENTITY} · أجهزة حاسب وبرمجيات`);
    expect(feedHtml(t, { entityNameMode: 'generic', image: null })).not.toContain('الهيئة القومية للأنفاق');
  });

  it('escapes the API text, so a tag in a title is shown as text', () => {
    const html = feedHtml(example({ title: 'صيانة <b>مباني</b> & "أسوار"' }), plain);
    expect(html).not.toContain('<b>مباني</b>');
    expect(shownText(html)).toContain('صيانة <b>مباني</b> & "أسوار"');
  });

  it('never reads braces in an API value as a slot (RV14-01)', () => {
    const shown = shownText(feedHtml(example({ city: 'مدينة {{title}}', entity: 'جهة {{{font}}} {{missing}}' }), plain));
    expect(shown).toContain('مدينة {{title}}');
    expect(shown).toContain('جهة {{{font}}} {{missing}}');
    expect(shown.split('توريد أجهزة كمبيوتر ومستلزماتها')).toHaveLength(2);
  });
});

describe('CNT-03 the image', () => {
  it('shows the placeholder while there is no sector image, with the "صورة توضيحية" label', () => {
    const html = feedHtml(example(), plain);
    expect(html).toContain('class="placeholder"');
    expect(shownText(html)).toContain('صورة توضيحية');
  });

  it('embeds the sector image when given one', () => {
    const file = path.join(os.tmpdir(), `cnt03-${process.pid}.png`);
    writeFileSync(file, Buffer.from('89504e470d0a1a0a', 'hex'));
    const html = feedHtml(example(), { entityNameMode: 'real', image: file });
    expect(html).toContain('<img src="data:image/png;base64,iVBORw0KGgo=" alt="">');
    expect(html).not.toContain('class="placeholder"');
  });
});

describe('CNT-03 rendering', () => {
  let renderer: Renderer;
  beforeAll(async () => {
    renderer = await createRenderer();
  }, 60_000);
  afterAll(async () => {
    await renderer?.close();
  });

  it('renders a 1080×1350 PNG', async () => {
    const { png, titleLines } = await renderer.render(feedHtml(example(), plain));
    expect(size(png)).toEqual({ width: 1080, height: 1350 });
    expect(titleLines).toBeGreaterThanOrEqual(1);
    expect(titleLines).toBeLessThanOrEqual(2);
  });

  it('keeps a long title to two lines at most', async () => {
    const { titleLines } = await renderer.render(feedHtml(example({ title: LONG_TITLE }), plain));
    expect(titleLines).toBe(2);
  });

  it('keeps a short title on one line', async () => {
    const { titleLines } = await renderer.render(feedHtml(example({ title: 'توريد أدوات مكتبية' }), plain));
    expect(titleLines).toBe(1);
  });

  it('refuses a post whose text cannot be shown whole, and still renders the next one (RV14-03, RV14-07)', async () => {
    await expect(renderer.render(feedHtml(example({ title: 'ك'.repeat(400) }), plain))).rejects.toThrow(RenderError);
    await expect(renderer.render('<html><body></body></html>')).rejects.toThrow(/fitPost/);
    const { png } = await renderer.render(feedHtml(example(), plain));
    expect(size(png)).toEqual({ width: 1080, height: 1350 });
  });
});

// Runs in the page: the title's lines counted from the text's own boxes, apart from fitPost().
const MEASURE = `(() => {
  const title = document.querySelector('.title');
  const range = document.createRange();
  range.selectNodeContents(title);
  const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top / 10)));
  const inside = (el) => el.scrollWidth <= el.clientWidth + 1;
  return {
    lines: tops.size,
    title: title.textContent,
    sub: document.querySelector('.sub').textContent,
    whole: [...document.querySelectorAll('.badge, .sub, .card .v')].every(inside),
    values: [...document.querySelectorAll('.card .v')].map((v) => v.textContent),
  };
})()`;

async function fitted(browser: Browser, html: string) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  try {
    await page.setContent(html);
    await page.evaluate('document.fonts.ready.then(() => true)');
    const fit = (await page.evaluate('fitPost()')) as { titleLines: number; problems: string[] };
    const seen = (await page.evaluate(MEASURE)) as { lines: number; title: string; sub: string; whole: boolean; values: string[] };
    return { fit, seen };
  } finally {
    await page.close();
  }
}

describe('CNT-03 fitting the text', () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
  });

  it('counts the title lines right and cuts a long title only between whole words (RV14-02, RV14-07)', async () => {
    const title = `${LONG_TITLE} رقم 1250 لسنة 2026 بقيمة 3,500,000`;
    const { fit, seen } = await fitted(browser, feedHtml(example({ title }), plain));
    expect(fit).toEqual({ titleLines: 2, problems: [] });
    expect(seen.lines).toBe(2);
    expect(seen.title.endsWith(' …')).toBe(true);
    expect(title.startsWith(`${seen.title.slice(0, -2)} `)).toBe(true);
  });

  it('cuts a long sub-line and a long type only between whole words, inside their boxes', async () => {
    const t = example({
      entity: 'الهيئة العامة لتعاونيات البناء والإسكان بمحافظة الإسكندرية فرع 12 قطاع 7',
      type: 'مناقصة عامة محلية بنظام المظروفين الفني والمالي',
    });
    const { fit, seen } = await fitted(browser, feedHtml(t, plain));
    expect(fit.problems).toEqual([]);
    expect(seen.whole).toBe(true);
    expect(feedText(t, 'real').sub.startsWith(seen.sub.replace(/ …$/, ''))).toBe(true);
  });

  it('shows a long amount and a long city whole in their cards (RV14-04)', async () => {
    const t = example({ city: 'مدينة السادس من أكتوبر الجديدة', deposit: egp(123456789012.75) });
    const { fit, seen } = await fitted(browser, feedHtml(t, plain));
    expect(fit.problems).toEqual([]);
    expect(seen.whole).toBe(true);
    expect(seen.values).toEqual(['مدينة السادس من أكتوبر الجديدة', '10 ديسمبر 2026', '123,456,789,012.75 ج.م']);
  });
});

/** The contract's example as a paid tender: the site sends no entity, deposit, booklet or details (ADR-007) */
const paidExample = (over: Partial<Tender> = {}) =>
  example({ details: null, entity: null, deposit: null, document_price: null, access: 'paid', ...over });

describe('CNT-07 the teaser design', () => {
  it('shows the type, title, sector, city and deadline, the lock badge, and a locked card in place of the deposit', () => {
    expect(feedText(paidExample(), 'real')).toEqual({
      badge: 'مناقصة عامة',
      title: 'توريد أجهزة كمبيوتر ومستلزماتها',
      sub: 'أجهزة حاسب وبرمجيات',
      cards: [
        { label: 'المحافظة', value: 'القاهرة' },
        { label: 'آخر موعد · الخميس', value: '10 ديسمبر 2026' },
        { label: 'التأمين والكراسة', value: 'للمشتركين', locked: true },
      ],
      lock: true,
      site: 'tenderegypt.com',
      whatsapp: '01211117218',
    });
  });

  it('the page shows no entity (not even the generic one), no amount, and the lock badge and card', () => {
    const html = feedHtml(paidExample(), { entityNameMode: 'generic', image: null });
    const shown = shownText(html);
    expect(shown).not.toContain(GENERIC_ENTITY);
    expect(shown.match(/\d[\d,.]*\d|\d/g)).toEqual(['10', '2026', WHATSAPP_NUMBER]);
    expect(html).toContain('<span class="lock">');
    expect(html).toContain('<div class="card locked">');
    expect(shown).toContain(`${LOCKED_CARD.label} ${LOCKED_CARD.value}`);
    // A free post has neither.
    expect(feedHtml(example(), plain)).not.toMatch(/class="lock"|card locked/);
  });

  it('refuses a paid tender that came with a hidden field (ADR-007)', () => {
    expect(() => feedHtml(paidExample({ deposit: egp(50000) }), plain)).toThrow(HiddenFieldsError);
  });

  it('renders whole, with a long city, at 1080×1350', async () => {
    const renderer = await createRenderer();
    try {
      const { png } = await renderer.render(feedHtml(paidExample({ city: 'مدينة السادس من أكتوبر الجديدة' }), plain));
      expect(size(png)).toEqual({ width: 1080, height: 1350 });
    } finally {
      await renderer.close();
    }
  }, 60_000);
});

describe('EXT-01 the story design (ADR-051)', () => {
  it('shows the same API values as the post, the site and the WhatsApp number, and no number of its own', () => {
    const shown = shownText(storyHtml(example(), plain));
    for (const value of ['مناقصة عامة', 'توريد أجهزة كمبيوتر ومستلزماتها', 'الهيئة القومية للأنفاق', 'القاهرة', '10 ديسمبر 2026', 'tenderegypt.com', WHATSAPP_NUMBER]) {
      expect(shown).toContain(value);
    }
    const numbers = (html: string) => shownText(html).match(/\d[\d,.]*\d|\d/g);
    expect(numbers(storyHtml(example(), plain))).toEqual(numbers(feedHtml(example(), plain)));
  });

  it('the teaser story shows the lock and the locked card, and no entity or amount', () => {
    const html = storyHtml(paidExample(), { entityNameMode: 'generic', image: null });
    const shown = shownText(html);
    expect(shown).not.toContain(GENERIC_ENTITY);
    expect(shown.match(/\d[\d,.]*\d|\d/g)).toEqual(['10', '2026', WHATSAPP_NUMBER]);
    expect(html).toContain('<span class="lock">');
    expect(html).toContain('<div class="card locked">');
    expect(() => storyHtml(paidExample({ deposit: egp(50000) }), plain)).toThrow(HiddenFieldsError);
  });

  describe('rendered', () => {
    let renderer: Renderer;
    beforeAll(async () => {
      renderer = await createRenderer();
    }, 60_000);
    afterAll(async () => {
      await renderer?.close();
    });

    it('renders a 1080×1920 PNG, a long title kept to three lines', async () => {
      const { png, titleLines } = await renderer.render(storyHtml(example({ title: LONG_TITLE }), plain), STORY_SIZE);
      expect(size(png)).toEqual(STORY_SIZE);
      expect(titleLines).toBeLessThanOrEqual(3);
    });

    it('renders the teaser whole, with a long city', async () => {
      const { png } = await renderer.render(storyHtml(paidExample({ city: 'مدينة السادس من أكتوبر الجديدة' }), plain), STORY_SIZE);
      expect(size(png)).toEqual(STORY_SIZE);
    });

    it('refuses a story whose text cannot be shown whole', async () => {
      await expect(renderer.render(storyHtml(example({ title: 'ك'.repeat(400) }), plain), STORY_SIZE)).rejects.toThrow(RenderError);
    });
  });
});
