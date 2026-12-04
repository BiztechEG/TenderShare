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
      designs.record(`tender-${n}.png`, design, 'tender', true);
      return design;
    });
    expect(taken).toEqual(['a', 'b', 'c', 'a']);
  });

  it('CNT-15 each family takes the designs in its own turn', () => {
    const designs = createDesigns(database(), 'rotate', at);
    designs.record('t1.png', 'a', 'tender', true);
    designs.record('t2.png', 'b', 'tender', true);
    expect(designs.next('archive')).toBe('a');
    designs.record('ar1.png', 'a', 'archive', true);
    expect(designs.next('lesson')).toBe('a');
    expect(designs.next('tender')).toBe('c');
    expect(designs.next('archive')).toBe('b');
  });

  it('CNT-15 an image that kept its post\'s design (a swap or a new image) does not move the turn', () => {
    const designs = createDesigns(database(), 'rotate', at);
    designs.record('t1.png', 'a', 'tender', true);
    designs.record('t2.png', 'b', 'tender', true);
    // The first post gets a new image and keeps its design A: the next post still takes C.
    designs.record('t1-new.png', designs.of('t1.png')!, 'tender', false);
    expect(designs.of('t1-new.png')).toBe('a');
    expect(designs.next('tender')).toBe('c');
  });

  it.each(['a', 'b', 'c'] as const)('CNT-15 POST_DESIGN %s fixes every new post to that design', (setting: PostDesign) => {
    const designs = createDesigns(database(), setting, at);
    designs.record('t1.png', 'a', 'tender', true);
    designs.record('t2.png', 'b', 'tender', true);
    for (const family of ['tender', 'archive', 'lesson'] as const) expect(designs.next(family)).toBe(setting);
  });

  it('CNT-15 knows the design of an image made with one, and none for an image made before CNT-15', () => {
    const db = database();
    const designs = createDesigns(db, 'rotate', at);
    designs.record('t1.png', 'c', 'lesson', true);
    expect(designs.of('t1.png')).toBe('c');
    expect(designs.of('older.png')).toBeNull();
    expect(db.prepare('SELECT * FROM post_designs').all()).toEqual([{ file: 't1.png', design: 'c', family: 'lesson', turn: 1, at: '2026-12-04T10:00:00.000Z' }]);
  });
});
