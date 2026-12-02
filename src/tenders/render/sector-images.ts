import { type Dirent, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Db } from '../../engine/db/database.ts';
import { sectorKey } from '../content/sector-names.ts';

/**
 * The sector image library (CNT-04): 3 to 5 illustrative images per main sector, made once and kept in
 * `assets/sectors/<group>/`. The site's 39 sectors share 13 main sectors; a tender with no sector, or one this map
 * does not know, takes the `general` images. The supervisor approved the grouping on 2026-11-27.
 */
export const IMAGE_GROUPS = {
  construction: ['التشييد والبناء', 'المقاولات العامة والتوريدات', 'الطرق وخدمات الطرق'],
  water: ['شبكات المياه والصرف', 'مواسير ومحابس وطلمبات'],
  energy: ['الكهرباء والطاقة', 'توريدات ومقاولات كهروميكانيكا', 'تبريد وتكييف', 'مصاعد وسلالم متحركة', 'قطاع البترول ومشتقاته'],
  technology: ['أجهزة حاسب وبرمجيات', 'تكنولوجيا واتصالات'],
  medical: ['القطاع الطبي والعلمي'],
  industry: ['الصناعة والإنتاج', 'ماكينات ومستلزمات ورش ومصانع', 'مواد خام ومعادن', 'كيماويات ومنتجات بلاستيكية', 'أجهزة هيدروليك ومعدات ثقيلة'],
  transport: ['وسائل النقل والانتقال', 'نقل وشحن وتخليص جمركي', 'معدات بحرية وخدمات موانئ'],
  security: ['الأمن الصناعي', 'خدمات أمنية وتأمين'],
  facilities: ['استغلال وإدارة منشآت', 'النظافة وشئون البيئة'],
  agriculture: ['الزراعة والمسطحات الخضراء', 'الثروة الحيوانية ومستلزماتها', 'توريدات غذائية'],
  supplies: ['توريدات عمومية', 'كتب وأدوات مكتبية', 'الأثاث والتجهيزات', 'ملابس ومفروشات', 'الديكور والمنزل والمطبخ', 'أجهزة رياضية وألعاب ترفيهية'],
  services: ['مكاتب استشارية وموارد بشرية', 'خدمات مالية وبنوك', 'فنون ودعاية وإعلان', 'سياحة ورحلات'],
  auctions: ['مزادات وقيد موردين'],
  general: [],
} as const satisfies Record<string, readonly string[]>;

export type ImageGroup = keyof typeof IMAGE_GROUPS;
export const GENERAL: ImageGroup = 'general';
export const MIN_IMAGES = 3;
export const MAX_IMAGES = 5;
/** Kept small so the repository stays light; the design shows the image at about half the post's width */
export const MAX_IMAGE_BYTES = 1_000_000;

const GROUPS = Object.keys(IMAGE_GROUPS) as ImageGroup[];
const GROUP_OF = new Map<string, ImageGroup>(GROUPS.flatMap((group) => IMAGE_GROUPS[group].map((sector) => [sector, group] as const)));
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_END = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
/**
 * Each image type's start and end, so a file cut short (a copy that stopped part way) is caught as well as one that
 * is not that type at all (RV17-02). The pixels themselves are not decoded: that needs an image library, and the
 * admin sees every image on the board before a post is approved.
 */
const WHOLE: Record<string, (b: Buffer) => boolean> = {
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b.at(-2) === 0xff && b.at(-1) === 0xd9,
  '.png': (b) => b.subarray(0, 8).equals(PNG_START) && b.subarray(-12).equals(PNG_END),
  '.webp': (b) => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' && b.readUInt32LE(4) + 8 === b.length,
};
WHOLE['.jpeg'] = WHOLE['.jpg']!;

/** The main sector whose images a tender's sector takes, for either spelling of its name (CNT-12) */
export function groupOf(sector: string | null): ImageGroup {
  const key = sectorKey(sector);
  return (key !== null && GROUP_OF.get(key)) || GENERAL;
}

/** Each main sector's images, as paths relative to the library folder (`construction/1.jpg`), in name order */
export type ImageLibrary = ReadonlyMap<ImageGroup, readonly string[]>;

/**
 * Reads the library folder. A file that is not a usable image is left out and named in `problems`, as is a main
 * sector with fewer than 3 or more than 5 images, and a folder or file the library does not know.
 */
export function readImageLibrary(dir: string): { library: ImageLibrary; problems: string[] } {
  const library = new Map<ImageGroup, string[]>();
  const problems: string[] = [];
  // Nothing here throws: a folder or file that cannot be read is named in `problems` and left out (RV17-01).
  const entries = list(dir, problems, 'the library folder');
  for (const entry of entries) {
    if (entry.isFile() && entry.name === 'README.md') continue;
    if (!entry.isDirectory() || !(GROUPS as string[]).includes(entry.name)) problems.push(`"${entry.name}" is not a main sector's folder`);
  }

  for (const group of GROUPS) {
    const folder = path.join(dir, group);
    const images: string[] = [];
    const names = list(folder, problems, group)
      .map((e) => e.name)
      .sort();
    for (const name of names) {
      const problem = imageProblem(path.join(folder, name));
      if (problem) problems.push(`${group}/${name}: ${problem}`);
      else images.push(`${group}/${name}`);
    }
    if (images.length < MIN_IMAGES || images.length > MAX_IMAGES) {
      problems.push(`${group} has ${images.length} images, needs ${MIN_IMAGES} to ${MAX_IMAGES}`);
    }
    library.set(group, images);
  }
  return { library, problems };
}

/** A folder's entries; a missing folder has none, and one that is not a folder or cannot be read is a problem */
function list(folder: string, problems: string[], name: string): Dirent[] {
  try {
    if (!statSync(folder).isDirectory()) {
      problems.push(`${name} is not a folder`);
      return [];
    }
    return readdirSync(folder, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    problems.push(`${name} could not be read: ${(err as Error).message}`);
    return [];
  }
}

function imageProblem(file: string): string | null {
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return 'is not a file';
    const whole = WHOLE[path.extname(file).toLowerCase()];
    if (!whole) return 'is not a .jpg, .png or .webp file';
    if (stat.size > MAX_IMAGE_BYTES) return `is ${Math.ceil(stat.size / 1000)} KB, more than ${MAX_IMAGE_BYTES / 1000} KB`;
    return whole(readFileSync(file)) ? null : 'is not a whole image of the type its name says (cut short, or another kind of file)';
  } catch (err) {
    return `could not be read: ${(err as Error).message}`;
  }
}

/** What the start logs while the library is not complete, or null when it is (CNT-04) */
export function libraryWarning(dir: string): string | null {
  const { problems } = readImageLibrary(dir);
  return problems.length > 0 ? `The sector image library has ${problems.length} problems; see them with npm run images:check` : null;
}

/**
 * The image for a tender's post: of its main sector's images (the general ones when it has none), one never used yet,
 * else the one used longest ago, so an image never comes twice in a row while its sector has another. `shown`, the
 * image the post shows now, is not picked again while the sector has another (RV20-04). Null when neither the sector
 * nor the general images exist. Nothing is recorded: `recordImageUse` does that once the post is made (RV20-05).
 */
export function chooseSectorImage(db: Db, library: ImageLibrary, sector: string | null, shown: string | null = null): string | null {
  const own = library.get(groupOf(sector)) ?? [];
  const all = own.length > 0 ? own : (library.get(GENERAL) ?? []);
  const images = all.length > 1 ? all.filter((i) => i !== shown) : all;
  if (images.length === 0) return null;

  const lastUse = new Map(
    (db.prepare('SELECT image, MAX(id) AS last FROM image_usage GROUP BY image').all() as { image: string; last: number }[]).map((r) => [r.image, r.last]),
  );
  // Never used first, in name order; then the oldest use. The row id orders uses even within one second.
  return [...images].sort((a, b) => (lastUse.get(a) ?? 0) - (lastUse.get(b) ?? 0))[0]!;
}

/** Records that a post shows this image, for the turn of `chooseSectorImage` */
export function recordImageUse(db: Db, image: string, tenderId: number, now: Date): void {
  db.prepare('INSERT INTO image_usage (image, tender_id, used_at) VALUES (?, ?, ?)').run(image, tenderId, now.toISOString());
}

/** Chooses the image and records its use at once (CNT-04) */
export function pickSectorImage(db: Db, library: ImageLibrary, sector: string | null, tenderId: number, now: Date): string | null {
  const image = chooseSectorImage(db, library, sector);
  if (image !== null) recordImageUse(db, image, tenderId, now);
  return image;
}
