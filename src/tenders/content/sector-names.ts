import { SECTORS } from './sectors.ts';

/**
 * The sectors' former names (CNT-12, ADR-048). The supervisor corrected the names in the site's database on
 * 2026-12-01 (spelling, `و` joined to the next word), and the tables keyed by sector (the caption's wording, the image
 * groups, the contract check's ADR-011 moves) now hold the corrected names. A tender fetched before the correction, or
 * sent by a system not corrected yet, still comes with its former name: `sectorKey` gives the current name for it.
 */
export const FORMER_NAMES: Readonly<Record<string, string>> = {
  'اثاث و التجهيزات': 'الأثاث والتجهيزات',
  'اجهزة حاساب و برمجيات': 'أجهزة حاسب وبرمجيات',
  'اجهزة رياضية والعاب ترفيهية': 'أجهزة رياضية وألعاب ترفيهية',
  'اجهزة هيدروليك ومعدات ثقيلة': 'أجهزة هيدروليك ومعدات ثقيلة',
  'استغلال و ادارة منشئات': 'استغلال وإدارة منشآت',
  'الامن الصناعي': 'الأمن الصناعي',
  'التشييد و البناء': 'التشييد والبناء',
  'الثروة الحيوانية و مستلزماتها': 'الثروة الحيوانية ومستلزماتها',
  'الديكور و المنزل و المطبخ': 'الديكور والمنزل والمطبخ',
  'الزراعة و المسطحات الخضراء': 'الزراعة والمسطحات الخضراء',
  'الصناعة و الانتاج': 'الصناعة والإنتاج',
  'القطاع الطبي و العلمي': 'القطاع الطبي والعلمي',
  'الكهرباء و الطاقة': 'الكهرباء والطاقة',
  'المقاولات العامة و التوريدات': 'المقاولات العامة والتوريدات',
  'النظافة و شئون البيئة': 'النظافة وشئون البيئة',
  'تكنولوجيا و اتصالات': 'تكنولوجيا واتصالات',
  'توريدات و مقاولات كهروميكانيكا': 'توريدات ومقاولات كهروميكانيكا',
  'خدمات امنية و تأمين': 'خدمات أمنية وتأمين',
  'سياحة و رحلات': 'سياحة ورحلات',
  'شبكات المياة و الصرف': 'شبكات المياه والصرف',
  'فنون ودعاية واعلان': 'فنون ودعاية وإعلان',
  'قطاع البترول ومشتقاتة': 'قطاع البترول ومشتقاته',
  'كتب و ادوات مكتبية': 'كتب وأدوات مكتبية',
  'كيماويات و منتجات بلاستيكية': 'كيماويات ومنتجات بلاستيكية',
  'معدات بحرية وخدمات مواني': 'معدات بحرية وخدمات موانئ',
  'ملابس و مفروشات': 'ملابس ومفروشات',
  'مواسير ومحابس و طلمبات': 'مواسير ومحابس وطلمبات',
  'نقل و شحن و تخليص جمركي': 'نقل وشحن وتخليص جمركي',
  'وسائل النقل و انتقال': 'وسائل النقل والانتقال',
};

/**
 * The spelling differences that do not change a sector: hamza forms and seats (شئون and شؤون), ة and ه, ى and ي, a
 * spaced `و`, extra spaces. They are ignored when names are matched. So a new sector the site adds that differs from
 * a known one only by these is taken for it and does not fail the contract check (RV53-04); no two of the 39 do.
 */
export function looseName(name: string): string {
  return name
    .replace(/ـ/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ءئؤ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^| )و /g, '$1و');
}

/** Every spelling of each sector, loosened, to the sector's current name */
const KEYS = new Map<string, string>([
  ...Object.keys(SECTORS).map((name) => [looseName(name), name] as const),
  ...Object.entries(FORMER_NAMES).map(([former, current]) => [looseName(former), current] as const),
]);

/** The current name of a sector sent with either spelling, or null for a sector the program does not know */
export function sectorKey(name: string | null): string | null {
  return name === null ? null : (KEYS.get(looseName(name)) ?? null);
}

/** The names in a list, once each, that are no sector the program knows under either spelling (CNT-12) */
export function unknownSectors(names: readonly (string | null)[]): string[] {
  const clean = names.map((name) => name?.trim().replace(/\s+/g, ' ') ?? '').filter((name) => name !== '');
  return [...new Set(clean)].filter((name) => sectorKey(name) === null);
}
