import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NothingPublished, notSentCode, type Publisher } from './publisher.ts';

/** The Graph API version used when FACEBOOK_GRAPH_VERSION is not set (ADR-034) */
export const FACEBOOK_GRAPH_VERSION = 'v26.0';
/** How long a photo's upload may take before its answer counts as lost */
const TIMEOUT_MS = 120_000;
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
/** Graph API error codes of a page token that no longer works (expired, revoked, or a password change) */
const TOKEN_CODES = new Set([102, 190]);

export interface FacebookPublisherOptions {
  /** The page's ID, digits */
  pageId: string;
  /** A long-lived page token with pages_manage_posts; a secret, never logged */
  token: string;
  /** The Graph API version, `v26.0` */
  version: string;
  /** The tests answer for Meta here */
  fetch?: typeof fetch;
}

/**
 * The Facebook page's publisher (PUB-02, ADR-015, ADR-034): at the post's time its image goes to `/{page-id}/photos`
 * as a published photo with its Facebook caption; nothing is scheduled inside Facebook. Gives back the post's link.
 */
export function createFacebookPublisher({ pageId, token, version, fetch: send = fetch }: FacebookPublisherOptions): Publisher {
  const hide = (text: string) => text.split(token).join('<token>');
  const url = `https://graph.facebook.com/${version}/${pageId}/photos`;

  return {
    async publish({ post }) {
      if (!post.image) throw new NothingPublished('فيسبوك محتاج صورة، والبوست ده من غير صورة');
      let image: Buffer;
      try {
        image = readFileSync(post.image);
      } catch {
        throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${post.image}`);
      }
      const form = new FormData();
      form.append('source', new Blob([new Uint8Array(image)], { type: IMAGE_TYPES[path.extname(post.image).toLowerCase()] ?? 'application/octet-stream' }), path.basename(post.image));
      form.append('message', post.captions.facebook ?? '');
      form.append('published', 'true');
      // In the body, never in the address: an address can end up in a log.
      form.append('access_token', token);

      let response: Response;
      try {
        response = await send(url, { method: 'POST', body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (err) {
        const code = notSentCode(err);
        if (code) throw new NothingPublished(`فيسبوك مش بيرد (${code})`);
        // A timeout or a lost answer: it may have gone out (ADR-016).
        throw new Error(hide(`فيسبوك ما ردش: ${err instanceof Error ? err.message : String(err)}`));
      }
      // Meta answered, so whatever cuts the body off now, it may have gone out (RV31-01). Hidden before it is cut short,
      // so no part of the token is left (RV31-04).
      let text: string;
      try {
        text = hide(await response.text());
      } catch (err) {
        throw new Error(hide(`فيسبوك رد ${response.status} والرد اتقطع، ويمكن يكون اتنشر: ${err instanceof Error ? err.message : String(err)}`));
      }

      const answer = parse(text);
      if (response.ok) {
        const id = answer?.post_id ?? answer?.id;
        if (typeof id === 'string' && /^[\d_]+$/.test(id)) return `https://www.facebook.com/${id}`;
        throw new Error(`فيسبوك رد بنجاح من غير رقم البوست (${response.status}): ${text.slice(0, 200)}`);
      }
      // A 4xx with Meta's error: the request was refused, nothing was published (ADR-016). A 5xx may have gone out.
      const error = answer?.error;
      if (response.status < 500 && error && typeof error === 'object') {
        const { message, code } = error as { message?: unknown; code?: unknown };
        const said = typeof message === 'string' ? message : `code ${String(code)}`;
        if (typeof code === 'number' && TOKEN_CODES.has(code)) {
          throw new NothingPublished(`توكن صفحة فيسبوك مش شغال (انتهى أو اتلغى): اعمل واحد جديد وحطه في FACEBOOK_PAGE_TOKEN (${said})`);
        }
        throw new NothingPublished(`فيسبوك رفض: ${said}`);
      }
      throw new Error(`فيسبوك رد بخطأ ${response.status}، ويمكن يكون اتنشر: ${text.slice(0, 200)}`);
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
