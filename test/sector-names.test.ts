import { describe, expect, it } from 'vitest';
import { buildCaption } from '../src/tenders/content/caption.ts';
import { FORMER_NAMES, looseName, sectorKey, unknownSectors } from '../src/tenders/content/sector-names.ts';
import { SECTORS } from '../src/tenders/content/sectors.ts';
import { groupOf, IMAGE_GROUPS } from '../src/tenders/render/sector-images.ts';
import { tender } from './fixtures/tenders.ts';

const formers = Object.entries(FORMER_NAMES);

describe('CNT-12 the corrected sector names', () => {
  it('holds the 39 corrected names, and each former name points to one of them and differs from it', () => {
    expect(Object.keys(SECTORS)).toHaveLength(39);
    for (const [former, current] of formers) {
      expect(SECTORS[current], current).toBeDefined();
      expect(former).not.toBe(current);
    }
    // No spelling, current or former, may stand for two sectors.
    const owner = new Map<string, string>();
    for (const [spelling, current] of [...Object.keys(SECTORS).map((name) => [name, name]), ...formers]) {
      const loose = looseName(spelling!);
      expect(owner.get(loose) ?? current, spelling).toBe(current);
      owner.set(loose, current!);
    }
    expect(Object.values(IMAGE_GROUPS).flat().every((name) => SECTORS[name] !== undefined)).toBe(true);
  });

  it('gives the current name for a current or a former name, and null for one it does not know', () => {
    for (const name of Object.keys(SECTORS)) expect(sectorKey(name)).toBe(name);
    for (const [former, current] of formers) expect(sectorKey(former)).toBe(current);
    expect(sectorKey('قطاع جديد')).toBeNull();
    expect(sectorKey(null)).toBeNull();
  });

  it('knows a name typed a little differently: hamza, ة or ه, ى or ي, a spaced و, extra spaces', () => {
    expect(sectorKey('اجهزة حاسب و برمجيات')).toBe('أجهزة حاسب وبرمجيات');
    expect(sectorKey('النظافة وشؤون البيئة')).toBe('النظافة وشئون البيئة');
    expect(sectorKey('شبكات المياة والصرف')).toBe('شبكات المياه والصرف');
    expect(sectorKey('معدات بحرية وخدمات موانى')).toBe('معدات بحرية وخدمات موانئ');
    expect(sectorKey('  التشييد   و البناء ')).toBe('التشييد والبناء');
  });

  it('gives a tender with a former name the same "who is it for" line and hashtag as the corrected name', () => {
    for (const [former, current] of formers) {
      const now = buildCaption(tender({ id: 1, sector: current }), 'real');
      const before = buildCaption(tender({ id: 1, sector: former }), 'real');
      expect(before.telegram.replace(former, current), former).toBe(now.telegram);
      expect(before.feed.replace(former, current), former).toBe(now.feed);
      expect(now.feed).toContain(SECTORS[current]!.audience);
      expect(now.feed).toContain(`#${SECTORS[current]!.hashtag}`);
    }
  });

  it('gives a tender with a former name the same sector images as the corrected name', () => {
    for (const group of Object.keys(IMAGE_GROUPS) as (keyof typeof IMAGE_GROUPS)[]) {
      for (const current of IMAGE_GROUPS[group]) expect(groupOf(current)).toBe(group);
    }
    for (const [former, current] of formers) expect(groupOf(former), former).toBe(groupOf(current));
    expect(groupOf('قطاع جديد')).toBe('general');
  });

  it('lists each sector it knows under neither name, once', () => {
    expect(unknownSectors(['قطاع جديد', 'التشييد والبناء', 'التشييد و البناء', null, ' قطاع  جديد', ''])).toEqual(['قطاع جديد']);
  });
});
