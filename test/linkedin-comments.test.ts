import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Api } from 'grammy';
import { type Browser as Chromium, type BrowserContext, chromium, type Request, type Route } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NotReached, Refused } from '../src/engine/comments/calls.ts';
import { createComments } from '../src/engine/comments/comments.ts';
import { createHides, type Hide } from '../src/engine/comments/hides.ts';
import { commentPost, createLinkedInComments, linkedInTime } from '../src/engine/comments/linkedin.ts';
import { type Client, createReplies, type ReplyRow, type ReplyWriter } from '../src/engine/comments/replies.ts';
import { createCommentStore, NotSetUp } from '../src/engine/comments/store.ts';
import type { Logger } from '../src/engine/logger.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { createBrowser } from '../src/engine/publish/browser.ts';
import { createPublishing, PlatformBlocked } from '../src/engine/publish/publisher.ts';
import type { AdminText } from '../src/engine/telegram/bot.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';
import { TOKEN } from './fixtures/telegram.ts';

// Made up for the tests: no real page, post, member or person.
const SITE = 'https://www.linkedin.com';
const PAGE_ID = '100200300';
const PAGE_NAME = 'Test Tenders - مناقصات تجربة';
const MEMBER = { path: '/in/admin-member-test', name: 'Admin Member' };
const SHARE = '7400000000000000001';
const ACTIVITY = '7400000000000000002';
const POST_LINK = `${SITE}/feed/update/urn:li:share:${SHARE}/`;
const NOW = new Date('2026-11-27T12:00:00Z');
const DAY = 24 * 60 * 60_000;
const ADMIN = '111';
const ANSWER = 'آخر موعد يوم الثلاثاء 15 ديسمبر 2026';

/** A LinkedIn ID made at `iso`: its top bits are the milliseconds */
const idAt = (iso: string, n: number) => String((BigInt(Date.parse(iso)) << 22n) + BigInt(n));
const urnOf = (id: string) => `urn:li:comment:(activity:${ACTIVITY},${id})`;
const squeeze = (text: string) => text.replace(/\s+/g, '');

const SARA = idAt('2026-11-27T10:10:00.000Z', 1);
const OMAR = idAt('2026-11-27T10:20:00.000Z', 2);
const MONA = idAt('2026-11-27T10:30:00.000Z', 3);
const PAGE_REPLY = idAt('2026-11-27T10:40:00.000Z', 4);
const PAGE_COMMENT = idAt('2026-11-27T10:50:00.000Z', 5);
const MEMBER_COMMENT = idAt('2026-11-27T11:00:00.000Z', 6);

let savedTz: string | undefined;
let chromiumBrowser: Chromium;
beforeAll(async () => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
  chromiumBrowser = await chromium.launch();
});
afterAll(async () => {
  await chromiumBrowser.close();
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * The addresses of requests the fake did not answer, such as the request after a redirect it sent: those reach the
 * real site, and a slow network then fails the test (FIX-24). Every test ends with none.
 */
const leaked: string[] = [];
afterEach(() => {
  expect(leaked.splice(0), 'requests that reached the real LinkedIn').toEqual([]);
});
/** Records the context's requests that `answered` does not hold */
function watchLeaks(context: BrowserContext, answered: WeakSet<Request>): void {
  const check = (request: Request) => {
    if (!answered.has(request)) leaked.push(request.url());
  };
  context.on('response', (response) => check(response.request()));
  context.on('requestfailed', check);
}
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-linkedin-comments-'));
  dirs.push(dir);
  return dir;
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('it did not fail');
}

/** A comment on the fake post */
interface FakeComment {
  id: string;
  /** The thread's first comment, by ID, for a reply */
  parent?: string;
  /** The author's link */
  author: string;
  name: string;
  /** The "Author" badge: the page's own */
  badge?: boolean;
  text: string;
  /** Whom it answers, as LinkedIn starts a reply */
  mention?: string;
  /** Shown only after "Load more comments" */
  later?: boolean;
}

const people = {
  sara: { id: SARA, author: `${SITE}/in/sara-test/`, name: 'Sara Test', text: 'آخر ميعاد إمتى؟' },
  omar: { id: OMAR, parent: SARA, author: `${SITE}/in/omar-test/`, name: 'Omar Test', mention: 'Sara Test', text: 'وأنا كمان عايز أعرف' },
  mona: { id: MONA, author: `${SITE}/in/mona-test/`, name: 'Mona Test', text: 'شكرًا على المناقصة' },
  pageReply: { id: PAGE_REPLY, parent: SARA, author: `${SITE}/company/${PAGE_ID}/`, name: PAGE_NAME, badge: true, mention: 'Sara Test', text: 'الميعاد في البوست' },
  pageComment: { id: PAGE_COMMENT, author: `${SITE}/company/${PAGE_ID}/`, name: PAGE_NAME, text: 'تابعونا' },
  member: { id: MEMBER_COMMENT, author: `${SITE}${MEMBER.path}/`, name: MEMBER.name, text: 'تعليق من حساب الأدمن' },
} satisfies Record<string, FakeComment>;

/** LinkedIn's security check, at its own address */
const CHECKPOINT_HTML = `<!doctype html><html lang="en"><head><script>history.replaceState(null, '', '/checkpoint/challenge/test');</script></head>
<body><h1>Let’s do a quick security check</h1></body></html>`;

interface Site {
  /** The page's language; `en` by default */
  lang?: string;
  /** The post's page sends to a security check */
  checkpoint?: boolean;
  /** The post's page shows no post */
  noPost?: boolean;
  /** The post's page is shown as to a visitor, as when LinkedIn logged the browser out (FIX-23) */
  visitor?: boolean;
  /** The comments have no componentkey, as when LinkedIn changed its page */
  changed?: boolean;
  /** A comment's menu has no Delete */
  noDelete?: boolean;
  /** The reply editor's send button's name; Reply by default */
  sendName?: string;
  /** LinkedIn does not take the reply: the editor stays, with an error */
  replyFails?: boolean;
  /** The page has no link to the logged-in member's profile */
  noMember?: boolean;
}

/**
 * A stand-in for a LinkedIn post's page, with the roles, names and attributes the comments look for (read from the
 * real page on 2026-12-11): the comments and their replies, "Switch to different account", a comment's menu and its
 * Delete dialog, and a comment's Reply editor. Who acts (the member or the page), the replies sent and the comments
 * deleted are recorded on the server.
 */
function fakeLinkedIn(start: FakeComment[] = [], site: Site = {}) {
  const comments = [...start];
  const replies: { about: string; thread: string; text: string; as: string }[] = [];
  const deletes: { urn: string; as: string }[] = [];
  let as: 'member' | 'page' = 'member';
  let saves = 0;
  let opens = 0;
  let made = 0;
  const key = site.changed ? 'data-key' : 'componentkey';

  const commentHtml = (c: FakeComment): string => {
    const urn = urnOf(c.id);
    const thread = urnOf(c.parent ?? c.id);
    return `<div ${key}="replaceableComment_${urn}"><article ${key}="CommentComponentReference_${urn}">
<a href="${c.author}" aria-label="View ${c.name}’s profile">صورة</a>
<a href="${c.author}"><p><span><span>${c.name}</span><span aria-hidden="true">${c.name}</span></span></p>${c.badge ? '<p>Author</p>' : ''}<p>Headline</p></a>
<span data-testid="expandable-text-box">${c.mention ? `<a href="${SITE}/in/someone-test/">${c.mention}</a> ` : ''}${c.text}</span>
<button aria-label="View more options for ${c.name}’s comment." data-menu="${urn}">…</button>
<button>Like</button>
<button data-reply="${urn}" data-thread="${thread}" data-name="${c.name}" data-author="${c.author}">Reply</button>
<div data-replies>${comments
      .filter((k) => k.parent === c.id)
      .map(commentHtml)
      .join('')}</div>
</article></div>`;
  };

  // The page's script: its menus and dialogs, as plain browser JS.
  const script = () => `
const AS = { now: ${JSON.stringify(as)} };
const SEND = ${JSON.stringify(site.sendName ?? 'Reply')};
const NO_DELETE = ${site.noDelete ? 'true' : 'false'};
const PAGE_NAME = ${JSON.stringify(PAGE_NAME)};
let titles = 0;
function dialog(title, inner, z) {
  const d = document.createElement('div');
  const id = 'title' + titles++;
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-labelledby', id);
  d.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:' + z;
  d.innerHTML = '<h2 id="' + id + '">' + title + '</h2>' + inner;
  document.body.append(d);
  return d;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('[role=menu]').forEach((m) => m.remove());
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'switch') {
    const d = dialog('Comment, react, and repost as', '<input type="radio" name="as" value="member" aria-label="Select Admin Member">'
      + '<input type="radio" name="as" value="page" aria-label="Select ' + PAGE_NAME + '">'
      + '<button data-cancel>Cancel</button><button data-save disabled>Save</button>', 50);
    d.querySelector('[value="' + AS.now + '"]').checked = true;
    d.querySelectorAll('input').forEach((r) => r.addEventListener('change', () => { d.querySelector('[data-save]').disabled = r.value === AS.now; }));
    d.querySelector('[data-cancel]').onclick = () => d.remove();
    d.querySelector('[data-save]').onclick = async () => {
      const value = d.querySelector('input:checked').value;
      await fetch('/__as', { method: 'POST', body: value });
      AS.now = value;
      d.remove();
    };
  } else if (b.id === 'more') {
    setTimeout(() => {
      document.getElementById('comments').append(document.getElementById('later').content.cloneNode(true));
      b.remove();
    }, 100);
  } else if (b.dataset.menu) {
    const urn = b.dataset.menu;
    const m = document.createElement('div');
    m.setAttribute('role', 'menu');
    m.style.cssText = 'position:fixed;top:0;left:0;z-index:60;background:#fff';
    m.innerHTML = '<div role="menuitem" tabindex="0">Copy link to comment</div>'
      + (NO_DELETE ? '' : '<div role="menuitem" tabindex="0" data-delete-item>Delete</div>')
      + '<div role="menuitem" tabindex="0">Report</div>';
    document.body.append(m);
    const item = m.querySelector('[data-delete-item]');
    if (item) item.onclick = () => {
      m.remove();
      const d = dialog('Delete comment?', '<p>Are you sure you want to delete this comment?</p><button aria-label="Dismiss">x</button>'
        + '<button data-cancel>Cancel</button><button data-delete>Delete</button>', 70);
      d.querySelector('[data-cancel]').onclick = () => d.remove();
      d.querySelector('[data-delete]').onclick = async () => {
        await fetch('/__delete', { method: 'POST', body: urn });
        d.remove();
        document.querySelector('[componentkey="replaceableComment_' + urn + '"]').remove();
      };
    };
  } else if (b.dataset.reply) {
    const old = document.getElementById('replyBox');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'replyBox';
    box.innerHTML = '<div contenteditable="true" role="textbox" aria-label="Text editor for creating content"><a href="' + b.dataset.author + '">'
      + b.dataset.name + '</a>&nbsp;</div><div><button>Emoji</button><button>Share photo</button></div><button data-send>' + SEND + '</button>';
    document.querySelector('[componentkey="replaceableComment_' + b.dataset.thread + '"]').append(box);
    const editor = box.firstElementChild;
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    box.querySelector('[data-send]').onclick = async () => {
      const res = await fetch('/__reply', { method: 'POST', body: JSON.stringify({ about: b.dataset.reply, thread: b.dataset.thread, text: editor.innerText }) });
      if (!res.ok) {
        box.append('Something went wrong');
        return;
      }
      const html = await res.text();
      box.remove();
      document.querySelector('[componentkey="CommentComponentReference_' + b.dataset.thread + '"] [data-replies]').insertAdjacentHTML('beforeend', html);
    };
  }
});`;

  const postHtml = () => {
    const top = comments.filter((c) => !c.parent);
    const later = top.filter((c) => c.later);
    return `<!doctype html><html lang="${site.lang ?? 'en'}"><head><meta charset="utf-8"></head><body>
<header>${site.noMember ? '' : `<a href="${SITE}${MEMBER.path}/" aria-label="View ${MEMBER.name}’s profile">Me</a>`}</header>
<button aria-label="Open control menu for post by ${PAGE_NAME}">…</button>
<p>كابشن لينكدإن</p>
<button aria-label="Comment">${comments.length} comments</button>
<div><div contenteditable="true" role="textbox" aria-label="Text editor for creating content"></div><div><button>Emoji</button><button>Share photo</button></div></div>
<button id="switch">Switch to different account</button>
<div id="comments">${top
      .filter((c) => !c.later)
      .map(commentHtml)
      .join('')}</div>
${later.length > 0 ? `<button id="more">Load more comments</button><template id="later">${later.map(commentHtml).join('')}</template>` : ''}
<script>${script()}</script></body></html>`;
  };

  const page = (body: string) => ({ contentType: 'text/html; charset=utf-8', body });
  const answered = new WeakSet<Request>();
  const handle = async (route: Route) => {
    answered.add(route.request());
    const request = route.request();
    const url = new URL(request.url());
    const body = request.postData() ?? '';
    if (url.pathname === '/__as') {
      as = body === 'page' ? 'page' : 'member';
      saves++;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/__delete') {
      deletes.push({ urn: body, as });
      // The comment goes with its replies.
      for (let i = comments.length - 1; i >= 0; i--) {
        const c = comments[i]!;
        if (urnOf(c.id) === body || (c.parent !== undefined && urnOf(c.parent) === body)) comments.splice(i, 1);
      }
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/__reply') {
      if (site.replyFails) return route.fulfill({ status: 500, body: '' });
      const { about, thread, text } = JSON.parse(body) as { about: string; thread: string; text: string };
      replies.push({ about, thread, text, as });
      const id = idAt('2026-11-27T12:00:00.000Z', 900 + made++);
      const parent = /,(\d+)\)$/.exec(thread)![1]!;
      const c: FakeComment =
        as === 'page'
          ? { id, parent, author: `${SITE}/company/${PAGE_ID}/`, name: PAGE_NAME, badge: true, text }
          : { id, parent, author: `${SITE}${MEMBER.path}/`, name: MEMBER.name, text };
      comments.push(c);
      return route.fulfill(page(commentHtml(c)));
    }
    if (url.pathname === `/feed/update/urn:li:share:${SHARE}/` || url.pathname === `/feed/update/urn:li:activity:${ACTIVITY}/`) {
      // LinkedIn sends a browser it doubts to its security check. The request after a redirect is not routed but goes
      // to the real site (FIX-24), so the page moves to the check's address itself.
      if (site.checkpoint) return route.fulfill(page(CHECKPOINT_HTML));
      if (site.visitor) return route.fulfill(page(visitorHtml()));
      if (!site.noPost) return route.fulfill(page(postHtml()));
    }
    if (url.pathname.startsWith('/feed/update/')) return route.fulfill(page('<!doctype html><html lang="en"><body><h1>This post cannot be displayed</h1></body></html>'));
    return route.fulfill({ status: 404, body: '' });
  };

  const browser = createBrowser(async (): Promise<BrowserContext> => {
    opens++;
    const context = await chromiumBrowser.newContext();
    await context.route(`${SITE}/**`, handle);
    watchLeaks(context, answered);
    return context;
  });
  return { browser, comments, replies, deletes, saves: () => saves, opens: () => opens, as: () => as };
}

/**
 * A LinkedIn post as a visitor sees it, built like the real one read on 2026-12-21 (FIX-23): LinkedIn's visitor header
 * with Sign in and Join now, Like and Comment as links to its sign-up, and its "Sign in to view more content" box. The
 * address stays the page's own. In Arabic, LinkedIn's names change but its links do not.
 */
function visitorHtml(lang = 'en'): string {
  const [signIn, join, more] = lang === 'en' ? ['Sign in', 'Join now', 'Sign in to view more content'] : ['تسجيل الدخول', 'انضم الآن', 'تسجيل الدخول لعرض مزيد من المحتوى'];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"></head><body>
<header><nav><a href="https://www.linkedin.com/signup/cold-join?trk=public_post_nav-header-join">${join}</a>
<a href="https://www.linkedin.com/login?fromSignIn=true&trk=public_post_nav-header-signin">${signIn}</a></nav></header>
<main><h1>Tender Egypt - مناقصات مصر’s Post</h1><p>كابشن لينكدإن</p>
<a href="https://www.linkedin.com/signup/cold-join?trk=public_post_like-cta">Like</a>
<a href="https://www.linkedin.com/signup/cold-join?trk=public_post_comment-cta">Comment</a></main>
<div role="dialog"><h2>${more}</h2><a href="https://www.linkedin.com/signup/cold-join">${join}</a></div>
</body></html>`;
}

/** A database with `posts` LinkedIn posts published at 10:00 Cairo; the first on the fake post's link unless `link` says otherwise */
function world(o: { posts?: number; link?: string } = {}) {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const targets: number[] = [];
  for (let i = 0; i < (o.posts ?? 1); i++) {
    const id = posts.create(ready({ captions: { linkedin: 'كابشن لينكدإن' }, items: [{ kind: 'tender', id: String(501 + i) }], targets: [{ platform: 'linkedin', at: '2026-11-27T10:00' }] }));
    const targetId = posts.get(id)!.targets[0]!.id;
    publishedAt(db, targetId, '2026-11-27T08:00:00.000Z', i === 0 ? (o.link ?? POST_LINK) : `${SITE}/feed/update/urn:li:share:74000000000000009${i}0/`);
    targets.push(targetId);
  }
  const logs: string[] = [];
  const alerts: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  return { db, posts, targets, logs, alerts, log, alert: (text: string) => void alerts.push(text) };
}

/** The comments on the world's posts in a fake LinkedIn, with no pauses and short waits */
function setup(start: FakeComment[] = [], site: Site = {}, o: { posts?: number; link?: string; perDay?: number; reads?: number; random?: () => number } = {}) {
  const w = world(o);
  const fake = fakeLinkedIn(start, site);
  let clock = NOW;
  let pauses = 0;
  // The day's first read time is the moment it is picked, unless `random` says otherwise.
  const make = () => createLinkedInComments({
    db: w.db,
    posts: w.posts,
    log: w.log,
    alert: w.alert,
    browser: fake.browser,
    pageId: PAGE_ID,
    screenshotDir: tempDir(),
    perDay: o.perDay ?? 5,
    readsPerDay: o.reads ?? 1,
    checkEvery: 5,
    random: o.random ?? (() => 0),
    pause: async () => {
      pauses++;
    },
    waits: { step: 5_000, done: 2_000, seen: 1_000 },
    now: () => clock,
  });
  let linkedin = make();
  const store = createCommentStore(w.db, () => clock);
  const list = () => w.posts.publishedBetween(new Date(clock.getTime() - 7 * DAY), new Date(clock.getTime() + 60_000));
  return {
    ...w,
    fake,
    get linkedin() {
      return linkedin;
    },
    /** A start of the program: a new reader on the same database */
    restart: () => void (linkedin = make()),
    store,
    read: () => linkedin.read(list(), store),
    at: (iso: string) => (clock = new Date(iso)),
    later: (ms: number) => (clock = new Date(clock.getTime() + ms)),
    pauses: () => pauses,
    kept: () => w.db.prepare('SELECT comment_id, target_id, post_id, parent_id, author_id, author_name, text, created_at FROM comments ORDER BY id').all() as Record<string, unknown>[],
    cap: () => (w.db.prepare('SELECT value FROM settings_state WHERE key = ?').get('linkedin actions') as { value: string } | undefined)?.value ?? null,
    reads: () => (w.db.prepare('SELECT value FROM settings_state WHERE key = ?').get('linkedin reads') as { value: string } | undefined)?.value ?? null,
  };
}

/** A reply as the replies send it */
const row = (about: string, text: string, id = 1): ReplyRow & { text: string } => ({
  id,
  kind: 'ai',
  state: 'sending',
  text,
  why: null,
  suggested: null,
  auto: 0,
  sent_id: null,
  platform: 'linkedin',
  about,
  parent_id: null,
  post_id: 1,
  target_id: 1,
  author_name: null,
  said: '',
  created_at: NOW.toISOString(),
  sender_id: null,
  link: null,
  last_at: null,
});

/** A comment kept on the world's first post, as the comments' check keeps it, sorted */
function keepComment(w: ReturnType<typeof world>, sort: string, text = 'آخر ميعاد إمتى؟'): number {
  const at = '2026-11-27T11:50:00.000Z';
  const result = w.db
    .prepare(
      `INSERT INTO comments (platform, comment_id, target_id, post_id, parent_id, author_id, author_name, text, created_at, kept_at, sort, sorted_at, sort_tries)
       VALUES ('linkedin', ?, ?, 1, NULL, '/in/sara-test', 'Sara Test', ?, ?, ?, ?, ?, 1)`,
    )
    .run(urnOf(SARA), w.targets[0]!, text, at, at, sort, at);
  return Number(result.lastInsertRowid);
}

describe('ENG-04 the LinkedIn comments through the browser', { timeout: 30_000 }, () => {
  it('ENG-04 a comment URN gives its post page, and its ID gives when it was made', () => {
    expect(commentPost(urnOf(SARA))).toBe(`${SITE}/feed/update/urn:li:activity:${ACTIVITY}/`);
    expect(commentPost('urn:li:comment:(urn:li:ugcPost:7400000000000000009,7400000000000000010)')).toBe(`${SITE}/feed/update/urn:li:ugcPost:7400000000000000009/`);
    expect(commentPost('2000002_77')).toBeNull();
    expect(linkedInTime(idAt('2026-11-27T10:10:00.000Z', 5)).toISOString()).toBe('2026-11-27T10:10:00.000Z');
  });

  it("RV107-01 PUB-11: while the program's browser is shown to the admin, no read waits for it and a reply is not reached", async () => {
    const s = setup([people.sara]);
    expect(s.fake.browser.show('لينكدإن', `${SITE}/`)).toBe(true);
    expect(await s.read()).toBeNull();
    expect(s.kept()).toEqual([]);
    expect(await failure(s.linkedin.client.send(row(urnOf(SARA), 'أهلًا')))).toBeInstanceOf(NotReached);
    expect(s.fake.replies).toEqual([]);
    s.fake.browser.closeWindow();
    expect(await s.read()).toBe(1);
  });

  it('ENG-04 reads the comments and replies of a published post, loads the hidden ones, and leaves out the page and the admin member', async () => {
    const s = setup([people.sara, people.omar, people.pageReply, people.pageComment, people.member, { ...people.mona, later: true }]);
    expect(await s.read()).toBe(3);
    const target = s.targets[0]!;
    expect(s.kept()).toEqual([
      { comment_id: urnOf(SARA), target_id: target, post_id: 1, parent_id: null, author_id: '/in/sara-test', author_name: 'Sara Test', text: 'آخر ميعاد إمتى؟', created_at: '2026-11-27T10:10:00.000Z' },
      // A reply's leading mention of whom it answers is not its text.
      { comment_id: urnOf(OMAR), target_id: target, post_id: 1, parent_id: urnOf(SARA), author_id: '/in/omar-test', author_name: 'Omar Test', text: 'وأنا كمان عايز أعرف', created_at: '2026-11-27T10:20:00.000Z' },
      { comment_id: urnOf(MONA), target_id: target, post_id: 1, parent_id: null, author_id: '/in/mona-test', author_name: 'Mona Test', text: 'شكرًا على المناقصة', created_at: '2026-11-27T10:30:00.000Z' },
    ]);
    // The post's count, replies included, is its mark.
    expect(s.store.mark(target)).toBe('6');
    expect(s.fake.opens()).toBe(1);
    expect(s.alerts).toEqual([]);
  });

  it('ENG-09 the comments are read once a Cairo day at a random time from then to 22:00, kept so a restart reads nothing more', async () => {
    // Picked at 14:00 Cairo: halfway to 21:55, the last time a check every 5 minutes still comes before 22:00, is 17:57.
    const s = setup([people.sara], {}, { random: () => 0.5 });
    expect(await s.read()).toBeNull();
    expect(JSON.parse(s.reads()!)).toEqual({ day: '2026-11-27', times: [17 * 60 + 57], done: 0 });
    s.at('2026-11-27T15:56:00Z');
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(0);
    s.at('2026-11-27T15:57:00Z');
    expect(await s.read()).toBe(1);
    expect(s.fake.opens()).toBe(1);
    s.fake.comments.push(people.mona);
    s.later(60 * 60_000);
    expect(await s.read()).toBeNull();
    s.restart();
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(1);
    // The next day, picked at 08:00: from 10:00, halfway to 21:55 is 15:57.
    s.at('2026-11-28T06:00:00Z');
    expect(await s.read()).toBeNull();
    expect(JSON.parse(s.reads()!)).toEqual({ day: '2026-11-28', times: [15 * 60 + 57], done: 0 });
    s.at('2026-11-28T13:57:00Z');
    expect(await s.read()).toBe(1);
    expect(s.fake.opens()).toBe(2);
  });

  it('ENG-09 twice a day the reads are two, 3 hours apart and a check more, so a read a check late is still 3 hours from the next', async () => {
    const twice = setup([people.sara], {}, { reads: 2 });
    twice.at('2026-11-28T06:00:00Z');
    expect(await twice.read()).toBeNull();
    expect(JSON.parse(twice.reads()!).times).toEqual([10 * 60, 13 * 60 + 5]);
    twice.at('2026-11-28T08:00:00Z');
    expect(await twice.read()).toBe(1);
    twice.at('2026-11-28T08:05:00Z');
    expect(await twice.read()).toBeNull();
    twice.at('2026-11-28T11:05:00Z');
    expect(await twice.read()).toBe(0);
    expect(twice.fake.opens()).toBe(2);
  });

  it('ENG-09 RV111-01 times missed make one read, and the next waits until 3 hours after it', async () => {
    const s = setup([people.sara], {}, { reads: 2 });
    s.at('2026-11-28T06:00:00Z');
    expect(await s.read()).toBeNull();
    // The program off from before 10:00 to 12:55: the 10:00 read is taken then, and 13:05 waits until 15:55.
    s.at('2026-11-28T10:55:00Z');
    expect(await s.read()).toBe(1);
    s.at('2026-11-28T11:05:00Z');
    expect(await s.read()).toBeNull();
    s.at('2026-11-28T13:50:00Z');
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(1);
    s.at('2026-11-28T13:55:00Z');
    expect(await s.read()).toBe(0);
    expect(s.fake.opens()).toBe(2);

    // Both times gone: one read.
    const both = setup([people.sara], {}, { reads: 2 });
    both.at('2026-11-28T06:00:00Z');
    expect(await both.read()).toBeNull();
    both.at('2026-11-28T12:00:00Z');
    expect(await both.read()).toBe(1);
    both.later(5 * 60_000);
    expect(await both.read()).toBeNull();
    expect(both.fake.opens()).toBe(1);
  });

  it('ENG-09 RV111-04 the last time a day can pick is one a check still comes to before 22:00; none after 22:00, fewer when the day is short', async () => {
    const late = setup([people.sara], {}, { random: () => 0.999 });
    late.at('2026-11-28T06:00:00Z');
    expect(await late.read()).toBeNull();
    expect(JSON.parse(late.reads()!).times).toEqual([21 * 60 + 54]);
    late.at('2026-11-28T19:55:00Z');
    expect(await late.read()).toBe(1);

    // The program off from before 21:54 to 22:00: no read that day.
    const off = setup([people.sara], {}, { random: () => 0.999 });
    off.at('2026-11-28T06:00:00Z');
    expect(await off.read()).toBeNull();
    off.at('2026-11-28T20:00:00Z');
    expect(await off.read()).toBeNull();
    expect(off.fake.opens()).toBe(0);

    // Picked at 20:00, two reads 3 hours apart do not fit before 22:00: one is read.
    const short = setup([people.sara], {}, { reads: 2 });
    short.at('2026-11-27T18:00:00Z');
    expect(await short.read()).toBe(1);
    expect(JSON.parse(short.reads()!).times).toEqual([20 * 60]);
    short.at('2026-11-27T19:55:00Z');
    expect(await short.read()).toBeNull();
    expect(short.fake.opens()).toBe(1);
  });

  it('ENG-09 RV112-01 a read that waits for the browser counts its 3 hours from when it starts', async () => {
    const s = setup([people.sara], {}, { reads: 2 });
    s.at('2026-11-28T06:00:00Z');
    expect(await s.read()).toBeNull();
    // 10:00 and 13:05; a post being published holds the browser until 10:10.
    let release = () => {};
    let held = () => {};
    const holding = new Promise<void>((done) => (held = done));
    const busy = s.fake.browser.use(
      () =>
        new Promise<void>((done) => {
          release = done;
          held();
        }),
    );
    await holding;
    s.at('2026-11-28T08:00:00Z');
    const first = s.read();
    s.at('2026-11-28T08:10:00Z');
    release();
    await busy;
    expect(await first).toBe(1);
    s.at('2026-11-28T11:05:00Z');
    expect(await s.read()).toBeNull();
    s.at('2026-11-28T11:10:00Z');
    expect(await s.read()).toBe(0);
  });

  it('ENG-09 RV112-02 a day first asked at its last check before 22:00 still reads then', async () => {
    const s = setup([people.sara]);
    s.at('2026-11-28T19:55:00Z');
    expect(await s.read()).toBe(1);
    expect(JSON.parse(s.reads()!).times).toEqual([21 * 60 + 55]);
    // At 22:00 a day picks nothing.
    const late = setup([people.sara]);
    late.at('2026-11-28T20:00:00Z');
    expect(await late.read()).toBeNull();
    expect(JSON.parse(late.reads()!).times).toEqual([]);
  });

  it('ENG-09 RV111-06 a read that fails is not read again at the next checks or after a restart, only at the next time', async () => {
    // The post's page does not show it at the first time, and does later.
    const site: Site = { noPost: true };
    const s = setup([people.sara], site, { reads: 2 });
    s.at('2026-11-28T06:00:00Z');
    expect(await s.read()).toBeNull();
    s.at('2026-11-28T08:00:00Z');
    expect(await failure(s.read())).toBeInstanceOf(NotSetUp);
    site.noPost = false;
    s.at('2026-11-28T08:05:00Z');
    expect(await s.read()).toBeNull();
    s.restart();
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(1);
    s.at('2026-11-28T11:05:00Z');
    expect(await s.read()).toBe(1);
    expect(s.fake.opens()).toBe(2);
  });

  it('ENG-09 RV111-03 a read whose turn at the browser comes at 22:00 or later opens no post', async () => {
    const s = setup([people.sara], {}, { random: () => 0.999 });
    s.at('2026-11-28T06:00:00Z');
    expect(await s.read()).toBeNull();
    // A post being published holds the browser past 22:00.
    let release = () => {};
    let held = () => {};
    const holding = new Promise<void>((done) => (held = done));
    const busy = s.fake.browser.use(
      () =>
        new Promise<void>((done) => {
          release = done;
          held();
        }),
    );
    await holding;
    s.at('2026-11-28T19:55:00Z');
    const read = s.read();
    s.at('2026-11-28T20:01:00Z');
    release();
    await busy;
    expect(await read).toBeNull();
    expect(s.kept()).toEqual([]);
  });

  it('ENG-09 with LINKEDIN_COMMENT_READS_PER_DAY 0 no comment is read and no time is picked', async () => {
    const s = setup([people.sara], {}, { reads: 0 });
    expect(await s.read()).toBeNull();
    s.later(DAY);
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(0);
    expect(s.reads()).toBeNull();
  });

  it('ENG-04 opens no browser when LinkedIn is switched off, the program stops, or the post has no post link', async () => {
    const off = setup([people.sara]);
    off.posts.setPlatformSwitch('linkedin', false);
    expect(await off.read()).toBeNull();
    const stopped = setup([people.sara]);
    stopped.linkedin.stop();
    expect(await stopped.read()).toBeNull();
    // The admin posts page stands in when the publisher could not read the post's link.
    const admin = setup([people.sara], {}, { link: `${SITE}/company/${PAGE_ID}/admin/page-posts/published/` });
    expect(await admin.read()).toBeNull();
    expect([off.fake.opens(), stopped.fake.opens(), admin.fake.opens()]).toEqual([0, 0, 0]);
  });

  it('ENG-04 a page whose comments cannot be found is NotSetUp with its picture, the picture only while not told yet', async () => {
    const s = setup([people.sara], { changed: true });
    const err = await failure(s.read());
    expect(err).toBeInstanceOf(NotSetUp);
    expect(err.message).toContain('صفحة البوست على لينكدإن اتغيرت: بتقول إن عليه 1 تعليق، ومش لاقي ولا واحد');
    const file = /\(صورة الصفحة: (.+)\)$/.exec(err.message)?.[1];
    expect(file).toBeDefined();
    expect(existsSync(file!)).toBe(true);
    s.store.setProblem('linkedin', err.message);
    s.later(DAY);
    const again = await failure(s.read());
    expect(again).toBeInstanceOf(NotSetUp);
    expect(again.message).not.toContain('صورة الصفحة');
  });

  it('ENG-04 a post page that shows no post is passed over and logged once; NotSetUp when no post shows', async () => {
    const none = setup([people.sara], { noPost: true }, { posts: 2 });
    const err = await failure(none.read());
    expect(err).toBeInstanceOf(NotSetUp);
    expect(err.message).toContain('صفحات البوستات على لينكدإن مش بتظهر البوست (زرار Comment مش موجود)');
    expect(none.logs.filter((l) => l.startsWith('warn LinkedIn comments: the page of post'))).toHaveLength(2);

    const one = setup([people.sara], {}, { posts: 2 });
    expect(await one.read()).toBe(1);
    one.later(DAY);
    expect(await one.read()).toBe(0);
    expect(one.logs.filter((l) => l.startsWith('warn LinkedIn comments'))).toEqual([
      `warn LinkedIn comments: the page of post 2 (${SITE}/feed/update/urn:li:share:7400000000000000910/) shows no post; passed over`,
    ]);
  });

  it('ENG-04 RV99-01 a page with no link to the admin member keeps nothing: their own comments would be answered', async () => {
    const s = setup([people.sara, people.member], { noMember: true });
    const err = await failure(s.read());
    expect(err).toBeInstanceOf(NotSetUp);
    expect(err.message).toContain('مفيهاش رابط حساب الأدمن');
    expect(err.message).toContain('صورة الصفحة');
    expect(s.kept()).toEqual([]);
  });

  it('ENG-04 LinkedIn in another language is NotSetUp: its page is read by its English names', async () => {
    const s = setup([people.sara], { lang: 'ar' });
    const err = await failure(s.read());
    expect(err).toBeInstanceOf(NotSetUp);
    expect(err.message).toContain('خليها English');
    expect(s.kept()).toEqual([]);
  });

  it('ENG-04 a security check turns LinkedIn off and tells the admin once with its picture; nothing more opens until it is on again', async () => {
    const s = setup([people.sara], { checkpoint: true });
    const err = await failure(s.read());
    expect(err).toBeInstanceOf(PlatformBlocked);
    expect(err.message).toContain('security check');
    expect(s.posts.platformSwitches().linkedin.on).toBe(false);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toContain('npm run browser:login -- linkedin');
    expect(s.alerts[0]).toContain('صورة الصفحة ساعتها');
    s.later(DAY);
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(1);
    // Turned on again before the admin logged in: a delete meets the check, does nothing, and it goes off again.
    s.posts.setPlatformSwitch('linkedin', true);
    const hid = await failure(s.linkedin.hide(urnOf(SARA)));
    expect(hid).toBeInstanceOf(NotReached);
    expect(s.posts.platformSwitches().linkedin.on).toBe(false);
    expect(s.alerts).toHaveLength(2);
    expect(s.fake.deletes).toEqual([]);
    expect(s.cap()).toBeNull();
  });

  it('FIX-23 a post page shown as to a visitor is a logout: LinkedIn goes off and the admin is told once, not that the page changed', async () => {
    const s = setup([people.sara], { visitor: true });
    const err = await failure(s.read());
    expect(err).toBeInstanceOf(PlatformBlocked);
    expect(err.message).toContain('لينكدإن طلب تسجيل الدخول تاني');
    expect(err.message).not.toContain('غيّر الصفحة');
    expect(s.posts.platformSwitches().linkedin.on).toBe(false);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toContain('npm run browser:login -- linkedin');
    expect(s.alerts[0]).toContain('صورة الصفحة ساعتها');
    expect(s.logs.filter((l) => l.includes('shows no post'))).toEqual([]);
    s.later(DAY);
    expect(await s.read()).toBeNull();
    expect(s.fake.opens()).toBe(1);
  });

  it('ENG-04 replies as the page under the comment, picked once in Switch to different account, and counts it in the day', async () => {
    const s = setup([people.sara, people.omar]);
    expect(await s.read()).toBe(2);
    const first = await s.linkedin.client.send(row(urnOf(OMAR), 'الميعاد مكتوب في البوست'));
    const made = s.fake.comments.at(-1)!;
    expect(first).toBe(urnOf(made.id));
    expect(s.fake.replies).toHaveLength(1);
    expect(s.fake.replies[0]).toMatchObject({ about: urnOf(OMAR), thread: urnOf(SARA), as: 'page' });
    // After LinkedIn's mention of whom it answers.
    expect(s.fake.replies[0]!.text.startsWith('Omar Test')).toBe(true);
    expect(squeeze(s.fake.replies[0]!.text)).toBe(squeeze('Omar Test الميعاد مكتوب في البوست'));
    expect(s.fake.saves()).toBe(1);
    expect(s.pauses()).toBeGreaterThanOrEqual(3);

    // The page is picked already: Cancel, no Save.
    expect(await s.linkedin.client.send(row(urnOf(SARA), 'أهلًا بيكي', 2))).toBe(urnOf(s.fake.comments.at(-1)!.id));
    expect(s.fake.replies[1]).toMatchObject({ about: urnOf(SARA), thread: urnOf(SARA), as: 'page' });
    expect(s.fake.saves()).toBe(1);
    expect(s.cap()).toBe('2026-11-27 2');
    expect(s.linkedin.client.held()).toBeNull();

    // The page's own replies are not read as comments.
    s.later(DAY);
    expect(await s.read()).toBe(0);
    expect(s.kept().map((c) => c.author_id)).toEqual(['/in/sara-test', '/in/omar-test']);
  });

  it('ENG-04 hide deletes the comment with its replies as the page; gone when it is not there; the admin delete is not counted', async () => {
    const s = setup([people.sara, people.omar, people.mona]);
    expect(await s.linkedin.hide(urnOf(SARA))).toBe('hidden');
    expect(s.fake.deletes).toEqual([{ urn: urnOf(SARA), as: 'page' }]);
    expect(s.fake.comments.map((c) => c.id)).toEqual([MONA]);
    expect(s.cap()).toBe('2026-11-27 1');
    expect(await s.linkedin.hide(urnOf(SARA))).toBe('gone');
    expect(s.fake.deletes).toHaveLength(1);
    // The admin's delete from the bot goes with the kill switch on, and outside the day's count.
    s.posts.setKillSwitch(true);
    await s.linkedin.client.remove!(urnOf(MONA));
    expect(s.fake.deletes).toEqual([
      { urn: urnOf(SARA), as: 'page' },
      { urn: urnOf(MONA), as: 'page' },
    ]);
    expect(s.cap()).toBe('2026-11-27 1');
  });

  it('ENG-04 the day cap: held says why, a hide over it is refused without a browser, a reply waits; a new Cairo day opens it', async () => {
    const s = setup([people.sara, people.mona], {}, { perDay: 1 });
    expect(s.linkedin.client.held()).toBeNull();
    await s.linkedin.client.send(row(urnOf(SARA), 'أهلًا'));
    const note = 'وصلنا لحد لينكدإن النهارده (1 ردود ومسح، LINKEDIN_ACTIONS_PER_DAY)';
    expect(s.linkedin.client.held()).toBe(note);
    const opens = s.fake.opens();
    const hid = await failure(s.linkedin.hide(urnOf(MONA)));
    expect(hid).toBeInstanceOf(Refused);
    expect(hid.message).toBe(note);
    expect(s.fake.opens()).toBe(opens);
    const sent = await failure(s.linkedin.client.send(row(urnOf(MONA), 'شكرًا ليكي', 2)));
    expect(sent).toBeInstanceOf(NotReached);
    expect(sent.message).toBe(note);
    expect(s.fake.replies).toHaveLength(1);
    expect(s.fake.deletes).toEqual([]);
    // 00:30 on 2026-11-28 in Cairo.
    s.at('2026-11-27T22:30:00Z');
    expect(s.linkedin.client.held()).toBeNull();

    const closed = setup([people.sara], {}, { perDay: 0 });
    expect(closed.linkedin.client.held()).toBe('الردود والمسح على لينكدإن مقفولين (LINKEDIN_ACTIONS_PER_DAY=0)');
    expect(await failure(closed.linkedin.hide(urnOf(SARA)))).toBeInstanceOf(Refused);
    expect(closed.fake.opens()).toBe(0);
  });

  it('ENG-04 the kill switch or LinkedIn switched off at the click: nothing is sent or deleted, and nothing is counted', async () => {
    const s = setup([people.sara]);
    s.posts.setKillSwitch(true);
    const sent = await failure(s.linkedin.client.send(row(urnOf(SARA), 'أهلًا')));
    expect(sent).toBeInstanceOf(NotReached);
    expect(sent.message).toContain('مفتاح الإيقاف');
    expect(await failure(s.linkedin.hide(urnOf(SARA)))).toBeInstanceOf(NotReached);
    s.posts.setKillSwitch(false);
    s.posts.setPlatformSwitch('linkedin', false);
    expect(await failure(s.linkedin.client.send(row(urnOf(SARA), 'أهلًا')))).toBeInstanceOf(NotReached);
    expect(s.fake.replies).toEqual([]);
    expect(s.fake.deletes).toEqual([]);
    expect(s.cap()).toBeNull();
  });

  it('ENG-04 a menu without Delete, or a reply editor without its send button, is refused before any click', async () => {
    const s = setup([people.sara], { noDelete: true });
    const err = await failure(s.linkedin.hide(urnOf(SARA)));
    expect(err).toBeInstanceOf(Refused);
    expect(err.message).toContain('قايمة التعليق على لينكدإن مفيهاش Delete');
    expect(s.fake.deletes).toEqual([]);
    expect(s.cap()).toBeNull();

    const t = setup([people.sara], { sendName: 'Post' });
    const sent = await failure(t.linkedin.client.send(row(urnOf(SARA), 'أهلًا')));
    expect(sent).toBeInstanceOf(Refused);
    expect(sent.message).toContain('زرار Reply ماكانش جاهز للضغط');
    expect(sent.message).toContain('صورة الصفحة');
    expect(t.fake.replies).toEqual([]);
    expect(t.cap()).toBeNull();
  });

  it('ENG-04 a reply LinkedIn did not take after the click is a plain error: it may have gone, so it is never sent again', async () => {
    const s = setup([people.sara], { replyFails: true });
    const err = await failure(s.linkedin.client.send(row(urnOf(SARA), 'أهلًا')));
    expect(err).not.toBeInstanceOf(NotReached);
    expect(err).not.toBeInstanceOf(Refused);
    expect(err.message.startsWith('لينكدإن ماأكدش الرد بعد زرار Reply: الرد فضل في الخانة')).toBe(true);
    expect(s.cap()).toBe('2026-11-27 1');
  });
});

describe('ENG-04 LinkedIn in the replies, the hides, the comments check and the publishing', () => {
  it('ENG-04 with REPLY_APPROVAL off, a reply over the day cap goes to the admin with its text; the admin reply waits until LinkedIn takes more', async () => {
    const w = world();
    const commentId = keepComment(w, 'question');
    const api = new Api(TOKEN);
    const told: Record<string, unknown>[] = [];
    let next = 700;
    api.config.use(async (_prev, method, payload) => {
      const p = payload as Record<string, unknown>;
      if (method === 'sendMessage') told.push(p);
      const result = method === 'sendMessage' ? { message_id: next++, date: 0, chat: { id: Number(p.chat_id), type: 'private' } } : true;
      return { ok: true, result } as never;
    });
    const note = 'وصلنا لحد لينكدإن النهارده (5 ردود ومسح، LINKEDIN_ACTIONS_PER_DAY)';
    let held: string | null = note;
    const sent: string[] = [];
    const client: Client = {
      send: async (r) => {
        sent.push(r.text);
        return urnOf(idAt('2026-11-27T12:00:00.000Z', 900));
      },
      held: () => held,
    };
    const writer: ReplyWriter = { unanswerable: () => null, thanks: () => 'العفو', question: async () => ({ text: ANSWER }) };
    const replies = createReplies({ db: w.db, posts: w.posts, log: w.log, alert: w.alert, writer, approval: false, perDay: 30, telegram: api, chatIds: [ADMIN], linkedin: client, now: () => NOW });
    const reply = () => w.db.prepare('SELECT kind, state, text, suggested, auto FROM comment_replies WHERE comment_id = ?').get(commentId);

    await replies.check();
    expect(reply()).toMatchObject({ kind: 'ai', state: 'admin', suggested: ANSWER, auto: 0 });
    expect(told).toHaveLength(1);
    expect(told[0]!.text).toContain(`الرد اللي كان هيتبعت:\n${ANSWER}`);
    expect(told[0]!.text).toContain(note);
    expect(w.logs.some((l) => l.includes("goes to the admin, the day's cap on linkedin is reached"))).toBe(true);

    const said: string[] = [];
    const admin: AdminText = { chat: ADMIN, text: 'ردي أنا', repliedTo: 700, who: { chat: ADMIN, name: 'Admin', username: 'admin_test' }, reply: async (t) => void said.push(t) };
    expect(await replies.text(admin)).toBe(true);
    await replies.check();
    await replies.check();
    expect(said[0]).toBe(`تمام، ردك هيتنشر على لينكدإن لما لينكدإن تسمح تاني (${note})`);
    expect(reply()).toMatchObject({ state: 'approved', text: 'ردي أنا' });
    expect(sent).toEqual([]);
    expect(w.logs.filter((l) => l.includes("the day's cap on linkedin is reached; its replies wait"))).toHaveLength(1);

    held = null;
    await replies.check();
    expect(sent).toEqual(['ردي أنا']);
    expect(reply()).toMatchObject({ state: 'sent' });
  });

  it('ENG-04 a negative LinkedIn comment is deleted, as LinkedIn has no hide; one LinkedIn refused is left to the admin', async () => {
    const w = world();
    keepComment(w, 'negative', 'مناقصات وهمية');
    const asked: string[] = [];
    await createHides({ db: w.db, posts: w.posts, log: w.log, alert: w.alert, linkedin: async (id) => (asked.push(id), 'hidden'), now: () => NOW }).check();
    expect(asked).toEqual([urnOf(SARA)]);
    expect(w.alerts).toHaveLength(1);
    expect(w.alerts[0]).toContain('على لينكدإن (لينكدإن مفيهوش إخفاء)');
    expect(w.alerts[0]).toContain('مش هيرجع، بس نصه محفوظ في البرنامج.');

    const r = world();
    keepComment(r, 'negative', 'مناقصات وهمية');
    let tries = 0;
    const refuse: Hide = async () => {
      tries++;
      throw new Refused('وصلنا لحد لينكدإن النهارده');
    };
    const hides = createHides({ db: r.db, posts: r.posts, log: r.log, alert: r.alert, linkedin: refuse, now: () => NOW });
    await hides.check();
    await hides.check();
    expect(tries).toBe(1);
    expect(r.alerts).toHaveLength(1);
    expect(r.alerts[0]).toContain('وصلنا لحد لينكدإن النهارده. امسحه بنفسك من لينكدإن، مش هحاول تاني');
  });

  it('ENG-04 the comments check: no post due changes nothing, a changed page is told once, a block is told by LinkedIn itself', async () => {
    const w = world();
    let read: () => Promise<number | null> = async () => null;
    let stops = 0;
    const comments = createComments({ db: w.db, posts: w.posts, log: w.log, alert: w.alert, linkedin: { read: () => read(), hide: async () => 'gone', stop: () => void stops++ }, now: () => NOW });
    const store = createCommentStore(w.db, () => NOW);
    await comments.check();
    read = async () => {
      throw new NotSetUp('صفحة البوست على لينكدإن اتغيرت');
    };
    await comments.check();
    await comments.check();
    expect(w.alerts).toEqual(['التعليقات على لينكدإن مش بتتقري: صفحة البوست على لينكدإن اتغيرت. باقي المنصات شغالة، وهحاول تاني كل شوية']);
    // No post due: the problem stays until a read.
    read = async () => null;
    await comments.check();
    expect(store.problem('linkedin')).toBe('صفحة البوست على لينكدإن اتغيرت');
    read = async () => 2;
    await comments.check();
    expect(store.problem('linkedin')).toBeNull();
    expect(w.logs).toContain('info Comments: 2 new on linkedin');
    expect(w.logs).toContain('info Comments: linkedin is read again');
    read = async () => {
      throw new PlatformBlocked('linkedin', 'لينكدإن طلب security check');
    };
    await comments.check();
    expect(w.alerts).toHaveLength(1);
    expect(store.problem('linkedin')).toBeNull();
    expect(w.logs.filter((l) => l.startsWith('warn'))).toEqual([]);
    comments.stop();
    expect(stops).toBe(1);
  });

  it('ENG-04 a post meeting a LinkedIn block turns LinkedIn off and waits approved; the admin is told once', async () => {
    const db = postsDb();
    let clock = new Date('2026-11-27T08:00');
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
    const id = posts.create(ready({ captions: { linkedin: 'كابشن لينكدإن' }, targets: [{ platform: 'linkedin', at: '2026-11-27T10:00' }] }));
    posts.approve(id, 1, 'board', 'admin');
    clock = new Date('2026-11-27T10:00');
    let tries = 0;
    const alerts: string[] = [];
    const publishing = createPublishing({
      posts,
      publishers: {
        linkedin: {
          browser: true,
          publish: async () => {
            tries++;
            throw new PlatformBlocked('linkedin', 'لينكدإن طلب security check (يتأكد إن ده انت)', '/shots/linkedin-test.png');
          },
        },
      },
      log: { info: () => {}, error: () => {} },
      alert: (text) => alerts.push(text),
      retryWaits: [],
    });
    await publishing.run();
    expect(tries).toBe(1);
    expect(posts.platformSwitches().linkedin.on).toBe(false);
    expect(posts.get(id)!.targets[0]!.state).toBe('approved');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain('صورة الصفحة ساعتها: /shots/linkedin-test.png');
    await publishing.run();
    expect(tries).toBe(1);
    expect(alerts).toHaveLength(1);
  });
});
