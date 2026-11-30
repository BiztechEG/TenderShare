import { PLATFORM_NAMES, PLATFORMS, type Platform } from '../platforms.ts';
import type { StatusNote } from '../posts/actions.ts';
import { waitsForNewTime, type KillSwitch, localTime, MISSED_AFTER_MINUTES, type PlatformSwitch, type Post, STATE_NAMES, type Target, type TargetState, UNSETTLED } from '../posts/posts.ts';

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
  /** Whether the idea can give a new image, or another item */
  canRegenerate: boolean;
  canSwap: boolean;
  /** The kill switch as it is now (APR-04); without it the board shows no switch */
  killSwitch?: (() => KillSwitch) | undefined;
  /** Each platform's switch as it is now (APR-07); without it the board shows none */
  platformSwitches?: (() => Record<Platform, PlatformSwitch>) | undefined;
  /** The platforms with a publisher set up; the others show that instead of a switch (APR-07) */
  setUp?: readonly Platform[] | undefined;
  /** When approval of a post closes, local time (APR-03); without it the board does not say */
  closesAt?: ((post: Post) => string | null) | undefined;
  /** What the idea shows in the status bar, such as its last fetch (APR-05) */
  status?: (() => StatusNote[]) | undefined;
  /** The targets that went out today (RV44-02); without it, those whose time is today */
  publishedToday?: (() => Set<number>) | undefined;
  now?: (() => Date) | undefined;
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

/** The whole page: htmx sends every action's answer, the board again, into #board */
export function page(posts: Post[], options: PageOptions, flash?: Flash): string {
  return shell('بورد الموافقة', 'board', board(posts, options, flash));
}

/** The pages the header links to (APR-06) */
const NAV = [
  { href: '/', title: 'بورد الموافقة' },
  { href: '/history', title: 'التاريخ' },
];

/** A page of the board: htmx puts every action's answer into the element `target`; the header links the pages (APR-06) */
export function shell(title: string, target: string, body: string, style = ''): string {
  const links = NAV.map((n) => `<a href="${n.href}"${n.title === title ? ' class="here" aria-current="page"' : ''}>${esc(n.title)}</a>`).join('');
  const own = NAV.some((n) => n.title === title) ? '' : `<span class="here">${esc(title)}</span>`;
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
<header><h1>TenderShare</h1><nav>${links}${own}</nav><p>مفيش حاجة بتتنشر من غير موافقتك.</p></header>
<p id="request-error" class="flash err" role="alert" hidden></p>
${body}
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
  const view: View = { options, now, today, name };

  const waiting = inStates(posts, GROUPS.waiting.states).map(({ post }) => waitingCard(post, view));
  const approved = inStates(posts, GROUPS.approved.states).map(({ post, targets }) => approvedItem(post, targets, view));
  // Published today by when it went out, not its time (RV44-02); by its time when the posts do not say.
  const wentOut = options.publishedToday?.();
  const isToday = (t: Target) => (wentOut ? wentOut.has(t.id) : t.at.slice(0, 10) === today);
  const published = inStates(posts, GROUPS.published.states, (t) => t.state === 'publishing' || isToday(t)).map(({ post, targets }) => publishedItem(post, targets, view));
  const attention = inStates(posts, GROUPS.attention.states).map(({ post, targets }) => attentionItem(post, targets, view));

  const group = (key: keyof typeof GROUPS, items: string[], tag: 'ul' | 'div', more = '') =>
    `<section class="group ${key}"><h2>${esc(GROUPS[key].title)} <span class="count">${items.length}</span></h2>${
      items.length > 0 ? `<${tag} class="items">${items.join('')}</${tag}>` : '<p class="empty">مفيش</p>'
    }${more}</section>`;
  // What went out before today is on the history page (APR-06).
  const history = '<a class="more" href="/history">كل اللي اتنشر قبل كده في التاريخ ←</a>';

  return `<main id="board">
${statusBar(posts, kill, view)}
${kill?.on ? killSwitchBanner(kill) : ''}${message}
<div class="layout">
<div class="main">${group('waiting', waiting, 'div')}</div>
<aside class="side">${group('approved', approved, 'ul')}${group('published', published, 'ul', history)}${group('attention', attention, 'ul')}</aside>
</div>
</main>`;
}

interface View {
  options: PageOptions;
  now: Date;
  today: string;
  name: (post: Post) => string;
}

/** The day, the idea's notes (the last fetch), the next post to go out, each platform's switch (APR-07) and the kill switch (APR-05) */
function statusBar(posts: Post[], kill: KillSwitch | undefined, view: View): string {
  const item = (label: string, value: string, ok = true, detail?: string) =>
    `<div class="stat${ok ? '' : ' bad'}"${detail ? ` title="${esc(detail)}"` : ''}><span>${esc(label)}</span><b>${value}</b></div>`;
  const notes = (view.options.status?.() ?? []).map((n) =>
    item(n.label, `${n.at ? `${esc(when(localTime(new Date(n.at)), view.today))} · ` : ''}${esc(n.text)}${n.ok ? '' : ' ⚠️'}`, n.ok, n.detail),
  );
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
  const next = first
    ? `${esc(when(first.at, view.today))} · ${esc(names(ahead.filter((t) => t.at === first.at)))}${esc(late)}`
    : 'مفيش بوست متوافق عليه';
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
    `<button class="pswitch ${on === 'on' ? 'off' : 'on'}" hx-post="/platform-switch" hx-vals='{"platform": "${platform}", "on": "${on}"}' hx-confirm="${esc(question)}" title="${esc(title)}"><span class="dot"></span>${esc(label)}</button>`;
  return state.on
    ? turn('off', `تقفل ${name}؟ مفيش حاجة هتتنشر عليها، والبوستات الجديدة هتتعمل من غيرها لحد ما تفتحها.`, `${name} شغالة: اضغط عشان تقفلها`, name)
    : turn(
        'on',
        `تفتح ${name}؟ المتوافق عليه اللي ميعاده فات من أقل من ساعة هيتنشر عليها على طول، والبوستات اللي اتعملت وهي مقفولة مش هتتضاف لها لوحدها.`,
        `${name} مقفولة${since}: اضغط عشان تفتحها`,
        `${name} · مقفولة`,
      );
}

const names = (targets: { platform: Platform }[]) => [...new Set(targets.map((t) => PLATFORM_NAMES[t.platform]))].join(' و');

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
const hidden = (post: Post, platform?: Platform) =>
  `<input type="hidden" name="revision" value="${post.revision}">${platform ? `<input type="hidden" name="platform" value="${platform}">` : ''}`;
const timeInput = (post: Post, at: string) => `<input type="datetime-local" name="at" value="${esc(at)}"${post.endsAt ? ` max="${esc(post.endsAt)}"` : ''} required>`;
const live = (t: Target) => t.state !== 'rejected' && t.state !== 'expired';
const image = (post: Post, cls: string) =>
  post.image ? `<a class="${cls}" href="/posts/${post.id}/image?r=${post.revision}" target="_blank" title="افتح الصورة بحجمها"><img src="/posts/${post.id}/image?r=${post.revision}" alt="" loading="lazy"></a>` : '';
const meta = (post: Post) => `<p class="meta">بوست ${post.id} · نسخة ${post.revision}${post.endsAt ? ` · آخره ${esc(post.endsAt.replace('T', ' '))}` : ''}</p>`;

/** One platform's own time; the button says what it does for a target that failed or expired */
function timeForm(post: Post, t: Target, label = 'غيّر الميعاد'): string {
  // An unknown target may be out already: the admin is asked first (PUB-06, ADR-016).
  const confirm = t.state === 'unknown' ? ` hx-confirm="اتأكدت إنه مش على ${esc(PLATFORM_NAMES[t.platform])}؟ لو كان اتنشر هيتنشر مرتين."` : '';
  return `<form hx-post="/posts/${post.id}/time" class="inline"${confirm}>${hidden(post, t.platform)}${timeInput(post, t.at)}<button>${esc(label)}</button></form>`;
}

/** The edits of a post still open: one time for all its platforms, a platform's own time, its platforms and captions */
function editForms(post: Post, view: View): { times: string; captions: string } {
  const open = post.targets.filter((t) => t.state === 'prepared' || t.state === 'approved');
  const first = open.map((t) => t.at).sort()[0] ?? post.targets[0]?.at ?? '';
  const own = open.map((t) => `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(when(t.at, view.today))}${timeForm(post, t)}</li>`).join('');
  const platforms = `<form hx-post="/posts/${post.id}/platforms" class="platforms">${hidden(post)}${PLATFORMS.map((p) => {
    const on = post.targets.some((t) => t.platform === p && live(t));
    return `<label><input type="checkbox" name="platform" value="${p}"${on ? ' checked' : ''}${post.captions[p] ? '' : ' disabled'}> ${esc(PLATFORM_NAMES[p])}</label>`;
  }).join('')}<button>احفظ المنصات</button></form>`;
  const times = `<details class="change"><summary>غيّر الميعاد أو المنصات</summary>
<form hx-post="/posts/${post.id}/times" class="inline">${hidden(post)}<label>ميعاد واحد لكل المنصات ${timeInput(post, first)}</label><button>غيّر الميعاد</button></form>
<details><summary>ميعاد مختلف لمنصة</summary><ul class="own">${own}</ul></details>
${platforms}
</details>`;
  const editable = post.targets.filter(live);
  const captions = `<details><summary>الكابشن (${esc(names(editable))})</summary>${editable
    .map(
      (t) =>
        `<form hx-post="/posts/${post.id}/caption">${hidden(post, t.platform)}<label>${esc(PLATFORM_NAMES[t.platform])}<textarea name="caption" rows="8" dir="rtl">${esc(post.captions[t.platform] ?? '')}</textarea></label><button>احفظ الكابشن</button></form>`,
    )
    .join('')}</details>`;
  return { times, captions };
}

/** A post waiting for approval: large, with its closing time, its time and platforms, and the buttons (APR-05) */
function waitingCard(post: Post, view: View): string {
  const closes = view.options.closesAt?.(post) ?? null;
  const left = closes === null ? null : Math.max(0, Math.floor((new Date(closes).getTime() - view.now.getTime()) / 60_000));
  const urgent = left !== null && left < URGENT_MINUTES;
  const closing =
    closes === null
      ? ''
      : // data-closes lets the page count down by itself while it stays open (RV44-04, SCRIPT)
        `<p class="closes${urgent ? ' urgent' : ''}" data-closes="${new Date(closes).getTime()}"><span class="icon">${urgent ? '⏳' : '🕓'}</span> الموافقة بتقفل <b>${esc(when(closes, view.today))}</b> · <span class="left">${left === 0 ? 'قفلت' : `فاضل ${esc(duration(left!))}`}</span></p>`;

  const shown = post.targets.filter(live);
  const times = [...new Set(shown.map((t) => t.at))];
  const chips = PLATFORMS.filter((p) => post.captions[p]).map((p) => {
    const t = shown.find((x) => x.platform === p);
    const own = t && times.length > 1 ? ` ${esc(t.at.slice(0, 10) === view.today ? clock(t.at.slice(11, 16)) : when(t.at, view.today))}` : '';
    return `<span class="chip${t ? '' : ' off'}">${esc(PLATFORM_NAMES[p])}${own}</span>`;
  });
  const at = times.length === 1 ? `<b>${esc(when(times[0]!, view.today))}</b>` : '<b>كل منصة في ميعادها</b>';
  const { times: change, captions } = editForms(post, view);

  return `<article class="post${urgent ? ' urgent' : ''}" data-post="${post.id}">
${image(post, 'figure')}
<div class="body">
<h3>${esc(view.name(post))}</h3>
${closing}
<div class="when"><div class="when-line"><span class="label">الميعاد</span> ${at} <span class="chips">${chips.join('')}</span></div>${change}</div>
${captions}
<div class="actions">${action(post, 'approve', '✓ موافقة', ' class="approve"')}${action(post, 'reject', 'رفض', ' class="reject" hx-confirm="ترفض البوست ده على كل المنصات اللي لسه مانشرتش؟"')}<span class="spacer"></span>${
    view.options.canRegenerate ? action(post, 'regenerate', 'صورة جديدة') : ''
  }${view.options.canSwap ? action(post, 'swap', 'بدّل بغيره') : ''}</div>
${meta(post)}
</div>
</article>`;
}

/** A small line on the side: the image, the post's name, a line under it, and what can be done */
function sideItem(post: Post, view: View, line: string, extra: string, cls = ''): string {
  return `<li class="item${cls}" data-post="${post.id}">${image(post, 'thumb')}<div class="text"><b class="name">${esc(view.name(post))}</b><span class="line">${line}</span>${extra}</div></li>`;
}

/** Captions of targets that can no longer be edited, read only (RV16-02) */
const readCaptions = (post: Post, targets: Target[]) =>
  `<details><summary>الكابشن</summary>${targets.map((t) => `<p class="caption-name">${esc(PLATFORM_NAMES[t.platform])}</p><pre class="caption">${esc(post.captions[t.platform] ?? '')}</pre>`).join('')}</details>`;

/** Approved, still to go out: its time, and the same edits as a waiting post, each a new revision approved again */
function approvedItem(post: Post, targets: Target[], view: View): string {
  const times = [...new Set(targets.map((t) => t.at))].sort();
  const line = `${times.map((at) => esc(when(at, view.today))).join('، ')} · ${esc(names(targets))}`;
  const { times: change, captions } = editForms(post, view);
  // A new image or another item stays open until it starts publishing, approved again after (RV44-01).
  const edit = `<details class="edit"><summary>عدّل أو ارفض</summary>${change}${captions}<div class="actions">${action(post, 'reject', 'رفض', ' class="reject" hx-confirm="ترفض البوست ده على كل المنصات اللي لسه مانشرتش؟"')}${
    view.options.canRegenerate ? action(post, 'regenerate', 'صورة جديدة') : ''
  }${view.options.canSwap ? action(post, 'swap', 'بدّل بغيره') : ''}</div>${meta(post)}</details>`;
  return sideItem(post, view, line, edit);
}

/** Published today, or going out now: each platform with its link */
function publishedItem(post: Post, targets: Target[], view: View): string {
  const line = targets
    .map((t) => {
      const link = t.state === 'published' && t.externalId && /^https?:\/\//.test(t.externalId) ? ` <a href="${esc(t.externalId)}" target="_blank" rel="noreferrer">اللينك</a>` : '';
      return `${esc(PLATFORM_NAMES[t.platform])} ${esc(clock(t.at.slice(11, 16)))} ${t.state === 'published' ? '✓' : `· ${esc(STATE_NAMES[t.state])}`}${link}`;
    })
    .join('<br>');
  return sideItem(post, view, line, readCaptions(post, targets));
}

/**
 * Failed, unknown, expired or missed: why, and what the admin can do. An expired target can be given a new time whose
 * approval is still open (APR-03); a failed or unknown one is sent again that way (PUB-06, ADR-016), and an unknown
 * one may be out already: the admin is asked, and can record its link. A missed, failed or unknown target stays until
 * given a new time or taken off (ADR-031, PUB-06).
 */
function attentionItem(post: Post, targets: Target[], view: View): string {
  const lines = targets.map((t) => {
    const again = t.state === 'failed' || t.state === 'unknown';
    const found =
      t.state === 'unknown'
        ? `<form hx-post="/posts/${post.id}/published" class="inline">${hidden(post, t.platform)}<input type="url" name="link" placeholder="لينك البوست على ${esc(PLATFORM_NAMES[t.platform])}" required><button>لقيته: اتنشر</button></form>`
        : '';
    const why = t.lastError ? ` (${esc(t.lastError)})` : '';
    const label = again ? 'ابعته تاني' : 'غيّر الميعاد';
    return `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(when(t.at, view.today))} · <span class="state">${esc(STATE_NAMES[t.state])}</span>${why}${found}<details class="again"><summary>${label}</summary>${timeForm(post, t, again ? 'ابعته تاني في الميعاد ده' : 'غيّر الميعاد')}</details></li>`;
  });
  const remove = targets.some((t) => waitsForNewTime(t) || t.state === 'failed' || t.state === 'unknown')
    ? `<div class="actions">${action(post, 'reject', 'شيله', ' class="reject" hx-confirm="تشيل البوست ده من البورد؟ مش هيتنشر على أي منصة لسه مانشرتش."')}</div>`
    : '';
  return sideItem(post, view, `<ul class="targets">${lines.join('')}</ul>`, `${readCaptions(post, targets)}${remove}`, ' bad');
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
}

/** The restore page (ENV-06, ADR-014 step 5) */
export function restorePage(view: RestoreView, flash?: Flash): string {
  return shell('صفحة الاسترجاع', 'restore', restoreBody(view, flash));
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
            ? `<button hx-post="/restore/targets/${t.id}/not-published" hx-confirm="البوست ده مش على ${esc(PLATFORM_NAMES[t.platform])}؟ هيرجع متوافق عليه، وترفضه أو تديله ميعاد جديد من البورد.">ماتنشرش</button>`
            : '';
        return `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(t.at.replace('T', ' '))} · ${esc(STATE_NAMES[t.state])} · ${esc(name(post))}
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
      ? `<ul>${view.recorded.map((post) => post.targets.map((t) => `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(t.at.replace('T', ' '))} · ${esc(name(post))} · <a href="${esc(t.externalId ?? '')}" rel="noreferrer">اللينك</a></li>`).join('')).join('')}</ul>`
      : '<p class="empty">لسه مفيش</p>'
  }</section>`;

  const done = `<section><h2>خلصت؟</h2><p>دوس هنا بس لما تكون سجّلت كل بوست اتنشر من وقت النسخة على كل منصة.</p>
<button class="stop" hx-post="/restore/done" hx-confirm="متأكد إنك سجّلت كل بوست اتنشر بعد النسخة على كل المنصات؟ بعدها النشر يرجع (لو مفيش إيقاف تاني)، واللي مش متسجل ممكن يتنشر تاني.">خلصت التسجيل</button></section>`;

  return `<main id="restore">${message}<div class="kill on" role="alert"><p><b>⛔ النشر واقف.</b> ${esc(restoredLine(view.state.restored))}</p></div>${copyPosts}${form}${recorded}${done}${back}</main>`;
}

const STYLE = `
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", Tahoma, sans-serif; background: #F6EFE4; color: #1F2A44; font-size: 15px; }
header { padding: 14px 24px 6px; background: #1F2A44; color: #fff; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 20px; }
header h1 { margin: 0; font-size: 22px; }
header nav { display: flex; gap: 6px; }
header nav a, header nav span { color: #C9D1E3; text-decoration: none; padding: 5px 12px; border-radius: 8px; }
header nav .here { background: #2C3B60; color: #fff; }
header p { margin: 0; opacity: .75; font-size: 14px; margin-inline-start: auto; }
main { padding: 16px 24px 32px; }
a { color: #2C3B60; }
button { font: inherit; padding: 6px 14px; border-radius: 8px; border: 1px solid #1F2A44; background: #fff; cursor: pointer; }
button.approve { background: #1F7A3A; color: #fff; border-color: #1F7A3A; font-weight: bold; font-size: 17px; padding: 9px 26px; }
button.reject { color: #B3261E; border-color: #B3261E; }
button.stop { color: #B3261E; border-color: #B3261E; font-weight: bold; }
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
.flash { padding: 10px 14px; border-radius: 8px; }
.flash.ok { background: #E3F4E8; }
.flash.err { background: #FBE4E2; color: #8C1D18; }
#request-error { margin: 16px 24px 0; }
.kill { margin-bottom: 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.kill.on { background: #B3261E; color: #fff; padding: 12px 16px; border-radius: 8px; }
.kill.on p { margin: 0; flex: 1; }

/* The status bar sits under the header, the same colour, so it reads as one band */
.status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 28px; background: #1F2A44; color: #fff; margin: -16px -24px 16px; padding: 4px 24px 14px; }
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
.pswitch.off { background: transparent; border-color: #FFB4A9; color: #FFB4A9; }
.pswitch.off .dot { background: transparent; border: 1px solid #FFB4A9; }
.pswitch.unset { opacity: .55; border-style: dashed; background: transparent; }
.switch button.stop { background: transparent; color: #fff; border-color: #FF8A80; }

.layout { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 20px; align-items: start; margin-top: 12px; }
.group h2 { font-size: 18px; margin: 0 0 10px; }
.count { background: #F55601; color: #fff; border-radius: 999px; padding: 0 9px; font-size: 13px; }
.side .count { background: #1F2A44; }
.side .group { background: #fff; border-radius: 12px; padding: 12px 14px; margin-bottom: 14px; box-shadow: 0 1px 4px rgba(31,42,68,.08); }
.side .group.attention { border: 1px solid #F1B5AE; }
.side .group h2 { font-size: 16px; }
.side .more { display: block; margin-top: 8px; font-size: 13px; }

.post { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 18px; background: #fff; border-radius: 14px; padding: 16px; margin-bottom: 16px; box-shadow: 0 2px 8px rgba(31,42,68,.08); border: 1px solid #E8DFD0; }
.post.urgent { border: 2px solid #F0A040; }
.post .figure img { width: 100%; border-radius: 10px; display: block; background: #eee; }
.post h3 { font-size: 19px; margin: 0 0 10px; line-height: 1.5; }
.closes { margin: 0 0 12px; padding: 8px 12px; border-radius: 8px; background: #E7F4EC; color: #1F7A3A; }
.closes.urgent { background: #FFF4E0; color: #B45309; }
.when { border: 1px solid #E8DFD0; border-radius: 10px; padding: 10px 12px; margin-bottom: 8px; }
.when-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.when-line .label { opacity: .7; }
.when-line b { font-size: 17px; }
.chips { display: inline-flex; flex-wrap: wrap; gap: 6px; }
.chip { padding: 2px 10px; border-radius: 8px; background: #EEF1F8; border: 1px solid #C9D1E3; font-size: 14px; }
.chip.off { background: transparent; border-style: dashed; opacity: .55; }
.own { list-style: none; padding: 0; margin: 4px 0; }
.own li { margin: 4px 0; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #F0EAE0; }
.actions .spacer { flex: 1; }
.meta { font-size: 12px; opacity: .6; margin: 8px 0 0; }

.items { list-style: none; padding: 0; margin: 0; }
.item { display: flex; gap: 10px; padding: 8px 0; border-top: 1px solid #F0EAE0; }
.item:first-child { border-top: 0; }
.item .thumb img { width: 46px; height: 46px; object-fit: cover; border-radius: 6px; display: block; }
.item .text { flex: 1; min-width: 0; font-size: 14px; }
.item .name { display: block; font-size: 14px; margin-bottom: 2px; overflow-wrap: anywhere; }
.item .line { display: block; opacity: .8; font-size: 13px; }
.item .actions { margin-top: 6px; padding-top: 6px; }
.item form.inline { margin-inline-start: 0; }
.targets { list-style: none; padding: 0; margin: 0; }
.targets li { margin: 4px 0; }
.state { color: #B3261E; }
.caption-name { font-weight: bold; margin: 6px 0 2px; }
.caption { white-space: pre-wrap; font: inherit; margin: 0; background: #F6EFE4; padding: 8px; border-radius: 6px; }

/* Narrower screens: the side goes under the posts, its groups side by side */
@media (max-width: 1180px) {
  .layout { grid-template-columns: 1fr; }
  .side { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
  .side .group { margin-bottom: 0; }
}
@media (max-width: 760px) {
  .post { grid-template-columns: 1fr; }
}
`;


/**
 * The time left to approve, counted down every 30 seconds on an open page, and the post standing out once under an
 * hour (RV44-04); it touches only that line and the post's frame, so a form being filled stays as it is. `duration`
 * is the same function the server says it with.
 */
const COUNTDOWN = `${duration.toString()}
const countDown = () => {
  for (const line of document.querySelectorAll('[data-closes]')) {
    const left = Math.max(0, Math.floor((Number(line.dataset.closes) - Date.now()) / 60000));
    const urgent = left < ${URGENT_MINUTES};
    line.querySelector('.left').textContent = left === 0 ? 'قفلت' : 'فاضل ' + duration(left);
    line.querySelector('.icon').textContent = urgent ? '⏳' : '🕓';
    line.classList.toggle('urgent', urgent);
    line.closest('.post')?.classList.toggle('urgent', urgent);
  }
};
setInterval(countDown, 30000);`;

/** A request that got no board back (the program stopped, or refused it) is said so, not left silent (RV16-03) */
const SCRIPT = `
const requestError = document.getElementById('request-error');
const say = (text) => { requestError.textContent = text; requestError.hidden = false; };
document.body.addEventListener('htmx:sendError', () => say('البورد مش بيرد: اتأكد إن البرنامج شغال وجرّب تاني.'));
document.body.addEventListener('htmx:responseError', (e) => say('الطلب اترفض (' + e.detail.xhr.status + '): ' + (e.detail.xhr.responseText || '').slice(0, 200)));
document.body.addEventListener('htmx:afterSwap', () => { requestError.hidden = true; });
${COUNTDOWN}
`;
