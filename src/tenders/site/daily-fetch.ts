import { setTimeout as sleep } from 'node:timers/promises';
import type { Db } from '../../engine/db/database.ts';
import type { Logger } from '../../engine/logger.ts';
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

export type FetchOutcome =
  | { outcome: 'ok'; count: number; leftOut: number; tries: number }
  | { outcome: 'failed' | 'refused' | 'stopped'; reason: string; tries: number };

export interface DailyFetchOptions {
  db: Db;
  siteApiUrl: string;
  secret: string;
  log: Logger;
  /** Tells the admin; the Telegram bot takes it over with APR-02 */
  alert: (message: string) => void;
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
  /** One fetch with its tries */
  run(): Promise<FetchOutcome>;
  /** At start: it is 07:00 or later in Cairo and today has no successful fetch yet */
  dueAtStart(): boolean;
  /** Ends a wait between tries and the request in flight, so the program can stop */
  stop(): void;
}

/** The daily fetch of the free tenders (SRC-04). */
export function createDailyFetch(options: DailyFetchOptions): DailyFetch {
  const { db, siteApiUrl, secret, log, alert, fetchFn = fetch, timeoutMs = REQUEST_TIMEOUT_MS, wait = (ms, signal) => sleep(ms, undefined, { signal }), now = () => new Date() } = options;
  const stopping = new AbortController();

  const upsert = db.prepare(`INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at)
    VALUES (@id, @access, @published_on, @deadline, @record, @at, @at)
    ON CONFLICT (id) DO UPDATE SET access = excluded.access, published_on = excluded.published_on,
      deadline = excluded.deadline, record = excluded.record, last_fetched_at = excluded.last_fetched_at`);
  const record = db.prepare(`INSERT INTO tender_fetches (day, started_at, finished_at, access, since, outcome, tries, tender_count, left_out, reason)
    VALUES (@day, @started_at, @finished_at, 'free', @since, @outcome, @tries, @tender_count, @left_out, @reason)`);
  const store = db.transaction((tenders: Tender[], at: string, fetch: Record<string, unknown>) => {
    for (const t of tenders) {
      upsert.run({ id: t.id, access: t.access, published_on: t.published_on, deadline: t.deadline, record: JSON.stringify(t), at });
    }
    record.run(fetch);
  });

  // Nothing the program writes may carry the secret, even if an error or the site's answer repeats it.
  // JSON escapes a quote or backslash in it, so its escaped form is looked for too.
  const escaped = JSON.stringify(secret).slice(1, -1);
  const safe = (text: string) => (secret ? text.replaceAll(secret, '[the secret]').replaceAll(escaped, '[the secret]') : text);

  async function run(): Promise<FetchOutcome> {
    const started = now().toISOString();
    // The Cairo day is taken again on each try: a try after midnight asks for, and checks against, the new day.
    let day = '';
    let since = '';
    const finish = (outcome: Extract<FetchOutcome, { reason: string }>): FetchOutcome => {
      record.run({
        day,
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
          access: 'free',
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
        store(tenders, at, { day, started_at: started, since, finished_at: at, outcome: 'ok', tries, tender_count: tenders.length, left_out: leftOut.length, reason });
        const kept = leftOut.length > 0 ? ` (${leftOut.length} left out)` : '';
        log.info(`Fetched ${tenders.length} free tenders published since ${since}${kept}`);
        if (reason) alert(`The daily fetch left out ${leftOut.length} tenders that break the contract. ${reason}`);
        if (tenders.length + leftOut.length >= FETCH_LIMIT) log.warn(`The fetch reached its limit of ${FETCH_LIMIT}: more tenders may exist`);
        return { outcome: 'ok', count: tenders.length, leftOut: leftOut.length, tries };
      } catch (err) {
        if (stopping.signal.aborted) return finish({ outcome: 'stopped', reason: 'the program stopped', tries });
        const reason = safe(err instanceof Error ? err.message : String(err));
        if (err instanceof ContractError) {
          alert(`The daily fetch refused the site's answer. ${reason}`);
          return finish({ outcome: 'refused', reason, tries });
        }
        const again = err instanceof SiteError && err.retry && tries < FETCH_TRIES;
        if (!again) {
          const after = err instanceof SiteError && err.retry ? ` after ${tries} tries` : '';
          alert(`The daily fetch failed${after}: ${reason}`);
          return finish({ outcome: 'failed', reason, tries });
        }
        log.warn(`Fetch try ${tries} of ${FETCH_TRIES} failed (${reason}); trying again in ${RETRY_WAIT_MS / 60_000} minutes`);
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
    dueAtStart() {
      const { day, hour } = inCairo(now());
      if (hour < FETCH_HOUR) return false;
      return db.prepare("SELECT 1 FROM tender_fetches WHERE day = ? AND outcome = 'ok'").get(day) === undefined;
    },
    stop() {
      stopping.abort();
    },
  };
}
