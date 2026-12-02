import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, PLATFORMS, type Platform } from '../platforms.ts';
import { adminActions, type IdeaActions } from '../posts/actions.ts';
import { PostRefused, type Posts } from '../posts/posts.ts';
import { historyPage, historyView } from './history.ts';
import { board, type Flash, page, type PageOptions, restoreBody, type RestoreItem, restorePage, type RestoreView } from './page.ts';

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
}

const HTMX_FILE = createRequire(import.meta.url).resolve('htmx.org/dist/htmx.min.js');
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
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
  const { version, posts, actions = {}, log, restoreItems = [], searchLabel, setUp } = options;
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

  app.get('/health', async () => ({ status: 'ok', version }));
  // The tab's icon, so the browser's own request for it is not a 404 (FIX-07)
  app.get('/favicon.ico', async (_request, reply) => reply.type('image/svg+xml').header('cache-control', 'max-age=86400').send(FAVICON));
  if (!posts) return app;

  const pageOptions: PageOptions = {
    describe: actions.describe?.bind(actions),
    headline: actions.headline?.bind(actions),
    canRegenerate: actions.regenerate !== undefined,
    canSwap: actions.swap !== undefined,
    killSwitch: posts.killSwitch,
    platformSwitches: posts.platformSwitches,
    setUp,
    closesAt: posts.approvalClosesAt,
    status: actions.status?.bind(actions),
    publishedToday: posts.publishedToday,
    now: posts.now,
  };
  const html = (reply: FastifyReply, text: string) => reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(text);

  app.get('/', async (_request, reply) => html(reply, page(posts.list(), pageOptions)));
  // The history page (APR-06): read only, by day, with filters and a search by item
  app.get('/history', async (request, reply) =>
    html(reply, historyPage(historyView(posts, (request.query ?? {}) as Record<string, unknown>, { describe: pageOptions.describe, items: restoreItems, searchLabel, now: posts.now() }))),
  );
  app.get('/static/htmx.js', async (_request, reply) => reply.type('text/javascript; charset=utf-8').send(await readFile(HTMX_FILE)));
  app.get<{ Params: { id: string } }>('/posts/:id/image', async (request, reply) => {
    const post = posts.get(Number(request.params.id));
    const type = post ? IMAGE_TYPES[path.extname(post.image).toLowerCase()] : undefined;
    if (!post || !type) return reply.code(404).send();
    try {
      return reply.type(type).header('cache-control', 'no-store').send(await readFile(post.image));
    } catch {
      return reply.code(404).send();
    }
  });

  /** Runs an action and answers with the board again and what came of it; a refusal is shown, not thrown */
  const act = (name: string, run: (id: number, revision: number, form: URLSearchParams) => Promise<string> | string) =>
    app.post<{ Params: { id: string } }>(`/posts/:id/${name}`, async (request: FastifyRequest<{ Params: { id: string } }>, reply) => {
      const form = request.body instanceof URLSearchParams ? request.body : new URLSearchParams();
      let flash: Flash;
      try {
        flash = { ok: true, text: await run(Number(request.params.id), Number(form.get('revision')), form) };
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
  const admin = adminActions(posts, actions, 'board');
  act('approve', (id, revision) => admin.approve(id, revision));
  act('reject', (id, revision) => admin.reject(id, revision));
  act('caption', (id, revision, form) => {
    const p = platform(form);
    posts.setCaption(id, revision, p, form.get('caption') ?? '', 'board');
    return `البوست ${id}: كابشن ${PLATFORM_NAMES[p]} اتحفظ`;
  });
  act('time', (id, revision, form) => {
    const p = platform(form);
    posts.setTime(id, revision, p, timeOf(form), 'board');
    return `البوست ${id}: ميعاد ${PLATFORM_NAMES[p]} اتحفظ`;
  });
  // One time for all the post's platforms still waiting or approved (APR-05)
  act('times', (id, revision, form) => {
    posts.setTimes(id, revision, timeOf(form), 'board');
    return `البوست ${id}: الميعاد اتحفظ لكل المنصات`;
  });
  // An unknown target the admin found on its platform (PUB-06, ADR-016)
  act('published', (id, revision, form) => {
    const p = platform(form);
    posts.markPublished(id, revision, p, form.get('link') ?? '', 'board');
    return `البوست ${id}: اتسجل إنه اتنشر على ${PLATFORM_NAMES[p]}، ومش هيتبعت تاني`;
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
}

/** "127.0.0.1:4300" → "127.0.0.1"; "[::1]:4300" → "[::1]" */
function hostName(host: string | undefined): string {
  if (!host) return '';
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.split(':')[0]!.toLowerCase();
}
