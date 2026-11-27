import { describe, expect, it } from 'vitest';
import { type AnswerRules, ContractError, PAID_HIDDEN, readTendersAnswer } from '../src/tenders/site/contract.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';

const RULES: AnswerRules = { access: 'free', since: '2026-11-25', today: '2026-11-27', limit: 200 };
const META = { system: 'legacy', generated_at: '2026-11-27T07:00:02+02:00' };
const answer = (data: unknown[], meta: unknown = META) => ({ data, meta });
/** Every problem found: a whole refusal's, or each left-out tender's as `<tender>: <problem>`; [] when all is kept */
function problems(body: unknown, rules: AnswerRules = RULES): string[] {
  try {
    return readTendersAnswer(body, rules).leftOut.flatMap((t) => t.problems.map((p) => `${t.at}: ${p}`));
  } catch (err) {
    if (err instanceof ContractError) return err.problems;
    throw err;
  }
}
/** Whether the whole answer is refused, not only some tenders left out */
function refused(body: unknown, rules: AnswerRules = RULES): boolean {
  try {
    readTendersAnswer(body, rules);
    return false;
  } catch (err) {
    if (err instanceof ContractError) return true;
    throw err;
  }
}
const withField = (key: string, value: unknown) => answer([{ ...tender({ id: 7 }), [key]: value }]);

describe('SRC-04 the answer as the contract gives it', () => {
  it("accepts the contract's example and returns its tenders", () => {
    const example: Tender = {
      id: 184233,
      title: 'توريد أجهزة حاسب آلي ومستلزماتها',
      details: 'نص الإعلان كامل بدون HTML',
      type: 'مناقصة عامة',
      category: 'أجهزة كمبيوتر',
      sector: 'تكنولوجيا المعلومات',
      entity: 'الهيئة العامة للتأمين الصحي',
      city: 'القاهرة',
      deposit: { amount: 50000, currency: 'ج.م' },
      document_price: { amount: 500, currency: 'ج.م' },
      published_on: '2026-11-26',
      deadline: '2026-12-10',
      public_url: 'https://tenderegypt.com/s/184233',
      access: 'free',
    };
    expect(readTendersAnswer(answer([example]), RULES).tenders).toEqual([example]);
  });

  it('accepts null for every value the contract allows to be unknown, an empty list, and the new system', () => {
    const unknown = tender({ id: 7, details: null, type: null, category: null, sector: null, entity: null, city: null });
    expect(problems(answer([unknown]))).toEqual([]);
    expect(problems(answer([], { system: 'new', generated_at: '2026-07-01T07:00:00+03:00' }))).toEqual([]);
  });

  it('accepts any one-line currency mark, and an answer of exactly the limit, newest first with equal days', () => {
    expect(problems(withField('deposit', { amount: 100, currency: '$' }))).toEqual([]);
    expect(problems(withField('document_price', { amount: 100, currency: '€' }))).toEqual([]);
    const two = [tender({ id: 1, published_on: '2026-11-27' }), tender({ id: 2, published_on: '2026-11-27' }), tender({ id: 3 })];
    expect(problems(answer(two), { ...RULES, limit: 3 })).toEqual([]);
  });

  it('accepts the day edges: published on `since` or today, a deadline of today', () => {
    expect(problems(answer([tender({ id: 2, published_on: '2026-11-27', deadline: '2026-11-27' }), tender({ id: 1, published_on: '2026-11-25' })]))).toEqual([]);
  });
});

describe('SRC-04 a malformed answer is refused, with what is wrong', () => {
  it('refuses an answer that is not an object with a "data" list and a "meta"', () => {
    expect(problems(null)).toEqual(['the answer is not a JSON object']);
    expect(problems([])).toEqual(['the answer is not a JSON object']);
    expect(problems({ data: {}, meta: META })).toEqual(['"data" is not a list']);
    expect(problems({ data: [] })).toEqual(['"meta" is missing in the answer', '"meta" is not an object']);
  });

  it('refuses a key the contract does not have at the top of the answer or in "meta"', () => {
    expect(problems({ ...answer([]), links: {} })).toEqual(['"links" is not in the contract in the answer']);
    expect(problems(answer([], { ...META, total: 3 }))).toEqual(['"total" is not in the contract in "meta"']);
  });

  it('refuses more tenders than the limit asked for, and a free answer that is not newest first', () => {
    expect(problems(answer([tender({ id: 1 }), tender({ id: 2 })]), { ...RULES, limit: 1 })).toEqual(['"data" has 2 tenders, more than the limit of 1']);
    const oldFirst = [tender({ id: 1, published_on: '2026-11-25' }), tender({ id: 2, published_on: '2026-11-26' })];
    expect(problems(answer(oldFirst))).toEqual(['the tenders are not newest first: tender 2 (2026-11-26) comes after tender 1 (2026-11-25)']);
    // A paid answer is ordered by the deposit, which the site does not send.
    const paid = oldFirst.map((t) => ({ ...t, access: 'paid', details: null, entity: null, deposit: null, document_price: null }));
    expect(problems(answer(paid), { ...RULES, access: 'paid' })).toEqual([]);
  });

  it('refuses a "meta" with another system or a time not in Cairo', () => {
    expect(problems(answer([], { ...META, system: 'staging' }))).toEqual(['"meta.system" is "staging", not "legacy" or "new"']);
    const notCairo = ['2026-11-27T05:00:02Z', '2026-11-31T07:00:00+02:00', '2026-11-27T99:00:00+02:00', '2026-11-27T07:00:00-02:00', '2026-07-01T07:00:00+02:00', '2026-11-27T07:00:00+03:00'];
    for (const generated_at of notCairo) {
      expect(problems(answer([], { ...META, generated_at }))).toEqual(['"meta.generated_at" is not an ISO 8601 time in Cairo']);
    }
    expect(problems(answer([], { ...META, generated_at: '2026-07-01T07:00:00.250+03:00' }))).toEqual([]);
  });

  it('quotes a long value from the answer only by its length, so a problem never repeats it', () => {
    const long = 'x'.repeat(40);
    expect(problems(withField('access', long))).toEqual(['tender 7: "access" is a value of 42 characters, not "free"']);
    expect(problems(answer([], { ...META, system: long }))).toEqual(['"meta.system" is a value of 42 characters, not "legacy" or "new"']);
    expect(problems(withField(long, 1))).toEqual(['tender 7: a value of 42 characters is not in the contract']);
  });

  it('refuses a missing key and a key the contract does not have', () => {
    const { city: _city, ...noCity } = tender({ id: 7 });
    expect(problems(answer([noCity]))).toEqual(['tender 7: "city" is missing']);
    expect(problems(withField('phone', '0100'))).toEqual(['tender 7: "phone" is not in the contract']);
  });

  it('refuses a wrong id, a title without letters, and "" for an unknown text', () => {
    expect(problems(answer([{ ...tender({ id: 7 }), id: 0 }]))).toContain('tender at place 1: "id" is not a whole number above 0');
    expect(problems(answer([{ ...tender({ id: 7 }), id: '7' }]))).toContain('tender at place 1: "id" is not a whole number above 0');
    expect(problems(withField('title', ' '))).toEqual(['tender 7: "title" is not a text with letters']);
    expect(problems(withField('sector', ''))).toEqual(['tender 7: "sector" is neither null nor a text with letters']);
    expect(problems(withField('city', ' القاهرة'))).toEqual(['tender 7: "city" is neither null nor a text with letters']);
    expect(problems(withField('entity', 5))).toEqual(['tender 7: "entity" is neither null nor a text with letters']);
  });

  it('refuses repeated spaces or a line break in a one-line field, and HTML in "details"', () => {
    expect(problems(withField('title', 'توريد  أجهزة'))).toEqual(['tender 7: "title" has repeated spaces or a line break']);
    expect(problems(withField('entity', 'الهيئة\nالعامة'))).toEqual(['tender 7: "entity" has repeated spaces or a line break']);
    expect(problems(withField('city', 'الجيزة\tأكتوبر'))).toEqual(['tender 7: "city" has repeated spaces or a line break']);
    expect(problems(withField('details', 'سطر أول\nسطر تاني'))).toEqual([]);
    for (const details of ['<b>نص</b>', 'نص<br/>تاني', 'نص&nbsp;تاني', 'نص &#160; تاني']) {
      expect(problems(withField('details', details))).toEqual(['tender 7: "details" has HTML']);
    }
    expect(problems(withField('details', 'التأمين < 5% من القيمة'))).toEqual([]);
  });

  it('refuses an amount of 0 (the contract sends null), a text amount, a missing currency or an extra key', () => {
    const bad = [{ amount: 0, currency: 'ج.م' }, { amount: '500', currency: 'ج.م' }, { amount: 500 }, { amount: 500, currency: 'ج.م', note: 'x' }, 500];
    for (const deposit of bad) {
      expect(problems(withField('deposit', deposit))).toEqual(['tender 7: "deposit" is neither null nor {amount above 0, currency}']);
    }
    expect(problems(withField('document_price', { amount: Number.NaN, currency: 'ج.م' }))).toHaveLength(1);
  });

  it('refuses a date not written YYYY-MM-DD, or not a real day', () => {
    for (const date of ['2026-11-26T00:00:00', '26-11-2026', '2026-2-3', '2026-02-30', null]) {
      expect(problems(withField('published_on', date))).toEqual(['tender 7: "published_on" is not a YYYY-MM-DD date']);
    }
    expect(problems(withField('deadline', '2026-13-01'))).toEqual(['tender 7: "deadline" is not a YYYY-MM-DD date']);
  });

  it('refuses a tender published before `since` or after today, and a deadline that has passed', () => {
    expect(problems(withField('published_on', '2026-11-24'))).toEqual(['tender 7: "published_on" 2026-11-24 is not from 2026-11-25 to 2026-11-27']);
    expect(problems(withField('published_on', '2026-11-28'))).toEqual(['tender 7: "published_on" 2026-11-28 is not from 2026-11-25 to 2026-11-27']);
    expect(problems(withField('deadline', '2026-11-26'))).toEqual(['tender 7: "deadline" 2026-11-26 has passed']);
  });

  it('refuses a link that is not http(s), and a paid tender in a free answer', () => {
    const bad = ['tenderegypt.com/s/7', 'javascript:alert(1)', 'https://tenderegypt.com/s/999', 'https://tenderegypt.com/tenders/7', 'https://tenderegypt.com/s/17', 'https://tenderegypt.com/xs/7', 'https://tenderegypt.com/s/7?ref=x'];
    for (const url of bad) {
      expect(problems(withField('public_url', url))).toEqual(['tender 7: "public_url" is not an http(s) address ending in /s/7']);
    }
    expect(problems(withField('public_url', 'http://short.example/s/7'))).toEqual([]);
    expect(problems(withField('access', 'paid'))).toEqual(['tender 7: "access" is "paid", not "free"']);
  });

  it('refuses a paid answer that carries a hidden field (ADR-007)', () => {
    const paid = { ...RULES, access: 'paid' as const };
    const teaser = tender({ id: 7, access: 'paid', details: null, entity: null, deposit: null, document_price: null });
    expect(problems(answer([teaser]), paid)).toEqual([]);
    const values = { details: 'نص', entity: 'جهة', deposit: { amount: 9, currency: 'ج.م' }, document_price: { amount: 9, currency: 'ج.م' } };
    expect(PAID_HIDDEN).toEqual(['details', 'entity', 'deposit', 'document_price']);
    for (const key of PAID_HIDDEN) {
      expect(problems(answer([{ ...teaser, [key]: values[key] }]), paid)).toEqual([`tender 7: "${key}" must be null for a paid tender`]);
    }
  });

  it('refuses a tender listed twice, and an item that is not an object', () => {
    expect(problems(answer([tender({ id: 7 }), tender({ id: 7 })]))).toEqual(['tender 7 is listed twice']);
    expect(problems(answer(['x']))).toEqual(['tender at place 1: it is not an object']);
  });

  it('lists at most 20 problems when it refuses the whole answer', () => {
    const many = Array.from({ length: 30 }, (_, i) => tender({ id: i + 1, access: 'paid' }));
    const found = problems(answer(many));
    expect(found).toHaveLength(20);
    expect(found[0]).toBe('tender 1: "access" is "paid", not "free"');
    expect(() => readTendersAnswer(answer(many), RULES)).toThrow(/^The site's answer breaks the contract: tender 1: /);
  });
});

describe('SRC-08 a tender with its own problem is left out, the rest kept (ADR-020)', () => {
  it('keeps the good tenders in order and lists each left out with all its problems', () => {
    const good = [tender({ id: 3, published_on: '2026-11-27' }), tender({ id: 1 })];
    const bad = { ...tender({ id: 2, published_on: '2026-11-26' }), title: 'توريد  أجهزة', details: '<p>نص</p>' };
    const result = readTendersAnswer(answer([good[0], bad, 'x', good[1]]), RULES);
    expect(result.tenders).toEqual(good);
    expect(result.leftOut).toEqual([
      { at: 'tender 2', problems: ['"title" has repeated spaces or a line break', '"details" has HTML'] },
      { at: 'tender at place 3', problems: ['it is not an object'] },
    ]);
  });

  it('leaves out, and does not refuse the answer for, any problem of one tender', () => {
    const own: [string, unknown][] = [['phone', '0100'], ['id', 0], ['title', ' '], ['deposit', { amount: 0, currency: 'ج.م' }], ['published_on', '2026-11-24'], ['deadline', '2026-11-26'], ['public_url', 'https://tenderegypt.com/s/999']];
    for (const [key, value] of own) {
      const body = answer([tender({ id: 1 }), { ...tender({ id: 7 }), [key]: value }]);
      expect(refused(body), key).toBe(false);
      expect(readTendersAnswer(body, RULES).tenders.map((t) => t.id), key).toEqual([1]);
    }
    const { city: _city, ...noCity } = tender({ id: 7 });
    expect(readTendersAnswer(answer([noCity]), RULES)).toMatchObject({ tenders: [], leftOut: [{ at: 'tender 7', problems: ['"city" is missing'] }] });
  });

  it("still refuses the whole answer for a break of its shape", () => {
    const two = [tender({ id: 1, published_on: '2026-11-25' }), tender({ id: 2, published_on: '2026-11-26' })];
    expect(refused({ ...answer([tender({ id: 1 })]), links: {} })).toBe(true);
    expect(refused(answer([tender({ id: 1 })], { ...META, system: 'staging' }))).toBe(true);
    expect(refused(answer([tender({ id: 1 }), tender({ id: 2 })]), { ...RULES, limit: 1 })).toBe(true);
    expect(refused(answer(two))).toBe(true);
    expect(refused(answer([tender({ id: 1 }), tender({ id: 1 })]))).toBe(true);
  });

  it('still sees a left-out tender when it checks the shape: listed twice, out of order, over the limit', () => {
    const bad = { ...tender({ id: 1 }), title: '' };
    expect(refused(answer([tender({ id: 1 }), bad]))).toBe(true);
    expect(refused(answer([tender({ id: 2, published_on: '2026-11-25' }), { ...tender({ id: 1, published_on: '2026-11-27' }), title: '' }]))).toBe(true);
    expect(refused(answer([tender({ id: 2 }), bad]), { ...RULES, limit: 1 })).toBe(true);
  });

  it("leaves out a paid tender missing a hidden field, since nothing hidden was sent", () => {
    const paid = { ...RULES, access: 'paid' as const };
    const teaser = (id: number) => tender({ id, access: 'paid', details: null, entity: null, deposit: null, document_price: null });
    for (const key of PAID_HIDDEN) {
      const { [key]: _gone, ...missing } = teaser(8);
      const result = readTendersAnswer(answer([teaser(7), missing]), paid);
      expect(result.tenders.map((t) => t.id), key).toEqual([7]);
      expect(result.leftOut, key).toEqual([{ at: 'tender 8', problems: [`"${key}" is missing`] }]);
    }
  });

  it('still refuses the whole answer for a sign of a leak, even with one tender', () => {
    expect(refused(answer([tender({ id: 1 }), tender({ id: 2, access: 'paid' })]))).toBe(true);
    const paid = { ...RULES, access: 'paid' as const };
    const teaser = tender({ id: 7, access: 'paid', details: null, entity: null, deposit: null, document_price: null });
    for (const key of PAID_HIDDEN) {
      expect(refused(answer([teaser, { ...teaser, id: 8, public_url: 'https://example.test/s/8', [key]: key === 'deposit' || key === 'document_price' ? { amount: 9, currency: 'ج.م' } : 'نص' }]), paid), key).toBe(true);
    }
  });
});
