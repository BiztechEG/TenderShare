import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { Logger } from '../logger.ts';
import { PLATFORM_NAMES, PLATFORMS, type Platform } from '../platforms.ts';
import { type NewContent, type Post, PostRefused, type Posts } from '../posts/posts.ts';
import { board, type Flash, page, type PageOptions } from './page.ts';

/** The board listens on the loopback address only, so no other machine can open it. */
export const BOARD_HOST = '127.0.0.1';

/** What the idea does when the admin asks for it on the board (overview §2); null when it has nothing to give */
export interface BoardActions {
  regenerate?(post: Post): Promise<NewContent | null>;
  swap?(post: Post): Promise<NewContent | null>;
  /** A line naming the post for the admin */
  describe?(post: Post): string;
}

export interface BoardOptions {
  version: string;
  /** Without it the board answers /health only */
  posts?: Posts;
  actions?: BoardActions;
  /** Where an action's unexpected failure is written; the admin sees only that it failed */
  log?: Logger;
}

const HTMX_FILE = createRequire(import.meta.url).resolve('htmx.org/dist/htmx.min.js');
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * The local approval board (ADR-010, APR-01): server-rendered HTML, htmx for the actions. Only this machine reaches it:
 * it listens on 127.0.0.1, answers only a Host of 127.0.0.1 or localhost (a page of another site that points its own
 * name at this machine is refused), and takes an action only with htmx's header and no foreign Origin, which another
 * site's page cannot send to it.
 */
export function buildBoardServer(options: BoardOptions): FastifyInstance {
  const { version, posts, actions = {}, log } = options;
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
  if (!posts) return app;

  const pageOptions: PageOptions = { describe: actions.describe?.bind(actions), canRegenerate: actions.regenerate !== undefined, canSwap: actions.swap !== undefined };
  const html = (reply: FastifyReply, text: string) => reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(text);

  app.get('/', async (_request, reply) => html(reply, page(posts.list(), pageOptions)));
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
  const current = (id: number, revision: number): Post => {
    const post = posts.get(id);
    if (!post) throw new PostRefused(`البوست ${id} مش موجود`);
    if (post.revision !== revision) throw new PostRefused(`البوست ${id} اتغيّر من ساعة ما فتحته (بقى نسخة ${post.revision} مش ${revision}): بص عليه تاني`);
    return post;
  };

  act('approve', (id, revision) => {
    const { approved, expired } = posts.approve(id, revision, 'board', 'board');
    const names = (targets: { platform: Platform }[]) => targets.map((t) => PLATFORM_NAMES[t.platform]).join('، ');
    const late = expired.length > 0 ? `فات ميعاد الموافقة على ${names(expired)}، فمتوافقش عليه` : '';
    if (approved.length === 0) throw new PostRefused(`البوست ${id}: ${late}`);
    return `البوست ${id} اتوافق عليه على ${names(approved)}${late ? `؛ ${late}` : ''}`;
  });
  act('reject', (id, revision) => {
    posts.reject(id, revision, 'board');
    return `البوست ${id} اترفض`;
  });
  act('caption', (id, revision, form) => {
    const p = platform(form);
    posts.setCaption(id, revision, p, form.get('caption') ?? '', 'board');
    return `البوست ${id}: كابشن ${PLATFORM_NAMES[p]} اتحفظ`;
  });
  act('time', (id, revision, form) => {
    const p = platform(form);
    posts.setTime(id, revision, p, form.get('at') ?? '', 'board');
    return `البوست ${id}: ميعاد ${PLATFORM_NAMES[p]} اتحفظ`;
  });
  act('platforms', (id, revision, form) => {
    const chosen = form.getAll('platform');
    const bad = chosen.find((p) => !(PLATFORMS as readonly string[]).includes(p));
    if (bad !== undefined) throw new PostRefused(`"${bad}" مش منصة`);
    posts.setPlatforms(id, revision, chosen as Platform[], 'board');
    return `البوست ${id}: المنصات اتحفظت`;
  });
  act('regenerate', async (id, revision) => {
    if (!actions.regenerate) throw new PostRefused('مينفعش تتعمل صورة جديدة للبوست ده');
    const content = await actions.regenerate(current(id, revision));
    if (content === null) throw new PostRefused(`مفيش صورة تانية للبوست ${id} لسه`);
    posts.replaceContent(id, revision, content, 'board', 'image regenerated');
    return `البوست ${id}: صورة جديدة`;
  });
  act('swap', async (id, revision) => {
    if (!actions.swap) throw new PostRefused('البوست ده مينفعش يتبدّل');
    const content = await actions.swap(current(id, revision));
    if (content === null) throw new PostRefused(`مفيش بديل تاني للبوست ${id}`);
    posts.replaceContent(id, revision, content, 'board', 'item swapped');
    return `البوست ${id} اتبدّل`;
  });

  return app;
}

/** "127.0.0.1:4300" → "127.0.0.1"; "[::1]:4300" → "[::1]" */
function hostName(host: string | undefined): string {
  if (!host) return '';
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.split(':')[0]!.toLowerCase();
}
