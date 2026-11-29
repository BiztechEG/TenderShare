import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createGraph, type Graph, type GraphAnswer } from './graph.ts';
import { checkCaptionFits, NothingPublished, type Publisher } from './publisher.ts';

export { FACEBOOK_GRAPH_VERSION } from './graph.ts';

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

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
export function createFacebookPublisher({ pageId, ...options }: FacebookPublisherOptions): Publisher {
  const graph = createGraph(options, 'فيسبوك');

  return {
    async publish({ post }) {
      const caption = post.captions.facebook ?? '';
      checkCaptionFits('facebook', caption, true);
      const answer = await uploadPhoto(graph, pageId, post.image, { message: caption, published: true });
      if (answer.ok) {
        const id = answer.body?.post_id ?? answer.body?.id;
        if (typeof id === 'string' && /^[\d_]+$/.test(id)) return `https://www.facebook.com/${id}`;
        throw new Error(`فيسبوك رد بنجاح من غير رقم البوست (${answer.status}): ${answer.text.slice(0, 200)}`);
      }
      throw graph.refused(answer) ?? graph.failed(answer);
    },
  };
}

/**
 * Uploads the image file to the page's photos as one multipart request (`source`), published with its caption
 * (PUB-02) or unpublished for Instagram (PUB-03, ADR-006). Throws NothingPublished for no image or one that cannot be read.
 */
export async function uploadPhoto(graph: Graph, pageId: string, image: string, fields: { message?: string; published: boolean }): Promise<GraphAnswer> {
  if (!image) throw new NothingPublished('فيسبوك محتاج صورة، والبوست ده من غير صورة');
  let bytes: Buffer;
  try {
    bytes = readFileSync(image);
  } catch {
    throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${image}`);
  }
  const form = new FormData();
  form.append('source', new Blob([new Uint8Array(bytes)], { type: IMAGE_TYPES[path.extname(image).toLowerCase()] ?? 'application/octet-stream' }), path.basename(image));
  if (fields.message !== undefined) form.append('message', fields.message);
  form.append('published', String(fields.published));
  return graph.request(`${pageId}/photos`, form);
}
