import type { Message } from 'grammy/types';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import type { Posts } from '../posts/posts.ts';
import { createGraph, type GraphOptions } from '../publish/graph.ts';
import { PlatformBlocked } from '../publish/publisher.ts';
import { createHides } from './hides.ts';
import type { LinkedInComments } from './linkedin.ts';
import { instagramAccount, readFacebook, readInstagram } from './meta.ts';
import { type CommentSorter, SortUnavailable } from './sort.ts';
import { createCommentStore, NotSetUp } from './store.ts';
import { type TelegramChats, telegramComments } from './telegram.ts';

export interface CommentsOptions {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin, in the log and the bot's chats */
  alert: (text: string) => void;
  /** The channel's comments, from its discussion group through the approval bot (grammY's `Api`), which deletes the negative ones */
  telegram?: { api: TelegramChats; channel: string; adminIds: readonly string[] } | undefined;
  /** The page's comments, with its token (ADR-034): read, and hidden when negative */
  facebook?: (GraphOptions & { pageId: string }) | undefined;
  /** The account's comments, with the page's token (ADR-006) */
  instagram?: (GraphOptions & { accountId: string }) | undefined;
  /** The company page's comments through the program's browser (ENG-04, ADR-083): read, and deleted when negative */
  linkedin?: Pick<LinkedInComments, 'read' | 'hide' | 'stop'> | undefined;
  /** Without it the comments are kept unsorted, and sorted once it is given */
  sorter?: CommentSorter | undefined;
  /** The comments on posts published this many days back are read */
  days?: number;
  now?: () => Date;
}

/** The comments on posts published this many days back are read (ADR-078) */
export const COMMENT_DAYS = 7;
/** A comment the AI could not sort this many times is left unsorted */
export const SORT_TRIES = 3;
/** The most comments one check sorts; the rest wait for the next */
const SORT_PER_CHECK = 20;
const DAY_MS = 24 * 60 * 60_000;

export type Comments = ReturnType<typeof createComments>;

/**
 * Reads the comments on the program's posts and sorts them (ENG-01, ADR-078): Telegram's come through the bot as they
 * are written; Facebook's and Instagram's are read at each check, LinkedIn's in the program's browser
 * when its posts are due (ENG-04, ADR-083). Each is kept once by its platform's ID, then sorted
 * by the AI. A platform that is not set up is told once, until it reads again; the others go on. The negative ones and
 * spam are then hidden (ENG-03, ADR-080).
 */
export function createComments(options: CommentsOptions) {
  const { db, posts, log, alert, sorter, days = COMMENT_DAYS, now = () => new Date() } = options;
  const store = createCommentStore(db, now);
  const published = () => {
    const at = now().getTime();
    // A post the admin deleted from the bot (APR-15) has no comments left to read.
    const list = posts.publishedBetween(new Date(at - days * DAY_MS), new Date(at + 60_000)).filter((p) => p.target.deletedAt === null);
    return { since: new Date(at - days * DAY_MS), list };
  };

  const telegram =
    options.telegram &&
    telegramComments({
      ...options.telegram,
      store,
      log,
      findTarget: (links) => {
        const found = published().list.find((p) => p.target.platform === 'telegram' && p.target.format === 'feed' && p.target.externalId !== null && links.includes(p.target.externalId));
        return found ? { targetId: found.target.id, postId: found.post.id } : null;
      },
    });
  const facebook = options.facebook && { graph: createGraph(options.facebook, PLATFORM_NAMES.facebook), pageId: options.facebook.pageId };
  const instagram = options.instagram && { graph: createGraph(options.instagram, PLATFORM_NAMES.instagram), accountId: options.instagram.accountId };
  const linkedin = options.linkedin;
  const hides = createHides({ db, posts, log, alert, telegram: options.telegram?.api, facebook: facebook?.graph, instagram: instagram?.graph, linkedin: linkedin?.hide, now });
  let account: { id: string; username: string } | null = null;
  // Set by the program's stop: a check going on ends after the call it is in.
  let stopped = false;

  // A passing failure (no network, too many calls) is logged once until the platform reads again.
  const failing = new Map<Platform, string>();

  /** `run` gives how many comments were new, or null when it read nothing this time (LinkedIn's posts not due yet) */
  async function read(platform: Platform, run: () => Promise<number | null>): Promise<void> {
    try {
      const added = await run();
      if (added === null) return;
      if (added > 0) log.info(`Comments: ${added} new on ${platform}`);
      failing.delete(platform);
      if (store.clearProblem(platform)) log.info(`Comments: ${platform} is read again`);
    } catch (err) {
      // Its switch is off and the admin was told (stopPlatform).
      if (err instanceof PlatformBlocked) return;
      const why = reason(err);
      if (err instanceof NotSetUp) {
        // Told once, a restart included, until it reads again.
        if (store.problem(platform) !== null) return;
        store.setProblem(platform, why);
        alert(`التعليقات على ${PLATFORM_NAMES[platform]} مش بتتقري: ${why}. باقي المنصات شغالة، وهحاول تاني كل شوية`);
        return;
      }
      if (failing.get(platform) === why) return;
      failing.set(platform, why);
      log.warn(`Comments: ${platform} could not be read; trying again at the next check: ${why}`);
    }
  }

  // The AI not answering is logged once until it answers again.
  let sortDown: string | null = null;

  /**
   * Sorts the comments waiting, oldest first. A comment the AI fails on (an answer that is no sort, a refusal) is tried
   * at the next checks, 3 times at most; the AI not answering counts no try, and the rest wait for the next check.
   */
  async function sortWaiting(): Promise<void> {
    if (!sorter) return;
    for (const c of store.waiting(SORT_TRIES, SORT_PER_CHECK)) {
      if (stopped) return;
      // A sticker with no emoji, a photo with no caption: nothing to ask the AI about.
      if (c.text.trim() === '') {
        store.sorted(c.id, 'other');
        continue;
      }
      const post = posts.get(c.postId);
      const caption = post ? (post.captions[c.platform] ?? Object.values(post.captions).find((text) => text) ?? '') : '';
      try {
        const sort = await sorter.sort({ comment: c.text, post: caption });
        sortDown = null;
        store.sorted(c.id, sort);
        log.info(`Comment ${c.id} on post ${c.postId} (${c.platform}) sorted: ${sort}`);
      } catch (err) {
        const why = reason(err);
        if (err instanceof SortUnavailable) {
          if (sortDown !== why) log.warn(`Comments: the AI could not be asked; the comments wait for the next check: ${why}`);
          sortDown = why;
          return;
        }
        store.sortFailed(c.id, why);
        if (c.sortTries + 1 >= SORT_TRIES) log.error(`Comment ${c.id} on post ${c.postId} could not be sorted after ${SORT_TRIES} tries; it stays unsorted: ${why}`);
        else log.warn(`Comment ${c.id} on post ${c.postId} could not be sorted; trying again at the next check: ${why}`);
      }
    }
  }

  return {
    /**
     * A message from a group the bot is in (ENG-01): a comment on a channel post is kept. True when the group is the
     * channel's discussion group, so the bot leaves its other messages out quietly.
     */
    take(message: Message): boolean {
      return telegram ? telegram.take(message) : false;
    },
    /** Reads each platform set up, sorts what is waiting, then hides the negative ones; every few minutes (COMMENTS_EVERY_MINUTES) */
    async check(): Promise<void> {
      const { since, list } = published();
      if (telegram && !stopped) {
        await read('telegram', async () => {
          await telegram.check();
          return 0;
        });
      }
      if (facebook && !stopped) await read('facebook', () => readFacebook({ graph: facebook.graph, store, log, published: list, since }, facebook.pageId));
      if (instagram && !stopped) {
        await read('instagram', async () => {
          account ??= await instagramAccount(instagram.graph, instagram.accountId);
          return readInstagram({ graph: instagram.graph, store, log, published: list, since }, account);
        });
      }
      if (linkedin && !stopped) await read('linkedin', () => linkedin.read(list, store));
      await sortWaiting();
      if (!stopped) await hides.check();
    },
    /** Shows again a comment the program hid, as the admin asked from the board (ENG-06, ADR-084): `hides.show` */
    show(id: number, by: string): Promise<string> {
      return hides.show(id, by);
    },
    /** No more calls to the platforms or the AI: a check going on ends after the call it is in */
    stop(): void {
      stopped = true;
      hides.stop();
      linkedin?.stop();
    },
  };
}

function reason(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
