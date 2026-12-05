import { type ArchiveAnswer, type ClicksAnswer, ContractError, readArchiveAnswer, readClicksAnswer, readTendersAnswer, type TendersAnswer } from './contract.ts';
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

interface SiteRequest {
  /** `SITE_API_URL`, without a trailing slash */
  baseUrl: string;
  secret: string;
  timeoutMs: number;
  fetchFn: FetchFn;
  /** Aborts the request when the program stops */
  signal?: AbortSignal;
}

export interface TendersRequest extends SiteRequest {
  access: Tender['access'];
  since: string;
  /** Today in Cairo, for the contract's date checks */
  today: string;
  limit: number;
}

export interface ArchiveRequest extends SiteRequest {
  /** The archive's day, YYYY-MM-DD */
  date: string;
}

export interface ClicksRequest extends SiteRequest {
  /** The first and the last Cairo day, YYYY-MM-DD, both included */
  from: string;
  to: string;
}

/**
 * Asks `GET /api/social/tenders` (docs/specs/api-contract.md) and returns the answer once it meets the contract.
 * Throws SiteError when there is no usable answer, ContractError when the answer breaks the contract.
 * The secret goes only in the Authorization header, never in a message.
 */
export async function getTenders(request: TendersRequest): Promise<TendersAnswer> {
  const { access, since, today, limit } = request;
  const body = await ask(request, `/api/social/tenders?${new URLSearchParams({ since, access, limit: String(limit) })}`, false);
  return readTendersAnswer(body, { access, since, today, limit });
}

/** Asks `GET /api/social/archive` for a day; null when that day's archive does not exist yet (404). */
export async function getArchive(request: ArchiveRequest): Promise<ArchiveAnswer | null> {
  const body = await ask(request, `/api/social/archive?${new URLSearchParams({ date: request.date })}`, true);
  return body === NOT_FOUND ? null : readArchiveAnswer(body, request.date);
}

/** Asks `GET /api/social/clicks` for the clicks recorded from `from` to `to` (EXT-06, ADR-063). */
export async function getClicks(request: ClicksRequest): Promise<ClicksAnswer> {
  const { from, to } = request;
  const body = await ask(request, `/api/social/clicks?${new URLSearchParams({ from, to })}`, false);
  return readClicksAnswer(body, { from, to });
}

const NOT_FOUND = Symbol('not found');

/** The answer's JSON body; NOT_FOUND for a 404 when `notFoundIsAnswer`. */
async function ask(request: SiteRequest, path: string, notFoundIsAnswer: boolean): Promise<unknown> {
  const { baseUrl, secret, timeoutMs, fetchFn, signal } = request;
  const timeout = AbortSignal.timeout(timeoutMs);
  const noAnswer = (err: unknown) => {
    const what = timeout.aborted ? `no answer within ${timeoutMs / 1000} seconds` : `no answer: ${describe(err)}`;
    return new SiteError(`The site gave ${what}`, true);
  };

  let response: Response;
  try {
    response = await fetchFn(`${baseUrl}${path}`, {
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
  if (response.status === 404 && notFoundIsAnswer) {
    response.body?.cancel().catch(() => {});
    return NOT_FOUND;
  }
  if (response.status === 429 || response.status >= 500) throw refused(new SiteError(`The site answered ${response.status}`, true));
  if (!response.ok) throw refused(new SiteError(`The site answered ${response.status}`, false));

  let text: string;
  try {
    text = await response.text();
  } catch (err) {
    throw noAnswer(err);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw notJson(response, text, secret);
  }
}

/** How much of an answer that is not JSON the error shows */
const SHOWN = 200;

/**
 * Says what came instead of JSON (FIX-05): the status, the content type and the answer's first characters, with its
 * tags, scripts, styles, links and runs of spaces removed, so an HTML error page reads as its text. The secret never
 * shows, wherever the answer repeats it, and neither does a URL with its query (RV43-01, RV43-02).
 */
function notJson(response: Response, text: string, secret: string): ContractError {
  const hide = (value: string) => (secret ? value.split(secret).join('[the secret]') : value);
  const type = hide(response.headers.get('content-type') ?? 'no content type');
  let shown = hide(text)
    // A script or style ends at its closing tag, spaces allowed, or at the end of an answer cut short (RV43-03)
    .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[a link]')
    .replace(/\s+/g, ' ')
    .trim();
  if (shown.length > SHOWN) shown = `${shown.slice(0, SHOWN)}…`;
  return new ContractError([`the answer is not JSON (${response.status}, ${type}): ${shown ? `"${shown}"` : 'empty'}`]);
}

function describe(err: unknown): string {
  const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
  return (err instanceof Error ? err.message : String(err)) + cause;
}
