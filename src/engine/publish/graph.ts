import { NothingPublished, notSentCode } from './publisher.ts';

/** The Graph API version used when FACEBOOK_GRAPH_VERSION is not set (ADR-034) */
export const FACEBOOK_GRAPH_VERSION = 'v26.0';
/** How long a request may take before its answer counts as lost */
const TIMEOUT_MS = 120_000;
/** Graph API error codes of a page token that no longer works (expired, revoked, or a password change) */
const TOKEN_CODES = new Set([102, 190]);

export interface GraphOptions {
  /** A long-lived page token; a secret, never logged */
  token: string;
  /** The Graph API version, `v26.0` */
  version: string;
  /** The tests answer for Meta here */
  fetch?: typeof fetch | undefined;
}

/** Meta's answer: its status, its body as JSON when it is, and its text, the token cut out */
export interface GraphAnswer {
  ok: boolean;
  status: number;
  body: Record<string, unknown> | null;
  text: string;
}

export type Graph = ReturnType<typeof createGraph>;

/**
 * Meta's Graph API with one page token (ADR-034, ADR-035). The token goes in a POST's body and in a GET's
 * Authorization header, never in the address, which can end up in a log; it is cut out of every answer and message.
 * `name` is the platform's name in the messages ("فيسبوك").
 */
export function createGraph({ token, version, fetch: send = fetch }: GraphOptions, name: string) {
  const hide = (text: string) => text.split(token).join('<token>');

  return {
    hide,
    /**
     * Sends one request: a POST with `form`, else a GET. Throws NothingPublished when it never reached Meta, and a
     * plain error when the answer was lost (a timeout, a body cut off): either may have gone out (ADR-016, RV31-01).
     */
    async request(pathAndQuery: string, form?: FormData): Promise<GraphAnswer> {
      const url = `https://graph.facebook.com/${version}/${pathAndQuery}`;
      const init: RequestInit = { signal: AbortSignal.timeout(TIMEOUT_MS) };
      if (form) {
        form.append('access_token', token);
        init.method = 'POST';
        init.body = form;
      } else {
        init.method = 'GET';
        init.headers = { Authorization: `Bearer ${token}` };
      }
      let response: Response;
      try {
        response = await send(url, init);
      } catch (err) {
        const code = notSentCode(err);
        if (code) throw new NothingPublished(`${name} مش بيرد (${code})`);
        throw new Error(hide(`${name} ما ردش: ${err instanceof Error ? err.message : String(err)}`));
      }
      // Hidden before anything cuts it short, so no part of the token is left (RV31-04).
      let text: string;
      try {
        text = hide(await response.text());
      } catch (err) {
        throw new Error(hide(`${name} رد ${response.status} والرد اتقطع، ويمكن يكون اتنشر: ${err instanceof Error ? err.message : String(err)}`));
      }
      return { ok: response.ok, status: response.status, body: parse(text), text };
    },
    /** A 4xx with Meta's error: the request was refused, nothing was done (ADR-016). Null for any other answer */
    refused(answer: GraphAnswer): NothingPublished | null {
      const error = answer.body?.error;
      if (answer.ok || answer.status >= 500 || !error || typeof error !== 'object') return null;
      const { message, code } = error as { message?: unknown; code?: unknown };
      // Hidden again: JSON escapes in the text (\u0045 for E) hid the token from the first pass (RV32-02).
      const said = hide(typeof message === 'string' ? message : `code ${String(code)}`);
      if (typeof code === 'number' && TOKEN_CODES.has(code)) {
        return new NothingPublished(`توكن صفحة فيسبوك مش شغال (انتهى أو اتلغى): اعمل واحد جديد وحطه في FACEBOOK_PAGE_TOKEN (${said})`);
      }
      return new NothingPublished(`${name} رفض: ${said}`);
    },
    /** Any other failed answer: a 5xx, or one without Meta's error; it may have gone out */
    failed(answer: GraphAnswer): Error {
      return new Error(`${name} رد بخطأ ${answer.status}، ويمكن يكون اتنشر: ${answer.text.slice(0, 200)}`);
    },
  };
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
