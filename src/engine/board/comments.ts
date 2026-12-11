import { COMMENT_SORTS, type CommentSort, SORT_NAMES } from '../comments/sort.ts';
import type { Db } from '../db/database.ts';
import { type Format, PLATFORM_NAMES, type Platform } from '../platforms.ts';
import { localTime, type Post, type Posts } from '../posts/posts.ts';
import { type BoardLink, clock, esc, type Flash, fullDay, platformName, shell } from './page.ts';

/** What the comments page shows (ENG-06, ADR-084): one Cairo day of comments, by post, then its messages */
export interface CommentsView {
  day: string;
  today: string;
  /** The days before and after with a comment or a message */
  near: { before: string | null; after: string | null };
  /** The day's comments and messages by sort; `null` is not sorted yet */
  counts: { sort: CommentSort | null; n: number }[];
  /** The day's commented posts, newest first, each with its comments oldest first */
  posts: { postId: number; name: string; comments: CommentRow[] }[];
  messages: MessageRow[];
  /** A sent reply can be deleted from the page */
  canDelete: boolean;
  /** A hidden comment can be shown again from the page */
  canShow: boolean;
  /** Said above the day: a date that is not one */
  note: string | null;
  links?: readonly BoardLink[] | undefined;
}

export interface CommentsOptions {
  describe?: ((post: Post) => string) | undefined;
  now: Date;
  canDelete: boolean;
  canShow: boolean;
  links?: readonly BoardLink[] | undefined;
}

/** A reply as the page shows it, a comment's or a message's */
interface ReplyCols {
  reply_id: number | null;
  reply_state: ReplyState | null;
  reply_kind: 'ai' | 'thanks' | 'admin' | null;
  reply_text: string | null;
  reply_auto: number | null;
  reply_error: string | null;
  deleted_by: string | null;
}

interface CommentRow extends ReplyCols {
  id: number;
  platform: Platform;
  post_id: number;
  format: Format | null;
  post_link: string | null;
  author_name: string | null;
  text: string;
  created_at: string;
  sort: CommentSort | null;
  sort_tries: number;
  hide_state: HideState | null;
  hide_error: string | null;
  shown_at: string | null;
}

interface MessageRow extends ReplyCols {
  id: number;
  platform: Platform;
  sender_name: string | null;
  text: string;
  link: string;
  created_at: string;
  sort: CommentSort | null;
  sort_tries: number;
}

type ReplyState = 'waiting' | 'admin' | 'approved' | 'sending' | 'sent' | 'failed' | 'unknown' | 'dropped' | 'deleted' | 'late';
type HideState = 'waiting' | 'hidden' | 'gone' | 'failed';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (text: unknown): text is string => typeof text === 'string' && DAY.test(text) && localTime(new Date(`${text}T12:00`)).slice(0, 10) === text;
const addDays = (day: string, by: number) => {
  const d = new Date(`${day}T12:00`);
  d.setDate(d.getDate() + by);
  return localTime(d).slice(0, 10);
};
/** A Cairo day's start as the ISO stamps the comments keep */
const startOf = (day: string) => new Date(`${day}T00:00`).toISOString();
const dayOf = (iso: string | null) => (iso === null ? null : localTime(new Date(iso)).slice(0, 10));

const REPLY_COLS = `r.id AS reply_id, r.state AS reply_state, r.kind AS reply_kind, r.text AS reply_text, r.auto AS reply_auto, r.last_error AS reply_error, r.deleted_by`;

/** Reads one day of comments and messages (ENG-06, ADR-084): today by default; reads only */
export function commentsView(db: Db, posts: Posts, params: Record<string, unknown>, options: CommentsOptions): CommentsView {
  const today = localTime(options.now).slice(0, 10);
  const asked = typeof params.day === 'string' ? params.day.trim() : '';
  const day = isDay(asked) ? asked : today;
  const from = startOf(day);
  const to = startOf(addDays(day, 1));

  const comments = db
    .prepare(
      `SELECT c.id, c.platform, c.post_id, t.format, t.external_id AS post_link, c.author_name, c.text, c.created_at, c.sort, c.sort_tries,
         ${REPLY_COLS}, h.state AS hide_state, h.last_error AS hide_error, h.shown_at
       FROM comments c LEFT JOIN post_targets t ON t.id = c.target_id LEFT JOIN comment_replies r ON r.comment_id = c.id LEFT JOIN comment_hides h ON h.comment_id = c.id
       WHERE c.created_at >= ? AND c.created_at < ? ORDER BY c.created_at, c.id`,
    )
    .all(from, to) as CommentRow[];
  const messages = db
    .prepare(
      `SELECT m.id, m.platform, m.sender_name, m.text, m.link, m.created_at, m.sort, m.sort_tries, ${REPLY_COLS}
       FROM messages m LEFT JOIN message_replies r ON r.message_id = m.id
       WHERE m.created_at >= ? AND m.created_at < ? ORDER BY m.created_at, m.id`,
    )
    .all(from, to) as MessageRow[];

  const byPost = new Map<number, CommentRow[]>();
  for (const c of comments) byPost.set(c.post_id, [...(byPost.get(c.post_id) ?? []), c]);
  const name = (id: number) => {
    const post = posts.get(id);
    if (!post) return `بوست ${id}`;
    return options.describe ? options.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`;
  };

  const counts = [...COMMENT_SORTS, null]
    .map((sort) => ({ sort, n: [...comments, ...messages].filter((c) => c.sort === sort).length }))
    .filter((c) => c.n > 0);
  const both = `SELECT created_at FROM comments UNION ALL SELECT created_at FROM messages`;
  const before = db.prepare(`SELECT MAX(created_at) AS at FROM (${both}) WHERE created_at < ?`).get(from) as { at: string | null };
  const after = db.prepare(`SELECT MIN(created_at) AS at FROM (${both}) WHERE created_at >= ?`).get(to) as { at: string | null };
  return {
    day,
    today,
    near: { before: dayOf(before.at), after: dayOf(after.at) },
    counts,
    posts: [...byPost]
      .sort((a, b) => b[0] - a[0])
      .map(([postId, list]) => ({ postId, name: name(postId), comments: list })),
    messages,
    canDelete: options.canDelete,
    canShow: options.canShow,
    note: asked !== '' && asked !== day ? `"${asked}" مش تاريخ: اتعرض النهارده` : null,
    links: options.links,
  };
}

/** The comments page (ENG-06, ADR-084) */
export function commentsPage(view: CommentsView, flash?: Flash): string {
  return shell('التعليقات', 'comments', commentsBody(view, flash), STYLE, view.links);
}

/** The page's own part, which its actions answer with, and what came of the last one on top */
export function commentsBody(view: CommentsView, flash?: Flash): string {
  const message = flash ? `<p class="flash ${flash.ok ? 'ok' : 'err'}" role="status">${esc(flash.text)}</p>` : '';
  const note = view.note ? `<p class="flash err" role="status">${esc(view.note)}</p>` : '';
  const go = (day: string, label: string) => `<a href="/comments?day=${esc(day)}">${label}</a>`;
  const nav = `<div class="day-nav">${view.near.before ? go(view.near.before, `→ ${esc(fullDay(view.near.before))}`) : '<span></span>'}<h2>${esc(fullDay(view.day))} ${view.day.slice(0, 4)}</h2>${
    view.near.after ? go(view.near.after, `${esc(fullDay(view.near.after))} ←`) : '<span></span>'
  }</div>`;
  const picker = `<form class="filters" method="get" action="/comments"><label>اليوم<input type="date" name="day" value="${esc(view.day)}"></label><button class="go">اعرض</button>${
    view.day !== view.today ? '<a class="clear" href="/comments">النهارده</a>' : ''
  }</form>`;
  const summary =
    view.counts.length > 0
      ? `<div class="summary">${view.counts.map((c) => `<span class="pill sort-${c.sort ?? 'none'}">${esc(c.sort ? SORT_NAMES[c.sort] : 'لسه ماتصنّفش')} ${c.n}</span>`).join('')}</div>`
      : '';
  const postsPart = view.posts
    .map((p) => `<section class="post" data-post="${p.postId}"><h3>${esc(p.name)} <span class="sub">بوست ${p.postId}</span></h3><ul class="items">${p.comments.map((c) => commentItem(c, view)).join('')}</ul></section>`)
    .join('');
  const messagesPart =
    view.messages.length > 0 ? `<section class="post messages"><h3>الرسايل</h3><ul class="items">${view.messages.map((m) => messageItem(m, view)).join('')}</ul></section>` : '';
  const none = view.posts.length === 0 && view.messages.length === 0 ? '<p class="empty">مفيش تعليقات ولا رسايل اليوم ده</p>' : '';
  return `<main id="comments">${picker}${message}${note}${nav}${summary}${postsPart}${messagesPart}${none}</main>`;
}

/** A link opened in a new tab, only to a web address */
const link = (url: string | null, label: string) => (url !== null && /^https?:\/\//.test(url) ? ` <a href="${esc(url)}" target="_blank" rel="noreferrer">${label}</a>` : '');
const time = (iso: string) => clock(localTime(new Date(iso)).slice(11, 16));
const sortPill = (c: { sort: CommentSort | null; sort_tries: number }) =>
  `<span class="pill sort-${c.sort ?? 'none'}">${esc(c.sort ? SORT_NAMES[c.sort] : c.sort_tries > 0 ? `ماتصنّفش (${c.sort_tries} محاولات)` : 'لسه ماتصنّفش')}</span>`;
const vals = (view: CommentsView) => esc(JSON.stringify({ day: view.day }));

function commentItem(c: CommentRow, view: CommentsView): string {
  const where = `${c.format === 'story' ? 'ستوري ' : ''}${platformName(c.platform)}`;
  const head = `<div class="head"><span class="at">${esc(time(c.created_at))}</span>${where}<b>${esc(c.author_name ?? 'مش معروف')}</b>${sortPill(c)}${link(c.post_link, 'البوست')}</div>`;
  const text = `<p class="said">${esc(c.text) || '<i>(من غير نص)</i>'}</p>`;
  return `<li data-comment="${c.id}">${head}${text}${hideLine(c, view)}${replyLine(c, 'comment', view)}</li>`;
}

function messageItem(m: MessageRow, view: CommentsView): string {
  const head = `<div class="head"><span class="at">${esc(time(m.created_at))}</span>${platformName(m.platform)}<b>${esc(m.sender_name ?? 'مش معروف')}</b>${sortPill(m)}${link(m.link, 'المحادثة')}</div>`;
  return `<li data-message="${m.id}">${head}<p class="said">${esc(m.text) || '<i>(من غير نص)</i>'}</p>${replyLine(m, 'message', view)}</li>`;
}

/** The platforms whose hide deleted the comment, as they have no hide (ADR-080, ADR-083) */
const DELETES: Partial<Record<Platform, true>> = { telegram: true, linkedin: true };

function hideLine(c: CommentRow, view: CommentsView): string {
  if (c.hide_state === null) return '';
  const deletes = DELETES[c.platform] === true;
  const name = PLATFORM_NAMES[c.platform];
  let text: string;
  let cls = 'bad';
  let button = '';
  if (c.hide_state === 'hidden' && c.shown_at !== null) {
    text = `البرنامج خبّاه، وظهر تاني من البورد · ${when(c.shown_at)}`;
    cls = 'ok';
  } else if (c.hide_state === 'hidden') {
    text = deletes ? `البرنامج مسحه من ${name} (مفيهاش إخفاء): نصه محفوظ هنا بس` : `البرنامج خبّاه على ${name}`;
    if (!deletes && view.canShow) {
      button = ` <button class="small" hx-post="/comments/${c.id}/show" hx-vals="${vals(view)}" hx-confirm="${esc(`التعليق ده هيظهر تاني على ${name} لكل الناس، ومش هيستخبى تاني لوحده. متأكد؟`)}">ظهّره تاني</button>`;
    }
  } else if (c.hide_state === 'waiting') text = deletes ? 'هيتمسح في الجولة الجاية' : 'هيستخبى في الجولة الجاية';
  else if (c.hide_state === 'gone') text = 'اتمسح قبل ما البرنامج يوصله';
  else text = `${deletes ? 'ماتمسحش' : 'ماستخباش'}: ${c.hide_error ?? 'مش معروف ليه'}`;
  return `<p class="line hide ${cls}">🙈 ${esc(text)}${button}</p>`;
}

const REPLY_NAMES: Record<ReplyState, string> = {
  waiting: 'مستني موافقتك على تليجرام',
  admin: 'مستني ردك على تليجرام',
  approved: 'هيتبعت',
  sending: 'بيتبعت',
  sent: 'اتبعت',
  failed: 'ماتبعتش',
  unknown: 'مش معروف اتبعت ولا لأ',
  dropped: 'من غير رد',
  deleted: 'اتمسح',
  late: 'فات ميعاده',
};
const KIND_NAMES = { ai: 'رد الـ AI', thanks: 'رد الشكر', admin: 'ردك' } as const;

/** Who deleted a reply, as recorded: the board, or the bot's admin as JSON (ENG-02) */
function deletedBy(value: string | null): string {
  if (value === null) return '';
  let who: unknown;
  try {
    who = JSON.parse(value);
  } catch {
    return '';
  }
  if (who === 'board') return ' من البورد';
  if (!who || typeof who !== 'object') return '';
  const w = who as { name?: unknown; username?: unknown };
  const label = [typeof w.name === 'string' ? w.name : '', typeof w.username === 'string' && w.username ? `@${w.username}` : ''].filter(Boolean).join('، ');
  return label ? ` من تليجرام (${label})` : ' من تليجرام';
}

function replyLine(r: ReplyCols & { id: number }, of: 'comment' | 'message', view: CommentsView): string {
  if (r.reply_id === null || r.reply_state === null) return '';
  const state = r.reply_state;
  const word = `${REPLY_NAMES[state]}${state === 'sent' && r.reply_auto === 1 ? ' لوحده' : ''}${state === 'deleted' ? deletedBy(r.deleted_by) : ''}`;
  const kind = r.reply_kind ? `${KIND_NAMES[r.reply_kind]}: ` : '';
  const text = r.reply_text ? `<span class="reply-text">${esc(kind)}${esc(r.reply_text)}</span>` : '';
  const why = (state === 'failed' || state === 'unknown' || state === 'late') && r.reply_error ? ` <span class="why">${esc(r.reply_error)}</span>` : '';
  // A message's reply cannot be deleted from the program (ADR-081): only a comment's.
  const button =
    of === 'comment' && state === 'sent' && view.canDelete
      ? ` <button class="small reject" hx-post="/comments/replies/${r.reply_id}/delete" hx-vals="${vals(view)}" hx-confirm="الرد ده هيتمسح من المنصة. متأكد؟">امسح الرد</button>`
      : '';
  const cls = state === 'sent' ? 'ok' : state === 'deleted' || state === 'dropped' ? 'off' : state === 'failed' || state === 'unknown' || state === 'late' ? 'bad' : 'wait';
  return `<p class="line reply ${cls}">↩ <span class="s">${esc(word)}</span>${why}${button}${text ? `<br>${text}` : ''}</p>`;
}

const when = (iso: string) => localTime(new Date(iso)).replace('T', ' ').slice(0, 16);

const STYLE = `
#comments { max-width: 1100px; margin: 0 auto; }
.filters { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 12px 14px; display: flex; gap: 14px; align-items: end; flex-wrap: wrap; }
.filters label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; opacity: .85; margin: 0; }
.filters .go { background: #1F2A44; color: #fff; border-color: #1F2A44; padding-inline: 22px; }
.filters .clear { align-self: center; font-size: 14px; }
#comments > .flash { margin-top: 12px; }
.day-nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 22px 0 10px; }
.day-nav h2 { margin: 0; font-size: 20px; }
.day-nav a { text-decoration: none; padding: 8px 14px; border: 1px solid #D5DBE7; border-radius: 10px; background: #fff; font-size: 14px; font-weight: 600; color: #1F2A44; }
.summary { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
.pill { font-size: 12px; padding: 2px 10px; border-radius: 999px; background: #EEF1F8; color: #2C3B60; white-space: nowrap; }
.pill.sort-question { background: #E3ECFB; color: #1E4FA3; }
.pill.sort-thanks { background: #E7F4EC; color: #1F7A3A; }
.pill.sort-negative, .pill.sort-spam { background: #FDECEA; color: #B42318; }
.post { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 12px 16px; margin-bottom: 14px; }
.post h3 { margin: 0 0 8px; font-size: 16px; overflow-wrap: anywhere; }
.post h3 .sub { font-size: 13px; opacity: .6; font-weight: normal; }
.items { list-style: none; margin: 0; padding: 0; }
.items li { padding: 10px 0; border-top: 1px solid #F0ECE4; }
.items li:first-child { border-top: 0; }
.head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 13px; }
.head .at { font-weight: 700; font-variant-numeric: tabular-nums; }
.said { margin: 6px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.line { margin: 4px 0; font-size: 13px; }
.line .s { padding: 1px 8px; border-radius: 6px; }
.line.ok .s { background: #E7F4EC; color: #1F7A3A; }
.line.bad .s, .line.hide.bad { color: #B42318; }
.line.bad .s { background: #FDECEA; }
.line.off .s { background: #EEF0F3; color: #4B5563; }
.line.wait .s { background: #FFF4E0; color: #B45309; }
.reply-text { display: inline-block; margin-top: 4px; padding: 6px 10px; background: #FAF8F3; border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.why { font-size: 12px; opacity: .75; }
`;
