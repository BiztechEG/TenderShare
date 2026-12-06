import { setTimeout as sleep } from 'node:timers/promises';
import type { Db } from '../../engine/db/database.ts';
import type { Logger } from '../../engine/logger.ts';
import type { StatusNote } from '../../engine/posts/actions.ts';
import type { Job } from '../../engine/schedule/scheduler.ts';
import { WINDOW_DAYS } from '../content/select.ts';
import { addDays, inCairo } from '../dates.ts';
import { type FetchFn, getTenders, SiteError } from './client.ts';
import { ContractError } from './contract.ts';
import type { Tender } from './tender.ts';

export const FETCH_JOB = 'tenders-fetch';
/** 07:00 Cairo time, every day (SRC-04) */
export const FETCH_PATTERN = '0 7 * * *';
export const FETCH_HOUR = 7;
/** The contract's largest `limit` */
export const FETCH_LIMIT = 200;
/** Tries in all, the wait between them and each request's limit (assumptions on the SRC-04 card) */
export const FETCH_TRIES = 3;
export const RETRY_WAIT_MS = 5 * 60_000;
export const REQUEST_TIMEOUT_MS = 30_000;
/** After the 07:00 tries fail for no answer, one try every 30 minutes, the last at 21:30 Cairo (SRC-10) */
export const RETRY_JOB = 'tenders-fetch-retry';
export const RETRY_PATTERN = '*/30 7-21 * * *';
const RETRY_UNTIL = '21:30';

export type FetchOutcome =
  | { outcome: 'ok'; count: number; leftOut: number; tries: number }
  /** `retry`: it failed for no answer, which may change by itself (SRC-10) */
  | { outcome: 'failed'; reason: string; tries: number; retry: boolean }
  | { outcome: 'refused' | 'stopped'; reason: string; tries: number };

export interface DailyFetchOptions {
  db: Db;
  siteApiUrl: string;
  secret: string;
  log: Logger;
  /** Tells the admin; the Telegram bot takes it over with APR-02 */
  alert: (message: string) => void;
  /** Also fetches the paid tenders, after the free ones, for the day's teasers (CNT-07) */
  paid?: boolean;
  fetchFn?: FetchFn;
  /** Each request's limit; REQUEST_TIMEOUT_MS by default */
  timeoutMs?: number;
  /** Waits before the next try; ends early when `signal` aborts */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => Date;
}

export interface DailyFetch {
  /** The 07:00 job for the engine's scheduler */
  job: Job;
  /** One fetch of the free tenders with its tries, then of the paid ones when asked; the outcome is the free fetch's */
  run(): Promise<FetchOutcome>;
  /** The job that tries today's fetch again while it fails for no answer (SRC-10) */
  retryJob: Job;
  /**
   * One more try of today's free fetch, only when its last run failed for no answer (SRC-10); null when there is
   * nothing to try or a fetch is already running. A later success tells the admin and fetches the paid ones too.
   */
  retry(): Promise<FetchOutcome | null>;
  /** At start: it is 07:00 or later in Cairo and today's fetch is not done (CNT-07: the paid one too, when asked) */
  dueAtStart(): boolean;
  /** Ends a wait between tries and the request in flight, so the program can stop */
  stop(): void;
}

/** The daily fetch of the free tenders (SRC-04), and of the paid ones for the teasers (CNT-07). */
export function createDailyFetch(options: DailyFetchOptions): DailyFetch {
  const { db, siteApiUrl, secret, log, alert, paid = false, fetchFn = fetch, timeoutMs = REQUEST_TIMEOUT_MS, wait = (ms, signal) => sleep(ms, undefined, { signal }), now = () => new Date() } = options;
  const stopping = new AbortController();

  const upsert = db.prepare(`INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at, site_rank)
    VALUES (@id, @access, @published_on, @deadline, @record, @at, @at, @site_rank)
    ON CONFLICT (id) DO UPDATE SET access = excluded.access, published_on = excluded.published_on,
      deadline = excluded.deadline, record = excluded.record, last_fetched_at = excluded.last_fetched_at, site_rank = excluded.site_rank`);
  const record = db.prepare(`INSERT INTO tender_fetches (day, started_at, finished_at, access, since, outcome, tries, tender_count, left_out, reason)
    VALUES (@day, @started_at, @finished_at, @access, @since, @outcome, @tries, @tender_count, @left_out, @reason)`);
  const unrank = db.prepare("UPDATE tenders SET site_rank = NULL WHERE access = 'paid'");
  const store = db.transaction((tenders: Tender[], at: string, fetch: Record<string, unknown> & { access: Tender['access'] }) => {
    // The paid tenders take their places in this answer; one it no longer returns keeps none.
    if (fetch.access === 'paid') unrank.run();
    for (const [i, t] of tenders.entries()) {
      const site_rank = t.access === 'paid' ? i + 1 : null;
      upsert.run({ id: t.id, access: t.access, published_on: t.published_on, deadline: t.deadline, record: JSON.stringify(t), at, site_rank });
    }
    record.run(fetch);
  });

  // Nothing the program writes may carry the secret, even if an error or the site's answer repeats it.
  // JSON escapes a quote or backslash in it, so its escaped form is looked for too.
  const escaped = JSON.stringify(secret).slice(1, -1);
  const safe = (text: string) => (secret ? text.replaceAll(secret, '[the secret]').replaceAll(escaped, '[the secret]') : text);

  // The Cairo day whose free fetch failed for no answer and is tried again by the retry job (SRC-10). Kept in memory:
  // a start after 07:00 runs the whole fetch again (dueAtStart), which sets it again if the site still does not answer.
  let retryDay = '';
  // One fetch at a time: the 07:00 or start fetch and a retry never ask the site together.
  let inFlight: Promise<FetchOutcome> | null = null;
  const alone = (work: () => Promise<FetchOutcome>): Promise<FetchOutcome> =>
    (inFlight = work().finally(() => {
      inFlight = null;
    }));

  async function thenPaid(free: FetchOutcome): Promise<FetchOutcome> {
    retryDay = free.outcome === 'failed' && free.retry ? inCairo(now()).day : '';
    // The teasers wait for the free posts' fetch only: a failure here leaves today's teaser places to free tenders.
    if (free.outcome === 'ok' && paid && !stopping.signal.aborted) await fetchTenders('paid');
    return free;
  }

  // Whether today's last free fetch failed is read from the database, not memory, so a restart between a failure and its
  // recovery still tells the failure once and the recovery once (RV73-01).
  const lastFree = db.prepare("SELECT outcome FROM tender_fetches WHERE day = ? AND access = 'free' ORDER BY id DESC LIMIT 1");
  async function fetchFree(tries?: number): Promise<FetchOutcome> {
    const failedBefore = (lastFree.get(inCairo(now()).day) as { outcome: string } | undefined)?.outcome === 'failed';
    const free = await fetchTenders('free', { tries, quiet: failedBefore });
    if (free.outcome === 'ok' && failedBefore) alert(`The daily fetch worked on a later try: ${free.count} free tenders; today's posts are made now`);
    return thenPaid(free);
  }

  function run(): Promise<FetchOutcome> {
    return inFlight ?? alone(() => fetchFree());
  }

  function retry(): Promise<FetchOutcome | null> {
    if (inFlight || stopping.signal.aborted || retryDay !== inCairo(now()).day) return Promise.resolve(null);
    return alone(() => fetchFree(1));
  }

  /** `tries`: how many in all (FETCH_TRIES); `quiet`: today's failure was already told, so one for no answer is only logged (SRC-10) */
  async function fetchTenders(access: Tender['access'], { tries: maxTries = FETCH_TRIES, quiet = false }: { tries?: number | undefined; quiet?: boolean } = {}): Promise<FetchOutcome> {
    const what = access === 'free' ? 'The daily fetch' : 'The daily fetch of paid tenders';
    const started = now().toISOString();
    // The Cairo day is taken again on each try: a try after midnight asks for, and checks against, the new day.
    let day = '';
    let since = '';
    const finish = <T extends Extract<FetchOutcome, { reason: string }>>(outcome: T): T => {
      // No paid tender is teased from an older answer: the teasers' places take free tenders (RV21-01).
      if (access === 'paid') unrank.run();
      record.run({
        day,
        access,
        started_at: started,
        since,
        finished_at: now().toISOString(),
        outcome: outcome.outcome,
        tries: outcome.tries,
        tender_count: null,
        left_out: null,
        reason: outcome.reason,
      });
      return outcome;
    };

    for (let tries = 1; ; tries++) {
      day = inCairo(now()).day;
      since = addDays(day, -WINDOW_DAYS);
      try {
        const { tenders, leftOut } = await getTenders({
          baseUrl: siteApiUrl,
          secret,
          access,
          since,
          today: day,
          limit: FETCH_LIMIT,
          timeoutMs,
          fetchFn,
          signal: stopping.signal,
        });
        const at = now().toISOString();
        // A tender left out for its own problems costs only itself (ADR-020); the alert names it.
        const reason = leftOut.length > 0 ? safe(leftOut.map((t) => `${t.at}: ${t.problems.join(', ')}`).join('; ')) : null;
        store(tenders, at, { day, access, started_at: started, since, finished_at: at, outcome: 'ok', tries, tender_count: tenders.length, left_out: leftOut.length, reason });
        const kept = leftOut.length > 0 ? ` (${leftOut.length} left out)` : '';
        log.info(`Fetched ${tenders.length} ${access} tenders published since ${since}${kept}`);
        if (reason) alert(`${what} left out ${leftOut.length} tenders that break the contract. ${reason}`);
        // The paid ones come highest deposit first, so the limit keeps the best of them.
        if (access === 'free' && tenders.length + leftOut.length >= FETCH_LIMIT) log.warn(`The fetch reached its limit of ${FETCH_LIMIT}: more tenders may exist`);
        return { outcome: 'ok', count: tenders.length, leftOut: leftOut.length, tries };
      } catch (err) {
        if (stopping.signal.aborted) return finish({ outcome: 'stopped', reason: 'the program stopped', tries });
        const reason = safe(err instanceof Error ? err.message : String(err));
        if (err instanceof ContractError) {
          alert(`${what} refused the site's answer. ${reason}`);
          return finish({ outcome: 'refused', reason, tries });
        }
        const retryable = err instanceof SiteError && err.retry;
        if (!retryable || tries >= maxTries) {
          // Only the free fetch is tried again later: a failed paid one leaves the teasers' places to free tenders.
          const { hour, minute } = inCairo(now());
          const later = retryable && access === 'free' && `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` < RETRY_UNTIL;
          if (quiet && retryable && later) log.warn(`${what} failed again (${reason}); trying again within 30 minutes`);
          else if (quiet && retryable) alert(`${what} failed at its last try today (${reason}): no posts today unless the program is started again`);
          else {
            const after = retryable ? ` after ${tries} tries` : '';
            const next = later ? `; trying again every 30 minutes until ${RETRY_UNTIL}` : '';
            alert(`${what} failed${after}: ${reason}${access === 'paid' ? "; today's teasers take free tenders" : next}`);
          }
          return finish({ outcome: 'failed', reason, tries, retry: retryable });
        }
        log.warn(`${access === 'free' ? 'Fetch' : 'Paid fetch'} try ${tries} of ${maxTries} failed (${reason}); trying again in ${RETRY_WAIT_MS / 60_000} minutes`);
        try {
          await wait(RETRY_WAIT_MS, stopping.signal);
        } catch {
          // The wait was ended by stop().
        }
        if (stopping.signal.aborted) return finish({ outcome: 'stopped', reason: 'the program stopped', tries });
      }
    }
  }

  return {
    job: { name: FETCH_JOB, pattern: FETCH_PATTERN, run: async () => void (await run()) },
    run,
    retryJob: { name: RETRY_JOB, pattern: RETRY_PATTERN, run: async () => void (await retry()) },
    retry,
    dueAtStart() {
      const { day, hour } = inCairo(now());
      if (hour < FETCH_HOUR) return false;
      // A stop between the free and the paid fetch leaves the day to fetch again (RV21-02).
      return !fetchDone(db, day, paid);
    },
    stop() {
      stopping.abort();
    },
  };
}

interface FetchRow {
  day: string;
  finished_at: string;
  outcome: 'ok' | 'failed' | 'refused' | 'stopped';
  tender_count: number | null;
  left_out: number | null;
  reason: string | null;
}

/**
 * The board's status line on the last free fetch (APR-05): when it ended and what came of it, with the paid fetch of
 * the same day when there was one (CNT-07). A failure of either says so, its whole reason on hover.
 */
export function lastFetchNote(db: Db): StatusNote {
  const label = 'آخر جلب';
  const last = (access: string, day?: string) =>
    db.prepare(`SELECT * FROM tender_fetches WHERE access = ?${day ? ' AND day = ?' : ''} ORDER BY id DESC LIMIT 1`).get(...(day ? [access, day] : [access])) as FetchRow | undefined;
  const free = last('free');
  if (!free) return { label, text: 'لسه ماحصلش', ok: false };
  if (free.outcome !== 'ok') {
    const what = free.outcome === 'stopped' ? 'اتوقف قبل ما يخلص' : free.outcome === 'refused' ? 'اترفض: رد الموقع مش مظبوط' : 'فشل: الموقع ماردش';
    return { label, at: free.finished_at, text: what, ok: false, ...(free.reason ? { detail: free.reason } : {}) };
  }
  const paid = last('paid', free.day);
  const leftOut = free.left_out ? ` (${free.left_out} اتسابت)` : '';
  const count = `${free.tender_count ?? 0} مجانية${leftOut}`;
  if (!paid || paid.outcome === 'ok') {
    return { label, at: paid?.finished_at ?? free.finished_at, text: `${count}${paid ? ` و${paid.tender_count ?? 0} مدفوعة` : ''}`, ok: true };
  }
  // The free fetch went well and the paid one did not: today's teasers take free tenders, and the admin is told (RV44-05).
  const why = paid.outcome === 'stopped' ? 'اتوقف' : paid.outcome === 'refused' ? 'اترفض' : 'فشل';
  return { label, at: paid.finished_at, text: `${count}، والمدفوع ${why}`, ok: false, ...(paid.reason ? { detail: paid.reason } : {}) };
}

/**
 * Today's fetch is done: the free one succeeded and, when teasers are on, the paid one ended without being stopped,
 * with its tenders or with none to tease (CNT-07, RV21-02). The day's posts wait for it.
 */
export function fetchDone(db: Db, day: string, paid: boolean): boolean {
  const ended = (access: string, outcomes: string) =>
    db.prepare(`SELECT 1 FROM tender_fetches WHERE day = ? AND access = ? AND outcome IN (${outcomes})`).get(day, access) !== undefined;
  return ended('free', "'ok'") && (!paid || ended('paid', "'ok', 'failed', 'refused'"));
}
