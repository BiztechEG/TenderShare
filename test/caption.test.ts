import { describe, expect, it } from 'vitest';
import { captionOver } from '../src/engine/caption-limits.ts';
import type { Follow, FollowAccounts } from '../src/config.ts';
import { PLATFORM_NAMES } from '../src/engine/platforms.ts';
import {
  ALT_TEXT_MAX,
  buildAltText,
  buildArchiveAltText,
  buildArchiveCaption,
  buildCaption,
  captionFor,
  cityHashtag,
  buildDigestCaption,
  CTA_LINE,
  FOLLOW_HUB_OPENING,
  FOLLOW_OPENING,
  followLine,
  GENERIC_ENTITY,
  HiddenFieldsError,
  longDate,
  openingLines,
  TEASER_CTA,
  TENDER_QUESTIONS,
  tenderQuestion,
  WHATSAPP_LINE,
} from '../src/tenders/content/caption.ts';
import { SECTORS } from '../src/tenders/content/sectors.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';

const egp = (amount: number) => ({ amount, currency: 'ج.م' });

/** The contract's example tender (docs/specs/api-contract.md), in a mapped sector. */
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

const lines = (text: string) => text.split('\n');

describe('CNT-02 CNT-15 the approved template (ADR-058)', () => {
  const QUESTION = 'تعرف حد ممكن يستفيد من الفرصة دي؟ منشنه في كومنت 👇';

  it('writes every line of the template, in its order: no money line, a question before the call', () => {
    expect(buildCaption(example(), 'real').feed).toBe(
      [
        '⚡ مناقصة عامة | أجهزة حاسب وبرمجيات | القاهرة',
        'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر ومستلزماتها.',
        '📅 متاحة لحد: الخميس 10 ديسمبر 2026',
        'مناسبة لشركات الكمبيوتر والبرمجيات',
        QUESTION,
        'التفاصيل كاملة مجانًا على موقعنا 👇',
        'https://tenderegypt.com/s/184233',
        '💬 واتساب: wa.me/201211117218',
        '#مناقصات_مصر #برمجيات #مناقصات_القاهرة #مناقصات',
      ].join('\n'),
    );
  });

  it('CNT-15 gives WhatsApp the feed without the question, and Telegram without the question and the hashtag line', () => {
    const caption = buildCaption(example(), 'real');
    const all = lines(caption.feed);
    expect(caption.whatsapp).toBe(all.filter((l) => l !== QUESTION).join('\n'));
    expect(caption.telegram).toBe(all.slice(0, -1).filter((l) => l !== QUESTION).join('\n'));
    expect(caption.telegram).not.toContain('#');
    expect(caption.telegram).not.toContain('كومنت');
  });

  it('CNT-15 each platform takes its own form', () => {
    const caption = buildCaption(example(), 'real');
    expect(captionFor(caption, 'telegram')).toBe(caption.telegram);
    expect(captionFor(caption, 'whatsapp')).toBe(caption.whatsapp);
    for (const p of ['facebook', 'instagram', 'linkedin'] as const) expect(captionFor(caption, p)).toBe(caption.feed);
  });

  it('CNT-15 the question is picked by the tender ID, so the next tender asks another, and it holds no number', () => {
    expect(new Set([184232, 184233, 184234, 184235].map((id) => tenderQuestion(example({ id }))))).toEqual(new Set(TENDER_QUESTIONS));
    expect(tenderQuestion(example())).toBe(QUESTION);
    for (const q of TENDER_QUESTIONS) expect(q).not.toMatch(/[0-9٠-٩]/);
  });

  it('drops the period the title already ends with, so the sentence has one', () => {
    expect(buildCaption(example({ title: 'توريد أجهزة كمبيوتر .' }), 'real').feed).toContain(' لتوريد أجهزة كمبيوتر.\n');
  });

  it('collapses the spaces of the API values, so a sector sent with two spaces still finds its wording', () => {
    const { feed } = buildCaption(example({ sector: 'وسائل النقل  والانتقال', city: '  الجيزة ' }), 'real');
    expect(feed).toContain('⚡ مناقصة عامة | وسائل النقل والانتقال | الجيزة\n');
    expect(feed).toContain(' #مناقصات_الجيزة ');
    expect(feed).toContain(SECTORS['وسائل النقل والانتقال']!.audience);
  });
});

describe('CNT-02 a value the API does not have', () => {
  it('CNT-14 drops the city from the first line and the hashtags', () => {
    const { feed } = buildCaption(example({ city: null }), 'real');
    expect(lines(feed)[0]).toBe('⚡ مناقصة عامة | أجهزة حاسب وبرمجيات');
    expect(lines(feed).at(-1)).toBe('#مناقصات_مصر #برمجيات #مناقصات');
  });

  it('CNT-15 writes no deposit or booklet price: they are left for the site', () => {
    const { feed } = buildCaption(example(), 'real');
    expect(feed).not.toContain('💰');
    expect(feed).not.toContain('50,000');
    expect(feed).not.toContain('الكراسة');
  });

  it('drops the missing part of the first line, and the whole line when type, sector and city are all missing', () => {
    expect(lines(buildCaption(example({ sector: null }), 'real').feed)[0]).toBe('⚡ مناقصة عامة | القاهرة');
    expect(lines(buildCaption(example({ type: null }), 'real').feed)[0]).toBe('⚡ أجهزة حاسب وبرمجيات | القاهرة');
    expect(lines(buildCaption(example({ type: null, sector: null }), 'real').feed)[0]).toBe('⚡ القاهرة');
    expect(buildCaption(example({ type: null, sector: null, city: null }), 'real').feed).not.toContain('⚡');
  });

  it('says "عملية" in the opening sentence when the type is missing (ADR-018)', () => {
    expect(buildCaption(example({ type: null }), 'real').feed).toContain('\nعملية من الهيئة القومية للأنفاق لتوريد');
  });

  it('drops the "who is it for" line and the sector hashtag for a sector not in the map, or no sector', () => {
    for (const sector of ['قطاع جديد', null]) {
      const { feed } = buildCaption(example({ sector, city: null }), 'real');
      expect(feed).not.toContain('مناسبة ل');
      expect(lines(feed).at(-1)).toBe('#مناقصات_مصر #مناقصات');
    }
  });

  it('never writes "غير محدد": a value written that way, or empty, counts as missing', () => {
    const vague = example({ type: 'غير محدد', sector: ' ', entity: 'غير محدد', city: 'غير  محدد ' });
    const { feed } = buildCaption(vague, 'real');
    expect(feed).not.toContain('غير محدد');
    expect(feed).not.toContain('⚡');
    expect(feed).not.toContain('#مناقصات_غير');
    expect(lines(feed)[0]).toBe(`عملية من ${GENERIC_ENTITY} لتوريد أجهزة كمبيوتر ومستلزماتها.`);
  });

  it('keeps the fixed lines when everything that can be missing is missing', () => {
    const bare = example({ type: null, sector: null, entity: null, city: null, deposit: null, document_price: null });
    expect(lines(buildCaption(bare, 'real').telegram)).toEqual([
      `عملية من ${GENERIC_ENTITY} لتوريد أجهزة كمبيوتر ومستلزماتها.`,
      '📅 متاحة لحد: الخميس 10 ديسمبر 2026',
      CTA_LINE,
      'https://tenderegypt.com/s/184233',
      WHATSAPP_LINE,
    ]);
  });
});

describe('CNT-05 the entity name follows ENTITY_NAME_MODE (ADR-005)', () => {
  it('writes the real name in "real" mode', () => {
    expect(buildCaption(example(), 'real').feed).toContain('\nمناقصة عامة من الهيئة القومية للأنفاق ل');
  });

  it('writes "جهة كبيرة" in "generic" mode, and the real name appears nowhere', () => {
    const { feed, telegram } = buildCaption(example(), 'generic');
    expect(feed).toContain(`\nمناقصة عامة من ${GENERIC_ENTITY} ل`);
    expect(feed + telegram).not.toContain('الهيئة القومية للأنفاق');
  });

  it('writes "جهة كبيرة" when the API has no entity, whatever the mode', () => {
    for (const mode of ['real', 'generic'] as const) {
      expect(buildCaption(example({ entity: null }), mode).feed).toContain(`\nمناقصة عامة من ${GENERIC_ENTITY} ل`);
    }
  });
});

describe('CNT-13 the opening sentence is "<type> من <entity> لـ<title>"', () => {
  const opening = (over: Partial<Tender>, mode: 'real' | 'generic' = 'real') => lines(buildCaption(example(over), mode).telegram)[1];

  it('CNT-13 the post the supervisor quoted: no "طارحة", and "عملية" dropped from the title', () => {
    const quoted = { type: 'مزايدة', entity: 'مكتب الخبير المثمن أحمد عزت علي', title: 'عملية بيع خطوط إنتاج مصنع ملابس' };
    expect(opening(quoted)).toBe('مزايدة من مكتب الخبير المثمن أحمد عزت علي لبيع خطوط إنتاج مصنع ملابس.');
    expect(buildCaption(example(quoted), 'real').feed).not.toContain('طارح');
  });

  it('CNT-13 joins the ل to the title, with no tatweel', () => {
    expect(opening({})).toBe('مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر ومستلزماتها.');
  });

  it('CNT-13 drops a leading "عملية" (or "عمليه"), and only a leading one', () => {
    expect(opening({ title: 'عملية توريد مواسير' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لتوريد مواسير.');
    expect(opening({ title: 'عمليه  توريد مواسير' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لتوريد مواسير.');
    expect(opening({ title: 'توريد مستلزمات عملية جراحية' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لتوريد مستلزمات عملية جراحية.');
    expect(opening({ title: 'عمليات صيانة المباني' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لعمليات صيانة المباني.');
  });

  it('CNT-13 a title starting with "ال" takes "لل", also once "عملية" is dropped', () => {
    expect(opening({ title: 'التوريد والتركيب لمحطة مياه' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق للتوريد والتركيب لمحطة مياه.');
    expect(opening({ title: 'عملية الصيانة الدورية للمصاعد' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق للصيانة الدورية للمصاعد.');
  });

  it('CNT-13 a title that does not start with an Arabic letter keeps "لـ"', () => {
    expect(opening({ title: '25 جهاز تكييف' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لـ25 جهاز تكييف.');
    expect(opening({ title: 'UPS لغرفة الخوادم' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لـUPS لغرفة الخوادم.');
  });

  it('RV55-01 an invisible direction mark before the title hides neither "عملية" nor "ال"', () => {
    expect(opening({ type: null, title: '\u200Fعملية بيع سيارات' })).toBe('عملية من الهيئة القومية للأنفاق لبيع سيارات.');
    expect(opening({ title: '\u200E\u061Cالتوريد والتركيب' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق للتوريد والتركيب.');
  });

  it('RV55-02 any Arabic letter takes "ل" joined, also one outside the basic range ("ٱ")', () => {
    expect(opening({ title: 'ٱستبدال مواسير' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لٱستبدال مواسير.');
    expect(opening({ title: '٢٥ جهاز تكييف' })).toBe('مناقصة عامة من الهيئة القومية للأنفاق لـ٢٥ جهاز تكييف.');
  });

  it('CNT-13 with no type the sentence says "عملية" (ADR-049), and the title never repeats it', () => {
    expect(opening({ type: null, title: 'عملية بيع سيارات' })).toBe('عملية من الهيئة القومية للأنفاق لبيع سيارات.');
  });

  it('CNT-13 with the entity hidden or missing it says "جهة كبيرة" (CNT-05)', () => {
    expect(opening({}, 'generic')).toBe(`مناقصة عامة من ${GENERIC_ENTITY} لتوريد أجهزة كمبيوتر ومستلزماتها.`);
    expect(opening({ entity: null })).toBe(`مناقصة عامة من ${GENERIC_ENTITY} لتوريد أجهزة كمبيوتر ومستلزماتها.`);
  });

  it('CNT-13 the caption length limits still hold (FIX-01): a title that makes the Telegram caption 1024 fits, one letter more does not', () => {
    const base = buildCaption(example({ title: 'توريد' }), 'real').telegram.length;
    const fits = buildCaption(example({ title: `توريد ${'ب'.repeat(1024 - base - 1)}` }), 'real').telegram;
    expect(fits.length).toBe(1024);
    expect(captionOver('telegram', fits, true)).toBeNull();
    const over = buildCaption(example({ title: `توريد ${'ب'.repeat(1024 - base)}` }), 'real').telegram;
    expect(captionOver('telegram', over, true)).toMatchObject({ of: 'characters', count: 1025, limit: 1024 });
  });
});

describe('CNT-02 every number and date in the caption is the API value', () => {
  const cases = [
    example(),
    example({ deposit: egp(1250000.5), document_price: { amount: 300, currency: 'USD' }, deadline: '2027-01-03' }),
    example({ title: 'توريد 25 جهاز تكييف 3 حصان', entity: 'مستشفى 57357', city: 'العاشر من رمضان', deadline: '2026-05-01' }),
    example({ title: 'توريد ٢٥ جهاز و٣ طابعات', type: 'ممارسة رقم ٧', city: 'مدينة ٦ أكتوبر', deadline: '2026-11-30' }),
    example({ deposit: egp(123.456), document_price: egp(0.001), deadline: '2028-02-29' }),
    example({ deposit: egp(7), document_price: null, sector: null, entity: null }),
  ];
  const NUMBER = /[0-9٠-٩][0-9٠-٩,]*(?:\.[0-9٠-٩]+)?/g;
  const runs = (text: string | null) => (text ?? '').match(NUMBER)?.map((run) => run.replaceAll(',', '')) ?? [];
  /** Every number of the caption in order, as text with commas removed, leaving out the link and the WhatsApp line */
  const numbersIn = (caption: string, t: Tender) =>
    lines(caption)
      .filter((line) => line !== t.public_url && line !== WHATSAPP_LINE)
      .flatMap(runs);
  /** What the API's fields put in the caption, line by line in the template's order */
  const apiNumbers = (t: Tender) => {
    const [year, , day] = t.deadline.split('-').map(Number) as [number, number, number];
    return [
      ...runs(t.type),
      ...runs(t.sector),
      ...runs(t.city),
      ...runs(t.type),
      ...runs(t.entity),
      ...runs(t.title),
      String(day),
      String(year),
    ];
  };

  it.each(cases)('tender with deadline $deadline: the same numbers, in the same order, none dropped or added', (t) => {
    const { feed, telegram } = buildCaption(t, 'real');
    // The feed's last line, its hashtags, names the city again (CNT-14).
    expect(numbersIn(feed, t)).toEqual([...apiNumbers(t), ...runs(t.city)]);
    expect(numbersIn(telegram, t)).toEqual(apiNumbers(t));
    expect(feed).toContain(`📅 متاحة لحد: ${longDate(t.deadline)}\n`);
  });

  it('writes the weekday and month as Egyptian Arabic does, for every month', () => {
    const intl = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    for (let m = 1; m <= 12; m++) {
      for (const d of [1, 15, 28]) {
        const date = `2027-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const parts = intl.formatToParts(new Date(`${date}T00:00:00Z`)).filter((p) => p.type !== 'literal');
        expect(longDate(date)).toBe(parts.map((p) => p.value).join(' '));
      }
    }
  });
});

describe('CNT-02 the sector map', () => {
  it('covers the 39 sectors of the live site, each with a "who is it for" line and a one-word hashtag', () => {
    const entries = Object.entries(SECTORS);
    expect(entries).toHaveLength(39);
    for (const [name, { audience, hashtag }] of entries) {
      expect(name).toBe(name.trim().replace(/\s+/g, ' '));
      expect(audience).toMatch(/^مناسبة ل\S/u);
      expect(hashtag).toMatch(/^[\p{L}\p{N}_]+$/u);
    }
  });
});

/** The contract's example as a paid tender: the site sends no entity, deposit, booklet or details (ADR-007) */
const paidExample = (over: Partial<Tender> = {}) =>
  example({ details: null, entity: null, deposit: null, document_price: null, access: 'paid', ...over });

describe('CNT-07 CNT-15 the teaser caption', () => {
  it('writes the teaser template: title, type, sector, city, deadline, a question, then the call and the link (ADR-024, ADR-058)', () => {
    const caption = buildCaption(paidExample(), 'real');
    const before = [
      '⚡ مناقصة عامة | أجهزة حاسب وبرمجيات | القاهرة',
      '🔥 فرصة جديدة: توريد أجهزة كمبيوتر ومستلزماتها.',
      '📅 متاحة لحد: الخميس 10 ديسمبر 2026',
      SECTORS['أجهزة حاسب وبرمجيات']!.audience,
    ];
    const after = [TEASER_CTA, 'https://tenderegypt.com/s/184233', WHATSAPP_LINE];
    const hashtags = `#مناقصات_مصر #${SECTORS['أجهزة حاسب وبرمجيات']!.hashtag} #مناقصات_القاهرة #مناقصات`;
    expect(caption.feed).toBe([...before, tenderQuestion(paidExample()), ...after, hashtags].join('\n'));
    expect(caption.whatsapp).toBe([...before, ...after, hashtags].join('\n'));
    expect(caption.telegram).toBe([...before, ...after].join('\n'));
  });

  it('CNT-15 says nothing about subscribers', () => {
    const { feed, whatsapp, telegram } = buildCaption(paidExample(), 'real');
    for (const text of [feed, whatsapp, telegram]) expect(text).not.toMatch(/مشترك|اشترك|🔒/);
    expect(TEASER_CTA).toBe('التفاصيل كاملة على موقعنا 👇');
  });

  it('never names an entity, not even the generic one, nor a deposit, booklet or the free call', () => {
    for (const mode of ['real', 'generic'] as const) {
      const { feed } = buildCaption(paidExample(), mode);
      expect(feed).not.toContain(GENERIC_ENTITY);
      expect(feed).not.toContain('طارحة');
      expect(feed).not.toContain('💰');
      expect(feed).not.toContain(CTA_LINE);
    }
  });

  it('drops a missing line, and keeps the deadline, the call and the link', () => {
    const { whatsapp } = buildCaption(paidExample({ type: null, sector: null, city: 'غير محدد' }), 'real');
    expect(lines(whatsapp)).toEqual([
      '🔥 فرصة جديدة: توريد أجهزة كمبيوتر ومستلزماتها.',
      '📅 متاحة لحد: الخميس 10 ديسمبر 2026',
      TEASER_CTA,
      'https://tenderegypt.com/s/184233',
      WHATSAPP_LINE,
      '#مناقصات_مصر #مناقصات',
    ]);
  });

  it.each([
    ['entity', { entity: 'الهيئة القومية للأنفاق' }],
    ['deposit', { deposit: egp(50000) }],
    ['document_price', { document_price: egp(500) }],
    ['details', { details: 'نص المناقصة' }],
  ])('refuses a paid tender that came with its %s (ADR-007)', (key, over) => {
    expect(() => buildCaption(paidExample(over), 'real')).toThrow(HiddenFieldsError);
    expect(() => buildCaption(paidExample(over), 'real')).toThrow(`Paid tender 184233 came with ${key}, which the site must never send for it`);
  });
});

describe('PUB-01 the 09:00 Telegram digest (ADR-032)', () => {
  it('numbers each tender with its type, sector and title, then its link; then the call and WhatsApp; no entity, no hashtags', () => {
    const text = buildDigestCaption([
      tender({ id: 1, title: 'توريد أجهزة كمبيوتر.' }),
      tender({ id: 2, type: null, sector: 'غير محدد', title: 'صيانة مباني' }),
      tender({ id: 3, type: null, sector: null, title: 'غير محدد' }),
    ]);
    expect(text).toBe(
      [
        '📋 مناقصات النهارده',
        '1️⃣ مناقصة عامة | قطاع تجريبي: توريد أجهزة كمبيوتر\n🔗 https://example.test/s/1?s=telegram',
        '2️⃣ صيانة مباني\n🔗 https://example.test/s/2?s=telegram',
        '3️⃣ مناقصة رقم 3\n🔗 https://example.test/s/3?s=telegram',
        `التفاصيل كاملة مجانًا على موقعنا 👆\n${WHATSAPP_LINE}`,
      ].join('\n\n'),
    );
    expect(text).not.toContain('جهة تجريبية');
    expect(text).not.toContain('#');
  });
});

describe('EXT-03 the platform in a tender link', () => {
  it('adds s=<platform> to the link, keeping a query it already has', async () => {
    const { trackedUrl } = await import('../src/tenders/content/caption.ts');
    expect(trackedUrl('https://tenderegypt.com/s/184233', 'facebook')).toBe('https://tenderegypt.com/s/184233?s=facebook');
    expect(trackedUrl('https://tenderegypt.com/s/184233?ref=x', 'whatsapp')).toBe('https://tenderegypt.com/s/184233?ref=x&s=whatsapp');
    expect(trackedUrl('https://tenderegypt.com/s/184233?s=old', 'linkedin')).toBe('https://tenderegypt.com/s/184233?s=linkedin');
  });
});

describe('CNT-11 the line asking to follow the other platforms', () => {
  const FOLLOW: Follow = {
    telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
    facebook: { url: 'https://www.facebook.com/TenderEgypt', name: 'TenderEgypt' },
    instagram: { url: 'https://www.instagram.com/tenderegypt', name: '@tenderegypt' },
    linkedin: { url: 'https://www.linkedin.com/company/tenderegypt', name: null },
    whatsapp: { url: 'https://whatsapp.com/channel/0029Va', name: 'مناقصات مصر' },
  };

  it('CNT-11 names each other platform with its link, never the platform it is posted on', () => {
    expect(followLine('telegram', FOLLOW)).toBe(
      `${FOLLOW_OPENING} فيسبوك https://www.facebook.com/TenderEgypt | إنستجرام https://www.instagram.com/tenderegypt | لينكدإن https://www.linkedin.com/company/tenderegypt | واتساب https://whatsapp.com/channel/0029Va`,
    );
    for (const platform of ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const) {
      expect(followLine(platform, FOLLOW), platform).not.toContain(PLATFORM_NAMES[platform]);
      expect(followLine(platform, FOLLOW)!.split(' | ')).toHaveLength(4);
    }
  });

  it('CNT-11 on Instagram names the accounts instead of links, and a platform with no name shows its link as text', () => {
    expect(followLine('instagram', FOLLOW)).toBe(`${FOLLOW_OPENING} تليجرام @TenderEgyptEG | فيسبوك TenderEgypt | لينكدإن www.linkedin.com/company/tenderegypt | واتساب مناقصات مصر`);
  });

  it('CNT-20 with the page listing every platform, Telegram, Facebook, LinkedIn and WhatsApp take that one link; Instagram keeps the names', () => {
    const hub: Follow = { ...FOLLOW, hub: 'https://linktr.ee/tenderegypt' };
    expect(FOLLOW_HUB_OPENING).toBe('تابعنا على كل منصاتنا:');
    for (const platform of ['telegram', 'facebook', 'linkedin', 'whatsapp'] as const) {
      expect(followLine(platform, hub), platform).toBe('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
    }
    expect(followLine('instagram', hub)).toBe(followLine('instagram', FOLLOW));
    // Without the page, the line is the platforms' as before.
    expect(followLine('telegram', FOLLOW)).toContain(FOLLOW_OPENING);
    // The page makes the line with no platform set; Instagram, with no names, still has none.
    const none: Follow = { ...(Object.fromEntries(Object.keys(FOLLOW).map((p) => [p, { url: null, name: null }])) as FollowAccounts), hub: 'https://linktr.ee/tenderegypt' };
    expect(followLine('facebook', none)).toBe('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
    expect(followLine('instagram', none)).toBeNull();
  });

  it('CNT-11 leaves out a platform with nothing set, and gives no line when none is left', () => {
    const some: Follow = { ...FOLLOW, facebook: { url: null, name: null }, linkedin: { url: null, name: 'tenderegypt' } };
    expect(followLine('whatsapp', some)).toBe(`${FOLLOW_OPENING} تليجرام https://t.me/TenderEgyptEG | إنستجرام https://www.instagram.com/tenderegypt`);
    // A name with no link shows only on Instagram.
    expect(followLine('instagram', some)).toContain('لينكدإن tenderegypt');
    const none = Object.fromEntries(Object.keys(FOLLOW).map((p) => [p, { url: null, name: null }])) as FollowAccounts;
    expect(followLine('facebook', none)).toBeNull();
    expect(followLine('facebook', { ...none, facebook: FOLLOW.facebook })).toBeNull();
    expect(followLine('facebook', undefined)).toBeNull();
  });

  it('CNT-11 a free tender: the line comes after the WhatsApp line, before the hashtags; it ends the Telegram caption', () => {
    const line = followLine('facebook', FOLLOW)!;
    const { feed, telegram } = buildCaption(example(), 'real', line);
    expect(lines(feed).slice(-3)).toEqual([WHATSAPP_LINE, line, '#مناقصات_مصر #برمجيات #مناقصات_القاهرة #مناقصات']);
    expect(lines(telegram).slice(-2)).toEqual([WHATSAPP_LINE, line]);
    expect(buildCaption(example(), 'real').feed).not.toContain(FOLLOW_OPENING);
  });

  it('CNT-11 a paid teaser, the archive post and the digest end with the line too', () => {
    const line = followLine('telegram', FOLLOW)!;
    const teaser = buildCaption(paidExample(), 'real', line);
    expect(lines(teaser.telegram).slice(-2)).toEqual([WHATSAPP_LINE, line]);
    const archive = buildArchiveCaption({ date: '2026-12-01', tender_count: 1237, sectors: [], sector_count: 0, public_url: 'https://tenderegypt.com/ar/archive/2026-12-01' }, line);
    expect(lines(archive.telegram).slice(-2)).toEqual([WHATSAPP_LINE, line]);
    expect(lines(archive.feed).at(-2)).toBe(line);
    const digest = buildDigestCaption([example()], line);
    expect(digest.endsWith(`${WHATSAPP_LINE}\n${line}`)).toBe(true);
    expect(buildDigestCaption([example()])).toMatch(new RegExp(`${WHATSAPP_LINE}$`));
  });

  it('CNT-11 the line counts in the caption limits (FIX-01): a caption at the limit without it is over with it', () => {
    const line = followLine('whatsapp', FOLLOW)!;
    const base = buildCaption(example({ title: 'توريد' }), 'real').whatsapp.length;
    const title = `توريد ${'ب'.repeat(1024 - base - 1)}`;
    expect(captionOver('whatsapp', buildCaption(example({ title }), 'real').whatsapp, true)).toBeNull();
    expect(captionOver('whatsapp', buildCaption(example({ title }), 'real', line).whatsapp, true)).toMatchObject({ of: 'characters', count: 1024 + line.length + 1 });
  });
});

describe('CNT-14 the alt text of a post (ADR-053)', () => {
  it('CNT-14 a free tender: type, entity and title, then sector and city, deadline and the site', () => {
    expect(buildAltText(example(), 'real')).toBe(
      'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر ومستلزماتها. قطاع أجهزة حاسب وبرمجيات، في القاهرة. متاحة لحد الخميس 10 ديسمبر 2026. مناقصات مصر',
    );
  });

  it('CNT-14 a sector whose name starts with "قطاع" is not named "قطاع قطاع"', () => {
    expect(buildAltText(example({ sector: 'قطاع البترول ومشتقاته' }), 'real')).toContain('. قطاع البترول ومشتقاته، في القاهرة.');
  });

  it('CNT-14 names the entity as the caption does (CNT-05)', () => {
    expect(buildAltText(example(), 'generic')).toContain(`مناقصة عامة من ${GENERIC_ENTITY} لتوريد`);
    expect(buildAltText(example({ entity: null }), 'real')).toContain(`من ${GENERIC_ENTITY} ل`);
  });

  it('CNT-14 CNT-15 a paid teaser: no entity at all, and says the details are on the site, with no subscriber wording', () => {
    const alt = buildAltText(paidExample(), 'real');
    expect(alt).toBe('مناقصة عامة لتوريد أجهزة كمبيوتر ومستلزماتها. قطاع أجهزة حاسب وبرمجيات، في القاهرة. متاحة لحد الخميس 10 ديسمبر 2026. تفاصيلها على الموقع. مناقصات مصر');
    expect(alt).not.toContain(GENERIC_ENTITY);
    expect(() => buildAltText(paidExample({ entity: 'الهيئة القومية للأنفاق' }), 'real')).toThrow(HiddenFieldsError);
  });

  it('CNT-14 drops a part with no value, never writes "غير محدد"', () => {
    expect(buildAltText(example({ sector: null }), 'real')).toContain('. في القاهرة. ');
    expect(buildAltText(example({ city: 'غير محدد' }), 'real')).toContain('. قطاع أجهزة حاسب وبرمجيات. متاحة');
    expect(buildAltText(example({ sector: null, city: null, type: null }), 'real')).toBe(
      'عملية من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر ومستلزماتها. متاحة لحد الخميس 10 ديسمبر 2026. مناقصات مصر',
    );
    expect(buildAltText(example({ title: ' ' }), 'real')).toMatch(/^مناقصة عامة من الهيئة القومية للأنفاق. قطاع/u);
  });

  it(`CNT-14 is at most ${ALT_TEXT_MAX} characters: a long title is shortened with "…", the rest kept`, () => {
    const alt = buildAltText(example({ title: `توريد ${'ب'.repeat(600)}` }), 'real');
    expect(alt.length).toBe(ALT_TEXT_MAX);
    expect(alt).toContain('ب…. قطاع أجهزة حاسب وبرمجيات، في القاهرة. متاحة لحد الخميس 10 ديسمبر 2026. مناقصات مصر');
    const fits = buildAltText(example({ title: 'توريد أجهزة' }), 'real');
    expect(fits).not.toContain('…');
  });

  it(`CNT-14 RV59-02 a long entity, sector or city is shortened too, never the deadline or the site's name`, () => {
    const long = (word: string) => Array.from({ length: 60 }, () => word).join(' ');
    const end = '. متاحة لحد الخميس 10 ديسمبر 2026. مناقصات مصر';
    const cases = [
      example({ entity: long('الهيئة') }),
      example({ sector: long('قطاع'), city: long('مدينة') }),
      example({ title: long('توريد'), entity: long('هيئة'), sector: long('أجهزة'), city: long('القاهرة'), type: long('مناقصة') }),
    ];
    for (const tender of cases) {
      const alt = buildAltText(tender, 'real');
      expect(alt.length).toBeLessThanOrEqual(ALT_TEXT_MAX);
      expect(alt.endsWith(end)).toBe(true);
    }
    const paid = buildAltText(paidExample({ sector: long('قطاع'), city: long('مدينة') }), 'real');
    expect(paid.length).toBeLessThanOrEqual(ALT_TEXT_MAX);
    expect(paid.endsWith('. متاحة لحد الخميس 10 ديسمبر 2026. تفاصيلها على الموقع. مناقصات مصر')).toBe(true);
  });

  it('CNT-14 every number in it is the API value', () => {
    const t = example({ title: 'توريد 25 جهاز تكييف', entity: 'مستشفى 57357', city: 'مدينة ٦ أكتوبر', deadline: '2027-01-03' });
    expect(buildAltText(t, 'real').match(/[0-9٠-٩]+/g)).toEqual(['57357', '25', '٦', '3', '2027']);
  });

  it('CNT-14 CNT-15 SRC-09 the archive post: its date, count as opportunities, biggest sectors and a count of the rest', () => {
    const archive = {
      date: '2026-12-01',
      tender_count: 1237,
      sectors: [
        { name: 'مقاولات', count: 310 },
        { name: 'أجهزة طبية', count: 120 },
        { name: 'أجهزة حاسب وبرمجيات', count: 95 },
        { name: 'أثاث', count: 40 },
      ],
      sector_count: 4,
      public_url: 'https://tenderegypt.com/ar/archive/2026-12-01',
    };
    expect(buildArchiveAltText(archive)).toBe(
      'قائمة الثلاثاء 1 ديسمبر 2026: 1,237 فرصة جديدة النهارده. أكتر القطاعات: مقاولات (310)، أجهزة طبية (120)، أجهزة حاسب وبرمجيات (95)، وقطاع تاني. مناقصات مصر',
    );
    expect(buildArchiveAltText({ ...archive, sector_count: 21 })).toContain('أجهزة حاسب وبرمجيات (95)، و18 قطاع تاني. مناقصات مصر');
    expect(buildArchiveAltText({ ...archive, sectors: archive.sectors.slice(0, 3), sector_count: 3 })).toContain('(95). مناقصات مصر');
    expect(buildArchiveAltText({ ...archive, sectors: [], sector_count: 0 })).toBe('قائمة الثلاثاء 1 ديسمبر 2026: 1,237 فرصة جديدة النهارده. مناقصات مصر');
  });

  it(`CNT-14 RV59-02 SRC-09 the archive post with long sector names leaves its last sectors out, counted with the rest, never the end`, () => {
    const name = (n: number) => `قطاع ${n} ${'ك'.repeat(140)}`;
    const archive = {
      date: '2026-12-01',
      tender_count: 1237,
      sectors: [1, 2, 3].map((n) => ({ name: name(n), count: n })),
      sector_count: 3,
      public_url: 'https://tenderegypt.com/ar/archive/2026-12-01',
    };
    const alt = buildArchiveAltText(archive);
    expect(alt.length).toBeLessThanOrEqual(ALT_TEXT_MAX);
    expect(alt).toBe(`قائمة الثلاثاء 1 ديسمبر 2026: 1,237 فرصة جديدة النهارده. أكتر القطاعات: ${name(1)} (1)، وقطاعين كمان. مناقصات مصر`);
    // With every name left out, the day's sectors are still counted (RV69-03).
    const huge = (sector_count: number) => buildArchiveAltText({ ...archive, sectors: [{ name: 'ك'.repeat(500), count: 1 }], sector_count });
    expect(huge(1)).toBe('قائمة الثلاثاء 1 ديسمبر 2026: 1,237 فرصة جديدة النهارده. في قطاع واحد. مناقصات مصر');
    expect(huge(2)).toContain('النهارده. في قطاعين. مناقصات مصر');
    expect(huge(7)).toContain('النهارده. في 7 قطاعات. مناقصات مصر');
    expect(huge(21)).toBe('قائمة الثلاثاء 1 ديسمبر 2026: 1,237 فرصة جديدة النهارده. في 21 قطاع. مناقصات مصر');
  });
});

describe('CNT-14 the city hashtag (ADR-053)', () => {
  it('CNT-14 joins the words of a city with "_" and drops what is not a letter or a digit', () => {
    expect(cityHashtag('القاهرة')).toBe('#مناقصات_القاهرة');
    expect(cityHashtag('العاشر من رمضان')).toBe('#مناقصات_العاشر_من_رمضان');
    expect(cityHashtag(' مدينة ٦ أكتوبر ')).toBe('#مناقصات_مدينة_٦_أكتوبر');
    expect(cityHashtag('بورسعيد - الشرق')).toBe('#مناقصات_بورسعيد_الشرق');
    expect(cityHashtag('-')).toBeNull();
  });

  it('CNT-14 a caption with a city that leaves no word gets no city hashtag', () => {
    expect(lines(buildCaption(example({ city: '—' }), 'real').feed).at(-1)).toBe('#مناقصات_مصر #برمجيات #مناقصات');
  });

  it('CNT-14 the archive and digest captions do not change', () => {
    const archive = buildArchiveCaption({ date: '2026-12-01', tender_count: 12, sectors: [], sector_count: 0, public_url: 'https://tenderegypt.com/ar/archive/2026-12-01' });
    expect(lines(archive.feed).at(-1)).toBe('#مناقصات_مصر #أرشيف_المناقصات #مناقصات');
    expect(buildDigestCaption([example()])).not.toContain('#');
  });
});

/** One platform's follow link, for CNT-17 */
const FOLLOW_ONE: Follow = {
  telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
  facebook: { url: null, name: null },
  instagram: { url: null, name: null },
  linkedin: { url: null, name: null },
  whatsapp: { url: null, name: null },
};

describe('CNT-17 a caption opened by the AI (ADR-062)', () => {
  const OPENING = ['💻 فرصة لشركات الكمبيوتر في القاهرة', 'الهيئة القومية للأنفاق محتاجة أجهزة كمبيوتر ومستلزماتها', '📅 آخر ميعاد: الخميس 10 ديسمبر 2026'];

  it('CNT-17 the template opening is the caption up to its question, as before', () => {
    const template = lines(buildCaption(example(), 'real').feed);
    expect(openingLines(example(), 'real')).toEqual(template.slice(0, 4));
    expect(openingLines(paidExample(), 'real')).toEqual(lines(buildCaption(paidExample(), 'real').feed).slice(0, 4));
  });

  it("CNT-17 the AI lines replace the opening only: the question, the call, the link, WhatsApp, the follow line and the hashtags stay the program's", () => {
    const line = followLine('facebook', FOLLOW_ONE)!;
    const template = buildCaption(example(), 'real', line);
    const ai = buildCaption(example(), 'real', line, OPENING);
    expect(lines(ai.feed)).toEqual([...OPENING, ...lines(template.feed).slice(4)]);
    expect(lines(ai.whatsapp)).toEqual([...OPENING, ...lines(template.whatsapp).slice(4)]);
    // Telegram's has no hashtag line, as the template's.
    expect(lines(ai.telegram)).toEqual([...OPENING, ...lines(template.telegram).slice(4)]);
    expect(ai.telegram).not.toContain('#');
  });

  it('CNT-17 a paid teaser opened by the AI keeps the teaser call', () => {
    const ai = buildCaption(paidExample(), 'real', null, OPENING);
    expect(lines(ai.feed).slice(0, 3)).toEqual(OPENING);
    expect(ai.feed).toContain(TEASER_CTA);
    expect(ai.feed).not.toContain(CTA_LINE);
  });
});
