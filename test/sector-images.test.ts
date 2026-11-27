import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import { SECTORS } from '../src/tenders/content/sectors.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { LIBRARY_DIR } from '../src/tenders/render/check-images.ts';
import {
  GENERAL,
  groupOf,
  IMAGE_GROUPS,
  type ImageGroup,
  type ImageLibrary,
  MAX_IMAGE_BYTES,
  libraryWarning,
  pickSectorImage,
  readImageLibrary,
} from '../src/tenders/render/sector-images.ts';

// Whole files as far as the library checks them: each type's start, some content, and its end (RV17-02).
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0x11, 0x22, 0xff, 0xd9]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
  Buffer.alloc(13),
  Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]),
]);
const webp = (payload: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(4 + payload.length);
  return Buffer.concat([Buffer.from('RIFF'), size, Buffer.from('WEBP'), payload]);
};
const WEBP = webp(Buffer.from('VP8 0000'));
const CUT = 'is not a whole image of the type its name says (cut short, or another kind of file)';
const GROUPS = Object.keys(IMAGE_GROUPS) as ImageGroup[];
const NOW = new Date('2026-11-27T05:10:00Z');

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-images-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A library folder with these files; every main sector not named gets three good images */
function libraryWith(files: Record<string, Buffer>, fillOthers = true): string {
  const dir = tempDir();
  const all: Record<string, Buffer> = {};
  if (fillOthers) {
    for (const group of GROUPS) for (const n of [1, 2, 3]) all[`${group}/${n}.jpg`] = JPG;
    for (const file of Object.keys(files)) {
      const group = file.split('/')[0]!;
      for (const n of [1, 2, 3]) delete all[`${group}/${n}.jpg`];
    }
  }
  for (const [file, content] of Object.entries({ ...all, ...files })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

function database(): Db {
  const dir = tempDir();
  const db = openDatabase(dir);
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  cleanup.push(() => db.close());
  return db;
}

describe('CNT-04 the main sectors', () => {
  it("puts each of the site's 39 sectors in exactly one main sector, and names no other", () => {
    const grouped = GROUPS.flatMap((group) => [...IMAGE_GROUPS[group]]);
    expect([...grouped].sort()).toEqual(Object.keys(SECTORS).sort());
    expect(new Set(grouped).size).toBe(grouped.length);
    expect(GROUPS).toHaveLength(14);
    expect(IMAGE_GROUPS[GENERAL]).toEqual([]);
  });

  it('gives a sector its main sector, and a tender with no sector or an unknown one the general images', () => {
    expect(groupOf('الطرق وخدمات الطرق')).toBe('construction');
    expect(groupOf('خدمات مالية وبنوك')).toBe('services');
    expect(groupOf('قطاع لسه جديد')).toBe(GENERAL);
    expect(groupOf(null)).toBe(GENERAL);
  });
});

describe('CNT-04 reading the library', () => {
  it('takes .jpg, .jpeg, .png and .webp images, in name order', () => {
    const dir = libraryWith({ 'water/b.png': PNG, 'water/a.jpeg': JPG, 'water/c.webp': WEBP, 'water/d.JPG': JPG });
    const { library, problems } = readImageLibrary(dir);
    expect(problems).toEqual([]);
    expect(library.get('water')).toEqual(['water/a.jpeg', 'water/b.png', 'water/c.webp', 'water/d.JPG']);
    expect(library.get('construction')).toEqual(['construction/1.jpg', 'construction/2.jpg', 'construction/3.jpg']);
  });

  it('leaves out a file that is not a usable image, and says why', () => {
    const dir = libraryWith({
      'energy/1.jpg': JPG,
      'energy/2.jpg': PNG,
      'energy/3.gif': Buffer.from('GIF89a'),
      'energy/4.png': Buffer.alloc(MAX_IMAGE_BYTES + 1, 0x89),
      'energy/5.webp': WEBP,
      'energy/6.png': PNG,
    });
    const { library, problems } = readImageLibrary(dir);
    expect(library.get('energy')).toEqual(['energy/1.jpg', 'energy/5.webp', 'energy/6.png']);
    expect(problems).toEqual([
      `energy/2.jpg: ${CUT}`,
      'energy/3.gif: is not a .jpg, .png or .webp file',
      'energy/4.png: is 1001 KB, more than 1000 KB',
    ]);
  });

  it('says when a main sector has fewer than 3 or more than 5 images', () => {
    const six = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`medical/${n}.jpg`, JPG]));
    const dir = libraryWith({ 'auctions/1.jpg': JPG, 'auctions/2.jpg': JPG, ...six });
    expect(readImageLibrary(dir).problems).toEqual(['medical has 6 images, needs 3 to 5', 'auctions has 2 images, needs 3 to 5']);
  });

  it('names a folder or file the library does not know, but not its README', () => {
    const dir = libraryWith({ 'README.md': Buffer.from('#'), 'roads/1.jpg': JPG, 'loose.jpg': JPG });
    expect(readImageLibrary(dir).problems).toEqual(['"loose.jpg" is not a main sector\'s folder', '"roads" is not a main sector\'s folder']);
  });

  it('counts a missing folder as no images', () => {
    const { library, problems } = readImageLibrary(path.join(tempDir(), 'none'));
    expect(library.get('technology')).toEqual([]);
    expect(problems).toHaveLength(GROUPS.length);
    expect(problems[0]).toBe('construction has 0 images, needs 3 to 5');
  });

  it("the project's own library is complete: 3 to 5 usable images in every main sector's folder", () => {
    const { library, problems } = readImageLibrary(LIBRARY_DIR);
    expect(problems).toEqual([]);
    for (const group of GROUPS) expect(library.get(group)!.length, group).toBeGreaterThanOrEqual(3);
  });

  it('leaves out an image cut short, whatever its type (RV17-02)', () => {
    const dir = libraryWith({
      'water/1.jpg': JPG.subarray(0, JPG.length - 2),
      'water/2.png': PNG.subarray(0, PNG.length - 5),
      'water/3.webp': WEBP.subarray(0, WEBP.length - 1),
      'water/4.webp': Buffer.concat([WEBP, Buffer.from('xx')]),
      'water/5.jpg': JPG,
      'water/6.png': PNG,
      'water/7.webp': WEBP,
    });
    const { library, problems } = readImageLibrary(dir);
    expect(library.get('water')).toEqual(['water/5.jpg', 'water/6.png', 'water/7.webp']);
    expect(problems).toEqual([`water/1.jpg: ${CUT}`, `water/2.png: ${CUT}`, `water/3.webp: ${CUT}`, `water/4.webp: ${CUT}`]);
  });

  it('a file in place of a sector folder, or of the library, is named and nothing throws (RV17-01)', () => {
    const dir = libraryWith({ water: Buffer.from('not a folder') });
    const { library, problems } = readImageLibrary(dir);
    expect(library.get('water')).toEqual([]);
    expect(library.get('construction')).toHaveLength(3);
    expect(problems).toEqual(['"water" is not a main sector\'s folder', 'water is not a folder', 'water has 0 images, needs 3 to 5']);

    const file = path.join(tempDir(), 'assets');
    writeFileSync(file, 'x');
    expect(readImageLibrary(file).problems[0]).toBe('the library folder is not a folder');
  });

  it('the start warns while the library is not complete, and says nothing once it is (CNT-04, RV17-03)', () => {
    expect(libraryWarning(libraryWith({ 'auctions/1.jpg': JPG }))).toBe('The sector image library has 1 problems; see them with npm run images:check');
    expect(libraryWarning(libraryWith({}))).toBeNull();
  });
});

describe('CNT-04 rotating the images', () => {
  const library = (groups: Partial<Record<ImageGroup, string[]>>): ImageLibrary => new Map(Object.entries(groups) as [ImageGroup, string[]][]);
  const LIB = library({ construction: ['construction/1.jpg', 'construction/2.jpg', 'construction/3.jpg'], general: ['general/1.jpg', 'general/2.jpg'] });

  it('uses each image of the sector before any comes again, so none comes twice in a row', () => {
    const db = database();
    const picks = [1, 2, 3, 4, 5, 6, 7].map((id) => pickSectorImage(db, LIB, 'التشييد و البناء', id, NOW));
    expect(picks).toEqual(['construction/1.jpg', 'construction/2.jpg', 'construction/3.jpg', 'construction/1.jpg', 'construction/2.jpg', 'construction/3.jpg', 'construction/1.jpg']);
  });

  it('records each use with its tender and time', () => {
    const db = database();
    pickSectorImage(db, LIB, 'المقاولات العامة و التوريدات', 184233, NOW);
    expect(db.prepare('SELECT image, tender_id, used_at FROM image_usage').all()).toEqual([
      { image: 'construction/1.jpg', tender_id: 184233, used_at: NOW.toISOString() },
    ]);
  });

  it("keeps each main sector's turn apart, and picks an image added later first", () => {
    const db = database();
    expect(pickSectorImage(db, LIB, 'التشييد و البناء', 1, NOW)).toBe('construction/1.jpg');
    expect(pickSectorImage(db, LIB, null, 2, NOW)).toBe('general/1.jpg');
    expect(pickSectorImage(db, LIB, 'التشييد و البناء', 3, NOW)).toBe('construction/2.jpg');
    const more = library({ construction: ['construction/0.jpg', ...LIB.get('construction')!] });
    expect(pickSectorImage(db, more, 'التشييد و البناء', 4, NOW)).toBe('construction/0.jpg');
    expect(pickSectorImage(db, more, 'التشييد و البناء', 5, NOW)).toBe('construction/3.jpg');
  });

  it('takes the general images when the sector has none, and none when neither has', () => {
    const db = database();
    expect(pickSectorImage(db, LIB, 'سياحة و رحلات', 1, NOW)).toBe('general/1.jpg');
    expect(pickSectorImage(db, LIB, 'قطاع لسه جديد', 2, NOW)).toBe('general/2.jpg');
    expect(pickSectorImage(db, library({}), 'سياحة و رحلات', 3, NOW)).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM image_usage').get()).toEqual({ n: 2 });
  });

  it('with one image, uses it every time', () => {
    const db = database();
    const one = library({ medical: ['medical/1.jpg'] });
    expect([1, 2].map((id) => pickSectorImage(db, one, 'القطاع الطبي و العلمي', id, NOW))).toEqual(['medical/1.jpg', 'medical/1.jpg']);
  });
});
