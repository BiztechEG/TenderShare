import { readFileSync } from 'node:fs';
import path from 'node:path';
import { answered, createGraph, form, goOn, step, type Graph, type GraphAnswer } from './graph.ts';
import { checkCaptionFits, NothingPublished, type Publisher, type StillGo } from './publisher.ts';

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
 * A story (EXT-01, ADR-051) goes in two steps: its story image to the page as an unpublished photo, then that photo
 * to `/{page-id}/photo_stories`, the step that makes it public. Both photos carry the post's alt text (CNT-14, ADR-053).
 */
export function createFacebookPublisher({ pageId, ...options }: FacebookPublisherOptions): Publisher {
  const graph = createGraph(options, 'فيسبوك');

  return {
    async publish({ post, target }, stillGo) {
      if (target.format === 'story') return publishStory(graph, pageId, post.storyImage, post.altText, stillGo);
      const caption = post.captions.facebook ?? '';
      checkCaptionFits('facebook', caption, true);
      const answer = await uploadPhoto(graph, pageId, post.image, { message: caption, published: true, altText: post.altText });
      if (answer.ok) {
        const id = answer.body?.post_id ?? answer.body?.id;
        if (typeof id === 'string' && /^[\d_]+$/.test(id)) return `https://www.facebook.com/${id}`;
        throw new Error(`فيسبوك رد بنجاح من غير رقم البوست (${answer.status}): ${answer.text.slice(0, 200)}`);
      }
      throw graph.refused(answer) ?? graph.failed(answer);
    },
    // Only a page post, by the link its publish gave: a story's link is deleted by hand (APR-15, ADR-082).
    async remove({ link, format }) {
      const id = format === 'feed' ? /^https:\/\/www\.facebook\.com\/(\d+(?:_\d+)?)$/.exec(link)?.[1] : undefined;
      if (!id) return false;
      await graph.remove(id);
      return true;
    },
  };
}

/** The page's story: nothing is public before `photo_stories`, so a failure before it is NothingPublished */
async function publishStory(graph: Graph, pageId: string, image: string | null, altText: string | null, stillGo: StillGo | undefined): Promise<string> {
  if (!image) throw new NothingPublished('البوست ده مالوش صورة ستوري');
  const photoId = await step('ما اتنشرش على ستوري فيسبوك', async () => {
    const photo = answered(graph, await uploadPhoto(graph, pageId, image, { published: false, altText }));
    const id = photo.body?.id;
    if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error(`فيسبوك رفع الصورة من غير رقم: ${photo.text.slice(0, 200)}`);
    return id;
  });

  goOn(stillGo);

  // The step that makes the story public: only Meta's refusal shows nothing went out (ADR-016).
  const answer = await graph.request(`${pageId}/photo_stories`, form({ photo_id: photoId }));
  if (!answer.ok) throw graph.refused(answer) ?? graph.failed(answer);
  const postId = answer.body?.post_id;
  if (answer.body?.success !== true || typeof postId !== 'string' || !/^[\d_]+$/.test(postId)) {
    throw new Error(`فيسبوك رد على الستوري من غير رقمها (${answer.status}): ${answer.text.slice(0, 200)}`);
  }
  return storyLink(graph, pageId, postId);
}

/** The story's link from the page's stories; it is out already, so when it cannot be read the post ID stands in */
async function storyLink(graph: Graph, pageId: string, postId: string): Promise<string> {
  try {
    const answer = await graph.request(`${pageId}/stories?fields=post_id,media_id,url`);
    const stories = answer.ok ? ((answer.body?.data as { post_id?: unknown; media_id?: unknown; url?: unknown }[] | undefined) ?? []) : [];
    const link = stories.find((s) => s.post_id === postId || s.media_id === postId)?.url;
    if (typeof link === 'string' && link.startsWith('https://')) return link;
  } catch {
    // Read below.
  }
  return `https://www.facebook.com/${postId}`;
}

/**
 * Uploads the image file to the page's photos as one multipart request (`source`), published with its caption
 * (PUB-02) or unpublished for Instagram (PUB-03, ADR-006), with its alt text when it has one (`alt_text_custom`, CNT-14).
 * Throws NothingPublished for no image or one that cannot be read.
 */
export async function uploadPhoto(
  graph: Graph,
  pageId: string,
  image: string,
  fields: { message?: string; published: boolean; altText?: string | null },
): Promise<GraphAnswer> {
  if (!image) throw new NothingPublished('فيسبوك محتاج صورة، والبوست ده من غير صورة');
  let bytes: Buffer;
  try {
    bytes = readFileSync(image);
  } catch {
    throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${image}`);
  }
  const data = new FormData();
  data.append('source', new Blob([new Uint8Array(bytes)], { type: IMAGE_TYPES[path.extname(image).toLowerCase()] ?? 'application/octet-stream' }), path.basename(image));
  if (fields.message !== undefined) data.append('message', fields.message);
  data.append('published', String(fields.published));
  if (fields.altText) data.append('alt_text_custom', fields.altText);
  return graph.request(`${pageId}/photos`, data);
}
