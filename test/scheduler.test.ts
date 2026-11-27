import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../src/engine/logger.ts';
import { createScheduler, type Scheduler } from '../src/engine/schedule/scheduler.ts';

const made: Scheduler[] = [];
afterEach(async () => {
  for (const s of made.splice(0)) await s.stop();
  vi.useRealTimers();
});

function setup() {
  const lines: string[] = [];
  const log: Logger = {
    info: (m) => lines.push(`info ${m}`),
    warn: (m) => lines.push(`warn ${m}`),
    error: (m) => lines.push(`error ${m}`),
  };
  const scheduler = createScheduler(log);
  made.push(scheduler);
  return { scheduler, lines };
}
const noop = () => {};

describe('ENV-05 jobs at fixed Cairo times', () => {
  it('runs a 07:00 job at 07:00 Cairo time, winter (UTC+2) and summer (UTC+3)', () => {
    const { scheduler } = setup();
    scheduler.add({ name: 'fetch', pattern: '0 7 * * *', run: noop });
    // 08:00 Cairo on 26 November: the next run is the next morning, 05:00 UTC.
    expect(scheduler.nextRun('fetch', new Date('2026-11-26T06:00:00Z'))?.toISOString()).toBe('2026-11-27T05:00:00.000Z');
    // 06:00 Cairo on 1 July, Egyptian summer time: the same morning, 04:00 UTC.
    expect(scheduler.nextRun('fetch', new Date('2026-07-01T03:00:00Z'))?.toISOString()).toBe('2026-07-01T04:00:00.000Z');
  });

  it('does not depend on the process time zone', () => {
    const saved = process.env.TZ;
    try {
      process.env.TZ = 'UTC';
      const { scheduler } = setup();
      scheduler.add({ name: 'digest', pattern: '0 9 * * *', run: noop });
      expect(scheduler.nextRun('digest', new Date('2026-11-26T00:00:00Z'))?.toISOString()).toBe('2026-11-26T07:00:00.000Z');
    } finally {
      process.env.TZ = saved;
    }
  });

  it('refuses a second job with the same name, and a bad pattern', () => {
    const { scheduler } = setup();
    scheduler.add({ name: 'fetch', pattern: '0 7 * * *', run: noop });
    expect(() => scheduler.add({ name: 'fetch', pattern: '0 8 * * *', run: noop })).toThrow(/already scheduled/);
    expect(() => scheduler.add({ name: 'bad', pattern: '0 25 * * *', run: noop })).toThrow();
  });

  it('logs a failed job with its name and keeps it for its next time', async () => {
    const { scheduler, lines } = setup();
    let runs = 0;
    scheduler.add({
      name: 'fetch',
      pattern: '0 7 * * *',
      run: async () => {
        runs++;
        throw new Error('site did not answer');
      },
    });
    await scheduler.runNow('fetch');
    await scheduler.runNow('fetch');
    expect(runs).toBe(2);
    expect(lines).toEqual(['error Job "fetch" failed: site did not answer', 'error Job "fetch" failed: site did not answer']);
    expect(scheduler.nextRun('fetch')).not.toBeNull();
  });

  it('skips a run, with a warning, while the last one has not finished', async () => {
    const { scheduler, lines } = setup();
    let runs = 0;
    let finish = noop;
    const held = new Promise<void>((resolve) => (finish = resolve));
    scheduler.add({
      name: 'fetch',
      pattern: '0 7 * * *',
      run: () => {
        runs++;
        return runs === 1 ? held : undefined;
      },
    });
    const first = scheduler.runNow('fetch');
    await scheduler.runNow('fetch');
    expect(lines).toEqual(['warn Job "fetch" skipped: its last run has not finished']);
    finish();
    await first;
    // Once it has finished, the next run goes ahead.
    await scheduler.runNow('fetch');
    expect(runs).toBe(2);
    expect(lines).toHaveLength(1);
  });

  it('logs whatever a job throws, not only an Error, and keeps running it (RV11-03)', async () => {
    const { scheduler, lines } = setup();
    const thrown: unknown[] = [null, 'site down', undefined];
    let runs = 0;
    scheduler.add({
      name: 'fetch',
      pattern: '0 7 * * *',
      run: () => {
        const value = thrown[runs++];
        if (runs === 2) throw value;
        return Promise.reject(value);
      },
    });
    for (let i = 0; i < 3; i++) await scheduler.runNow('fetch');
    expect(lines).toEqual(['error Job "fetch" failed: null', 'error Job "fetch" failed: site down', 'error Job "fetch" failed: undefined']);
  });

  it('runs nothing after stop, and refuses new jobs', async () => {
    const { scheduler } = setup();
    scheduler.add({ name: 'fetch', pattern: '0 7 * * *', run: noop });
    await scheduler.stop();
    expect(() => scheduler.nextRun('fetch')).toThrow(/No job named "fetch"/);
    expect(() => scheduler.add({ name: 'late', pattern: '0 7 * * *', run: noop })).toThrow(/stopped/);
  });
});

describe('ENV-05 jobs on the clock (fake timers, RV11-07)', () => {
  const hour = 60 * 60 * 1000;
  /** 06:59:58 Cairo on 26 November */
  const beforeSeven = () => vi.useFakeTimers({ now: new Date('2026-11-26T04:59:58Z') });

  it('runs at its time, and again the next day after a failure', async () => {
    beforeSeven();
    const { scheduler, lines } = setup();
    const at: string[] = [];
    scheduler.add({
      name: 'fetch',
      pattern: '0 7 * * *',
      run: () => {
        at.push(new Date().toISOString());
        throw new Error('site did not answer');
      },
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(at).toEqual(['2026-11-26T05:00:00.000Z']);
    await vi.advanceTimersByTimeAsync(24 * hour);
    expect(at).toEqual(['2026-11-26T05:00:00.000Z', '2026-11-27T05:00:00.000Z']);
    expect(lines).toHaveLength(2);
  });

  it('skips its time while a run started by hand is still going, then runs the next day', async () => {
    beforeSeven();
    const { scheduler, lines } = setup();
    let runs = 0;
    let finish = noop;
    const held = new Promise<void>((resolve) => (finish = resolve));
    scheduler.add({ name: 'fetch', pattern: '0 7 * * *', run: () => (++runs === 1 ? held : undefined) });
    const byHand = scheduler.runNow('fetch');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(runs).toBe(1);
    expect(lines).toEqual(['warn Job "fetch" skipped: its last run has not finished']);
    finish();
    await byHand;
    await vi.advanceTimersByTimeAsync(24 * hour);
    expect(runs).toBe(2);
  });

  it('skips its next time while its own run is still going', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-26T04:59:30Z') });
    const { scheduler, lines } = setup();
    let runs = 0;
    let finish = noop;
    const held = new Promise<void>((resolve) => (finish = resolve));
    scheduler.add({ name: 'tick', pattern: '* * * * *', run: () => (++runs === 1 ? held : undefined) });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toBe(1);
    expect(lines).toEqual(['warn Job "tick" skipped: its last run has not finished']);
    finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toBe(2);
  });

  it('never runs once stopped, and stop waits for the run still going', async () => {
    beforeSeven();
    const { scheduler } = setup();
    let runs = 0;
    let finish = noop;
    const held = new Promise<void>((resolve) => (finish = resolve));
    scheduler.add({ name: 'fetch', pattern: '0 7 * * *', run: () => (++runs === 1 ? held : undefined) });
    await vi.advanceTimersByTimeAsync(5_000);
    let stopped = false;
    const stopping = scheduler.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stopped).toBe(false);
    finish();
    await stopping;
    await vi.advanceTimersByTimeAsync(3 * 24 * hour);
    expect(runs).toBe(1);
  });
});
