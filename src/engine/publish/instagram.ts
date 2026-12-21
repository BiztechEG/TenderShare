import { uploadPhoto } from './facebook.ts';
import { answered, createGraph, form, goOn, step, type Graph } from './graph.ts';
import { checkCaptionFits, NothingPublished, type Publisher } from './publisher.ts';

/** The waits before each look at whether Instagram has the image ready: at once, then after 2, 5 and 10 seconds */
export const STATUS_WAITS_MS: readonly number[] = [0, 2_000, 5_000, 10_000];
/** The waits before each look for a post whose media_publish Meta refused: after 5, 15, 30 and 60 seconds (FIX-20) */
export const LOOK_WAITS_MS: readonly number[] = [5_000, 15_000, 30_000, 60_000];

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
  /** The waits before each look for a refused post on the account; LOOK_WAITS_MS by default */
  lookWaits?: readonly number[];
}

/**
 * The Instagram business account's publisher (PUB-03, ADR-006, ADR-035), at the post's time:
 * 1. asks Meta how many posts the account has left for the last 24 hours;
 * 2. uploads the image to the page as an unpublished photo and reads its image URL;
 * 3. makes a media container with that URL and the Instagram caption, and waits for it to be ready;
 * 4. publishes the container, then reads the post's link.
 * Nothing is public before step 4, so a failure in steps 1 to 3 is NothingPublished, whatever it was. A story (EXT-01,
 * ADR-051) takes the same steps with the post's story image and a `STORIES` container, without a caption. A post's
 * container carries its alt text (`alt_text`, CNT-14); a story's cannot.
 */
export function createInstagramPublisher({ accountId, pageId, statusWaits = STATUS_WAITS_MS, lookWaits = LOOK_WAITS_MS, ...options }: InstagramPublisherOptions): Publisher {
  const graph = createGraph(options, 'إنستجرام');
  // The media this publisher made public itself, or saved an earlier refusal as: never taken for a refused one's
  // (RV103-02, RV109-01).
  const mine = new Set<string>();

  return {
    async publish({ post, target }, stillGo) {
      const story = target.format === 'story';
      const caption = post.captions.instagram ?? '';
      if (!story) checkCaptionFits('instagram', caption, true);
      const image = story ? (post.storyImage ?? '') : post.image;
      if (story && !image) throw new NothingPublished('البوست ده مالوش صورة ستوري');

      const container = await step(story ? 'ما اتنشرش على ستوري إنستجرام' : 'ما اتنشرش على إنستجرام', async () => {
        await checkLimit(graph, accountId);
        const imageUrl = await photoUrl(graph, pageId, image);
        // A post's container takes its alt text; a story's takes none (CNT-14, ADR-053).
        const fields: Record<string, string> = story
          ? { image_url: imageUrl, media_type: 'STORIES' }
          : { image_url: imageUrl, caption, ...(post.altText ? { alt_text: post.altText } : {}) };
        const made = answered(graph, await graph.request(`${accountId}/media`, form(fields)));
        const id = made.body?.id;
        if (typeof id !== 'string' || !/^\d+$/.test(id)) throw new Error(`إنستجرام عمل الـ container من غير رقم: ${made.text.slice(0, 200)}`);
        await ready(graph, id, statusWaits);
        return id;
      });

      goOn(stillGo);

      // The step that makes the post public. Even Meta's refusal here does not show that nothing went out (FIX-19,
      // FIX-20, ADR-087): it is never sent again.
      const sentAt = Date.now();
      const published = await graph.request(`${accountId}/media_publish`, form({ creation_id: container }));
      if (!published.ok) {
        const refusal = graph.refused(published);
        if (!refusal) throw graph.failed(published);
        return afterRefusal(graph, { accountId, container, story, caption, sentAt, refusal, lookWaits, mine });
      }
      const mediaId = published.body?.id;
      if (typeof mediaId !== 'string' || !/^\d+$/.test(mediaId)) throw new Error(`إنستجرام رد بنجاح من غير رقم البوست (${published.status}): ${published.text.slice(0, 200)}`);
      mine.add(mediaId);
      return permalink(graph, mediaId);
    },
    // The media ID from the link its publish gave, or from the account's latest posts or stories (APR-15, ADR-082).
    async remove({ link, format }) {
      const id = /^https:\/\/www\.instagram\.com\/\?media=(\d+)$/.exec(link)?.[1] ?? (await mediaOf(graph, accountId, link, format === 'story'));
      if (!id) return false;
      await graph.remove(id);
      return true;
    },
  };
}

/**
 * After Meta refused media_publish. On 2026-12-11 Meta answered "Application request limit reached (subcode 2207051)"
 * to posts 49, 50 and 52, three times each, and published the post each time; right after the refusal the container
 * did not show PUBLISHED yet (FIX-19, FIX-20). So the refusal is never sent again: the account's latest posts are read a
 * few times, and the account's only post with the caption (a story: its only story) since the attempt is the post;
 * one this publisher made public itself, a story of another post sent at the same time, is left out (RV103-02), and so
 * is one an earlier refusal was saved as (RV109-01).
 * Not found by the last look, the target is `unknown` (a plain error): the admin looks at the account (ADR-087).
 */
async function afterRefusal(
  graph: Graph,
  {
    accountId,
    container,
    story,
    caption,
    sentAt,
    refusal,
    lookWaits,
    mine,
  }: { accountId: string; container: string; story: boolean; caption: string; sentAt: number; refusal: NothingPublished; lookWaits: readonly number[]; mine: Set<string> },
): Promise<string> {
  // A minute's slack for a clock behind Meta's.
  const since = sentAt - 60_000;
  let found: { id?: unknown; permalink?: unknown }[] = [];
  for (const wait of lookWaits) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    let latest: { id?: unknown; permalink?: unknown; caption?: unknown; timestamp?: unknown }[] = [];
    try {
      const answer = await graph.request(`${accountId}/${story ? 'stories' : 'media'}?fields=id,permalink,caption,timestamp&limit=10`);
      if (answer.ok) latest = (answer.body?.data as typeof latest | undefined) ?? [];
    } catch {
      // Looked at again after the next wait.
    }
    found = latest.filter(
      (m) => typeof m.timestamp === 'string' && Date.parse(m.timestamp) >= since && (story || sameCaption(m.caption, caption)) && !(typeof m.id === 'string' && mine.has(m.id)),
    );
    // Only one candidate is taken as it: two leave the link to the admin (RV102-01).
    if (found.length > 1) break;
    const link = found[0]?.permalink;
    if (typeof link === 'string' && link.startsWith('https://')) {
      // Taken as this post's, it is never another refused post's (RV109-01).
      if (typeof found[0]?.id === 'string') mine.add(found[0].id);
      return link;
    }
  }
  const why = found.length > 1 ? 'لقيت أكتر من بوست ممكن يكون هو' : 'مالقيتش البوست في آخر بوستات الحساب';
  throw new Error(`${refusal.message}، بس يمكن يكون اتنشر (container ${container}): ${why}. شوف الحساب: لو اتنشر علّمه منشور من البورد، ولو لأ اديله ميعاد جديد`);
}

/**
 * Whether the account's caption is the one sent: Instagram gives it back with `\r\n` where `\n` was sent (posts 84 to
 * 99, FIX-22), so line breaks and the spaces at the ends are made the same first.
 */
function sameCaption(theirs: unknown, sent: string): boolean {
  const plain = (text: string) => text.replace(/\r\n?/g, '\n').trim();
  return typeof theirs === 'string' && plain(theirs) === plain(sent);
}

/** The ID of the account's post or story with this link, among its latest 50; undefined when none has it */
async function mediaOf(graph: Graph, accountId: string, link: string, story: boolean): Promise<string | undefined> {
  const answer = await graph.request(`${accountId}/${story ? 'stories' : 'media'}?fields=id,permalink&limit=50`);
  if (!answer.ok) throw graph.error(answer);
  const media = (answer.body?.data as { id?: unknown; permalink?: unknown }[] | undefined) ?? [];
  const id = media.find((m) => m.permalink === link)?.id;
  return typeof id === 'string' && /^\d+$/.test(id) ? id : undefined;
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
