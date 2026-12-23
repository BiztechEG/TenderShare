import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { checkImage, fitsInstagram, IMAGE_EXTENSIONS, imageFileInfo, type ImageInfo } from '../image.ts';
import type { Logger } from '../logger.ts';
import { type Format, FORMATS, PLATFORM_NAMES, PLATFORMS, type Platform, targetName, targetNames } from '../platforms.ts';
import { adminActions, type IdeaActions } from '../posts/actions.ts';
import { BROWSER_WINDOW_MS, type Browser } from '../publish/browser.ts';
import { type Post, PostRefused, type Posts, type Reworded, type TimeSave } from '../posts/posts.ts';
import type { Db } from '../db/database.ts';
import { BROWSER_TITLE, browserBody, browserPage, type BrowserView } from './browser-page.ts';
import { commentsBody, commentsPage, commentsView } from './comments.ts';
import { historyPage, historyView } from './history.ts';
import { board, type BoardLink, esc, type Flash, page, type PageOptions, restoreBody, type RestoreItem, restorePage, type RestoreView, shell } from './page.ts';

/** The board listens on the loopback address only, so no other machine can open it. */
export const BOARD_HOST = '127.0.0.1';

/** What the idea does when the admin asks for it on the board (overview §2) */
export type BoardActions = IdeaActions;

export interface BoardOptions {
  version: string;
  /** Without it the board answers /health only */
  posts?: Posts;
  actions?: BoardActions;
  /** Where an action's unexpected failure is written; the admin sees only that it failed */
  log?: Logger;
  /** What a post recorded on the restore page can be built on (the idea's, ENV-06): each item kind and how to read its IDs */
  restoreItems?: readonly RestoreItem[];
  /** How the history page's search names an item's ID (APR-06); the IDs are read as restoreItems read them */
  searchLabel?: string;
  /** The platforms with a publisher set up (APR-07); without it every platform shows its switch */
  setUp?: readonly Platform[];
  /** Where the admin's own images are kept (APR-08), in the program's data folder; without it the board takes none */
  imageDir?: string;
  /** Where the browser publishers keep a failure's screenshot (APR-16); without it the board shows none */
  screenshotDir?: string;
  /** The idea's own read-only pages (ADR-071), linked in the header after the history */
  pages?: readonly BoardPage[];
  /** APPROVAL=off (APR-15): a waiting post says why the program did not approve it, an approved one that it did */
  selfApproving?: boolean;
  /** The comments page (ENG-06, ADR-084), when the comments are read; its actions where the program can take them */
  comments?: BoardComments;
  /** The program's browser page (PUB-11, ADR-091), when a browser platform is set up */
  browser?: BoardBrowser;
}

/** The browser platforms the board can open the program's browser on, and its window (PUB-11, ADR-091) */
export interface BoardBrowser {
  /** Each platform with the page its window opens on, in the order of their buttons */
  sites: readonly { platform: Platform; url: string }[];
  window: Pick<Browser, 'show' | 'window' | 'closeWindow'>;
}

/** The comments page's database and what the admin can do on it (ENG-06, ADR-084) */
export interface BoardComments {
  db: Db;
  /** Deletes a sent reply to a comment; its answer, or a PostRefused with the reason */
  deleteReply?: ((id: number) => Promise<string>) | undefined;
  /** Shows again a comment the program hid; its answer, or a PostRefused with the reason */
  showComment?: ((id: number, by: string) => Promise<string>) | undefined;
}

/** A read-only page the idea adds to the board (ADR-071), such as its clicks report */
export interface BoardPage {
  /** Where it is served, such as "/clicks" */
  path: string;
  /** Its name in the header and the tab */
  title: string;
  /** Its content from the address's query (each value given once, as text): HTML put in the board's frame, and its own style */
  render(query: Record<string, string>): Promise<{ body: string; style?: string }>;
}

/** The largest image of the admin's own the board takes (APR-08) */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** An upload's whole body may pass the image's limit by its form's other fields and boundaries */
const UPLOAD_BODY_LIMIT = MAX_IMAGE_BYTES + 64 * 1024;
const TOO_LARGE = 'الصورة أكبر من 8 ميجا: صغّرها وجرّب تاني';

const HTMX_FILE = createRequire(import.meta.url).resolve('htmx.org/dist/htmx.min.js');
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
/** A screenshot's file name as the browser publishers make it (ADR-042): no folder, no dots but its extension's */
const SCREENSHOT_NAME = /^[A-Za-z0-9_-]+\.png$/;
/** A time sent as one `at`, or as the board's day and time picked apart (FIX-07) */
const timeOf = (form: URLSearchParams) => form.get('at') ?? (form.get('day') && form.get('time') ? `${form.get('day')}T${form.get('time')}` : '');
const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1F2A44"/><path d="M9 17l5 5 9-11" stroke="#3DDC84" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The local approval board (ADR-010, APR-01): server-rendered HTML, htmx for the actions. Only this machine reaches it:
 * it listens on 127.0.0.1, answers only a Host of 127.0.0.1 or localhost (a page of another site that points its own
 * name at this machine is refused), and takes an action only with htmx's header and no foreign Origin, which another
 * site's page cannot send to it.
 */
export function buildBoardServer(options: BoardOptions): FastifyInstance {
  const { version, posts, actions = {}, log, restoreItems = [], searchLabel, setUp, imageDir, screenshotDir, pages = [], selfApproving = false, comments, browser } = options;
  const app = Fastify({ logger: false });

  app.addHook('onRequest', async (request, reply) => {
    // No page of another site may show the board in a frame and have the admin click in it (RV16-01).
    reply.header('content-security-policy', "frame-ancestors 'none'").header('x-frame-options', 'DENY').header('x-content-type-options', 'nosniff');
    if (!LOCAL_HOSTS.has(hostName(request.headers.host))) return reply.code(403).type('text/plain; charset=utf-8').send('البورد ده بيفتح من الجهاز ده بس.');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const origin = request.headers.origin;
      if (request.headers['hx-request'] !== 'true' || (origin !== undefined && !LOCAL_HOSTS.has(hostName(origin.replace(/^https?:\/\//, ''))))) {
        return reply.code(403).type('text/plain; charset=utf-8').send('الأوامر بتتنفذ من صفحة البورد بس.');
      }
    }
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => done(null, new URLSearchParams(body as string)));
  // The admin's own image (APR-08) comes as a form with a file; it is read by the Web's own FormData, with no package.
  app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit: UPLOAD_BODY_LIMIT }, (_request, body, done) => done(null, body));

  app.get('/health', async () => ({ status: 'ok', version }));
  // The tab's icon, so the browser's own request for it is not a 404 (FIX-07)
  app.get('/favicon.ico', async (_request, reply) => reply.type('image/svg+xml').header('cache-control', 'max-age=86400').send(FAVICON));
  if (!posts) return app;

  const links: BoardLink[] = [
    ...(comments ? [{ href: '/comments', title: 'التعليقات' }] : []),
    ...pages.map((p) => ({ href: p.path, title: p.title })),
    ...(browser ? [{ href: '/browser', title: BROWSER_TITLE }] : []),
  ];
  const pageOptions: PageOptions = {
    links,
    describe: actions.describe?.bind(actions),
    headline: actions.headline?.bind(actions),
    canRegenerate: actions.regenerate !== undefined,
    canSwap: actions.swap !== undefined,
    killSwitch: posts.killSwitch,
    platformSwitches: posts.platformSwitches,
    setUp,
    closesAt: posts.approvalClosesAt,
    timeRange: posts.timeRange,
    status: actions.status?.bind(actions),
    publishedToday: posts.publishedToday,
    now: posts.now,
    canUpload: imageDir !== undefined,
    imageWarning: (post) => (onInstagram(post) ? instagramWarning(imageFileInfo(post.image)) : null),
    ...(selfApproving ? { heldReason: posts.heldReason } : {}),
  };
  const html = (reply: FastifyReply, text: string) => reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(text);
  // An image over the limit is refused by its size before it is read, with the reason on the board (APR-08).
  app.setErrorHandler((error: { code?: string }, request, reply) => {
    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' && request.url.endsWith('/own-image')) return html(reply, board(posts.list(), pageOptions, { ok: false, text: TOO_LARGE }));
    throw error;
  });

  app.get('/', async (_request, reply) => html(reply, page(posts.list(), pageOptions)));
  /** The address of a kept screenshot, when it is one right inside the screenshots folder (APR-16) */
  const screenshotUrl = (file: string) => {
    const name = path.basename(file);
    return screenshotDir && SCREENSHOT_NAME.test(name) && path.relative(screenshotDir, file) === name ? `/screenshots/${name}` : null;
  };
  // The history page (APR-06): read only, by day, with filters and a search by item
  app.get('/history', async (request, reply) =>
    html(reply, historyPage(historyView(posts, (request.query ?? {}) as Record<string, unknown>, { describe: pageOptions.describe, items: restoreItems, searchLabel, now: posts.now(), links, screenshot: screenshotUrl }))),
  );
  if (comments) commentRoutes(comments, posts);
  if (browser) browserRoutes(browser);
  // The idea's own pages (ADR-071): read only; an unexpected failure is a line on the page, its details in the log.
  for (const p of pages) {
    app.get(p.path, async (request, reply) => {
      const query = Object.fromEntries(Object.entries((request.query ?? {}) as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string'));
      let content: { body: string; style?: string };
      try {
        content = await p.render(query);
      } catch (err) {
        log?.error(`Board page ${p.path} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
        content = { body: `<p class="flash err" role="status">${esc('حصل خطأ مش متوقع والصفحة ماتعرضتش. التفاصيل في اللوج.')}</p>` };
      }
      return html(reply, shell(p.title, 'page', `<main id="page">${content.body}</main>`, content.style ?? '', links));
    });
  }
  app.get('/static/htmx.js', async (_request, reply) => reply.type('text/javascript; charset=utf-8').send(await readFile(HTMX_FILE)));
  /** A post's image, or its story's (EXT-01); a post or file not there is a 404 */
  const sendImage = async (reply: FastifyReply, file: string | null | undefined) => {
    const type = file ? IMAGE_TYPES[path.extname(file).toLowerCase()] : undefined;
    if (!file || !type) return reply.code(404).send();
    try {
      return reply.type(type).header('cache-control', 'no-store').send(await readFile(file));
    } catch {
      return reply.code(404).send();
    }
  };
  app.get<{ Params: { id: string } }>('/posts/:id/image', async (request, reply) => sendImage(reply, posts.get(Number(request.params.id))?.image));
  app.get<{ Params: { id: string } }>('/posts/:id/story-image', async (request, reply) => sendImage(reply, posts.get(Number(request.params.id))?.storyImage));
  // Only a PNG of the screenshots folder, asked by its name (APR-16); anything else is a 404
  app.get<{ Params: { name: string } }>('/screenshots/:name', async (request, reply) => {
    const { name } = request.params;
    const file = screenshotDir && SCREENSHOT_NAME.test(name) ? path.join(screenshotDir, name) : null;
    // A real file only: a link in the folder would be followed out of it (RV108-01)
    return sendImage(reply, file && (await lstat(file).then((s) => s.isFile(), () => false)) ? file : null);
  });

  /** Runs an action and answers with the board again and what came of it; a refusal is shown, not thrown */
  const act = (name: string, run: (id: number, revision: number, form: URLSearchParams, request: FastifyRequest) => Promise<string> | string) =>
    app.post<{ Params: { id: string } }>(`/posts/:id/${name}`, async (request: FastifyRequest<{ Params: { id: string } }>, reply) => {
      const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
      let flash: Flash;
      try {
        flash = { ok: true, text: await run(Number(request.params.id), Number(form.get('revision')), form, request) };
      } catch (err) {
        if (err instanceof PostRefused) {
          flash = { ok: false, text: err.message };
        } else {
          log?.error(`Board action ${name} on post ${request.params.id} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
          flash = { ok: false, text: 'حصل خطأ مش متوقع والبوست متغيّرش. التفاصيل في اللوج.' };
        }
      }
      return html(reply, board(posts.list(), pageOptions, flash));
    });
  const platform = (form: URLSearchParams): Platform => {
    const value = form.get('platform') ?? '';
    if (!(PLATFORMS as readonly string[]).includes(value)) throw new PostRefused(`"${value}" مش منصة`);
    return value as Platform;
  };
  /** What the form is about on its platform (EXT-01): the post itself unless it says its story */
  const format = (form: URLSearchParams): Format => {
    const value = form.get('format') ?? 'feed';
    if (!(FORMATS as readonly string[]).includes(value)) throw new PostRefused(`"${value}" مش نوع نشر`);
    return value as Format;
  };
  const admin = adminActions(posts, actions, 'board');
  act('approve', (id, revision) => admin.approve(id, revision));
  act('reject', (id, revision) => admin.reject(id, revision));
  act('caption', (id, revision, form) => {
    const p = platform(form);
    posts.setCaption(id, revision, p, form.get('caption') ?? '', 'board');
    return `البوست ${id}: كابشن ${PLATFORM_NAMES[p]} اتحفظ`;
  });
  /**
   * The idea's new wording for a post a time on `at` gives another end (ADR-099), saved with the time; none when the
   * end stays, the post changed since the page was opened, or the idea keeps its wording
   */
  const reworded = async (id: number, revision: number, save: TimeSave, at: string): Promise<Reworded | undefined> => {
    const post = posts.get(id);
    if (!post || post.revision !== revision || !actions.endMoved) return undefined;
    const end = posts.endAfter(post, save, at);
    return end === null ? undefined : ((await actions.endMoved(post, end)) ?? undefined);
  };
  const saidDay = (content: Reworded | undefined) => (!content ? '' : content.image ? '، والكابشن والصورة بقوا يقولوا يومه بالاسم' : '، والكابشن بقى يقول يومه بالاسم');
  act('time', async (id, revision, form) => {
    const target = { platform: platform(form), format: format(form) };
    const at = timeOf(form);
    const content = await reworded(id, revision, { save: 'time', ...target }, at);
    posts.setTime(id, revision, target.platform, at, 'board', target.format, content);
    return `البوست ${id}: ميعاد ${targetName(target)} اتحفظ${saidDay(content)}`;
  });
  // One time for all the post's platforms still waiting or approved (APR-05)
  act('times', async (id, revision, form) => {
    const at = timeOf(form);
    const content = await reworded(id, revision, { save: 'times' }, at);
    posts.setTimes(id, revision, at, 'board', content);
    return `البوست ${id}: الميعاد اتحفظ لكل المنصات${saidDay(content)}`;
  });
  // One new time for all the post's platforms whose time passed, each waiting for approval again (APR-10); the answer
  // names what moved, what was left as it is, and what waits for approval again without moving.
  act('times-again', async (id, revision, form) => {
    const at = timeOf(form);
    const content = await reworded(id, revision, { save: 'again' }, at);
    const done = posts.setTimesAgain(id, revision, at, 'board', content);
    const left = done.unknown.length > 0 ? `. ${targetNames(done.unknown)} ماتغيّرش: ممكن يكون اتنشر، اديله ميعاده لوحده` : '';
    const again = done.reapproved.length > 0 ? `. ${targetNames(done.reapproved)} رجع يستنى موافقتك هو كمان عشان البوست اتغيّر` : '';
    return `البوست ${id}: ميعاد ${targetNames(done.lines)} اتغيّر ومستني موافقتك تاني${saidDay(content)}${left}${again}`;
  });
  // An unknown target the admin found on its platform (PUB-06, ADR-016)
  act('published', (id, revision, form) => {
    const target = { platform: platform(form), format: format(form) };
    posts.markPublished(id, revision, target.platform, form.get('link') ?? '', 'board', target.format);
    return `البوست ${id}: اتسجل إنه اتنشر على ${targetName(target)}، ومش هيتبعت تاني`;
  });
  // The post's stories taken off, the post kept (EXT-01, ADR-052)
  act('drop-stories', (id, revision) => {
    posts.dropStories(id, revision, 'board');
    return `البوست ${id}: الستوري اتشال`;
  });
  act('platforms', (id, revision, form) => {
    const chosen = form.getAll('platform');
    const bad = chosen.find((p) => !(PLATFORMS as readonly string[]).includes(p));
    if (bad !== undefined) throw new PostRefused(`"${bad}" مش منصة`);
    posts.setPlatforms(id, revision, chosen as Platform[], 'board');
    return `البوست ${id}: المنصات اتحفظت`;
  });
  act('regenerate', (id, revision) => admin.regenerate(id, revision));
  act('swap', (id, revision) => admin.swap(id, revision));
  act('own-image', async (id, _revision, _form, request) => {
    if (imageDir === undefined) throw new PostRefused('البورد ده مش بياخد صور من عندك');
    return ownImage(id, await multipart(request), imageDir);
  });

  /**
   * The admin's own image on a waiting or approved post (APR-08): a PNG or JPEG by its content, at most 8 MB, kept in
   * `imageDir` under a name of the board's own; the post gets a new revision and waits for approval again. A file left
   * by a change refused is removed.
   */
  const ownImage = async (id: number, form: FormData | null, dir: string): Promise<string> => {
    const file = form?.get('image');
    if (!(file instanceof Blob) || file.size === 0) throw new PostRefused('اختار صورة PNG أو JPEG الأول');
    if (file.size > MAX_IMAGE_BYTES) throw new PostRefused(TOO_LARGE);
    const bytes = Buffer.from(await file.arrayBuffer());
    const info = checkImage(bytes);
    if (!info) throw new PostRefused('الملف ده مش صورة PNG ولا JPEG (نوعه بيتعرف من محتواه مش من اسمه)');
    const post = posts.get(id);
    if (!post) throw new PostRefused(`البوست ${id} مش موجود`);
    if (!post.targets.some((t) => t.state === 'prepared' || t.state === 'approved')) {
      throw new PostRefused(`البوست ${id} مفيهوش منصة مستنية الموافقة أو متوافق عليها: صورته مبقاش ينفع تتغيّر`);
    }
    mkdirSync(dir, { recursive: true });
    const saved = path.join(dir, `post-${id}-${randomUUID().slice(0, 8)}${IMAGE_EXTENSIONS[info.type]}`);
    try {
      writeFileSync(saved, bytes);
      posts.replaceContent(id, Number(form?.get('revision')), { image: saved }, 'board', 'own image', { type: info.type, width: info.width, height: info.height });
    } catch (err) {
      rmSync(saved, { force: true });
      throw err;
    }
    const warning = onInstagram(posts.get(id)!) ? instagramWarning(info) : null;
    return `البوست ${id}: صورتك اتحطت (${info.width}×${info.height}) ومستنية موافقتك${warning ? `. ⚠️ ${warning}` : ''}`;
  };

  // The kill switch (APR-04, ADR-027): the board's own, kept over a restart; a stop set in .env stays.
  app.post('/kill-switch', async (request, reply) => {
    const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
    const value = form.get('on');
    if (value !== 'on' && value !== 'off') return html(reply, board(posts.list(), pageOptions, { ok: false, text: `"${value ?? ''}" مش on ولا off` }));
    const state = posts.setKillSwitch(value === 'on');
    log?.warn(`The kill switch was turned ${value} from the board${state.bySetting ? '; KILL_SWITCH=on in .env still stops publishing' : ''}`);
    const text = value === 'on' ? 'النشر وقف: مفيش حاجة هتتنشر لحد ما ترجّعه' : state.on ? 'إيقاف البورد اتشال، بس النشر لسه واقف من الإعدادات' : 'النشر رجع';
    return html(reply, board(posts.list(), pageOptions, { ok: true, text }));
  });

  // A platform's switch (APR-07, ADR-046), kept over a restart: off, nothing goes to it and new posts are made without it.
  app.post('/platform-switch', async (request, reply) => {
    const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
    const platform = form.get('platform') ?? '';
    const value = form.get('on');
    if (!(PLATFORMS as readonly string[]).includes(platform)) return html(reply, board(posts.list(), pageOptions, { ok: false, text: `"${platform}" مش منصة` }));
    if (value !== 'on' && value !== 'off') return html(reply, board(posts.list(), pageOptions, { ok: false, text: `"${value ?? ''}" مش on ولا off` }));
    const p = platform as Platform;
    // A second click of a page not refreshed changes nothing, and is not logged as a change (RV50-04).
    const was = posts.platformSwitches()[p].on;
    posts.setPlatformSwitch(p, value === 'on');
    if (was !== (value === 'on')) log?.warn(`The ${p} switch was turned ${value} from the board`);
    const name = PLATFORM_NAMES[p];
    const text = value === 'on' ? `${name} اتفتحت` : `${name} اتقفلت: مفيش حاجة هتتنشر عليها، والبوستات الجديدة هتتعمل من غيرها`;
    return html(reply, board(posts.list(), pageOptions, { ok: true, text }));
  });

  // The restore page (ENV-06, ADR-014 step 5, ADR-028): only while the program runs from a restored copy.
  const view = (): RestoreView => ({
    state: posts.killSwitch(),
    candidates: posts.restoreCandidates(),
    recorded: posts.restoredPosts(),
    describe: actions.describe?.bind(actions),
    items: restoreItems,
    links,
  });
  app.get('/restore', async (_request, reply) => html(reply, restorePage(view())));
  const restoreAct = (url: string, run: (params: { id?: string }, form: URLSearchParams) => string) =>
    app.post<{ Params: { id?: string } }>(url, async (request, reply) => {
      const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
      let flash: Flash;
      try {
        flash = { ok: true, text: run(request.params, form) };
      } catch (err) {
        if (err instanceof PostRefused) flash = { ok: false, text: err.message };
        else {
          log?.error(`Restore action ${url} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
          flash = { ok: false, text: 'حصل خطأ مش متوقع ومفيش حاجة اتسجلت. التفاصيل في اللوج.' };
        }
      }
      return html(reply, restoreBody(view(), flash));
    });
  restoreAct('/restore/targets/:id/published', (params, form) => {
    posts.recordPublished(Number(params.id), form.get('link') ?? '');
    return 'اتسجل إنه اتنشر، ومش هيتبعت تاني';
  });
  restoreAct('/restore/targets/:id/not-published', (params) => {
    posts.recordNotPublished(Number(params.id));
    return 'رجع متوافق عليه: ارفضه أو اديله ميعاد جديد من البورد';
  });
  restoreAct('/restore/record', (_params, form) => {
    const kind = form.get('kind') ?? '';
    const item = restoreItems.find((i) => i.kind === kind);
    if (!item) throw new PostRefused(restoreItems.length === 0 ? 'مفيش طريقة تسجّل بيها بوست مش في النسخة' : `"${kind}" مش نوع بوست`);
    const texts = (form.get('items') ?? '').split(/[,،\s]+/).filter((text) => text !== '');
    const items = texts.map((text) => {
      const itemId = item.parse(text);
      if (itemId === null) throw new PostRefused(`"${text}" ماينفعش في ${item.field}`);
      return { kind: item.kind, id: itemId };
    });
    const id = posts.recordRestored({ platform: platform(form), at: form.get('at') ?? '', link: form.get('link') ?? '', items });
    return `اتسجل (بوست ${id})، واللي عليه مش هيتختار ولا يتنشر تاني`;
  });
  restoreAct('/restore/done', () => {
    const state = posts.finishRestore();
    log?.warn(`The restore was marked done from the board${state.on ? '; publishing stays stopped by the setting or the board' : '; publishing resumes'}`);
    return state.on ? 'الاسترجاع خلص، بس النشر لسه واقف من الإعدادات أو البورد' : 'الاسترجاع خلص والنشر رجع';
  });

  return app;

  /**
   * The comments page (ENG-06, ADR-084): one day of comments and messages; a sent reply deleted and a hidden comment
   * shown again from it, each answered with the day's page and what came of it. Works with the kill switch on.
   */
  function commentRoutes(c: BoardComments, posts: Posts): void {
    const view = (params: Record<string, unknown>) =>
      commentsView(c.db, posts, params, { describe: pageOptions.describe, now: posts.now(), canDelete: c.deleteReply !== undefined, canShow: c.showComment !== undefined, links });
    app.get('/comments', async (request, reply) => html(reply, commentsPage(view((request.query ?? {}) as Record<string, unknown>))));
    const commentAct = (url: string, what: string, run: (id: number) => Promise<string>) =>
      app.post<{ Params: { id: string } }>(url, async (request, reply) => {
        const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
        let flash: Flash;
        try {
          flash = { ok: true, text: await run(Number(request.params.id)) };
        } catch (err) {
          if (err instanceof PostRefused) flash = { ok: false, text: err.message };
          else {
            log?.error(`Board action ${url} on ${request.params.id} failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            flash = { ok: false, text: `حصل خطأ مش متوقع و${what}. التفاصيل في اللوج.` };
          }
        }
        return html(reply, commentsBody(view({ day: form.get('day') ?? '' }), flash));
      });
    const { deleteReply, showComment } = c;
    if (deleteReply) commentAct('/comments/replies/:id/delete', 'الرد ماتمسحش', (id) => deleteReply(id));
    if (showComment) commentAct('/comments/:id/show', 'التعليق ماظهرش', (id) => showComment(id, JSON.stringify('board')));
  }

  /**
   * The program's browser page (PUB-11, ADR-091): opens its own profile on the screen on a browser platform's page, after
   * the browser work in progress; the window's state is polled by the page while one is asked for or open.
   */
  function browserRoutes(b: BoardBrowser): void {
    const view = (): BrowserView => ({ platforms: b.sites.map((s) => s.platform), state: b.window.window(), minutes: BROWSER_WINDOW_MS / 60_000, links });
    app.get('/browser', async (_request, reply) => html(reply, browserPage(view())));
    app.get('/browser/state', async (_request, reply) => html(reply, browserBody(view())));
    app.post('/browser/open', async (request, reply) => {
      const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
      const platform = form.get('platform') ?? '';
      const site = b.sites.find((s) => s.platform === platform);
      let flash: Flash;
      if (!site) {
        const name = (PLATFORMS as readonly string[]).includes(platform) ? PLATFORM_NAMES[platform as Platform] : `"${platform}"`;
        flash = { ok: false, text: `${name} مالهاش متصفح هنا: بتتنشر بالـ API` };
      } else if (!b.window.show(PLATFORM_NAMES[site.platform], site.url)) {
        flash = { ok: false, text: 'فيه شباك مطلوب أو مفتوح بالفعل: اقفله الأول' };
      } else {
        log?.info(`The program's browser was asked for on ${site.platform} from the board`);
        flash = { ok: true, text: `شباك ${PLATFORM_NAMES[site.platform]} اتطلب` };
      }
      return html(reply, browserBody(view(), flash));
    });
    app.post('/browser/close', async (_request, reply) => {
      // An open window closes in a moment, and the page's polling then shows it closed.
      const was = b.window.window().state;
      const flash: Flash = !b.window.closeWindow()
        ? { ok: false, text: 'مفيش شباك مفتوح أو مطلوب' }
        : { ok: true, text: was === 'waiting' ? 'طلب الشباك اتلغى' : 'الشباك بيتقفل، والبرنامج بيكمّل شغله' };
      return html(reply, browserBody(view(), flash));
    });
  }
}

/** The board's form with a file (APR-08), read by the Web's own FormData; null when it is not one */
async function multipart(request: FastifyRequest): Promise<FormData | null> {
  if (!Buffer.isBuffer(request.body)) return null;
  try {
    return await new Response(new Uint8Array(request.body), { headers: { 'content-type': request.headers['content-type'] ?? '' } }).formData();
  } catch {
    return null;
  }
}

/** The post goes to Instagram: a target there not rejected or expired */
const onInstagram = (post: Post) => post.targets.some((t) => t.platform === 'instagram' && t.state !== 'rejected' && t.state !== 'expired');

/** Why Instagram may refuse an image of this shape (APR-08); null when it fits or its size is not known */
function instagramWarning(info: ImageInfo | null): string | null {
  if (!info || fitsInstagram(info)) return null;
  return `مقاس الصورة ${info.width}×${info.height} مش مناسب لإنستجرام (لازم من 4:5 طول لحد 1.91:1 عرض)، وممكن يرفضها: غيّرها أو شيل إنستجرام من البوست`;
}

/** "127.0.0.1:4300" → "127.0.0.1"; "[::1]:4300" → "[::1]" */
function hostName(host: string | undefined): string {
  if (!host) return '';
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.split(':')[0]!.toLowerCase();
}
