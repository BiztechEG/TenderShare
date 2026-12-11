import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type BoardComments, buildBoardServer } from '../src/engine/board/server.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, PostRefused } from '../src/engine/posts/posts.ts';
import { postsDb, publishedAt, ready, TEST_KINDS } from './fixtures/posts.ts';

// Times on the page are local, as in the program, where main sets Cairo; CI runs in UTC.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

// Made up for the tests: no real page, account, post or person.
const FB_LINK = 'https://www.facebook.com/1000001_2000002';

/**
 * Two posts published on 2026-12-10, with comments that day and the next as the comments' check keeps them, and a
 * message on 2026-12-12 (Cairo days; the stamps are UTC as the platforms give them).
 */
function world() {
  const db = postsDb();
  // The posts are made before their time; the page is read on 2026-12-11.
  let clock = new Date('2026-12-09T12:00');
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock });
  const make = (id: string, platforms: Platform[]) => {
    const postId = posts.create(ready({ endsAt: null, captions: { telegram: 'كابشن تليجرام', facebook: 'كابشن فيسبوك', instagram: 'كابشن إنستجرام', linkedin: 'كابشن لينكدإن' }, items: [{ kind: 'tender', id }], targets: platforms.map((platform) => ({ platform, at: '2026-12-10T10:00' })) }));
    const target = (p: Platform) => posts.get(postId)!.targets.find((t) => t.platform === p)!.id;
    return { postId, target };
  };
  const first = make('100', ['telegram', 'facebook', 'instagram']);
  const second = make('200', ['facebook', 'linkedin']);
  clock = new Date('2026-12-11T12:00');
  publishedAt(db, first.target('telegram'), '2026-12-10T08:00:00.000Z', 'https://t.me/TenderEgyptTest/42');
  publishedAt(db, first.target('facebook'), '2026-12-10T08:00:00.000Z', FB_LINK);
  publishedAt(db, first.target('instagram'), '2026-12-10T08:00:00.000Z', 'javascript:alert(1)');
  publishedAt(db, second.target('facebook'), '2026-12-10T08:00:00.000Z', 'https://www.facebook.com/1000001_3000003');
  publishedAt(db, second.target('linkedin'), '2026-12-10T08:00:00.000Z', 'https://www.linkedin.com/feed/update/urn:li:activity:1');

  let n = 0;
  const keep = db.prepare(
    `INSERT INTO comments (platform, comment_id, target_id, post_id, author_name, text, created_at, kept_at, sort, sort_tries) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const comment = (w: { postId: number; target: (p: Platform) => number }, platform: Platform, at: string, text: string, sort: string | null, author = 'سارة محمد') =>
    Number(keep.run(platform, `c${++n}`, w.target(platform), w.postId, author, text, at, at, sort, sort === null ? 1 : 0).lastInsertRowid);
  const reply = db.prepare(`INSERT INTO comment_replies (comment_id, kind, state, text, auto, made_at, sent_id, deleted_by, last_error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const hide = db.prepare(`INSERT INTO comment_hides (comment_id, state, made_at, last_error, shown_at, shown_by) VALUES (?, ?, ?, ?, ?, ?)`);
  const MADE = '2026-12-11T09:00:00.000Z';

  // 2026-12-11 in Cairo starts at 2026-12-10T22:00Z.
  const yesterday = comment(first, 'telegram', '2026-12-10T21:59:00.000Z', 'من امبارح', 'other');
  const question = comment(first, 'telegram', '2026-12-10T22:05:00.000Z', 'آخر ميعاد إمتى؟', 'question');
  reply.run(question, 'ai', 'sent', 'يوم 15 ديسمبر', 1, MADE, '-1001500:700', null, null);
  const thanks = comment(first, 'facebook', '2026-12-11T08:30:00.000Z', 'شكرا <b>ليكم</b>', 'thanks');
  reply.run(thanks, 'thanks', 'deleted', 'العفو', 0, MADE, 'r1', JSON.stringify({ chat: '111', name: 'Admin', username: 'admin_test' }), null);
  const rude = comment(first, 'facebook', '2026-12-11T09:00:00.000Z', 'نصابين', 'negative');
  hide.run(rude, 'hidden', MADE, null, null, null);
  const spam = comment(first, 'instagram', '2026-12-11T09:10:00.000Z', 'اكسب فلوس', 'spam');
  hide.run(spam, 'hidden', MADE, null, '2026-12-11T10:00:00.000Z', '"board"');
  const tgSpam = comment(first, 'telegram', '2026-12-11T09:20:00.000Z', 'رابط مشبوه', 'spam');
  hide.run(tgSpam, 'hidden', MADE, null, null, null);
  const failedHide = comment(first, 'facebook', '2026-12-11T09:30:00.000Z', 'كلام وحش', 'negative');
  hide.run(failedHide, 'failed', MADE, 'فيسبوك رفض: (#200) Requires pages_manage_engagement permission', null, null);
  const unsorted = comment(second, 'linkedin', '2026-12-11T11:00:00.000Z', 'مستني', null);
  const waiting = comment(second, 'facebook', '2026-12-11T12:00:00.000Z', 'فين الكراسة؟', 'question');
  reply.run(waiting, 'ai', 'waiting', 'من الموقع', 0, MADE, null, null, null);
  const boardDeleted = comment(second, 'facebook', '2026-12-11T12:30:00.000Z', 'ينفع أقدم؟', 'question');
  reply.run(boardDeleted, 'ai', 'deleted', 'أيوه', 0, MADE, 'r2', '"board"', null);

  const message = db
    .prepare(`INSERT INTO messages (platform, message_id, conversation_id, sender_id, sender_name, text, link, created_at, kept_at, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('facebook', 'm1', 't1', 's1', 'أحمد علي', 'عايز أعرف الأسعار', 'https://business.facebook.com/latest/inbox/all?selected_item_id=1', '2026-12-12T07:00:00.000Z', '2026-12-12T07:00:00.000Z', 'question');
  db.prepare(`INSERT INTO message_replies (message_id, kind, state, text, auto, made_at, sent_id) VALUES (?, 'ai', 'sent', 'الأسعار على الموقع', 1, ?, 'mr1')`).run(Number(message.lastInsertRowid), MADE);

  return { db, posts, first, second, ids: { yesterday, question, thanks, rude, spam, tgSpam, failedHide, unsorted, waiting, boardDeleted } };
}

/** The board on the world, with the comments page; `actions` replaces what the program would give it */
function board(actions: Partial<Omit<BoardComments, 'db'>> | null = {}) {
  const w = world();
  const calls: string[] = [];
  const comments: BoardComments | undefined =
    actions === null
      ? undefined
      : {
          db: w.db,
          deleteReply: async (id) => {
            calls.push(`delete ${id}`);
            return 'اتمسح الرد على التعليق على البوست 1 (تليجرام)';
          },
          showComment: async (id, by) => {
            calls.push(`show ${id} ${by}`);
            return 'التعليق ظهر تاني على فيسبوك، ومش هيستخبى تاني لوحده';
          },
          ...actions,
        };
  const describe = (post: { items: { id: string }[] }) => `مناقصة ${post.items[0]!.id}`;
  const app = buildBoardServer({ version: 't', posts: w.posts, actions: { describe }, ...(comments ? { comments } : {}) });
  cleanup.push(() => app.close());
  const get = async (url: string) => {
    const res = await app.inject({ method: 'GET', url });
    return { status: res.statusCode, body: res.body };
  };
  const post = async (url: string, payload = '', headers: Record<string, string> = {}) => {
    const res = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'hx-request': 'true', origin: 'http://127.0.0.1:4300', ...headers },
      payload,
    });
    return { status: res.statusCode, body: res.body };
  };
  return { ...w, app, calls, get, post };
}

/** One comment's item on the page */
const item = (body: string, id: number) => body.match(new RegExp(`<li data-comment="${id}">[\\s\\S]*?</li>`))?.[0] ?? '';

describe('ENG-06 the comments page: a day of comments by post, then its messages', () => {
  it('ENG-06: the header links the page; without comments read there is no page', async () => {
    const b = board();
    const home = await b.get('/');
    expect(home.body).toContain('<a href="/comments">التعليقات</a>');
    const none = board(null);
    expect((await none.get('/')).body).not.toContain('/comments');
    expect((await none.get('/comments')).status).toBe(404);
  });

  it("ENG-06: today's page holds the day's comments by post, newest post first, each with its time, platform, author, text and sort", async () => {
    const b = board();
    const page = await b.get('/comments?day=2026-12-11');
    expect(page.status).toBe(200);
    expect(page.body).toContain('<a href="/comments" class="here" aria-current="page">التعليقات</a>');
    // The comment at 23:59 Cairo the day before is not on it; the one at 00:05 is.
    expect(item(page.body, b.ids.yesterday)).toBe('');
    expect(item(page.body, b.ids.question)).toContain('12:05 ص');
    const second = page.body.indexOf(`data-post="${b.second.postId}"`);
    const first = page.body.indexOf(`data-post="${b.first.postId}"`);
    expect(second).toBeGreaterThan(-1);
    expect(first).toBeGreaterThan(second);
    expect(page.body).toContain('مناقصة 100 <span class="sub">بوست 1</span>');
    const rude = item(page.body, b.ids.rude);
    expect(rude).toContain('<span class="pn p-facebook">فيسبوك</span>');
    expect(rude).toContain('<b>سارة محمد</b>');
    expect(rude).toContain('<p class="said">نصابين</p>');
    expect(rude).toContain('<span class="pill sort-negative">سلبي</span>');
    expect(item(page.body, b.ids.unsorted)).toContain('ماتصنّفش (1 محاولات)');
    // The day's messages are on their own day.
    expect(page.body).not.toContain('الرسايل');
  });

  it('ENG-06: the day heads with its counts by sort, and links to the nearest days with a comment or a message', async () => {
    const b = board();
    const page = (await b.get('/comments?day=2026-12-11')).body;
    expect(page).toContain(
      '<div class="summary"><span class="pill sort-question">سؤال 3</span><span class="pill sort-thanks">شكر 1</span><span class="pill sort-negative">سلبي 2</span><span class="pill sort-spam">سبام 2</span><span class="pill sort-none">لسه ماتصنّفش 1</span></div>',
    );
    expect(page).toMatch(/<a href="\/comments\?day=2026-12-10">→ [^<]+<\/a>/);
    expect(page).toMatch(/<a href="\/comments\?day=2026-12-12">[^<]+ ←<\/a>/);
    const messages = (await b.get('/comments?day=2026-12-12')).body;
    expect(messages).toContain('<h3>الرسايل</h3>');
    expect(messages).toContain('<b>أحمد علي</b>');
    expect(messages).toContain('<a href="https://business.facebook.com/latest/inbox/all?selected_item_id=1" target="_blank" rel="noreferrer">المحادثة</a>');
    expect(messages).toContain('اتبعت لوحده');
    expect(messages).toMatch(/<a href="\/comments\?day=2026-12-11">/);
    expect(messages).not.toMatch(/day=2026-12-13/);
    const empty = (await b.get('/comments?day=2026-12-20')).body;
    expect(empty).toContain('مفيش تعليقات ولا رسايل اليوم ده');
  });

  it('ENG-06: today is shown by default, and a date that is not one says so', async () => {
    const b = board();
    const today = (await b.get('/comments')).body;
    expect(today).toContain('value="2026-12-11"');
    const bad = (await b.get('/comments?day=2026-02-30')).body;
    expect(bad).toContain('&quot;2026-02-30&quot; مش تاريخ: اتعرض النهارده');
    expect(bad).toContain('value="2026-12-11"');
  });

  it("ENG-06: each reply says its state and text, and who deleted it; each hide what came of it", async () => {
    const b = board();
    const page = (await b.get('/comments?day=2026-12-11')).body;
    expect(item(page, b.ids.question)).toContain('<span class="s">اتبعت لوحده</span>');
    expect(item(page, b.ids.question)).toContain('رد الـ AI: يوم 15 ديسمبر');
    expect(item(page, b.ids.thanks)).toContain('<span class="s">اتمسح من تليجرام (Admin، @admin_test)</span>');
    expect(item(page, b.ids.boardDeleted)).toContain('<span class="s">اتمسح من البورد</span>');
    expect(item(page, b.ids.waiting)).toContain('<span class="s">مستني موافقتك على تليجرام</span>');
    expect(item(page, b.ids.rude)).toContain('البرنامج خبّاه على فيسبوك');
    expect(item(page, b.ids.spam)).toContain('البرنامج خبّاه، وظهر تاني من البورد · 2026-12-11 12:00');
    expect(item(page, b.ids.tgSpam)).toContain('البرنامج مسحه من تليجرام (مفيهاش إخفاء): نصه محفوظ هنا بس');
    expect(item(page, b.ids.failedHide)).toContain('ماستخباش: فيسبوك رفض: (#200) Requires pages_manage_engagement permission');
    expect(item(page, b.ids.unsorted)).not.toContain('🙈');
  });

  it("ENG-06: the post's link is there only when it is a web address, and the texts are escaped", async () => {
    const b = board();
    const page = (await b.get('/comments?day=2026-12-11')).body;
    expect(item(page, b.ids.rude)).toContain(`<a href="${FB_LINK}" target="_blank" rel="noreferrer">البوست</a>`);
    expect(item(page, b.ids.spam)).not.toContain('<a href');
    expect(page).not.toContain('javascript:');
    expect(item(page, b.ids.thanks)).toContain('شكرا &lt;b&gt;ليكم&lt;/b&gt;');
  });
});

describe('ENG-06 deleting a reply and showing a comment from the page', () => {
  it('ENG-06: a sent reply to a comment has the delete button, with a confirmation; nothing else has one', async () => {
    const b = board();
    const page = (await b.get('/comments?day=2026-12-11')).body;
    const question = item(page, b.ids.question);
    expect(question).toContain('hx-post="/comments/replies/1/delete"');
    expect(question).toContain('hx-vals="{&quot;day&quot;:&quot;2026-12-11&quot;}"');
    expect(question).toContain('hx-confirm="الرد ده هيتمسح من المنصة. متأكد؟"');
    expect(page.match(/\/delete"/g)).toHaveLength(1);
    // A message's reply is not deleted from the program.
    expect((await b.get('/comments?day=2026-12-12')).body).not.toContain('/delete"');
  });

  it('ENG-06: a comment hidden on Facebook or Instagram and not shown yet has the show button; a Telegram one, a failed hide or one shown already has none', async () => {
    const b = board();
    const page = (await b.get('/comments?day=2026-12-11')).body;
    expect(item(page, b.ids.rude)).toContain(`hx-post="/comments/${b.ids.rude}/show"`);
    expect(item(page, b.ids.rude)).toContain('hx-confirm="التعليق ده هيظهر تاني على فيسبوك لكل الناس، ومش هيستخبى تاني لوحده. متأكد؟"');
    expect(page.match(/\/show"/g)).toHaveLength(1);
  });

  it('ENG-06: without the actions the page has no buttons, and their routes are not there', async () => {
    const b = board({ deleteReply: undefined, showComment: undefined });
    const page = (await b.get('/comments?day=2026-12-11')).body;
    expect(page).not.toContain('hx-post');
    expect((await b.post('/comments/replies/1/delete', 'day=2026-12-11')).status).toBe(404);
    expect((await b.post(`/comments/${b.ids.rude}/show`, 'day=2026-12-11')).status).toBe(404);
  });

  it('ENG-06: a delete or a show is done by the program, and answered with the same day and what came of it', async () => {
    const b = board();
    const deleted = await b.post('/comments/replies/1/delete', 'day=2026-12-11');
    expect(deleted.status).toBe(200);
    expect(deleted.body.startsWith('<main id="comments">')).toBe(true);
    expect(deleted.body).toContain('<p class="flash ok" role="status">اتمسح الرد على التعليق على البوست 1 (تليجرام)</p>');
    expect(deleted.body).toContain('value="2026-12-11"');
    const shown = await b.post(`/comments/${b.ids.rude}/show`, 'day=2026-12-12');
    expect(shown.body).toContain('التعليق ظهر تاني على فيسبوك، ومش هيستخبى تاني لوحده');
    expect(shown.body).toContain('value="2026-12-12"');
    expect(b.calls).toEqual(['delete 1', `show ${b.ids.rude} "board"`]);
  });

  it("ENG-06: a refusal is shown with its reason; an unexpected failure says so, its details in the log", async () => {
    const b = board({
      deleteReply: async () => {
        throw new PostRefused('ماقدرتش أمسح الرد على التعليق: تليجرام رفض. جرّب تاني أو امسحه من تليجرام نفسها');
      },
      showComment: async () => {
        throw new Error('boom');
      },
    });
    const refused = await b.post('/comments/replies/1/delete', 'day=2026-12-11');
    expect(refused.body).toContain('<p class="flash err" role="status">ماقدرتش أمسح الرد على التعليق: تليجرام رفض. جرّب تاني أو امسحه من تليجرام نفسها</p>');
    const failed = await b.post(`/comments/${b.ids.rude}/show`, 'day=2026-12-11');
    expect(failed.body).toContain('حصل خطأ مش متوقع والتعليق ماظهرش. التفاصيل في اللوج.');
  });

  it('ENG-06: an action from another site, or not from htmx, is refused before the program is asked', async () => {
    const b = board();
    expect((await b.post('/comments/replies/1/delete', '', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await b.post('/comments/replies/1/delete', '', { 'hx-request': 'false' })).status).toBe(403);
    expect(b.calls).toEqual([]);
  });
});
