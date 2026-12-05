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
  /** The design a new archive or educational post takes: POST_DESIGN's, or with `rotate` the one after the family's last */
  next(family: DesignFamily): Design;
  /**
   * The design of a day's tender post by its place in the day (0 the first): POST_DESIGN's, or with `rotate` the three
   * in turn from a first that moves on by one each day. A place is a platform's time, so over three days each platform
   * and hour has every design (ADR-060, RV63-03); a tender passed over leaves its place's design to the next one.
   */
  ofSlot(day: string, slot: number): Design;
  /** The design an image was made with; null for one made before CNT-15, or for the admin's own image (APR-08) */
  of(file: string): Design | null;
  /** The post's design: its image's, else the last one recorded for the post, so the admin's own image keeps it (RV63-02) */
  ofPost(post: { id: number; image: string }): Design | null;
  /**
   * Records an image's design and its post (null until the post is saved); `turn` when a new post took it, not when a
   * swap or a new image kept its post's. A new post's turn is recorded with the post, so a post not saved takes none (RV63-01).
   */
  record(file: string, design: Design, family: DesignFamily, turn: boolean, post: number | null): void;
}

const DAY_MS = 86_400_000;

/** Each post's design, kept in `post_designs` (CNT-15, ADR-060) */
export function createDesigns(db: Db, setting: PostDesign, now: () => Date = () => new Date()): Designs {
  const last = db.prepare('SELECT design FROM post_designs WHERE family = ? AND turn = 1 ORDER BY rowid DESC LIMIT 1');
  const one = db.prepare('SELECT design FROM post_designs WHERE file = ?');
  const ofItsPost = db.prepare('SELECT design FROM post_designs WHERE post_id = ? ORDER BY rowid DESC LIMIT 1');
  const save = db.prepare('INSERT OR REPLACE INTO post_designs (file, design, family, turn, post_id, at) VALUES (?, ?, ?, ?, ?, ?)');
  const of = (file: string) => (one.get(file) as { design: Design } | undefined)?.design ?? null;
  return {
    next(family) {
      if (setting !== 'rotate') return setting;
      const row = last.get(family) as { design: Design } | undefined;
      return row ? DESIGNS[(DESIGNS.indexOf(row.design) + 1) % DESIGNS.length]! : DESIGNS[0];
    },
    ofSlot(day, slot) {
      if (setting !== 'rotate') return setting;
      const days = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
      return DESIGNS[(days + slot) % DESIGNS.length]!;
    },
    of,
    ofPost(post) {
      return of(post.image) ?? (ofItsPost.get(post.id) as { design: Design } | undefined)?.design ?? null;
    },
    record(file, design, family, turn, post) {
      save.run(file, design, family, turn ? 1 : 0, post, now().toISOString());
    },
  };
}
