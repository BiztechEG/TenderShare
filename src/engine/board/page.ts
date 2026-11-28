import { PLATFORM_NAMES, PLATFORMS } from '../platforms.ts';
import { type KillSwitch, localTime, type Post, STATE_NAMES, type Target, type TargetState } from '../posts/posts.ts';

/** The board's columns by target state (APR-01); rejected targets are not shown, expired ones only the day they expire (APR-03) */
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
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TenderShare · بورد الموافقة</title>
<script src="/static/htmx.js"></script>
<style>${STYLE}</style>
</head>
<body hx-target="#board" hx-swap="outerHTML">
<header><h1>بورد الموافقة</h1><p>مفيش حاجة بتتنشر من غير موافقتك.</p></header>
<p id="request-error" class="flash err" role="alert" hidden></p>
${board(posts, options, flash)}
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
  const why = state.bySetting
    ? 'متوقف من الإعدادات (KILL_SWITCH=on في .env): عشان يرجع، خليه off وشغّل البرنامج تاني.'
    : `متوقف من البورد${since}.`;
  const resume = state.byBoard
    ? turn(false, state.bySetting ? 'شيل إيقاف البورد' : 'رجّع النشر', ` hx-confirm="${state.bySetting ? 'إيقاف البورد هيتشال، بس النشر هيفضل متوقف من الإعدادات. تكمل؟' : 'النشر هيرجع: البوستات المتوافق عليها اللي ميعادها فات من أقل من ساعة هتتنشر على طول، واللي فات أكتر من ساعة هترجع البورد تستنى ميعاد جديد. تكمل؟'}"`)
    : '';
  return `<div class="kill on" role="alert"><p><b>⛔ النشر واقف: مفيش حاجة بتتنشر على أي منصة.</b> ${esc(why)} الموافقة والتعديل شغالين عادي.</p>${resume}</div>`;
}

function card(post: Post, targets: Target[], states: readonly TargetState[], options: PageOptions): string {
  const open = states.includes('prepared') || states.includes('approved');
  const action = (path: string, label: string, extra = '') =>
    `<button hx-post="/posts/${post.id}/${path}" hx-vals='{"revision": ${post.revision}}'${extra}>${esc(label)}</button>`;
  const title = options.describe ? options.describe(post) : `${post.kind} · ${post.items.map((i) => `${i.kind} ${i.id}`).join('، ')}`;

  const lines = targets.map((t) => {
    const when = `${t.at.slice(11)} · ${t.at.slice(0, 10)}`;
    const state = open ? '' : ` · ${esc(STATE_NAMES[t.state])}${t.lastError ? ` (${esc(t.lastError)})` : ''}`;
    // An expired target can be given a new time whose approval is still open (APR-03).
    const edit = open || t.state === 'expired'
      ? `<form hx-post="/posts/${post.id}/time" class="inline"><input type="hidden" name="revision" value="${post.revision}"><input type="hidden" name="platform" value="${t.platform}"><input type="datetime-local" name="at" value="${esc(t.at)}"${post.endsAt ? ` max="${esc(post.endsAt)}"` : ''} required><button>غيّر الميعاد</button></form>`
      : '';
    return `<li><b>${esc(PLATFORM_NAMES[t.platform])}</b> ${esc(when)}${state}${edit}</li>`;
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
    : '';

  return `<article class="post" id="post-${post.id}">
<h3>${esc(title)}</h3>
<img src="/posts/${post.id}/image?r=${post.revision}" alt="" loading="lazy">
<ul>${lines.join('')}</ul>
${captions}${editing}${buttons}
<p class="meta">بوست ${post.id} · نسخة ${post.revision}${post.endsAt ? ` · آخره ${esc(post.endsAt.replace('T', ' '))}` : ''}</p>
</article>`;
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
