import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import { localTime, PostRefused, type Posts } from '../posts/posts.ts';
import { form, type Graph } from '../publish/graph.ts';
import { askMeta, NotReached, Refused, telegramFailure, telegramGone, telegramMessage } from './calls.ts';
import { type CommentSort, SORT_NAMES } from './sort.ts';
import type { TelegramChats } from './telegram.ts';

export interface HidesOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin, in the log and the bot's chats */
  alert: (text: string) => void;
  /** The approval bot's API, which deletes a comment in the discussion group */
  telegram?: Pick<TelegramChats, 'deleteMessage'> | undefined;
  /** The page's Graph API, with its token */
  facebook?: Graph | undefined;
  /** The account's Graph API, with the page's token */
  instagram?: Graph | undefined;
  /** The page's comments in the program's browser, which deletes them: LinkedIn has no hide (ENG-04, ADR-083) */
  linkedin?: Hide | undefined;
  now: () => Date;
}

/** The most comments one check hides; the rest wait for the next */
const HIDE_PER_CHECK = 20;
/** A hide whose answer was lost is tried this many times, then left to the admin (ADR-080) */
export const HIDE_TRIES = 3;
/** The comment's text in the admin's alert is cut to this */
const COMMENT_SHOWN = 1000;

/** A comment to hide */
interface HideRow {
  id: number;
  platform: Platform;
  comment_id: string;
  post_id: number;
  target_id: number;
  author_name: string | null;
  text: string;
  created_at: string;
  sort: CommentSort;
  /** The lost answers so far */
  tries: number;
}

type State = 'waiting' | 'hidden' | 'gone' | 'failed';

/**
 * A platform's hiding: hides the comment, or says it was gone already. Throws NotReached when the platform could not be
 * reached (its comments wait), Refused when it refused (left to the admin), any other error when it may be done.
 */
export type Hide = (commentId: string) => Promise<'hidden' | 'gone'>;

/** The platforms whose hiding deletes the comment, as they have no hide (ADR-080, ADR-083) */
const DELETES: Partial<Record<Platform, { note: string; byHand: string }>> = {
  telegram: { note: 'من جروب المناقشة على تليجرام (تليجرام مفيهوش إخفاء)', byHand: 'امسحه بنفسك من جروب المناقشة' },
  linkedin: { note: 'على لينكدإن (لينكدإن مفيهوش إخفاء)', byHand: 'امسحه بنفسك من لينكدإن' },
};

export type Hides = ReturnType<typeof createHides>;

/**
 * Hides the comments sorted negative or spam (ENG-03, ADR-080): Facebook and Instagram hide them, Telegram's are
 * deleted, as it cannot hide one; the text stays in the program and the admin is told. No approval: hiding publishes
 * nothing (ADR-075). Each comment is hidden once, a restart included.
 */
export function createHides(options: HidesOptions) {
  const { db, posts, log, alert, now } = options;
  const stamp = () => now().toISOString();
  let stopped = false;

  const toHide = db.prepare(
    `SELECT c.id, c.platform, c.comment_id, c.post_id, c.target_id, c.author_name, c.text, c.created_at, c.sort, COALESCE(h.tries, 0) AS tries
     FROM comments c LEFT JOIN comment_hides h ON h.comment_id = c.id
     WHERE c.sort IN ('negative', 'spam') AND (h.id IS NULL OR h.state = 'waiting') AND c.id > ?
     ORDER BY c.id LIMIT ?`,
  );
  const record = db.prepare(
    `INSERT INTO comment_hides (comment_id, state, tries, made_at, done_at, last_error) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (comment_id) DO UPDATE SET state = excluded.state, tries = excluded.tries, done_at = excluded.done_at, last_error = excluded.last_error`,
  );
  const set = (c: HideRow, state: State, tries: number, error: string | null) =>
    record.run(c.id, state, tries, stamp(), state === 'waiting' ? null : stamp(), error === null ? null : error.slice(0, 500));

  const hiders: Partial<Record<Platform, Hide>> = {};
  const { telegram, facebook, instagram } = options;
  if (options.linkedin) hiders.linkedin = options.linkedin;
  if (telegram) {
    hiders.telegram = async (commentId) => {
      const { chat, message } = telegramMessage(commentId);
      try {
        await telegram.deleteMessage(chat, message);
        return 'hidden';
      } catch (err) {
        if (telegramGone(err)) return 'gone';
        throw telegramFailure(err);
      }
    };
  }
  // Only Facebook and Instagram hide, so only they show a comment again (ENG-06, ADR-084).
  const showers: Partial<Record<Platform, (commentId: string) => Promise<unknown>>> = {};
  if (facebook) {
    hiders.facebook = async (commentId) => {
      await askMeta(facebook, commentId, form({ is_hidden: 'true' }));
      return 'hidden';
    };
    showers.facebook = (commentId) => askMeta(facebook, commentId, form({ is_hidden: 'false' }));
  }
  if (instagram) {
    hiders.instagram = async (commentId) => {
      await askMeta(instagram, commentId, form({ hide: 'true' }));
      return 'hidden';
    };
    showers.instagram = (commentId) => askMeta(instagram, commentId, form({ hide: 'false' }));
  }
  const hiddenOne = db.prepare(
    `SELECT c.id, c.platform, c.comment_id, c.post_id, h.state, h.shown_at FROM comments c JOIN comment_hides h ON h.comment_id = c.id WHERE c.id = ?`,
  );
  const markShown = db.prepare(`UPDATE comment_hides SET shown_at = ?, shown_by = ? WHERE comment_id = ? AND state = 'hidden' AND shown_at IS NULL`);

  // A passing failure is logged once until it changes or things work again.
  const told = new Map<string, string>();
  const once = (key: string, text: string) => {
    if (told.get(key) === text) return;
    told.set(key, text);
    log.warn(text);
  };

  /** Where the comment was, for the admin: the platform, the post and its link, the author and the time, then the text */
  function where(c: HideRow): string {
    const link = posts.get(c.post_id)?.targets.find((t) => t.id === c.target_id)?.externalId;
    const text = c.text.length > COMMENT_SHOWN ? `${c.text.slice(0, COMMENT_SHOWN)}…` : c.text;
    return [
      `البوست ${c.post_id}${link ? `: ${link}` : ''}`,
      `من ${c.author_name ?? 'مش معروف'} · ${localTime(new Date(c.created_at)).replace('T', ' ')}`,
      '',
      `التعليق:\n${text || '(من غير نص)'}`,
    ].join('\n');
  }

  function hidden(c: HideRow): void {
    set(c, 'hidden', c.tries, null);
    const name = PLATFORM_NAMES[c.platform];
    const sort = SORT_NAMES[c.sort];
    const deletes = DELETES[c.platform];
    if (deletes) {
      log.info(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) deleted: ${c.sort}`);
      alert(`اتمسح تعليق ${sort} ${deletes.note}\n${where(c)}\n\nمش هيرجع، بس نصه محفوظ في البرنامج.`);
    } else {
      log.info(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) hidden: ${c.sort}`);
      alert(`اتخفى تعليق ${sort} على ${name}\n${where(c)}\n\nلو عايز ترجّعه، ظهّره تاني من صفحة التعليقات على البورد أو من ${name}.`);
    }
  }

  function failed(c: HideRow, tries: number, why: string): void {
    set(c, 'failed', tries, why);
    const name = PLATFORM_NAMES[c.platform];
    const deletes = DELETES[c.platform];
    const what = deletes ? ['أمسح', deletes.byHand] : ['أخفي', `اخفيه بنفسك من ${name}`];
    log.error(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) could not be hidden; never tried again: ${why}`);
    alert(`ماقدرتش ${what[0]} تعليق ${SORT_NAMES[c.sort]} على ${name}: ${why}. ${what[1]}، مش هحاول تاني\n${where(c)}`);
  }

  /**
   * Hides the comments sorted negative or spam, oldest first, up to 20 calls a check; the kill switch and each platform's
   * switch read before each. The comments of a platform held now are passed over, so they never hold the others (RV96-02).
   */
  async function hideWaiting(): Promise<void> {
    const skip = new Set<Platform>();
    let after = 0;
    let calls = 0;
    for (;;) {
      const page = toHide.all(after, HIDE_PER_CHECK) as HideRow[];
      if (page.length === 0) return;
      for (const c of page) {
        after = c.id;
        if (calls >= HIDE_PER_CHECK) return;
        if (stopped || posts.killSwitch().on) return;
        await hideOne(c, skip, () => calls++);
      }
    }
  }

  /** One comment: held, waiting for its settings, or hidden (`called` counts the platform's call) */
  async function hideOne(c: HideRow, skip: Set<Platform>, called: () => void): Promise<void> {
    // Nothing is awaited from these reads to the platform's call, so a switch turned during the last hide holds this one.
    if (skip.has(c.platform) || !posts.platformSwitches()[c.platform].on) return;
    const hide = hiders[c.platform];
    if (!hide) {
      once(`hider ${c.platform}`, `Hides: the comments on ${c.platform} cannot be hidden, its settings are missing; they wait`);
      return;
    }
    let done: 'hidden' | 'gone';
    called();
    try {
      done = await hide(c.comment_id);
    } catch (err) {
      const why = reason(err);
      if (err instanceof NotReached) {
        skip.add(c.platform);
        once(`hide ${c.platform}`, `Hides: ${c.platform} could not be reached; the comments wait for the next check: ${why}`);
      } else if (err instanceof Refused) {
        failed(c, c.tries, why);
      } else if (c.tries + 1 >= HIDE_TRIES) {
        failed(c, c.tries + 1, why);
      } else {
        // Hiding twice does no harm: tried again at the next check.
        set(c, 'waiting', c.tries + 1, why);
        log.warn(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) may be hidden or not; trying again at the next check: ${why}`);
      }
      return;
    }
    told.delete(`hide ${c.platform}`);
    if (done === 'hidden') hidden(c);
    // An earlier try whose answer was lost most likely deleted it; otherwise its author or a group admin did.
    else if (c.tries > 0) hidden(c);
    else {
      set(c, 'gone', 0, null);
      log.info(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) was deleted before it could be`);
    }
  }

  // The comments being shown again from the board now: a second press waits for none and calls the platform not (RV100-01)
  const showing = new Set<number>();

  return {
    /** Hides what is sorted negative or spam; a failure of the check itself is logged and tried again at the next */
    async check(): Promise<void> {
      try {
        await hideWaiting();
        told.delete('check');
      } catch (err) {
        once('check', `Hides: a check could not finish; trying again at the next one: ${reason(err)}`);
      }
    },
    /**
     * Shows again a comment the program hid on Facebook or Instagram (ENG-06, ADR-084), as the admin asked from the board;
     * recorded with who asked, and never hidden again by itself. The answer for the admin; a refusal or a failure is a
     * PostRefused with the reason, and nothing is recorded. Works with the kill switch on: it publishes nothing new.
     */
    async show(id: number, by: string): Promise<string> {
      if (stopped) throw new PostRefused('البرنامج بيقفل دلوقتي: جرّب تاني بعد ما يشتغل');
      const c = hiddenOne.get(id) as { id: number; platform: Platform; comment_id: string; post_id: number; state: State; shown_at: string | null } | undefined;
      if (!c || c.state !== 'hidden') throw new PostRefused('التعليق ده مش مستخبي');
      if (c.shown_at !== null) throw new PostRefused('التعليق ده اتظهر تاني قبل كده');
      const name = PLATFORM_NAMES[c.platform];
      if (DELETES[c.platform]) throw new PostRefused(`التعليق ده اتمسح من ${name} (مفيهاش إخفاء)، فمايرجعش: نصه محفوظ هنا بس`);
      const show = showers[c.platform];
      if (!show) throw new PostRefused(`إعدادات ${name} مش موجودة، فمش هقدر أظهره من هنا: ظهّره من ${name} نفسها`);
      if (showing.has(c.id)) throw new PostRefused('التعليق ده بيتظهر دلوقتي: استنى نتيجته');
      showing.add(c.id);
      try {
        await show(c.comment_id);
      } catch (err) {
        const why = reason(err);
        log.warn(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) could not be shown again from the board: ${why}`);
        const what = err instanceof NotReached ? `مقدرتش أوصل لـ ${name}` : err instanceof Refused ? `${name} رفضت` : 'مش معروف اتعمل ولا لأ';
        throw new PostRefused(`التعليق ماظهرش: ${what} (${why}). جرّب تاني أو ظهّره من ${name} نفسها`);
      } finally {
        showing.delete(c.id);
      }
      markShown.run(stamp(), by, c.id);
      log.info(`Hides: comment ${c.id} on post ${c.post_id} (${c.platform}) shown again from the board`);
      return `التعليق ظهر تاني على ${name}، ومش هيستخبى تاني لوحده`;
    },
    /** No more calls to the platforms: a check going on ends after the call it is in */
    stop(): void {
      stopped = true;
    },
  };
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
