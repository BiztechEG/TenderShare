import type { Db } from '../db/database.ts';
import { PLATFORM_NAMES, PLATFORMS, type Platform } from '../platforms.ts';

/** A post's state on one platform (overview §3) */
export const TARGET_STATES = ['prepared', 'approved', 'rejected', 'expired', 'publishing', 'published', 'failed', 'unknown'] as const;
export type TargetState = (typeof TARGET_STATES)[number];

/** Each state as the admin reads it */
export const STATE_NAMES: Record<TargetState, string> = {
  prepared: 'مستني الموافقة',
  approved: 'متوافق عليه',
  rejected: 'مرفوض',
  expired: 'فات ميعاد موافقته',
  publishing: 'بيتنشر دلوقتي',
  published: 'اتنشر',
  failed: 'فشل',
  unknown: 'مش معروف اتنشر ولا لأ',
};

/** Who acted, as `events` records it */
export type Source = 'board' | 'bot' | 'scheduler' | 'idea' | 'restore';

/** What a post is built on: a kind and the idea's ID for it (for tenders, `tender` and the tender's ID) */
export interface Item {
  kind: string;
  id: string;
}

/** What the idea hands the engine for a new post (overview §2). Times are local, "YYYY-MM-DDTHH:MM". */
export interface ReadyPost {
  kind: string;
  /** A time after which none of its targets is approved or published; never moves */
  endsAt?: string | null;
  captions: Partial<Record<Platform, string>>;
  /** The image file's full path */
  image: string;
  items: Item[];
  targets: { platform: Platform; at: string }[];
}

export interface Target {
  id: number;
  platform: Platform;
  at: string;
  state: TargetState;
  approvedRevision: number | null;
  approvedBy: string | null;
  approvedAt: string | null;
  externalId: string | null;
  lastError: string | null;
}

export interface Post {
  id: number;
  kind: string;
  endsAt: string | null;
  revision: number;
  captions: Partial<Record<Platform, string>>;
  image: string;
  items: Item[];
  /** In the order of PLATFORMS */
  targets: Target[];
  createdAt: string;
}

/** A post's new content from a regenerate or a swap; what is left out stays */
export interface NewContent {
  captions?: Partial<Record<Platform, string>>;
  image?: string;
  items?: Item[];
}

/** An action refused by a rule; its message, in Arabic, is shown to the admin as it is */
export class PostRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PostRefused';
  }
}

const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** Once a target has started publishing (or may have), the post's items, captions and image are fixed (overview §2). */
const STARTED: readonly TargetState[] = ['publishing', 'published', 'unknown'];
/** Targets that can still be approved again after a change */
const OPEN: readonly TargetState[] = ['prepared', 'approved'];

interface PostRow {
  id: number;
  kind: string;
  ends_at: string | null;
  revision: number;
  captions: string;
  image: string;
  created_at: string;
}
interface TargetRow {
  id: number;
  post_id: number;
  platform: Platform;
  planned_at: string;
  state: TargetState;
  approved_revision: number | null;
  approved_by: string | null;
  approved_at: string | null;
  external_id: string | null;
  last_error: string | null;
}

export type Posts = ReturnType<typeof createPosts>;

/**
 * The only way to change posts and their targets (overview §2): every change runs in one transaction and is written
 * to `events`. An approval is for one revision; any change of content, platforms or time makes a new revision and puts
 * the post's approved targets back to `prepared`.
 */
export function createPosts(db: Db, now: () => Date = () => new Date()) {
  const stamp = () => now().toISOString();
  const insertEvent = db.prepare('INSERT INTO events (at, post_id, target_id, revision, source, action, detail) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const event = (postId: number, targetId: number | null, revision: number, source: Source, action: string, detail?: unknown) =>
    insertEvent.run(stamp(), postId, targetId, revision, source, action, detail === undefined ? null : JSON.stringify(detail));

  const toPost = (row: PostRow): Post => {
    const items = db.prepare('SELECT item_kind AS kind, item_id AS id FROM post_items WHERE post_id = ? ORDER BY rowid').all(row.id) as Item[];
    const targets = (db.prepare('SELECT * FROM post_targets WHERE post_id = ?').all(row.id) as TargetRow[])
      .map(toTarget)
      .sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform));
    return { id: row.id, kind: row.kind, endsAt: row.ends_at, revision: row.revision, captions: JSON.parse(row.captions), image: row.image, items, targets, createdAt: row.created_at };
  };

  function get(id: number): Post | null {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as PostRow | undefined;
    return row ? toPost(row) : null;
  }

  const load = (id: number): Post => {
    const post = get(id);
    if (!post) throw new PostRefused(`البوست ${id} مش موجود`);
    return post;
  };
  const sameRevision = (post: Post, revision: number) => {
    if (revision !== post.revision) {
      throw new PostRefused(`البوست ${post.id} اتغيّر من ساعة ما فتحته (بقى نسخة ${post.revision} مش ${revision}): بص عليه تاني`);
    }
  };
  const notStarted = (post: Post) => {
    const started = post.targets.filter((t) => STARTED.includes(t.state));
    if (started.length > 0) {
      throw new PostRefused(`البوست ${post.id} بدأ يتنشر على ${started.map((t) => PLATFORM_NAMES[t.platform]).join('، ')}: محتواه مبقاش ينفع يتغيّر`);
    }
  };
  const checkTime = (post: Pick<Post, 'endsAt'>, at: string) => {
    if (!isLocalTime(at)) throw new PostRefused(`"${at}" مش ميعاد صحيح`);
    if (post.endsAt !== null && at > post.endsAt) throw new PostRefused(`الميعاد ${at.replace('T', ' ')} بعد آخر البوست (${post.endsAt.replace('T', ' ')})`);
  };

  /** A new revision: approved targets back to `prepared`, and the change itself recorded */
  const newRevision = (post: Post, source: Source, action: string, detail?: unknown) => {
    const revision = post.revision + 1;
    db.prepare('UPDATE posts SET revision = ? WHERE id = ?').run(revision, post.id);
    for (const t of post.targets.filter((t) => t.state === 'approved')) {
      db.prepare("UPDATE post_targets SET state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(t.id);
      event(post.id, t.id, revision, source, 'back to prepared', { reason: action });
    }
    event(post.id, null, revision, source, action, detail);
  };

  const create = db.transaction((ready: ReadyPost, source: Source = 'idea'): number => {
    const endsAt = ready.endsAt ?? null;
    if (ready.items.length === 0) throw new PostRefused('البوست لازم يبقى مبني على حاجة واحدة على الأقل');
    checkItems(ready.items);
    if (ready.targets.length === 0) throw new PostRefused('البوست لازم يروح لمنصة واحدة على الأقل');
    const platforms = ready.targets.map((t) => t.platform);
    if (new Set(platforms).size !== platforms.length) throw new PostRefused('فيه منصة متكررة');
    for (const t of ready.targets) {
      if (!PLATFORMS.includes(t.platform)) throw new PostRefused(`"${t.platform}" مش منصة`);
      if (!ready.captions[t.platform]?.trim()) throw new PostRefused(`مفيش كابشن لـ ${PLATFORM_NAMES[t.platform]}`);
      checkTime({ endsAt }, t.at);
    }
    const id = Number(
      db.prepare('INSERT INTO posts (kind, ends_at, revision, captions, image, created_at) VALUES (?, ?, 1, ?, ?, ?)').run(ready.kind, endsAt, JSON.stringify(ready.captions), ready.image, stamp())
        .lastInsertRowid,
    );
    const item = db.prepare('INSERT INTO post_items (post_id, item_kind, item_id) VALUES (?, ?, ?)');
    for (const i of ready.items) item.run(id, i.kind, i.id);
    const target = db.prepare("INSERT INTO post_targets (post_id, platform, planned_at, state) VALUES (?, ?, ?, 'prepared')");
    for (const t of ready.targets) target.run(id, t.platform, t.at);
    event(id, null, 1, source, 'created', { kind: ready.kind, items: ready.items, targets: ready.targets });
    return id;
  });

  return {
    create,
    get,

    /** Posts with a target still to see or already out (not only rejected or expired), by their first time */
    list(): Post[] {
      const rows = db
        .prepare(
          `SELECT p.* FROM posts p
           WHERE EXISTS (SELECT 1 FROM post_targets t WHERE t.post_id = p.id AND t.state NOT IN ('rejected', 'expired'))
           ORDER BY (SELECT MIN(planned_at) FROM post_targets t WHERE t.post_id = p.id), p.id`,
        )
        .all() as PostRow[];
      return rows.map(toPost);
    },

    /** The idea's IDs of every item of this kind already in a post, whatever came of it ("never posted before", CNT-01) */
    itemsInPosts(kind: string): Set<string> {
      const rows = db.prepare('SELECT DISTINCT item_id FROM post_items WHERE item_kind = ?').all(kind) as { item_id: string }[];
      return new Set(rows.map((r) => r.item_id));
    },

    /** Approves every `prepared` target of the post at this revision */
    approve: db.transaction((postId: number, revision: number, source: Source, by: string): Target[] => {
      const post = load(postId);
      sameRevision(post, revision);
      const waiting = post.targets.filter((t) => t.state === 'prepared');
      if (waiting.length === 0) throw new PostRefused(`البوست ${postId} مفيهوش حاجة مستنية موافقة`);
      for (const t of waiting) {
        db.prepare("UPDATE post_targets SET state = 'approved', approved_revision = ?, approved_by = ?, approved_at = ? WHERE id = ?").run(revision, by, stamp(), t.id);
        event(postId, t.id, revision, source, 'approved', { by });
      }
      return waiting;
    }),

    /** Rejects every target of the post not published or publishing yet */
    reject: db.transaction((postId: number, revision: number, source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const open = post.targets.filter((t) => OPEN.includes(t.state));
      if (open.length === 0) throw new PostRefused(`البوست ${postId} مفيهوش حاجة لسه ينفع تترفض`);
      for (const t of open) {
        db.prepare("UPDATE post_targets SET state = 'rejected' WHERE id = ?").run(t.id);
        event(postId, t.id, revision, source, 'rejected');
      }
    }),

    /** A platform's caption, edited */
    setCaption: db.transaction((postId: number, revision: number, platform: Platform, text: string, source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      notStarted(post);
      const caption = text.replace(/\r\n/g, '\n').trim();
      if (caption === '') throw new PostRefused('الكابشن مينفعش يبقى فاضي');
      if (!post.targets.some((t) => t.platform === platform)) throw new PostRefused(`البوست ${postId} مش رايح ${PLATFORM_NAMES[platform]}`);
      if (post.captions[platform] === caption) return;
      db.prepare('UPDATE posts SET captions = ? WHERE id = ?').run(JSON.stringify({ ...post.captions, [platform]: caption }), postId);
      newRevision(post, source, 'caption edited', { platform });
    }),

    /** A platform's time, changed; only a target not published or publishing yet */
    setTime: db.transaction((postId: number, revision: number, platform: Platform, at: string, source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const target = post.targets.find((t) => t.platform === platform);
      if (!target || !OPEN.includes(target.state)) throw new PostRefused(`البوست ${postId} مالوش ${PLATFORM_NAMES[platform]} ينفع ميعاده يتغيّر`);
      checkTime(post, at);
      if (target.at === at) return;
      db.prepare('UPDATE post_targets SET planned_at = ? WHERE id = ?').run(at, target.id);
      newRevision(post, source, 'time changed', { platform, from: target.at, to: at });
    }),

    /**
     * The platforms the post goes to. A platform taken off is rejected; one added takes the earliest time of the open
     * platforms that stay (or of the post) and must have a caption. Platforms already published or publishing cannot be taken off.
     */
    setPlatforms: db.transaction((postId: number, revision: number, platforms: Platform[], source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const wanted = new Set(platforms);
      for (const p of wanted) if (!PLATFORMS.includes(p)) throw new PostRefused(`"${p}" مش منصة`);
      if (wanted.size === 0) throw new PostRefused('اختار منصة واحدة على الأقل، أو ارفض البوست');
      const live = (t: Target) => t.state !== 'rejected' && t.state !== 'expired';
      const off = post.targets.filter((t) => live(t) && !wanted.has(t.platform));
      const on = [...wanted].filter((p) => !post.targets.some((t) => t.platform === p && live(t)));
      if (off.length === 0 && on.length === 0) return;
      for (const t of off) if (!OPEN.includes(t.state)) throw new PostRefused(`${PLATFORM_NAMES[t.platform]} حالته "${STATE_NAMES[t.state]}": مينفعش تتشال`);
      const times = post.targets.filter((t) => OPEN.includes(t.state) && !off.includes(t)).map((t) => t.at).sort();
      const at = times[0] ?? post.targets.map((t) => t.at).sort()[0]!;
      for (const p of on) if (!post.captions[p]?.trim()) throw new PostRefused(`مفيش كابشن لـ ${PLATFORM_NAMES[p]}`);

      for (const t of off) {
        db.prepare("UPDATE post_targets SET state = 'rejected', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(t.id);
        event(postId, t.id, post.revision + 1, source, 'platform taken off');
      }
      for (const p of on) {
        const old = post.targets.find((t) => t.platform === p);
        if (old) db.prepare("UPDATE post_targets SET state = 'prepared', planned_at = ?, approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(at, old.id);
        else db.prepare("INSERT INTO post_targets (post_id, platform, planned_at, state) VALUES (?, ?, ?, 'prepared')").run(postId, p, at);
      }
      // The targets just taken off are no longer approved, so newRevision only resets the others.
      newRevision({ ...post, targets: post.targets.filter((t) => !off.includes(t)) }, source, 'platforms changed', { off: off.map((t) => t.platform), on, at });
    }),

    /** New content from the idea: a regenerated image or a swapped item (overview §2) */
    replaceContent: db.transaction((postId: number, revision: number, content: NewContent, source: Source, action: 'image regenerated' | 'item swapped'): void => {
      const post = load(postId);
      sameRevision(post, revision);
      notStarted(post);
      if (content.items !== undefined && content.items.length === 0) throw new PostRefused('البوست لازم يبقى مبني على حاجة واحدة على الأقل');
      if (content.items) checkItems(content.items);
      const captions = content.captions ?? post.captions;
      for (const t of post.targets) if (OPEN.includes(t.state) && !captions[t.platform]?.trim()) throw new PostRefused(`مفيش كابشن لـ ${PLATFORM_NAMES[t.platform]}`);
      db.prepare('UPDATE posts SET captions = ?, image = ? WHERE id = ?').run(JSON.stringify(captions), content.image ?? post.image, postId);
      if (content.items) {
        db.prepare('DELETE FROM post_items WHERE post_id = ?').run(postId);
        const item = db.prepare('INSERT INTO post_items (post_id, item_kind, item_id) VALUES (?, ?, ?)');
        for (const i of content.items) item.run(postId, i.kind, i.id);
      }
      newRevision(post, source, action, content.items ? { from: post.items, to: content.items } : undefined);
    }),
  };
}

/** "YYYY-MM-DDTHH:MM" naming a real day and minute: 2026-02-30 or 24:00 is not one (RV16-04) */
function isLocalTime(at: string): boolean {
  if (!LOCAL_TIME.test(at)) return false;
  const [y, m, d, h, min] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return m >= 1 && m <= 12 && d >= 1 && d <= days && h <= 23 && min <= 59;
}

function checkItems(items: Item[]): void {
  if (new Set(items.map((i) => JSON.stringify([i.kind, i.id]))).size !== items.length) throw new PostRefused('فيه حاجة متكررة في البوست');
}

function toTarget(row: TargetRow): Target {
  return {
    id: row.id,
    platform: row.platform,
    at: row.planned_at,
    state: row.state,
    approvedRevision: row.approved_revision,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    externalId: row.external_id,
    lastError: row.last_error,
  };
}
