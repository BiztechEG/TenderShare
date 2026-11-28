import { uploadPhoto } from './facebook.ts';
import { createGraph, type Graph, type GraphAnswer } from './graph.ts';
import { KillSwitchOn, NothingPublished, type Publisher } from './publisher.ts';

/** Instagram's limits on a caption */
export const INSTAGRAM_CAPTION_LIMIT = 2200;
export const INSTAGRAM_HASHTAG_LIMIT = 30;
/** The waits before each look at whether Instagram has the image ready: at once, then after 2, 5 and 10 seconds */
export const STATUS_WAITS_MS: readonly number[] = [0, 2_000, 5_000, 10_000];

export interface InstagramPublisherOptions {
  /** The Instagram business account's ID, digits */
  accountId: string;
  /** The Facebook page it is linked to, which holds the image (ADR-006) */
  pageId: string;
  /** The page's long-lived token, with instagram_basic and instagram_content_publish too; a secret, never logged */
  token: string;
  /** The Graph API version, `v26.0` */
  version: string;
  /** The tests answer for Meta here */
  fetch?: typeof fetch;
  /** The waits before each status look; STATUS_WAITS_MS by default */
  statusWaits?: readonly number[];
}

/**
 * The Instagram business account's publisher (PUB-03, ADR-006, ADR-035), at the post's time:
 * 1. asks Meta how many posts the account has left for the last 24 hours;
 * 2. uploads the image to the page as an unpublished photo and reads its image URL;
 * 3. makes a media container with that URL and the Instagram caption, and waits for it to be ready;
 * 4. publishes the container, then reads the post's link.
 * Nothing is public before step 4, so a failure in steps 1 to 3 is NothingPublished, whatever it was.
 */
export function createInstagramPublisher({ accountId, pageId, statusWaits = STATUS_WAITS_MS, ...options }: InstagramPublisherOptions): Publisher {
  const graph = createGraph(options, 'إنستجرام');

  return {
    async publish({ post }, stillGo) {
      const caption = post.captions.instagram ?? '';
      if (caption.length > INSTAGRAM_CAPTION_LIMIT) throw new NothingPublished(`الكابشن ${caption.length} حرف، وإنستجرام بياخد ${INSTAGRAM_CAPTION_LIMIT} بس: قصّره`);
      const hashtags = caption.match(/#[^\s#]+/g)?.length ?? 0;
      if (hashtags > INSTAGRAM_HASHTAG_LIMIT) throw new NothingPublished(`الكابشن فيه ${hashtags} هاشتاج، وإنستجرام بياخد ${INSTAGRAM_HASHTAG_LIMIT} بس`);

      const container = await step('ما اتنشرش على إنستجرام', async () => {
        await checkLimit(graph, accountId);
        const imageUrl = await photoUrl(graph, pageId, post.image);
        const made = answered(graph, await graph.request(`${accountId}/media`, form({ image_url: imageUrl, caption })));
        const id = made.body?.id;
        if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error(`إنستجرام عمل الـ container من غير رقم: ${made.text.slice(0, 200)}`);
        await ready(graph, id, statusWaits);
        return id;
      });

      // The kill switch may have gone on while the image was got ready (RV32-01). A database error here sent nothing.
      let go: boolean;
      try {
        go = stillGo ? stillGo() : true;
      } catch (err) {
        throw new NothingPublished(`ماقدرتش أتأكد من مفتاح الإيقاف قبل النشر: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!go) throw new KillSwitchOn();

      // The step that makes the post public: only Meta's refusal shows nothing went out (ADR-016).
      const published = await graph.request(`${accountId}/media_publish`, form({ creation_id: container }));
      if (!published.ok) throw graph.refused(published) ?? graph.failed(published);
      const mediaId = published.body?.id;
      if (typeof mediaId !== 'string' || !/^\d+$/.test(mediaId)) throw new Error(`إنستجرام رد بنجاح من غير رقم البوست (${published.status}): ${published.text.slice(0, 200)}`);
      return permalink(graph, mediaId);
    },
  };
}

/** Runs the steps before publishing; any failure there published nothing */
async function step<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof NothingPublished) throw err;
    throw new NothingPublished(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The answer when it is a success; Meta's refusal or the failure otherwise */
function answered(graph: Graph, answer: GraphAnswer): GraphAnswer {
  if (!answer.ok) throw graph.refused(answer) ?? graph.failed(answer);
  return answer;
}

/** Refuses when the account has used its posts for the last 24 hours; an answer of another shape lets Meta decide */
async function checkLimit(graph: Graph, accountId: string): Promise<void> {
  const answer = answered(graph, await graph.request(`${accountId}/content_publishing_limit?fields=config,quota_usage`));
  const data = (answer.body?.data as { quota_usage?: unknown; config?: { quota_total?: unknown } }[] | undefined)?.[0];
  const used = data?.quota_usage;
  const total = data?.config?.quota_total;
  if (typeof used === 'number' && typeof total === 'number' && used >= total) {
    throw new NothingPublished(`إنستجرام وصل حده: ${used} من ${total} بوست في آخر 24 ساعة`);
  }
}

/** Uploads the image as an unpublished photo of the page and gives back its largest image URL (ADR-006) */
async function photoUrl(graph: Graph, pageId: string, image: string): Promise<string> {
  const photo = answered(graph, await uploadPhoto(graph, pageId, image, { published: false }));
  const id = photo.body?.id;
  if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error(`فيسبوك رفع الصورة من غير رقم: ${photo.text.slice(0, 200)}`);
  const read = answered(graph, await graph.request(`${id}?fields=images`));
  const images = (read.body?.images as { source?: unknown; width?: unknown }[] | undefined) ?? [];
  const best = images
    .filter((i): i is { source: string; width: number } => typeof i.source === 'string' && i.source.startsWith('https://') && typeof i.width === 'number')
    .sort((a, b) => b.width - a.width)[0];
  if (!best) throw new Error(`فيسبوك ما اداش لينك للصورة: ${read.text.slice(0, 200)}`);
  return best.source;
}

/** Waits until Instagram has fetched the image into the container; refuses when it cannot */
async function ready(graph: Graph, containerId: string, waits: readonly number[]): Promise<void> {
  let status = 'IN_PROGRESS';
  for (const wait of waits) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const answer = answered(graph, await graph.request(`${containerId}?fields=status_code`));
    status = String(answer.body?.status_code ?? '');
    if (status === 'FINISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') throw new NothingPublished(`إنستجرام ماقدرش يجهز الصورة (${status})`);
  }
  throw new NothingPublished(`إنستجرام لسه بيجهز الصورة (${status})`);
}

/** The post's link; it is out already, so when the link cannot be read the media ID stands in (ADR-035) */
async function permalink(graph: Graph, mediaId: string): Promise<string> {
  try {
    const answer = await graph.request(`${mediaId}?fields=permalink`);
    const link = answer.ok ? answer.body?.permalink : undefined;
    if (typeof link === 'string' && link.startsWith('https://')) return link;
  } catch {
    // Read below.
  }
  return `https://www.instagram.com/?media=${mediaId}`;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
}
