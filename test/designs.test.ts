import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PostDesign } from '../src/config.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { createDesigns, DESIGN_NAMES, DESIGNS, templateFile } from '../src/tenders/render/designs.ts';

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function database(): Db {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-designs-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  return db;
}

const at = () => new Date('2026-12-04T10:00:00Z');

describe('CNT-15 the post designs (ADR-060)', () => {
  it('CNT-15 every design has every template, and a name for the board', () => {
    for (const design of DESIGNS) {
      for (const name of ['tender', 'archive', 'lesson'] as const) expect(existsSync(templateFile(design, name)), `${design}/${name}`).toBe(true);
      expect(DESIGN_NAMES[design]).toBe(`تصميم ${design.toUpperCase()}`);
    }
  });

  it('CNT-15 with "rotate" a new post takes the design after its family\'s last, from the first again after the last', () => {
    const designs = createDesigns(database(), 'rotate', at);
    const taken = [1, 2, 3, 4].map((n) => {
      const design = designs.next('tender');
      designs.record(`tender-${n}.png`, design, 'tender', true, null);
      return design;
    });
    expect(taken).toEqual(['a', 'b', 'c', 'a']);
  });

  it('CNT-15 each family takes the designs in its own turn', () => {
    const designs = createDesigns(database(), 'rotate', at);
    designs.record('t1.png', 'a', 'tender', true, null);
    designs.record('t2.png', 'b', 'tender', true, null);
    expect(designs.next('archive')).toBe('a');
    designs.record('ar1.png', 'a', 'archive', true, null);
    expect(designs.next('lesson')).toBe('a');
    expect(designs.next('tender')).toBe('c');
    expect(designs.next('archive')).toBe('b');
  });

  it('CNT-15 an image that kept its post\'s design (a swap or a new image) does not move the turn', () => {
    const designs = createDesigns(database(), 'rotate', at);
    designs.record('t1.png', 'a', 'tender', true, null);
    designs.record('t2.png', 'b', 'tender', true, null);
    // The first post gets a new image and keeps its design A: the next post still takes C.
    designs.record('t1-new.png', designs.of('t1.png')!, 'tender', false, null);
    expect(designs.of('t1-new.png')).toBe('a');
    expect(designs.next('tender')).toBe('c');
  });

  it.each(['a', 'b', 'c'] as const)('CNT-15 POST_DESIGN %s fixes every new post to that design', (setting: PostDesign) => {
    const designs = createDesigns(database(), setting, at);
    designs.record('t1.png', 'a', 'tender', true, null);
    designs.record('t2.png', 'b', 'tender', true, null);
    for (const family of ['tender', 'archive', 'lesson'] as const) expect(designs.next(family)).toBe(setting);
  });

  it('CNT-15 knows the design of an image made with one, and none for an image made before CNT-15', () => {
    const db = database();
    const designs = createDesigns(db, 'rotate', at);
    designs.record('t1.png', 'c', 'lesson', true, null);
    expect(designs.of('t1.png')).toBe('c');
    expect(designs.of('older.png')).toBeNull();
    expect(db.prepare('SELECT * FROM post_designs').all()).toEqual([{ file: 't1.png', design: 'c', family: 'lesson', turn: 1, post_id: null, at: '2026-12-04T10:00:00.000Z' }]);
  });

  it("CNT-15 a day's tender posts take the designs in turn from a first that moves on each day, so each place has every design (RV63-03)", () => {
    const designs = createDesigns(database(), 'rotate', at);
    const week = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'];
    const days = week.map((day) => [0, 1, 2].map((slot) => designs.ofSlot(day, slot)).join(''));
    expect(days).toEqual(['abc', 'bca', 'cab', 'abc', 'bca', 'cab']);
    // With the defaults the first place is LinkedIn's and WhatsApp's only post: over three days it has every design.
    expect(new Set(days.slice(0, 3).map((d) => d[0]))).toEqual(new Set(DESIGNS));
    // And across a month's end and a year's.
    expect(['2026-12-31', '2027-01-01'].map((day) => designs.ofSlot(day, 0))).toEqual(['b', 'c']);
  });

  it.each(['a', 'b', 'c'] as const)('CNT-15 POST_DESIGN %s fixes every place of the day too', (setting: PostDesign) => {
    const designs = createDesigns(database(), setting, at);
    for (const slot of [0, 1, 2]) expect(designs.ofSlot('2026-11-28', slot)).toBe(setting);
  });

  it("CNT-15 a post keeps its design after the admin's own image, which shows none (RV63-02)", () => {
    const designs = createDesigns(database(), 'rotate', at);
    designs.record('t1.png', 'b', 'tender', true, 7);
    designs.record('t2.png', 'c', 'tender', true, 8);
    // Post 7's image is replaced by the admin's own: the board names no design for it, the post keeps B.
    expect(designs.of('own-7.jpg')).toBeNull();
    expect(designs.ofPost({ id: 7, image: 'own-7.jpg' })).toBe('b');
    expect(designs.ofPost({ id: 9, image: 'own-9.jpg' })).toBeNull();
    // A new image of the post is recorded with it: the latest is the post's.
    designs.record('t1-new.png', 'b', 'tender', false, 7);
    expect(designs.ofPost({ id: 7, image: 'own-7.jpg' })).toBe('b');
    expect(designs.next('archive')).toBe('a');
  });
});
