import { describe, expect, it } from 'vitest';
import { selectTenders, type SelectionRules } from '../src/tenders/content/select.ts';
import { paidTender, tender } from './fixtures/tenders.ts';

const TODAY = '2026-11-26';
const rules = (over: Partial<SelectionRules> = {}): SelectionRules => ({
  today: TODAY,
  postedIds: new Set(),
  postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 },
  digestSize: 5,
  skippedTypes: ['استدراك', 'نتيجة'],
  ...over,
});
const ids = (list: { id: number }[]) => list.map((t) => t.id);
const postIds = (tenders: Parameters<typeof selectTenders>[0], over?: Partial<SelectionRules>) =>
  selectTenders(tenders, rules(over)).posts.map((p) => p.tender.id);
const digestIds = (tenders: Parameters<typeof selectTenders>[0], over?: Partial<SelectionRules>) =>
  ids(selectTenders(tenders, rules(over)).digest);
const egp = (amount: number) => ({ amount, currency: 'ج.م' });

describe('CNT-01 which tenders are candidates', () => {
  it('takes tenders published today or in the two days before, never later or earlier', () => {
    const list = [
      tender({ id: 1, published_on: '2026-11-26' }),
      tender({ id: 2, published_on: '2026-11-24' }),
      tender({ id: 3, published_on: '2026-11-23' }),
      tender({ id: 4, published_on: '2026-11-27' }),
    ];
    expect(postIds(list).sort()).toEqual([1, 2]);
  });

  it('needs a deadline at least 5 days away', () => {
    const list = [tender({ id: 1, deadline: '2026-12-01' }), tender({ id: 2, deadline: '2026-11-30' })];
    expect(postIds(list)).toEqual([1]);
  });

  it('never takes a tender already posted', () => {
    expect(postIds([tender({ id: 1 }), tender({ id: 2 })], { postedIds: new Set([1]) })).toEqual([2]);
  });

  it('takes free tenders only (paid teasers are CNT-07)', () => {
    expect(postIds([tender({ id: 1, access: 'paid' }), tender({ id: 2 })])).toEqual([2]);
  });

  it('skips the tender types that are not an open call, whatever their spacing; a tender with no type stays', () => {
    const list = [
      tender({ id: 1, type: 'استدراك' }),
      tender({ id: 2, type: ' نتيجة ' }),
      tender({ id: 3, type: null }),
      tender({ id: 4, type: 'ممارسة عامة' }),
    ];
    expect(postIds(list).sort()).toEqual([3, 4]);
    expect(digestIds(list, { skippedTypes: [] }).sort()).toEqual([1, 2, 3, 4]);
  });

  it('counts a tender listed twice once', () => {
    expect(postIds([tender({ id: 1 }), tender({ id: 1 })])).toEqual([1]);
  });
});

describe('CNT-01 order and sectors', () => {
  it('puts the highest deposit first, none last, then a known entity, then the newest', () => {
    const list = [
      tender({ id: 1, sector: 'a', deposit: null }),
      tender({ id: 2, sector: 'b', deposit: egp(5000) }),
      tender({ id: 3, sector: 'c', deposit: egp(90000) }),
      tender({ id: 4, sector: 'd', deposit: null, entity: null }),
      tender({ id: 5, sector: 'e', deposit: null, published_on: '2026-11-24' }),
    ];
    expect(digestIds(list)).toEqual([3, 2, 1, 5, 4]);
  });

  it('does not repeat a sector while another is available', () => {
    const list = [
      tender({ id: 1, sector: 'المقاولات', deposit: egp(900) }),
      tender({ id: 2, sector: 'المقاولات', deposit: egp(800) }),
      tender({ id: 3, sector: 'المقاولات', deposit: egp(700) }),
      tender({ id: 4, sector: 'المزادات', deposit: egp(100) }),
      tender({ id: 5, sector: 'إدارة المرافق', deposit: egp(50) }),
    ];
    expect(postIds(list)).toEqual([1, 4, 5]);
    // The digest needs five: every sector is used once before one is used again.
    expect(digestIds(list)).toEqual([1, 4, 5, 2, 3]);
  });

  it("CNT-12, RV53-02: a sector's former and corrected names are one sector", () => {
    const list = [
      tender({ id: 1, sector: 'التشييد والبناء', deposit: egp(900) }),
      tender({ id: 2, sector: 'التشييد و البناء', deposit: egp(800) }),
      tender({ id: 3, sector: 'كتب وأدوات مكتبية', deposit: egp(100) }),
      tender({ id: 4, sector: 'كتب و ادوات مكتبية', deposit: egp(50) }),
    ];
    expect(postIds(list)).toEqual([1, 3, 2]);
    expect(digestIds(list)).toEqual([1, 3, 2, 4]);
  });

  it('never puts one sector twice in a row when another is left (RV9-01)', () => {
    const list = [
      tender({ id: 1, sector: 'أ', deposit: egp(900) }),
      tender({ id: 2, sector: 'ب', deposit: egp(800) }),
      tender({ id: 3, sector: 'ب', deposit: egp(700) }),
      tender({ id: 4, sector: 'أ', deposit: egp(600) }),
    ];
    expect(postIds(list)).toEqual([1, 2, 4]);
    expect(digestIds(list)).toEqual([1, 2, 4, 3]);
  });

  it('repeats a sector when no other is left, and treats tenders with no sector as one sector', () => {
    const one = [tender({ id: 1, sector: 'المقاولات' }), tender({ id: 2, sector: 'المقاولات' }), tender({ id: 3, sector: 'المقاولات' })];
    expect(postIds(one).sort()).toEqual([1, 2, 3]);

    const none = [
      tender({ id: 1, sector: null, deposit: egp(900) }),
      tender({ id: 2, sector: null, deposit: egp(800) }),
      tender({ id: 3, sector: 'المزادات', deposit: egp(100) }),
    ];
    expect(postIds(none)).toEqual([1, 3, 2]);
  });
});

describe('CNT-01 ranking edges', () => {
  it('compares deposits by amount, whatever the currency', () => {
    const list = [
      tender({ id: 1, sector: 'a', deposit: { amount: 100000, currency: 'USD' } }),
      tender({ id: 2, sector: 'b', deposit: egp(200000) }),
    ];
    expect(digestIds(list)).toEqual([2, 1]);
  });

  it('puts a deposit of 0 above no deposit', () => {
    const list = [tender({ id: 1, sector: 'a', deposit: null }), tender({ id: 2, sector: 'b', deposit: egp(0) })];
    expect(digestIds(list)).toEqual([2, 1]);
  });

  it('breaks a full tie by the higher ID, whatever the input order', () => {
    const list = [3, 1, 2].map((id) => tender({ id, sector: `s${id}`, deposit: egp(500) }));
    expect(digestIds(list)).toEqual([3, 2, 1]);
    expect(digestIds([...list].reverse())).toEqual([3, 2, 1]);
  });
});

describe('CNT-01 counts per platform', () => {
  const five = [1, 2, 3, 4, 5].map((id) => tender({ id, sector: `s${id}`, deposit: egp(1000 - id) }));
  const none = { telegram: 0, facebook: 0, instagram: 0, linkedin: 0, whatsapp: 0 };

  it('gives each platform its count of the best posts', () => {
    const { posts } = selectTenders(five, rules());
    expect(posts.map((p) => [p.tender.id, p.platforms])).toEqual([
      [1, ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp']],
      [2, ['telegram', 'facebook', 'instagram']],
      [3, ['telegram', 'facebook', 'instagram']],
    ]);
  });

  it('follows the settings, and a platform set to 0 gets nothing', () => {
    const { posts } = selectTenders(five, rules({ postsPerDay: { telegram: 4, facebook: 2, instagram: 0, linkedin: 1, whatsapp: 0 } }));
    expect(posts.map((p) => [p.tender.id, p.platforms])).toEqual([
      [1, ['telegram', 'facebook', 'linkedin']],
      [2, ['telegram', 'facebook']],
      [3, ['telegram']],
      [4, ['telegram']],
    ]);
  });

  it('gives a platform more posts than the digest size when its count is higher', () => {
    const twelve = Array.from({ length: 12 }, (_, i) => tender({ id: i + 1, sector: `s${i}`, deposit: egp(1000 - i) }));
    const selection = selectTenders(twelve, rules({ postsPerDay: { ...none, telegram: 10 }, digestSize: 3 }));
    expect(selection.posts.map((p) => p.tender.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(selection.posts.every((p) => p.platforms.join() === 'telegram')).toBe(true);
    expect(ids(selection.digest)).toEqual([1, 2, 3]);
  });

  it('makes no single post when every count is 0, and still fills the digest', () => {
    const selection = selectTenders(five, rules({ postsPerDay: none }));
    expect(selection.posts).toEqual([]);
    expect(ids(selection.digest)).toEqual([1, 2, 3, 4, 5]);
  });

  it('lists the digest size in the 09:00 Telegram digest', () => {
    expect(digestIds(five)).toEqual([1, 2, 3, 4, 5]);
    expect(digestIds(five, { digestSize: 3 })).toEqual([1, 2, 3]);
  });
});

describe('CNT-06 a day with fewer candidates than the counts', () => {
  it('posts fewer and never reaches back past the window', () => {
    const list = [tender({ id: 1 }), tender({ id: 2 }), tender({ id: 3, published_on: '2026-11-23' })];
    const selection = selectTenders(list, rules());
    expect(ids(selection.posts.map((p) => p.tender)).sort()).toEqual([1, 2]);
    expect(ids(selection.digest).sort()).toEqual([1, 2]);
  });

  it('gives nothing when there is no candidate', () => {
    expect(selectTenders([], rules())).toEqual({ posts: [], digest: [] });
  });
});

describe('CNT-07 paid tenders', () => {
  it("takes only paid tenders when asked, in the order given (the site's), never ranked by deposit", () => {
    const list = [paidTender({ id: 3 }), tender({ id: 9, deposit: egp(90000) }), paidTender({ id: 1 }), paidTender({ id: 2 })];
    expect(postIds(list, { access: 'paid', postsPerDay: { telegram: 3, facebook: 0, instagram: 0, linkedin: 0, whatsapp: 0 } })).toEqual([3, 1, 2]);
    // Free by default: the paid ones are never taken.
    expect(postIds(list)).toEqual([9]);
  });

  it("keeps CNT-01's rules for paid tenders: window, deadline, never posted, skipped types, mixed sectors", () => {
    const list = [
      paidTender({ id: 1, sector: 'أ' }),
      paidTender({ id: 2, sector: 'أ' }),
      paidTender({ id: 3, sector: 'ب' }),
      paidTender({ id: 4, deadline: '2026-11-30' }),
      paidTender({ id: 5, published_on: '2026-11-23' }),
      paidTender({ id: 6, type: 'نتيجة' }),
      paidTender({ id: 7 }),
    ];
    expect(postIds(list, { access: 'paid', postedIds: new Set([7]) })).toEqual([1, 3, 2]);
  });
});

describe('CNT-07 review batch 21', () => {
  it('counts the sectors of the posts chosen before, in order, in the mix (RV21-03)', () => {
    const before = [tender({ id: 1, sector: 'أ' }), tender({ id: 2, sector: 'ب' })];
    const list = [paidTender({ id: 10, sector: 'ب' }), paidTender({ id: 11, sector: 'أ' }), paidTender({ id: 12, sector: 'ج' })];
    expect(postIds(list, { access: 'paid', after: before })).toEqual([12, 10, 11]);
  });
});
