/** A tender as `GET /api/social/tenders` returns it (docs/specs/api-contract.md). Unknown values are null. */
export interface Tender {
  id: number;
  title: string;
  details: string | null;
  type: string | null;
  category: string | null;
  sector: string | null;
  entity: string | null;
  city: string | null;
  deposit: Money | null;
  document_price: Money | null;
  /** YYYY-MM-DD, Cairo */
  published_on: string;
  /** YYYY-MM-DD, Cairo */
  deadline: string;
  public_url: string;
  access: 'free' | 'paid';
}

export interface Money {
  amount: number;
  currency: string;
}
