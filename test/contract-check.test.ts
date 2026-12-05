import { execFile } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { CheckConfig } from '../src/config.ts';
import { type FetchFn, getArchive, getClicks, SiteError } from '../src/tenders/site/client.ts';
import { BOOKS, compareArchives, compareTenders, COMPUTERS, COPIER, UNCATEGORIZED } from '../src/tenders/site/compare.ts';
import { clicksRange, formatReport, runContractCheck } from '../src/tenders/site/contract-check.ts';
import { type Archive, type ArchiveClickRow, type ClickRow, ContractError, readArchiveAnswer, readClicksAnswer } from '../src/tenders/site/contract.ts';
import { addDays, inCairo } from '../src/tenders/dates.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';
/** A sector the program knows, so the check reports none unknown (CNT-12) */
const KNOWN = 'التشييد والبناء';

const meta = (system: 'legacy' | 'new') => ({ system, generated_at: '2026-11-27T10:00:00+02:00' });

const archive = (date: string, sectors: [string, number][], over: Partial<Archive> = {}): Archive => ({
  date,
  tender_count: 300,
  sectors: sectors.map(([name, count]) => ({ name, count })),
  sector_count: sectors.length,
  public_url: `https://example.test/archive/${date}`,
  ...over,
});

describe('SRC-03 the archive answer', () => {
  const body = (data: unknown) => ({ data, meta: meta('legacy') });

  it('reads a good answer', () => {
    const a = archive('2026-11-26', [['المقاولات', 74], ['إدارة المرافق', 51], ['ب', 10], ['ت', 10]]);
    expect(readArchiveAnswer(body(a), '2026-11-26')).toEqual({ archive: a, meta: meta('legacy') });
  });

  it.each([
    ['another day', archive('2026-11-25', []), /not the day asked/],
    ['more than five sectors', archive('2026-11-26', [['أ', 6], ['ب', 5], ['ت', 4], ['ث', 3], ['ج', 2], ['ح', 1]]), /more than 5/],
    ['a smaller count first', archive('2026-11-26', [['أ', 5], ['ب', 6]]), /out of order/],
    ['a tie out of name order', archive('2026-11-26', [['ب', 5], ['أ', 5]]), /out of order/],
    ['sectors above the total', archive('2026-11-26', [['أ', 200], ['ب', 200]]), /more than "tender_count"/],
    ['an extra key', { ...archive('2026-11-26', []), extra: 1 }, /"extra" is not in the contract/],
    ['a relative link', archive('2026-11-26', [], { public_url: 'archive/x' }), /"public_url"/],
    ['a fraction count', archive('2026-11-26', [['أ', 1.5]]), /not \{name, count above 0\}/],
    ['a zero count', archive('2026-11-26', [['أ', 0]]), /not \{name, count above 0\}/],
    ['a name with two spaces', archive('2026-11-26', [['أ  ب', 3]]), /repeated spaces/],
    ['a sector listed twice next to itself', archive('2026-11-26', [['أ', 10], ['أ', 5]]), /lists "أ" again/],
    ['a sector listed twice apart', archive('2026-11-26', [['أ', 10], ['ب', 7], ['أ', 5]]), /lists "أ" again/],
    ['a negative total', archive('2026-11-26', [], { tender_count: -1 }), /"tender_count"/],
    ['no sector count (SRC-09)', (({ sector_count: _, ...rest }) => rest)(archive('2026-11-26', [])), /"sector_count" is missing/],
    ['a fraction sector count (SRC-09)', archive('2026-11-26', [], { sector_count: 0.5 }), /"sector_count" is not a whole number/],
    ['a sector count below the list (SRC-09)', archive('2026-11-26', [['أ', 3], ['ب', 2]], { sector_count: 1 }), /fewer than the 2 sectors listed/],
    ['a sector count above a short list (SRC-09)', archive('2026-11-26', [['أ', 3], ['ب', 2]], { sector_count: 7 }), /lists all 2 there are/],
    ['more sectors than tenders (SRC-09)', archive('2026-11-26', [['أ', 3], ['ب', 2], ['ت', 1], ['ث', 1], ['ج', 1]], { tender_count: 9, sector_count: 10 }), /its 5 sectors not listed need a tender each/],
    // The five listed take all 50 tenders, so the 16 not listed have none (RV69-02).
    ['sectors not listed without tenders (SRC-09, RV69-02)', archive('2026-11-26', [['أ', 20], ['ب', 12], ['ت', 8], ['ث', 6], ['ج', 4]], { tender_count: 50, sector_count: 21 }), /leave 0 of "tender_count" \(50\)/],
    ['one sector too many for the tenders left (SRC-09, RV69-02)', archive('2026-11-26', [['أ', 20], ['ب', 12], ['ت', 8], ['ث', 6], ['ج', 4]], { tender_count: 66, sector_count: 22 }), /its 17 sectors not listed/],
  ])('refuses %s (RV15-05, RV15-08)', (_, data, problem) => {
    expect(() => readArchiveAnswer(body(data), '2026-11-26')).toThrow(problem);
  });

  it('SRC-09 reads a day with more sectors than the five sent', () => {
    const a = archive('2026-11-26', [['أ', 50], ['ب', 40], ['ت', 30], ['ث', 20], ['ج', 10]], { sector_count: 21 });
    expect(readArchiveAnswer(body(a), '2026-11-26').archive.sector_count).toBe(21);
    // Exactly one tender for each of the 16 sectors not listed (RV69-02).
    const edge = archive('2026-11-26', [['أ', 20], ['ب', 12], ['ت', 8], ['ث', 6], ['ج', 4]], { tender_count: 66, sector_count: 21 });
    expect(readArchiveAnswer(body(edge), '2026-11-26').archive.sector_count).toBe(21);
  });

  it('refuses a wrong meta', () => {
    const a = archive('2026-11-26', []);
    expect(() => readArchiveAnswer({ data: a, meta: { system: 'x', generated_at: '2026-11-27T10:00:00Z' } }, a.date)).toThrow(ContractError);
  });

  it('gives null for a day without an archive (404) and refuses a wrong secret', async () => {
    const ask = (status: number) => getArchive({ baseUrl: 'http://s.test', secret: 'k', timeoutMs: 1000, date: '2026-11-26', fetchFn: async () => new Response('{}', { status }) });
    expect(await ask(404)).toBeNull();
    await expect(ask(401)).rejects.toThrow(SiteError);
  });
});

describe('SRC-03 comparing the tenders', () => {
  const a = tender({ id: 1, category: 'فئة', sector: 'قطاع' });
  const b = tender({ id: 2 });

  it('finds nothing when both systems sent the same', () => {
    expect(compareTenders('free', [a, b], [{ ...a }, { ...b }])).toEqual({ differences: [], allowed: [] });
  });

  it('accepts an amount whose keys come in another order', () => {
    const t = tender({ id: 3, deposit: { amount: 500, currency: 'ج.م' } });
    expect(compareTenders('free', [t], [{ ...t, deposit: { currency: 'ج.م', amount: 500 } }]).differences).toEqual([]);
  });

  it('reports a tender only one system sent, another order and every field that differs', () => {
    const c = tender({ id: 3 });
    expect(compareTenders('free', [a, b], [b, a, c]).differences).toEqual([
      'free tenders: only the new system sent 3',
      'free tenders: the same tenders in another order (legacy 1, 2; new 2, 1)',
    ]);
    expect(compareTenders('paid', [a], [{ ...a, city: 'الجيزة', deposit: { amount: 1, currency: 'ج.م' } }]).differences).toEqual([
      'paid tenders: tender 1: "city" is "القاهرة" on legacy, "الجيزة" on new',
      'paid tenders: tender 1: "deposit" is null on legacy, {"amount":1,"currency":"ج.م"} on new',
    ]);
  });

  it('allows exactly the two import differences of ADR-011', () => {
    const copier = tender({ id: 5, category: COPIER, sector: BOOKS });
    const none = tender({ id: 6, category: null, sector: null });
    const result = compareTenders('free', [copier, none], [{ ...copier, sector: COMPUTERS }, { ...none, category: UNCATEGORIZED, sector: COMPUTERS }]);
    expect(result.differences).toEqual([]);
    expect(result.allowed).toHaveLength(2);
  });

  it('CNT-12, RV53-01: allows them under the former names too, and with one system corrected and the other not', () => {
    const OLD_BOOKS = 'كتب و ادوات مكتبية';
    const OLD_COMPUTERS = 'اجهزة حاساب و برمجيات';
    const pairs: [string, string][] = [
      [OLD_BOOKS, OLD_COMPUTERS],
      [BOOKS, OLD_COMPUTERS],
      [OLD_BOOKS, COMPUTERS],
    ];
    for (const [books, computers] of pairs) {
      const copier = tender({ id: 5, category: COPIER, sector: books });
      const none = tender({ id: 6, category: null, sector: null });
      const result = compareTenders('free', [copier, none], [{ ...copier, sector: computers }, { ...none, category: UNCATEGORIZED, sector: computers }]);
      expect(result.differences, `${books} / ${computers}`).toEqual([]);
      expect(result.allowed).toHaveLength(2);
      expect(compareTenders('free', [copier], [{ ...copier, sector: computers, city: 'الجيزة' }]).allowed).toEqual([]);
      expect(compareTenders('free', [{ ...copier, sector: computers }], [{ ...copier, sector: books }]).allowed).toEqual([]);
    }
    const day = '2026-10-16';
    const old = archive(day, [['المقاولات', 80], [OLD_COMPUTERS, 40], [OLD_BOOKS, 30]]);
    expect(compareArchives(day, old, archive(day, [['المقاولات', 80], [OLD_COMPUTERS, 45], [OLD_BOOKS, 25]])).allowed).toHaveLength(1);
    expect(compareArchives(day, old, archive(day, [['المقاولات', 80], [OLD_COMPUTERS, 35], [OLD_BOOKS, 35]])).differences).toHaveLength(2);
  });

  it('refuses the same pairs the other way round, in another category, or with any other field different', () => {
    const cases: [Partial<Tender>, Partial<Tender>][] = [
      [{ category: COPIER, sector: COMPUTERS }, { category: COPIER, sector: BOOKS }],
      [{ category: 'فئة', sector: BOOKS }, { category: 'فئة', sector: COMPUTERS }],
      [{ category: COPIER, sector: BOOKS }, { category: COPIER, sector: COMPUTERS, city: 'الجيزة' }],
      [{ category: null, sector: null }, { category: UNCATEGORIZED, sector: BOOKS }],
      [{ category: null, sector: 'قطاع' }, { category: UNCATEGORIZED, sector: COMPUTERS }],
    ];
    for (const [old, now] of cases) {
      const t = tender({ id: 7, ...old });
      const result = compareTenders('free', [t], [{ ...t, ...now }]);
      expect(result.allowed, JSON.stringify(now)).toEqual([]);
      expect(result.differences.length, JSON.stringify(now)).toBeGreaterThan(0);
    }
  });
});

describe('SRC-03 comparing the archives', () => {
  const top = (books: number, computers: number): [string, number][] => [
    ['المقاولات', 80],
    ['إدارة المرافق', 60],
    [COMPUTERS, computers],
    [BOOKS, books],
    ['المزادات', 20],
  ];

  it('needs both systems to have the day, or neither', () => {
    expect(compareArchives('2026-11-26', null, null).differences).toEqual([]);
    expect(compareArchives('2026-11-26', archive('2026-11-26', []), null).differences).toEqual([
      'archive 2026-11-26: only the legacy system has it (the other answered 404)',
    ]);
  });

  it('after 2026-10-16 needs the same count and the same sectors, even the ADR-011 ones', () => {
    expect(compareArchives('2026-10-17', archive('2026-10-17', top(30, 40)), archive('2026-10-17', top(30, 40), { public_url: 'https://other.test/x' }))).toEqual({ differences: [], allowed: [] });
    expect(compareArchives('2026-10-17', archive('2026-10-17', top(30, 40)), archive('2026-10-17', top(29, 41))).differences).toHaveLength(1);
    expect(compareArchives('2026-10-17', archive('2026-10-17', []), archive('2026-10-17', [], { tender_count: 301 })).differences).toEqual([
      'archive 2026-10-17: "tender_count" is 300 on legacy, 301 on new',
    ]);
  });

  it('SRC-09 after 2026-10-16 needs the same number of sectors', () => {
    const day = '2026-10-17';
    expect(compareArchives(day, archive(day, top(30, 40), { sector_count: 21 }), archive(day, top(30, 40), { sector_count: 22 })).differences).toEqual([
      'archive 2026-10-17: "sector_count" is 21 on legacy, 22 on new',
    ]);
  });

  it('SRC-09 RV69-01 up to 2026-10-16 lets the number of sectors differ by one only when the moves explain it (ADR-011)', () => {
    const day = '2026-10-16';
    // One fewer: office supplies emptied into computers on the new system.
    const emptied = compareArchives(
      day,
      archive(day, [['المقاولات', 80], ['إدارة المرافق', 60], [COMPUTERS, 40], ['المزادات', 20], [BOOKS, 5]], { sector_count: 21 }),
      archive(day, [['المقاولات', 80], ['إدارة المرافق', 60], [COMPUTERS, 45], ['المزادات', 20], ['الأدوية', 5]], { sector_count: 20 }),
    );
    expect(emptied.differences).toEqual([]);
    expect(emptied.allowed).toContain('archive 2026-10-16: "sector_count" is 21 on legacy, 20 on new (ADR-011, up to 2026-10-16)');
    // One more: computers appearing on the new system.
    const appeared = compareArchives(
      day,
      archive(day, [['المقاولات', 80], ['إدارة المرافق', 60], [BOOKS, 30], ['المزادات', 20], ['الأدوية', 10]], { sector_count: 21 }),
      archive(day, [['المقاولات', 80], ['إدارة المرافق', 60], [BOOKS, 30], ['المزادات', 20], [COMPUTERS, 10]], { sector_count: 22 }),
    );
    expect(appeared.differences).toEqual([]);
    expect(appeared.allowed).toContain('archive 2026-10-16: "sector_count" is 21 on legacy, 22 on new (ADR-011, up to 2026-10-16)');
    // Both systems list office supplies and computers: neither can have vanished or appeared.
    for (const gap of [-1, 1]) {
      expect(compareArchives(day, archive(day, top(30, 40), { sector_count: 21 }), archive(day, top(30, 40), { sector_count: 21 + gap })).differences).toEqual([
        `archive 2026-10-16: "sector_count" is 21 on legacy, ${21 + gap} on new`,
      ]);
    }
    // Every sector of a short legacy list is there, and office supplies is not one of them.
    const noBooks: [string, number][] = [['المقاولات', 80], [COMPUTERS, 40]];
    expect(compareArchives(day, archive(day, noBooks, { sector_count: 2 }), archive(day, [[COMPUTERS, 120]], { sector_count: 1 })).differences).toContain(
      'archive 2026-10-16: "sector_count" is 2 on legacy, 1 on new',
    );
    expect(compareArchives(day, archive(day, top(30, 40), { sector_count: 21 }), archive(day, top(30, 40), { sector_count: 23 })).differences).toEqual([
      'archive 2026-10-16: "sector_count" is 21 on legacy, 23 on new',
    ]);
  });

  it('up to 2026-10-16 lets books go only down and computers only up', () => {
    const day = '2026-10-16';
    const allowed = compareArchives(day, archive(day, top(30, 40)), archive(day, top(25, 45)));
    expect(allowed.differences).toEqual([]);
    expect(allowed.allowed).toHaveLength(1);
    expect(compareArchives(day, archive(day, top(30, 40)), archive(day, top(31, 40))).differences).toHaveLength(1);
    expect(compareArchives(day, archive(day, top(30, 40)), archive(day, top(30, 39))).differences).toHaveLength(1);
    const other = top(30, 40).map(([n, c]): [string, number] => [n, n === 'المزادات' ? 21 : c]);
    expect(compareArchives(day, archive(day, top(30, 40)), archive(day, other)).differences).toEqual([
      'archive 2026-10-16: sector "المزادات" counts 20 on legacy, 21 on new',
    ]);
    expect(compareArchives(day, archive(day, top(30, 40)), archive(day, top(25, 45), { tender_count: 299 })).differences).toHaveLength(1);
  });

  it('up to 2026-10-16 lets a sector drop out of one top five only when it is no bigger than its fifth', () => {
    const day = '2026-10-01';
    const legacy = archive(day, [['أ', 50], ['ب', 40], [COMPUTERS, 30], ['ت', 20], ['ث', 15]]);
    const pushedOut = archive(day, [['أ', 50], ['ب', 40], [COMPUTERS, 36], ['ت', 20], ['ج', 15]]);
    expect(compareArchives(day, legacy, pushedOut).differences).toEqual([]);
    const tooBig = archive(day, [['أ', 50], ['ب', 40], [COMPUTERS, 36], ['ت', 20], ['ج', 14]]);
    expect(compareArchives(day, legacy, tooBig).differences).toEqual([
      'archive 2026-10-01: sector "ث" (15) is listed on legacy only, more than the other\'s fifth (14)',
    ]);
  });

  it('holds books and computers to the fifth too when the other list has five (RV15-04)', () => {
    const day = '2026-10-01';
    const five = archive(day, [['أ', 50], ['ب', 40], ['ت', 30], ['ث', 20], ['ج', 10]]);
    expect(compareArchives(day, archive(day, [['أ', 50], [BOOKS, 40], ['ت', 30], ['ث', 20], ['ج', 10]]), five).differences).toContain(
      `archive 2026-10-01: sector "${BOOKS}" (40) is listed on legacy only, more than the other's fifth (10)`,
    );
    expect(compareArchives(day, five, archive(day, [['أ', 50], [COMPUTERS, 40], ['ت', 30], ['ث', 20], ['ج', 10]])).differences).toContain(
      `archive 2026-10-01: sector "${COMPUTERS}" (40) is listed on new only, more than the other's fifth (10)`,
    );
  });

  it('up to 2026-10-16 lets books vanish from a short new list and computers appear in a short old one', () => {
    const day = '2026-09-01';
    expect(compareArchives(day, archive(day, [['أ', 9], [BOOKS, 2]]), archive(day, [['أ', 9], [COMPUTERS, 2]])).differences).toEqual([]);
    expect(compareArchives(day, archive(day, [['أ', 9], [COMPUTERS, 2]]), archive(day, [['أ', 9], [BOOKS, 2]])).differences).toHaveLength(2);
  });
});

describe('EXT-06 the clicks answer', () => {
  const range = { from: '2026-11-29', to: '2026-12-05' };
  const good = (tenders: unknown[]) => ({ data: { ...range, tenders }, meta: meta('legacy') });
  const row = (over: Record<string, unknown> = {}) => ({ id: 7, sector: 'إدارة المرافق', platform: 'facebook', access: 'free', clicks: 2, bots: 1, ...over });

  it('reads a good answer, an empty one too', () => {
    const rows = [row(), row({ access: 'paid', bots: 0 }), row({ platform: 'telegram', clicks: 0 }), row({ id: 30, sector: null }), row({ id: 30, platform: 'whatsapp', sector: null })];
    expect(readClicksAnswer(good(rows), range)).toEqual({ rows, archives: null, meta: meta('legacy') });
    expect(readClicksAnswer(good([]), range)).toEqual({ rows: [], archives: null, meta: meta('legacy') });
  });

  const withArchives = (archives: unknown) => ({ data: { ...range, tenders: [row()], archives }, meta: meta('legacy') });
  const day = (over: Record<string, unknown> = {}) => ({ date: '2026-12-01', platform: 'facebook', clicks: 2, bots: 1, ...over });

  it("EXT-05: reads the archive link's clicks, and an answer without them (a site not updated) as null", () => {
    const archives = [day({ date: '2026-11-30', platform: 'whatsapp' }), day(), day({ platform: 'telegram', clicks: 0 })];
    expect(readClicksAnswer(withArchives(archives), range)).toEqual({ rows: [row()], archives, meta: meta('legacy') });
    expect(readClicksAnswer(withArchives([]), range).archives).toEqual([]);
    expect(readClicksAnswer(good([row()]), range).archives).toBeNull();
  });

  it.each([
    ['not a list', null, /"archives" is not a list/],
    ['a row that is not an object', [1], /archive row at place 1 is not an object/],
    ['an extra key', [day({ sector: 'x' })], /"sector" is not in the contract/],
    ['a missing key', [(({ bots: _, ...rest }) => rest)(day())], /"bots" is missing/],
    ['a bad date', [day({ date: '2026-12-1' })], /"date" is not a YYYY-MM-DD date/],
    ['an impossible date', [day({ date: '2026-02-30' })], /"date" is not a YYYY-MM-DD date/],
    ['an unknown platform', [day({ platform: 'x' })], /"platform" is "x"/],
    ['a negative count', [day({ clicks: -1 })], /"clicks" is not a whole number of 0 or more/],
    ['a fraction count', [day({ bots: 1.5 })], /"bots" is not a whole number/],
    ['a row with no click', [day({ clicks: 0, bots: 0 })], /counts no click/],
    ['a row listed twice', [day(), day()], /out of order or listed twice/],
    ['days out of order', [day(), day({ date: '2026-11-30' })], /out of order/],
    ['platforms out of order', [day({ platform: 'telegram' }), day()], /out of order/],
  ])('EXT-05: refuses archives with %s', (_, archives, problem) => {
    expect(() => readClicksAnswer(withArchives(archives), range)).toThrow(problem);
  });

  it.each([
    ['another range', { data: { from: '2026-11-28', to: '2026-12-05', tenders: [] }, meta: meta('legacy') }, /"from" is "2026-11-28", not the day asked/],
    ['an extra key in data', { data: { ...range, tenders: [], total: 1 }, meta: meta('legacy') }, /"total" is not in the contract/],
    ['an extra key in a row', good([row({ title: 'x' })]), /"title" is not in the contract/],
    ['an unknown platform', good([row({ platform: 'x' })]), /"platform" is "x"/],
    ['another access', good([row({ access: 'all' })]), /"access" is "all"/],
    ['a negative count', good([row({ clicks: -1 })]), /"clicks" is not a whole number of 0 or more/],
    ['a fraction count', good([row({ bots: 0.5 })]), /"bots" is not a whole number/],
    ['a row with no click', good([row({ clicks: 0, bots: 0 })]), /counts no click/],
    ['a sector with two spaces', good([row({ sector: 'إدارة  المرافق' })]), /repeated spaces/],
    ['a row listed twice', good([row(), row()]), /out of order or listed twice/],
    ['rows out of order', good([row({ id: 30 }), row({ id: 7 })]), /out of order/],
    ['platforms out of order', good([row({ platform: 'telegram' }), row()]), /out of order/],
    ['a tender with two sectors (RV68-01)', good([row(), row({ platform: 'telegram', sector: 'التشييد والبناء' })]), /tender 7 .*"sector" is "التشييد والبناء", not "إدارة المرافق" as in its row before/],
    ['a tender with a sector and none (RV68-01)', good([row(), row({ platform: 'telegram', sector: null })]), /"sector" is null, not "إدارة المرافق" as in its row before/],
    ['a wrong meta', { data: { ...range, tenders: [] }, meta: { system: 'x', generated_at: '2026-11-27T10:00:00Z' } }, /system/],
  ])('EXT-06: refuses %s', (_, body, problem) => {
    expect(() => readClicksAnswer(body, range)).toThrow(problem);
  });

  it('EXT-06: asks GET /api/social/clicks with the range and the secret, and refuses a 422', async () => {
    const seen: string[] = [];
    const ask = (status: number) =>
      getClicks({
        baseUrl: 'http://s.test',
        secret: 'k',
        timeoutMs: 1000,
        ...range,
        fetchFn: async (url, init) => {
          seen.push(`${init.method ?? 'GET'} ${url} ${(init.headers as Record<string, string>).Authorization}`);
          return status === 200 ? Response.json(good([row()])) : new Response('{}', { status });
        },
      });
    expect((await ask(200)).rows).toEqual([row()]);
    expect(seen).toEqual(['GET http://s.test/api/social/clicks?from=2026-11-29&to=2026-12-05 Bearer k']);
    await expect(ask(422)).rejects.toThrow(SiteError);
    await expect(ask(404)).rejects.toThrow(SiteError);
  });

  it('EXT-06: the check asks from since to today, at most the 92 days the sites take', () => {
    expect(clicksRange('2026-11-25', '2026-11-27')).toEqual({ from: '2026-11-25', to: '2026-11-27' });
    expect(clicksRange('2026-01-01', '2026-12-05')).toEqual({ from: addDays('2026-12-05', -91), to: '2026-12-05' });
    expect(clicksRange('2026-12-09', '2026-12-05')).toEqual({ from: '2026-12-05', to: '2026-12-05' });
  });
});

describe('SRC-03 the check over both systems', () => {
  const LEGACY_KEY = 'legacy-key-1234567890-long-enough';
  const NEW_KEY = 'new-key-0987654321';
  const config: CheckConfig = {
    legacy: { url: 'http://legacy.test', secret: LEGACY_KEY, site: 'http://legacy-site.test' },
    new: { url: 'http://new.test', secret: NEW_KEY, site: 'http://new-site.test' },
  };
  const t1 = tender({ id: 11, sector: KNOWN, title: 'توريد أجهزة كمبيوتر', published_on: '2026-11-26' });
  const t2 = tender({ id: 12, sector: KNOWN, published_on: '2026-11-25' });
  const day = archive('2026-11-26', [[KNOWN, 74]]);

  interface Site {
    free?: Tender[];
    paid?: Tender[];
    archive?: Archive | null;
    system?: string;
    /** The clicks rows it answers (EXT-06), or a status it refuses with */
    clicks?: ClickRow[] | number;
    /** Its archive clicks rows (EXT-05), or null for an answer without them */
    archiveClicks?: ArchiveClickRow[] | null;
  }
  /** Both systems faked on their addresses, and the pages; every request must be a GET */
  function fake(sites: Record<'legacy' | 'new', Site>, pages: Record<string, () => Response> = pagesOk): { fetchFn: FetchFn; seen: string[] } {
    const seen: string[] = [];
    const fetchFn: FetchFn = async (url, init) => {
      expect(init.method ?? 'GET').toBe('GET');
      seen.push(url);
      const page = pages[url];
      if (page) return page();
      const u = new URL(url);
      const which = u.host === 'legacy.test' ? 'legacy' : u.host === 'new.test' ? 'new' : null;
      if (!which) return new Response('not here', { status: 404 });
      const auth = (init.headers as Record<string, string>).Authorization;
      if (auth !== `Bearer ${config[which].secret}`) return new Response('{}', { status: 401 });
      const site = sites[which];
      const m = { system: site.system ?? which, generated_at: '2026-11-27T10:00:00+02:00' };
      if (u.pathname === '/api/social/tenders') {
        const access = u.searchParams.get('access') as 'free' | 'paid';
        return Response.json({ data: site[access] ?? [], meta: m });
      }
      if (u.pathname === '/api/social/clicks') {
        if (typeof site.clicks === 'number') return new Response('{}', { status: site.clicks });
        const archives = site.archiveClicks === null ? {} : { archives: site.archiveClicks ?? [] };
        return Response.json({ data: { from: u.searchParams.get('from'), to: u.searchParams.get('to'), tenders: site.clicks ?? [], ...archives }, meta: m });
      }
      if (site.archive === null) return new Response('{}', { status: 404 });
      return Response.json({ data: site.archive ?? day, meta: m });
    };
    return { fetchFn, seen };
  }
  const html = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  const moved = (to: string) => () => new Response(null, { status: 302, headers: { location: to } });
  const pagesOk: Record<string, () => Response> = {
    'http://legacy-site.test/s/11': moved('/tenders/x/11/c'),
    'http://legacy-site.test/tenders/x/11/c': html('<title>توريد أجهزة كمبيوتر | مناقصات مصر</title>'),
    'http://new-site.test/s/11': html('<h1 class="t">توريد <b>أجهزة</b> كمبيوتر</h1>'),
    'http://legacy-site.test/archive/2026-11-26': html('<h1>الأرشيف</h1>'),
    'http://new-site.test/archive/2026-11-26': html('<h1>الأرشيف</h1>'),
  };
  const run = (fetchFn: FetchFn, over: Partial<CheckConfig> = {}) =>
    runContractCheck({ config: { ...config, ...over }, since: '2026-11-25', dates: ['2026-11-26'], today: '2026-11-27', fetchFn, timeoutMs: 1000 });

  it('passes when both systems answer the same, after asking each one the same questions and opening its own pages', async () => {
    const { fetchFn, seen } = fake({ legacy: { free: [t1, t2] }, new: { free: [t1, t2] } });
    const report = await run(fetchFn);
    expect(report).toMatchObject({ ok: true, differences: [], unchecked: [] });
    for (const host of ['legacy.test', 'new.test']) {
      expect(seen).toContain(`http://${host}/api/social/tenders?since=2026-11-25&access=free&limit=200`);
      expect(seen).toContain(`http://${host}/api/social/tenders?since=2026-11-25&access=paid&limit=200`);
      expect(seen).toContain(`http://${host}/api/social/archive?date=2026-11-26`);
    }
    expect(seen).toContain('http://legacy-site.test/s/11');
    expect(seen).toContain('http://new-site.test/s/11');
    expect(seen).not.toContain(t1.public_url);
  });

  it('fails on a field that differs and lists it', async () => {
    const report = await run(fake({ legacy: { free: [t1, t2] }, new: { free: [t1, { ...t2, city: 'الجيزة' }] } }).fetchFn);
    expect(report.ok).toBe(false);
    expect(report.differences).toEqual(['free tenders: tender 12: "city" is "القاهرة" on legacy, "الجيزة" on new']);
  });

  it('fails when an address reaches the other system, a system refuses, or a tender breaks the contract', async () => {
    const same = await run(fake({ legacy: { free: [t1] }, new: { free: [t1], system: 'legacy' } }).fetchFn);
    expect(same.differences).toContain('new free tenders since 2026-11-25: "meta.system" is "legacy", not "new"');

    const wrongKey = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }).fetchFn, { new: { ...config.new, secret: 'wrong-key-0000' } });
    expect(wrongKey.differences[0]).toMatch(/^new free tenders since 2026-11-25: The site refused the secret \(401\)/);

    const broken = await run(fake({ legacy: { free: [t1, { ...t2, title: 'دبل  مسافة' }] }, new: { free: [t1, t2] } }).fetchFn);
    expect(broken.differences).toContain('legacy free tenders since 2026-11-25: tender 12 breaks the contract: "title" has repeated spaces or a line break');
  });

  it("fails when a tender link does not reach that tender's page, or an archive link is sent elsewhere (RV15-02)", async () => {
    const pages = {
      ...pagesOk,
      // The old site's short link sends a missing tender back to the home page.
      'http://legacy-site.test/s/11': moved('http://legacy-site.test/'),
      'http://legacy-site.test/': html('<title>مناقصات مصر</title><h1>توريد أجهزة كمبيوتر</h1>'),
      // An error page that names the tender only in a list of suggestions.
      'http://new-site.test/s/11': html('<title>الصفحة غير موجودة</title><ul><li>توريد أجهزة كمبيوتر</li></ul>'),
      'http://legacy-site.test/archive/2026-11-26': moved('/login'),
      'http://legacy-site.test/login': html('<h1>تسجيل الدخول</h1>'),
      'http://new-site.test/archive/2026-11-26': () => new Response('gone', { status: 404 }),
    };
    const report = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, pages).fetchFn);
    expect(report.differences).toEqual([
      'legacy tender 11: its link http://legacy-site.test/s/11 ends at http://legacy-site.test/, not a page of tender 11',
      "new tender 11: its link http://new-site.test/s/11 has the tender's title in neither its <title> nor an <h1>",
      'legacy archive 2026-11-26: its link http://legacy-site.test/archive/2026-11-26 is sent on to http://legacy-site.test/login',
      'new archive 2026-11-26: its link http://new-site.test/archive/2026-11-26 answers 404',
    ]);
  });

  it("takes the old site's login page after the tender's own page as that page seen by a visitor (ADR-021)", async () => {
    const tenderPage = 'http://legacy-site.test/tenders/x/11/c';
    const login = { [tenderPage]: moved('/login'), 'http://legacy-site.test/login': html('<h1>تسجيل الدخول</h1>') };
    const report = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, { ...pagesOk, ...login }).fetchFn);
    expect(report).toMatchObject({ ok: true, differences: [] });
    expect(report.notes).toContain(`legacy tender 11: its link http://legacy-site.test/s/11 opens the tender's page ${tenderPage}, which asks a visitor to log in (ADR-021)`);

    const notThrough = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, { ...pagesOk, ...login, 'http://legacy-site.test/s/11': moved('/login') }).fetchFn);
    expect(notThrough.differences).toEqual(['legacy tender 11: its link http://legacy-site.test/s/11 ends at http://legacy-site.test/login, not a page of tender 11']);

    const elsewhere = { [tenderPage]: moved('http://other.test/login'), 'http://other.test/login': html('<h1>تسجيل الدخول</h1>') };
    const otherSite = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, { ...pagesOk, ...elsewhere }).fetchFn);
    expect(otherSite.differences).toEqual(['legacy tender 11: its link http://legacy-site.test/s/11 ends at http://other.test/login, not a page of tender 11']);

    const loop = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, { ...pagesOk, [tenderPage]: moved(tenderPage) }).fetchFn);
    expect(loop.differences).toEqual(['legacy tender 11: its link http://legacy-site.test/s/11 is sent on more than 10 times']);
  });

  it("does not pass when both systems' tender links open the same address (RV15-03)", async () => {
    const pages = { ...pagesOk, [t1.public_url]: html(`<h1>${t1.title}</h1>`), [day.public_url]: html('<h1>الأرشيف</h1>') };
    const asSent = { legacy: { ...config.legacy, site: null }, new: { ...config.new, site: null } };
    const report = await run(fake({ legacy: { free: [t1] }, new: { free: [t1] } }, pages).fetchFn, asSent);
    expect(report.differences).toEqual([]);
    expect(report.ok).toBe(false);
    expect(report.unchecked).toEqual([
      "both systems' links to tender 11 open the same address (https://example.test/s/11), so the new system's page was not seen: set CHECK_NEW_SITE_URL",
    ]);
    expect(formatReport(report, { since: '2026-11-25', dates: ['2026-11-26'], clicks: { from: '2026-11-25', to: '2026-11-27' }, config })).toContain('Not everything could be checked: 1 left.');
  });

  it('does not pass when no tender was sent by both systems, so no tender link was opened (RV15-06)', async () => {
    const report = await run(fake({ legacy: {}, new: {} }).fetchFn);
    expect(report.differences).toEqual([]);
    expect(report.ok).toBe(false);
    expect(report.unchecked).toEqual(['no tender was sent by both systems, so no tender link was opened']);
  });

  it('allows the ADR-011 differences and says so', async () => {
    const copier = tender({ id: 13, category: COPIER, sector: BOOKS, published_on: '2026-11-25' });
    const report = await run(fake({ legacy: { free: [t1, copier] }, new: { free: [t1, { ...copier, sector: COMPUTERS }] } }).fetchFn);
    expect(report.ok).toBe(true);
    expect(report.allowed).toHaveLength(1);
    const text = formatReport(report, { since: '2026-11-25', dates: ['2026-11-26'], clicks: { from: '2026-11-25', to: '2026-11-27' }, config });
    expect(text).toContain('Allowed by ADR-011 (1):');
    expect(text).toContain('The two systems answer the same.');
  });

  it('never prints a secret, whether echoed in an answer or in an error and its cause (RV15-01)', async () => {
    const echoed = await run(fake({ legacy: { free: [{ ...t1, details: `مفتاح ${LEGACY_KEY} ${'ن'.repeat(100)}` }] }, new: { free: [t1] } }).fetchFn);
    const failing: FetchFn = async (url) => {
      throw new Error(`connect failed for ${url} with ${NEW_KEY}`, { cause: new Error(`token "${LEGACY_KEY}"`) });
    };
    const errors = await run(failing);
    for (const report of [echoed, errors]) {
      const text = formatReport(report, { since: '2026-11-25', dates: ['2026-11-26'], clicks: { from: '2026-11-25', to: '2026-11-27' }, config });
      expect(text).toContain('[the secret]');
      expect(text).not.toContain(LEGACY_KEY);
      expect(text).not.toContain(NEW_KEY);
      expect(text).not.toContain(LEGACY_KEY.slice(0, 12));
    }
  });

  it('compares a day neither system has yet, and fails a day only one has', async () => {
    const none = await run(fake({ legacy: { free: [t1], archive: null }, new: { free: [t1], archive: null } }).fetchFn);
    expect(none.differences).toEqual([]);
    expect(none.notes).toContain('archive 2026-11-26: neither system has it yet (404)');
    const one = await run(fake({ legacy: { free: [t1], archive: null }, new: { free: [t1] } }).fetchFn);
    expect(one.differences).toEqual(['archive 2026-11-26: only the new system has it (the other answered 404)']);
  });

  it('CNT-12: a sector the program knows under neither name is a difference; a former name is known', async () => {
    const odd = tender({ id: 14, sector: 'قطاع جديد', published_on: '2026-11-25' });
    const former = tender({ id: 15, sector: 'التشييد و البناء', published_on: '2026-11-25' });
    const report = await run(fake({ legacy: { free: [odd, former] }, new: { free: [odd, former] } }).fetchFn);
    expect(report.differences.filter((d) => d.includes('sector'))).toEqual([
      expect.stringMatching(/^legacy free tenders since \S+: sector "قطاع جديد" is not one the program knows .*\(CNT-12\)$/),
      expect.stringMatching(/^new free tenders since \S+: sector "قطاع جديد" is not one the program knows/),
    ]);
  });

  it("CNT-12, RV53-03: an archive sector the program knows under neither name is a difference, once for each system", async () => {
    const odd = archive('2026-11-26', [[KNOWN, 74], ['قطاع جديد', 9]]);
    const report = await run(fake({ legacy: { free: [t1], archive: odd }, new: { free: [t1], archive: odd } }).fetchFn);
    expect(report.differences).toEqual([
      expect.stringMatching(/^legacy archive 2026-11-26: sector "قطاع جديد" is not one the program knows .*\(CNT-12\)$/),
      expect.stringMatching(/^new archive 2026-11-26: sector "قطاع جديد" is not one the program knows/),
    ]);
  });

  const row = (id: number, sector: string | null, over: Partial<ClickRow> = {}): ClickRow => ({ id, sector, platform: 'facebook', access: 'free', clicks: 3, bots: 1, ...over });

  it('EXT-06: asks both systems for the clicks from since to today, and shows their counts without comparing them', async () => {
    const { fetchFn, seen } = fake({ legacy: { free: [t1], clicks: [row(11, KNOWN), row(12, KNOWN, { platform: 'telegram' })] }, new: { free: [t1], clicks: [row(11, KNOWN, { clicks: 1, bots: 0 })] } });
    const report = await run(fetchFn);
    expect(report).toMatchObject({ ok: true, differences: [] });
    for (const host of ['legacy.test', 'new.test']) expect(seen).toContain(`http://${host}/api/social/clicks?from=2026-11-25&to=2026-11-27`);
    expect(report.notes).toContain('legacy clicks 2026-11-25 to 2026-11-27: 6 by visitors and 2 by bots on 2 tenders (each system counts only its own)');
    expect(report.notes).toContain('new clicks 2026-11-25 to 2026-11-27: 1 by visitors and 0 by bots on 1 tenders (each system counts only its own)');
  });

  it("EXT-05: shows each system's archive link clicks, and an answer without them is a difference", async () => {
    const archiveClicks: ArchiveClickRow[] = [
      { date: '2026-11-25', platform: 'telegram', clicks: 4, bots: 1 },
      { date: '2026-11-26', platform: 'facebook', clicks: 2, bots: 0 },
    ];
    const report = await run(fake({ legacy: { free: [t1], archiveClicks }, new: { free: [t1] } }).fetchFn);
    expect(report).toMatchObject({ ok: true, differences: [] });
    expect(report.notes).toContain('legacy clicks 2026-11-25 to 2026-11-27: 6 by visitors and 1 by bots on the archive links of 2 days');
    expect(report.notes).toContain('new clicks 2026-11-25 to 2026-11-27: 0 by visitors and 0 by bots on the archive links of 0 days');
    const old = await run(fake({ legacy: { free: [t1] }, new: { free: [t1], archiveClicks: null } }).fetchFn);
    expect(old.differences).toEqual(['new clicks 2026-11-25 to 2026-11-27: "archives" is missing in "data" (ADR-065)']);
  });

  it("EXT-05: an archive's short link /s/a/<date> may send on to that day's archive page, not to the list or a login", async () => {
    const short = archive('2026-11-26', [[KNOWN, 74]], { public_url: 'https://example.test/s/a/2026-11-26' });
    const open = (legacy: string, fresh: string) =>
      run(fake({ legacy: { free: [t1], archive: short }, new: { free: [t1], archive: short } }, {
        ...pagesOk,
        'http://legacy-site.test/s/a/2026-11-26': moved(legacy),
        'http://new-site.test/s/a/2026-11-26': moved(fresh),
        'http://legacy-site.test/archive/%D8%A3%D8%B1%D8%B4%D9%8A%D9%81': html('<h1>الأرشيف</h1>'),
        'http://new-site.test/ar/archive/2026/11/26': html('<h1>الأرشيف</h1>'),
        'http://new-site.test/ar/archive/2026/11/25': html('<h1>الأرشيف</h1>'),
        'http://legacy-site.test/archive': html('<h1>كل الأرشيف</h1>'),
        'http://new-site.test/login': html('<h1>دخول</h1>'),
      }).fetchFn);
    const good = await open('/archive/%D8%A3%D8%B1%D8%B4%D9%8A%D9%81', '/ar/archive/2026/11/26');
    expect(good).toMatchObject({ ok: true, differences: [] });
    expect(good.notes).toContain("legacy archive 2026-11-26: its link http://legacy-site.test/s/a/2026-11-26 opens the day's archive page http://legacy-site.test/archive/%D8%A3%D8%B1%D8%B4%D9%8A%D9%81");
    expect(good.notes).toContain("new archive 2026-11-26: its link http://new-site.test/s/a/2026-11-26 opens the day's archive page http://new-site.test/ar/archive/2026/11/26");
    const bad = await open('/archive', '/login');
    expect(bad.differences).toEqual([
      'legacy archive 2026-11-26: its link http://legacy-site.test/s/a/2026-11-26 is sent on to http://legacy-site.test/archive',
      'new archive 2026-11-26: its link http://new-site.test/s/a/2026-11-26 is sent on to http://new-site.test/login',
    ]);
    const otherDay = await open('/archive/%D8%A3%D8%B1%D8%B4%D9%8A%D9%81', '/ar/archive/2026/11/25');
    expect(otherDay.differences).toEqual(['new archive 2026-11-26: its link http://new-site.test/s/a/2026-11-26 is sent on to http://new-site.test/ar/archive/2026/11/25']);
  });

  it("EXT-05, RV71-01: a short archive link answered without being sent on, or sent to a year's page, fails", async () => {
    const short = archive('2026-11-26', [[KNOWN, 74]], { public_url: 'https://example.test/s/a/2026-11-26' });
    const report = await run(fake({ legacy: { free: [t1], archive: short }, new: { free: [t1], archive: short } }, {
      ...pagesOk,
      'http://legacy-site.test/s/a/2026-11-26': html('<h1>Not found</h1>'),
      'http://new-site.test/s/a/2026-11-26': moved('/ar/archive/2026'),
      'http://new-site.test/ar/archive/2026': html('<h1>الأرشيف</h1>'),
    }).fetchFn);
    expect(report.differences).toEqual([
      "legacy archive 2026-11-26: its link http://legacy-site.test/s/a/2026-11-26 is not sent on to the day's archive page",
      'new archive 2026-11-26: its link http://new-site.test/s/a/2026-11-26 is sent on to http://new-site.test/ar/archive/2026',
    ]);
  });

  it('EXT-06: a tender both systems answer with different sectors is a difference; a former name or the ADR-011 moves are not', async () => {
    const report = await run(
      fake({
        legacy: { free: [t1], clicks: [row(11, KNOWN), row(12, 'التشييد و البناء'), row(13, BOOKS), row(14, null), row(15, KNOWN), row(15, KNOWN, { platform: 'telegram' })] },
        new: { free: [t1], clicks: [row(11, 'كتب وأدوات مكتبية'), row(12, KNOWN), row(13, COMPUTERS), row(14, COMPUTERS), row(15, null), row(15, null, { platform: 'telegram' })] },
      }).fetchFn,
    );
    expect(report.differences).toEqual([
      `clicks 2026-11-25 to 2026-11-27: tender 11's "sector" is "${KNOWN}" on legacy and "كتب وأدوات مكتبية" on new`,
      `clicks 2026-11-25 to 2026-11-27: tender 15's "sector" is "${KNOWN}" on legacy and null on new`,
    ]);
    expect(report.allowed.filter((a) => a.startsWith('clicks'))).toHaveLength(2);
  });

  it('EXT-06: a system that refuses the clicks or breaks their contract, or an unknown sector, fails the check', async () => {
    const refused = await run(fake({ legacy: { free: [t1], clicks: 404 }, new: { free: [t1] } }).fetchFn);
    expect(refused.differences).toEqual([expect.stringMatching(/^legacy clicks 2026-11-25 to 2026-11-27: /)]);
    const broken = await run(fake({ legacy: { free: [t1] }, new: { free: [t1], clicks: [row(12, KNOWN), row(11, KNOWN)] } }).fetchFn);
    expect(broken.differences).toEqual([expect.stringMatching(/^new clicks 2026-11-25 to 2026-11-27: .*out of order/)]);
    const odd = await run(fake({ legacy: { free: [t1], clicks: [row(11, 'قطاع جديد')] }, new: { free: [t1] } }).fetchFn);
    expect(odd.differences).toEqual([expect.stringMatching(/^legacy clicks 2026-11-25 to 2026-11-27: sector "قطاع جديد" is not one the program knows/)]);
  });
});

describe('SRC-03 the command', () => {
  const cli = (args: string[], env: Record<string, string>) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      execFile(process.execPath, ['src/tenders/site/contract-check-cli.ts', ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) =>
        resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: stdout + stderr }),
      );
    });

  /** Both systems and their pages on one local server, under /legacy, /new and /legacy-site, /new-site */
  async function serve() {
    const today = inCairo(new Date()).day;
    const offset = new Intl.DateTimeFormat('en', { timeZone: 'Africa/Cairo', timeZoneName: 'longOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')!.value.slice(3);
    const seen: string[] = [];
    const server = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      const u = new URL(req.url!, 'http://x');
      const [, part] = u.pathname.split('/');
      if (part === 'legacy-site' || part === 'new-site') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<h1>مناقصة الأمر</h1>');
      }
      const system = part as 'legacy' | 'new';
      const c = inCairo(new Date());
      const m = { system, generated_at: `${c.day}T${String(c.hour).padStart(2, '0')}:${String(c.minute).padStart(2, '0')}:00${offset || '+02:00'}` };
      res.setHeader('content-type', 'application/json');
      if (u.pathname.endsWith('/clicks')) {
        return res.end(JSON.stringify({ data: { from: u.searchParams.get('from'), to: u.searchParams.get('to'), tenders: [], archives: [] }, meta: m }));
      }
      if (u.pathname.endsWith('/tenders')) {
        const free = u.searchParams.get('access') === 'free';
        const t = tender({ id: 21, sector: KNOWN, title: 'مناقصة الأمر', published_on: addDays(today, -1), deadline: addDays(today, 20), public_url: 'https://tenderegypt.test/s/21' });
        return res.end(JSON.stringify({ data: free ? [t] : [], meta: m }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const env = {
      CHECK_LEGACY_URL: `${base}/legacy`,
      CHECK_NEW_URL: `${base}/new`,
      CHECK_LEGACY_SECRET: 'cli-legacy-key',
      CHECK_NEW_SECRET: 'cli-new-key',
      CHECK_LEGACY_SITE_URL: `${base}/legacy-site`,
      CHECK_NEW_SITE_URL: `${base}/new-site`,
    };
    return { today, seen, env, close: () => new Promise((resolve) => server.close(resolve)) };
  }

  it('asks since two days back and yesterday\'s archive by default, and exits 0 when the systems answer the same', async () => {
    const site = await serve();
    try {
      const { code, out } = await cli([], site.env);
      expect(out).toContain('The two systems answer the same.');
      expect(code).toBe(0);
      const since = addDays(site.today, -2);
      expect(site.seen).toContain(`GET /legacy/api/social/tenders?since=${since}&access=free&limit=200`);
      expect(site.seen).toContain(`GET /new/api/social/archive?date=${addDays(site.today, -1)}`);
      expect(site.seen.every((line) => line.startsWith('GET '))).toBe(true);
    } finally {
      await site.close();
    }
  }, 30_000);

  it('exits 1 when something is left unchecked or differs', async () => {
    const site = await serve();
    try {
      const { code, out } = await cli(['--since', addDays(site.today, -2)], { ...site.env, CHECK_LEGACY_SITE_URL: '', CHECK_NEW_SITE_URL: '' });
      expect(out).toContain('Not checked (1):');
      expect(code).toBe(1);
    } finally {
      await site.close();
    }
  }, 30_000);

  it('exits 2 on an impossible day or missing settings, without asking anything (RV15-07)', async () => {
    const site = await serve();
    try {
      for (const day of ['2026-02-30', '2025-02-29', '2026-11-31']) {
        const { code, out } = await cli(['--date', day], site.env);
        expect(code, day).toBe(2);
        expect(out).toContain(`"${day}" is not a YYYY-MM-DD date`);
      }
      const missing = await cli([], { CHECK_LEGACY_URL: '', CHECK_NEW_URL: '', CHECK_LEGACY_SECRET: '', CHECK_NEW_SECRET: '', SOCIAL_API_SECRET: '' });
      expect(missing.code).toBe(2);
      expect(missing.out).toContain('CHECK_LEGACY_URL is required');
      expect(site.seen).toEqual([]);
    } finally {
      await site.close();
    }
  }, 30_000);
});
