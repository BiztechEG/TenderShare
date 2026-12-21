import type { ElementHandle, Page } from 'playwright';
import type { Db } from '../db/database.ts';
import type { Logger } from '../logger.ts';
import { localTime, type Post, type Posts, type Target } from '../posts/posts.ts';
import { type Browser, humanPause, pageOf, publishClick, screenshot, squeeze, waitEnabled } from '../publish/browser.ts';
import { LINKEDIN_SITE, linkedInBlock } from '../publish/linkedin.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished, PlatformBlocked, type StillGo, stopPlatform } from '../publish/publisher.ts';
import { NotReached, Refused } from './calls.ts';
import type { Hide } from './hides.ts';
import type { Client } from './replies.ts';
import { type CommentStore, type NewComment, NotSetUp } from './store.ts';

/**
 * What the comments look for on a LinkedIn post's page, by role, name or attribute, read from LinkedIn's English page
 * on 2026-12-11 (ENG-04, ADR-083). When LinkedIn changes its page, this is the one place to change. The reply editor's
 * send button and the Delete in another person's comment's menu were not seen yet: a missing one fails safe.
 */
export const LINKEDIN_COMMENT_UI = {
  /** The post's comment button; its text is how many comments the post has, replies included */
  commentButton: 'Comment',
  /** A comment's own part is `componentkey="<comment><urn>"`; it sits in `<wrap><urn>`, a reply's inside its comment's */
  comment: 'CommentComponentReference_',
  wrap: 'replaceableComment_',
  /** A comment's text; a reply's starts with a mention of whom it answers */
  text: '[data-testid="expandable-text-box"]',
  /** The badge beside the post's author's name: the page's own comments */
  authorBadge: 'Author',
  /** The buttons that load more comments or replies */
  more: /^(load|show|see|view) (more|previous)( comments?| replies| reply)?$/i,
  /** The logged-in member's own profile link (the admin's account), outside the comments */
  memberProfile: /^View .+['’]s profile$/,
  /** The post's menu, named after its author: the page */
  postMenu: /^Open control menu for post by (.+)$/,
  /** Who comments: the member by default, or a page they are an admin of */
  switchIdentity: 'Switch to different account',
  identityDialog: 'Comment, react, and repost as',
  identity: (name: string) => `Select ${name}`,
  save: 'Save',
  cancel: 'Cancel',
  /** A comment's own Reply button; it opens an editor holding the focus */
  reply: 'Reply',
  /** The editor's photo button: its send button sits beside it (not seen yet for a reply: Reply, or Comment) */
  photo: 'Share photo',
  send: /^(Reply|Comment)$/,
  /** A comment's menu, then its Delete and the dialog's */
  options: /^View more options for .+comment\.?$/,
  delete: 'Delete',
  deleteDialog: 'Delete comment?',
} as const;

/** How long each step may take, in ms */
export const LINKEDIN_COMMENT_WAITS = {
  /** A page, a button, a dialog */
  step: 30_000,
  /** LinkedIn taking a reply or a delete */
  done: 30_000,
  /** A comment showing, or the new reply among the page's comments */
  seen: 10_000,
};

/**
 * The reads of a Cairo day (ENG-09, ADR-092): at random times from 10:00 to 22:00 Cairo, 3 hours apart at least,
 * in minutes of the day
 */
export const READ_WINDOW = { from: 10 * 60, to: 22 * 60, gap: 3 * 60 };
/** The most posts one read opens, newest first, so the browser is soon free for a post due */
const READ_PER_CHECK = 10;
/** The most loads of more comments on one post */
const MORE_PER_POST = 10;
/** The day's replies and deletes, `YYYY-MM-DD n`, in `settings_state` */
const CAP_KEY = 'linkedin actions';
/** The day's read times, how many are taken and the minute of the last read, `{"day","times","done","last"}`, in `settings_state` (ENG-09) */
const READS_KEY = 'linkedin reads';
/** A post's link the publisher keeps (`…/feed/update/urn:li:share:1`); the admin posts page that stands in has none */
const POST_LINK = /\/feed\/update\/urn:li:\w+:\d+/;

export interface LinkedInCommentsSettings {
  /** The program's browser, shared with the publishers (ADR-040) */
  browser: Browser;
  /** The company page's number (LINKEDIN_PAGE_ID) */
  pageId: string;
  /** Where the screenshots go, `<DATA_DIR>/screenshots` */
  screenshotDir: string;
  /** LINKEDIN_ACTIONS_PER_DAY: the replies and deletes on a Cairo day */
  perDay: number;
  /** LINKEDIN_COMMENT_READS_PER_DAY: the comments' reads on a Cairo day, 0 for none (ENG-09) */
  readsPerDay: number;
  /** COMMENTS_EVERY_MINUTES: how often the reads are asked for; a time is picked where a check still comes before 22:00 */
  checkEvery: number;
  /** Picks the read times, from 0 up to 1; Math.random by default */
  random?: (() => number) | undefined;
  /** The pause before each page and click, as a person takes; 2 to 6 seconds by default (the tests give none) */
  pause?: (() => Promise<void>) | undefined;
  waits?: Partial<typeof LINKEDIN_COMMENT_WAITS> | undefined;
}

export interface LinkedInCommentsOptions extends LinkedInCommentsSettings {
  db: Db;
  posts: Posts;
  log: Logger;
  /** Tells the admin, in the log and the bot's chats */
  alert: (text: string) => void;
  now?: (() => Date) | undefined;
}

/** The page's comments in the program's browser: read by the comments' check, deleted by the hides, answered by the replies */
export interface LinkedInComments {
  /** Reads the comments on the posts due for a read: how many were new, or null when no post was due */
  read(list: readonly { post: Post; target: Target }[], store: CommentStore): Promise<number | null>;
  hide: Hide;
  client: Client & { held(): string | null };
  stop(): void;
}

/** A comment as the page shows it */
interface Seen {
  urn: string;
  parent: string | null;
  /** The author's link */
  author: string | null;
  name: string | null;
  /** The "Author" badge: the post's author, the page */
  badge: boolean;
  text: string;
}

type Shot = () => Promise<string | undefined>;

/** The post a comment is on, as its page's link: `urn:li:comment:(activity:1,2)` → `…/feed/update/urn:li:activity:1/` */
export function commentPost(urn: string): string | null {
  const match = /^urn:li:comment:\((?:urn:li:)?(\w+):(\d+),(\d+)\)$/.exec(urn);
  return match ? `${LINKEDIN_SITE}/feed/update/urn:li:${match[1]}:${match[2]}/` : null;
}

/** When a LinkedIn post or comment was made: its ID's top bits are the milliseconds since 1970 (ADR-083) */
export function linkedInTime(id: string): Date {
  return new Date(Number(BigInt(id) >> 22n));
}

const pathOf = (href: string): string => new URL(href, LINKEDIN_SITE).pathname.replace(/\/+$/, '');
const reason = (err: unknown): string => (err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err));
const picture = (file: string | undefined): string => (file ? ` (صورة الصفحة: ${file})` : '');

/**
 * The LinkedIn company page's comments through the program's browser (ENG-04, ADR-083), until PUB-09 brings the API:
 * - **read** at the day's read times (ENG-09, ADR-092): LINKEDIN_COMMENT_READS_PER_DAY times, at random times picked
 *   each Cairo day and kept, so a start reads nothing more; each read opens the feed posts of the last days, newest
 *   first; the page's own comments and the logged-in member's are left out;
 * - **hide** deletes a comment, as LinkedIn has no hide; **client** sends a reply and deletes one the admin asks to;
 *   both act as the page, picked in "Switch to different account";
 * - the replies and the program's deletes on a Cairo day stop at LINKEDIN_ACTIONS_PER_DAY, taken right before each
 *   click; a pause as a person takes comes before each page and each click;
 * - a sign-in page, a security check or a restriction notice turns LinkedIn's switch off and tells the admin once
 *   (stopPlatform): nothing more is done there until the admin turns it back on.
 */
export function createLinkedInComments(options: LinkedInCommentsOptions): LinkedInComments {
  const { db, posts, log, alert, browser, pageId, screenshotDir, perDay, readsPerDay, checkEvery, random = Math.random, pause = humanPause, now = () => new Date() } = options;
  const waits = { ...LINKEDIN_COMMENT_WAITS, ...options.waits };
  const UI = LINKEDIN_COMMENT_UI;
  const pagePath = `/company/${pageId}`;
  // The posts whose page shows no post, logged once each.
  const missing = new Set<number>();
  let stopped = false;

  // ---- The daily cap

  const capOf = db.prepare('SELECT value FROM settings_state WHERE key = ?');
  const setCap = db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = excluded.changed_at');
  const today = () => localTime(now()).slice(0, 10);
  const used = (): number => {
    const [day, n] = ((capOf.get(CAP_KEY) as { value: string } | undefined)?.value ?? '').split(' ');
    return day === today() ? Number(n) || 0 : 0;
  };
  const left = () => perDay - used();
  const capNote = () =>
    perDay === 0 ? 'الردود والمسح على لينكدإن مقفولين (LINKEDIN_ACTIONS_PER_DAY=0)' : `وصلنا لحد لينكدإن النهارده (${perDay} ردود ومسح، LINKEDIN_ACTIONS_PER_DAY)`;

  /**
   * Asked right before a reply's or a delete's click, with nothing awaited between it and the click: the kill switch,
   * LinkedIn's switch, then the cap, which it takes. `no()` says why it said no.
   */
  function goAhead(): { stillGo: StillGo; no: () => 'switch' | 'cap' | null } {
    let no: 'switch' | 'cap' | null = null;
    return {
      stillGo: () => {
        if (posts.killSwitch().on || !posts.platformSwitches().linkedin.on) {
          no = 'switch';
          return false;
        }
        if (left() <= 0) {
          no = 'cap';
          return false;
        }
        setCap.run(CAP_KEY, `${today()} ${used() + 1}`, now().toISOString());
        return true;
      },
      no: () => no,
    };
  }

  // ---- The day's reads (ENG-09, ADR-092)

  type Reads = { day: string; times: number[]; done: number; last?: number };
  const minuteOf = (date: Date) => date.getHours() * 60 + date.getMinutes();

  /**
   * Today's read times, picked the first time they are asked for that day and kept: from now on, as one picked after
   * 10:00 is never already gone; fewer when the day has no room left for them. Each is one a check still comes to
   * before 22:00 (RV111-04), and the next is 3 hours and a check after it, so a read a check late is 3 hours from it.
   * A day first asked at its last check before 22:00 reads at that check (RV112-02).
   */
  function todaysReads(): Reads {
    const day = today();
    const kept = (capOf.get(READS_KEY) as { value: string } | undefined)?.value;
    if (kept) {
      const reads = JSON.parse(kept) as Reads;
      if (reads.day === day) return reads;
    }
    const { from, to, gap } = READ_WINDOW;
    const space = gap + checkEvery;
    const times: number[] = [];
    let start = Math.max(from, minuteOf(now()));
    const last = Math.max(to - checkEvery, Math.min(start + 1, to));
    let n = readsPerDay;
    while (n > 0 && last - (n - 1) * space <= start) n--;
    for (let i = 0; i < n; i++) {
      // Room is left for the times after it.
      const end = last - (n - 1 - i) * space;
      const at = start + Math.floor(random() * (end - start));
      times.push(at);
      start = at + space;
    }
    const reads = { day, times, done: 0 };
    setCap.run(READS_KEY, JSON.stringify(reads), now().toISOString());
    return reads;
  }

  /**
   * Whether a read time has come and is not taken yet, before 22:00; it takes them all, so missed ones make one read.
   * Never 3 hours from the last read: one taken late moves the next (RV111-01).
   */
  function takeRead(): boolean {
    const reads = todaysReads();
    const minute = minuteOf(now());
    if (minute >= READ_WINDOW.to) return false;
    const due = reads.times.filter((t) => t <= minute).length;
    if (due <= reads.done || (reads.last !== undefined && minute - reads.last < READ_WINDOW.gap)) return false;
    setCap.run(READS_KEY, JSON.stringify({ ...reads, done: due, last: minute }), now().toISOString());
    return true;
  }

  /** A read that waited for the browser counts its 3 hours from when it opens the page (RV112-01) */
  function readStarts(): void {
    const reads = todaysReads();
    setCap.run(READS_KEY, JSON.stringify({ ...reads, last: minuteOf(now()) }), now().toISOString());
  }

  // ---- The browser

  /** Opens the program's browser for one work; a browser that does not open did nothing there */
  async function use<T>(name: string, work: (page: Page, shot: Shot) => Promise<T>): Promise<T> {
    // Not behind the window shown to the admin for up to its 15 minutes: tried again at a later check (RV107-01).
    if (browser.shown()) throw new NotReached('متصفح البرنامج مفتوح على الشاشة من البورد: هيتعمل بعد ما يتقفل');
    try {
      return await browser.use(async (context) => {
        const page = await pageOf(context);
        return work(page, () => screenshot(page, screenshotDir, name, now()));
      });
    } catch (err) {
      if (err instanceof NothingPublished && !(err instanceof PlatformBlocked)) throw new NotReached(err.message);
      throw err;
    }
  }

  /** A sign-in page, a security check or a restriction: LinkedIn's switch goes off, the admin is told once, and it throws */
  async function checkBlock(page: Page, shot: Shot): Promise<void> {
    const block = await linkedInBlock(page);
    if (!block) return;
    const blocked = new PlatformBlocked('linkedin', block, await shot());
    stopPlatform(posts, blocked, { log, alert });
    throw blocked;
  }

  /** Opens a post's page after a pause: NotReached when it does not load, PlatformBlocked, or NotSetUp in another language */
  async function open(page: Page, link: string, shot: Shot): Promise<void> {
    await pause();
    try {
      await page.goto(link, { waitUntil: 'domcontentloaded', timeout: waits.step });
    } catch (err) {
      throw new NotReached(`صفحة البوست على لينكدإن مافتحتش: ${reason(err)}`);
    }
    await checkBlock(page, shot);
    const lang = (await page.locator('html').getAttribute('lang', { timeout: waits.step })) ?? '';
    if (!/^en/i.test(lang)) throw new NotSetUp(`لغة لينكدإن في الحساب ده "${lang}"، والبرنامج بيقرا الصفحة بالإنجليزي: خليها English من Settings ← Account preferences ← Language`);
  }

  const commentButton = (page: Page) => page.getByRole('button', { name: UI.commentButton, exact: true }).first();
  const ownPart = (page: Page, urn: string) => page.locator(`[componentkey="${UI.comment}${urn}"]`);

  /** Clicks the buttons that load more comments or replies, each once, until none is left */
  async function loadMore(page: Page): Promise<void> {
    for (let i = 0; i < MORE_PER_POST; i++) {
      const more = page.getByRole('button', { name: UI.more }).first();
      if (!(await more.isVisible().catch(() => false))) return;
      const handle = await more.elementHandle({ timeout: waits.seen }).catch(() => null);
      if (!handle) return;
      await pause();
      await handle.click({ timeout: waits.step }).catch(() => undefined);
      // Gone once what it loads is in.
      await handle.waitForElementState('hidden', { timeout: waits.step }).catch(() => undefined);
    }
  }

  /** Every comment the page shows, with its parent when it sits inside one */
  function seen(page: Page): Promise<Seen[]> {
    return page.locator(`[componentkey^="${UI.comment}urn:li:comment:"]`).evaluateAll(
      (els, ui) =>
        els.map((el) => {
          const urn = (el.getAttribute('componentkey') ?? '').slice(ui.comment.length);
          // Its own parts, not those of the replies inside it.
          const own = (node: typeof el) => node.closest(`[componentkey^="${ui.comment}"]`) === el;
          const around = `[componentkey^="${ui.comment}urn:li:comment:"], [componentkey^="${ui.wrap}urn:li:comment:"]`;
          let parent: string | null = null;
          for (let up = el.parentElement?.closest(around); up; up = up.parentElement?.closest(around)) {
            const key = up.getAttribute('componentkey') ?? '';
            const its = key.slice(key.indexOf('_') + 1);
            if (its !== urn) {
              parent = its;
              break;
            }
          }
          const links: (typeof el)[] = [...el.querySelectorAll('a[href]')].filter(own);
          const nameLink = links.find((a) => a.querySelector('p')) ?? links[0];
          const name = nameLink?.querySelector('p span > span:not([aria-hidden])')?.textContent?.trim() || nameLink?.querySelector('p')?.textContent?.trim() || null;
          const badge = nameLink ? [...nameLink.querySelectorAll('p')].some((p) => p.textContent?.trim() === ui.badge) : false;
          const box: typeof el | undefined = [...el.querySelectorAll(ui.text)].find(own);
          let text = box?.innerText ?? '';
          // A reply starts with a mention of whom it answers.
          const mention: string | undefined = box?.querySelector('a')?.innerText.trim();
          if (mention && text.trimStart().startsWith(mention)) text = text.trimStart().slice(mention.length);
          return { urn, parent, author: nameLink ? nameLink.href : null, name, badge, text: text.trim() };
        }),
      { comment: UI.comment, wrap: UI.wrap, text: UI.text, badge: UI.authorBadge },
    );
  }

  /** The logged-in member's profile path, from its link outside the comments; null when not found */
  async function memberPath(page: Page): Promise<string | null> {
    try {
      const hrefs = await page
        .getByRole('link', { name: UI.memberProfile })
        .evaluateAll((links, wrap) => links.filter((a) => !a.closest(`[componentkey^="${wrap}"]`)).map((a) => a.getAttribute('href')), UI.wrap);
      const href = hrefs.find((h) => h);
      return href ? pathOf(href) : null;
    } catch {
      return null;
    }
  }

  // ---- Reading

  /** The post's count and comments; null when its page shows no post */
  async function readPost(page: Page, link: string, shot: Shot, store: CommentStore): Promise<{ count: number; comments: Seen[] } | null> {
    await open(page, link, shot);
    try {
      await commentButton(page).waitFor({ timeout: waits.step });
    } catch {
      await checkBlock(page, shot);
      return null;
    }
    const count = Number(/\d[\d,]*/.exec(await commentButton(page).innerText())?.[0].replace(/,/g, '') ?? 0);
    if (count > 0) {
      try {
        await page.locator(`[componentkey^="${UI.comment}urn:li:comment:"]`).first().waitFor({ timeout: waits.step });
      } catch {
        // Its picture only the first time: told once (ADR-078).
        const file = store.problem('linkedin') === null ? await shot() : undefined;
        throw new NotSetUp(`صفحة البوست على لينكدإن اتغيرت: بتقول إن عليه ${count} تعليق، ومش لاقي ولا واحد${picture(file)}`);
      }
      await loadMore(page);
    }
    return { count, comments: await seen(page) };
  }

  async function read(list: readonly { post: Post; target: Target }[], store: CommentStore): Promise<number | null> {
    if (readsPerDay === 0 || stopped || !posts.platformSwitches().linkedin.on || browser.shown()) return null;
    const due = list
      .filter(({ target }) => target.platform === 'linkedin' && target.format === 'feed' && target.externalId !== null && POST_LINK.test(target.externalId))
      .sort((a, b) => new Date(b.target.at).getTime() - new Date(a.target.at).getTime() || b.target.id - a.target.id)
      .slice(0, READ_PER_CHECK);
    // Taken before the read: a read that fails waits for the next time, rather than opening at every check.
    if (due.length === 0 || !takeRead()) return null;
    return use('linkedin-comments', async (page, shot) => {
      // Its turn at the browser came after a post published past 22:00: no page then (RV111-03).
      if (minuteOf(now()) >= READ_WINDOW.to) return null;
      readStarts();
      let added = 0;
      let shown = 0;
      let member: string | null | undefined;
      for (const { post, target } of due) {
        if (stopped || !posts.platformSwitches().linkedin.on) break;
        const link = target.externalId!;
        const read = await readPost(page, link, shot, store);
        if (read === null) {
          if (!missing.has(target.id)) log.warn(`LinkedIn comments: the page of post ${post.id} (${link}) shows no post; passed over`);
          missing.add(target.id);
          continue;
        }
        shown++;
        missing.delete(target.id);
        member ??= await memberPath(page);
        // Without it the admin's own comments would be kept and answered (RV99-01).
        if (member === null) {
          const file = store.problem('linkedin') === null ? await shot() : undefined;
          throw new NotSetUp(`صفحة البوست على لينكدإن مفيهاش رابط حساب الأدمن (View …’s profile)، فمش هعرف أفصل تعليقاته: يمكن لينكدإن غيّر الصفحة${picture(file)}`);
        }
        const theirs: NewComment[] = [];
        for (const c of read.comments) {
          const id = /,(\d+)\)$/.exec(c.urn)?.[1];
          const author = c.author ? pathOf(c.author) : null;
          // The page's own, and the admin's from their own account, get no reply.
          if (!id || c.badge || author === pagePath || (author !== null && author === member)) continue;
          theirs.push({
            platform: 'linkedin',
            commentId: c.urn,
            targetId: target.id,
            postId: post.id,
            parentId: c.parent,
            authorId: author,
            authorName: c.name,
            text: c.text,
            createdAt: linkedInTime(id).toISOString(),
          });
        }
        added += store.keepRead(theirs, target.id, String(read.count));
      }
      if (shown === 0 && due.every(({ target }) => missing.has(target.id))) {
        const file = store.problem('linkedin') === null ? await shot() : undefined;
        throw new NotSetUp(`صفحات البوستات على لينكدإن مش بتظهر البوست (زرار ${UI.commentButton} مش موجود): يمكن لينكدإن غيّر الصفحة${picture(file)}`);
      }
      return added;
    });
  }

  // ---- Acting as the page

  /** Picks the post's author, the page, in "Switch to different account", unless it is picked already */
  async function actAsPage(page: Page): Promise<void> {
    try {
      const menu = page.getByRole('button', { name: UI.postMenu }).first();
      // Its name is its aria-label; otherwise the snapshot's `- button "<name>"`.
      const label = (await menu.getAttribute('aria-label', { timeout: waits.step })) ?? /^- button "([^"\n]*)"/.exec(await menu.ariaSnapshot({ timeout: waits.step }))?.[1] ?? '';
      const name = UI.postMenu.exec(label.trim())?.[1]?.trim();
      if (!name) throw new Error('ماعرفتش اسم الصفحة من البوست');
      await pause();
      await page.getByRole('link', { name: UI.switchIdentity, exact: true }).or(page.getByRole('button', { name: UI.switchIdentity, exact: true })).first().click({ timeout: waits.step });
      const dialog = page.getByRole('dialog', { name: UI.identityDialog });
      await dialog.waitFor({ timeout: waits.step });
      const radio = dialog.getByRole('radio', { name: UI.identity(name), exact: true });
      if (await radio.isChecked({ timeout: waits.step })) {
        await dialog.getByRole('button', { name: UI.cancel, exact: true }).click({ timeout: waits.step });
      } else {
        await radio.click({ timeout: waits.step });
        const save = dialog.getByRole('button', { name: UI.save, exact: true });
        await waitEnabled(save, waits.step, UI.save);
        await save.click({ timeout: waits.step });
      }
      await dialog.waitFor({ state: 'hidden', timeout: waits.step });
    } catch (err) {
      throw new Refused(`ماقدرتش أخلي لينكدإن يتصرف باسم الصفحة (${UI.switchIdentity}): ${reason(err)}`);
    }
  }

  /** Whether the comment is on its post's page, once the page and its other comments loaded; false when the post is gone */
  async function findComment(page: Page, urn: string, shot: Shot): Promise<boolean> {
    try {
      await commentButton(page).waitFor({ timeout: waits.step });
    } catch {
      await checkBlock(page, shot);
      return false;
    }
    try {
      await ownPart(page, urn).first().waitFor({ timeout: waits.seen });
      return true;
    } catch {
      await loadMore(page);
      return (await ownPart(page, urn).count()) > 0;
    }
  }

  /**
   * A failure before the click, as the replies and the hides take it: nothing was done there. NotReached when it may
   * go later (the page not loading, a switch, a block); Refused, with the page's picture, otherwise.
   */
  async function notDone(err: unknown, page: Page, shot: Shot, no: 'switch' | 'cap' | null, capRefuses: boolean): Promise<Error> {
    if (err instanceof NotReached) return err;
    if (err instanceof NotSetUp) return new NotReached(err.message);
    if (err instanceof KillSwitchOn) {
      if (no === 'cap') return capRefuses ? new Refused(capNote()) : new NotReached(capNote());
      return new NotReached('مفتاح الإيقاف اشتغل، أو لينكدإن اتقفلت من البورد، قبل الضغط');
    }
    if (err instanceof MayHavePublished) return new Error(`${err.message}${picture(err.screenshot)}`);
    if (err instanceof PlatformBlocked) return new NotReached(err.message);
    try {
      await checkBlock(page, shot);
    } catch (blocked) {
      return new NotReached(reason(blocked));
    }
    const why = err instanceof NothingPublished ? err.message.replace(/^ما اتنشرش على لينكدإن: /, '') : reason(err);
    const file = err instanceof NothingPublished && err.screenshot ? err.screenshot : await shot();
    return new Refused(`${why}${picture(file)}`);
  }

  /**
   * Deletes a comment as the page: its menu's Delete, then the dialog's, through the publishers' click. 'gone' when it
   * is not there; an error after the click is a plain one (it may be deleted).
   */
  async function deleteComment(page: Page, urn: string, shot: Shot, go: ReturnType<typeof goAhead> | null, capRefuses: boolean): Promise<'hidden' | 'gone'> {
    try {
      if (!(await findComment(page, urn, shot))) return 'gone';
      await actAsPage(page);
      await pause();
      await ownPart(page, urn).getByRole('button', { name: UI.options }).first().click({ timeout: waits.step });
      const item = page.getByRole('menuitem', { name: UI.delete, exact: true });
      try {
        await item.waitFor({ timeout: waits.step });
      } catch {
        await page.keyboard.press('Escape').catch(() => undefined);
        throw new Refused(`قايمة التعليق على لينكدإن مفيهاش ${UI.delete} (يمكن الحساب مش أدمن على الصفحة، أو لينكدإن غيّر القايمة)`);
      }
      await item.click({ timeout: waits.step });
      const dialog = page.getByRole('dialog', { name: UI.deleteDialog });
      await dialog.waitFor({ timeout: waits.step });
      await pause();
      await publishClick(dialog.getByRole('button', { name: UI.delete, exact: true }), go?.stillGo, { what: UI.delete, site: 'لينكدإن', timeout: waits.step, shot });
    } catch (err) {
      throw await notDone(err, page, shot, go?.no() ?? null, capRefuses);
    }
    // The click landed: from here it may be deleted.
    try {
      await ownPart(page, urn).first().waitFor({ state: 'detached', timeout: waits.done });
    } catch (err) {
      throw new Error(`لينكدإن ماأكدش المسح بعد زرار ${UI.delete}: ${reason(err)}${picture(await shot())}`);
    }
    return 'hidden';
  }

  /** The page's comments that were not there before, once LinkedIn took the reply: its URN, or null when not seen */
  async function newReply(page: Page, editor: ElementHandle, before: ReadonlySet<string>, text: string): Promise<string | null> {
    const until = Date.now() + waits.done;
    let cleared: number | null = null;
    for (;;) {
      const fresh = (await seen(page)).find((c) => c.badge && !before.has(c.urn));
      if (fresh) return fresh.urn;
      if (cleared === null) {
        const still = await editor.evaluate((el, typed) => el.isConnected && (el.textContent ?? '').replace(/\s+/g, '').includes(typed), squeeze(text)).catch(() => false);
        if (!still) cleared = Date.now();
      }
      if (cleared !== null && Date.now() > cleared + waits.seen) return null;
      if (Date.now() > until) throw new Error('الرد فضل في الخانة');
      await page.waitForTimeout(500);
    }
  }

  // ---- The hides and the replies

  const hide: Hide = async (commentId) => {
    if (left() <= 0) throw new Refused(capNote());
    const link = commentPost(commentId);
    if (!link) throw new Refused(`رقم التعليق على لينكدإن مش مفهوم: ${commentId}`);
    return use('linkedin-delete', async (page, shot) => {
      try {
        await open(page, link, shot);
      } catch (err) {
        throw await notDone(err, page, shot, null, true);
      }
      return deleteComment(page, commentId, shot, goAhead(), true);
    });
  };

  const client: LinkedInComments['client'] = {
    held: () => (left() <= 0 ? capNote() : null),
    async send(reply) {
      const link = commentPost(reply.about);
      if (!link) throw new Refused(`رقم التعليق على لينكدإن مش مفهوم: ${reply.about}`);
      return use(`linkedin-reply-${reply.id}`, async (page, shot) => {
        const go = goAhead();
        let editor: ElementHandle;
        const before = new Set<string>();
        try {
          await open(page, link, shot);
          if (!(await findComment(page, reply.about, shot))) throw new Refused('التعليق مبقاش موجود على لينكدإن');
          for (const c of await seen(page)) if (c.badge) before.add(c.urn);
          await actAsPage(page);
          await pause();
          await ownPart(page, reply.about).getByRole('button', { name: UI.reply, exact: true }).first().click({ timeout: waits.step });
          // The reply's editor takes the focus, holding a mention of whom it answers; the text goes in after it.
          const focused = page.locator('[contenteditable="true"]:focus');
          await focused.waitFor({ timeout: waits.step });
          editor = (await focused.elementHandle({ timeout: waits.step }))!;
          await page.keyboard.insertText(reply.text);
          if (!squeeze(await editor.innerText()).endsWith(squeeze(reply.text))) throw new Error('الرد اللي اتكتب في لينكدإن مش زي الرد المعتمد');
          await editor.evaluate((el) => el.setAttribute('data-tendershare-reply', ''));
          // Its send button sits beside its photo button, in the smallest part holding both.
          const box = page
            .locator('form, div')
            .filter({ has: page.locator('[data-tendershare-reply]') })
            .filter({ has: page.getByRole('button', { name: UI.photo, exact: true }) })
            .last();
          await pause();
          await publishClick(box.getByRole('button', { name: UI.send }), go.stillGo, { what: UI.reply, site: 'لينكدإن', timeout: waits.step, shot });
        } catch (err) {
          throw await notDone(err, page, shot, go.no(), false);
        }
        // The click landed: from here a failure may have sent it (ADR-079).
        try {
          return await newReply(page, editor, before, reply.text);
        } catch (err) {
          throw new Error(`لينكدإن ماأكدش الرد بعد زرار ${UI.reply}: ${reason(err)}${picture(await shot())}`);
        }
      });
    },
    // The admin's own delete from the bot: not counted in the cap, and it goes with the kill switch on.
    async remove(sentId) {
      const link = commentPost(sentId);
      if (!link) throw new Refused(`رقم الرد على لينكدإن مش مفهوم: ${sentId}`);
      await use('linkedin-delete', async (page, shot) => {
        try {
          await open(page, link, shot);
        } catch (err) {
          throw await notDone(err, page, shot, null, true);
        }
        return deleteComment(page, sentId, shot, null, true);
      });
    },
  };

  return {
    read,
    hide,
    client,
    stop() {
      stopped = true;
    },
  };
}
