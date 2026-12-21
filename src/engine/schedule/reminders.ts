import { targetNames } from '../platforms.ts';
import { type KindRule, localTime, type Post, storyTime, type Target } from '../posts/posts.ts';

/** How long before a post's time the admin is reminded of it while it still waits for approval (APR-12) */
export const REMINDER_BEFORE_MINUTES = 30;

/** How long after a post of a kind that does not wait for its time was made it is reminded of, still waiting (APR-18) */
export const REMINDER_AFTER_MADE_MINUTES = 30;

export interface RemindersOptions {
  /** The posts to look at: the board's, which hold every one still waiting for approval */
  list: () => Post[];
  /**
   * Each kind's rule (APR-03): a kind that does not wait for its time, such as the archive post (ADR-008), is reminded
   * 30 minutes after it was made instead (APR-18)
   */
  kinds: Readonly<Record<string, KindRule>>;
  /** The moment approval of a target closes, as the posts count it (`posts.targetDeadline`); null: never */
  deadline: (post: Post, target: Target) => number | null;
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
 * A post of a kind that does not wait for its time is reminded 30 minutes after it was made, the same way (APR-18).
 */
export function createReminders(options: RemindersOptions) {
  const { list, kinds, deadline, describe = (post: Post) => post.kind, send, now = () => new Date() } = options;
  let since = now().getTime();
  return {
    /** A message that throws does not keep the others from going; the first error is thrown after them, for the log */
    run(): void {
      const to = now().getTime();
      // Read before the moments are counted done: a run whose reading fails leaves them to the next (RV83-03).
      const texts = reminderTexts(list(), kinds, deadline, since, to, describe);
      since = Math.max(since, to);
      const errors: unknown[] = [];
      for (const text of texts) {
        try {
          send(text);
        } catch (err) {
          errors.push(err);
        }
      }
      if (errors.length > 0) throw errors[0];
    },
  };
}

interface Due {
  post: Post;
  targets: Target[];
}

/** The messages for the times whose reminder moment is after `from` and up to `to`, earliest first */
export function reminderTexts(
  posts: Post[],
  kinds: Readonly<Record<string, KindRule>>,
  deadline: (post: Post, target: Target) => number | null,
  from: number,
  to: number,
  describe: (post: Post) => string,
): string[] {
  const byTime = new Map<number, { due: Due[]; closes: number }>();
  const byMade = new Map<number, Due[]>();
  for (const post of posts) {
    const rule = Object.hasOwn(kinds, post.kind) ? kinds[post.kind] : undefined;
    if (!rule) continue;
    if (!rule.waitsForTime) {
      // Published as soon as approved (ADR-008): reminded once, 30 minutes after it was made, while still open (APR-18).
      const moment = new Date(post.createdAt).getTime() + REMINDER_AFTER_MADE_MINUTES * 60_000;
      if (moment <= from || moment > to) continue;
      const targets = post.targets.filter((t) => t.state === 'prepared' && (deadline(post, t) ?? Infinity) > to);
      if (targets.length > 0) byMade.set(moment, [...(byMade.get(moment) ?? []), { post, targets }]);
      continue;
    }
    for (const target of post.targets.filter((t) => t.state === 'prepared')) {
      const time = timeOf(post, target);
      const moment = time - REMINDER_BEFORE_MINUTES * 60_000;
      const closes = deadline(post, target);
      // Approval already closed (a kind closing 30 minutes or more before, or an end passed) leaves nothing to remind of.
      if (moment <= from || moment > to || closes === null || closes <= to) continue;
      const group = byTime.get(time) ?? { due: [], closes };
      group.closes = Math.min(group.closes, closes);
      const found = group.due.find((d) => d.post.id === post.id);
      if (found) found.targets.push(target);
      else group.due.push({ post, targets: [target] });
      byTime.set(time, group);
    }
  }
  const shown = (ms: number) => localTime(new Date(ms)).replace('T', ' ');
  const text = (head: string, due: Due[]) => {
    const lines = due.sort((a, b) => a.post.id - b.post.id).map(({ post, targets }) => `• بوست ${post.id} · ${describe(post)} · ${targetNames(targets)}`);
    return [head, ...lines, 'وافق أو ارفض من البورد أو من رسايل البوت.'].join('\n');
  };
  const timed = [...byTime].map(([time, { due, closes }]) => ({
    moment: time - REMINDER_BEFORE_MINUTES * 60_000,
    text: text(`البوستات دي ميعادها ${shown(time)} ولسه مستنية موافقتك، والموافقة بتقفل ${shown(closes).slice(11)}:`, due),
  }));
  const made = [...byMade].map(([moment, due]) => ({
    moment,
    text: text(`البوستات دي اتعملت ${shown(moment - REMINDER_AFTER_MADE_MINUTES * 60_000)} ولسه مستنية موافقتك، وبتتنشر أول ما توافق عليها:`, due),
  }));
  return [...timed, ...made].sort((a, b) => a.moment - b.moment).map((m) => m.text);
}

/**
 * The time a target is reminded under: a story still at its post's (a minute after it, or held at the post's end,
 * ADR-051) under its post's time, so the two are in one message; a story given its own time (ADR-052) under that
 * time (RV83-01)
 */
function timeOf(post: Post, target: Target): number {
  if (target.format === 'story') {
    const feed = post.targets.find((t) => t.format === 'feed' && t.platform === target.platform);
    if (feed && storyTime(feed.at, post.endsAt) === target.at) return new Date(feed.at).getTime();
  }
  return new Date(target.at).getTime();
}
