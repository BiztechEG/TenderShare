import { targetNames } from '../platforms.ts';
import { type KindRule, localTime, type Post, STORY_AFTER_MINUTES, type Target } from '../posts/posts.ts';

/** How long before a post's time the admin is reminded of it while it still waits for approval (APR-12) */
export const REMINDER_BEFORE_MINUTES = 30;

export interface RemindersOptions {
  /** The posts to look at: the board's, which hold every one still waiting for approval */
  list: () => Post[];
  /** Each kind's rule (APR-03): a kind that does not wait for its time, such as the archive post (ADR-008), gets none */
  kinds: Readonly<Record<string, KindRule>>;
  /** A line naming the post, as the bot shows it; its kind by default */
  describe?: ((post: Post) => string) | undefined;
  /** Tells the admin: the program's alert, so a message Telegram does not take now is kept and sent later (APR-11) */
  send: (text: string) => void;
  now?: (() => Date) | undefined;
}

/**
 * The reminder before a post's time (APR-12): each run tells the admin of the posts still waiting for approval whose
 * time is 30 minutes after a moment since the last run, one message per time. The first run counts from the program's
 * start, so a moment that passed while the program was off is not sent; a post given a new time is reminded for it.
 */
export function createReminders(options: RemindersOptions) {
  const { list, kinds, describe = (post: Post) => post.kind, send, now = () => new Date() } = options;
  let since = now().getTime();
  return {
    run(): void {
      const to = now().getTime();
      const from = since;
      since = Math.max(since, to);
      for (const text of reminderTexts(list(), kinds, from, to, describe)) send(text);
    },
  };
}

interface Due {
  post: Post;
  targets: Target[];
  closes: number;
}

/** The messages for the times whose reminder moment is after `from` and up to `to`, earliest first */
export function reminderTexts(posts: Post[], kinds: Readonly<Record<string, KindRule>>, from: number, to: number, describe: (post: Post) => string): string[] {
  const byTime = new Map<number, Due[]>();
  for (const post of posts) {
    const rule = Object.hasOwn(kinds, post.kind) ? kinds[post.kind] : undefined;
    if (!rule?.waitsForTime) continue;
    const end = post.endsAt === null ? Infinity : new Date(post.endsAt).getTime();
    for (const target of post.targets.filter((t) => t.state === 'prepared')) {
      const time = postTime(post, target);
      const moment = time - REMINDER_BEFORE_MINUTES * 60_000;
      // As the posts count it (APR-03): before the time by the kind's minutes, or the post's end when that is first.
      const closes = Math.min(time - rule.closesBefore * 60_000, end);
      // Approval already closed (a kind closing 30 minutes or more before, or an end passed) leaves nothing to remind of.
      if (moment <= from || moment > to || closes <= to) continue;
      const due = byTime.get(time) ?? [];
      const found = due.find((d) => d.post.id === post.id);
      if (found) found.targets.push(target);
      else due.push({ post, targets: [target], closes });
      byTime.set(time, due);
    }
  }
  return [...byTime]
    .sort(([a], [b]) => a - b)
    .map(([time, due]) => {
      const shown = (ms: number) => localTime(new Date(ms)).replace('T', ' ');
      const closes = Math.min(...due.map((d) => d.closes));
      const lines = due.sort((a, b) => a.post.id - b.post.id).map(({ post, targets }) => `• بوست ${post.id} · ${describe(post)} · ${targetNames(targets)}`);
      return [`البوستات دي ميعادها ${shown(time)} ولسه مستنية موافقتك، والموافقة بتقفل ${shown(closes).slice(11)}:`, ...lines, 'وافق أو ارفض من البورد أو من رسايل البوت.'].join('\n');
    });
}

/**
 * The time a target counts under: its own for a post, its post's on the same platform for a story (a minute before,
 * or held at the post's end, ADR-051), so a post and its stories are in one message and close together (ADR-052)
 */
function postTime(post: Post, target: Target): number {
  if (target.format === 'feed') return new Date(target.at).getTime();
  const feed = post.targets.find((t) => t.format === 'feed' && t.platform === target.platform);
  return feed ? new Date(feed.at).getTime() : new Date(target.at).getTime() - STORY_AFTER_MINUTES * 60_000;
}
