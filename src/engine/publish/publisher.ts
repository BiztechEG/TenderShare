import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import type { Claimed, Posts } from '../posts/posts.ts';

/** One platform's publisher (overview §2): publishes a target its run claimed and gives back its link there */
export interface Publisher {
  /**
   * Publishes the claimed target as it was approved. Throws NothingPublished when the platform's answer shows nothing
   * went out; any other error means it may have (a timeout, a lost answer: ADR-016).
   */
  publish(claimed: Claimed): Promise<string>;
}

/** The platform's answer, or a check before the call, shows nothing was published (ADR-016); the message is in Arabic */
export class NothingPublished extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NothingPublished';
  }
}

export interface PublishingOptions {
  posts: Posts;
  /** The platforms that can be published to now; a due target of another platform waits */
  publishers: Partial<Record<Platform, Publisher>>;
  log: { info(text: string): void; error(text: string): void };
  /** Tells the admin; it must not throw */
  alert: (text: string) => void;
}

/**
 * The minute's publishing (PUB-01): every due target whose platform has a publisher is claimed (`publishing`, one
 * transaction, ADR-016) and sent once; its answer is saved at once. No retry yet (PUB-06): a target the platform
 * refused is `failed`, one that may have gone out is `unknown`, and the admin is told either way.
 */
export function createPublishing({ posts, publishers, log, alert }: PublishingOptions) {
  return {
    async run(): Promise<void> {
      for (const due of posts.due()) {
        const publisher = publishers[due.platform];
        if (!publisher) continue;
        const claimed = posts.claim(due.targetId);
        if (!claimed) continue;
        const { post, target } = claimed;
        const where = `البوست ${post.id} على ${PLATFORM_NAMES[target.platform]} (ميعاده ${target.at.replace('T', ' ')})`;
        let link: string;
        try {
          link = await publisher.publish(claimed);
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          const nothing = err instanceof NothingPublished;
          posts.settle(target.id, { state: nothing ? 'failed' : 'unknown', error: why });
          log.error(`Post ${post.id} on ${target.platform} ${nothing ? 'was not published' : 'may or may not have been published'}: ${why}`);
          tell(
            nothing
              ? `${where} ماتنشرش: ${why}`
              : `${where} مش معروف اتنشر ولا لأ (${why}): بص على ${PLATFORM_NAMES[target.platform]}. مش هيتبعت تاني لوحده`,
          );
          continue;
        }
        posts.settle(target.id, { state: 'published', link });
        log.info(`Post ${post.id} published on ${target.platform}: ${link}`);
      }
    },
  };

  function tell(text: string) {
    try {
      alert(text);
    } catch (err) {
      log.error(`A publishing alert could not be sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
