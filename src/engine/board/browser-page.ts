import { PLATFORM_NAMES, type Platform } from '../platforms.ts';
import { localTime } from '../posts/posts.ts';
import type { WindowEnd, WindowState } from '../publish/browser.ts';
import { type BoardLink, clock, esc, type Flash, platformName, shell } from './page.ts';

/** The page's name in the header and the tab (PUB-11) */
export const BROWSER_TITLE = 'متصفح البرنامج';

export interface BrowserView {
  /** The browser platforms set up, in the order of their buttons */
  platforms: readonly Platform[];
  state: WindowState;
  /** How long a window stays open at most */
  minutes: number;
  links: readonly BoardLink[];
}

const ENDS: Record<WindowEnd, string> = {
  closed: 'اتقفل من الشباك نفسه',
  asked: 'اتقفل من الزرار هنا',
  time: 'اتقفل لوحده لما وقته خلص',
  dropped: 'اتلغى قبل ما يفتح',
  failed: 'ماتفتحش',
};

const at = (date: Date) => clock(localTime(date).slice(11));

/**
 * The program's browser page (PUB-11, ADR-091): opens the program's own profile on the screen, on a browser platform's
 * page, between the program's browser works
 */
export function browserPage(view: BrowserView): string {
  const names = view.platforms.map((p) => esc(PLATFORM_NAMES[p])).join(' و');
  const intro = `<h2>${BROWSER_TITLE}</h2><p class="lead">ده نفس المتصفح اللي البرنامج بيشتغل بيه على ${names}، بنفس تسجيل الدخول. افتحه عشان تشوف المشكلة زي ما البرنامج شايفها، أو تمسح الـ QR code، أو تسجّل الدخول. وهو مفتوح، أي شغل للبرنامج في المتصفح (بوست، أو قراية تعليقات لينكدإن) بيستنى لحد ما تقفله، وبيتقفل لوحده بعد ${view.minutes} دقيقة.</p>`;
  const api = '<p class="hint">تليجرام وفيسبوك وإنستجرام بيتنشروا بالـ API من غير متصفح، فمالهمش زرار هنا.</p>';
  return shell(BROWSER_TITLE, 'browser-window', `<main id="browser">${intro}${browserBody(view)}${api}</main>`, STYLE, view.links);
}

/** The window's state, which the page's actions answer with and which updates itself while a window is asked for */
export function browserBody(view: BrowserView, flash?: Flash): string {
  const message = flash ? `<p class="flash ${flash.ok ? 'ok' : 'err'}" role="status">${esc(flash.text)}</p>` : '';
  const s = view.state;
  if (s.state === 'closed') {
    const last = s.last ? `<p class="hint">آخر شباك (${esc(s.last.site)}) ${ENDS[s.last.why]}${s.last.error ? `: ${esc(s.last.error)}` : ''}، الساعة ${at(s.last.at)}.</p>` : '';
    const buttons = view.platforms.map((p) => `<button hx-post="/browser/open" hx-vals='{"platform": "${p}"}'>افتح ${platformName(p)}</button>`).join('');
    return `<section id="browser-window">${message}<p class="state">الشباك مقفول.</p>${last}<div class="actions">${buttons}</div></section>`;
  }
  const state =
    s.state === 'waiting'
      ? `<p class="state">متصفح البرنامج بيخلّص شغل دلوقتي (بوست أو قراية تعليقات)؛ شباك ${esc(s.site)} هيفتح أول ما يخلص.</p><div class="actions"><button class="reject" hx-post="/browser/close">إلغاء</button></div>`
      : `<p class="state">شباك ${esc(s.site)} مفتوح على الشاشة لحد ${at(s.until)}. البرنامج مش هيستخدم المتصفح لحد ما يتقفل.</p><div class="actions"><button class="reject" hx-post="/browser/close">اقفل الشباك</button></div>`;
  return `<section id="browser-window" hx-get="/browser/state" hx-trigger="every 3s">${message}${state}</section>`;
}

const STYLE = `
#browser { max-width: 900px; margin: 0 auto; }
#browser .lead { line-height: 1.8; }
#browser-window { background: #fff; border: 1px solid #E8DFD0; border-radius: 12px; padding: 14px 16px; margin: 16px 0; }
#browser-window .state { font-weight: 600; margin: 0 0 8px; }
#browser-window .actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
`;
