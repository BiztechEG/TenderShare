import type { Logger } from '../logger.ts';
import type { Post, Target } from '../posts/posts.ts';
import type { Graph } from '../publish/graph.ts';
import { type CommentStore, type NewComment, NotSetUp } from './store.ts';

/** A post published in the window the comments are read for */
export interface Published {
  post: Post;
  target: Target;
}

/** The pages of a listing read at most, and of one post's comments: what is past them waits for nothing */
const LIST_PAGES = 5;
const COMMENT_PAGES = 20;
const PAGE_SIZE = 50;
/** Graph API error codes of too many calls or a passing fault: tried again at the next check, never told */
const PASSING_CODES = new Set([1, 2, 4, 17, 32, 341, 368, 613, 80001]);
/** A listing reads a day past the window: a post's time on Meta is a little before it was recorded published */
const LIST_SLACK_MS = 24 * 60 * 60_000;

type Item = Record<string, unknown>;

export interface MetaReadOptions {
  graph: Graph;
  store: CommentStore;
  log: Logger;
  /** The posts published in the window, all platforms */
  published: readonly Published[];
  /** The window's start: a listing stops past it */
  since: Date;
}

/**
 * The page's comments (ENG-01, ADR-078). One listing of the page's posts says which of the program's posts have
 * comments that changed (`updated_time` and the count); only those are read, with `filter=stream` (replies too), newest
 * first, page after page until one holds a comment already kept. The page's own comments are left out. How many were new.
 */
export async function readFacebook({ graph, store, log, published, since }: MetaReadOptions, pageId: string): Promise<number> {
  const targets = new Map<string, Published>();
  for (const p of published) {
    if (p.target.platform !== 'facebook' || p.target.format !== 'feed') continue;
    const id = /^https:\/\/www\.facebook\.com\/(\d+(?:_\d+)?)$/.exec(p.target.externalId ?? '')?.[1];
    if (id) targets.set(id, p);
  }
  if (targets.size === 0) return 0;

  const fields = 'id,created_time,updated_time,comments.filter(stream).limit(0).summary(true)';
  const listed = await list(graph, `${pageId}/published_posts?fields=${fields}&limit=${PAGE_SIZE}`, 'created_time', since);
  let added = 0;
  for (const item of listed) {
    const found = typeof item.id === 'string' ? targets.get(item.id) : undefined;
    if (!found) continue;
    const count = ((item.comments as Item | undefined)?.summary as Item | undefined)?.total_count;
    const mark = `${String(item.updated_time)}|${String(count)}`;
    if (store.mark(found.target.id) === mark) continue;

    const comments: NewComment[] = [];
    let reachedKept = false;
    const pages = await follow(graph, `${item.id as string}/comments?filter=stream&order=reverse_chronological&fields=id,message,created_time,from{id,name},parent{id}&limit=${PAGE_SIZE}`, (page) => {
      for (const c of page) {
        if (typeof c.id !== 'string') continue;
        if (store.has('facebook', c.id)) {
          reachedKept = true;
          continue;
        }
        const from = c.from as Item | undefined;
        if (from?.id === pageId) continue;
        comments.push({
          platform: 'facebook',
          commentId: c.id,
          targetId: found.target.id,
          postId: found.post.id,
          parentId: typeof (c.parent as Item | undefined)?.id === 'string' ? ((c.parent as Item).id as string) : null,
          authorId: typeof from?.id === 'string' ? from.id : null,
          authorName: typeof from?.name === 'string' ? from.name : null,
          text: typeof c.message === 'string' ? c.message : '',
          createdAt: isoOf(c.created_time),
        });
      }
      return !reachedKept;
    });
    if (pages.cut) log.warn(`Facebook: post ${found.post.id} has over ${COMMENT_PAGES * PAGE_SIZE} new comments; the older ones are not read`);
    added += store.keepRead(comments, found.target.id, mark);
  }
  return added;
}

/**
 * The account's comments (ENG-01, ADR-078). One listing of its media says which of the program's posts have a new
 * comment count; each of those is read, every page, its replies with it (Instagram's order is not promised). The
 * account's own comments are left out. How many were new.
 */
export async function readInstagram({ graph, store, log, published, since }: MetaReadOptions, account: { id: string; username: string }): Promise<number> {
  const targets = new Map<string, Published>();
  for (const p of published) {
    if (p.target.platform !== 'instagram' || p.target.format !== 'feed' || !p.target.externalId) continue;
    targets.set(instagramKey(p.target.externalId), p);
  }
  if (targets.size === 0) return 0;

  const listed = await list(graph, `${account.id}/media?fields=id,permalink,timestamp,comments_count&limit=${PAGE_SIZE}`, 'timestamp', since);
  let added = 0;
  for (const item of listed) {
    if (typeof item.id !== 'string') continue;
    const found = targets.get(`media:${item.id}`) ?? (typeof item.permalink === 'string' ? targets.get(instagramKey(item.permalink)) : undefined);
    if (!found) continue;
    const mark = String(item.comments_count);
    if (store.mark(found.target.id) === mark) continue;

    const comments: NewComment[] = [];
    const own = (c: Item) => (c.from as Item | undefined)?.id === account.id || (typeof c.username === 'string' && c.username.toLowerCase() === account.username.toLowerCase());
    const add = (c: Item, parentId: string | null) => {
      if (typeof c.id !== 'string' || own(c)) return;
      const from = c.from as Item | undefined;
      comments.push({
        platform: 'instagram',
        commentId: c.id,
        targetId: found.target.id,
        postId: found.post.id,
        parentId,
        authorId: typeof from?.id === 'string' ? from.id : null,
        authorName: typeof c.username === 'string' ? c.username : typeof from?.username === 'string' ? from.username : null,
        text: typeof c.text === 'string' ? c.text : '',
        createdAt: isoOf(c.timestamp),
      });
    };
    const fields = 'id,text,timestamp,username,from{id,username}';
    // A comment's replies come with it a page at most; the rest are read through the replies' own paging (RV94-01).
    const moreReplies: { parentId: string; after: string }[] = [];
    const pages = await follow(graph, `${item.id}/comments?fields=${fields},replies.limit(${PAGE_SIZE}){${fields}}&limit=${PAGE_SIZE}`, (page) => {
      for (const c of page) {
        add(c, null);
        if (typeof c.id !== 'string') continue;
        const replies = c.replies as Item | undefined;
        for (const reply of rows(replies?.data)) add(reply, c.id);
        const after = nextCursor(replies);
        if (after !== null) moreReplies.push({ parentId: c.id, after });
      }
      return true;
    });
    if (pages.cut) log.warn(`Instagram: post ${found.post.id} has over ${COMMENT_PAGES * PAGE_SIZE} comments; the rest are not read`);
    for (const { parentId, after } of moreReplies) {
      const replyPages = await follow(
        graph,
        `${parentId}/replies?fields=${fields}&limit=${PAGE_SIZE}`,
        (page) => {
          for (const reply of page) add(reply, parentId);
          return true;
        },
        COMMENT_PAGES,
        after,
      );
      if (replyPages.cut) log.warn(`Instagram: comment ${parentId} on post ${found.post.id} has over ${(COMMENT_PAGES + 1) * PAGE_SIZE} replies; the rest are not read`);
    }
    added += store.keepRead(comments, found.target.id, mark);
  }
  return added;
}

/** The account's username, so its own comments are left out; asked once, also showing the token can read it */
export async function instagramAccount(graph: Graph, accountId: string): Promise<{ id: string; username: string }> {
  const body = await get(graph, `${accountId}?fields=username`);
  if (typeof body.username !== 'string') throw new Error(`إنستجرام رد من غير اسم الحساب: ${JSON.stringify(body).slice(0, 200)}`);
  return { id: accountId, username: body.username };
}

/** A post's key on Instagram: its link without the host's www, its query or a last slash; or its media ID */
function instagramKey(link: string): string {
  const media = /[?&]media=(\d+)/.exec(link)?.[1];
  if (media) return `media:${media}`;
  try {
    const url = new URL(link);
    return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return link;
  }
}

/** A listing's items, newest first, page after page until one ends before `since` (a day's slack) */
export async function list(graph: Graph, path: string, timeField: string, since: Date): Promise<Item[]> {
  const items: Item[] = [];
  await follow(
    graph,
    path,
    (page) => {
      items.push(...page);
      return timeOf(page.at(-1)?.[timeField]) >= since.getTime() - LIST_SLACK_MS;
    },
    LIST_PAGES,
  );
  return items;
}

/**
 * Reads page after page by the `after` cursor (from `start` when given) while `more` says so and there is a next one;
 * `cut` when it stopped at the limit
 */
async function follow(graph: Graph, path: string, more: (page: Item[]) => boolean, limit = COMMENT_PAGES, start: string | null = null): Promise<{ cut: boolean }> {
  let after = start;
  for (let read = 0; read < limit; read++) {
    const body = await get(graph, after === null ? path : `${path}&after=${encodeURIComponent(after)}`);
    const goOn = more(rows(body.data));
    const cursor = nextCursor(body);
    if (!goOn || cursor === null) return { cut: false };
    after = cursor;
  }
  return { cut: true };
}

/** A listing's cursor to its next page; null when it has none */
function nextCursor(listing: Item | undefined): string | null {
  const paging = listing?.paging as Item | undefined;
  const cursor = (paging?.cursors as Item | undefined)?.after;
  return typeof paging?.next === 'string' && typeof cursor === 'string' ? cursor : null;
}

/** One GET: Meta's refusal is NotSetUp (a missing permission, a token that no longer works), but for too many calls */
async function get(graph: Graph, path: string): Promise<Item> {
  const answer = await graph.request(path);
  if (answer.ok && answer.body) return answer.body;
  const refusal = graph.refused(answer);
  const code = (answer.body?.error as Item | undefined)?.code;
  if (refusal && !(typeof code === 'number' && PASSING_CODES.has(code))) throw new NotSetUp(refusal.message);
  throw new Error(refusal?.message ?? `رد بخطأ ${answer.status}: ${answer.text.slice(0, 200)}`);
}

export function rows(value: unknown): Item[] {
  return Array.isArray(value) ? value.filter((v): v is Item => typeof v === 'object' && v !== null) : [];
}

/** Meta's time (`2026-12-10T08:15:00+0000`) in milliseconds; NaN when it is none */
export function timeOf(value: unknown): number {
  return typeof value === 'string' ? Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : NaN;
}

/** Meta's time as ISO; now when it gave none */
export function isoOf(value: unknown): string {
  const at = timeOf(value);
  return Number.isNaN(at) ? new Date().toISOString() : new Date(at).toISOString();
}
