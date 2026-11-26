import type { Tender } from '../../src/tenders/site/tender.ts';

/** A synthetic free tender shaped like the API contract (docs/specs/api-contract.md), a candidate on 2026-11-26. */
export function tender(over: Partial<Tender> & { id: number }): Tender {
  return {
    title: `مناقصة تجريبية ${over.id}`,
    details: 'نص تجريبي',
    type: 'مناقصة عامة',
    category: 'فئة تجريبية',
    sector: 'قطاع تجريبي',
    entity: 'جهة تجريبية',
    city: 'القاهرة',
    deposit: null,
    document_price: null,
    published_on: '2026-11-25',
    deadline: '2026-12-15',
    public_url: `https://example.test/s/${over.id}`,
    access: 'free',
    ...over,
  };
}
