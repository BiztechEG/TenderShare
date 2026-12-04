import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PostDesign } from '../../config.ts';
import type { Db } from '../../engine/db/database.ts';

/** The three design directions (CNT-15, ADR-060); each has every template, feed and story */
export const DESIGNS = ['a', 'b', 'c'] as const;
export type Design = (typeof DESIGNS)[number];
/** How the board and the bot name a design */
export const DESIGN_NAMES: Record<Design, string> = { a: 'تصميم A', b: 'تصميم B', c: 'تصميم C' };
/** Tender posts (free and paid), archive posts and lesson posts each take the designs in their own turn */
export type DesignFamily = 'tender' | 'archive' | 'lesson';
/** A design's templates: the post is the feed size, its story the same template laid out tall (EXT-01, ADR-051) */
export type TemplateName = 'tender' | 'archive' | 'lesson';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const TEMPLATES_DIR = path.join(ROOT, 'templates');

export function templateFile(design: Design, name: TemplateName): string {
  return path.join(TEMPLATES_DIR, design, `${name}.html`);
}

export interface Designs {
  /** The design a new post of the family takes: POST_DESIGN's, or with `rotate` the one after the family's last */
  next(family: DesignFamily): Design;
  /** The design an image was made with; null for one made before CNT-15 */
  of(file: string): Design | null;
  /** Records an image's design; `turn` when a new post took it, not when a swap or a new image kept its post's */
  record(file: string, design: Design, family: DesignFamily, turn: boolean): void;
}

/** Each post's design, kept in `post_designs` (CNT-15, ADR-060) */
export function createDesigns(db: Db, setting: PostDesign, now: () => Date = () => new Date()): Designs {
  const last = db.prepare('SELECT design FROM post_designs WHERE family = ? AND turn = 1 ORDER BY rowid DESC LIMIT 1');
  const one = db.prepare('SELECT design FROM post_designs WHERE file = ?');
  const save = db.prepare('INSERT OR REPLACE INTO post_designs (file, design, family, turn, at) VALUES (?, ?, ?, ?, ?)');
  return {
    next(family) {
      if (setting !== 'rotate') return setting;
      const row = last.get(family) as { design: Design } | undefined;
      return row ? DESIGNS[(DESIGNS.indexOf(row.design) + 1) % DESIGNS.length]! : DESIGNS[0];
    },
    of(file) {
      return (one.get(file) as { design: Design } | undefined)?.design ?? null;
    },
    record(file, design, family, turn) {
      save.run(file, design, family, turn ? 1 : 0, now().toISOString());
    },
  };
}
