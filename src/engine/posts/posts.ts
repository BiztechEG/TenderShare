import { BACKUP_COPY_KEY } from '../db/backup.ts';
import { captionProblem } from '../caption-limits.ts';
import type { Db } from '../db/database.ts';
import { FORMATS, type Format, PLATFORM_NAMES, PLATFORMS, type Platform, STORY_PLATFORMS, targetName } from '../platforms.ts';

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

/**
 * The person who pressed a bot button (APR-14): their Telegram name and @username as they were at the press, and the
 * chat it came from. Recorded as `who` in the event's detail.
 */
export interface Who {
  chat: string;
  name: string | null;
  username: string | null;
}

/** What a post is built on: a kind and the idea's ID for it (for tenders, `tender` and the tender's ID) */
export interface Item {
  kind: string;
  id: string;
}

/** What the idea hands the engine for a new post (overview §2). Times are local, "YYYY-MM-DDTHH:MM". */
export interface ReadyPost {
  kind: string;
  /**
   * A time after which none of its targets is approved or published. It never moves, except for a kind that goes out
   * once approved with nothing of it out yet: given a time on another day, it ends with that day (ADR-099).
   */
  endsAt?: string | null;
  captions: Partial<Record<Platform, string>>;
  /** The image file's full path */
  image: string;
  /**
   * The story's image file (EXT-01, ADR-051); with it the post gets a story on each of its platforms that takes one
   * (STORY_PLATFORMS), a minute after the post there
   */
  storyImage?: string | null;
  /** The image's alt text (CNT-14, ADR-053), sent where the platform takes one */
  altText?: string | null;
  items: Item[];
  targets: { platform: Platform; at: string }[];
}

export interface Target {
  id: number;
  platform: Platform;
  /** The post itself, or its story (ADR-051) */
  format: Format;
  at: string;
  state: TargetState;
  approvedRevision: number | null;
  approvedBy: string | null;
  approvedAt: string | null;
  externalId: string | null;
  lastError: string | null;
  /** When the admin deleted it from the bot after it went out (APR-15), ISO; it stays `published` with its link */
  deletedAt: string | null;
}

/** `approved_by` of a target the program approved by itself, with APPROVAL=off (APR-15, ADR-073) */
export const SELF_APPROVED = 'scheduler';

export interface Post {
  id: number;
  kind: string;
  endsAt: string | null;
  revision: number;
  captions: Partial<Record<Platform, string>>;
  image: string;
  /** The story's image (ADR-051); null for a post with no story, or whose stories the admin took away */
  storyImage: string | null;
  /** The image's alt text (ADR-053); null for a post made without one */
  altText: string | null;
  items: Item[];
  /** In the order of PLATFORMS, a platform's post before its story */
  targets: Target[];
  createdAt: string;
}

/** What the history page asks for (APR-06); days are local "YYYY-MM-DD" */
export interface HistoryQuery {
  from: string;
  to: string;
  platform?: Platform | undefined;
  /** Posts with a target in one of these states (on the platform, when one is asked) */
  states?: readonly TargetState[] | undefined;
  /** Posts built on one of these items, whatever their day: the days are not used then. A null kind is any kind. */
  items?: readonly { kind: string | null; id: string }[] | undefined;
}

/** One thing recorded of a post (APR-06), as `events` has it */
export interface PostEvent {
  /** ISO */
  at: string;
  /** The platform of its target; null for the whole post */
  platform: Platform | null;
  /** Its target's format (ADR-051); null for the whole post */
  format: Format | null;
  revision: number;
  source: Source;
  action: string;
  detail: Record<string, unknown> | null;
}

/** A post's new content from a regenerate or a swap; what is left out stays */
export interface NewContent {
  captions?: Partial<Record<Platform, string>>;
  image?: string;
  /** The story's new image (ADR-051); left out, a post with a story takes the new image for it too */
  storyImage?: string;
  /** The new item's alt text (ADR-053); left out, the post keeps its own (a new image describes the same post) */
  altText?: string;
  items?: Item[];
}

/**
 * The idea's new wording of a post whose day moved (ADR-099), saved with the new time in the same revision; what is
 * left out stays
 */
export type Reworded = Omit<NewContent, 'items'>;

/**
 * The times the board offers a save (APR-13, APR-19): from `first` (null: any time of today) to the end of `lastDay`
 * (null: no last day of its own)
 */
export interface TimeRange {
  first: string | null;
  lastDay: string | null;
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
const STARTED_SQL = STARTED.map((s) => `'${s}'`).join(', ');
/** Targets that can still be approved again after a change */
const OPEN: readonly TargetState[] = ['prepared', 'approved'];
/** Targets that did not go out (or may not have) and go back to `prepared` with a new time: a new revision, approved again (ADR-016) */
const AGAIN: readonly TargetState[] = ['expired', 'failed', 'unknown'];
/** States of a copy's target that may have gone out after the copy was made, as far as the copy knows (ENV-06) */
export const UNSETTLED: readonly TargetState[] = ['prepared', 'approved', 'publishing', 'failed', 'unknown'];
const UNSETTLED_SQL = UNSETTLED.map((s) => `'${s}'`).join(', ');
/**
 * The events that record a target as going out then: its platform's answer, or the admin's link for an unknown one
 * (PUB-06). One recorded on the restore page went out earlier, while the program ran from a later copy (ENV-06), so it
 * is not "published today" (RV44-02).
 */
const PUBLISHED_SQL = "'published', 'marked published'";
/** A post's first time: the history page puts it on that day (APR-06) */
const FIRST_AT_SQL = '(SELECT MIN(f.planned_at) FROM post_targets f WHERE f.post_id = p.id)';
/** A story goes out this long after its post on the same platform (ADR-051) */
export const STORY_AFTER_MINUTES = 1;

interface PostRow {
  id: number;
  kind: string;
  ends_at: string | null;
  revision: number;
  captions: string;
  image: string;
  story_image: string | null;
  alt_text: string | null;
  created_at: string;
}
interface TargetRow {
  id: number;
  post_id: number;
  platform: Platform;
  format: Format;
  planned_at: string;
  state: TargetState;
  approved_revision: number | null;
  approved_by: string | null;
  approved_at: string | null;
  external_id: string | null;
  last_error: string | null;
  deleted_at: string | null;
}

/**
 * How a kind of post goes out (overview §2, APR-03), given by the idea: one that waits for its time closes for
 * approval `closesBefore` minutes before it; one that does not goes out as soon as it is approved, until its end, and
 * its time picks its day: while nothing of it is out, a time on another day moves its end there (ADR-099).
 */
export type KindRule = { waitsForTime: true; closesBefore: number } | { waitsForTime: false };

export interface PostsOptions {
  /** Every kind the idea makes; a post of another kind is refused */
  kinds: Readonly<Record<string, KindRule>>;
  now?: () => Date;
  /**
   * Told of every target expired, once, after its transaction is saved, whether `expire` or a late `approve` closed
   * it (RV18-03); it must not throw
   */
  onExpired?: (expired: Expired[]) => void;
  /** The kill switch set in the settings (`KILL_SWITCH`, ADR-027): publishing stays stopped whatever the board says */
  killSwitch?: boolean;
  /** The most targets a platform may have on one Cairo day (PUB-04, ADR-039); a platform not named has no limit */
  dailyLimits?: Partial<Record<Platform, number>>;
}

/** The kill switch (APR-04, ADR-027): on when the settings or the board say so */
export interface KillSwitch {
  on: boolean;
  bySetting: boolean;
  byBoard: boolean;
  /** When the board's switch was last turned, ISO; null if never */
  changedAt: string | null;
  /**
   * When the copy this database was restored from was made, ISO; null when it is not a restored copy. Publishing
   * stays stopped until the admin has recorded the posts since it on the restore page (ENV-06, ADR-028).
   */
  restored: string | null;
}

/** A platform's switch on the board (APR-07, ADR-046): off, nothing is sent to it and new posts are made without it */
export interface PlatformSwitch {
  on: boolean;
  /** When it was last turned, ISO; null if never (it starts on) */
  changedAt: string | null;
}

/** Why a retry or the last step before publishing was dropped: nothing was sent (ADR-027, ADR-046) */
export type DropReason = 'kill switch' | 'platform off' | 'stopped';

/** The kind of a post recorded on the restore page: one published while the program ran from a later database (ENV-06) */
export const RESTORED_KIND = 'restored';

/** A post the admin records on the restore page: where and when it went out, its link, and what it was built on */
export interface RestoredPost {
  platform: Platform;
  at: string;
  link: string;
  items: Item[];
}

const KILL_SWITCH_KEY = 'kill_switch';
/** A platform's switch in `settings_state` (APR-07); no row: on */
const platformKey = (platform: Platform) => `platform_switch:${platform}`;

/** What `approve` did: the targets approved, and those whose approval had closed, expired in the same transaction */
export interface Approval {
  approved: Target[];
  expired: Target[];
}

/** A target that expired, for the admin's alert */
export interface Expired {
  post: Post;
  target: Target;
  /** The local time it closed: its approval's deadline, its post's end, or an hour after its time (missed) */
  closedAt: string;
  /**
   * Why: not approved in time, its post ended before it went out, approved and missed by more than an hour (PUB-07), or
   * held back when its time came because its platform had reached its daily limit (PUB-04, ADR-039)
   */
  reason: 'approval' | 'ended' | 'missed' | 'limit';
}

/** An approved target of a kind that waits for its time goes out at most this long after it; later it is missed (PUB-07) */
export const MISSED_AFTER_MINUTES = 60;
/** Shown on the board beside a missed target */
export const MISSED_NOTE = 'فات ميعاده بأكتر من ساعة ومااتنشرش: اديله ميعاد جديد ووافق عليه تاني';
/** The reason of a target found `publishing` at start: the program stopped while it was being sent (PUB-06) */
export const INTERRUPTED_NOTE = 'البرنامج وقف وهو بينشره';

/** A target found `publishing` at start (PUB-06): published when its platform's link was saved, else unknown */
export interface Interrupted {
  post: Post;
  target: Target;
  /** The link saved before the stop; null: it may or may not have gone out */
  link: string | null;
}
/** Shown on the board beside a target its platform's daily limit held back when its time came (PUB-04, ADR-039) */
export const LIMIT_NOTE = 'المنصة وصلت لحدها في اليوم ده فماتنشرش: اديله ميعاد في يوم تاني ووافق عليه تاني';
const NEW_TIME_NOTES: readonly string[] = [MISSED_NOTE, LIMIT_NOTE];
/**
 * A target waiting for the admin's new time, missed (ADR-031, RV28-01) or held back by its platform's daily limit
 * (ADR-039): it stays on the board until given a new time or rejected
 */
export const waitsForNewTime = (t: Pick<Target, 'state' | 'lastError'>): boolean => t.state === 'expired' && t.lastError !== null && NEW_TIME_NOTES.includes(t.lastError);

/** A target whose time passed without it going out: expired (missed, held back, not approved in time) or failed */
const passedTime = (t: Pick<Target, 'state'>): boolean => t.state === 'expired' || t.state === 'failed';

/**
 * The story a post's new time on a platform moves with it (ADR-052): open, or passed and sent again. An unknown story
 * may have gone out: only the admin sends it again, by its own time.
 */
function movingStory(post: Pick<Post, 'targets'>, platform: Platform): Target | undefined {
  return post.targets.find((t) => t.platform === platform && t.format === 'story' && (OPEN.includes(t.state) || passedTime(t)));
}

/** Which save a first new time is for (APR-13, RV79-01): one target's own, every waiting platform's, or the passed ones' */
export type TimeSave = { save: 'time'; platform: Platform; format: Format } | { save: 'times' } | { save: 'again' };

/** What one new time for every platform whose time passed moves and leaves (APR-10); the board and the posts share it */
export interface TimesAgain {
  /** The posts on their platforms, sent again */
  feeds: Target[];
  /** The stories that move: with their post moved, open or passed; alone, passed, once their post there went out */
  stories: Target[];
  /** What the admin is giving a time to: the posts, and the stories alone */
  lines: Target[];
  /** Unknown targets, left out: they may be out already (ADR-016) */
  unknown: Target[];
  /** Approved targets not moved, waiting for approval again with the post's new revision (ADR-016) */
  reapproved: Target[];
}
export function timesAgainOf(post: Pick<Post, 'targets'>): TimesAgain {
  const feeds = post.targets.filter((t) => t.format === 'feed' && passedTime(t));
  const moving = (p: Platform) => feeds.some((t) => t.platform === p);
  const outThere = (p: Platform) => post.targets.some((t) => t.platform === p && t.format === 'feed' && t.state === 'published');
  const stories = post.targets.filter(
    (t) => t.format === 'story' && (moving(t.platform) ? OPEN.includes(t.state) || passedTime(t) : passedTime(t) && outThere(t.platform)),
  );
  return {
    feeds,
    stories,
    lines: [...feeds, ...stories.filter((t) => !moving(t.platform))],
    unknown: post.targets.filter((t) => t.state === 'unknown'),
    reapproved: post.targets.filter((t) => t.state === 'approved' && !stories.includes(t)),
  };
}

/** The states a platform's daily count takes in (overview §2): approved, or reached `publishing` whatever came of it */
const COUNTED: readonly TargetState[] = ['approved', 'publishing', 'published', 'failed', 'unknown'];
/** When its time comes, only those that reached `publishing` count: an approved one later that day waits its turn */
const REACHED: readonly TargetState[] = ['publishing', 'published', 'failed', 'unknown'];

/** What a platform answered for a target its publisher claimed (PUB-01, ADR-016); a browser publisher's failure has its screenshot (PUB-04) */
export type Outcome = { state: 'published'; link: string } | { state: 'failed' | 'unknown'; error: string; screenshot?: string };

/** A target handed to its publisher: the post as it was approved */
export interface Claimed {
  post: Post;
  target: Target;
}

export type Posts = ReturnType<typeof createPosts>;

/**
 * The only way to change posts and their targets (overview §2): every change runs in one transaction and is written
 * to `events`. An approval is for one revision; any change of content, platforms or time makes a new revision and puts
 * the post's approved targets back to `prepared`. Approval closes at each target's deadline (APR-03): a late approval
 * is refused in the transaction that would record it, and `expire` closes the rest.
 */
export function createPosts(db: Db, options: PostsOptions) {
  const { kinds, now = () => new Date(), onExpired = () => {}, killSwitch: bySetting = false, dailyLimits = {} } = options;
  const stamp = () => now().toISOString();
  /** The kinds whose end moves with their time while nothing of them is out (ADR-099): those that go out once approved */
  const movable = Object.keys(kinds).filter((k) => kinds[k]?.waitsForTime === false);
  const readSwitch = db.prepare('SELECT value, changed_at FROM settings_state WHERE key = ?');
  const writeSwitch = db.prepare(
    'INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at',
  );
  const killSwitch = (): KillSwitch => {
    const row = readSwitch.get(KILL_SWITCH_KEY) as { value: string; changed_at: string } | undefined;
    const byBoard = row?.value === 'on';
    const restored = (readSwitch.get(BACKUP_COPY_KEY) as { value: string } | undefined)?.value ?? null;
    return { on: bySetting || byBoard || restored !== null, bySetting, byBoard, changedAt: row?.changed_at ?? null, restored };
  };
  const platformSwitch = (platform: Platform): PlatformSwitch => {
    const row = readSwitch.get(platformKey(platform)) as { value: string; changed_at: string } | undefined;
    return { on: row?.value !== 'off', changedAt: row?.changed_at ?? null };
  };
  /** Why nothing may be sent to this target now: the kill switch, or its platform's switch (ADR-046); null: go on */
  const stopped = (targetId: number): DropReason | null => {
    if (killSwitch().on) return 'kill switch';
    const row = db.prepare('SELECT platform FROM post_targets WHERE id = ?').get(targetId) as { platform: Platform } | undefined;
    return row && !platformSwitch(row.platform).on ? 'platform off' : null;
  };
  /** The restore page acts only on a restored copy, before the admin says it is done (ENV-06) */
  const restoring = (): string => {
    const restored = killSwitch().restored;
    if (restored === null) throw new PostRefused('البرنامج مش شغال من نسخة احتياطية: مفيش حاجة تتسجل');
    return restored;
  };
  /**
   * While the program runs from a restored copy, no post is made and no item swapped (RV26-01): the idea would pick
   * from what the copy knows, and an item posted after the copy is only known once the admin records it.
   */
  const noNewWhileRestoring = (): void => {
    // (Also asked by the swap before the idea picks anything, RV27-02.)
    if (killSwitch().restored !== null) throw new PostRefused('البرنامج شغال من نسخة احتياطية: مفيش بوستات جديدة ولا تبديل لحد ما تخلص صفحة الاسترجاع');
  };
  /**
   * A post recorded on the restore page already put one of these items on this platform: the item may not be approved
   * or swapped in there again, so a copy's target revived after the restore never repeats it (RV27-01, RV27-02).
   */
  const recordedAs = db.prepare(
    `SELECT p.id FROM posts p JOIN post_items i ON i.post_id = p.id JOIN post_targets t ON t.post_id = p.id
     WHERE p.kind = ? AND i.item_kind = ? AND i.item_id = ? AND t.platform = ? LIMIT 1`,
  );
  const notRecorded = (items: readonly Item[], platform: Platform): void => {
    for (const i of items) {
      const other = recordedAs.get(RESTORED_KIND, i.kind, i.id, platform) as { id: number } | undefined;
      if (other)
        throw new PostRefused(`${i.id} اتسجل إنه اتنشر على ${PLATFORM_NAMES[platform]} من صفحة الاسترجاع (بوست ${other.id}): شيل المنصة دي من البوست أو ارفضه`);
    }
  };
  /** The platform's other targets that Cairo day (by their time) in these states; a restore page record is a published one */
  const dayCount = (platform: Platform, at: string, states: readonly TargetState[], except: number): number =>
    (
      db
        .prepare(`SELECT COUNT(*) AS n FROM post_targets WHERE platform = ? AND substr(planned_at, 1, 10) = ? AND id != ? AND state IN (${states.map(() => '?').join(', ')})`)
        .get(platform, at.slice(0, 10), except, ...states) as { n: number }
    ).n;
  /**
   * The platform's daily limit, when it has one and this target would pass it (PUB-04, ADR-039); `also` counts the
   * targets before it in the same approval, a post's story with its post (ADR-052)
   */
  const overLimit = (platform: Platform, at: string, states: readonly TargetState[], except: number, also = 0): number | null => {
    const limit = Object.hasOwn(dailyLimits, platform) ? dailyLimits[platform] : undefined;
    return limit !== undefined && dayCount(platform, at, states, except) + also >= limit ? limit : null;
  };
  const checkLink = (link: string): string => {
    const text = link.trim();
    let url: URL | null;
    try {
      url = new URL(text);
    } catch {
      url = null;
    }
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) throw new PostRefused(`"${text}" مش لينك (لازم يبدأ بـ https://)`);
    if (db.prepare('SELECT 1 FROM post_targets WHERE external_id = ?').get(text)) throw new PostRefused(`اللينك ده متسجل قبل كده: ${text}`);
    return text;
  };
  const insertEvent = db.prepare('INSERT INTO events (at, post_id, target_id, revision, source, action, detail) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const event = (postId: number, targetId: number | null, revision: number, source: Source, action: string, detail?: unknown) =>
    insertEvent.run(stamp(), postId, targetId, revision, source, action, detail === undefined ? null : JSON.stringify(detail));
  const lastHeld = db.prepare("SELECT detail FROM events WHERE post_id = ? AND revision = ? AND action = 'held' ORDER BY id DESC LIMIT 1");
  const heldReason = (post: Pick<Post, 'id' | 'revision'>): string | null => {
    const row = lastHeld.get(post.id, post.revision) as { detail: string | null } | undefined;
    const reason: unknown = row?.detail ? JSON.parse(row.detail).reason : null;
    return typeof reason === 'string' ? reason : null;
  };

  const toPost = (row: PostRow): Post => {
    const items = db.prepare('SELECT item_kind AS kind, item_id AS id FROM post_items WHERE post_id = ? ORDER BY rowid').all(row.id) as Item[];
    const targets = (db.prepare('SELECT * FROM post_targets WHERE post_id = ?').all(row.id) as TargetRow[])
      .map(toTarget)
      .sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform) || FORMATS.indexOf(a.format) - FORMATS.indexOf(b.format));
    return {
      id: row.id,
      kind: row.kind,
      endsAt: row.ends_at,
      revision: row.revision,
      captions: JSON.parse(row.captions),
      image: row.image,
      storyImage: row.story_image,
      altText: row.alt_text,
      items,
      targets,
      createdAt: row.created_at,
    };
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
      throw new PostRefused(`البوست ${post.id} بدأ يتنشر على ${started.map(targetName).join('، ')}: محتواه مبقاش ينفع يتغيّر`);
    }
  };
  const ruleOf = (kind: string): KindRule => {
    const rule = Object.hasOwn(kinds, kind) ? kinds[kind] : undefined;
    if (!rule) throw new PostRefused(`نوع البوست "${kind}" مش معروف`);
    return rule;
  };
  /**
   * The moment approval of a target closes: for a kind that waits, `closesBefore` minutes before the target's time
   * or the post's end, whichever is first; for one that does not, the post's end. Null: it never closes. Moments,
   * not local text, so the hour Cairo repeats when its clock goes back is counted right (RV18-01). A story's is counted
   * from its post's time, a minute before its own, so the two close together (ADR-052).
   */
  const deadline = (post: Pick<Post, 'kind' | 'endsAt'>, at: string, format: Format = 'feed'): number | null => {
    const rule = ruleOf(post.kind);
    const end = post.endsAt === null ? null : instant(post.endsAt);
    if (!rule.waitsForTime) return end;
    const closes = instant(at) - (rule.closesBefore + (format === 'story' ? STORY_AFTER_MINUTES : 0)) * 60_000;
    return end !== null && end < closes ? end : closes;
  };
  const closesAt = (post: Pick<Post, 'kind' | 'endsAt'>, at: string, format: Format = 'feed') => localTime(new Date(deadline(post, at, format)!));
  /** Closed once the clock reaches the deadline */
  const closed = (post: Pick<Post, 'kind' | 'endsAt'>, at: string, format: Format = 'feed') => {
    const closes = deadline(post, at, format);
    return closes !== null && now().getTime() >= closes;
  };
  const storyAt = (post: Pick<Post, 'endsAt'>, at: string): string => storyTime(at, post.endsAt);
  const ended = (post: Pick<Post, 'endsAt'>) => post.endsAt !== null && now().getTime() >= instant(post.endsAt);
  /**
   * Missed (PUB-07, ADR-027): a target of a kind that waits for its time, more than an hour past it. It is not published
   * late, whether the PC was off or the kill switch held it; at exactly one hour it still goes out.
   */
  const missed = (post: Pick<Post, 'kind'>, at: string) => ruleOf(post.kind).waitsForTime && now().getTime() > instant(at) + MISSED_AFTER_MINUTES * 60_000;
  const missedAt = (at: string) => localTime(new Date(instant(at) + MISSED_AFTER_MINUTES * 60_000));
  /** A time a target can be given: real, not past the post's end, and its approval not closed already */
  const checkTime = (post: Pick<Post, 'kind' | 'endsAt'>, at: string, format: Format = 'feed') => {
    if (!isLocalTime(at)) throw new PostRefused(`"${at}" مش ميعاد صحيح`);
    if (post.endsAt !== null && instant(at) > instant(post.endsAt)) throw new PostRefused(`الميعاد ${at.replace('T', ' ')} بعد آخر البوست (${post.endsAt.replace('T', ' ')})`);
    if (closed(post, at, format)) throw new PostRefused(`ميعاد الموافقة على الميعاد ${at.replace('T', ' ')} فات (كان ${closesAt(post, at, format).replace('T', ' ')})`);
  };
  /**
   * A post whose end moves with its time (ADR-099): of a kind that goes out once approved, with an end, and nothing of
   * it publishing, published or unknown
   */
  const movesEnd = (post: Pick<Post, 'kind' | 'endsAt' | 'targets'>) => !ruleOf(post.kind).waitsForTime && post.endsAt !== null && !post.targets.some((t) => STARTED.includes(t.state));
  /**
   * The post as a time on `at` is checked against (ADR-099): one whose end moves ends with that time's day, so a day
   * already over is refused as closed and any time of today is taken; one of that kind out somewhere keeps its day,
   * and is told why
   */
  const boundTo = <P extends Pick<Post, 'id' | 'kind' | 'endsAt' | 'targets'>>(post: P, at: string): P => {
    if (movesEnd(post)) return { ...post, endsAt: dayEnd(at) };
    if (!ruleOf(post.kind).waitsForTime && post.endsAt !== null && isLocalTime(at) && instant(at) > instant(post.endsAt)) {
      const started = post.targets.filter((t) => STARTED.includes(t.state));
      throw new PostRefused(`البوست ${post.id} بدأ يتنشر على ${started.map(targetName).join('، ')}: يومه مبقاش ينفع يتغيّر (آخره ${post.endsAt.replace('T', ' ')})`);
    }
    return post;
  };
  /**
   * The post's end once the targets `moving` take `at`'s day (ADR-099): for one whose end moves, the end of the latest
   * day of its waiting and approved times; any other keeps its own
   */
  const endWith = (post: Pick<Post, 'kind' | 'endsAt' | 'targets'>, moving: readonly Target[], at: string): string | null => {
    if (!movesEnd(post)) return post.endsAt;
    const times = [at, ...post.targets.filter((t) => OPEN.includes(t.state) && !moving.includes(t)).map((t) => t.at)].sort();
    return dayEnd(times[times.length - 1]!);
  };
  /** The targets a save moves, as the saves themselves pick them */
  const movedBy = (post: Pick<Post, 'targets'>, save: TimeSave): Target[] => {
    if (save.save === 'times') return post.targets.filter((t) => OPEN.includes(t.state));
    if (save.save === 'again') {
      const plan = timesAgainOf(post);
      return [...plan.feeds, ...plan.stories];
    }
    const target = post.targets.find((t) => t.platform === save.platform && t.format === save.format);
    const story = save.format === 'feed' ? movingStory(post, save.platform) : undefined;
    return [...(target ? [target] : []), ...(story ? [story] : [])];
  };
  /** A new end saved with the save that moved it; what its event records (ADR-099) */
  const moveEnd = (post: Post, endsAt: string | null): { ends?: { from: string | null; to: string | null } } => {
    if (endsAt === post.endsAt) return {};
    db.prepare('UPDATE posts SET ends_at = ? WHERE id = ?').run(endsAt, post.id);
    return { ends: { from: post.endsAt, to: endsAt } };
  };
  /**
   * The post with new content, not saved yet: what is left out stays; a post with a story takes its new story image,
   * or the new image itself (the admin's own: ADR-051); one whose stories were taken away gets none back
   */
  const withContent = (post: Post, content: Reworded): Post => ({
    ...post,
    captions: content.captions ?? post.captions,
    image: content.image ?? post.image,
    storyImage: post.storyImage === null ? null : (content.storyImage ?? content.image ?? post.storyImage),
    altText: content.altText === undefined ? post.altText : altTextOf(content.altText),
  });
  const saveContent = (post: Post) =>
    db.prepare('UPDATE posts SET captions = ?, image = ?, story_image = ?, alt_text = ? WHERE id = ?').run(JSON.stringify(post.captions), post.image, post.storyImage, post.altText, post.id);
  /** Every platform still waiting or approved has a caption that fits (FIX-01) */
  const checkOpenCaptions = (post: Post) => {
    for (const t of post.targets) if (OPEN.includes(t.state) && t.format === 'feed') checkCaption(t.platform, post.captions[t.platform], post.image);
  };
  /** The first minute a save can be given (the `firstTime` the posts give, documented there) */
  const firstTime = (post: Pick<Post, 'kind' | 'endsAt' | 'targets'>, save: TimeSave = { save: 'times' }): string | null => {
    if (!ruleOf(post.kind).waitsForTime) return null;
    let format: Format = 'feed';
    let withStory: boolean;
    if (save.save === 'time') {
      format = save.format;
      withStory = format === 'feed' && movingStory(post, save.platform) !== undefined;
    } else if (save.save === 'times') {
      withStory = post.targets.some((t) => t.format === 'story' && OPEN.includes(t.state));
    } else {
      const plan = timesAgainOf(post);
      if (plan.feeds.length === 0) format = 'story';
      withStory = plan.feeds.length > 0 && plan.stories.length > 0;
    }
    const end = post.endsAt === null ? null : instant(post.endsAt);
    // Two hours of minutes is more than the repeated hour and any closing a kind has.
    for (let minute = Math.floor(now().getTime() / 60_000) + 1, last = minute + 180; minute <= last; minute++) {
      const at = localTime(new Date(minute * 60_000));
      if (end !== null && instant(at) > end) return null;
      if (!closed(post, at, format) && !(withStory && closed(post, storyAt(post, at), 'story'))) return at;
    }
    return null;
  };
  /** A story being added or brought back needs the post's story image (ADR-051) */
  const storyImageOf = (post: Pick<Post, 'id' | 'storyImage'>): string => {
    if (post.storyImage === null) throw new PostRefused(`البوست ${post.id} مالوش صورة ستوري`);
    return post.storyImage;
  };
  const expireTarget = (post: Post, target: Target, source: Source, closedAt: string, reason: Expired['reason']) => {
    db.prepare("UPDATE post_targets SET state = 'expired', approved_revision = NULL, approved_by = NULL, approved_at = NULL, last_error = ? WHERE id = ?").run(
      reason === 'missed' ? MISSED_NOTE : reason === 'limit' ? LIMIT_NOTE : null,
      target.id,
    );
    event(post.id, target.id, post.revision, source, 'expired', { closedAt, was: target.state, reason });
  };

  /** A target claimed and not answered with a platform ID yet */
  const publishingRow = (targetId: number) =>
    db
      .prepare(
        "SELECT t.post_id, COALESCE(t.approved_revision, p.revision) AS revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ? AND t.state = 'publishing' AND t.external_id IS NULL",
      )
      .get(targetId) as { post_id: number; revision: number } | undefined;
  /**
   * A retry not made: nothing was sent for it, so the target is back to `approved` (ADR-016, ADR-027); or to
   * `prepared` when the post changed while it was sent (another platform's new time): its approval was of an older
   * revision, which `due` no longer takes, so it is approved again (RV30-04)
   */
  const dropRetry = (targetId: number, reason: DropReason, error?: string) => {
    const row = publishingRow(targetId);
    if (!row) return;
    const current = (db.prepare('SELECT p.revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ?').get(targetId) as { revision: number }).revision;
    if (row.revision === current) db.prepare("UPDATE post_targets SET state = 'approved' WHERE id = ?").run(targetId);
    else db.prepare("UPDATE post_targets SET state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(targetId);
    event(row.post_id, targetId, row.revision, 'scheduler', 'retry dropped', { reason, ...(error === undefined ? {} : { error }), ...(row.revision === current ? {} : { to: 'prepared', revision: current }) });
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
    noNewWhileRestoring();
    const endsAt = ready.endsAt ?? null;
    if (endsAt !== null && !isLocalTime(endsAt)) throw new PostRefused(`آخر البوست "${endsAt}" مش ميعاد صحيح`);
    if (ready.items.length === 0) throw new PostRefused('البوست لازم يبقى مبني على حاجة واحدة على الأقل');
    checkItems(ready.items);
    ruleOf(ready.kind);
    if (ready.targets.length === 0) throw new PostRefused('البوست لازم يروح لمنصة واحدة على الأقل');
    const platforms = ready.targets.map((t) => t.platform);
    if (new Set(platforms).size !== platforms.length) throw new PostRefused('فيه منصة متكررة');
    for (const t of ready.targets) {
      if (!PLATFORMS.includes(t.platform)) throw new PostRefused(`"${t.platform}" مش منصة`);
      checkCaption(t.platform, ready.captions[t.platform], ready.image);
      checkTime({ kind: ready.kind, endsAt }, t.at);
    }
    // A story on each platform that takes one, when the idea made its image (ADR-051)
    const storyImage = ready.storyImage ? ready.storyImage : null;
    const stories = storyImage === null ? [] : ready.targets.filter((t) => STORY_PLATFORMS.includes(t.platform));
    const id = Number(
      db
        .prepare('INSERT INTO posts (kind, ends_at, revision, captions, image, story_image, alt_text, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?)')
        .run(ready.kind, endsAt, JSON.stringify(ready.captions), ready.image, storyImage, altTextOf(ready.altText), stamp()).lastInsertRowid,
    );
    const item = db.prepare('INSERT INTO post_items (post_id, item_kind, item_id) VALUES (?, ?, ?)');
    for (const i of ready.items) item.run(id, i.kind, i.id);
    const target = db.prepare("INSERT INTO post_targets (post_id, platform, format, planned_at, state) VALUES (?, ?, ?, ?, 'prepared')");
    for (const t of ready.targets) target.run(id, t.platform, 'feed', t.at);
    for (const t of stories) target.run(id, t.platform, 'story', storyAt({ endsAt }, t.at));
    event(id, null, 1, source, 'created', {
      kind: ready.kind,
      items: ready.items,
      targets: ready.targets,
      ...(stories.length > 0 ? { stories: stories.map((t) => t.platform) } : {}),
    });
    return id;
  });

  const approveTx = db.transaction((postId: number, revision: number, source: Source, by: string, who?: Who): { approval: Approval; expired: Expired[] } => {
    const post = load(postId);
    sameRevision(post, revision);
    const waiting = post.targets.filter((t) => t.state === 'prepared');
    if (waiting.length === 0) throw new PostRefused(`البوست ${postId} مفيهوش حاجة مستنية موافقة`);
    for (const t of waiting) notRecorded(post.items, t.platform);
    // A caption saved before FIX-01, or given while its target was not open, is checked again here (RV40-01). A story
    // has no caption, but needs its image (ADR-051).
    for (const t of waiting) {
      if (t.format === 'story') storyImageOf(post);
      else checkCaption(t.platform, post.captions[t.platform], post.image);
    }
    // The whole approval is refused, as for a platform recorded on the restore page: the admin takes the platform off
    // or moves it to another day, and approves again (ADR-039). A story counts as one more, with its post (ADR-052).
    const inApproval = new Map<string, number>();
    for (const t of waiting) {
      if (closed(post, t.at, t.format)) continue;
      const day = `${t.platform} ${t.at.slice(0, 10)}`;
      const before = inApproval.get(day) ?? 0;
      const limit = overLimit(t.platform, t.at, COUNTED, t.id, before);
      if (limit !== null) {
        const what = STORY_PLATFORMS.includes(t.platform) ? 'بوست وستوري' : 'بوست';
        throw new PostRefused(
          `${PLATFORM_NAMES[t.platform]} عليه ${limit} ${what} يوم ${t.at.slice(0, 10)}، وده حده في اليوم: شيل ${PLATFORM_NAMES[t.platform]} من البوست ده أو اديله ميعاد في يوم تاني`,
        );
      }
      inApproval.set(day, before + 1);
    }
    const approval: Approval = { approved: [], expired: [] };
    const expired: Expired[] = [];
    for (const t of waiting) {
      if (closed(post, t.at, t.format)) {
        const closedAt = closesAt(post, t.at, t.format);
        expireTarget(post, t, source, closedAt, 'approval');
        approval.expired.push(t);
        expired.push({ post, target: t, closedAt, reason: 'approval' });
        continue;
      }
      db.prepare("UPDATE post_targets SET state = 'approved', approved_revision = ?, approved_by = ?, approved_at = ? WHERE id = ?").run(revision, by, stamp(), t.id);
      event(postId, t.id, revision, source, 'approved', { by, ...(who ? { who } : {}) });
      approval.approved.push(t);
    }
    return { approval, expired };
  });

  const expireTx = db.transaction((source: Source): Expired[] => {
    // On a restored copy nothing closes by itself: a copy's target stays on the restore page until the admin settles it
    // there (RV27-01); the first run after "done" closes what is late.
    if (killSwitch().restored !== null) return [];
    const rows = db.prepare("SELECT DISTINCT post_id FROM post_targets WHERE state IN ('prepared', 'approved')").all() as { post_id: number }[];
    const done: Expired[] = [];
    for (const { post_id } of rows) {
      const post = load(post_id);
      for (const t of post.targets) {
        const reason: Expired['reason'] | null =
          t.state === 'prepared' ? (closed(post, t.at, t.format) ? 'approval' : null) : t.state === 'approved' ? (ended(post) ? 'ended' : missed(post, t.at) ? 'missed' : null) : null;
        if (reason === null) continue;
        const closedAt = reason === 'approval' ? closesAt(post, t.at, t.format) : reason === 'ended' ? post.endsAt! : missedAt(t.at);
        expireTarget(post, t, source, closedAt, reason);
        done.push({ post, target: t, closedAt, reason });
      }
    }
    return done;
  });

  const claimTx = db.transaction((targetId: number): { claimed: Claimed | null; held?: Expired } => {
    if (killSwitch().on) return { claimed: null };
    const row = db.prepare('SELECT post_id FROM post_targets WHERE id = ?').get(targetId) as { post_id: number } | undefined;
    if (!row) return { claimed: null };
    const post = load(row.post_id);
    const target = post.targets.find((t) => t.id === targetId)!;
    if (!platformSwitch(target.platform).on) return { claimed: null };
    // A target its platform already answered with an ID went out: it is never sent again (ADR-016).
    if (target.state !== 'approved' || target.approvedRevision !== post.revision || target.externalId !== null || ended(post) || missed(post, target.at)) return { claimed: null };
    if (ruleOf(post.kind).waitsForTime && instant(target.at) > now().getTime()) return { claimed: null };
    if (overLimit(target.platform, target.at, REACHED, targetId) !== null) {
      const closedAt = localTime(now());
      expireTarget(post, target, 'scheduler', closedAt, 'limit');
      const after = load(post.id);
      return { claimed: null, held: { post: after, target: after.targets.find((t) => t.id === targetId)!, closedAt, reason: 'limit' } };
    }
    db.prepare("UPDATE post_targets SET state = 'publishing', attempts = attempts + 1 WHERE id = ?").run(targetId);
    event(post.id, targetId, post.revision, 'scheduler', 'publishing', { revision: post.revision });
    return { claimed: { post: load(post.id), target: { ...target, state: 'publishing' } } };
  });

  return {
    create,
    get,
    /** The posts' clock: the board says today and the time left to approve by it (APR-05) */
    now,

    /**
     * The board's posts, by their first time: those with a target still to see or to go out, whatever its day; one
     * published today (by its time: APR-05, older ones are history); one expired today (by when it expired, not its
     * time: RV18-04) so the admin can give it a new time (APR-03); a missed one until the admin gives it a new time
     * or rejects it, whatever day it closed (ADR-031); and one of a kind that goes out once approved, expired with
     * nothing of it out, until it is given another day or removed (APR-19, ADR-099)
     */
    list(): Post[] {
      const d = now();
      const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
      const stuck =
        movable.length === 0
          ? ''
          : `OR (t.state = 'expired' AND p.ends_at IS NOT NULL AND p.kind IN (${movable.map(() => '?').join(', ')})
                 AND NOT EXISTS (SELECT 1 FROM post_targets s WHERE s.post_id = p.id AND s.state IN (${STARTED_SQL})))`;
      const rows = db
        .prepare(
          `SELECT p.* FROM posts p
           WHERE EXISTS (SELECT 1 FROM post_targets t WHERE t.post_id = p.id
                         AND (t.state NOT IN ('rejected', 'expired', 'published')
                              OR (t.state = 'published' AND EXISTS (SELECT 1 FROM events e WHERE e.target_id = t.id AND e.action IN (${PUBLISHED_SQL}) AND e.at >= ?))
                              OR (t.state = 'expired' AND t.last_error IN (?, ?))
                              OR (t.state = 'expired' AND EXISTS (SELECT 1 FROM events e WHERE e.target_id = t.id AND e.action = 'expired' AND e.at >= ?))
                              ${stuck}))
           ORDER BY (SELECT MIN(planned_at) FROM post_targets t WHERE t.post_id = p.id), p.id`,
        )
        .all(today, MISSED_NOTE, LIMIT_NOTE, today, ...movable) as PostRow[];
      return rows.map(toPost);
    },

    /**
     * The targets that went out today, by when they were recorded published, not their time: one due at 23:50 and
     * published at 00:10 went out the next day (RV44-02). The board's "published today".
     */
    publishedToday(): Set<number> {
      const d = now();
      const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
      const rows = db.prepare(`SELECT DISTINCT target_id FROM events WHERE action IN (${PUBLISHED_SQL}) AND at >= ? AND target_id IS NOT NULL`).all(today) as { target_id: number }[];
      return new Set(rows.map((r) => r.target_id));
    },

    /**
     * The targets that went out from `from` up to `to` (not included), by when they were recorded published, each
     * with its post (EXT-02, ADR-056); in the order of their posts, then of their targets
     */
    publishedBetween(from: Date, to: Date): { post: Post; target: Target }[] {
      const rows = db
        .prepare(`SELECT DISTINCT post_id, target_id FROM events WHERE action IN (${PUBLISHED_SQL}) AND at >= ? AND at < ? AND target_id IS NOT NULL ORDER BY post_id, target_id`)
        .all(from.toISOString(), to.toISOString()) as { post_id: number; target_id: number }[];
      const loaded = new Map<number, Post>();
      return rows.flatMap((r) => {
        const post = loaded.get(r.post_id) ?? load(r.post_id);
        loaded.set(post.id, post);
        const target = post.targets.find((t) => t.id === r.target_id);
        return target ? [{ post, target }] : [];
      });
    },

    /**
     * The moment approval of one target closes, as the checks count it (a story's too, held at the post's end); null when
     * it never closes. The reminder lists a target only while this is ahead (APR-12, RV83-02).
     */
    targetDeadline(post: Post, target: Target): number | null {
      return deadline(post, target.at, target.format);
    },

    /**
     * When approval of the post closes for the admin (APR-03, APR-05): the first deadline of its targets waiting for
     * approval, local time; null when none waits, or a kind that never closes waits.
     */
    approvalClosesAt(post: Post): string | null {
      const deadlines = post.targets.filter((t) => t.state === 'prepared').map((t) => deadline(post, t.at, t.format));
      if (deadlines.length === 0 || deadlines.includes(null)) return null;
      return localTime(new Date(Math.min(...(deadlines as number[]))));
    },

    /**
     * The first whole minute a post can be given as its new time (APR-13), by the same checks the save it is for makes
     * (RV79-01): one target's time (`setTime`), every waiting platform's (`setTimes`) or the passed ones'
     * (`setTimesAgain`). A feed time counts its stories only when that save moves them, a minute later or held at the
     * post's end; a story's own time, and stories alone, close a minute sooner (now 10:13, closing 1 minute before: a
     * post 10:15, a story alone 10:16). The local text is read back as the checks read it, so in the hour Cairo
     * repeats in autumn the first is the one after it (RV78-02). Null for a kind that does not wait for its time, or
     * when no minute is left before the end.
     */
    firstTime,

    /**
     * The times the board offers a save (APR-13, APR-19), by the checks the save makes; null when it can take none.
     * A kind that waits for its time: from its first time to its end's day. One that goes out once approved: any time
     * of today on, to any day while nothing of it is out (ADR-099), else to its end's day while it lasts.
     */
    timeRange(post: Post, save: TimeSave = { save: 'times' }): TimeRange | null {
      if (!ruleOf(post.kind).waitsForTime) {
        if (post.endsAt === null || movesEnd(post)) return { first: null, lastDay: null };
        return ended(post) ? null : { first: null, lastDay: post.endsAt.slice(0, 10) };
      }
      const first = firstTime(post, save);
      return first === null ? null : { first, lastDay: post.endsAt?.slice(0, 10) ?? null };
    },

    /**
     * The end the post would take with this save at `at` (ADR-099), when it would move: a kind that goes out once
     * approved, nothing of it out, given a time on another day. Null when the end stays, or when the time cannot be
     * saved (not a time, or its day over); the save checks the rest. The board asks the idea for the post's new wording
     * with it, saved with the time (`IdeaActions.endMoved`).
     */
    endAfter(post: Post, save: TimeSave, at: string): string | null {
      if (!isLocalTime(at) || !movesEnd(post)) return null;
      const end = endWith(post, movedBy(post, save), at);
      return end === null || end === post.endsAt || now().getTime() >= instant(end) ? null : end;
    },

    /**
     * The history page's posts (APR-06), newest first: those whose first time is within the days asked, or built on
     * one of the items asked whatever their day; only those with a target on the platform and in the states asked.
     */
    history(query: HistoryQuery): Post[] {
      const where: string[] = [];
      const params: unknown[] = [];
      if (query.items) {
        if (query.items.length === 0) return [];
        // Its items now, or one swapped out of it, as its swap event records them (RV45-02)
        const match = (kind: string, id: string) => `((? IS NULL OR ${kind} = ?) AND ${id} = ?)`;
        const now = query.items.map(() => match('i.item_kind', 'i.item_id')).join(' OR ');
        const swapped = query.items.map(() => match("json_extract(s.value, '$.kind')", "json_extract(s.value, '$.id')")).join(' OR ');
        where.push(
          `(EXISTS (SELECT 1 FROM post_items i WHERE i.post_id = p.id AND (${now}))
            OR EXISTS (SELECT 1 FROM events e, json_each(e.detail, '$.from') s WHERE e.post_id = p.id AND e.action = 'item swapped' AND (${swapped})))`,
        );
        for (const i of [...query.items, ...query.items]) params.push(i.kind, i.kind, i.id);
      } else {
        where.push(`substr(${FIRST_AT_SQL}, 1, 10) BETWEEN ? AND ?`);
        params.push(query.from, query.to);
      }
      const target: string[] = [];
      if (query.platform) {
        target.push('t.platform = ?');
        params.push(query.platform);
      }
      if (query.states) {
        if (query.states.length === 0) return [];
        target.push(`t.state IN (${query.states.map(() => '?').join(', ')})`);
        params.push(...query.states);
      }
      if (target.length > 0) where.push(`EXISTS (SELECT 1 FROM post_targets t WHERE t.post_id = p.id AND ${target.join(' AND ')})`);
      const rows = db.prepare(`SELECT p.* FROM posts p WHERE ${where.join(' AND ')} ORDER BY ${FIRST_AT_SQL} DESC, p.id DESC`).all(...params) as PostRow[];
      return rows.map(toPost);
    },

    /** The nearest days before and after this one with a post, by the day of its first time (APR-06); null when none */
    nearDays(day: string): { before: string | null; after: string | null } {
      const days = 'SELECT substr(MIN(planned_at), 1, 10) AS d FROM post_targets GROUP BY post_id';
      const before = db.prepare(`SELECT MAX(d) AS d FROM (${days}) WHERE d < ?`).get(day) as { d: string | null };
      const after = db.prepare(`SELECT MIN(d) AS d FROM (${days}) WHERE d > ?`).get(day) as { d: string | null };
      return { before: before.d, after: after.d };
    },

    /** Everything recorded of these posts, oldest first, by post (APR-06) */
    events(postIds: readonly number[]): Map<number, PostEvent[]> {
      const byPost = new Map<number, PostEvent[]>(postIds.map((id) => [id, []]));
      if (postIds.length === 0) return byPost;
      const rows = db
        .prepare(
          `SELECT e.post_id, e.at, t.platform, t.format, e.revision, e.source, e.action, e.detail FROM events e LEFT JOIN post_targets t ON t.id = e.target_id
           WHERE e.post_id IN (${postIds.map(() => '?').join(', ')}) ORDER BY e.id`,
        )
        .all(...postIds) as {
        post_id: number;
        at: string;
        platform: Platform | null;
        format: Format | null;
        revision: number;
        source: Source;
        action: string;
        detail: string | null;
      }[];
      for (const r of rows) {
        byPost.get(r.post_id)!.push({
          at: r.at,
          platform: r.platform,
          format: r.format,
          revision: r.revision,
          source: r.source,
          action: r.action,
          detail: r.detail === null ? null : JSON.parse(r.detail),
        });
      }
      return byPost;
    },

    /** The idea's IDs of every item of this kind already in a post, whatever came of it ("never posted before", CNT-01) */
    itemsInPosts(kind: string): Set<string> {
      const rows = db.prepare('SELECT DISTINCT item_id FROM post_items WHERE item_kind = ?').all(kind) as { item_id: string }[];
      return new Set(rows.map((r) => r.item_id));
    },

    /**
     * Approves every `prepared` target of the post at this revision whose approval has not closed; one whose approval
     * has closed is expired in the same transaction, never approved (APR-03), and `onExpired` is told.
     */
    approve(postId: number, revision: number, source: Source, by: string, who?: Who): Approval {
      const { approval, expired } = approveTx(postId, revision, source, by, who);
      if (expired.length > 0) onExpired(expired);
      return approval;
    },

    /**
     * APPROVAL=off (APR-15, ADR-073): approves every post with a target waiting, as the admin's press would, by
     * `scheduler`. A post `holds` gives a reason for (a full AI image, ADR-077), or one an approval rule refuses (a
     * caption over its limit, a daily limit), waits for the admin as with approval on: its reason is recorded as `held`
     * once per revision and reason, and given back when it is new. It is tried again at each run, so a daily limit
     * freed later lets it go. Nothing while the kill switch is on (APR-04), a restored copy's included.
     */
    selfApprove(holds?: (post: Post) => string | null): { approved: Post[]; held: { post: Post; reason: string }[] } {
      const done = { approved: [] as Post[], held: [] as { post: Post; reason: string }[] };
      if (killSwitch().on) return done;
      const ids = db.prepare("SELECT DISTINCT post_id FROM post_targets WHERE state = 'prepared' ORDER BY post_id").all() as { post_id: number }[];
      for (const { post_id } of ids) {
        const post = get(post_id);
        if (!post) continue;
        let reason: string | null;
        try {
          reason = holds ? holds(post) : null;
        } catch (err) {
          // What the hook could not read is held: it may be a post the admin must see.
          reason = `ماقدرتش أتأكد إنه ينفع يتنشر لوحده: ${err instanceof Error ? err.message : String(err)}`;
        }
        if (reason === null) {
          try {
            const { approval, expired } = approveTx(post.id, post.revision, 'scheduler', SELF_APPROVED);
            if (expired.length > 0) onExpired(expired);
            if (approval.approved.length > 0) done.approved.push(post);
            continue;
          } catch (err) {
            if (!(err instanceof PostRefused)) throw err;
            reason = err.message;
          }
        }
        if (heldReason(post) === reason) continue;
        event(post.id, null, post.revision, 'scheduler', 'held', { reason });
        done.held.push({ post, reason });
      }
      return done;
    },

    /** Why the program did not approve the post by itself at its current revision (APR-15); null when it did not hold it */
    heldReason,

    /**
     * APPROVAL back on (APR-15): every target the program approved by itself and not sent yet is `prepared` again,
     * to wait for the admin (APR-03). Run at start, before anything is published. The targets it took back.
     */
    takeBackSelfApprovals: db.transaction((): Target[] => {
      const rows = db
        .prepare("SELECT t.*, p.revision AS post_revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.state = 'approved' AND t.approved_by = ? ORDER BY t.id")
        .all(SELF_APPROVED) as (TargetRow & { post_revision: number })[];
      for (const row of rows) {
        db.prepare("UPDATE post_targets SET state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(row.id);
        event(row.post_id, row.id, row.post_revision, 'scheduler', 'approval taken back', { reason: 'APPROVAL=on' });
      }
      return rows.map(toTarget);
    }),

    /**
     * A published target the admin deleted from the bot (APR-15): it keeps its state and link, with when it was
     * deleted; false when it was not published or is deleted already
     */
    markDeleted(targetId: number, source: Source, who?: Who): boolean {
      return db.transaction(() => {
        const row = db.prepare("SELECT t.post_id, p.revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ? AND t.state = 'published' AND t.deleted_at IS NULL").get(targetId) as
          | { post_id: number; revision: number }
          | undefined;
        if (!row) return false;
        db.prepare('UPDATE post_targets SET deleted_at = ? WHERE id = ?').run(stamp(), targetId);
        event(row.post_id, targetId, row.revision, source, 'deleted', who ? { who } : undefined);
        return true;
      })();
    },

    /**
     * Closes what can no longer go out (APR-03): a `prepared` target whose approval has closed, an `approved` one
     * whose post has ended (an archive post not published by the end of its day), and an `approved` one missed by
     * more than an hour (PUB-07). Runs every minute and at start, before the board takes any action; `onExpired` is
     * told of what it closed.
     */
    expire(source: Source = 'scheduler'): Expired[] {
      const done = expireTx(source);
      if (done.length > 0) onExpired(done);
      return done;
    },

    /**
     * Targets ready for their publisher now: approved at the post's current revision, and for a kind that waits, its
     * time come and not missed (PUB-07); never past the post's end; none while the kill switch is on (APR-04), and none
     * on a platform switched off (APR-07).
     */
    due(): { postId: number; targetId: number; platform: Platform; format: Format }[] {
      if (killSwitch().on) return [];
      const rows = db
        .prepare(
          `SELECT t.id, t.post_id, t.platform, t.format, t.planned_at, p.kind, p.ends_at FROM post_targets t JOIN posts p ON p.id = t.post_id
           WHERE t.state = 'approved' AND t.approved_revision = p.revision AND t.external_id IS NULL ORDER BY t.planned_at, t.id`,
        )
        .all() as { id: number; post_id: number; platform: Platform; format: Format; planned_at: string; kind: string; ends_at: string | null }[];
      return rows
        .filter((r) => {
          const post = { kind: r.kind, endsAt: r.ends_at };
          if (!platformSwitch(r.platform).on || ended(post) || missed(post, r.planned_at)) return false;
          return !ruleOf(r.kind).waitsForTime || instant(r.planned_at) <= now().getTime();
        })
        .map((r) => ({ postId: r.post_id, targetId: r.id, platform: r.platform, format: r.format }));
    },

    /**
     * The only way to a publisher (APR-03): moves the target to `publishing` if the kill switch is off (APR-04), it is
     * approved at the post's current revision, its time has come and is not missed (for a kind that waits, PUB-07) and
     * the post has not ended, and records the revision sent. Null otherwise: nothing else may publish it. A target whose
     * platform already reached its daily limit that day is not published: it is expired with LIMIT_NOTE, waits for a new
     * time like a missed one, and `onExpired` is told (PUB-04, ADR-039).
     */
    claim(targetId: number): Claimed | null {
      const { claimed, held } = claimTx(targetId);
      if (held) onExpired([held]);
      return claimed;
    },

    /**
     * Asked by a publisher before each retry of a target it claimed (ADR-016), and by a browser publisher right before
     * the step that publishes (PUB-04, PUB-05): true, go on; false, the kill switch is on or the target's platform was
     * switched off (APR-07), and nothing is to be sent. The target goes back to `approved` only while nothing was
     * published, that is it has no platform ID yet; one with an ID stays `publishing` for PUB-06 to settle, so it is
     * never sent twice (APR-04). `late`: the post ended, or the target is more than an hour past its time, while it
     * was got ready (PUB-07, RV58-02); it is left `publishing` for the publisher's failure to settle.
     */
    beforeRetry: db.transaction((targetId: number): boolean | 'late' => {
      const why = stopped(targetId);
      if (why !== null) {
        dropRetry(targetId, why);
        return false;
      }
      const row = publishingRow(targetId);
      if (!row) return true;
      const post = load(row.post_id);
      const target = post.targets.find((t) => t.id === targetId)!;
      return ended(post) || missed(post, target.at) ? 'late' : true;
    }),

    /**
     * Before an API publisher's retry (PUB-06, ADR-016): `dropped` when the kill switch is on (the target back to
     * `approved`, as `beforeRetry` does); `late` when the post has ended or the target is now more than an hour past its
     * time (PUB-07): it is not sent late, and the caller marks it failed (RV30-02); `gone` when it is no longer
     * `publishing` with no platform ID. Else the attempt is counted and logged, and the retry goes on (`go`). `error`
     * is why the attempt before failed: its event keeps it, so the history page shows every try (RV45-03).
     */
    retry: db.transaction((targetId: number, attempt: number, error?: string): 'go' | 'dropped' | 'late' | 'gone' => {
      const why = stopped(targetId);
      if (why !== null) {
        dropRetry(targetId, why, error);
        return 'dropped';
      }
      const row = publishingRow(targetId);
      if (!row) return 'gone';
      const post = load(row.post_id);
      const target = post.targets.find((t) => t.id === targetId)!;
      if (ended(post) || missed(post, target.at)) return 'late';
      db.prepare('UPDATE post_targets SET attempts = attempts + 1 WHERE id = ?').run(targetId);
      event(row.post_id, targetId, row.revision, 'scheduler', 'retrying', { attempt, ...(error === undefined ? {} : { error }) });
      return 'go';
    }),

    /** A retry the program's stop cut off (PUB-06): nothing was sent for it, so the target is back to `approved` (one transaction, RV30-06) */
    dropRetry: db.transaction((targetId: number, reason: DropReason, error?: string): void => dropRetry(targetId, reason, error)),

    /**
     * At start (PUB-06, ADR-016): every target still `publishing`, left by a stop while it was sent. One with its
     * platform's link saved went out and is `published`; one without may have and is `unknown`, never sent again by
     * itself. None on a restored copy: its restore page settles them (ENV-06).
     */
    interrupted: db.transaction((): Interrupted[] => {
      if (killSwitch().restored !== null) return [];
      const rows = db.prepare("SELECT id, post_id, external_id FROM post_targets WHERE state = 'publishing' ORDER BY id").all() as {
        id: number;
        post_id: number;
        external_id: string | null;
      }[];
      const found: Interrupted[] = [];
      for (const row of rows) {
        const post = load(row.post_id);
        const target = post.targets.find((t) => t.id === row.id)!;
        const revision = target.approvedRevision ?? post.revision;
        if (row.external_id !== null) {
          db.prepare("UPDATE post_targets SET state = 'published', last_error = NULL WHERE id = ?").run(row.id);
          event(post.id, row.id, revision, 'scheduler', 'published', { link: row.external_id, found: 'at start' });
        } else {
          db.prepare("UPDATE post_targets SET state = 'unknown', last_error = ? WHERE id = ?").run(INTERRUPTED_NOTE, row.id);
          event(post.id, row.id, revision, 'scheduler', 'unknown', { error: INTERRUPTED_NOTE, found: 'at start' });
        }
        found.push({ post: load(post.id), target: load(post.id).targets.find((t) => t.id === row.id)!, link: row.external_id });
      }
      return found;
    }),

    /**
     * The admin found an unknown target on its platform (PUB-06, ADR-016): it is published with that link and never
     * sent again.
     */
    markPublished: db.transaction((postId: number, revision: number, platform: Platform, link: string, source: Source, format: Format = 'feed'): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const target = post.targets.find((t) => t.platform === platform && t.format === format && t.state === 'unknown');
      if (!target) throw new PostRefused(`البوست ${postId} مالوش ${targetName({ platform, format })} مش معروف اتنشر ولا لأ`);
      const url = checkLink(link);
      db.prepare("UPDATE post_targets SET state = 'published', external_id = ?, last_error = NULL WHERE id = ?").run(url, target.id);
      event(postId, target.id, revision, source, 'marked published', { link: url });
    }),

    /**
     * Saves what the platform answered for a target its publisher claimed, as soon as it answers (PUB-01, ADR-016):
     * `published` with its link, so it is never sent again; `failed` when the answer shows nothing went out; `unknown`
     * when it may have. Only a `publishing` target with no platform ID is settled; anything else is a bug and throws.
     * Its event is logged at the revision that was approved and sent, not one made while the platform answered (RV29-02).
     */
    settle: db.transaction((targetId: number, outcome: Outcome): void => {
      const row = db
        .prepare(
          "SELECT t.post_id, COALESCE(t.approved_revision, p.revision) AS revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ? AND t.state = 'publishing' AND t.external_id IS NULL",
        )
        .get(targetId) as { post_id: number; revision: number } | undefined;
      if (!row) throw new Error(`Target ${targetId} is not publishing: its answer was not saved`);
      if (outcome.state === 'published') {
        db.prepare("UPDATE post_targets SET state = 'published', external_id = ?, last_error = NULL, screenshot = NULL WHERE id = ?").run(outcome.link, targetId);
        event(row.post_id, targetId, row.revision, 'scheduler', 'published', { link: outcome.link });
      } else {
        db.prepare('UPDATE post_targets SET state = ?, last_error = ?, screenshot = ? WHERE id = ?').run(outcome.state, outcome.error, outcome.screenshot ?? null, targetId);
        event(row.post_id, targetId, row.revision, 'scheduler', outcome.state, { error: outcome.error, ...(outcome.screenshot ? { screenshot: outcome.screenshot } : {}) });
      }
    }),

    /** The kill switch: on when the settings or the board's switch say so (ADR-027) */
    killSwitch,

    /** Throws while the program runs from a restored copy: no post is made and no item swapped then (ADR-029) */
    noNewWhileRestoring,

    /**
     * Turns the board's switch; it is kept over a restart. It cannot lift a stop set in the settings: turned off then,
     * publishing stays stopped and `killSwitch().bySetting` says why. Turning it to what it already is changes nothing,
     * so the time it was turned on stays true.
     */
    setKillSwitch(on: boolean): KillSwitch {
      if (killSwitch().byBoard !== on) writeSwitch.run(KILL_SWITCH_KEY, on ? 'on' : 'off', stamp());
      return killSwitch();
    },

    /** Every platform's switch (APR-07, ADR-046); one never turned is on */
    platformSwitches(): Record<Platform, PlatformSwitch> {
      return Object.fromEntries(PLATFORMS.map((p) => [p, platformSwitch(p)])) as Record<Platform, PlatformSwitch>;
    },

    /**
     * Turns a platform's switch on the board; it is kept over a restart (APR-07, ADR-046). Off, nothing is sent to it
     * and the idea makes new posts without it; its targets stay and wait. Turning it to what it already is changes
     * nothing, so the time it was turned stays true.
     */
    setPlatformSwitch(platform: Platform, on: boolean): PlatformSwitch {
      if (platformSwitch(platform).on !== on) writeSwitch.run(platformKey(platform), on ? 'on' : 'off', stamp());
      return platformSwitch(platform);
    },

    /**
     * Posts with a target a restored copy shows as not settled (prepared, approved, publishing, failed or unknown,
     * ENV-06, RV26-01): each may have gone out after the copy was made, so the admin says which did before publishing
     * resumes. Empty when the database is not a restored copy.
     */
    restoreCandidates(): Post[] {
      if (killSwitch().restored === null) return [];
      const rows = db
        .prepare(`SELECT p.* FROM posts p WHERE EXISTS (SELECT 1 FROM post_targets t WHERE t.post_id = p.id AND t.state IN (${UNSETTLED_SQL})) ORDER BY p.id`)
        .all() as PostRow[];
      return rows.map(toPost);
    },

    /** The posts recorded on the restore page, newest first (ENV-06) */
    restoredPosts(): Post[] {
      return (db.prepare('SELECT * FROM posts WHERE kind = ? ORDER BY id DESC').all(RESTORED_KIND) as PostRow[]).map(toPost);
    },

    /**
     * The admin found a target of the copy on its platform (ENV-06): it is published with that link, so it is never
     * sent again. Only on a restored copy, and only a target the page lists.
     */
    recordPublished: db.transaction((targetId: number, link: string): void => {
      restoring();
      const row = db.prepare('SELECT t.post_id, t.state, p.revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ?').get(targetId) as
        | { post_id: number; state: TargetState; revision: number }
        | undefined;
      if (!row || !UNSETTLED.includes(row.state)) throw new PostRefused('ده مش بوست مستني النشر في النسخة');
      const url = checkLink(link);
      db.prepare("UPDATE post_targets SET state = 'published', external_id = ? WHERE id = ?").run(url, targetId);
      event(row.post_id, targetId, row.revision, 'restore', 'recorded published', { link: url, was: row.state });
    }),

    /**
     * The admin did not find a publishing target of the copy on its platform (ENV-06): nothing went out, so it is back
     * to approved, to be rejected or given a new time on the board like any other. Not one the platform answered with
     * an ID: that one went out, so only "published" fits it (RV26-02, ADR-016).
     */
    recordNotPublished: db.transaction((targetId: number): void => {
      restoring();
      const row = db
        .prepare("SELECT t.post_id, t.external_id, p.revision FROM post_targets t JOIN posts p ON p.id = t.post_id WHERE t.id = ? AND t.state = 'publishing'")
        .get(targetId) as { post_id: number; external_id: string | null; revision: number } | undefined;
      if (!row) throw new PostRefused('ده مش بوست كان بيتنشر في النسخة');
      if (row.external_id !== null) throw new PostRefused(`المنصة ردت على البوست ده بـ ${row.external_id}، يعني اتنشر: سجّله إنه اتنشر`);
      db.prepare("UPDATE post_targets SET state = 'approved' WHERE id = ?").run(targetId);
      event(row.post_id, targetId, row.revision, 'restore', 'recorded not published');
    }),

    /**
     * A post that went out after the copy and that the copy does not have (ENV-06): saved as published with its link
     * and items (source `restore`), so its items count as posted (CNT-01) and it is never sent again.
     */
    recordRestored: db.transaction((post: RestoredPost): number => {
      restoring();
      if (!PLATFORMS.includes(post.platform)) throw new PostRefused(`"${post.platform}" مش منصة`);
      if (!isLocalTime(post.at)) throw new PostRefused(`"${post.at}" مش ميعاد صحيح`);
      if (instant(post.at) > now().getTime()) throw new PostRefused(`الميعاد ${post.at.replace('T', ' ')} لسه مجاش: سجّل بس اللي اتنشر فعلاً`);
      if (post.items.length === 0) throw new PostRefused('اكتب اللي البوست كان عليه (رقم مناقصة واحد على الأقل)');
      checkItems(post.items);
      // A copy's post on the same platform built on the same item is the one that went out, or one to reject first;
      // recorded as a new post it would stay to be sent again (RV26-01).
      const sameItem = db.prepare(
        `SELECT p.id FROM posts p JOIN post_items i ON i.post_id = p.id JOIN post_targets t ON t.post_id = p.id
         WHERE i.item_kind = ? AND i.item_id = ? AND t.platform = ? AND t.state IN (${UNSETTLED_SQL}) LIMIT 1`,
      );
      for (const i of post.items) {
        const other = sameItem.get(i.kind, i.id, post.platform) as { id: number } | undefined;
        if (other)
          throw new PostRefused(
            `${i.id} في بوست ${other.id} من النسخة على ${PLATFORM_NAMES[post.platform]}: لو هو ده اللي اتنشر سجّله من القايمة فوق، ولو لأ ارفضه من البورد الأول`,
          );
      }
      const url = checkLink(post.link);
      const id = Number(
        db
          .prepare('INSERT INTO posts (kind, ends_at, revision, captions, image, created_at) VALUES (?, NULL, 1, ?, ?, ?)')
          .run(RESTORED_KIND, JSON.stringify({ [post.platform]: url }), '', stamp()).lastInsertRowid,
      );
      const item = db.prepare('INSERT INTO post_items (post_id, item_kind, item_id) VALUES (?, ?, ?)');
      for (const i of post.items) item.run(id, i.kind, i.id);
      const targetId = Number(
        db.prepare("INSERT INTO post_targets (post_id, platform, planned_at, state, external_id) VALUES (?, ?, ?, 'published', ?)").run(id, post.platform, post.at, url).lastInsertRowid,
      );
      event(id, null, 1, 'restore', 'created', { kind: RESTORED_KIND, items: post.items, targets: [{ platform: post.platform, at: post.at }] });
      event(id, targetId, 1, 'restore', 'recorded published', { link: url });
      return id;
    }),

    /**
     * The admin has recorded every post since the copy (ENV-06): the database is no longer a restored copy, and its
     * stop is lifted; the setting's or the board's stays if on.
     */
    finishRestore(): KillSwitch {
      restoring();
      db.prepare('DELETE FROM settings_state WHERE key = ?').run(BACKUP_COPY_KEY);
      return killSwitch();
    },

    /**
     * Rejects every target of the post not published or publishing yet, and takes its expired (missed: ADR-031; not
     * approved in time: APR-19), failed and unknown ones off the board (PUB-06)
     */
    reject: db.transaction((postId: number, revision: number, source: Source, who?: Who): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const open = post.targets.filter((t) => OPEN.includes(t.state) || AGAIN.includes(t.state));
      if (open.length === 0) throw new PostRefused(`البوست ${postId} مفيهوش حاجة لسه ينفع تترفض`);
      for (const t of open) {
        db.prepare("UPDATE post_targets SET state = 'rejected', last_error = NULL WHERE id = ?").run(t.id);
        const detail = { ...(OPEN.includes(t.state) ? {} : { was: t.state }), ...(who ? { who } : {}) };
        event(postId, t.id, revision, source, 'rejected', Object.keys(detail).length > 0 ? detail : undefined);
      }
    }),

    /** A platform's caption, edited */
    setCaption: db.transaction((postId: number, revision: number, platform: Platform, text: string, source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      notStarted(post);
      const caption = text.replace(/\r\n/g, '\n').trim();
      if (caption === '') throw new PostRefused('الكابشن مينفعش يبقى فاضي');
      if (!post.targets.some((t) => t.platform === platform && t.format === 'feed')) throw new PostRefused(`البوست ${postId} مش رايح ${PLATFORM_NAMES[platform]}`);
      checkCaption(platform, caption, post.image);
      if (post.captions[platform] === caption) return;
      db.prepare('UPDATE posts SET captions = ? WHERE id = ?').run(JSON.stringify({ ...post.captions, [platform]: caption }), postId);
      newRevision(post, source, 'caption edited', { platform });
    }),

    /**
     * A platform's time, changed; only a target not published or publishing yet. An expired, failed or unknown target
     * given a time whose approval is still open is sent again: it waits for approval again (ADR-016, ADR-030); never
     * past the post's end (APR-03). An archive post with nothing out takes any day from today, its end moved to the
     * latest day of its waiting and approved times, and `content`, the idea's wording for that day, saved in the same
     * revision; one out somewhere keeps its day (ADR-099). A post's new time moves its story on that platform too, a
     * minute after it, and sends it again when it expired or failed (ADR-052); a story given its own time moves alone.
     * A story is not sent again alone while its post there expired or failed too: that post is given its time first,
     * and takes the story with it (RV58-01).
     */
    setTime: db.transaction((postId: number, revision: number, platform: Platform, at: string, source: Source, format: Format = 'feed', content?: Reworded): void => {
      const loaded = load(postId);
      sameRevision(loaded, revision);
      if (content) notStarted(loaded);
      const post = content ? withContent(loaded, content) : loaded;
      const target = post.targets.find((t) => t.platform === platform && t.format === format);
      if (!target || !(OPEN.includes(target.state) || AGAIN.includes(target.state))) {
        throw new PostRefused(`البوست ${postId} مالوش ${targetName({ platform, format })} ينفع ميعاده يتغيّر`);
      }
      const bound = boundTo(post, at);
      checkTime(bound, at, format);
      const again = AGAIN.includes(target.state);
      if (again && format === 'story' && post.targets.some((t) => t.platform === platform && t.format === 'feed' && (t.state === 'expired' || t.state === 'failed'))) {
        throw new PostRefused(`${targetName(target)} بتتبعت مع البوست: اديه ميعاد على ${PLATFORM_NAMES[platform]} الأول، والستوري هتتحرك معاه`);
      }
      // Sent again, it waits for approval: its caption must fit (RV40-01), or a story its image.
      if (again && format === 'story') storyImageOf(post);
      else if (again) checkCaption(platform, post.captions[platform], post.image);
      if (content) checkOpenCaptions(post);
      // An unknown story may have gone out: only the admin sends it again, by its own time.
      const story = format === 'feed' ? movingStory(post, platform) : undefined;
      const storyTo = story ? storyAt(bound, at) : null;
      const storyAgain = story !== undefined && AGAIN.includes(story.state);
      if (target.at === at && !again && (!story || (story.at === storyTo && !storyAgain))) return;
      // Held at the post's end, the story closes a minute before its post (FIX-10, as RV60-01).
      if (story) checkTime(bound, storyTo!, 'story');
      // Sent again, a target waits for a new approval: its old one is cleared (FIX-10, as RV60-02).
      const move = (t: Target, to: string) =>
        AGAIN.includes(t.state)
          ? db.prepare("UPDATE post_targets SET planned_at = ?, last_error = NULL, state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(to, t.id)
          : db.prepare('UPDATE post_targets SET planned_at = ? WHERE id = ?').run(to, t.id);
      move(target, at);
      if (story) move(story, storyTo!);
      const ends = moveEnd(post, endWith(post, story ? [target, story] : [target], at));
      if (content) saveContent(post);
      newRevision(post, source, 'time changed', {
        platform,
        ...(format === 'story' ? { format } : {}),
        from: target.at,
        to: at,
        ...(again ? { was: target.state } : {}),
        ...(story ? { story: true, ...(storyAgain ? { storyWas: story.state } : {}) } : {}),
        ...ends,
        ...(content ? { reworded: true } : {}),
      });
    }),

    /**
     * One time for every platform of the post still waiting or approved (APR-05): one new revision, as `setTime` makes
     * for one platform; its stories a minute after it (ADR-052). Targets that failed, expired or went out keep theirs;
     * they are given a time one by one. An archive post with nothing out moves its end, as `setTime` (ADR-099).
     */
    setTimes: db.transaction((postId: number, revision: number, at: string, source: Source, content?: Reworded): void => {
      const loaded = load(postId);
      sameRevision(loaded, revision);
      if (content) notStarted(loaded);
      const post = content ? withContent(loaded, content) : loaded;
      const open = post.targets.filter((t) => OPEN.includes(t.state));
      if (open.length === 0) throw new PostRefused(`البوست ${postId} مالوش منصة ينفع ميعادها يتغيّر`);
      const bound = boundTo(post, at);
      checkTime(bound, at);
      if (content) checkOpenCaptions(post);
      const to = (t: Target) => (t.format === 'story' ? storyAt(bound, at) : at);
      const moved = open.filter((t) => t.at !== to(t));
      if (moved.length === 0) return;
      if (moved.some((t) => t.format === 'story')) checkTime(bound, storyAt(bound, at), 'story');
      for (const t of moved) db.prepare('UPDATE post_targets SET planned_at = ? WHERE id = ?').run(to(t), t.id);
      const ends = moveEnd(post, endWith(post, open, at));
      if (content) saveContent(post);
      const feeds = moved.filter((t) => t.format === 'feed');
      const stories = moved.filter((t) => t.format === 'story');
      newRevision(post, source, 'time changed', {
        platforms: feeds.map((t) => t.platform),
        ...(stories.length > 0 ? { stories: stories.map((t) => t.platform) } : {}),
        from: feeds.map((t) => t.at),
        to: at,
        ...ends,
        ...(content ? { reworded: true } : {}),
      });
    }),

    /**
     * One new time for every platform of the post whose time passed (APR-10): missed, held back by the daily limit,
     * not approved in time, or failed. Each goes back to waiting for approval in one new revision (ADR-016), its story a
     * minute after it (ADR-052), as `setTime` does for one; a story whose post went out there already goes alone. An
     * unknown target may be out already and is left out: the admin sends it again by its own time. Stories alone, their
     * posts out already, take the time as given, as a story's own time does. As after any change, a platform approved
     * and not moved waits for approval again too (ADR-016). An archive post with nothing out moves its end, as
     * `setTime` (ADR-099). A refused time changes nothing.
     */
    setTimesAgain: db.transaction((postId: number, revision: number, at: string, source: Source, content?: Reworded): TimesAgain => {
      const loaded = load(postId);
      sameRevision(loaded, revision);
      if (content) notStarted(loaded);
      const post = content ? withContent(loaded, content) : loaded;
      const plan = timesAgainOf(post);
      const { feeds, stories } = plan;
      if (plan.lines.length === 0) throw new PostRefused(`البوست ${postId} مالوش منصة ميعادها فات`);
      const alone = feeds.length === 0;
      const bound = boundTo(post, at);
      // With its post, a story goes a minute after it; alone, at the time given.
      const storyTo = alone ? at : storyAt(bound, at);
      if (!alone) checkTime(bound, at);
      // Every story moved: one held at the post's end closes a minute before its post (RV60-01).
      if (stories.length > 0) checkTime(bound, storyTo, 'story');
      for (const t of feeds) checkCaption(t.platform, post.captions[t.platform], post.image);
      if (content) checkOpenCaptions(post);
      if (stories.some(passedTime)) storyImageOf(post);
      for (const t of feeds) db.prepare("UPDATE post_targets SET planned_at = ?, last_error = NULL, state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(at, t.id);
      for (const t of stories) {
        if (passedTime(t)) db.prepare("UPDATE post_targets SET planned_at = ?, last_error = NULL, state = 'prepared', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(storyTo, t.id);
        else db.prepare('UPDATE post_targets SET planned_at = ? WHERE id = ?').run(storyTo, t.id);
      }
      const ends = moveEnd(post, endWith(post, [...feeds, ...stories], at));
      if (content) saveContent(post);
      // Several platforms in one record line. Stories alone are recorded as a story's own time, so the history page
      // does not read them as the posts sent again (its "who decided" column).
      newRevision(post, source, 'time changed', {
        platforms: feeds.map((t) => t.platform),
        ...(stories.length > 0 ? { stories: stories.map((t) => t.platform) } : {}),
        ...(alone ? { format: 'story' } : {}),
        from: (alone ? stories : feeds).map((t) => t.at),
        to: alone ? storyTo : at,
        was: (alone ? stories : feeds).map((t) => t.state),
        ...ends,
        ...(content ? { reworded: true } : {}),
      });
      return plan;
    }),

    /**
     * The platforms the post goes to. A platform taken off is rejected; one added takes the earliest time of the open
     * platforms that stay (or of the post) and must have a caption. Platforms already published or publishing cannot be
     * taken off. A platform taken off takes its story with it; one added that takes stories gets its story too, while
     * the post has a story image (ADR-052).
     */
    setPlatforms: db.transaction((postId: number, revision: number, platforms: Platform[], source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      const wanted = new Set(platforms);
      for (const p of wanted) if (!PLATFORMS.includes(p)) throw new PostRefused(`"${p}" مش منصة`);
      if (wanted.size === 0) throw new PostRefused('اختار منصة واحدة على الأقل، أو ارفض البوست');
      const live = (t: Target) => t.state !== 'rejected' && t.state !== 'expired';
      const off = post.targets.filter((t) => live(t) && !wanted.has(t.platform));
      const on = [...wanted].filter((p) => !post.targets.some((t) => t.platform === p && t.format === 'feed' && live(t)));
      if (off.length === 0 && on.length === 0) return;
      for (const t of off) if (!OPEN.includes(t.state)) throw new PostRefused(`${targetName(t)} حالته "${STATE_NAMES[t.state]}": مينفعش تتشال`);
      const feeds = post.targets.filter((t) => t.format === 'feed');
      const times = feeds.filter((t) => OPEN.includes(t.state) && !off.includes(t)).map((t) => t.at).sort();
      const at = times[0] ?? feeds.map((t) => t.at).sort()[0]!;
      for (const p of on) checkCaption(p, post.captions[p], post.image);
      if (on.length > 0) checkTime(post, at);
      // A story already live (one that may have gone out) is left as it is.
      const storiesOn =
        post.storyImage === null ? [] : on.filter((p) => STORY_PLATFORMS.includes(p) && !post.targets.some((t) => t.platform === p && t.format === 'story' && live(t)));

      for (const t of off) {
        db.prepare("UPDATE post_targets SET state = 'rejected', approved_revision = NULL, approved_by = NULL, approved_at = NULL WHERE id = ?").run(t.id);
        event(postId, t.id, post.revision + 1, source, 'platform taken off');
      }
      const add = (p: Platform, format: Format, time: string) => {
        const old = post.targets.find((t) => t.platform === p && t.format === format);
        // Put back with a new time, it starts clean: no note from when it was missed (RV28-03).
        if (old) db.prepare("UPDATE post_targets SET state = 'prepared', planned_at = ?, approved_revision = NULL, approved_by = NULL, approved_at = NULL, last_error = NULL WHERE id = ?").run(time, old.id);
        else db.prepare("INSERT INTO post_targets (post_id, platform, format, planned_at, state) VALUES (?, ?, ?, ?, 'prepared')").run(postId, p, format, time);
      };
      for (const p of on) add(p, 'feed', at);
      for (const p of storiesOn) add(p, 'story', storyAt(post, at));
      // The targets just taken off are no longer approved, so newRevision only resets the others.
      newRevision({ ...post, targets: post.targets.filter((t) => !off.includes(t)) }, source, 'platforms changed', {
        off: [...new Set(off.map((t) => t.platform))],
        on,
        at,
        ...(storiesOn.length > 0 ? { stories: storiesOn } : {}),
      });
    }),

    /**
     * Takes the post's stories away (ADR-052): those still waiting, approved, missed, failed or unknown are rejected, and
     * the post keeps no story image, so a platform added later gets no story. A change like any other: a new revision,
     * approved again. A story publishing or published stays as it is.
     */
    dropStories: db.transaction((postId: number, revision: number, source: Source): void => {
      const post = load(postId);
      sameRevision(post, revision);
      if (post.storyImage === null) throw new PostRefused(`البوست ${postId} مفيهوش ستوري`);
      // Any expired story too, its approval passed or not (APR-19).
      const drop = post.targets.filter((t) => t.format === 'story' && (OPEN.includes(t.state) || AGAIN.includes(t.state)));
      if (drop.length === 0) throw new PostRefused(`البوست ${postId} مفيهوش ستوري لسه ينفع يتشال`);
      for (const t of drop) {
        db.prepare("UPDATE post_targets SET state = 'rejected', approved_revision = NULL, approved_by = NULL, approved_at = NULL, last_error = NULL WHERE id = ?").run(t.id);
        event(postId, t.id, post.revision + 1, source, 'story taken off', OPEN.includes(t.state) ? undefined : { was: t.state });
      }
      db.prepare('UPDATE posts SET story_image = NULL WHERE id = ?').run(postId);
      newRevision({ ...post, targets: post.targets.filter((t) => !drop.includes(t)) }, source, 'stories taken off', { platforms: drop.map((t) => t.platform) });
    }),

    /**
     * New content: a regenerated image or a swapped item from the idea (overview §2), or the admin's own image (APR-08);
     * `detail` is added to what its event records
     */
    replaceContent: db.transaction(
      (postId: number, revision: number, content: NewContent, source: Source, action: 'image regenerated' | 'item swapped' | 'own image', detail?: Record<string, unknown>): void => {
        const post = load(postId);
        sameRevision(post, revision);
        notStarted(post);
        if (content.items !== undefined) noNewWhileRestoring();
        if (content.items !== undefined && content.items.length === 0) throw new PostRefused('البوست لازم يبقى مبني على حاجة واحدة على الأقل');
        if (content.items) {
          checkItems(content.items);
          for (const t of post.targets) if (OPEN.includes(t.state)) notRecorded(content.items, t.platform);
        }
        const next = withContent(post, content);
        checkOpenCaptions(next);
        saveContent(next);
        if (content.items) {
          db.prepare('DELETE FROM post_items WHERE post_id = ?').run(postId);
          const item = db.prepare('INSERT INTO post_items (post_id, item_kind, item_id) VALUES (?, ?, ?)');
          for (const i of content.items) item.run(postId, i.kind, i.id);
        }
        const recorded = { ...(content.items ? { from: post.items, to: content.items } : {}), ...detail };
        newRevision(post, source, action, Object.keys(recorded).length > 0 ? recorded : undefined);
      },
    ),
  };
}

/** An alt text as kept: trimmed, and none when empty (ADR-053) */
function altTextOf(value: string | null | undefined): string | null {
  const clean = value?.trim() ?? '';
  return clean === '' ? null : clean;
}

/** A platform's caption is there and within the platform's limits (FIX-01): no post is offered for approval with one over them */
function checkCaption(platform: Platform, caption: string | undefined, image: string): void {
  if (!caption?.trim()) throw new PostRefused(`مفيش كابشن لـ ${PLATFORM_NAMES[platform]}`);
  const problem = captionProblem(platform, caption, image !== '');
  if (problem) throw new PostRefused(problem);
}

/**
 * "YYYY-MM-DDTHH:MM" naming a real day and minute: 2026-02-30 or 24:00 is not one (RV16-04), nor a minute the clock
 * skips when it goes forward, 2026-04-24T00:30 in Cairo (RV18-01)
 */
function isLocalTime(at: string): boolean {
  if (!LOCAL_TIME.test(at)) return false;
  const [y, m, d, h, min] = at.split(/[-T:]/).map(Number) as [number, number, number, number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return m >= 1 && m <= 12 && d >= 1 && d <= days && h <= 23 && min <= 59 && localTime(new Date(at)) === at;
}

/** A local "YYYY-MM-DDTHH:MM" as a moment; a minute of the hour repeated when the clock goes back is its first one (RV18-01) */
function instant(at: string): number {
  return new Date(at).getTime();
}

/** The last minute of a local time's day: the end an archive post given a time on that day takes (ADR-099) */
function dayEnd(at: string): string {
  return `${at.slice(0, 10)}T23:59`;
}

/** A story's time: a minute after its post's on the same platform, never past the post's end (ADR-051) */
export function storyTime(at: string, endsAt: string | null): string {
  const later = instant(at) + STORY_AFTER_MINUTES * 60_000;
  return localTime(new Date(endsAt !== null && instant(endsAt) < later ? instant(endsAt) : later));
}

/** A moment as local "YYYY-MM-DDTHH:MM" (the program runs in Cairo time, `main` sets TZ) */
export function localTime(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

function checkItems(items: Item[]): void {
  if (new Set(items.map((i) => JSON.stringify([i.kind, i.id]))).size !== items.length) throw new PostRefused('فيه حاجة متكررة في البوست');
}

function toTarget(row: TargetRow): Target {
  return {
    id: row.id,
    platform: row.platform,
    format: row.format,
    at: row.planned_at,
    state: row.state,
    approvedRevision: row.approved_revision,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    externalId: row.external_id,
    lastError: row.last_error,
    deletedAt: row.deleted_at,
  };
}
