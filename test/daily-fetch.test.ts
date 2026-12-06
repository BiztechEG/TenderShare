import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import type { FetchFn } from '../src/tenders/site/client.ts';
import { createDailyFetch, FETCH_JOB, lastFetchNote, FETCH_LIMIT, FETCH_PATTERN, FETCH_TRIES, REQUEST_TIMEOUT_MS, RETRY_JOB, RETRY_PATTERN, RETRY_WAIT_MS } from '../src/tenders/site/daily-fetch.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { paidTender, tender } from './fixtures/tenders.ts';

const SECRET = 'test-secret-value';
/** 07:00 Cairo on 27 November (UTC+2) */
const SEVEN = new Date('2026-11-27T05:00:00Z');
const META = { system: 'legacy', generated_at: '2026-11-27T07:00:02+02:00' };

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function database(): Db {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-fetch-'));
  const db = openDatabase(dir);
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanup.push(() => db.close());
  return db;
}

type Reply = Response | Error | 'hang';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const ok = (tenders: unknown[]) => json({ data: tenders, meta: META });

interface Over {
  /** A fixed time, or a clock the test moves */
  now?: Date | (() => Date);
  db?: Db;
  timeoutMs?: number;
  /** The program's own wait and request limit, not the test's */
  defaults?: boolean;
  /** Asks a real address instead of the faked replies */
  realFetch?: boolean;
  siteApiUrl?: string;
  secret?: string;
  /** Also fetches the paid tenders (CNT-07) */
  paid?: boolean;
}

/** A site that gives these replies in turn, and a fetch wired to it */
function setup(replies: Reply[], over: Over = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake: FetchFn = (url, init) => {
    calls.push({ url, init });
    const reply = replies.shift() ?? new Error('no more replies');
    if (reply === 'hang') {
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
    }
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  };
  const fetchFn: FetchFn = over.realFetch
    ? (url, init) => {
        calls.push({ url, init });
        return fetch(url, init);
      }
    : fake;
  const clock = over.now ?? SEVEN;
  const lines: string[] = [];
  const alerts: string[] = [];
  const waits: number[] = [];
  let onWait = (): void => {};
  const db = over.db ?? database();
  const daily = createDailyFetch({
    db,
    siteApiUrl: over.siteApiUrl ?? 'https://site.test',
    secret: over.secret ?? SECRET,
    log: { info: (m) => lines.push(`info ${m}`), warn: (m) => lines.push(`warn ${m}`), error: (m) => lines.push(`error ${m}`) },
    alert: (m) => alerts.push(m),
    paid: over.paid ?? false,
    fetchFn,
    ...(over.defaults
      ? {}
      : {
          timeoutMs: over.timeoutMs ?? 1_000,
          wait: async (ms: number) => {
            waits.push(ms);
            onWait();
          },
        }),
    now: () => (typeof clock === 'function' ? clock() : clock),
  });
  return { daily, db, calls, lines, alerts, waits, whenWaiting: (fn: () => void) => (onWait = fn) };
}

const stored = (db: Db) =>
  db.prepare('SELECT id, access, published_on, deadline, record, first_fetched_at, last_fetched_at FROM tenders ORDER BY id').all() as {
    id: number;
    record: string;
    first_fetched_at: string;
    last_fetched_at: string;
  }[];
const fetches = (db: Db) =>
  db.prepare('SELECT day, since, access, outcome, tries, tender_count, left_out, reason FROM tender_fetches ORDER BY id').all() as Record<string, unknown>[];

describe('SRC-04 the request', () => {
  it('asks for the free tenders since two days back, at most 200, with the secret as a Bearer token', async () => {
    const { daily, calls } = setup([ok([])]);
    await daily.run();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://site.test/api/social/tenders?since=2026-11-25&access=free&limit=${FETCH_LIMIT}`);
    expect(new Headers(calls[0]!.init.headers).get('Authorization')).toBe(`Bearer ${SECRET}`);
  });

  it("counts the days in Cairo: at 00:30 Cairo time it is already Cairo's new day", async () => {
    const { daily, calls, db } = setup([ok([])], { now: new Date('2026-11-27T22:30:00Z') });
    await daily.run();
    expect(calls[0]!.url).toContain('since=2026-11-26');
    expect(fetches(db)[0]).toMatchObject({ day: '2026-11-28', since: '2026-11-26' });
  });

  it('is a job at 07:00 every day', () => {
    const { daily } = setup([]);
    expect(daily.job).toMatchObject({ name: FETCH_JOB, pattern: FETCH_PATTERN });
    expect(FETCH_PATTERN).toBe('0 7 * * *');
  });
});

describe('SRC-04 storing the tenders', () => {
  it('stores each tender as the API sent it, with the fields selection needs, and records the fetch', async () => {
    const list = [tender({ id: 2, published_on: '2026-11-27' }), tender({ id: 1, deposit: { amount: 9000, currency: 'ج.م' } })];
    const { daily, db, lines } = setup([ok(list)]);
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 2, leftOut: 0, tries: 1 });
    const rows = stored(db);
    expect(rows.map((r) => JSON.parse(r.record) as Tender)).toEqual([list[1], list[0]]);
    expect(rows[1]).toMatchObject({ id: 2, access: 'free', published_on: '2026-11-27', deadline: '2026-12-15' });
    expect(rows[0]!.first_fetched_at).toBe(SEVEN.toISOString());
    expect(fetches(db)).toEqual([{ day: '2026-11-27', since: '2026-11-25', access: 'free', outcome: 'ok', tries: 1, tender_count: 2, left_out: 0, reason: null }]);
    expect(lines).toEqual(['info Fetched 2 free tenders published since 2026-11-25']);
  });

  it("updates a tender fetched again to the site's latest values, keeping when it was first fetched", async () => {
    const db = database();
    await setup([ok([tender({ id: 1, title: 'قديم' })])], { db }).daily.run();
    const later = new Date('2026-11-28T05:00:00Z');
    await setup([ok([tender({ id: 1, title: 'جديد', published_on: '2026-11-26' })])], { db, now: later }).daily.run();
    const [row] = stored(db);
    expect((JSON.parse(row!.record) as Tender).title).toBe('جديد');
    expect(row).toMatchObject({ first_fetched_at: SEVEN.toISOString(), last_fetched_at: later.toISOString() });
  });

  it('warns when the answer reaches the limit, since more tenders may exist', async () => {
    const full = Array.from({ length: FETCH_LIMIT }, (_, i) => tender({ id: i + 1 }));
    const { daily, lines } = setup([ok(full)]);
    await daily.run();
    expect(lines).toContain(`warn The fetch reached its limit of ${FETCH_LIMIT}: more tenders may exist`);
  });
});

describe('SRC-04 a malformed answer', () => {
  it('is refused whole: nothing stored, not tried again, and the alert says what is wrong', async () => {
    const list = [tender({ id: 1 }), tender({ id: 2, access: 'paid' })];
    const { daily, db, calls, alerts } = setup([ok(list), ok([])]);
    const result = await daily.run();
    expect(result).toMatchObject({ outcome: 'refused', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(stored(db)).toEqual([]);
    expect(alerts).toEqual(['The daily fetch refused the site\'s answer. The site\'s answer breaks the contract: tender 2: "access" is "paid", not "free"']);
    expect(fetches(db)[0]).toMatchObject({ outcome: 'refused', tender_count: null, left_out: null, reason: expect.stringContaining('tender 2') });
  });

  // The program writes every alert to its log too (src/program.ts), so the alert and the fetch record cover the log.
  it('FIX-05: refuses an answer that is not JSON, and the alert and the fetch record say what came instead', async () => {
    const page = `<html><body><p>Server error page</p><p>Request: http://site.test/api/social/tenders?since=x with ${SECRET}</p></body></html>`;
    const { daily, db, alerts, lines } = setup([new Response(page, { status: 200, headers: { 'content-type': 'text/html' } })]);
    expect(await daily.run()).toMatchObject({ outcome: 'refused' });
    const detail = 'the answer is not JSON (200, text/html): "Server error page Request: [a link] with [the secret]"';
    expect(alerts[0]).toContain(detail);
    expect(fetches(db)[0]!.reason).toContain(detail);
    for (const text of [...alerts, ...lines, String(fetches(db)[0]!.reason)]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain('since=x');
    }
  });
});

describe('SRC-08 a tender with its own problem', () => {
  const bad = (id: number) => ({ ...tender({ id }), deadline: '2026-11-20' });

  it('is left out: the rest is stored, the fetch counts as done, and the alert names it', async () => {
    const { daily, db, alerts, lines } = setup([ok([tender({ id: 1 }), bad(2)])]);
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 1, leftOut: 1, tries: 1 });
    expect(stored(db).map((r) => r.id)).toEqual([1]);
    const reason = 'tender 2: "deadline" 2026-11-20 has passed';
    expect(alerts).toEqual([`The daily fetch left out 1 tenders that break the contract. ${reason}`]);
    expect(lines).toContain('info Fetched 1 free tenders published since 2026-11-25 (1 left out)');
    expect(fetches(db)).toEqual([expect.objectContaining({ outcome: 'ok', tender_count: 1, left_out: 1, reason })]);
    expect(setup([], { db }).daily.dueAtStart()).toBe(false);
  });

  it('when every tender has a problem, stores none and still alerts', async () => {
    const { daily, db, alerts } = setup([ok([bad(1), bad(2)])]);
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 0, leftOut: 2, tries: 1 });
    expect(stored(db)).toEqual([]);
    expect(alerts[0]).toMatch(/^The daily fetch left out 2 tenders that break the contract. tender 1: .*; tender 2: /);
  });

  it('names every tender left out, in the alert and in the fetch record', async () => {
    const list = [tender({ id: 100 }), ...Array.from({ length: 25 }, (_, i) => bad(i + 1))];
    const { daily, db, alerts } = setup([ok(list)]);
    await daily.run();
    const reason = Array.from({ length: 25 }, (_, i) => `tender ${i + 1}: "deadline" 2026-11-20 has passed`).join('; ');
    expect(alerts).toEqual([`The daily fetch left out 25 tenders that break the contract. ${reason}`]);
    expect(fetches(db)[0]).toMatchObject({ left_out: 25, reason });
  });

  it('never writes a short secret that JSON escapes, when a left-out tender repeats it', async () => {
    const secret = 'a"b\c';
    const { daily, db, alerts, lines } = setup([ok([{ ...tender({ id: 1 }), [secret]: 1 }])], { secret });
    await daily.run();
    expect(alerts[0]).toBe('The daily fetch left out 1 tenders that break the contract. tender 1: "[the secret]" is not in the contract');
    for (const text of [...alerts, ...lines, String(fetches(db)[0]!.reason)]) {
      expect(text).not.toContain(secret);
      expect(text).not.toContain(JSON.stringify(secret).slice(1, -1));
    }
  });

  it('stores nothing when a left-out tender also breaks the shape of the answer', async () => {
    const { daily, db } = setup([ok([tender({ id: 1 }), bad(1)])]);
    expect(await daily.run()).toMatchObject({ outcome: 'refused' });
    expect(stored(db)).toEqual([]);
  });

  it('never writes the secret when a left-out tender repeats it', async () => {
    const { daily, db, alerts } = setup([ok([{ ...tender({ id: 1 }), [SECRET]: 1 }])]);
    await daily.run();
    // A key that long is quoted only by its length, before the secret is ever looked for.
    expect(alerts[0]).toContain('tender 1: a value of 19 characters is not in the contract');
    expect(JSON.stringify([alerts, fetches(db)])).not.toContain(SECRET);
  });

  it('counts the tenders left out toward the limit warning', async () => {
    const list = [...Array.from({ length: FETCH_LIMIT - 1 }, (_, i) => tender({ id: i + 1 })), bad(FETCH_LIMIT)];
    const { daily, lines } = setup([ok(list)]);
    await daily.run();
    expect(lines).toContain(`warn The fetch reached its limit of ${FETCH_LIMIT}: more tenders may exist`);
  });
});

describe('SRC-08 a database made before the left_out column', () => {
  it('keeps its fetches and tenders, gives their left_out null, and keeps today as fetched', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-upgrade-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const before = openDatabase(dir);
    runSchemaSteps(before, [ENGINE_SCHEMA, { ...TENDERS_SCHEMA, steps: TENDERS_SCHEMA.steps.slice(0, 1) }]);
    before.prepare("INSERT INTO tenders VALUES (1, 'free', '2026-11-26', '2026-12-15', '{}', 'a', 'a')").run();
    before
      .prepare("INSERT INTO tender_fetches (day, started_at, finished_at, access, since, outcome, tries, tender_count, reason) VALUES ('2026-11-27', 'a', 'a', 'free', '2026-11-25', 'ok', 1, 1, NULL)")
      .run();
    before.close();

    const db = openDatabase(dir);
    cleanup.push(() => db.close());
    expect(runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA])).toEqual(['tenders 2 tender_fetches.left_out', 'tenders 3 image_usage', 'tenders 4 prepared_days, swapped_out and rendered_images', 'tenders 5 tenders.site_rank', 'tenders 6 archives', 'tenders 7 generated_images and rendered_images.generated_image, fallback', 'tenders 8 weekly_reports', 'tenders 9 lesson_weeks', 'tenders 10 post_designs', 'tenders 11 rendered_images.image_mode', 'tenders 12 caption_openings']);
    expect(runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA])).toEqual([]);
    expect(stored(db).map((r) => r.id)).toEqual([1]);
    expect(fetches(db)).toEqual([expect.objectContaining({ outcome: 'ok', tender_count: 1, left_out: null })]);
    expect(setup([], { db }).daily.dueAtStart()).toBe(false);
  });
});

describe('SRC-04 when the site does not answer', () => {
  it('tries again after five minutes, and alerts no one when a later try works', async () => {
    const { daily, db, calls, alerts, waits, lines } = setup([new Error('connect ECONNREFUSED'), ok([tender({ id: 1 })])]);
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 1, leftOut: 0, tries: 2 });
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([RETRY_WAIT_MS]);
    expect(RETRY_WAIT_MS).toBe(5 * 60_000);
    expect(alerts).toEqual([]);
    expect(lines[0]).toBe('warn Fetch try 1 of 3 failed (The site gave no answer: connect ECONNREFUSED); trying again in 5 minutes');
    expect(fetches(db)).toHaveLength(1);
  });

  it('tries three times in all on no connection, a 5xx or a 429, then alerts', async () => {
    const { daily, db, calls, alerts, waits } = setup([new Error('socket hang up'), json({}, 503), json({}, 429)]);
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 3 });
    expect(calls).toHaveLength(3);
    expect(waits).toHaveLength(2);
    expect(alerts).toEqual(['The daily fetch failed after 3 tries: The site answered 429; trying again every 30 minutes until 21:30']);
    expect(fetches(db)[0]).toMatchObject({ outcome: 'failed', tries: 3, reason: 'The site answered 429' });
  });

  it('tries again after a 429 that is not the last try', async () => {
    const { daily, calls, alerts } = setup([json({}, 429), ok([])]);
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 0, leftOut: 0, tries: 2 });
    expect(calls).toHaveLength(2);
    expect(alerts).toEqual([]);
  });

  it('asks for the new day when a try comes after midnight Cairo time, and records it under that day', async () => {
    // A catch-up at 23:59 Cairo fails; the next try, five minutes later, is on the 28th.
    let at = new Date('2026-11-27T21:59:00Z');
    const { daily, db, calls, whenWaiting } = setup([json({}, 503), ok([tender({ id: 1, published_on: '2026-11-28' })])], { now: () => at });
    whenWaiting(() => (at = new Date('2026-11-27T22:04:00Z')));
    expect(await daily.run()).toMatchObject({ outcome: 'ok', count: 1, tries: 2 });
    expect(calls[0]!.url).toContain('since=2026-11-25');
    expect(calls[1]!.url).toContain('since=2026-11-26');
    expect(fetches(db)[0]).toMatchObject({ day: '2026-11-28', since: '2026-11-26', outcome: 'ok' });
  });

  it('never writes the secret, even when an error or the answer repeats it', async () => {
    const echoed = [new Error(`connect failed for ${SECRET}`), new Error(`timeout ${SECRET}`), new Error(`again ${SECRET}`)];
    const first = setup(echoed);
    expect(await first.daily.run()).toMatchObject({ outcome: 'failed', tries: 3 });
    const second = setup([ok([{ ...tender({ id: 1 }), access: SECRET }])]);
    expect(await second.daily.run()).toMatchObject({ outcome: 'refused' });
    for (const { alerts, lines, db } of [first, second]) {
      expect(alerts).toHaveLength(1);
      expect(JSON.stringify([alerts, lines, fetches(db)])).not.toContain(SECRET);
    }
    expect(first.alerts[0]).toContain('[the secret]');
  });

  it('counts a request with no answer within its time limit as no answer', async () => {
    const { daily, calls, alerts } = setup(['hang', 'hang', 'hang'], { timeoutMs: 20 });
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 3 });
    expect(calls).toHaveLength(3);
    expect(alerts[0]).toBe('The daily fetch failed after 3 tries: The site gave no answer within 0.02 seconds; trying again every 30 minutes until 21:30');
  });

  it('does not try again after a 401, and never writes the secret in the alert or the log', async () => {
    const { daily, calls, alerts, lines, db } = setup([json({ message: 'Unauthenticated.' }, 401), ok([])]);
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(alerts).toEqual(['The daily fetch failed: The site refused the secret (401): check SOCIAL_API_SECRET on both sides']);
    const written = JSON.stringify([alerts, lines, fetches(db)]);
    expect(written).not.toContain(SECRET);
  });

  it('does not try again after another 4xx', async () => {
    const { daily, calls, alerts } = setup([json({}, 404), ok([])]);
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(alerts).toEqual(['The daily fetch failed: The site answered 404']);
  });

  it('stops between tries when the program stops: no more tries, no alert', async () => {
    const { daily, db, calls, alerts, whenWaiting } = setup([json({}, 500), ok([])]);
    whenWaiting(() => daily.stop());
    expect(await daily.run()).toMatchObject({ outcome: 'stopped', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(alerts).toEqual([]);
    expect(fetches(db)[0]).toMatchObject({ outcome: 'stopped' });
  });

  it('ends the request in flight when the program stops', async () => {
    const { daily, calls, alerts } = setup(['hang'], { timeoutMs: 60_000 });
    const running = daily.run();
    await new Promise((resolve) => setTimeout(resolve, 10));
    daily.stop();
    expect(await running).toMatchObject({ outcome: 'stopped', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(alerts).toEqual([]);
  });
});

/** A real site on localhost that sends the status and headers, then never the rest of the body */
async function siteWithoutBody(status: number): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.write('{"data":[');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("SRC-04 the program's own wait and request limit", () => {
  it('tries three times in all, five minutes apart, each request with 30 seconds', () => {
    expect([FETCH_TRIES, RETRY_WAIT_MS, REQUEST_TIMEOUT_MS]).toEqual([3, 5 * 60_000, 30_000]);
  });

  it('ends its real five-minute wait at once when the program stops', async () => {
    const { daily, calls, alerts } = setup([json({}, 500), ok([])], { defaults: true });
    const begun = Date.now();
    const running = daily.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    daily.stop();
    expect(await running).toMatchObject({ outcome: 'stopped', tries: 1 });
    expect(Date.now() - begun).toBeLessThan(2_000);
    expect(calls).toHaveLength(1);
    expect(alerts).toEqual([]);
  });

  it('does not try again after a 401 whose body never arrives', async () => {
    const siteApiUrl = await siteWithoutBody(401);
    const { daily, calls, alerts } = setup([], { realFetch: true, siteApiUrl, timeoutMs: 5_000 });
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 1 });
    expect(calls).toHaveLength(1);
    expect(alerts[0]).toContain('(401)');
  });

  it('counts a body that stops coming as no answer, and tries again', async () => {
    const siteApiUrl = await siteWithoutBody(200);
    const { daily, calls, alerts } = setup([], { realFetch: true, siteApiUrl, timeoutMs: 100 });
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 3 });
    expect(calls).toHaveLength(3);
    expect(alerts).toEqual(['The daily fetch failed after 3 tries: The site gave no answer within 0.1 seconds; trying again every 30 minutes until 21:30']);
  });

  it('ends the reading of a body when the program stops', async () => {
    const siteApiUrl = await siteWithoutBody(200);
    const { daily, alerts } = setup([], { realFetch: true, siteApiUrl, timeoutMs: 60_000 });
    const running = daily.run();
    await new Promise((resolve) => setTimeout(resolve, 100));
    daily.stop();
    expect(await running).toMatchObject({ outcome: 'stopped', tries: 1 });
    expect(alerts).toEqual([]);
  });
});

describe('SRC-04 the fetch at start', () => {
  const at = (iso: string, db: Db) => setup([], { now: new Date(iso), db }).daily.dueAtStart();

  it('is due at or after 07:00 Cairo time when today has no successful fetch', async () => {
    const db = database();
    expect(at('2026-11-27T04:59:00Z', db)).toBe(false);
    expect(at('2026-11-27T05:00:00Z', db)).toBe(true);
    expect(at('2026-11-27T20:00:00Z', db)).toBe(true);
  });

  it('is not due once today has a successful fetch; a failed one, or yesterday\'s, does not count', async () => {
    const db = database();
    await setup([json({}, 401)], { db }).daily.run();
    expect(at('2026-11-27T09:00:00Z', db)).toBe(true);
    await setup([ok([])], { db, now: new Date('2026-11-26T05:00:00Z') }).daily.run();
    expect(at('2026-11-27T09:00:00Z', db)).toBe(true);
    await setup([ok([])], { db }).daily.run();
    expect(at('2026-11-27T09:00:00Z', db)).toBe(false);
    // The next morning it is due again.
    expect(at('2026-11-28T05:30:00Z', db)).toBe(true);
  });

  it('in summer time 07:00 Cairo is 04:00 UTC', () => {
    const db = database();
    expect(at('2026-07-01T03:59:00Z', db)).toBe(false);
    expect(at('2026-07-01T04:00:00Z', db)).toBe(true);
  });
});

describe('SRC-10 the fetch tried again after its 07:00 tries fail', () => {
  /** A clock the test moves, from 07:00 Cairo */
  const movable = () => {
    let at = SEVEN;
    return { now: () => at, set: (iso: string) => (at = new Date(iso)) };
  };
  const NO_ANSWER = () => new Error('fetch failed');

  it('is a job every 30 minutes from 07:00 to 21:30 Cairo time', () => {
    const { daily } = setup([]);
    expect(daily.retryJob).toMatchObject({ name: RETRY_JOB, pattern: '*/30 7-21 * * *' });
    expect(RETRY_PATTERN).toBe('*/30 7-21 * * *');
  });

  it('after a failure for no answer: one try each time, logged not told, until one works; that one is told once', async () => {
    const clock = movable();
    const { daily, db, calls, alerts, lines, waits } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), ok([tender({ id: 1 })])], { now: clock.now });
    expect(await daily.run()).toMatchObject({ outcome: 'failed', tries: 3, retry: true });
    expect(alerts).toEqual([expect.stringMatching(/^The daily fetch failed after 3 tries: .*; trying again every 30 minutes until 21:30$/)]);
    waits.length = 0;
    clock.set('2026-11-27T05:30:00Z');
    expect(await daily.retry()).toMatchObject({ outcome: 'failed', tries: 1, retry: true });
    expect(calls).toHaveLength(4);
    expect(waits).toEqual([]);
    expect(alerts).toHaveLength(1);
    expect(lines.at(-1)).toMatch(/^warn The daily fetch failed again \(.*\); trying again within 30 minutes$/);
    clock.set('2026-11-27T10:00:00Z');
    expect(await daily.retry()).toEqual({ outcome: 'ok', count: 1, leftOut: 0, tries: 1 });
    expect(alerts.at(-1)).toBe("The daily fetch worked on a later try: 1 free tenders; today's posts are made now");
    expect(alerts).toHaveLength(2);
    expect(fetches(db).map((f) => [f.outcome, f.tries])).toEqual([['failed', 3], ['failed', 1], ['ok', 1]]);
    // A fetch that worked ends the retries for the day, and the start does not fetch again.
    clock.set('2026-11-27T10:30:00Z');
    expect(await daily.retry()).toBeNull();
    expect(calls).toHaveLength(5);
    expect(daily.dueAtStart()).toBe(false);
  });

  it('tries nothing before a failure, after a fetch that worked, or after a 401 or a malformed answer', async () => {
    const before = setup([]);
    expect(await before.daily.retry()).toBeNull();
    expect(before.calls).toHaveLength(0);
    for (const reply of [ok([]), json({}, 401), json({ data: 'not a list', meta: META })]) {
      const { daily, calls } = setup([reply]);
      await daily.run();
      expect(await daily.retry()).toBeNull();
      expect(calls).toHaveLength(1);
    }
  });

  it('a restart after the failure: its fetch that works is told once as the recovery (RV73-01)', async () => {
    const first = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER()]);
    await first.daily.run();
    expect(first.alerts).toHaveLength(1);
    const again = setup([ok([tender({ id: 1 })])], { db: first.db, now: new Date('2026-11-27T10:07:00Z') });
    expect(again.daily.dueAtStart()).toBe(true);
    expect(await again.daily.run()).toMatchObject({ outcome: 'ok' });
    expect(again.alerts).toEqual(["The daily fetch worked on a later try: 1 free tenders; today's posts are made now"]);
  });

  it('a restart after the failure that fails again is logged, not told a second time, and keeps the retries (RV73-01)', async () => {
    const first = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER()]);
    await first.daily.run();
    const clock = movable();
    clock.set('2026-11-27T10:07:00Z');
    const again = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), ok([tender({ id: 1 })])], { db: first.db, now: clock.now });
    expect(await again.daily.run()).toMatchObject({ outcome: 'failed', retry: true });
    expect(again.alerts).toEqual([]);
    expect(again.lines.at(-1)).toMatch(/^warn The daily fetch failed again \(.*\); trying again within 30 minutes$/);
    clock.set('2026-11-27T10:30:00Z');
    expect(await again.daily.retry()).toMatchObject({ outcome: 'ok' });
    expect(again.alerts).toHaveLength(1);
  });

  it('a fetch that works on a day with no failure before it tells nothing more than before (RV73-01)', async () => {
    const { daily, alerts } = setup([ok([tender({ id: 1 })])]);
    await daily.run();
    expect(alerts).toEqual([]);
  });

  it("does not try yesterday's failed fetch on a new day", async () => {
    const clock = movable();
    const { daily, calls } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER()], { now: clock.now });
    await daily.run();
    clock.set('2026-11-28T05:30:00Z');
    expect(await daily.retry()).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it('a later try that works fetches the paid tenders too', async () => {
    const clock = movable();
    const { daily, calls } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), ok([tender({ id: 1 })]), ok([paidTender({ id: 30 })])], { now: clock.now, paid: true });
    await daily.run();
    clock.set('2026-11-27T06:00:00Z');
    expect(await daily.retry()).toMatchObject({ outcome: 'ok' });
    expect(calls.map((c) => new URL(c.url).searchParams.get('access'))).toEqual(['free', 'free', 'free', 'free', 'paid']);
  });

  it('a later try that gets a 401 is told, and ends the retries', async () => {
    const clock = movable();
    const { daily, alerts, calls } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), json({}, 401)], { now: clock.now });
    await daily.run();
    clock.set('2026-11-27T05:30:00Z');
    expect(await daily.retry()).toMatchObject({ outcome: 'failed', retry: false });
    expect(alerts.at(-1)).toMatch(/^The daily fetch failed: The site refused the secret/);
    clock.set('2026-11-27T06:00:00Z');
    expect(await daily.retry()).toBeNull();
    expect(calls).toHaveLength(4);
  });

  it('the last try at 21:30 that fails is told: no posts today unless the program starts again', async () => {
    const clock = movable();
    const { daily, alerts, lines } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), NO_ANSWER()], { now: clock.now });
    await daily.run();
    clock.set('2026-11-27T19:00:00Z');
    await daily.retry();
    expect(lines.at(-1)).toMatch(/trying again within 30 minutes$/);
    expect(alerts).toHaveLength(1);
    clock.set('2026-11-27T19:30:00Z');
    await daily.retry();
    expect(alerts).toHaveLength(2);
    expect(alerts.at(-1)).toMatch(/^The daily fetch failed at its last try today \(.*\): no posts today unless the program is started again$/);
  });

  it('never asks the site while another fetch is running, nor once the program stops', async () => {
    const clock = movable();
    const { daily, calls } = setup([NO_ANSWER(), NO_ANSWER(), NO_ANSWER(), 'hang'], { now: clock.now, timeoutMs: 60_000 });
    await daily.run();
    clock.set('2026-11-27T05:30:00Z');
    const running = daily.run();
    expect(await daily.retry()).toBeNull();
    daily.stop();
    expect(await running).toMatchObject({ outcome: 'stopped' });
    expect(await daily.retry()).toBeNull();
    expect(calls).toHaveLength(4);
  });
});

const ranks = (db: Db) => db.prepare('SELECT id, access, site_rank FROM tenders ORDER BY id').all();

describe('CNT-07 the paid fetch', () => {
  it("asks for the paid tenders after the free ones and keeps the site's order; the outcome is the free fetch's", async () => {
    const { daily, db, calls, lines } = setup([ok([tender({ id: 1 })]), ok([paidTender({ id: 30 }), paidTender({ id: 10 }), paidTender({ id: 20 })])], { paid: true });
    expect(await daily.run()).toEqual({ outcome: 'ok', count: 1, leftOut: 0, tries: 1 });
    expect(calls.map((c) => new URL(c.url).searchParams.get('access'))).toEqual(['free', 'paid']);
    expect(new URL(calls[1]!.url).searchParams.get('since')).toBe('2026-11-25');
    expect(ranks(db)).toEqual([
      { id: 1, access: 'free', site_rank: null },
      { id: 10, access: 'paid', site_rank: 2 },
      { id: 20, access: 'paid', site_rank: 3 },
      { id: 30, access: 'paid', site_rank: 1 },
    ]);
    expect(fetches(db).map((f) => [f.access, f.outcome, f.tender_count])).toEqual([
      ['free', 'ok', 1],
      ['paid', 'ok', 3],
    ]);
    expect(lines).toContain('info Fetched 3 paid tenders published since 2026-11-25');
  });

  it('asks for no paid tenders when teasers are off, nor after a free fetch that did not succeed', async () => {
    const off = setup([ok([tender({ id: 1 })])]);
    await off.daily.run();
    expect(off.calls).toHaveLength(1);

    const refused = setup([ok([paidTender({ id: 2 })]), ok([])], { paid: true });
    expect((await refused.daily.run()).outcome).toBe('refused');
    expect(refused.calls).toHaveLength(1);
  });

  it("a paid fetch that fails is tried again, then told; the day goes on with free tenders in the teasers' places", async () => {
    const { daily, db, alerts, waits } = setup([ok([tender({ id: 1 })]), new Error('socket hang up'), json({}, 503), json({}, 503)], { paid: true });
    expect((await daily.run()).outcome).toBe('ok');
    expect(waits).toEqual([RETRY_WAIT_MS, RETRY_WAIT_MS]);
    expect(alerts).toEqual(["The daily fetch of paid tenders failed after 3 tries: The site answered 503; today's teasers take free tenders"]);
    expect(fetches(db).map((f) => [f.access, f.outcome])).toEqual([
      ['free', 'ok'],
      ['paid', 'failed'],
    ]);
  });

  it('refuses a paid answer that sends a hidden field, and stores none of it (ADR-007)', async () => {
    const { daily, db, alerts } = setup([ok([]), ok([paidTender({ id: 5 }), { ...paidTender({ id: 6 }), entity: 'جهة' }])], { paid: true });
    expect((await daily.run()).outcome).toBe('ok');
    expect(alerts).toEqual([
      'The daily fetch of paid tenders refused the site\'s answer. The site\'s answer breaks the contract: tender 6: "entity" must be null for a paid tender',
    ]);
    expect(ranks(db)).toEqual([]);
  });

  it('a later paid fetch takes away the place of a paid tender it no longer returns', async () => {
    const db = database();
    await setup([ok([]), ok([paidTender({ id: 10 }), paidTender({ id: 20 })])], { paid: true, db }).daily.run();
    await setup([ok([]), ok([paidTender({ id: 20 })])], { paid: true, db }).daily.run();
    expect(ranks(db)).toEqual([
      { id: 10, access: 'paid', site_rank: null },
      { id: 20, access: 'paid', site_rank: 1 },
    ]);
  });

  it('does not warn when the paid answer reaches the limit: the site sends the highest deposits first', async () => {
    const many = Array.from({ length: FETCH_LIMIT }, (_, i) => paidTender({ id: i + 1 }));
    const { daily, lines } = setup([ok([]), ok(many)], { paid: true });
    await daily.run();
    expect(lines.filter((l) => l.startsWith('warn'))).toEqual([]);
  });
});

describe('CNT-07 review batch 21', () => {
  it.each([
    ['fails', [new Error('socket hang up'), json({}, 503), json({}, 503)]],
    ['is refused', [ok([{ ...paidTender({ id: 30 }), deposit: { amount: 5, currency: 'جنيه' } }])]],
  ])('a paid fetch that %s leaves no paid tender of an older answer to tease (RV21-01)', async (_, replies) => {
    const db = database();
    await setup([ok([]), ok([paidTender({ id: 10 }), paidTender({ id: 20 })])], { paid: true, db }).daily.run();
    const later = setup([ok([]), ...(replies as Reply[])], { paid: true, db, now: new Date('2026-11-28T05:00:00Z') });
    expect((await later.daily.run()).outcome).toBe('ok');
    expect(ranks(db)).toEqual([
      { id: 10, access: 'paid', site_rank: null },
      { id: 20, access: 'paid', site_rank: null },
    ]);
  });

  it('a stop between the free and the paid fetch leaves the day to fetch at the next start (RV21-02)', async () => {
    const db = database();
    const first = setup([ok([tender({ id: 1 })]), 'hang'], { paid: true, db });
    const running = first.daily.run();
    await new Promise((resolve) => setTimeout(resolve, 20));
    first.daily.stop();
    expect((await running).outcome).toBe('ok');
    expect(fetches(db).map((f) => [f.access, f.outcome])).toEqual([
      ['free', 'ok'],
      ['paid', 'stopped'],
    ]);
    expect(setup([], { paid: true, db }).daily.dueAtStart()).toBe(true);
    // Without teasers the free fetch is the whole day's fetch.
    expect(setup([], { db }).daily.dueAtStart()).toBe(false);
  });

  it('a paid fetch that failed ends the day\'s fetch: nothing to fetch again at start (RV21-02)', async () => {
    const db = database();
    await setup([ok([]), json({}, 400)], { paid: true, db }).daily.run();
    expect(fetches(db).map((f) => [f.access, f.outcome])).toEqual([
      ['free', 'ok'],
      ['paid', 'failed'],
    ]);
    expect(setup([], { paid: true, db }).daily.dueAtStart()).toBe(false);
  });
});

describe("APR-05 the board's line on the last fetch", () => {
  it('says there was none yet', () => {
    expect(lastFetchNote(database())).toEqual({ label: 'آخر جلب', text: 'لسه ماحصلش', ok: false });
  });

  it('names how many came, the ones left out, and the paid ones of the same day, with when it ended', async () => {
    const bad = { ...tender({ id: 3 }), deadline: '2026-11-20' };
    const { daily, db } = setup([ok([tender({ id: 1 }), tender({ id: 2 }), bad]), ok([paidTender({ id: 30 })])], { paid: true });
    await daily.run();
    expect(lastFetchNote(db)).toEqual({ label: 'آخر جلب', at: SEVEN.toISOString(), text: '2 مجانية (1 اتسابت) و1 مدفوعة', ok: true });
  });

  it('says a fetch failed or was refused, its whole reason on hover', async () => {
    const { daily, db } = setup([ok([tender({ id: 1 }), tender({ id: 2, access: 'paid' })])]);
    await daily.run();
    expect(lastFetchNote(db)).toMatchObject({ text: 'اترفض: رد الموقع مش مظبوط', ok: false, detail: expect.stringContaining('tender 2') });
    const down = setup(Array.from({ length: FETCH_TRIES }, () => new Response('', { status: 503 })));
    await down.daily.run();
    expect(lastFetchNote(down.db)).toMatchObject({ text: 'فشل: الموقع ماردش', ok: false, detail: expect.stringContaining('503') });
  });
});

describe('APR-05 review batch 44', () => {
  it('RV44-05: a paid fetch that failed after a free one that went well is shown as a problem, with its reason', async () => {
    const { daily, db } = setup([ok([tender({ id: 1 })]), ok([tender({ id: 2 })])], { paid: true });
    await daily.run();
    expect(lastFetchNote(db)).toMatchObject({ text: '1 مجانية، والمدفوع اترفض', ok: false, detail: expect.stringContaining('tender 2') });
  });
});
