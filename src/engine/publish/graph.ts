import { KillSwitchOn, NothingPublished, notSentCode, type StillGo, TooLate } from './publisher.ts';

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
     * Sends one request: a POST with `form`, a DELETE when asked (ENG-02), else a GET. Throws NothingPublished when it
     * never reached Meta, and a plain error when the answer was lost (a timeout, a body cut off): either may have gone
     * out (ADR-016, RV31-01).
     */
    async request(pathAndQuery: string, form?: FormData | 'DELETE'): Promise<GraphAnswer> {
      const url = `https://graph.facebook.com/${version}/${pathAndQuery}`;
      const init: RequestInit = { signal: AbortSignal.timeout(TIMEOUT_MS) };
      if (form instanceof FormData) {
        form.append('access_token', token);
        init.method = 'POST';
        init.body = form;
      } else {
        init.method = form ?? 'GET';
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
      const { message, code, error_subcode: subcode } = error as { message?: unknown; code?: unknown; error_subcode?: unknown };
      // Hidden again: JSON escapes in the text (\u0045 for E) hid the token from the first pass (RV32-02). The subcode
      // tells Meta's refusals of one code apart (FIX-19).
      const sub = typeof subcode === 'number' ? ` (subcode ${subcode})` : '';
      const said = hide(typeof message === 'string' ? message : `code ${String(code)}`) + sub;
      if (typeof code === 'number' && TOKEN_CODES.has(code)) {
        return new NothingPublished(`توكن صفحة فيسبوك مش شغال (انتهى أو اتلغى): اعمل واحد جديد وحطه في FACEBOOK_PAGE_TOKEN (${said})`);
      }
      return new NothingPublished(`${name} رفض: ${said}`);
    },
    /** Any other failed answer: a 5xx, or one without Meta's error; it may have gone out */
    failed(answer: GraphAnswer): Error {
      return new Error(`${name} رد بخطأ ${answer.status}، ويمكن يكون اتنشر: ${answer.text.slice(0, 200)}`);
    },
    /** A failed answer to a request that publishes nothing (a read, a delete): Meta's refusal, or the error as it came */
    error(answer: GraphAnswer): Error {
      return this.refused(answer) ?? new Error(`${name} رد بخطأ ${answer.status}: ${answer.text.slice(0, 200)}`);
    },
    /** Deletes one published object (APR-15, ADR-082); throws, in Arabic, when Meta refused or did not answer */
    async remove(id: string): Promise<void> {
      const answer = await this.request(id, 'DELETE');
      if (!answer.ok || answer.body?.success === false) throw this.error(answer);
    },
  };
}

/** Runs the steps before publishing; any failure there published nothing */
export async function step<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof NothingPublished) throw err;
    throw new NothingPublished(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The answer when it is a success; Meta's refusal or the failure otherwise */
export function answered(graph: Graph, answer: GraphAnswer): GraphAnswer {
  if (!answer.ok) throw graph.refused(answer) ?? graph.failed(answer);
  return answer;
}

/**
 * Right before the step that makes the post public: the kill switch may have gone on, or the platform been switched
 * off, while it was got ready (RV32-01), or the post's time run out (RV58-02). A database error here sent nothing.
 */
export function goOn(stillGo: StillGo | undefined): void {
  let go: boolean | 'late';
  try {
    go = stillGo ? stillGo() : true;
  } catch (err) {
    throw new NothingPublished(`ماقدرتش أتأكد من مفتاح الإيقاف قبل النشر: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (go === 'late') throw new TooLate();
  if (!go) throw new KillSwitchOn();
}

export function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
}

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
