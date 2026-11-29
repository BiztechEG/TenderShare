import { PLATFORM_NAMES, PLATFORMS } from '../platforms.ts';
import { waitsForNewTime, type KillSwitch, localTime, type Post, STATE_NAMES, type Target, type TargetState, UNSETTLED } from '../posts/posts.ts';

/**
 * The board's columns by target state (APR-01); rejected targets are not shown, expired ones only the day they expire
 * (APR-03), missed ones until the admin gives them a new time or takes them off (ADR-031)
 */
export const COLUMNS: { title: string; states: readonly TargetState[] }[] = [
  { title: 'مستني الموافقة', states: ['prepared'] },
  { title: 'متوافق عليه', states: ['approved'] },
  { title: 'اتنشر', states: ['publishing', 'published'] },
  { title: 'فشل', states: ['failed', 'unknown', 'expired'] },
];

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
}

/** Text put into HTML, escaped */
export function esc(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** The whole page: htmx sends every action's answer, the board again, into #board */
export function page(posts: Post[], options: PageOptions, flash?: Flash): string {
  return shell('بورد الموافقة', 'board', board(posts, options, flash));
}

/** A page of the board: htmx puts every action's answer into the element `target` */
function shell(title: string, target: string, body: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TenderShare · ${esc(title)}</title>
<script src="/static/htmx.js"></script>
<style>${STYLE}</style>
</head>
<body hx-target="#${target}" hx-swap="outerHTML">
<header><h1>${esc(title)}</h1><p>مفيش حاجة بتتنشر من غير موافقتك.</p></header>
<p id="request-error" class="flash err" role="alert" hidden></p>
${body}
<script>${SCRIPT}</script>
</body>
</html>`;
}

/** The columns, with the answer to the last action on top */
export function board(posts: Post[], options: PageOptions, flash?: Flash): string {
  const columns = COLUMNS.map((column) => {
    const cards = posts
      .map((post) => ({ post, targets: post.targets.filter((t) => column.states.includes(t.state)) }))
      .filter(({ targets }) => targets.length > 0)
      .map(({ post, targets }) => card(post, targets, column.states, options));
    return `<section class="column"><h2>${esc(column.title)} <span class="count">${cards.length}</span></h2>${cards.join('') || '<p class="empty">مفيش</p>'}</section>`;
  });
  const message = flash ? `<p class="flash ${flash.ok ? 'ok' : 'err'}" role="status">${esc(flash.text)}</p>` : '';
  const stop = options.killSwitch ? killSwitchBar(options.killSwitch()) : '';
  return `<main id="board">${stop}${message}<div class="columns">${columns.join('')}</div></main>`;
}

/**
 * The kill switch (APR-04, ADR-027): turned on with one press, no question asked; turned off only after a question. A
 * stop set in the settings is said so, and only `.env` lifts it.
 */
function killSwitchBar(state: KillSwitch): string {
  const turn = (on: boolean, label: string, extra = '') => `<button hx-post="/kill-switch" hx-vals='{"on": "${on ? 'on' : 'off'}"}'${extra}>${esc(label)}</button>`;
  if (!state.on) return `<div class="kill off">${turn(true, '⛔ وقّف كل النشر', ' class="stop"')}</div>`;
  const since = state.changedAt ? ` من ${localTime(new Date(state.changedAt)).replace('T', ' ')}` : '';
  const reasons: string[] = [];
  if (state.restored !== null) reasons.push(`${esc(restoredLine(state.restored))} <a href="/restore">افتح صفحة الاسترجاع</a>.`);
  if (state.bySetting) reasons.push(esc('متوقف من الإعدادات (KILL_SWITCH=on في .env): عشان يرجع، خليه off وشغّل البرنامج تاني.'));
  if (state.byBoard) reasons.push(esc(`متوقف من البورد${since}.`));
  // Turning off the board's switch while another reason holds says so; only the board's switch is turned here.
  const others = state.bySetting || state.restored !== null;
  const resume = state.byBoard
    ? turn(false, others ? 'شيل إيقاف البورد' : 'رجّع النشر', ` hx-confirm="${others ? 'إيقاف البورد هيتشال، بس النشر هيفضل واقف للسبب التاني. تكمل؟' : 'النشر هيرجع: البوستات المتوافق عليها اللي ميعادها فات من أقل من ساعة هتتنشر على طول، واللي فات أكتر من ساعة هترجع البورد تستنى ميعاد جديد. تكمل؟'}"`)
    : '';
  return `<div class="kill on" role="alert"><p><b>⛔ النشر واقف: مفيش حاجة بتتنشر على أي منصة.</b> ${reasons.join(' ')} الموافقة والتعديل شغالين عادي.</p>${resume}</div>`;
}

function card(post: Post, targets: Target[], states: readonly TargetState[], options: PageOptions): string {
  const open = states.includes('prepared') || states.includes('approved');
  const action = (path: string, label: string, extra = '') =>
    `<button hx-post="/posts/${post.id}/${path}" hx-vals='{"revision": ${post.revision}}'${extra}>${esc(label)}</button>`;
  const title = options.describe ? options.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`;

  const lines = targets.map((t) => {
    const when = `${t.at.slice(11)} · ${t.at.slice(0, 10)}`;
    const state = open ? '' : ` · ${esc(STATE_NAMES[t.state])}${t.lastError ? ` (${esc(t.lastError)})` : ''}`;
    // An expired target can be given a new time whose approval is still open (APR-03); a failed or unknown one is sent
    // again that way (PUB-06, ADR-016). An unknown one may be out already: the admin is asked, and can record its link.
    const again = t.state === 'failed' || t.state === 'unknown';
    const confirm = t.state === 'unknown' ? ` hx-confirm="اتأكدت إنه مش على ${esc(PLATFORM_NAMES[t.platform])}؟ لو كان اتنشر هيتنشر مرتين."` : '';
    const edit =
      open || t.state === 'expired' || again
        ? `<form hx-post="/posts/${post.id}/time" class="inline"${confirm}><input type="hidden" name="revision" value="${post.revision}"><input type="hidden" name="platform" value="${t.platform}"><input type="datetime-local" name="at" value="${esc(t.at)}"${post.endsAt ? ` max="${esc(post.endsAt)}"` : ''} required><button>${again ? 'ابعته تاني في الميعاد ده' : 'غيّر الميعاد'}</button></form>`
        : '';
    const found =
      t.state === 'unknown'
        ? `<form hx-post="/posts/${post.id}/published" class="inline"><input type="hidden" name="revision" value="${post.revision}"><input type="hidden" name="platform" value="${t.platform}"><input type="url" name="link" placeholder="لينك البوست على ${esc(PLATFORM_NAMES[t.platform])}" required><button>لقيته: اتنشر</button></form>`
        : '';
    return `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(when)}${state}${found}${edit}</li>`;
  });

  const captions = open
    ? ''
    : `<details><summary>الكابشن</summary>${targets.map((t) => `<p class="caption-name">${esc(PLATFORM_NAMES[t.platform])}</p><pre class="caption">${esc(post.captions[t.platform] ?? '')}</pre>`).join('')}</details>`;

  const editing = open
    ? `<details><summary>الكابشن والمنصات</summary>
${post.targets
  .filter((t) => t.state !== 'rejected' && t.state !== 'expired')
  .map(
    (t) => `<form hx-post="/posts/${post.id}/caption"><input type="hidden" name="revision" value="${post.revision}"><input type="hidden" name="platform" value="${t.platform}"><label>${esc(PLATFORM_NAMES[t.platform])}<textarea name="caption" rows="8" dir="rtl">${esc(post.captions[t.platform] ?? '')}</textarea></label><button>احفظ الكابشن</button></form>`,
  )
  .join('')}
<form hx-post="/posts/${post.id}/platforms" class="platforms"><input type="hidden" name="revision" value="${post.revision}">${PLATFORMS.map((p) => {
        const live = post.targets.some((t) => t.platform === p && t.state !== 'rejected' && t.state !== 'expired');
        return `<label><input type="checkbox" name="platform" value="${p}"${live ? ' checked' : ''}${post.captions[p] ? '' : ' disabled'}> ${esc(PLATFORM_NAMES[p])}</label>`;
      }).join('')}<button>احفظ المنصات</button></form>
</details>`
    : '';

  const buttons = open
    ? `<div class="actions">${states.includes('prepared') ? action('approve', 'موافقة', ' class="approve"') : ''}${action('reject', 'رفض', ' class="reject" hx-confirm="ترفض البوست ده على كل المنصات اللي لسه مانشرتش؟"')}${options.canRegenerate ? action('regenerate', 'صورة جديدة') : ''}${options.canSwap ? action('swap', 'بدّل بغيره') : ''}</div>`
    : // A missed, failed or unknown target stays until given a new time or taken off here (ADR-031, PUB-06).
      targets.some((t) => waitsForNewTime(t) || t.state === 'failed' || t.state === 'unknown')
      ? `<div class="actions">${action('reject', 'شيله', ' class="reject" hx-confirm="تشيل البوست ده من البورد؟ مش هيتنشر على أي منصة لسه مانشرتش."')}</div>`
      : '';

  return `<article class="post" id="post-${post.id}">
<h3>${esc(title)}</h3>
${post.image ? `<img src="/posts/${post.id}/image?r=${post.revision}" alt="" loading="lazy">` : ''}
<ul>${lines.join('')}</ul>
${captions}${editing}${buttons}
<p class="meta">بوست ${post.id} · نسخة ${post.revision}${post.endsAt ? ` · آخره ${esc(post.endsAt.replace('T', ' '))}` : ''}</p>
</article>`;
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
body { margin: 0; font-family: "Segoe UI", Tahoma, sans-serif; background: #F6EFE4; color: #1F2A44; }
header { padding: 16px 24px; background: #1F2A44; color: #fff; display: flex; align-items: baseline; gap: 16px; }
header h1 { margin: 0; font-size: 22px; }
header p { margin: 0; opacity: .8; }
main { padding: 16px 24px; }
.columns { display: grid; grid-template-columns: repeat(4, minmax(260px, 1fr)); gap: 16px; align-items: start; }
.column h2 { font-size: 18px; margin: 0 0 12px; }
.count { background: #1F2A44; color: #fff; border-radius: 999px; padding: 0 10px; font-size: 14px; }
.empty { opacity: .6; }
.post { background: #fff; border-radius: 12px; padding: 12px; margin-bottom: 12px; box-shadow: 0 2px 8px rgba(31,42,68,.08); border-top: 4px solid #F55601; }
.post h3 { font-size: 15px; margin: 0 0 8px; }
.post img { width: 100%; border-radius: 8px; display: block; background: #eee; }
.post ul { padding: 0; list-style: none; margin: 8px 0; }
.post li { margin: 4px 0; }
form { margin: 6px 0; }
form.inline { display: inline-flex; gap: 4px; margin-inline-start: 8px; }
textarea { width: 100%; font: inherit; }
label { display: block; margin: 4px 0; }
.platforms label { display: inline-block; margin-inline-end: 10px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
button { font: inherit; padding: 4px 12px; border-radius: 6px; border: 1px solid #1F2A44; background: #fff; cursor: pointer; }
button.approve { background: #1F7A3A; color: #fff; border-color: #1F7A3A; }
button.reject { background: #fff; color: #B3261E; border-color: #B3261E; }
.flash { padding: 10px 14px; border-radius: 8px; }
.kill { margin-bottom: 12px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.kill.on { background: #B3261E; color: #fff; padding: 12px 16px; border-radius: 8px; }
.kill.on p { margin: 0; flex: 1; }
.kill.off { justify-content: flex-end; }
button.stop { color: #B3261E; border-color: #B3261E; font-weight: bold; }
.flash.ok { background: #E3F4E8; }
.flash.err { background: #FBE4E2; color: #8C1D18; }
.meta { font-size: 12px; opacity: .6; margin: 6px 0 0; }
#request-error { margin: 16px 24px 0; }
.caption-name { font-weight: bold; margin: 6px 0 2px; }
.caption { white-space: pre-wrap; font: inherit; margin: 0; background: #F6EFE4; padding: 8px; border-radius: 6px; }
`;

/** A request that got no board back (the program stopped, or refused it) is said so, not left silent (RV16-03) */
const SCRIPT = `
const requestError = document.getElementById('request-error');
const say = (text) => { requestError.textContent = text; requestError.hidden = false; };
document.body.addEventListener('htmx:sendError', () => say('البورد مش بيرد: اتأكد إن البرنامج شغال وجرّب تاني.'));
document.body.addEventListener('htmx:responseError', (e) => say('الطلب اترفض (' + e.detail.xhr.status + '): ' + (e.detail.xhr.responseText || '').slice(0, 200)));
document.body.addEventListener('htmx:afterSwap', () => { requestError.hidden = true; });
`;
