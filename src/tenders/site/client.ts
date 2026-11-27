import { ContractError, readTendersAnswer, type TendersAnswer } from './contract.ts';
import type { Tender } from './tender.ts';

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** The site could not be asked, or refused; `retry` says whether trying again later can help. */
export class SiteError extends Error {
  readonly retry: boolean;

  constructor(message: string, retry: boolean) {
    super(message);
    this.name = 'SiteError';
    this.retry = retry;
  }
}

export interface TendersRequest {
  /** `SITE_API_URL`, without a trailing slash */
  baseUrl: string;
  secret: string;
  access: Tender['access'];
  since: string;
  /** Today in Cairo, for the contract's date checks */
  today: string;
  limit: number;
  timeoutMs: number;
  fetchFn: FetchFn;
  /** Aborts the request when the program stops */
  signal?: AbortSignal;
}

/**
 * Asks `GET /api/social/tenders` (docs/specs/api-contract.md) and returns the answer once it meets the contract.
 * Throws SiteError when there is no usable answer, ContractError when the answer breaks the contract.
 * The secret goes only in the Authorization header, never in a message.
 */
export async function getTenders(request: TendersRequest): Promise<TendersAnswer> {
  const { baseUrl, secret, access, since, today, limit, timeoutMs, fetchFn, signal } = request;
  const url = `${baseUrl}/api/social/tenders?${new URLSearchParams({ since, access, limit: String(limit) })}`;
  const timeout = AbortSignal.timeout(timeoutMs);
  const noAnswer = (err: unknown) => {
    const what = timeout.aborted ? `no answer within ${timeoutMs / 1000} seconds` : `no answer: ${describe(err)}`;
    return new SiteError(`The site gave ${what}`, true);
  };

  let response: Response;
  try {
    response = await fetchFn(url, {
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (err) {
    throw noAnswer(err);
  }

  // The status decides before the body is read: a refusal stays a refusal even if its body never arrives.
  const refused = (error: SiteError) => {
    response.body?.cancel().catch(() => {});
    return error;
  };
  if (response.status === 401) throw refused(new SiteError('The site refused the secret (401): check SOCIAL_API_SECRET on both sides', false));
  if (response.status === 429 || response.status >= 500) throw refused(new SiteError(`The site answered ${response.status}`, true));
  if (!response.ok) throw refused(new SiteError(`The site answered ${response.status}`, false));

  let text: string;
  try {
    text = await response.text();
  } catch (err) {
    throw noAnswer(err);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ContractError(['the answer is not JSON']);
  }
  return readTendersAnswer(body, { access, since, today, limit });
}

function describe(err: unknown): string {
  const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
  return (err instanceof Error ? err.message : String(err)) + cause;
}
