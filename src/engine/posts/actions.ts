import { type Format, type Platform, targetName } from '../platforms.ts';
import { type NewContent, type Post, PostRefused, type Posts, type Reworded, type Source, type Who } from './posts.ts';

/** What the idea does when the admin asks for it on the board or the bot (overview §2); null when it has nothing to give */
export interface IdeaActions {
  regenerate?(post: Post): Promise<NewContent | null>;
  swap?(post: Post): Promise<NewContent | null>;
  /** A line naming the post for the admin */
  describe?(post: Post): string;
  /** The post's title and its tags apart, for the board (FIX-07); without it the board shows the line */
  headline?(post: Post): Headline | null;
  /** What the idea shows in the board's status bar (APR-05), such as its last fetch */
  status?(): StatusNote[];
  /**
   * The post's wording for its new end (ADR-099), when a post that goes out once approved is given another day; saved
   * with the new time. Null: its wording stays as it is.
   */
  endMoved?(post: Post, endsAt: string): Promise<Reworded | null>;
}

/** A post as the board heads it (FIX-07): short tags over the title */
export interface Headline {
  title: string;
  /** `strong` stands out, such as a paid post */
  tags: { text: string; strong?: boolean }[];
}

/** One item of the board's status bar (APR-05) */
export interface StatusNote {
  label: string;
  /** When it happened, ISO; the board says it in its own words */
  at?: string;
  text: string;
  /** False shows it as a problem */
  ok: boolean;
  /** The whole reason, shown on hover */
  detail?: string;
}

/**
 * The admin's actions as the board and the bot both take them (APR-01, APR-02): each returns what came of it in
 * Arabic, or throws PostRefused with the reason, so the two say the same thing. `who` is the bot's presser (APR-14).
 */
export function adminActions(posts: Posts, actions: IdeaActions, source: Source, who?: Who) {
  const whoDetail = who ? { who } : undefined;
  const names = (targets: { platform: Platform; format: Format }[]) => targets.map(targetName).join('، ');
  const current = (id: number, revision: number): Post => {
    const post = posts.get(id);
    if (!post) throw new PostRefused(`البوست ${id} مش موجود`);
    if (post.revision !== revision) throw new PostRefused(`البوست ${id} اتغيّر من ساعة ما فتحته (بقى نسخة ${post.revision} مش ${revision}): بص عليه تاني`);
    return post;
  };

  return {
    approve(id: number, revision: number): string {
      const { approved, expired } = posts.approve(id, revision, source, source, who);
      const late = expired.length > 0 ? `فات ميعاد الموافقة على ${names(expired)}، فمتوافقش عليه` : '';
      if (approved.length === 0) throw new PostRefused(`البوست ${id}: ${late}`);
      return `البوست ${id} اتوافق عليه على ${names(approved)}${late ? `؛ ${late}` : ''}`;
    },
    reject(id: number, revision: number): string {
      posts.reject(id, revision, source, who);
      return `البوست ${id} اترفض`;
    },
    async regenerate(id: number, revision: number): Promise<string> {
      if (!actions.regenerate) throw new PostRefused('مينفعش تتعمل صورة جديدة للبوست ده');
      const content = await actions.regenerate(current(id, revision));
      if (content === null) throw new PostRefused(`مفيش صورة تانية للبوست ${id} لسه`);
      posts.replaceContent(id, revision, content, source, 'image regenerated', whoDetail);
      return `البوست ${id}: صورة جديدة`;
    },
    async swap(id: number, revision: number): Promise<string> {
      if (!actions.swap) throw new PostRefused('البوست ده مينفعش يتبدّل');
      posts.noNewWhileRestoring();
      const content = await actions.swap(current(id, revision));
      if (content === null) throw new PostRefused(`مفيش بديل تاني للبوست ${id}`);
      posts.replaceContent(id, revision, content, source, 'item swapped', whoDetail);
      return `البوست ${id} اتبدّل`;
    },
  };
}
