import { captionProblem } from '../caption-limits.ts';
import { type Format, type Platform, targetName } from '../platforms.ts';
import type { Claimed, Outcome, Posts } from '../posts/posts.ts';

/** One platform's publisher (overview §2): publishes a target its run claimed and gives back its link there */
export interface Publisher {
  /**
   * Publishes the claimed target as it was approved. Throws NothingPublished when the platform's answer shows nothing
   * went out; any other error means it may have (a timeout, a lost answer: ADR-016).
   */
  publish(claimed: Claimed, stillGo?: StillGo): Promise<string>;
  /**
   * Deletes a target it published, by its link (APR-15, ADR-082): true when it is gone, or was already; false when
   * this link is not one it can delete (the admin deletes it by hand). Throws, its message in Arabic, when the platform
   * refused or did not answer. A publisher without it (the browser ones) leaves every deletion to the admin.
   */
  remove?(published: { link: string; format: Format }): Promise<boolean>;
  /**
   * A browser publisher (LinkedIn, WhatsApp): its first failure is final (ADR-016), but a PageDidNotOpen is tried once
   * more (ADR-067)
   */
  browser?: boolean;
  /**
   * A browser publisher's: true while the program's browser is shown to the admin (PUB-11, ADR-091). Its due targets
   * are not claimed then and wait, approved, for the next run: a target claimed would wait in the browser's queue as
   * `publishing`, and a restart meanwhile would leave it `unknown` (RV107-01).
   */
  held?(): boolean;
}

/**
 * Asked by a publisher that works in steps right before the step that makes the post public (PUB-03, PUB-04, PUB-05,
 * ADR-027, RV32-01): false when the kill switch went on meanwhile, or the platform was switched off (APR-07); the
 * target is then back to `approved` and the publisher throws KillSwitchOn, sending nothing more. `late` when the post
 * ended, or the target passed its missed hour, while it was got ready (PUB-07, RV58-02): the publisher throws TooLate,
 * and it fails with no retry. The engine always gives it.
 */
export type StillGo = () => boolean | 'late';

/** Thrown by a publisher whose StillGo said no: nothing was published and the target is approved again */
export class KillSwitchOn extends Error {
  constructor() {
    super('مفتاح الإيقاف اشتغل قبل النشر');
    this.name = 'KillSwitchOn';
  }
}

/** The platform's answer, or a check before the call, shows nothing was published (ADR-016); the message is in Arabic */
/** A caption over the platform's limits (FIX-01) is refused before anything is sent: nothing published */
export function checkCaptionFits(platform: Platform, caption: string, image: boolean): void {
  const problem = captionProblem(platform, caption, image);
  if (problem) throw new NothingPublished(problem);
}

export class NothingPublished extends Error {
  /** A browser publisher's picture of the page when it stopped (PUB-04), a file path */
  readonly screenshot: string | undefined;

  constructor(message: string, screenshot?: string) {
    super(message);
    this.name = 'NothingPublished';
    this.screenshot = screenshot;
  }
}

/** Thrown by a publisher whose StillGo said `late`: nothing was published, and it is not sent late (PUB-07, RV58-02) */
export class TooLate extends NothingPublished {
  constructor(screenshot?: string) {
    super('ما اتنشرش: وقته خلص وهو بيتجهز (آخر البوست، أو عدّت ساعة على ميعاده)', screenshot);
    this.name = 'TooLate';
  }
}

/**
 * A browser publisher's first page did not load (it timed out or failed) before anything was typed or clicked in it
 * (PUB-10, ADR-067): nothing can have gone out, so it is tried once more
 */
export class PageDidNotOpen extends NothingPublished {
  constructor(message: string, screenshot?: string) {
    super(message, screenshot);
    this.name = 'PageDidNotOpen';
  }
}

/**
 * The platform showed a sign-in page, a security check or a restriction notice (ENG-04, ADR-083): nothing was sent,
 * and nothing more is tried there until the admin signs in again and turns it back on (stopPlatform). The message, in
 * Arabic, says what was seen and the steps.
 */
export class PlatformBlocked extends NothingPublished {
  readonly platform: Platform;

  constructor(platform: Platform, message: string, screenshot?: string) {
    super(message, screenshot);
    this.name = 'PlatformBlocked';
    this.platform = platform;
  }
}

/**
 * Stops all work on a blocked platform (ENG-04, ADR-083): its switch goes off (ADR-046), which holds its publishing,
 * its replies, deletes and comment reads, and the admin is told with the page's picture. Seen again while it is off,
 * it is only logged, so the admin is told once until they turn it back on. Never throws.
 */
export function stopPlatform(
  posts: Pick<Posts, 'platformSwitches' | 'setPlatformSwitch'>,
  blocked: PlatformBlocked,
  { log, alert }: { log: { info(text: string): void; error(text: string): void }; alert: (text: string) => void },
): void {
  const picture = blocked.screenshot ? `\nصورة الصفحة ساعتها: ${blocked.screenshot}` : '';
  const tell = (text: string) => {
    try {
      alert(text);
    } catch (err) {
      log.error(`The admin could not be told that ${blocked.platform} is blocked: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  try {
    if (!posts.platformSwitches()[blocked.platform].on) {
      log.info(`${blocked.platform} is still blocked, and its switch is off: ${blocked.message}`);
      return;
    }
    posts.setPlatformSwitch(blocked.platform, false);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    log.error(`${blocked.platform} is blocked, but its switch could not be turned off: ${why}`);
    tell(`${blocked.message}${picture}\n\nبس المنصة ماتقفلتش من البورد (${why}): اقفلها بنفسك`);
    return;
  }
  log.error(`${blocked.platform} is blocked, and its switch was turned off: ${blocked.message}`);
  tell(blocked.message + picture);
}

/** A browser publisher stopped after the step that makes the post public: it may have gone out (ADR-016, PUB-04) */
export class MayHavePublished extends Error {
  /** The picture of the page when it stopped, a file path */
  readonly screenshot: string | undefined;

  constructor(message: string, screenshot?: string) {
    super(message);
    this.name = 'MayHavePublished';
    this.screenshot = screenshot;
  }
}

/** Errors of a connection that never reached the platform: nothing can have been sent */
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']);

/** The code of a network error that never reached the platform, on the error or its cause (Node's fetch puts it there) */
export function notSentCode(err: unknown): string | undefined {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null;
  const value = e?.code ?? e?.cause?.code;
  return typeof value === 'string' && NOT_SENT.has(value) ? value : undefined;
}

/** The waits before an API publisher's two retries (PUB-06, ADR-033): one minute, then five */
export const RETRY_WAITS_MS: readonly number[] = [60_000, 300_000];

/** The wait before a browser publisher's one retry, when its page did not open (PUB-10, ADR-067): five minutes */
export const BROWSER_RETRY_WAIT_MS = 300_000;

export interface PublishingOptions {
  posts: Posts;
  /** The platforms that can be published to now; a due target of another platform waits */
  publishers: Partial<Record<Platform, Publisher>>;
  log: { info(text: string): void; error(text: string): void };
  /** Tells the admin; it must not throw */
  alert: (text: string) => void;
  /** The wait before each retry; RETRY_WAITS_MS by default, its length the number of retries */
  retryWaits?: readonly number[];
  /** The wait before a browser publisher's retry when its page did not open; BROWSER_RETRY_WAIT_MS by default */
  browserRetryWait?: number;
  /** Told of each target saved as published (APR-15: the admin's message with its links and a delete button) */
  onPublished?: (published: { postId: number; targetId: number }) => void;
}

export interface Publishing {
  /**
   * Claims every due target whose platform has a publisher and sends each, all at once; resolves when they are all
   * settled, retries included. Two runs at once never send a target twice: only the one that claimed it sends it.
   */
  run(): Promise<void>;
  /** Cuts off the waiting retries (their targets back to `approved`: nothing was sent for them) and waits for the sends going */
  stop(): Promise<void>;
}

/**
 * The minute's publishing (PUB-01, PUB-06): every due target whose platform has a publisher is claimed (`publishing`,
 * one transaction, ADR-016) and sent; its answer is saved at once. An API publisher's target the platform refused
 * (nothing published) is tried twice more after a wait, each time only if the kill switch is still off; then it is
 * `failed`. One that may have gone out is `unknown` at once and never sent again by itself. A browser publisher's
 * failure is final, but when its page did not open it is tried once more after 5 minutes, through the same checks
 * (PUB-10, ADR-067). The admin is told of every failed and unknown target. An answer the database could not take
 * (busy, say) is kept and saved again at the next run; the target is never sent again for it (RV29-01). Kept in
 * memory only: after a restart such a target is found in `publishing` and becomes unknown (`posts.interrupted`).
 */
export function createPublishing({ posts, publishers, log, alert, retryWaits = RETRY_WAITS_MS, browserRetryWait = BROWSER_RETRY_WAIT_MS, onPublished }: PublishingOptions): Publishing {
  const unsaved = new Map<number, { postId: number; outcome: Outcome }>();
  const going = new Set<Promise<void>>();
  const waits = new Set<() => void>();
  let stopped = false;

  /** Waits before a retry; false when the program stops first, or has stopped while the attempt was sent */
  const wait = (ms: number) =>
    new Promise<boolean>((resolve) => {
      if (stopped) return resolve(false);
      const done = (ok: boolean) => {
        clearTimeout(timer);
        waits.delete(cut);
        resolve(ok);
      };
      const cut = () => done(false);
      const timer = setTimeout(() => done(true), ms);
      waits.add(cut);
    });

  /** Saves the platform's answer; false, with the admin told, when it could not be saved */
  const save = (postId: number, targetId: number, outcome: Outcome, where: string): boolean => {
    try {
      posts.settle(targetId, outcome);
      return true;
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      unsaved.set(targetId, { postId, outcome });
      log.error(`The answer for target ${targetId} (${outcome.state}) could not be saved, kept to save again: ${why}`);
      const answer = outcome.state === 'published' ? `اتنشر (${outcome.link})` : outcome.state === 'failed' ? 'ماتنشرش' : 'مش معروف اتنشر ولا لأ';
      tell(`${where} ${answer}، بس النتيجة ماتسجلتش في قاعدة البيانات (${why}). هتتسجل تاني لوحدها، ومش هيتبعت تاني${pictureOf(outcome)}`);
      return false;
    }
  };

  /** Sends one claimed target, with its retries, and saves the answer */
  const send = async (claimed: Claimed, publisher: Publisher): Promise<void> => {
    const { post, target } = claimed;
    const where = `البوست ${post.id} على ${targetName(target)} (ميعاده ${target.at.replace('T', ' ')})`;
    const on = target.format === 'story' ? `${target.platform} story` : target.platform;
    /** The wait before the next attempt after this error, or undefined for none */
    const waitAfter = (err: unknown, attempt: number): number | undefined => {
      // Too late now is too late for a retry too (RV58-02).
      if (err instanceof TooLate) return undefined;
      if (publisher.browser) return err instanceof PageDidNotOpen && attempt === 1 ? browserRetryWait : undefined;
      return retryWaits[attempt - 1];
    };
    for (let attempt = 1; ; attempt++) {
      let link: string;
      try {
        link = await publisher.publish(claimed, () => posts.beforeRetry(target.id));
      } catch (err) {
        if (err instanceof KillSwitchOn) {
          log.info(`Post ${post.id} on ${on}: the kill switch went on, or its platform was switched off, before it was published; it is approved again`);
          return;
        }
        const why = err instanceof Error ? err.message : String(err);
        if (err instanceof PlatformBlocked) {
          // Nothing went out, and nothing more goes there until the admin signs in again (ENG-04, ADR-083): the target
          // waits, approved, like any other on a platform switched off.
          stopPlatform(posts, err, { log, alert: tell });
          try {
            posts.dropRetry(target.id, 'platform off', why);
            log.info(`Post ${post.id} on ${on}: ${target.platform} is blocked and switched off; the post is approved again and waits`);
          } catch (dbErr) {
            const dbWhy = dbErr instanceof Error ? dbErr.message : String(dbErr);
            log.error(`Post ${post.id} on ${on}: it could not be put back to approved: ${dbWhy}`);
            if (save(post.id, target.id, { state: 'failed', error: why }, where)) tell(`${where} ماتنشرش، ومارجعش يستنى (${dbWhy}): اديله ميعاد جديد من البورد بعد ما تفتح ${targetName(target)}`);
          }
          return;
        }
        const nothing = err instanceof NothingPublished;
        // A browser publisher's page, kept on the target and named in the alert however it ends (RV84-02).
        const screenshot = err instanceof NothingPublished || err instanceof MayHavePublished ? err.screenshot : undefined;
        const shot = screenshot ? { screenshot } : {};
        const picture = screenshot ? pictureOf({ state: 'failed', error: why, screenshot }) : '';
        const next = waitAfter(err, attempt);
        if (nothing && next !== undefined) {
          log.error(`Post ${post.id} on ${on} was not published (attempt ${attempt}), trying again in ${Math.round(next / 1000)} s: ${why}`);
          // A database error here would leave the target `publishing`: it is saved failed instead, nothing having
          // gone out (RV30-05).
          let decision: 'go' | 'dropped' | 'late' | 'gone' | 'stopped';
          try {
            if (await wait(next)) decision = posts.retry(target.id, attempt + 1, why);
            else {
              posts.dropRetry(target.id, 'stopped', why);
              decision = 'stopped';
            }
          } catch (dbErr) {
            const dbWhy = dbErr instanceof Error ? dbErr.message : String(dbErr);
            log.error(`Post ${post.id} on ${on}: its retry could not be recorded: ${dbWhy}`);
            if (save(post.id, target.id, { state: 'failed', error: why, ...shot }, where)) tell(`${where} ماتنشرش: ${why}. المحاولة التالية ماتعملتش (${dbWhy}): اديله ميعاد جديد من البورد لو عايزه يتبعت تاني${picture}`);
            return;
          }
          if (decision === 'stopped') {
            log.info(`Post ${post.id} on ${on}: its retry was cut off by the stop; it waits to go out again`);
            return;
          }
          // The kill switch on, or the target no longer ours: nothing more is sent (ADR-027).
          if (decision === 'dropped' || decision === 'gone') {
            log.info(`Post ${post.id} on ${on}: its retry was dropped (${decision === 'dropped' ? 'the kill switch is on, or its platform is switched off' : 'it is no longer being published'})`);
            return;
          }
          if (decision === 'late') {
            // Not sent past the post's end or the missed hour (PUB-07, RV30-02): it failed with its last reason.
            if (!save(post.id, target.id, { state: 'failed', error: why, ...shot }, where)) return;
            log.error(`Post ${post.id} on ${on} was not published, and its time ran out before a retry: ${why}`);
            tell(`${where} ماتنشرش${attempt > 1 ? ` بعد ${attempt} محاولات` : ''}، ووقته خلص قبل المحاولة التالية: ${why}. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني${picture}`);
            return;
          }
          continue;
        }
        if (!save(post.id, target.id, { state: nothing ? 'failed' : 'unknown', error: why, ...shot }, where)) return;
        log.error(`Post ${post.id} on ${on} ${nothing ? 'was not published' : 'may or may not have been published'} (attempt ${attempt}): ${why}`);
        const tries = attempt > 1 ? ` بعد ${attempt} محاولات` : '';
        tell(
          (nothing
            ? `${where} ماتنشرش${tries}: ${why}. اديله ميعاد جديد من البورد لو عايزه يتبعت تاني`
            : `${where} مش معروف اتنشر ولا لأ${attempt > 1 ? ` في المحاولة رقم ${attempt}` : ''} (${why}): بص على ${targetName(target)}، ولو لقيته سجّل لينكه في البورد. مش هيتبعت تاني لوحده`) + picture,
        );
        return;
      }
      if (!save(post.id, target.id, { state: 'published', link }, where)) return;
      log.info(`Post ${post.id} published on ${on}${attempt > 1 ? ` (attempt ${attempt})` : ''}: ${link}`);
      published(post.id, target.id);
      return;
    }
  };

  const track = (work: Promise<void>) => {
    const tracked = work.catch((err: unknown) => log.error(`Publishing failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`));
    going.add(tracked);
    void tracked.then(() => going.delete(tracked));
    return tracked;
  };

  return {
    async run() {
      if (stopped) return;
      for (const [targetId, { postId, outcome }] of unsaved) {
        try {
          posts.settle(targetId, outcome);
          unsaved.delete(targetId);
          log.info(`The answer for target ${targetId} (${outcome.state}) was saved`);
          if (outcome.state === 'published') published(postId, targetId);
        } catch {
          // Still not saved: tried again at the next run; the admin was told the first time.
        }
      }
      const sends: Promise<void>[] = [];
      for (const due of posts.due()) {
        const publisher = publishers[due.platform];
        if (!publisher || publisher.held?.()) continue;
        const claimed = posts.claim(due.targetId);
        if (!claimed) continue;
        sends.push(track(send(claimed, publisher)));
      }
      await Promise.all(sends);
    },
    async stop() {
      stopped = true;
      for (const cut of [...waits]) cut();
      await Promise.all(going);
    },
  };

  function published(postId: number, targetId: number) {
    try {
      onPublished?.({ postId, targetId });
    } catch (err) {
      log.error(`The admin could not be told that target ${targetId} was published: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function tell(text: string) {
    try {
      alert(text);
    } catch (err) {
      log.error(`A publishing alert could not be sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** The line naming a browser publisher's screenshot at the end of an alert (PUB-04, ADR-042); empty without one */
function pictureOf(outcome: Outcome): string {
  return outcome.state !== 'published' && outcome.screenshot ? `\nصورة الصفحة ساعتها: ${outcome.screenshot}` : '';
}
