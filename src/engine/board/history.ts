import { type Format, PLATFORM_NAMES, PLATFORMS, type Platform, targetNames as names } from '../platforms.ts';
import { localTime, type Post, type PostEvent, type Posts, type Source, STATE_NAMES, storyTime, type Target, type TargetState } from '../posts/posts.ts';
import { type BoardLink, clock, esc, fullDay, image, type RestoreItem, shell, stateMark, targetLabel, when } from './page.ts';

/** The history page's state filter (APR-06): what came of a post on a platform */
export const HISTORY_STATES = {
  published: { title: 'اتنشر', states: ['published'] },
  rejected: { title: 'اترفض', states: ['rejected'] },
  expired: { title: 'فات ميعاده', states: ['expired'] },
  failed: { title: 'فشل', states: ['failed', 'unknown'] },
} as const satisfies Record<string, { title: string; states: readonly TargetState[] }>;
type StateKey = keyof typeof HISTORY_STATES;

/** At most this many days are shown at once, so the page stays quick (APR-06) */
export const MAX_HISTORY_DAYS = 31;

/** What the history page asks for, as the admin typed it in its filters */
export interface HistoryFilters {
  from: string;
  to: string;
  platform: Platform | '';
  state: StateKey | '';
  item: string;
}

/** What the history page shows (APR-06) */
export interface HistoryView {
  filters: HistoryFilters;
  /** The days shown, newest first, each with its posts newest first */
  days: { day: string; posts: Post[] }[];
  events: Map<number, PostEvent[]>;
  /** The days before and after with a post, when one day is shown */
  near: { before: string | null; after: string | null } | null;
  today: string;
  name: (post: Post) => string;
  /** How the search names what it looks for, such as "رقم المناقصة" */
  searchLabel: string;
  /** Said above the posts: a range cut short, a search that is not a number */
  note: string | null;
  /** The idea's own pages, linked in the header (ADR-071) */
  links?: readonly BoardLink[] | undefined;
  /** The board's address of a browser publisher's screenshot (APR-16); null for one it does not serve */
  screenshot?: ((file: string) => string | null) | undefined;
}

export interface HistoryOptions {
  describe?: ((post: Post) => string) | undefined;
  /** The idea's item kinds and how to read an ID typed in the search; without any, the text is looked for as it is */
  items?: readonly RestoreItem[] | undefined;
  searchLabel?: string | undefined;
  now: Date;
  links?: readonly BoardLink[] | undefined;
  screenshot?: ((file: string) => string | null) | undefined;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (text: unknown): text is string => typeof text === 'string' && DAY.test(text) && localTime(new Date(`${text}T12:00`)).slice(0, 10) === text;
const addDays = (day: string, by: number) => {
  const d = new Date(`${day}T12:00`);
  d.setDate(d.getDate() + by);
  return localTime(d).slice(0, 10);
};
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/**
 * Reads the page's filters (APR-06): one day by default, today; a range of at most MAX_HISTORY_DAYS; a search by an
 * item's ID, whatever its day. Asks the posts only to read.
 */
export function historyView(posts: Posts, params: Record<string, unknown>, options: HistoryOptions): HistoryView {
  const today = localTime(options.now).slice(0, 10);
  const notes: string[] = [];
  let from = isDay(params.from) ? params.from : null;
  let to = isDay(params.to) ? params.to : null;
  if ((text(params.from) && !from) || (text(params.to) && !to)) notes.push('فيه تاريخ مش صحيح: اتعرض اللي ينفع منه');
  from ??= to ?? today;
  to ??= from;
  if (from > to) [from, to] = [to, from];
  if (addDays(from, MAX_HISTORY_DAYS - 1) < to) {
    from = addDays(to, -(MAX_HISTORY_DAYS - 1));
    notes.push(`المدى أطول من ${MAX_HISTORY_DAYS} يوم: اتعرض آخر ${MAX_HISTORY_DAYS} يوم منه`);
  }
  const platform = (PLATFORMS as readonly string[]).includes(text(params.platform)) ? (text(params.platform) as Platform) : '';
  const state = Object.hasOwn(HISTORY_STATES, text(params.state)) ? (text(params.state) as StateKey) : '';
  const item = text(params.item).slice(0, 100);
  const searchLabel = options.searchLabel ?? 'الرقم';

  const kinds = options.items ?? [];
  const items = item === '' ? undefined : kinds.length === 0 ? [{ kind: null, id: item }] : kinds.flatMap((k) => {
          const id = k.parse(item);
          return id === null ? [] : [{ kind: k.kind, id }];
        });
  if (items?.length === 0) notes.push(`"${item}" مش ${searchLabel}`);

  const found = posts.history({ from, to, platform: platform || undefined, states: state ? HISTORY_STATES[state].states : undefined, items });
  const byDay = new Map<string, Post[]>();
  for (const post of found) {
    const day = firstAt(post).slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), post]);
  }
  // One day asked is shown even with no post, so its neighbours can be reached.
  const one = items === undefined && from === to;
  if (one && !byDay.has(from)) byDay.set(from, []);
  const name = (post: Post) => (options.describe ? options.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);
  return {
    filters: { from, to, platform, state, item },
    days: [...byDay].map(([day, list]) => ({ day, posts: list })),
    events: posts.events(found.map((p) => p.id)),
    near: one ? posts.nearDays(from) : null,
    today,
    name,
    searchLabel,
    note: notes.length > 0 ? notes.join('، ') : null,
    links: options.links,
    screenshot: options.screenshot,
  };
}

const firstAt = (post: Post) => post.targets.map((t) => t.at).sort()[0] ?? '';

/** The history page (APR-06): read only, no form on it changes a post */
export function historyPage(view: HistoryView): string {
  const f = view.filters;
  const option = (value: string, title: string, chosen: string) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(title)}</option>`;
  const filters = `<form class="filters" method="get" action="/history">
<label>من<input type="date" name="from" value="${esc(f.from)}"></label>
<label>لحد<input type="date" name="to" value="${esc(f.to)}"></label>
<label>المنصة<select name="platform">${option('', 'كل المنصات', f.platform)}${PLATFORMS.map((p) => option(p, PLATFORM_NAMES[p], f.platform)).join('')}</select></label>
<label>الحالة<select name="state">${option('', 'الكل', f.state)}${Object.entries(HISTORY_STATES).map(([key, s]) => option(key, s.title, f.state)).join('')}</select></label>
<label class="search">${esc(view.searchLabel)}<input type="search" name="item" value="${esc(f.item)}" placeholder="من أي يوم"></label>
<button class="go">اعرض</button>${f.item || f.platform || f.state || f.from !== view.today || f.to !== view.today ? '<a class="clear" href="/history">النهارده</a>' : ''}
</form>`;
  const note = view.note ? `<p class="flash err" role="status">${esc(view.note)}</p>` : '';
  const heading = f.item ? `<h2 class="found">كل البوستات اللي فيها ${esc(f.item)}</h2>` : '';
  const days = view.days.map((d) => day(d.day, d.posts, view)).join('');
  const none = view.days.length === 0 ? `<p class="empty">${f.item ? 'مفيش بوست فيه ده' : 'مفيش بوستات في المدى ده'}</p>` : '';
  return shell('التاريخ', 'history', `<main id="history">${filters}${note}${heading}${days}${none}</main><script>${RECORD_SCRIPT}</script>`, STYLE, view.links);
}

/** A link to the day, with the other filters kept */
function dayLink(day: string, view: HistoryView, label: string): string {
  const query = new URLSearchParams({ from: day, to: day });
  if (view.filters.platform) query.set('platform', view.filters.platform);
  if (view.filters.state) query.set('state', view.filters.state);
  return `<a href="/history?${esc(query.toString())}">${label}</a>`;
}

function day(dayText: string, posts: Post[], view: HistoryView): string {
  const title = `${esc(fullDay(dayText))} ${dayText.slice(0, 4)}`;
  const nav = view.near
    ? `<div class="day-nav">${view.near.before ? dayLink(view.near.before, view, `→ ${esc(fullDay(view.near.before))}`) : '<span></span>'}<h2>${title}</h2>${
        view.near.after ? dayLink(view.near.after, view, `${esc(fullDay(view.near.after))} ←`) : '<span></span>'
      }</div>`
    : `<div class="day-nav"><h2>${title}</h2></div>`;
  const counts = Object.entries(HISTORY_STATES)
    .map(([key, s]) => ({ key, title: s.title, n: posts.filter((p) => p.targets.some((t) => (s.states as readonly TargetState[]).includes(t.state))).length }))
    .filter((c) => c.n > 0);
  const summary = counts.length > 0 ? `<div class="summary">${counts.map((c) => `<span class="pill ${c.key}">${esc(c.title)} ${c.n}</span>`).join('')}</div>` : '';
  if (posts.length === 0) return `<section class="day">${nav}<p class="empty">مفيش بوستات اليوم ده</p></section>`;
  return `<section class="day">${nav}${summary}<table><thead><tr><th>الميعاد</th><th></th><th>البوست</th><th>المنصات</th><th>الموافقة</th><th></th></tr></thead><tbody>${posts
    .map((p) => row(p, view))
    .join('')}</tbody></table></section>`;
}

/** Each state as a short word beside its platform, with its colour */
const STATE_CLASS: Record<TargetState, string> = {
  prepared: 'wait',
  approved: 'wait',
  publishing: 'wait',
  published: 'published',
  rejected: 'rejected',
  expired: 'expired',
  failed: 'failed',
  unknown: 'failed',
};
/** Why a target expired, as its last `expired` event says */
const EXPIRED_NAMES: Record<string, string> = { approval: 'الموافقة فاتت', missed: 'فات ميعاده', limit: 'المنصة وصلت لحدها', ended: 'البوست خلص' };
const FROM: Record<Source, string> = { board: 'من البورد', bot: 'من تليجرام', scheduler: '', idea: '', restore: 'من صفحة الاسترجاع' };
/**
 * Where a change came from, and who pressed it on the bot (APR-14): "من تليجرام (أحمد، @ahmed_x)"; the chat's ID when
 * the press had no name. In brackets, as some lines go on with a colon after it. A change recorded before APR-14 has no
 * `who` and says where only.
 */
function fromOf(e: PostEvent): string {
  const where = FROM[e.source];
  if (!where) return '';
  const who = e.detail?.who as { chat?: unknown; name?: unknown; username?: unknown } | undefined;
  if (!who || typeof who !== 'object') return ` ${where}`;
  const name = typeof who.name === 'string' && who.name ? who.name : null;
  const user = typeof who.username === 'string' && who.username ? `@${who.username}` : null;
  const label = [name, user].filter(Boolean).join('، ') || (typeof who.chat === 'string' && who.chat ? `chat ${who.chat}` : '');
  return label ? ` ${where} (${label})` : ` ${where}`;
}
const link = (url: unknown) => (typeof url === 'string' && /^https?:\/\//.test(url) ? ` <a href="${esc(url)}" target="_blank" rel="noreferrer">اللينك</a>` : '');
type Named = { platform: Platform; format: Format };
const feed = (platform: Platform): Named => ({ platform, format: 'feed' });
const story = (platform: Platform): Named => ({ platform, format: 'story' });
const localOf = (iso: string) => localTime(new Date(iso));
/**
 * A browser publisher's screenshot of a failure (APR-16, ADR-042): a link that opens it when the board serves it, else
 * only that it was kept; nothing without one
 */
function shotOf(file: unknown, view: HistoryView): string {
  if (typeof file !== 'string' || file === '') return '';
  const url = view.screenshot?.(file) ?? null;
  return url ? ` <a href="${esc(url)}" target="_blank" rel="noreferrer">صورة الشاشة</a>` : ' (صورة الشاشة محفوظة)';
}

function row(post: Post, view: HistoryView): string {
  const events = view.events.get(post.id) ?? [];
  const first = firstAt(post);
  // A story a minute after its post is at the post's time, as the board says it (EXT-01).
  const sameTime = post.targets.every((t) => t.at === (t.format === 'story' ? storyTime(first, post.endsAt) : first));
  const expiredWhy = (t: Target) => {
    const last = events.filter((e) => e.action === 'expired' && e.platform === t.platform && e.format === t.format).at(-1);
    return EXPIRED_NAMES[String(last?.detail?.reason)] ?? STATE_NAMES.expired;
  };
  const platforms = post.targets
    .map((t) => {
      // A published post the admin deleted from the bot (APR-15) keeps its state, and says it is gone.
      const gone = t.state === 'published' && t.deletedAt !== null;
      const word = gone ? 'اتمسح' : t.state === 'expired' ? expiredWhy(t) : t.state === 'rejected' ? HISTORY_STATES.rejected.title : STATE_NAMES[t.state];
      const own = sameTime ? '' : ` <span class="why">${esc(t.at.slice(0, 10) === first.slice(0, 10) ? clock(t.at.slice(11, 16)) : when(t.at, view.today))}</span>`;
      const why = t.lastError && t.state !== 'published' ? ` <span class="why">${esc(t.lastError)}</span>` : '';
      // A failed or unknown target links the screenshot its last outcome kept (APR-16).
      const outcome = t.state === 'failed' || t.state === 'unknown' ? events.filter((e) => (e.action === 'failed' || e.action === 'unknown') && e.platform === t.platform && e.format === t.format).at(-1) : undefined;
      const shot = outcome ? shotOf(outcome.detail?.screenshot, view) : '';
      return `<div class="p">${targetLabel(t)}${own} <span class="s ${gone ? STATE_CLASS.rejected : STATE_CLASS[t.state]}">${stateMark(gone ? 'rejected' : t.state)} ${esc(word)}</span>${t.state === 'published' && !gone ? link(t.externalId) : ''}${why}${shot}</div>`;
    })
    .join('');
  // A click opens the image with the post's captions, as on the board (FIX-07), a rejected platform's too (RV52-01)
  const thumb = image(post, 'thumb', true);
  const time = view.filters.item ? when(first, view.today) : clock(first.slice(11, 16));
  return `<tr data-post="${post.id}"><td class="time">${esc(time)}</td><td>${thumb}</td><td class="what"><b>${esc(view.name(post))}</b><span>بوست ${post.id}</span></td><td><div class="plats">${platforms}</div></td><td class="why decided">${esc(decision(post, events))}</td><td><button type="button" class="rec-btn" data-record="${post.id}" aria-expanded="false">السجل</button></td></tr>
<tr class="record" id="record-${post.id}" hidden><td colspan="6"><ol>${record(events, first.slice(0, 10), view)}</ol></td></tr>`;
}

/**
 * Who decided and when: waiting for approval while a target waits for it; else the approval that still holds, a
 * rejection, or approval left to close. A target sent again with a new time, or a platform added, waits for a new
 * approval, so the one before no longer holds (RV45-01); a story sent again alone leaves its post's approval holding
 * (EXT-01), as it is waiting while it waits.
 */
function decision(post: Post, events: PostEvent[]): string {
  if (post.targets.some((t) => t.state === 'prepared')) return 'مستني الموافقة';
  let said: string | null = null;
  for (const e of events) {
    const at = clock(localOf(e.at).slice(11, 16));
    const from = fromOf(e);
    // The program's own approval with APPROVAL=off (APR-15) says so; taken back when approval is on again.
    if (e.action === 'approved') said = e.source === 'scheduler' ? `اتوافق عليه لوحده · ${at}` : `اتوافق عليه${from} · ${at}`;
    else if (
      e.action === 'back to prepared' ||
      e.action === 'approval taken back' ||
      (e.action === 'time changed' && ((e.detail?.was && e.detail.format !== 'story') || e.detail?.storyWas)) ||
      (e.action === 'platforms changed' && Array.isArray(e.detail?.on) && e.detail.on.length > 0)
    )
      said = null;
    else if (e.action === 'rejected') said = `اترفض${from} · ${at}`;
    else if (e.action === 'expired' && e.detail?.reason === 'approval' && said === null && typeof e.detail.closedAt === 'string') said = `ماحدش وافق لحد ${clock(e.detail.closedAt.slice(11, 16))}`;
  }
  if (said !== null) return said;
  return events[0]?.source === 'restore' ? 'اتسجل من صفحة الاسترجاع' : '';
}

/**
 * The post's record (APR-06), oldest first: one line per change, the same change to several platforms at once in one
 * line, each with its time
 */
function record(events: PostEvent[], postDay: string, view: HistoryView): string {
  const today = view.today;
  const lines: { e: PostEvent; targets: Named[] }[] = [];
  for (const e of events) {
    const last = lines.at(-1);
    const target = e.platform ? { platform: e.platform, format: e.format ?? 'feed' } : null;
    if (
      last &&
      target &&
      last.targets.length > 0 &&
      last.e.action === e.action &&
      last.e.source === e.source &&
      last.e.revision === e.revision &&
      localOf(last.e.at) === localOf(e.at) &&
      JSON.stringify(last.e.detail) === JSON.stringify(e.detail)
    ) {
      last.targets.push(target);
      continue;
    }
    lines.push({ e, targets: target ? [target] : [] });
  }
  return lines
    .map(({ e, targets }) => {
      const line = describeEvent(e, targets, view);
      if (line === null) return '';
      const local = localOf(e.at);
      const at = local.slice(0, 10) === postDay ? clock(local.slice(11, 16)) : when(local, today);
      return `<li class="${line.cls}"><span class="at">${esc(at)}</span>${line.html}</li>`;
    })
    .join('');
}

const GOOD = ['approved', 'published', 'marked published', 'recorded published'];
const BAD = ['failed', 'unknown', 'expired'];

/** One recorded change as the admin reads it; null for one another line already says */
function describeEvent(e: PostEvent, targets: Named[], view: HistoryView): { html: string; cls: string } | null {
  const today = view.today;
  const d = e.detail ?? {};
  const on = esc(names(targets));
  const from = esc(fromOf(e));
  const time = (at: unknown) => (typeof at === 'string' ? esc(when(at, today)) : '');
  const list = (value: unknown) => (Array.isArray(value) ? value.filter((p): p is Platform => (PLATFORMS as readonly unknown[]).includes(p)) : []);
  const ids = (value: unknown) => (Array.isArray(value) ? esc(value.map((i: { id?: unknown }) => String(i?.id ?? '')).join('، ')) : '');
  const error = typeof d.error === 'string' ? `: ${esc(d.error)}` : '';
  let html: string;
  switch (e.action) {
    case 'created': {
      const made = [...(Array.isArray(d.targets) ? list(d.targets.map((t: { platform?: unknown }) => t?.platform)) : []).map(feed), ...list(d.stories).map(story)];
      html = `البوست اتعمل${from}${made.length > 0 ? ` لـ ${esc(names(made))}` : ''}${d.items ? ` على ${ids(d.items)}` : ''}`;
      break;
    }
    case 'approved':
      html = e.source === 'scheduler' ? `اتوافق عليه لوحده على ${on} (APPROVAL=off)` : `اتوافق عليه على ${on}${from}`;
      break;
    // APPROVAL=off (APR-15): why the program left the post to the admin, and its approval taken back when it is on again
    case 'held':
      html = `ماتوافقش عليه لوحده ومستني موافقة الأدمن${typeof d.reason === 'string' ? `: ${esc(d.reason)}` : ''}`;
      break;
    case 'approval taken back':
      html = `الموافقة اللي البرنامج عملها لوحده على ${on} اتشالت (APPROVAL=on): يستنى موافقة الأدمن`;
      break;
    case 'deleted':
      html = `اتمسح من ${on}${from}`;
      break;
    case 'rejected':
      html = `${d.was ? 'اتشال' : 'اترفض'} على ${on}${from}`;
      break;
    case 'back to prepared':
      html = `الموافقة على ${on} اتشالت عشان البوست اتغيّر: يستنى موافقة تاني`;
      break;
    case 'caption edited':
      html = `كابشن ${esc(names(list([d.platform]).map(feed)))} اتعدّل${from}`;
      break;
    case 'time changed': {
      // A post's time moves its stories a minute after it (ADR-052); a story given its own time says so.
      const which = d.platforms ? list(d.platforms).map(feed) : list([d.platform]).map((p) => (d.format === 'story' ? story(p) : feed(p)));
      const stories = list(d.stories).map(story);
      const old = Array.isArray(d.from) ? [...new Set(d.from)].map(time).join('، ') : time(d.from);
      const withStory = d.story || (which.length > 0 && stories.length > 0) ? '، والستوري بعده بدقيقة' : '';
      // An archive post given another day ends with it, and says its day by name (ADR-099, APR-19).
      const ends = d.ends && typeof d.ends === 'object' ? `، وآخره بقى ${time((d.ends as { to?: unknown }).to)}` : '';
      html = `ميعاد ${esc(names(which.length > 0 ? which : stories))} اتغيّر${old ? ` من ${old}` : ''} لـ ${time(d.to)}${from}${d.was ? ' واتبعت تاني للموافقة' : ''}${withStory}${
        d.storyWas ? '، والستوري اتبعت تاني للموافقة' : ''
      }${ends}${d.reworded ? '، وكلامه اتكتب تاني بيومه' : ''}`;
      break;
    }
    case 'platforms changed': {
      // A platform taken off takes its story with it; one added gets its story (ADR-052).
      const off = list(d.off).map(feed);
      const added = [...list(d.on).map(feed), ...list(d.stories).map(story)];
      html = `المنصات اتغيّرت${from}:${off.length > 0 ? ` اتشال ${esc(names(off))}` : ''}${off.length > 0 && added.length > 0 ? '،' : ''}${added.length > 0 ? ` اتضاف ${esc(names(added))}` : ''}`;
      break;
    }
    case 'platform taken off':
    case 'story taken off':
      return null;
    case 'stories taken off':
      html = `اتشال ${esc(names(list(d.platforms).map(story)))}${from}، والبوست فضل زي ما هو`;
      break;
    case 'image regenerated':
      html = `صورة جديدة${from}`;
      break;
    case 'own image':
      html = `الأدمن حط صورة من عنده${from}${typeof d.width === 'number' && typeof d.height === 'number' ? ` (${d.width}×${d.height})` : ''}`;
      break;
    case 'item swapped':
      html = `اتبدّل${from}: ${ids(d.from)} بـ ${ids(d.to)}`;
      break;
    case 'expired':
      html =
        d.reason === 'missed'
          ? `${on} فات ميعاده بأكتر من ساعة ومااتنشرش`
          : d.reason === 'limit'
            ? `${on} ماتنشرش: المنصة وصلت لحدها في اليوم`
            : d.reason === 'ended'
              ? `البوست خلص قبل ما ${on} يتنشر`
              : `فات ميعاد الموافقة على ${on}${typeof d.closedAt === 'string' ? ` (كان ${esc(clock(d.closedAt.slice(11, 16)))})` : ''}`;
      break;
    // Its outcome says it: published, failed or unknown
    case 'publishing':
      return null;
    case 'retrying':
      html = `محاولة${typeof d.attempt === 'number' ? ` رقم ${d.attempt}` : ' تانية'} على ${on}${typeof d.error === 'string' ? ` (اللي قبلها فشلت: ${esc(d.error)})` : ''}`;
      break;
    case 'retry dropped':
      html = `${typeof d.error === 'string' ? `المحاولة على ${on} فشلت: ${esc(d.error)}، واللي بعدها` : `المحاولة على ${on}`} اتلغت: ${d.reason === 'kill switch' ? 'النشر اتوقف' : d.reason === 'platform off' ? `${on} اتقفلت من البورد` : 'البرنامج وقف'}، ومفيش حاجة اتبعتت`;
      break;
    case 'published':
      html = `اتنشر على ${on}${d.found ? ' (اتعرف لما البرنامج اشتغل)' : ''}${link(d.link)}`;
      break;
    case 'marked published':
      html = `اتسجل إنه اتنشر على ${on}${from}${link(d.link)}`;
      break;
    case 'failed':
      html = `فشل على ${on}${error}${shotOf(d.screenshot, view)}`;
      break;
    case 'unknown':
      html = `مش معروف اتنشر على ${on} ولا لأ${error}${shotOf(d.screenshot, view)}`;
      break;
    case 'recorded published':
      html = `اتسجل من صفحة الاسترجاع إنه اتنشر على ${on}${link(d.link)}`;
      break;
    case 'recorded not published':
      html = `اتسجل من صفحة الاسترجاع إنه ماتنشرش على ${on}`;
      break;
    default:
      html = `${esc(e.action)}${targets.length > 0 ? ` · ${on}` : ''}${from}`;
  }
  return { html, cls: GOOD.includes(e.action) ? 'good' : BAD.includes(e.action) ? 'bad' : '' };
}

/** "السجل" opens and closes the post's record under it */
const RECORD_SCRIPT = `
document.addEventListener('click', (e) => {
  const button = e.target.closest('[data-record]');
  if (!button) return;
  const record = document.getElementById('record-' + button.dataset.record);
  record.hidden = !record.hidden;
  button.textContent = record.hidden ? 'السجل' : 'اقفل السجل';
  button.setAttribute('aria-expanded', String(!record.hidden));
  button.closest('tr').classList.toggle('open', !record.hidden);
});`;

const STYLE = `
#history { max-width: 1280px; margin: 0 auto; }
.filters { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 12px 14px; display: flex; gap: 14px; align-items: end; flex-wrap: wrap; }
.filters label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; opacity: .85; margin: 0; }
.filters .search input { width: 180px; }
.filters select { min-width: 130px; }
.filters .go { background: #1F2A44; color: #fff; border-color: #1F2A44; padding-inline: 22px; }
.filters .go:hover { background: #2C3B60; }
.filters .clear { align-self: center; font-size: 14px; }
#history > .flash { margin-top: 12px; }
.found { font-size: 18px; margin: 22px 0 0; }
.day-nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 22px 0 10px; }
.day-nav h2 { margin: 0; font-size: 20px; }
.day-nav a { text-decoration: none; padding: 8px 14px; border: 1px solid #D5DBE7; border-radius: 10px; background: #fff; font-size: 14px; font-weight: 600; color: #1F2A44; box-shadow: 0 1px 2px rgba(31,42,68,.06); }
.day-nav a:hover { background: #F3F5FA; border-color: #B9C2D6; }
.summary { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
.pill { font-size: 13px; padding: 3px 12px; border-radius: 999px; }
.pill.published, .s.published { background: #E7F4EC; color: #1F7A3A; }
.pill.rejected, .s.rejected { background: #EEF0F3; color: #4B5563; }
.pill.expired, .s.expired { background: #FFF4E0; color: #B45309; }
.pill.failed, .s.failed { background: #FDECEA; color: #B42318; }
.s.wait { background: #EEF1F8; color: #2C3B60; }
#history table { width: 100%; border-collapse: separate; border-spacing: 0; background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; overflow: hidden; }
#history th { text-align: right; font-size: 13px; opacity: .75; font-weight: 600; padding: 10px 12px; background: #FAF8F3; border-bottom: 1px solid #E8DFD0; }
#history td { padding: 12px; border-bottom: 1px solid #F0ECE4; vertical-align: top; font-size: 14px; }
#history .time { font-weight: 700; white-space: nowrap; }
#history td img { width: 56px; height: 56px; object-fit: cover; border-radius: 6px; border: 1px solid #E8DFD0; display: block; }
#history .what b { display: block; margin-bottom: 3px; overflow-wrap: anywhere; }
#history .what span { opacity: .65; font-size: 13px; }
.plats { display: flex; flex-direction: column; gap: 4px; }
.p { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 13px; }
.p .s { padding: 1px 8px; border-radius: 6px; font-size: 12px; }
#history .why { font-size: 12px; opacity: .75; }
#history .decided { white-space: nowrap; }
.rec-btn { font-size: 13px; padding: 5px 12px; border-radius: 8px; white-space: nowrap; }
#history tr.open td { background: #FBFAF6; }
#history tr.record td { padding: 6px 12px 16px; }
.record ol { list-style: none; margin: 0; padding: 0 18px 0 0; border-right: 2px solid #E8DFD0; }
.record li { position: relative; padding: 4px 14px 10px 0; font-size: 13px; }
.record li::before { content: ""; position: absolute; right: -7px; top: 9px; width: 10px; height: 10px; border-radius: 50%; background: #2C3B60; }
.record li.bad::before { background: #B42318; }
.record li.good::before { background: #1F7A3A; }
.record .at { opacity: .65; margin-left: 8px; font-variant-numeric: tabular-nums; }
@media (max-width: 900px) {
  #history table, #history tbody, #history tr, #history td { display: block; }
  #history thead { display: none; }
  #history td { border-bottom: 0; padding: 6px 12px; }
  #history tr { border-bottom: 1px solid #F0ECE4; }
  /* A closed record stays closed when rows are blocks (RV45-04) */
  #history tr[hidden] { display: none; }
}
`;
