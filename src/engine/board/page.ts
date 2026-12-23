import { type Format, FORMATS, PLATFORM_NAMES, PLATFORMS, type Platform, targetName, targetNames } from '../platforms.ts';
import type { Headline, StatusNote } from '../posts/actions.ts';
import {
  type KillSwitch,
  localTime,
  MISSED_AFTER_MINUTES,
  type PlatformSwitch,
  type Post,
  SELF_APPROVED,
  STATE_NAMES,
  storyTime,
  type Target,
  timesAgainOf,
  type TargetState,
  type TimeRange,
  type TimeSave,
  UNSETTLED,
} from '../posts/posts.ts';

/**
 * The board's groups by target state (APR-01, APR-05): the posts waiting for approval take the page, the rest a narrow
 * side. Rejected targets are not shown; published ones only the day of their time; expired ones the day they expire
 * (APR-03), missed ones until the admin gives them a new time or takes them off (ADR-031).
 */
export const GROUPS = {
  waiting: { title: 'مستني موافقتك', states: ['prepared'] },
  approved: { title: 'متوافق عليه', states: ['approved'] },
  published: { title: 'اتنشر النهارده', states: ['publishing', 'published'] },
  attention: { title: 'محتاج تدخلك', states: ['failed', 'unknown', 'expired'] },
} as const satisfies Record<string, { title: string; states: readonly TargetState[] }>;

export interface Flash {
  ok: boolean;
  text: string;
}

export interface PageOptions {
  /** A line naming the post for the admin (the idea's), in place of its kind and items */
  describe?: ((post: Post) => string) | undefined;
  /** The post's title and tags apart (the idea's, FIX-07); without it the board shows the line */
  headline?: ((post: Post) => Headline | null) | undefined;
  /** Whether the idea can give a new image, or another item */
  canRegenerate: boolean;
  canSwap: boolean;
  /** Whether the admin can put an image of their own on a post (APR-08) */
  canUpload?: boolean | undefined;
  /** Why the post's image may not go out as it is, such as a shape Instagram refuses (APR-08); null when none */
  imageWarning?: ((post: Post) => string | null) | undefined;
  /** The kill switch as it is now (APR-04); without it the board shows no switch */
  killSwitch?: (() => KillSwitch) | undefined;
  /** Each platform's switch as it is now (APR-07); without it the board shows none */
  platformSwitches?: (() => Record<Platform, PlatformSwitch>) | undefined;
  /** The platforms with a publisher set up; the others show that instead of a switch (APR-07) */
  setUp?: readonly Platform[] | undefined;
  /** When approval of a post closes, local time (APR-03); without it the board does not say */
  closesAt?: ((post: Post) => string | null) | undefined;
  /**
   * The times a save can be given (APR-13, APR-19): its first time, local, and its last day; null when none. Without
   * it the times offered are the quarter hours to the post's end.
   */
  timeRange?: ((post: Post, save?: TimeSave) => TimeRange | null) | undefined;
  /** What the idea shows in the status bar, such as its last fetch (APR-05) */
  status?: (() => StatusNote[]) | undefined;
  /** The targets that went out today (RV44-02); without it, those whose time is today */
  publishedToday?: (() => Set<number>) | undefined;
  now?: (() => Date) | undefined;
  /** The idea's own pages, linked in the header (ADR-071) */
  links?: readonly BoardLink[] | undefined;
  /**
   * Given with APPROVAL=off only (APR-15): why the program did not approve a waiting post by itself; null when it was
   * not held. An approved post then says whether the program approved it.
   */
  heldReason?: ((post: Post) => string | null) | undefined;
}

/** A waiting post stands out once less than this is left before its approval closes (APR-05) */
export const URGENT_MINUTES = 60;

/** Text put into HTML, escaped */
export function esc(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** "14:30" → "2:30 م" */
export function clock(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
}

/** A local "YYYY-MM-DD" in full: "الاتنين 30 نوفمبر" */
export function fullDay(day: string): string {
  const d = new Date(`${day}T12:00`);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const nextDay = (day: string, by: number) => {
  const d = new Date(`${day}T12:00`);
  d.setDate(d.getDate() + by);
  return localTime(d).slice(0, 10);
};

/** A local "YYYY-MM-DDTHH:MM" as the board says every time (APR-05): "النهارده 5:30 م", "بكرة 9:00 ص", "الخميس 3 ديسمبر 2:30 م" */
export function when(at: string, today: string): string {
  const day = at.slice(0, 10);
  const name = day === today ? 'النهارده' : day === nextDay(today, 1) ? 'بكرة' : day === nextDay(today, -1) ? 'امبارح' : fullDay(day);
  return `${name} ${clock(at.slice(11, 16))}`;
}

/** Minutes as the admin reads them: "40 دقيقة", "3 ساعات و10 دقايق" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
  const mins = m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتين' : m <= 10 ? `${m} دقايق` : `${m} دقيقة`;
  if (h === 0) return mins;
  return m === 0 ? hours : `${hours} و${mins}`;
}

/**
 * What is left before approval closes, from its milliseconds: closed only at the closing moment itself, under a minute
 * said so (RV78-03). The page's countdown runs the same function.
 */
export function leftText(ms: number): string {
  if (ms <= 0) return 'قفلت';
  return ms < 60000 ? 'فاضل أقل من دقيقة' : 'فاضل ' + duration(Math.floor(ms / 60000));
}

/** The whole page: htmx sends every action's answer, the board again, into #board */
export function page(posts: Post[], options: PageOptions, flash?: Flash): string {
  return shell('بورد الموافقة', 'board', board(posts, options, flash), '', options.links);
}

/** A page the header links to */
export interface BoardLink {
  href: string;
  title: string;
}

/** The engine's pages the header links to (APR-06); the idea's own come after them (ADR-071) */
const NAV: readonly BoardLink[] = [
  { href: '/', title: 'بورد الموافقة' },
  { href: '/history', title: 'التاريخ' },
];

/**
 * A page of the board: htmx puts every action's answer into the element `target`; the header links the engine's pages
 * (APR-06) and the idea's own (`more`, ADR-071)
 */
export function shell(title: string, target: string, body: string, style = '', more: readonly BoardLink[] = []): string {
  const nav = [...NAV, ...more];
  const links = nav.map((n) => `<a href="${esc(n.href)}"${n.title === title ? ' class="here" aria-current="page"' : ''}>${esc(n.title)}</a>`).join('');
  const own = nav.some((n) => n.title === title) ? '' : `<span class="here">${esc(title)}</span>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TenderShare · ${esc(title)}</title>
<script src="/static/htmx.js"></script>
<style>${STYLE}${style}</style>
</head>
<body hx-target="#${target}" hx-swap="outerHTML">
<header><h1>TenderShare</h1><nav>${links}${own}</nav></header>
<p id="request-error" class="flash err" role="alert" hidden></p>
${body}
<dialog id="viewer" aria-label="الصورة والكابشن"><button type="button" class="close" aria-label="اقفل">✕</button><div class="viewer-body"><figure><img alt=""><a target="_blank">افتح الصورة لوحدها ←</a></figure><div class="viewer-captions"></div></div></dialog>
<script>${SCRIPT}</script>
</body>
</html>`;
}

/** The posts with targets in these states, each with those targets */
const inStates = (posts: Post[], states: readonly TargetState[], keep: (t: Target) => boolean = () => true) =>
  posts.map((post) => ({ post, targets: post.targets.filter((t) => states.includes(t.state) && keep(t)) })).filter(({ targets }) => targets.length > 0);

/** The status bar, the waiting posts, and the side with the rest; the answer to the last action on top */
export function board(posts: Post[], options: PageOptions, flash?: Flash): string {
  const now = (options.now ?? (() => new Date()))();
  const today = localTime(now).slice(0, 10);
  const message = flash ? `<p class="flash ${flash.ok ? 'ok' : 'err'}" role="status">${esc(flash.text)}</p>` : '';
  const kill = options.killSwitch?.();
  const name = (post: Post) => (options.describe ? options.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);
  const head = (post: Post) => options.headline?.(post) ?? null;
  const view: View = { options, now, today, name, head };

  const waiting = inStates(posts, GROUPS.waiting.states).map(({ post }) => waitingCard(post, view));
  const approved = inStates(posts, GROUPS.approved.states).map(({ post, targets }) => approvedItem(post, targets, view));
  // Published today by when it went out, not its time (RV44-02); by its time when the posts do not say.
  const wentOut = options.publishedToday?.();
  const isToday = (t: Target) => (wentOut ? wentOut.has(t.id) : t.at.slice(0, 10) === today);
  const published = inStates(posts, GROUPS.published.states, (t) => t.state === 'publishing' || isToday(t)).map(({ post, targets }) => publishedItem(post, targets, view));
  const attention = inStates(posts, GROUPS.attention.states).map(({ post, targets }) => attentionItem(post, targets, view));

  const group = (key: keyof typeof GROUPS, items: string[], tag: 'ul' | 'div', more = '', empty = '<p class="empty">مفيش</p>') =>
    `<section class="group ${key}"><h2>${esc(GROUPS[key].title)} <span class="count">${items.length}</span></h2>${
      items.length > 0 ? `<${tag} class="items">${items.join('')}</${tag}>` : empty
    }${more}</section>`;
  // Nothing to approve takes one line that says what goes out next (FIX-07).
  const next = nextPost(posts, kill, view);
  const nothing = `<p class="empty none">✓ مفيش بوستات مستنية موافقتك دلوقتي.${next.first ? ` البوست الجاي: <b>${next.text}</b>` : ''}</p>`;
  // What went out before today is on the history page (APR-06).
  const history = '<a class="more" href="/history">كل اللي اتنشر قبل كده في التاريخ ←</a>';

  return `<main id="board">
${statusBar(next.text, kill, view)}
<p class="rule">مفيش حاجة بتتنشر من غير موافقتك، والموافقة على كل بوست بتقفل في الميعاد المكتوب عليه.</p>
${kill?.on ? killSwitchBanner(kill) : ''}${message}
<div class="layout">
<div class="main">${group('waiting', waiting, 'div', '', nothing)}</div>
<aside class="side">${group('approved', approved, 'ul')}${group('published', published, 'ul', history)}${group('attention', attention, 'ul')}</aside>
</div>
</main>`;
}

interface View {
  options: PageOptions;
  now: Date;
  today: string;
  name: (post: Post) => string;
  head: (post: Post) => Headline | null;
}

/** The next post to go out, as HTML, and whether there is one */
function nextPost(posts: Post[], kill: KillSwitch | undefined, view: View): { text: string; first: boolean } {
  // An approved target up to an hour past its time still goes out (PUB-07), first: held by the kill switch, it goes
  // out once publishing resumes (RV44-03).
  const nowText = localTime(view.now);
  const from = localTime(new Date(view.now.getTime() - MISSED_AFTER_MINUTES * 60_000));
  // A platform switched off sends nothing, so its targets are not next (APR-07).
  const switches = view.options.platformSwitches?.();
  const ahead = posts
    .flatMap((p) => p.targets.filter((t) => t.state === 'approved' && t.at >= from && switches?.[t.platform].on !== false))
    .sort((a, b) => a.at.localeCompare(b.at));
  const first = ahead[0];
  const late = first && first.at < nowText ? (kill?.on ? ' · متأخر لحد ما النشر يرجع' : ' · متأخر وبيتنشر دلوقتي') : '';
  const text = first ? `${esc(when(first.at, view.today))} · ${esc(names(ahead.filter((t) => t.at === first.at)))}${esc(late)}` : 'مفيش بوست متوافق عليه';
  return { text, first: first !== undefined };
}

/** The day, the idea's notes (the last fetch), the next post to go out, each platform's switch (APR-07) and the kill switch (APR-05) */
function statusBar(next: string, kill: KillSwitch | undefined, view: View): string {
  const item = (label: string, value: string, ok = true, detail?: string) =>
    `<div class="stat${ok ? '' : ' bad'}"${detail ? ` title="${esc(detail)}"` : ''}><span>${esc(label)}</span><b>${value}</b></div>`;
  const notes = (view.options.status?.() ?? []).map((n) =>
    item(n.label, `${n.at ? `${esc(when(localTime(new Date(n.at)), view.today))} · ` : ''}${esc(n.text)}${n.ok ? '' : ' ⚠️'}`, n.ok, n.detail),
  );
  const switches = view.options.platformSwitches?.();
  const switchPart = !kill
    ? ''
    : kill.on
      ? '<div class="switch on"><b>⛔ النشر واقف</b></div>'
      : `<div class="switch off"><span class="dot"></span> النشر شغال <button class="stop" hx-post="/kill-switch" hx-vals='{"on": "on"}'>⛔ وقّف كل النشر</button></div>`;
  const platformsPart = switches ? `<div class="platforms" role="group" aria-label="المنصات">${PLATFORMS.map((p) => platformChip(p, switches[p], view.options.setUp)).join('')}</div>` : '';
  return `<div class="status">${item('النهارده', esc(fullDay(view.today)))}${notes.join('')}${item('البوست الجاي', next)}${platformsPart}${switchPart}</div>`;
}

/**
 * A platform's switch (APR-07, ADR-046): on, a click turns it off after a question; off, it says so and a click turns
 * it on. A platform with no publisher set up says that instead, since there is nothing to switch.
 */
function platformChip(platform: Platform, state: PlatformSwitch, setUp: readonly Platform[] | undefined): string {
  const name = PLATFORM_NAMES[platform];
  if (setUp && !setUp.includes(platform)) return `<span class="pswitch unset" title="${esc(`${name} مالهاش إعدادات في .env`)}">${esc(name)} · مش متظبطة</span>`;
  const since = state.changedAt ? ` من ${localTime(new Date(state.changedAt)).replace('T', ' ')}` : '';
  const turn = (on: 'on' | 'off', question: string, title: string, label: string) =>
    `<button class="pswitch p-${platform} ${on === 'on' ? 'off' : 'on'}" hx-post="/platform-switch" hx-vals='{"platform": "${platform}", "on": "${on}"}' hx-confirm="${esc(question)}" title="${esc(title)}"><span class="dot"></span>${esc(label)}</button>`;
  return state.on
    ? turn('off', `تقفل ${name}؟ مفيش حاجة هتتنشر عليها، والبوستات الجديدة هتتعمل من غيرها لحد ما تفتحها.`, `${name} شغالة: اضغط عشان تقفلها`, name)
    : turn(
        'on',
        `تفتح ${name}؟ المتوافق عليه اللي ميعاده فات من أقل من ساعة هيتنشر عليها على طول، والبوستات اللي اتعملت وهي مقفولة مش هتتضاف لها لوحدها.`,
        `${name} مقفولة${since}: اضغط عشان تفتحها`,
        `${name} · مقفولة`,
      );
}

type Named = { platform: Platform; format: Format };
/** The targets' platforms, each once, the stories' after the posts' (EXT-01): "فيسبوك وإنستجرام · ستوري فيسبوك وإنستجرام" */
const grouped = (targets: Named[], one: (platform: Platform) => string) =>
  FORMATS.map((f) => {
    const these = [...new Set(targets.filter((t) => t.format === f).map((t) => t.platform))].map(one).join(' و');
    return these && f === 'story' ? `ستوري ${these}` : these;
  })
    .filter(Boolean)
    .join(' · ');
const names = (targets: Named[]) => grouped(targets, (p) => PLATFORM_NAMES[p]);

/** A platform's name in its own colour, so the eye tells them apart (FIX-07; the colours in STYLE) */
export const platformName = (platform: Platform) => `<span class="pn p-${platform}">${esc(PLATFORM_NAMES[platform])}</span>`;
const platformNames = (targets: Named[]) => grouped(targets, platformName);
/** A target's name, its platform in colour and "ستوري" before a story's (EXT-01) */
export const targetLabel = (t: Named) => `${t.format === 'story' ? 'ستوري ' : ''}${platformName(t.platform)}`;

/** A mark before a state, in its colour (FIX-07): out ✓, still to come ⏳, went wrong ✗ */
const MARKS: Record<TargetState, [string, string]> = {
  prepared: ['⏳', 'wait'],
  approved: ['⏳', 'go'],
  publishing: ['⏳', 'go'],
  published: ['✓', 'ok'],
  failed: ['✗', 'bad'],
  unknown: ['?', 'bad'],
  expired: ['✗', 'late'],
  rejected: ['✗', 'off'],
};
export const stateMark = (state: TargetState) => `<span class="mark m-${MARKS[state][1]}" aria-hidden="true">${MARKS[state][0]}</span>`;

/**
 * The kill switch while on (APR-04, ADR-027): why it is on, and turning the board's own off only after a question. A
 * stop set in the settings is said so, and only `.env` lifts it.
 */
function killSwitchBanner(state: KillSwitch): string {
  const since = state.changedAt ? ` من ${localTime(new Date(state.changedAt)).replace('T', ' ')}` : '';
  const reasons: string[] = [];
  if (state.restored !== null) reasons.push(`${esc(restoredLine(state.restored))} <a href="/restore">افتح صفحة الاسترجاع</a>.`);
  if (state.bySetting) reasons.push(esc('متوقف من الإعدادات (KILL_SWITCH=on في .env): عشان يرجع، خليه off وشغّل البرنامج تاني.'));
  if (state.byBoard) reasons.push(esc(`متوقف من البورد${since}.`));
  // Turning off the board's switch while another reason holds says so; only the board's switch is turned here.
  const others = state.bySetting || state.restored !== null;
  const resume = state.byBoard
    ? `<button hx-post="/kill-switch" hx-vals='{"on": "off"}' hx-confirm="${others ? 'إيقاف البورد هيتشال، بس النشر هيفضل واقف للسبب التاني. تكمل؟' : 'النشر هيرجع: البوستات المتوافق عليها اللي ميعادها فات من أقل من ساعة هتتنشر على طول، واللي فات أكتر من ساعة هترجع البورد تستنى ميعاد جديد. تكمل؟'}">${others ? 'شيل إيقاف البورد' : 'رجّع النشر'}</button>`
    : '';
  return `<div class="kill on" role="alert"><p><b>⛔ النشر واقف: مفيش حاجة بتتنشر على أي منصة.</b> ${reasons.join(' ')} الموافقة والتعديل شغالين عادي.</p>${resume}</div>`;
}

const action = (post: Post, path: string, label: string, extra = '') =>
  `<button hx-post="/posts/${post.id}/${path}" hx-vals='{"revision": ${post.revision}}'${extra}>${esc(label)}</button>`;
/**
 * The admin's own image (APR-08): picking the file sends it, as a form with a file; the board takes a PNG or JPEG of
 * at most 8 MB and the post waits for approval again
 */
const upload = (post: Post) =>
  `<form class="upload" hx-post="/posts/${post.id}/own-image" hx-encoding="multipart/form-data" hx-trigger="change"><input type="hidden" name="revision" value="${post.revision}"><label title="صورة PNG أو JPEG لحد 8 ميجا">صورة من عندك<input type="file" name="image" accept="image/png,image/jpeg"></label></form>`;
/** The revision a form was made from, and the target it is about: its platform, and its format when a story (EXT-01) */
const hidden = (post: Post, target?: Named) =>
  `<input type="hidden" name="revision" value="${post.revision}">${target ? `<input type="hidden" name="platform" value="${target.platform}">` : ''}${
    target?.format === 'story' ? '<input type="hidden" name="format" value="story">' : ''
  }`;
/** How many days ahead the day list offers when the post does not end sooner (FIX-07) */
const DAYS_AHEAD = 14;

/**
 * A time picked in Arabic (FIX-07), in place of the browser's own field, which shows its own language: the day from
 * today to the last day the save can take, and the time every 15 minutes, the current one kept if it is between. The
 * first time the post can be given is offered too, and picked when the current one is before it (APR-13). The board
 * puts the two together (`day`, `time`, server.ts). Null when the save can take no time (APR-19): no picker is shown.
 */
function timeInput(post: Post, current: string, view: View, save: TimeSave): string | null {
  const today = view.today;
  const range = view.options.timeRange ? view.options.timeRange(post, save) : { first: null, lastDay: post.endsAt?.slice(0, 10) ?? null };
  if (range === null) return null;
  const first = range.first;
  const at = first !== null && current < first ? first : current;
  const lastDay = range.lastDay !== null && range.lastDay < nextDay(today, DAYS_AHEAD) ? range.lastDay : nextDay(today, DAYS_AHEAD);
  const day = at.slice(0, 10) >= today ? at.slice(0, 10) : today;
  const days: string[] = [];
  for (let d = today; d <= lastDay || days.length === 0; d = nextDay(d, 1)) days.push(d);
  if (!days.includes(day)) days.push(day);
  const time = at.slice(11, 16) || '10:00';
  const times = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
  if (!times.includes(time)) times.push(time);
  // Offered whatever its day: after midnight it is tomorrow's (RV78-04).
  if (first !== null && !times.includes(first.slice(11, 16))) times.push(first.slice(11, 16));
  times.sort();
  const option = (value: string, label: string, selected: boolean) => `<option value="${value}"${selected ? ' selected' : ''}>${esc(label)}</option>`;
  const dayLabel = (d: string) => (d === today ? 'النهارده' : d === nextDay(today, 1) ? 'بكرة' : fullDay(d));
  return `<span class="pick"><select name="day" aria-label="اليوم">${days.map((d) => option(d, dayLabel(d), d === day)).join('')}</select><select name="time" aria-label="الساعة">${times
    .map((t) => option(t, clock(t), t === time))
    .join('')}</select></span>`;
}
const live = (t: Target) => t.state !== 'rejected' && t.state !== 'expired';
/**
 * The post's image; a click opens it in the page's viewer with the post's captions (FIX-07, SCRIPT), the captions
 * kept beside it in a template. The link still opens the image alone where the script does not run. The board shows
 * the captions of the platforms not rejected; the history page those of all the post's platforms, as it is where a
 * rejected post is read again (RV52-01).
 */
export const image = (post: Post, cls: string, allCaptions = false) => {
  if (!post.image) return '';
  const src = `/posts/${post.id}/image?r=${post.revision}`;
  const shown = PLATFORMS.filter((p) => post.captions[p] && post.targets.some((t) => t.platform === p && (allCaptions || t.state !== 'rejected')));
  const captions = shown.map((p) => `<div class="cap p-${p}"><h4>${platformName(p)}</h4><pre>${esc(post.captions[p] ?? '')}</pre></div>`).join('');
  return `<a class="${cls}" href="${src}" target="_blank" data-viewer title="كبّر الصورة واقرا الكابشن"><img src="${src}" alt="" loading="lazy"></a><template class="viewer-captions">${captions}</template>`;
};
const meta = (post: Post) => `<p class="meta">بوست ${post.id} · نسخة ${post.revision}${post.endsAt ? ` · آخره ${esc(post.endsAt.replace('T', ' '))}` : ''}</p>`;

/** One target's own time; the button says what it does for a target that failed or expired. Empty when it can take none. */
function timeForm(post: Post, t: Target, view: View, label = 'غيّر الميعاد'): string {
  // An unknown target may be out already: the admin is asked first (PUB-06, ADR-016).
  const confirm = t.state === 'unknown' ? ` hx-confirm="اتأكدت إنه مش على ${esc(targetName(t))}؟ لو كان اتنشر هيتنشر مرتين."` : '';
  const input = timeInput(post, t.at, view, { save: 'time', platform: t.platform, format: t.format });
  return input === null ? '' : `<form hx-post="/posts/${post.id}/time" class="inline"${confirm}>${hidden(post, t)}${input}<button>${esc(label)}</button></form>`;
}

/**
 * The edits of a post still open: one time for all its platforms, a platform's own time, its platforms and captions.
 * A story follows its post a minute later (ADR-052), so the times here are the posts'; a story left on its own, its
 * post out already, is given its own time.
 */
function editForms(post: Post, view: View): { times: string; captions: string } {
  const open = post.targets.filter((t) => t.state === 'prepared' || t.state === 'approved');
  const feeds = open.filter((t) => t.format === 'feed');
  const first = feeds.map((t) => t.at).sort()[0] ?? post.targets[0]?.at ?? '';
  const own = (feeds.length > 0 ? feeds : open).map((t) => `<li>${targetLabel(t)}${timeForm(post, t, view) || NO_TIME}</li>`).join('');
  const allInput = feeds.length > 0 ? timeInput(post, first, view, { save: 'times' }) : null;
  // The platforms as toggles in their colours (FIX-07); one the post has no caption for cannot be added here.
  const platforms = `<form hx-post="/posts/${post.id}/platforms" class="toggles">${hidden(post)}${PLATFORMS.map((p) => {
    const on = post.targets.some((t) => t.platform === p && live(t));
    const none = post.captions[p] ? '' : ` title="${esc(`مالوش كابشن على ${PLATFORM_NAMES[p]}`)}"`;
    return `<label class="ptoggle p-${p}"${none}><input type="checkbox" name="platform" value="${p}"${on ? ' checked' : ''}${post.captions[p] ? '' : ' disabled'}><span>${esc(PLATFORM_NAMES[p])}</span></label>`;
  }).join('')}<button>احفظ المنصات</button></form>`;
  const times = `<details class="change"><summary>✎ غيّر الميعاد أو المنصات</summary><div class="panel">
${
    feeds.length > 0
      ? `<div class="row"><span class="rl">الميعاد</span>${
          allInput === null
            ? NO_TIME
            : `<form hx-post="/posts/${post.id}/times" class="inline">${hidden(post)}${allInput}<button>${feeds.length > 1 ? 'غيّر لكل المنصات' : 'غيّر الميعاد'}</button></form>`
        }</div>`
      : `<div class="row"><span class="rl">الميعاد</span><ul class="own">${own}</ul></div>`
  }
<div class="row"><span class="rl">المنصات</span>${platforms}</div>
${feeds.length > 1 ? `<details class="own-times"><summary>ميعاد مختلف لمنصة</summary><ul class="own">${own}</ul></details>` : ''}
</div></details>`;
  // A story has no caption.
  const editable = post.targets.filter((t) => live(t) && t.format === 'feed');
  const captions = `<details><summary>الكابشن (${esc(names(editable))})</summary>${editable
    .map(
      (t) =>
        `<form hx-post="/posts/${post.id}/caption">${hidden(post, t)}<label>${esc(PLATFORM_NAMES[t.platform])}<textarea name="caption" rows="8" dir="rtl">${esc(post.captions[t.platform] ?? '')}</textarea></label><button>احفظ الكابشن</button></form>`,
    )
    .join('')}${altLine(post)}</details>`;
  return { times, captions };
}

/** In place of a time picker when the save can take no time (APR-19) */
const NO_TIME = `<span class="hint">${esc('مفيش ميعاد لسه ينفع يتحفظ')}</span>`;

/** The image's alt text (CNT-14, ADR-053), read only: the idea writes it from the post's item; empty when it has none */
const altLine = (post: Post) =>
  post.altText ? `<p class="caption-name">وصف الصورة (alt text)</p><p class="alt" dir="rtl">${esc(post.altText)}</p>` : '';

/**
 * The post's stories (EXT-01, ADR-052): their platforms and time, their image a click away, and taking them off while
 * one has not started. Empty when the post has none.
 */
function storyLine(post: Post, view: View): string {
  const stories = post.targets.filter((t) => t.format === 'story' && live(t));
  if (stories.length === 0 || post.storyImage === null) return '';
  const feedAt = (t: Target) => post.targets.find((f) => f.platform === t.platform && f.format === 'feed')?.at;
  const after = stories.every((t) => {
    const at = feedAt(t);
    return at !== undefined && storyTime(at, post.endsAt) === t.at;
  });
  const at = after ? 'بعد البوست بدقيقة' : stories.map((t) => `${PLATFORM_NAMES[t.platform]} ${when(t.at, view.today)}`).join('، ');
  const open = stories.some((t) => t.state === 'prepared' || t.state === 'approved');
  const drop = open
    ? action(post, 'drop-stories', 'شيل الستوري', ' class="small" hx-confirm="تشيل الستوري من البوست ده؟ البوست نفسه هيفضل زي ما هو."')
    : '';
  // No template follows the link: the viewer shows the story alone, with no captions (VIEWER).
  return `<div class="story-line"><span class="label">الستوري</span> ${[...new Set(stories.map((t) => t.platform))].map(platformName).join(' و')} · ${esc(at)} <a href="/posts/${post.id}/story-image?r=${post.revision}" target="_blank" data-viewer title="كبّر صورة الستوري">شوف الستوري</a>${drop}</div>`;
}

/** A post waiting for approval: large, with its closing time, its time and platforms, and the buttons (APR-05) */
function waitingCard(post: Post, view: View): string {
  const closes = view.options.closesAt?.(post) ?? null;
  const ms = closes === null ? null : new Date(closes).getTime() - view.now.getTime();
  const left = ms === null ? null : Math.max(0, Math.floor(ms / 60_000));
  const urgent = left !== null && left < URGENT_MINUTES;
  const closing =
    closes === null
      ? ''
      : // data-closes lets the page count down by itself while it stays open (RV44-04, SCRIPT)
        `<p class="closes${urgent ? ' urgent' : ''}" data-closes="${new Date(closes).getTime()}"><span class="icon">${urgent ? '⏳' : '🕓'}</span> الموافقة بتقفل <b>${esc(when(closes, view.today))}</b> · <span class="left">${esc(leftText(ms!))}</span></p>`;

  // The posts' times; the stories' are on their own line (EXT-01), unless a story is all that is left.
  const onBoard = post.targets.filter(live);
  const feeds = onBoard.filter((t) => t.format === 'feed');
  const shown = feeds.length > 0 ? feeds : onBoard;
  const times = [...new Set(shown.map((t) => t.at))];
  // All five, those the post is not on dashed; one with no caption cannot be added here (FIX-07).
  const chips = PLATFORMS.map((p) => {
    const t = shown.find((x) => x.platform === p);
    const own = t && times.length > 1 ? ` ${esc(t.at.slice(0, 10) === view.today ? clock(t.at.slice(11, 16)) : when(t.at, view.today))}` : '';
    const why = post.captions[p] ? '' : ` title="${esc(`مالوش كابشن على ${PLATFORM_NAMES[p]}`)}"`;
    return `<span class="chip p-${p}${t ? '' : ' off'}"${why}>${esc(PLATFORM_NAMES[p])}${own}</span>`;
  });
  const at = times.length === 1 ? `<b>${esc(when(times[0]!, view.today))}</b>` : '<b>كل منصة في ميعادها</b>';
  const { times: change, captions } = editForms(post, view);
  const warning = view.options.imageWarning?.(post) ?? null;

  return `<article class="post${urgent ? ' urgent' : ''}" data-post="${post.id}">
<div class="figure-wrap">${image(post, 'figure')}${post.image ? '<p class="hint">اضغط على الصورة تكبر</p>' : ''}</div>
<div class="body">
${heading(post, view)}
${closing}${held(post, view)}${warning ? `<p class="warn">⚠️ ${esc(warning)}</p>` : ''}
<div class="when"><div class="when-line"><span class="label">الميعاد</span> ${at} <span class="chips">${chips.join('')}</span></div>${storyLine(post, view)}${change}</div>
${captions}
<div class="actions">${action(post, 'approve', '✓ موافقة', ' class="approve"')}${action(post, 'reject', 'رفض', ' class="reject" hx-confirm="ترفض البوست ده على كل المنصات اللي لسه مانشرتش؟"')}<span class="spacer"></span>${
    view.options.canRegenerate ? action(post, 'regenerate', 'صورة جديدة') : ''
  }${view.options.canUpload ? upload(post) : ''}${view.options.canSwap ? action(post, 'swap', 'بدّل بغيره') : ''}</div>
${meta(post)}
</div>
</article>`;
}

/** With APPROVAL=off (APR-15): why the post waits for the admin, as the program held it */
function held(post: Post, view: View): string {
  const reason = view.options.heldReason?.(post) ?? null;
  return reason === null ? '' : `<p class="warn held">✋ ماتوافقش عليه لوحده: ${esc(reason)}</p>`;
}

/** A waiting post's tags over its title (FIX-07), or the idea's one line */
function heading(post: Post, view: View): string {
  const head = view.head(post);
  if (!head) return `<h3>${esc(view.name(post))}</h3>`;
  const tags = head.tags.map((t) => `<span class="tag${t.strong ? ' strong' : ''}">${esc(t.text)}</span>`).join('');
  return `${tags ? `<div class="tags">${tags}</div>` : ''}<h3>${esc(head.title)}</h3>`;
}

/**
 * A short line on the side (FIX-07): the image, the post's name cut to a line (whole on hover), a line under it, its
 * links or quick action on the left, and what opens under it
 */
function sideItem(post: Post, view: View, line: string, more: string, end = '', cls = ''): string {
  const title = view.head(post)?.title ?? view.name(post);
  // A post without an image (the day's Telegram message) keeps the image's place, or its text falls in it (FIX-09).
  const thumb = post.image ? image(post, 'thumb') : '<span class="thumb none" title="بوست من غير صورة">نص</span>';
  return `<li class="item${cls}" data-post="${post.id}">${thumb}<div class="text"><b class="name" title="${esc(view.name(post))}">${esc(title)}</b><span class="line">${line}</span></div>${
    end ? `<div class="end">${end}</div>` : ''
  }${more ? `<div class="more-row">${more}</div>` : ''}</li>`;
}

/** Captions of targets that can no longer be edited, read only (RV16-02); a story has none (EXT-01) */
const readCaptions = (post: Post, targets: Target[]) => {
  const feeds = targets.filter((t) => t.format === 'feed');
  return feeds.length === 0
    ? ''
    : `<details><summary>الكابشن</summary>${feeds.map((t) => `<p class="caption-name">${esc(PLATFORM_NAMES[t.platform])}</p><pre class="caption">${esc(post.captions[t.platform] ?? '')}</pre>`).join('')}${altLine(post)}</details>`;
};

/** Approved, still to go out: its time, and the same edits as a waiting post, each a new revision approved again */
function approvedItem(post: Post, targets: Target[], view: View): string {
  // The posts' times; a story's a minute later is on its own line (EXT-01).
  const feeds = targets.filter((t) => t.format === 'feed');
  const times = [...new Set((feeds.length > 0 ? feeds : targets).map((t) => t.at))].sort();
  const warning = view.options.imageWarning?.(post) ?? null;
  // With APPROVAL=off, the program's own approval says so (APR-15).
  const byProgram = view.options.heldReason !== undefined && targets.every((t) => t.approvedBy === SELF_APPROVED);
  const line = `${stateMark('approved')} ${times.map((at) => esc(when(at, view.today))).join('، ')} · ${platformNames(targets)}${byProgram ? ' · اتوافق عليه لوحده' : ''}${
    warning ? ` · <span class="warn-mark" title="${esc(warning)}">⚠️ مقاس إنستجرام</span>` : ''
  }`;
  const { times: change, captions } = editForms(post, view);
  // A new image or another item stays open until it starts publishing, approved again after (RV44-01).
  const edit = `<details class="edit"><summary>عدّل أو ارفض</summary>${change}${storyLine(post, view)}${captions}<div class="actions">${action(post, 'reject', 'رفض', ' class="reject" hx-confirm="ترفض البوست ده على كل المنصات اللي لسه مانشرتش؟"')}${
    view.options.canRegenerate ? action(post, 'regenerate', 'صورة جديدة') : ''
  }${view.options.canUpload ? upload(post) : ''}${view.options.canSwap ? action(post, 'swap', 'بدّل بغيره') : ''}</div>${warning ? `<p class="warn">⚠️ ${esc(warning)}</p>` : ''}${meta(post)}</details>`;
  return sideItem(post, view, line, edit);
}

/** Published today, or going out now: each platform with its link */
function publishedItem(post: Post, targets: Target[], view: View): string {
  // One line per time, its platforms together (FIX-07); a platform still going out says so.
  const times = [...new Set(targets.map((t) => t.at))].sort();
  const line = times
    .map((at) => {
      const these = targets.filter((t) => t.at === at);
      // A post the admin deleted from the bot says so, with no link (APR-15).
      const done = these.filter((t) => t.state === 'published' && t.deletedAt === null);
      const deleted = these.filter((t) => t.state === 'published' && t.deletedAt !== null);
      const going = these.filter((t) => t.state !== 'published');
      return [
        done.length > 0 ? `${stateMark('published')} ${esc(clock(at.slice(11, 16)))} · ${platformNames(done)}` : '',
        deleted.length > 0 ? `${stateMark('rejected')} ${esc(clock(at.slice(11, 16)))} · ${platformNames(deleted)} · اتمسح` : '',
        ...going.map((t) => `${stateMark(t.state)} ${esc(clock(at.slice(11, 16)))} · ${targetLabel(t)} · ${esc(STATE_NAMES[t.state])}`),
      ]
        .filter(Boolean)
        .join('<br>');
    })
    .join('<br>');
  const links = targets.filter((t) => t.state === 'published' && t.deletedAt === null && t.externalId && /^https?:\/\//.test(t.externalId));
  const end = links.map((t) => `<a class="p-${t.platform}" href="${esc(t.externalId!)}" target="_blank" rel="noreferrer">${links.length === 1 ? 'اللينك' : esc(targetName(t))}</a>`).join('');
  return sideItem(post, view, line, readCaptions(post, targets), end);
}

/**
 * Failed, unknown, expired or missed: why, and what the admin can do. An expired target can be given a new time whose
 * approval is still open (APR-03); a failed or unknown one is sent again that way (PUB-06, ADR-016), and an unknown
 * one may be out already: the admin is asked, and can record its link. A missed, failed or unknown target stays until
 * given a new time or taken off (ADR-031, PUB-06), as an archive post not approved in time does (ADR-099). Any of them
 * can be taken off; one that can take no time shows no picker (APR-19).
 */
function attentionItem(post: Post, targets: Target[], view: View): string {
  const lines = targets.map((t) => {
    const again = t.state === 'failed' || t.state === 'unknown';
    const found =
      t.state === 'unknown'
        ? `<form hx-post="/posts/${post.id}/published" class="inline">${hidden(post, t)}<input type="url" name="link" placeholder="${esc(t.format === 'story' ? `لينك ${targetName(t)}` : `لينك البوست على ${targetName(t)}`)}" required><button>لقيته: اتنشر</button></form>`
        : '';
    const why = t.lastError ? `: ${esc(t.lastError)}` : '';
    const label = again ? 'ابعته تاني' : 'غيّر الميعاد';
    // A story whose post there expired or failed too goes again with that post's new time, never alone (RV58-01).
    const withPost =
      t.format === 'story' && t.state !== 'unknown' && post.targets.some((f) => f.platform === t.platform && f.format === 'feed' && (f.state === 'expired' || f.state === 'failed'));
    const form = withPost ? '' : timeForm(post, t, view, again ? 'ابعته تاني في الميعاد ده' : 'غيّر الميعاد');
    const next = withPost ? '<span class="hint">بتتبعت مع البوست لما تديله ميعاد</span>' : form ? `<details class="again"><summary>${label}</summary>${form}</details>` : '';
    return `<li><b>${targetLabel(t)}</b> · ${esc(when(t.at, view.today))}<span class="state">${stateMark(t.state)} ${esc(STATE_NAMES[t.state])}${why}</span>${found}${next}</li>`;
  });
  // One new time for every platform whose time passed (APR-10), as the posts move them: a story going with its post
  // is not counted again, and an unknown one keeps its own form (ADR-016). A platform approved and not moved waits for
  // approval again too: the admin is told before.
  const plan = timesAgainOf(post);
  const reapproved = plan.reapproved.length > 0 ? `، و${esc(targetNames(plan.reapproved))} هيرجع يستنى موافقتك هو كمان عشان البوست هيتغيّر` : '';
  const allInput = plan.lines.length > 1 ? timeInput(post, plan.lines.map((t) => t.at).sort()[0]!, view, { save: 'again' }) : null;
  const all =
    allInput !== null
      ? `<div class="all-again"><form hx-post="/posts/${post.id}/times-again" class="inline">${hidden(post)}${allInput}<button>غيّر الميعاد لكل المنصات</button></form><span class="hint">${esc(
          targetNames(plan.lines),
        )}: كلهم يستنوا موافقتك تاني${reapproved}</span></div>`
      : '';
  const stuck = (t: Target) => t.state === 'expired' || t.state === 'failed' || t.state === 'unknown';
  const remove = targets.some(stuck)
    ? action(post, 'reject', 'شيله', ' class="reject small" hx-confirm="تشيل البوست ده من البورد؟ مش هيتنشر على أي منصة لسه مانشرتش."')
    : '';
  // A story that went wrong can go alone, the post kept (EXT-01, ADR-052), while a post of it has not gone out yet on
  // some platform, here or in another part of the board (RV58-03).
  const dropStories =
    post.storyImage !== null &&
    targets.some((t) => t.format === 'story' && stuck(t)) &&
    post.targets.some((t) => t.format === 'feed' && t.state !== 'published' && t.state !== 'rejected')
      ? action(post, 'drop-stories', 'شيل الستوري', ' class="small" hx-confirm="تشيل الستوري من البوست ده؟ البوست نفسه هيفضل زي ما هو."')
      : '';
  return sideItem(post, view, '', `${all}<ul class="targets">${lines.join('')}</ul>${readCaptions(post, targets)}`, `${remove}${dropStories}`, ' bad');
}

/** The restore page's notice of the copy the program runs from (ADR-028) */
function restoredLine(restored: string): string {
  return `البرنامج شغال من نسخة احتياطية اتعملت ${localTime(new Date(restored)).replace('T', ' ')}: سجّل كل بوست اتنشر بعدها قبل ما النشر يرجع، ولحد ما تخلص مفيش بوستات جديدة بتتعمل.`;
}

/** A kind of item a post recorded on the restore page can be built on (the idea's, ENV-06) */
export interface RestoreItem {
  kind: string;
  /** How the page names a post on such an item, in its list of kinds */
  label: string;
  /** How the page asks for the IDs */
  field: string;
  /** The ID as the idea stores it, or null when the text is not one (RV26-04) */
  parse(text: string): string | null;
}

/** What the restore page shows (ENV-06) */
export interface RestoreView {
  state: KillSwitch;
  /** Posts of the copy with a target not settled */
  candidates: Post[];
  /** Posts recorded on this page */
  recorded: Post[];
  describe?: ((post: Post) => string) | undefined;
  /** What a recorded post can be built on (the idea's); without any, only the copy's posts are recorded */
  items?: readonly RestoreItem[] | undefined;
  /** The idea's own pages, linked in the header (ADR-071) */
  links?: readonly BoardLink[] | undefined;
}

/** The restore page (ENV-06, ADR-014 step 5) */
export function restorePage(view: RestoreView, flash?: Flash): string {
  return shell('صفحة الاسترجاع', 'restore', restoreBody(view, flash), '', view.links);
}

export function restoreBody(view: RestoreView, flash?: Flash): string {
  const message = flash ? `<p class="flash ${flash.ok ? 'ok' : 'err'}" role="status">${esc(flash.text)}</p>` : '';
  const back = '<p><a href="/">ارجع للبورد</a></p>';
  if (view.state.restored === null) return `<main id="restore">${message}<p>البرنامج مش شغال من نسخة احتياطية: مفيش حاجة تتسجل هنا.</p>${back}</main>`;
  const name = (post: Post) => (view.describe ? view.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`);

  const waiting = view.candidates.flatMap((post) =>
    post.targets
      .filter((t) => UNSETTLED.includes(t.state))
      .map((t) => {
        const notOut =
          t.state === 'publishing' && t.externalId === null
            ? `<button hx-post="/restore/targets/${t.id}/not-published" hx-confirm="البوست ده مش على ${esc(targetName(t))}؟ هيرجع متوافق عليه، وترفضه أو تديله ميعاد جديد من البورد.">ماتنشرش</button>`
            : '';
        return `<li><b>${esc(targetName(t))}</b> ${esc(t.at.replace('T', ' '))} · ${esc(STATE_NAMES[t.state])} · ${esc(name(post))}
<form hx-post="/restore/targets/${t.id}/published" class="inline"><input type="url" name="link" placeholder="لينك البوست على المنصة" required><button>اتنشر</button></form>${notOut}</li>`;
      }),
  );
  const copyPosts = `<section><h2>بوستات النسخة اللي كانت مستنية النشر</h2>
<p>لكل واحد: لو لقيته على المنصة، حط لينكه ودوس "اتنشر". لو مش موجود: اللي كان بيتنشر دوس "ماتنشرش"، والباقي سيبه أو ارفضه أو اديله ميعاد جديد من البورد.</p>
${waiting.length > 0 ? `<ul>${waiting.join('')}</ul>` : '<p class="empty">مفيش</p>'}</section>`;

  const kinds = view.items ?? [];
  const kindField =
    kinds.length === 1
      ? `<input type="hidden" name="kind" value="${esc(kinds[0]!.kind)}">`
      : `<label>البوست كان على <select name="kind" required>${kinds.map((k) => `<option value="${esc(k.kind)}">${esc(k.label)}</option>`).join('')}</select></label>`;
  const form =
    kinds.length > 0
    ? `<section><h2>بوست اتنشر ومش موجود في النسخة</h2>
<p>كل بوست ظهر على أي منصة بعد وقت النسخة ومش في القايمة اللي فوق: سجّله هنا عشان مايتنشرش تاني.</p>
<form hx-post="/restore/record">
<label>المنصة <select name="platform" required>${PLATFORMS.map((p) => `<option value="${p}">${esc(PLATFORM_NAMES[p])}</option>`).join('')}</select></label>
<label>اتنشر إمتى <input type="datetime-local" name="at" required></label>
<label>اللينك <input type="url" name="link" required></label>
${kindField}
<label>${esc(kinds.map((k) => k.field).join('، أو '))} (افصل بينهم بفاصلة) <input type="text" name="items" required></label>
<button>سجّل</button>
</form></section>`
    : '';

  const recorded = `<section><h2>اللي اتسجل</h2>${
    view.recorded.length > 0
      ? `<ul>${view.recorded.map((post) => post.targets.map((t) => `<li><b>${esc(targetName(t))}</b> ${esc(t.at.replace('T', ' '))} · ${esc(name(post))} · <a href="${esc(t.externalId ?? '')}" rel="noreferrer">اللينك</a></li>`).join('')).join('')}</ul>`
      : '<p class="empty">لسه مفيش</p>'
  }</section>`;

  const done = `<section><h2>خلصت؟</h2><p>دوس هنا بس لما تكون سجّلت كل بوست اتنشر من وقت النسخة على كل منصة.</p>
<button class="stop" hx-post="/restore/done" hx-confirm="متأكد إنك سجّلت كل بوست اتنشر بعد النسخة على كل المنصات؟ بعدها النشر يرجع (لو مفيش إيقاف تاني)، واللي مش متسجل ممكن يتنشر تاني.">خلصت التسجيل</button></section>`;

  return `<main id="restore">${message}<div class="kill on" role="alert"><p><b>⛔ النشر واقف.</b> ${esc(restoredLine(view.state.restored))}</p></div>${copyPosts}${form}${recorded}${done}${back}</main>`;
}

const STYLE = `
* { box-sizing: border-box; }
/* Each platform's colour (FIX-07), its own brand colour, darker where text needs it */
.p-telegram { --pc: #229ED9; } .p-facebook { --pc: #1877F2; } .p-instagram { --pc: #D62976; } .p-linkedin { --pc: #004182; } .p-whatsapp { --pc: #1DA851; }
.pn { color: color-mix(in srgb, var(--pc) 80%, #1F2A44); font-weight: 600; }
a.p-telegram, a.p-facebook, a.p-instagram, a.p-linkedin, a.p-whatsapp { color: color-mix(in srgb, var(--pc) 80%, #1F2A44); }
/* A state's mark (FIX-07): a small round badge in the state's colour */
.mark { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 50%; font-size: 11px; font-weight: bold; line-height: 1; vertical-align: -3px; color: #fff; }
.m-ok { background: #1F7A3A; } .m-bad { background: #B3261E; } .m-late { background: #B45309; } .m-off { background: #9AA3B2; }
.m-wait { background: #FFF1D6; color: #B45309; } .m-go { background: #E3ECFB; color: #1E4FA3; }
body { margin: 0; font-family: "Segoe UI", Tahoma, sans-serif; background: #F6EFE4; color: #1F2A44; font-size: 15px; }
header { padding: 14px 24px 8px; background: #1F2A44; color: #fff; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 20px; }
header h1 { margin: 0; font-size: 21px; letter-spacing: .2px; }
header nav { display: flex; gap: 6px; }
header nav a, header nav span { color: #C9D1E3; text-decoration: none; padding: 5px 12px; border-radius: 8px; }
header nav .here { background: #2C3B60; color: #fff; }
main { padding: 16px 24px 32px; }
a { color: #2C3B60; }
/* Buttons (FIX-07): soft by default, a clear hover, focus and press; approve the one that stands out */
button { font: inherit; font-size: 14px; font-weight: 600; line-height: 1.2; padding: 8px 16px; border-radius: 10px; border: 1px solid #D5DBE7; background: #fff; color: #1F2A44; cursor: pointer; box-shadow: 0 1px 2px rgba(31,42,68,.06); transition: background .15s, border-color .15s, box-shadow .15s, transform .05s; }
button:hover { background: #F3F5FA; border-color: #B9C2D6; }
button:active { transform: translateY(1px); box-shadow: none; }
button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible, summary:focus-visible { outline: 2px solid #F55601; outline-offset: 2px; }
button:disabled { opacity: .5; cursor: not-allowed; }
button.approve { background: #1F7A3A; color: #fff; border-color: #1F7A3A; font-size: 16px; padding: 10px 28px; box-shadow: 0 2px 6px rgba(31,122,58,.25); }
button.approve:hover { background: #176030; border-color: #176030; }
button.reject, button.stop { color: #B3261E; border-color: #F1C4BF; background: #fff; }
button.reject:hover, button.stop:hover { background: #FDECEA; border-color: #E79A92; }
button.stop { font-weight: bold; }
button.small { padding: 4px 12px; font-size: 13px; border-radius: 8px; }
/* Fields (FIX-07): one look for selects, dates, text and links fields on every page */
select, input[type="date"], input[type="datetime-local"], input[type="text"], input[type="url"], input[type="search"], textarea {
  font: inherit; font-size: 14px; color: #1F2A44; background: #fff; border: 1px solid #D5DBE7; border-radius: 10px; padding: 7px 12px; min-height: 38px; box-shadow: inset 0 1px 2px rgba(31,42,68,.04); transition: border-color .15s, box-shadow .15s;
}
select:hover, input:hover, textarea:hover { border-color: #B9C2D6; }
select:focus, input:focus, textarea:focus { border-color: #2C3B60; box-shadow: 0 0 0 3px rgba(44,59,96,.12); outline: none; }
select { appearance: none; padding-inline-start: 12px; padding-inline-end: 30px; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%235A6478' stroke-width='1.8' fill='none' stroke-linecap='round'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: left 11px center; cursor: pointer; }
input[type="date"], input[type="datetime-local"] { direction: rtl; }
input[type="date"]::-webkit-calendar-picker-indicator, input[type="datetime-local"]::-webkit-calendar-picker-indicator { cursor: pointer; opacity: .6; }
textarea { line-height: 1.7; min-height: 120px; }
form { margin: 6px 0; }
form.inline { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-inline-start: 8px; }
input, select, textarea { font: inherit; }
textarea { width: 100%; }
label { display: block; margin: 4px 0; }
form.inline label { display: inline-flex; align-items: center; gap: 6px; margin: 0; }
.platforms label { display: inline-block; margin-inline-end: 10px; }
summary { cursor: pointer; color: #2C3B60; }
details { margin: 6px 0; }
.empty { opacity: .6; margin: 4px 0; }
.empty.none { opacity: 1; background: #fff; border: 1px dashed #C9D1E3; border-radius: 12px; padding: 14px 16px; color: #5A6478; }
.empty.none b { color: #1F2A44; }
.flash { padding: 10px 14px; border-radius: 8px; }
.flash.ok { background: #E3F4E8; }
.flash.err { background: #FBE4E2; color: #8C1D18; }
#request-error { margin: 16px 24px 0; }
.kill { margin-bottom: 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.kill.on { background: #B3261E; color: #fff; padding: 12px 16px; border-radius: 8px; }
.kill.on p { margin: 0; flex: 1; }

/* The status bar sits under the header, the same colour, so it reads as one band; the rule under it, light */
.status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 28px; background: #1F2A44; color: #fff; margin: -16px -24px 0; padding: 6px 24px 14px; border-top: 1px solid #2C3B60; }
.rule { margin: 0 -24px 16px; padding: 9px 24px; background: #fff; border-bottom: 1px solid #E8DFD0; font-size: 13px; color: #5A6478; }
.stat { display: flex; flex-direction: column; }
.stat span { font-size: 12px; opacity: .7; }
.stat b { font-size: 15px; }
.stat.bad b { color: #FFB4A9; }
.switch { margin-inline-start: auto; display: flex; align-items: center; gap: 10px; background: #2C3B60; padding: 6px 10px; border-radius: 10px; }
.switch .dot { width: 9px; height: 9px; border-radius: 50%; background: #3DDC84; }
.switch.on { background: #B3261E; }
.platforms { display: flex; flex-wrap: wrap; gap: 6px; }
.pswitch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; padding: 4px 10px; border-radius: 999px; border: 1px solid #4A5A80; background: #2C3B60; color: #fff; }
.pswitch .dot { width: 8px; height: 8px; border-radius: 50%; background: #3DDC84; }
.pswitch.on { border-color: var(--pc); box-shadow: inset 3px 0 0 var(--pc); }
.pswitch.off { background: transparent; border-color: #FFB4A9; color: #FFB4A9; }
.pswitch.off .dot { background: transparent; border: 1px solid #FFB4A9; }
.pswitch.unset { opacity: .55; border-style: dashed; background: transparent; }
.switch button.stop { background: transparent; color: #fff; border-color: #FF8A80; box-shadow: none; }
.switch button.stop:hover { background: rgba(255,138,128,.15); }
.pswitch { font-weight: normal; box-shadow: none; }
.pswitch:hover { background: #34466F; border-color: #6B7BA3; }
.pswitch.off:hover { background: rgba(255,180,169,.1); }
.kill.on button { background: #fff; color: #B3261E; border-color: #fff; }
summary { list-style: none; }
summary::-webkit-details-marker { display: none; }
summary::before { content: "◀"; display: inline-block; width: 14px; margin-inline-end: 4px; font-size: 9px; vertical-align: 1px; opacity: .7; }
details[open] > summary::before { content: "▼"; }

.layout { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; margin-top: 12px; }
.group h2 { font-size: 18px; margin: 0 0 10px; }
.count { background: #F55601; color: #fff; border-radius: 999px; padding: 0 9px; font-size: 13px; }
.side .count { background: #1F2A44; }
.side .group { background: #fff; border-radius: 12px; padding: 12px 14px; margin-bottom: 14px; box-shadow: 0 1px 4px rgba(31,42,68,.08); }
.side .group.attention { border: 1px solid #F1B5AE; }
.side .group h2 { font-size: 16px; }
.side .more { display: block; margin-top: 8px; font-size: 13px; }

.post { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 20px; background: #fff; border-radius: 14px; padding: 18px; margin-bottom: 16px; box-shadow: 0 2px 8px rgba(31,42,68,.08); border: 1px solid #E8DFD0; }
.post.urgent { border: 2px solid #F0A040; padding: 17px; }
.post .figure img { width: 100%; border-radius: 10px; display: block; background: #eee; }
.figure-wrap .hint { margin: 6px 0 0; text-align: center; font-size: 12px; color: #5A6478; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.tag { font-size: 12px; padding: 2px 10px; border-radius: 999px; background: #EEF1F8; color: #2C3B60; }
.tag.strong { background: #FFF1E6; color: #C2410C; }
.post h3 { font-size: 20px; margin: 0 0 12px; line-height: 1.5; }
.closes { margin: 0 0 12px; padding: 8px 12px; border-radius: 8px; background: #E7F4EC; color: #1F7A3A; }
.closes.urgent { background: #FFF4E0; color: #B45309; }
.when { border: 1px solid #E8DFD0; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.when-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.when-line .label { opacity: .7; }
.when-line b { font-size: 17px; }
.chips { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.chip { padding: 2px 10px; border-radius: 8px; font-size: 14px; background: color-mix(in srgb, var(--pc) 12%, #fff); border: 1px solid color-mix(in srgb, var(--pc) 45%, #fff); color: color-mix(in srgb, var(--pc) 75%, #1F2A44); font-weight: 600; }
.chip.off { background: transparent; border: 1px dashed #C9D1E3; color: #1F2A44; font-weight: normal; opacity: .5; }
/* The post's stories (EXT-01): under its time, their image a click away */
.story-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; font-size: 14px; }
.story-line .label { opacity: .7; }
/* The time and platforms panel (FIX-07): a row each, the label on the side */
details.change > summary { font-size: 14px; }
.panel { margin-top: 10px; padding: 12px 14px; background: #FAF7F1; border: 1px solid #EFE7DA; border-radius: 10px; display: grid; gap: 12px; }
.panel .row { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: 8px 12px; }
.panel .rl { font-size: 13px; color: #5A6478; font-weight: 600; }
.panel form { margin: 0; }
.panel form.inline { margin-inline-start: 0; }
.pick { display: inline-flex; gap: 6px; }
.toggles { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ptoggle { position: relative; display: inline-flex; margin: 0; cursor: pointer; }
.ptoggle input { position: absolute; opacity: 0; pointer-events: none; }
.ptoggle span { padding: 6px 13px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--pc) 45%, #fff); color: color-mix(in srgb, var(--pc) 80%, #1F2A44); background: #fff; font-size: 14px; }
.ptoggle input:checked + span { background: var(--pc); border-color: var(--pc); color: #fff; font-weight: 600; }
.ptoggle input:checked + span::before { content: "✓ "; }
.ptoggle input:focus-visible + span { outline: 2px solid #1F2A44; outline-offset: 2px; }
.ptoggle input:disabled + span { border: 1px dashed #C9D1E3; color: #9AA3B2; background: transparent; cursor: not-allowed; }
.toggles button { margin-inline-start: 6px; }
.own-times { margin: 0; }
.own-times > summary { font-size: 13px; color: #5A6478; }
.own { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
.own li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.own li .pn { min-width: 64px; }

.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #F0EAE0; }
.actions .spacer { flex: 1; }
.upload { display: inline-flex; margin: 0; }
.upload label { position: relative; font-size: 14px; font-weight: 600; line-height: 1.2; padding: 8px 16px; border-radius: 10px; border: 1px solid #D5DBE7; background: #fff; color: #1F2A44; cursor: pointer; box-shadow: 0 1px 2px rgba(31,42,68,.06); }
.upload label:hover { background: #F3F5FA; border-color: #B9C2D6; }
.upload label:focus-within { outline: 2px solid #F55601; outline-offset: 2px; }
.upload input[type=file] { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.warn { margin: 0 0 12px; padding: 8px 12px; border-radius: 8px; background: #FFF4E0; color: #B45309; font-size: 14px; }
.warn-mark { color: #B45309; white-space: nowrap; }
.meta { font-size: 12px; opacity: .6; margin: 8px 0 0; }

.items { list-style: none; padding: 0; margin: 0; }
/* A side line (FIX-07): the image, the name on one line and a line under it, links or a quick action at the end */
.item { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; column-gap: 10px; align-items: center; padding: 9px 0; border-top: 1px solid #F0EAE0; }
.item:first-child { border-top: 0; }
.item .thumb img { width: 44px; height: 44px; object-fit: cover; border-radius: 6px; display: block; }
.alt { margin: 4px 0 8px; padding: 8px 10px; border-radius: 6px; background: #F7F4EF; color: #4A5468; font-size: 13px; line-height: 1.6; }
.item .thumb.none { width: 44px; height: 44px; border-radius: 6px; display: flex; align-items: center; justify-content: center; background: #F3EEE6; color: #8A93A6; font-size: 12px; }
.item .text { min-width: 0; font-size: 14px; }
.item .name { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item .line { display: block; color: #5A6478; font-size: 12.5px; }
.item .line:empty { display: none; }
.item .end { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 13px; }
.item .more-row { grid-column: 1 / -1; padding-inline-start: 54px; font-size: 13px; }
.item .more-row details { margin: 2px 0; }
.item .more-row summary { font-size: 12.5px; color: #5A6478; }
.item .actions { margin-top: 6px; padding-top: 6px; }
.item form.inline { margin-inline-start: 0; }
.targets { list-style: none; padding: 0; margin: 0; }
.targets li { margin: 2px 0; }
.targets .state { display: block; color: #B3261E; }
.targets .hint { display: block; font-size: 12px; color: #5A6478; }
.all-again { margin: 4px 0 6px; padding: 6px 8px; background: #FFF6F5; border-radius: 6px; }
.all-again .hint { display: block; font-size: 12px; color: #5A6478; margin-top: 2px; }
.state { color: #B3261E; }
.caption-name { font-weight: bold; margin: 6px 0 2px; }
.caption { white-space: pre-wrap; font: inherit; margin: 0; background: #F6EFE4; padding: 8px; border-radius: 6px; }

/* The image viewer (FIX-07): the image large, the captions beside it */
#viewer { border: 0; border-radius: 14px; padding: 0; width: min(1180px, 94vw); max-height: 92vh; background: #fff; color: #1F2A44; box-shadow: 0 20px 60px rgba(0,0,0,.35); }
#viewer::backdrop { background: rgba(20,27,45,.72); }
#viewer .close { position: absolute; top: 10px; inset-inline-end: 10px; border-radius: 50%; width: 36px; height: 36px; padding: 0; font-size: 16px; z-index: 1; }
.viewer-body { display: grid; grid-template-columns: minmax(0, auto) minmax(300px, 1fr); max-height: 92vh; }
.viewer-body figure { margin: 0; padding: 16px; background: #F6EFE4; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.viewer-body figure img { max-height: calc(92vh - 70px); max-width: 100%; border-radius: 10px; display: block; }
.viewer-body figure a { font-size: 13px; }
.viewer-body .viewer-captions { overflow: auto; max-height: 92vh; padding: 56px 18px 18px; }
.viewer-body .viewer-captions[hidden] { display: none; }
.viewer-captions .cap { border-inline-start: 4px solid var(--pc); padding: 2px 12px; margin-bottom: 14px; }
.viewer-captions h4 { margin: 0 0 6px; font-size: 15px; }
.viewer-captions pre { white-space: pre-wrap; font: inherit; font-size: 14px; line-height: 1.7; margin: 0; }

/* Narrower screens: the side goes under the posts, its groups side by side */
@media (max-width: 1180px) {
  .layout { grid-template-columns: 1fr; }
  .side { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
  .side .group { margin-bottom: 0; }
}
@media (max-width: 760px) {
  .post { grid-template-columns: 1fr; }
  .viewer-body { grid-template-columns: 1fr; overflow: auto; }
}
`;


/**
 * The time left to approve, counted down every 30 seconds on an open page, and the post standing out once under an
 * hour (RV44-04); it touches only that line and the post's frame, so a form being filled stays as it is. `duration`
 * is the same function the server says it with.
 */
const COUNTDOWN = `${duration.toString()}
${leftText.toString()}
const countDown = () => {
  for (const line of document.querySelectorAll('[data-closes]')) {
    const ms = Number(line.dataset.closes) - Date.now();
    const urgent = Math.floor(ms / 60000) < ${URGENT_MINUTES};
    line.querySelector('.left').textContent = leftText(ms);
    line.querySelector('.icon').textContent = urgent ? '⏳' : '🕓';
    line.classList.toggle('urgent', urgent);
    line.closest('.post')?.classList.toggle('urgent', urgent);
  }
};
setInterval(countDown, 30000);`;

/**
 * The image viewer (FIX-07): a click on a post's image opens it large in the page with the post's captions, from the
 * template beside the image; Esc, ✕ or a click outside closes it. Listened on the document, so it works after htmx
 * puts a new board in.
 */
const VIEWER = `
const viewer = document.getElementById('viewer');
document.addEventListener('click', (e) => {
  const link = e.target.closest && e.target.closest('a[data-viewer]');
  if (!link || !viewer) return;
  e.preventDefault();
  viewer.querySelector('figure img').src = link.href;
  viewer.querySelector('figure a').href = link.href;
  const captions = link.nextElementSibling;
  const box = viewer.querySelector('.viewer-captions');
  box.replaceChildren(...(captions && captions.content ? captions.content.cloneNode(true).childNodes : []));
  box.hidden = box.childNodes.length === 0;
  viewer.showModal();
});
viewer?.addEventListener('click', (e) => { if (e.target === viewer || e.target.closest('.close')) viewer.close(); });`;

/** A request that got no board back (the program stopped, or refused it) is said so, not left silent (RV16-03) */
const SCRIPT = `
const requestError = document.getElementById('request-error');
const say = (text) => { requestError.textContent = text; requestError.hidden = false; };
document.body.addEventListener('htmx:sendError', () => say('البورد مش بيرد: اتأكد إن البرنامج شغال وجرّب تاني.'));
document.body.addEventListener('htmx:responseError', (e) => say('الطلب اترفض (' + e.detail.xhr.status + '): ' + (e.detail.xhr.responseText || '').slice(0, 200)));
document.body.addEventListener('htmx:afterSwap', () => { requestError.hidden = true; });
${COUNTDOWN}
${VIEWER}
`;
