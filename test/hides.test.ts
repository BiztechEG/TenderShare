import { Api } from 'grammy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHides, HIDE_TRIES } from '../src/engine/comments/hides.ts';
import type { Logger } from '../src/engine/logger.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { createGraph } from '../src/engine/publish/graph.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';
import { TOKEN } from './fixtures/telegram.ts';

// Made up for the tests: no real chat, group, page, account or person.
const GROUP = '-1001500';
const FB_POST = '1000001_2000002';
const NOW = new Date('2026-11-27T12:00:00Z');
const RUDE = 'خدمة زبالة ونصابين';
const SPAM = 'اكسب 5000 جنيه في اليوم من البيت، كلمني واتساب';

let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

/** A database with one post published at 10:00 on Telegram, Facebook and Instagram, and its comments as the test adds them */
function world() {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const at = '2026-11-27T10:00';
  const postId = posts.create(
    ready({
      targets: [
        { platform: 'telegram', at },
        { platform: 'facebook', at },
        { platform: 'instagram', at },
      ],
    }),
  );
  const target = (p: Platform) => posts.get(postId)!.targets.find((t) => t.platform === p)!;
  publishedAt(db, target('telegram').id, '2026-11-27T08:00:00.000Z', 'https://t.me/TenderEgyptTest/42');
  publishedAt(db, target('facebook').id, '2026-11-27T08:00:00.000Z', `https://www.facebook.com/${FB_POST}`);
  publishedAt(db, target('instagram').id, '2026-11-27T08:00:00.000Z', 'https://www.instagram.com/p/TEST123/');

  let next = 77;
  const store = db.prepare(
    `INSERT INTO comments (platform, comment_id, target_id, post_id, author_id, author_name, text, created_at, kept_at, sort, sorted_at, sort_tries)
     VALUES (?, ?, ?, ?, '5001', 'سارة محمد', ?, '2026-11-27T10:10:00.000Z', '2026-11-27T10:11:00.000Z', ?, ?, ?)`,
  );
  /** A comment as the comments' check keeps it: a negative one on Facebook, unless the test says otherwise */
  const comment = (o: { platform?: Platform; text?: string; sort?: string | null } = {}): { id: number; commentId: string } => {
    const platform = o.platform ?? 'facebook';
    const n = next++;
    const commentId = platform === 'telegram' ? `${GROUP}:${n}` : platform === 'facebook' ? `2000002_${n}` : `1790${n}`;
    const sort = o.sort === undefined ? 'negative' : o.sort;
    const result = store.run(platform, commentId, target(platform).id, postId, o.text ?? RUDE, sort, sort === null ? null : '2026-11-27T10:12:00.000Z', sort === null ? 3 : 0);
    return { id: Number(result.lastInsertRowid), commentId };
  };
  return { db, posts, postId, comment };
}

type World = ReturnType<typeof world>;

/** Telegram's API: every call recorded and answered true; `fails` makes a method fail with Telegram's error or a thrown one */
function fakeTelegram() {
  const api = new Api(TOKEN);
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const fails = new Map<string, { code: number; description: string } | Error>();
  api.config.use(async (_prev, method, payload) => {
    const p = payload as Record<string, unknown>;
    calls.push({ method, payload: p });
    const fail = fails.get(`${method} ${String(p.message_id)}`) ?? fails.get(method);
    if (fail instanceof Error) throw fail;
    if (fail) return { ok: false, error_code: fail.code, description: fail.description } as never;
    return { ok: true, result: true } as never;
  });
  return { api, calls, fails };
}

/** Meta's Graph API: a POST answers success, unless the test set what a path answers */
function fakeMeta() {
  const calls: { method: string; path: string; body: Record<string, string> }[] = [];
  const answers = new Map<string, { status: number; body: unknown } | Error>();
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input)).pathname.replace(/^\/v[\d.]+\//, '');
    const body: Record<string, string> = {};
    if (init?.body instanceof FormData) for (const [key, value] of init.body.entries()) body[key] = String(value);
    calls.push({ method: init?.method ?? 'GET', path, body });
    const answer = answers.get(path);
    if (answer instanceof Error) throw answer;
    const { status, body: said } = answer ?? { status: 200, body: { success: true } };
    return new Response(JSON.stringify(said), { status });
  }) as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    answer: (path: string, body: unknown, status = 200) => void answers.set(path, { status, body }),
    fail: (path: string, err: Error) => void answers.set(path, err),
    clear: () => void answers.clear(),
  };
}

/** The hides on the world's database, with every platform set up unless the test leaves one out */
function setup(o: { without?: Platform[] } = {}) {
  const w = world();
  const tg = fakeTelegram();
  const meta = fakeMeta();
  const logs: string[] = [];
  const alerts: string[] = [];
  const log: Logger = { info: (m) => logs.push(`info ${m}`), warn: (m) => logs.push(`warn ${m}`), error: (m) => logs.push(`error ${m}`) };
  const graph = (name: string) => createGraph({ token: 'page-token-test', version: 'v26.0', fetch: meta.fetch }, name);
  const has = (p: Platform) => !o.without?.includes(p);
  const make = () =>
    createHides({
      db: w.db,
      posts: w.posts,
      log,
      alert: (text) => alerts.push(text),
      telegram: has('telegram') ? tg.api : undefined,
      facebook: has('facebook') ? graph('فيسبوك') : undefined,
      instagram: has('instagram') ? graph('إنستجرام') : undefined,
      now: () => NOW,
    });
  return { ...w, tg, meta, logs, alerts, make, hides: make() };
}

interface HideRow {
  comment_id: number;
  state: string;
  tries: number;
  made_at: string;
  done_at: string | null;
  last_error: string | null;
}
const hideRows = (w: World): HideRow[] => w.db.prepare('SELECT comment_id, state, tries, made_at, done_at, last_error FROM comment_hides ORDER BY comment_id').all() as HideRow[];
const stateOf = (w: World, id: number) => hideRows(w).find((r) => r.comment_id === id)?.state ?? null;
const textOf = (w: World, id: number) => (w.db.prepare('SELECT text FROM comments WHERE id = ?').get(id) as { text: string }).text;

describe('ENG-03 hiding negative comments and spam', () => {
  it('ENG-03: a negative comment on Facebook is hidden with is_hidden, its text kept, and the admin told with the text and where it was', async () => {
    const s = setup();
    const c = s.comment();
    await s.hides.check();
    expect(s.meta.calls).toEqual([{ method: 'POST', path: c.commentId, body: { is_hidden: 'true', access_token: 'page-token-test' } }]);
    expect(hideRows(s)).toEqual([{ comment_id: c.id, state: 'hidden', tries: 0, made_at: NOW.toISOString(), done_at: NOW.toISOString(), last_error: null }]);
    expect(textOf(s, c.id)).toBe(RUDE);
    expect(s.alerts).toEqual([
      [
        'اتخفى تعليق سلبي على فيسبوك',
        `البوست ${s.postId}: https://www.facebook.com/${FB_POST}`,
        'من سارة محمد · 2026-11-27 12:10',
        '',
        `التعليق:\n${RUDE}`,
        '',
        'لو عايز ترجّعه، ظهّره تاني من صفحة التعليقات على البورد أو من فيسبوك.',
      ].join('\n'),
    ]);
    expect(s.logs).toContain(`info Hides: comment ${c.id} on post ${s.postId} (facebook) hidden: negative`);
  });

  it('ENG-03: spam on Instagram is hidden with hide, and the admin told it was spam there', async () => {
    const s = setup();
    const c = s.comment({ platform: 'instagram', text: SPAM, sort: 'spam' });
    await s.hides.check();
    expect(s.meta.calls).toEqual([{ method: 'POST', path: c.commentId, body: { hide: 'true', access_token: 'page-token-test' } }]);
    expect(stateOf(s, c.id)).toBe('hidden');
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^اتخفى تعليق سبام على إنستجرام\nالبوست \d+: https:\/\/www\.instagram\.com\/p\/TEST123\//);
    expect(s.alerts[0]).toContain(`التعليق:\n${SPAM}`);
  });

  it('ENG-03: a negative comment on Telegram is deleted in the discussion group, as Telegram cannot hide it; its text stays in the program', async () => {
    const s = setup();
    const c = s.comment({ platform: 'telegram' });
    await s.hides.check();
    expect(s.tg.calls).toEqual([{ method: 'deleteMessage', payload: { chat_id: GROUP, message_id: Number(c.commentId.split(':')[1]) } }]);
    expect(s.meta.calls).toEqual([]);
    expect(stateOf(s, c.id)).toBe('hidden');
    expect(textOf(s, c.id)).toBe(RUDE);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^اتمسح تعليق سلبي من جروب المناقشة على تليجرام \(تليجرام مفيهوش إخفاء\)\nالبوست \d+: https:\/\/t\.me\/TenderEgyptTest\/42\nمن سارة محمد · 2026-11-27 12:10/);
    expect(s.alerts[0]).toContain(`التعليق:\n${RUDE}`);
    expect(s.alerts[0]).toMatch(/مش هيرجع، بس نصه محفوظ في البرنامج\.$/);
  });

  it('ENG-03: a question, a thanks, another comment and one the AI could not sort are left as they are', async () => {
    const s = setup();
    for (const sort of ['question', 'thanks', 'other', null]) {
      s.comment({ sort });
      s.comment({ platform: 'telegram', sort });
    }
    await s.hides.check();
    expect(s.meta.calls).toEqual([]);
    expect(s.tg.calls).toEqual([]);
    expect(hideRows(s)).toEqual([]);
    expect(s.alerts).toEqual([]);
  });

  it('ENG-03: each comment is hidden once, a restart included; one sorted later is hidden at its check', async () => {
    const s = setup();
    const first = s.comment();
    await s.hides.check();
    await s.hides.check();
    const restarted = s.make();
    await restarted.check();
    expect(s.meta.calls).toHaveLength(1);
    const second = s.comment({ platform: 'instagram', sort: 'spam' });
    await restarted.check();
    expect(s.meta.calls.map((c) => c.path)).toEqual([first.commentId, second.commentId]);
    expect(s.alerts).toHaveLength(2);
  });

  it('ENG-03: the long text of a comment is cut to 1000 characters in the alert, and kept whole', async () => {
    const s = setup();
    const long = 'ك'.repeat(1500);
    const c = s.comment({ text: long });
    await s.hides.check();
    expect(s.alerts[0]).toContain(`التعليق:\n${'ك'.repeat(1000)}…\n`);
    expect(textOf(s, c.id)).toBe(long);
  });
});

describe('ENG-03 when a platform fails', () => {
  it("ENG-03: Meta's refusal leaves the comment failed, never tried again, and the admin gets it with the reason to hide it by hand", async () => {
    const s = setup();
    const c = s.comment();
    s.meta.answer(c.commentId, { error: { message: '(#200) Requires pages_manage_engagement permission', code: 200 } }, 403);
    await s.hides.check();
    expect(stateOf(s, c.id)).toBe('failed');
    expect(hideRows(s)[0]!.last_error).toBe('فيسبوك رفض: (#200) Requires pages_manage_engagement permission');
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^ماقدرتش أخفي تعليق سلبي على فيسبوك: فيسبوك رفض: \(#200\) Requires pages_manage_engagement permission\. اخفيه بنفسك من فيسبوك، مش هحاول تاني\nالبوست \d+: https:\/\/www\.facebook\.com\//);
    expect(s.alerts[0]).toContain(`التعليق:\n${RUDE}`);
    expect(s.logs.filter((l) => l.startsWith('error Hides'))).toHaveLength(1);
    await s.hides.check();
    expect(s.meta.calls).toHaveLength(1);
  });

  it('ENG-03: a bot that may not delete fails the comment, and the admin is told to delete it from the group by hand', async () => {
    const s = setup();
    const c = s.comment({ platform: 'telegram', sort: 'spam', text: SPAM });
    s.tg.fails.set('deleteMessage', { code: 400, description: "Bad Request: message can't be deleted" });
    await s.hides.check();
    expect(stateOf(s, c.id)).toBe('failed');
    expect(s.alerts[0]).toMatch(/^ماقدرتش أمسح تعليق سبام على تليجرام: تليجرام رفض: Bad Request: message can't be deleted\. امسحه بنفسك من جروب المناقشة، مش هحاول تاني\n/);
    await s.hides.check();
    expect(s.tg.calls).toHaveLength(1);
  });

  it('ENG-03: a platform not reached keeps its comments waiting with no try counted, skips the rest of them in that check, and is logged once', async () => {
    const s = setup();
    const fb1 = s.comment();
    const fb2 = s.comment({ sort: 'spam' });
    const ig = s.comment({ platform: 'instagram' });
    const down = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    s.meta.fail(fb1.commentId, down);
    await s.hides.check();
    await s.hides.check();
    expect(s.meta.calls.map((c) => c.path)).toEqual([fb1.commentId, ig.commentId, fb1.commentId]);
    expect(hideRows(s)).toEqual([expect.objectContaining({ comment_id: ig.id, state: 'hidden' })]);
    expect(s.logs.filter((l) => l.includes('could not be reached'))).toEqual(['warn Hides: facebook could not be reached; the comments wait for the next check: فيسبوك مش بيرد (ENOTFOUND)']);
    s.meta.clear();
    await s.hides.check();
    expect([stateOf(s, fb1.id), stateOf(s, fb2.id)]).toEqual(['hidden', 'hidden']);
    expect(s.alerts).toHaveLength(3);
  });

  it('ENG-03: Telegram not finding the group is a refusal, told to the admin, not a comment deleted before (RV96-01)', async () => {
    const s = setup();
    const c = s.comment({ platform: 'telegram' });
    s.tg.fails.set('deleteMessage', { code: 400, description: 'Bad Request: chat not found' });
    await s.hides.check();
    expect(stateOf(s, c.id)).toBe('failed');
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^ماقدرتش أمسح تعليق سلبي على تليجرام: تليجرام رفض: Bad Request: chat not found\./);
  });

  it('ENG-03: Telegram asking to wait (429) keeps the comment waiting with no try counted', async () => {
    const s = setup();
    const c = s.comment({ platform: 'telegram' });
    s.tg.fails.set('deleteMessage', { code: 429, description: 'Too Many Requests: retry after 5' });
    await s.hides.check();
    expect(hideRows(s)).toEqual([]);
    s.tg.fails.clear();
    await s.hides.check();
    expect(stateOf(s, c.id)).toBe('hidden');
  });

  it('ENG-03: a lost answer is tried again at the next checks, 3 times at most, then the comment is failed and the admin told', async () => {
    const s = setup();
    const c = s.comment();
    s.meta.answer(c.commentId, { error: { message: 'An unknown error has occurred.', code: 1 } }, 500);
    for (let i = 1; i < HIDE_TRIES; i++) {
      await s.hides.check();
      expect(hideRows(s)[0]).toMatchObject({ state: 'waiting', tries: i, done_at: null });
    }
    expect(s.alerts).toEqual([]);
    expect(s.logs.filter((l) => l.startsWith('warn Hides') && l.includes('may be hidden or not'))).toHaveLength(HIDE_TRIES - 1);
    await s.hides.check();
    expect(hideRows(s)[0]).toMatchObject({ state: 'failed', tries: HIDE_TRIES, done_at: NOW.toISOString() });
    expect(hideRows(s)[0]!.last_error).toMatch(/^فيسبوك رد بخطأ 500، ويمكن يكون اتنشر/);
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^ماقدرتش أخفي تعليق سلبي على فيسبوك: فيسبوك رد بخطأ 500/);
    await s.hides.check();
    expect(s.meta.calls).toHaveLength(HIDE_TRIES);
  });

  it('ENG-03: a lost answer that comes back the next time hides the comment then', async () => {
    const s = setup();
    const c = s.comment();
    s.meta.answer(c.commentId, { error: { message: 'Service temporarily unavailable', code: 2 } }, 503);
    await s.hides.check();
    s.meta.clear();
    await s.hides.check();
    expect(hideRows(s)[0]).toMatchObject({ state: 'hidden', tries: 1, last_error: null });
    expect(s.alerts).toHaveLength(1);
  });

  it("ENG-03: a Telegram comment deleted before the program got to it is gone, with no alert; after a lost answer it counts as hidden", async () => {
    const s = setup();
    const before = s.comment({ platform: 'telegram' });
    const lost = s.comment({ platform: 'telegram', sort: 'spam', text: SPAM });
    const notFound = { code: 400, description: 'Bad Request: message to delete not found' };
    const lostId = Number(lost.commentId.split(':')[1]);
    s.tg.fails.set(`deleteMessage ${Number(before.commentId.split(':')[1])}`, notFound);
    s.tg.fails.set(`deleteMessage ${lostId}`, new Error('socket hang up'));
    await s.hides.check();
    expect(hideRows(s).map((r) => [r.comment_id, r.state, r.tries])).toEqual([
      [before.id, 'gone', 0],
      [lost.id, 'waiting', 1],
    ]);
    expect(s.alerts).toEqual([]);
    expect(s.logs).toContain(`info Hides: comment ${before.id} on post ${s.postId} (telegram) was deleted before it could be`);
    // The first try deleted it, but its answer was lost: Telegram now finds nothing to delete.
    s.tg.fails.set(`deleteMessage ${lostId}`, notFound);
    await s.hides.check();
    expect(stateOf(s, lost.id)).toBe('hidden');
    expect(s.alerts).toHaveLength(1);
    expect(s.alerts[0]).toMatch(/^اتمسح تعليق سبام/);
  });
});

describe('ENG-03 what holds the hides', () => {
  it("ENG-03: the kill switch holds every hide and a platform's switch its own; they go once turned back", async () => {
    const s = setup();
    const fb = s.comment();
    const tg = s.comment({ platform: 'telegram' });
    s.posts.setKillSwitch(true);
    await s.hides.check();
    expect([s.meta.calls.length, s.tg.calls.length]).toEqual([0, 0]);
    s.posts.setKillSwitch(false);
    s.posts.setPlatformSwitch('facebook', false);
    await s.hides.check();
    expect([stateOf(s, fb.id), stateOf(s, tg.id)]).toEqual([null, 'hidden']);
    s.posts.setPlatformSwitch('facebook', true);
    await s.hides.check();
    expect(stateOf(s, fb.id)).toBe('hidden');
  });

  it('ENG-03: a switch turned while a comment is hidden holds the next ones of the same check', async () => {
    const s = setup();
    const ids = [s.comment({ platform: 'telegram' }), s.comment({ platform: 'telegram' }), s.comment({ platform: 'telegram' })].map((c) => c.id);
    let turn: (() => void) | null = () => s.posts.setKillSwitch(true);
    s.tg.api.config.use(async (prev, method, payload, signal) => {
      const answer = await prev(method, payload, signal);
      turn?.();
      turn = null;
      return answer;
    });
    await s.hides.check();
    expect(ids.map((id) => stateOf(s, id))).toEqual(['hidden', null, null]);
    s.posts.setKillSwitch(false);
    turn = () => s.posts.setPlatformSwitch('telegram', false);
    await s.hides.check();
    expect(ids.map((id) => stateOf(s, id))).toEqual(['hidden', 'hidden', null]);
  });

  it('ENG-03: after the stop no comment is hidden', async () => {
    const s = setup();
    s.comment();
    s.hides.stop();
    await s.hides.check();
    expect(s.meta.calls).toEqual([]);
  });

  it("ENG-03: a comment on a platform whose settings are missing waits, logged once; the others are hidden", async () => {
    const s = setup({ without: ['facebook'] });
    const fb = s.comment();
    const ig = s.comment({ platform: 'instagram' });
    await s.hides.check();
    await s.hides.check();
    expect([stateOf(s, fb.id), stateOf(s, ig.id)]).toEqual([null, 'hidden']);
    expect(s.logs.filter((l) => l.includes('cannot be hidden'))).toEqual(['warn Hides: the comments on facebook cannot be hidden, its settings are missing; they wait']);
  });

  it('ENG-03: at most 20 comments are hidden in one check, oldest first; the rest wait for the next', async () => {
    const s = setup();
    const ids = Array.from({ length: 22 }, () => s.comment({ platform: 'telegram', sort: 'spam' }).id);
    await s.hides.check();
    expect(hideRows(s).map((r) => r.comment_id)).toEqual(ids.slice(0, 20));
    await s.hides.check();
    expect(hideRows(s)).toHaveLength(22);
  });

  it('ENG-03: 20 comments held by a platform turned off do not hold the others back (RV96-02)', async () => {
    const s = setup({ without: ['instagram'] });
    for (let i = 0; i < 20; i++) s.comment();
    for (let i = 0; i < 20; i++) s.comment({ platform: 'instagram' });
    const tg = s.comment({ platform: 'telegram' });
    s.posts.setPlatformSwitch('facebook', false);
    await s.hides.check();
    expect(stateOf(s, tg.id)).toBe('hidden');
    expect(s.meta.calls).toEqual([]);
  });
});

const shownOf = (w: World, id: number) => w.db.prepare('SELECT state, shown_at, shown_by FROM comment_hides WHERE comment_id = ?').get(id);

describe('ENG-06 showing a hidden comment again from the board (ADR-084)', () => {
  it('ENG-06: a comment hidden on Facebook is shown with is_hidden=false, recorded with who asked, and never hidden again', async () => {
    const s = setup();
    const c = s.comment();
    await s.hides.check();
    s.meta.calls.length = 0;
    expect(await s.hides.show(c.id, '"board"')).toBe('التعليق ظهر تاني على فيسبوك، ومش هيستخبى تاني لوحده');
    expect(s.meta.calls).toEqual([{ method: 'POST', path: c.commentId, body: { is_hidden: 'false', access_token: 'page-token-test' } }]);
    expect(shownOf(s, c.id)).toEqual({ state: 'hidden', shown_at: NOW.toISOString(), shown_by: '"board"' });
    expect(s.logs).toContain(`info Hides: comment ${c.id} on post ${s.postId} (facebook) shown again from the board`);
    await s.hides.check();
    expect(s.meta.calls).toHaveLength(1);
    await expect(s.hides.show(c.id, '"board"')).rejects.toThrow('التعليق ده اتظهر تاني قبل كده');
  });

  it('ENG-06: a comment hidden on Instagram is shown with hide=false, even with the kill switch on', async () => {
    const s = setup();
    const c = s.comment({ platform: 'instagram', sort: 'spam', text: SPAM });
    await s.hides.check();
    s.posts.setKillSwitch(true);
    await s.hides.show(c.id, '"board"');
    expect(s.meta.calls.at(-1)).toEqual({ method: 'POST', path: c.commentId, body: { hide: 'false', access_token: 'page-token-test' } });
    expect(shownOf(s, c.id)).toMatchObject({ shown_by: '"board"' });
  });

  it('ENG-06: a comment Telegram deleted, one not hidden, or one with no Meta settings cannot be shown; nothing is called or recorded', async () => {
    const s = setup({ without: ['instagram'] });
    const tg = s.comment({ platform: 'telegram' });
    const failed = s.comment();
    const fine = s.comment({ sort: 'question' });
    const ig = s.comment({ platform: 'instagram' });
    s.meta.answer(failed.commentId, { error: { message: '(#200) Requires pages_manage_engagement permission', code: 200 } }, 403);
    await s.hides.check();
    s.db.prepare("INSERT INTO comment_hides (comment_id, state, made_at) VALUES (?, 'hidden', ?)").run(ig.id, NOW.toISOString());
    const before = s.meta.calls.length;
    await expect(s.hides.show(tg.id, '"board"')).rejects.toThrow('التعليق ده اتمسح من تليجرام (مفيهاش إخفاء)، فمايرجعش: نصه محفوظ هنا بس');
    await expect(s.hides.show(failed.id, '"board"')).rejects.toThrow('التعليق ده مش مستخبي');
    await expect(s.hides.show(fine.id, '"board"')).rejects.toThrow('التعليق ده مش مستخبي');
    await expect(s.hides.show(ig.id, '"board"')).rejects.toThrow('إعدادات إنستجرام مش موجودة، فمش هقدر أظهره من هنا: ظهّره من إنستجرام نفسها');
    expect(s.meta.calls).toHaveLength(before);
    expect(s.tg.calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(1);
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM comment_hides WHERE shown_at IS NOT NULL').get()).toEqual({ n: 0 });
  });

  it("ENG-06: Meta's refusal or no answer is said with its reason, and nothing is recorded, so it can be tried again", async () => {
    const s = setup();
    const c = s.comment();
    await s.hides.check();
    s.meta.answer(c.commentId, { error: { message: '(#10) Permission denied', code: 10 } }, 403);
    await expect(s.hides.show(c.id, '"board"')).rejects.toThrow('التعليق ماظهرش: فيسبوك رفضت (فيسبوك رفض: (#10) Permission denied). جرّب تاني أو ظهّره من فيسبوك نفسها');
    s.meta.fail(c.commentId, Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }));
    await expect(s.hides.show(c.id, '"board"')).rejects.toThrow(/^التعليق ماظهرش: مقدرتش أوصل لـ فيسبوك/);
    expect(shownOf(s, c.id)).toEqual({ state: 'hidden', shown_at: null, shown_by: null });
    s.meta.clear();
    await s.hides.show(c.id, '"board"');
    expect(shownOf(s, c.id)).toMatchObject({ shown_by: '"board"' });
  });

  it('ENG-06: two presses at once show it once; the second is told to wait (RV100-01)', async () => {
    const s = setup();
    const c = s.comment();
    await s.hides.check();
    s.meta.calls.length = 0;
    const [first, second] = await Promise.allSettled([s.hides.show(c.id, '"board"'), s.hides.show(c.id, '"board"')]);
    expect(first).toEqual({ status: 'fulfilled', value: 'التعليق ظهر تاني على فيسبوك، ومش هيستخبى تاني لوحده' });
    expect(second.status).toBe('rejected');
    expect((second as PromiseRejectedResult).reason.message).toBe('التعليق ده بيتظهر دلوقتي: استنى نتيجته');
    expect(s.meta.calls).toHaveLength(1);
  });

  it('ENG-06: after the stop nothing is shown', async () => {
    const s = setup();
    const c = s.comment();
    await s.hides.check();
    s.hides.stop();
    await expect(s.hides.show(c.id, '"board"')).rejects.toThrow('البرنامج بيقفل دلوقتي: جرّب تاني بعد ما يشتغل');
    expect(s.meta.calls).toHaveLength(1);
  });
});
