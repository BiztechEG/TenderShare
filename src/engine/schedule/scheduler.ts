import { Cron } from 'croner';
import type { Logger } from '../logger.ts';

/** Every job runs on Cairo time, set on the job itself so it does not hang on the process `TZ`. */
export const SCHEDULE_TIMEZONE = 'Africa/Cairo';

export interface Job {
  /** Shown in the log; one job per name */
  name: string;
  /** croner pattern in Cairo time, e.g. `0 7 * * *` for 07:00 every day */
  pattern: string;
  run: () => void | Promise<void>;
}

export interface Scheduler {
  /** Starts a job; a bad pattern or a name already used is refused */
  add(job: Job): void;
  /** When a job runs next, after `after` (now by default) */
  nextRun(name: string, after?: Date): Date | null;
  /** Runs a job now, as its time would (tests, and later a "run now" on the board) */
  runNow(name: string): Promise<void>;
  /** No new run starts; waits for the runs already going, so nothing is cut off before the database closes */
  stop(): Promise<void>;
}

/**
 * Fixed-time jobs with croner (ADR-009). A job that fails is logged and still runs at its next time. A run still
 * going when its next time comes is skipped with a warning, so one job never runs twice at once.
 */
export function createScheduler(log: Logger): Scheduler {
  const jobs = new Map<string, Cron>();
  const running = new Map<string, Promise<void>>();
  let stopped = false;
  const job = (name: string): Cron => {
    const cron = jobs.get(name);
    if (!cron) throw new Error(`No job named "${name}"`);
    return cron;
  };

  return {
    add({ name, pattern, run }) {
      if (jobs.has(name)) throw new Error(`A job named "${name}" is already scheduled`);
      if (stopped) throw new Error('The scheduler is stopped');
      // Our own guard: croner's `protect` does not cover `trigger()`, and runNow must not overlap a run either.
      const cron = new Cron(pattern, { timezone: SCHEDULE_TIMEZONE }, () => {
        if (stopped) return;
        if (running.has(name)) {
          log.warn(`Job "${name}" skipped: its last run has not finished`);
          return;
        }
        const current = (async () => {
          try {
            await run();
          } catch (err) {
            log.error(`Job "${name}" failed: ${reason(err)}`);
          }
        })();
        // Removed only after it is set: a job that throws at once has already finished by this line.
        running.set(name, current);
        void current.then(() => running.delete(name));
        return current;
      });
      jobs.set(name, cron);
    },
    nextRun(name, after) {
      return job(name).nextRun(after);
    },
    async runNow(name) {
      await job(name).trigger();
    },
    async stop() {
      stopped = true;
      for (const cron of jobs.values()) cron.stop();
      jobs.clear();
      await Promise.all(running.values());
    },
  };
}

/** Whatever was thrown, as text: an Error's message, or the value itself (RV11-03). */
function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
