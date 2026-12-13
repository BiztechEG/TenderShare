import { accessSync, constants, mkdirSync } from 'node:fs';
import path from 'node:path';
import { type BrowserContext, chromium, type Locator, type Page } from 'playwright';
import type { Logger } from '../logger.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished, type StillGo, TooLate } from './publisher.ts';

/** The program's Chromium profile, logged in to LinkedIn and WhatsApp by hand once (overview §3); a secret, never in Git */
export const PROFILE_FOLDER = 'browser-profile';

export const profileDir = (dataDir: string): string => path.join(dataDir, PROFILE_FOLDER);

/** A window the size of a laptop screen, so the sites lay out as for a person */
const WINDOW = { width: 1366, height: 900 };

/** Said when the profile is already open: by the program, or by the login command */
export class ProfileInUse extends Error {
  constructor() {
    super('بروفايل المتصفح بتاع البرنامج مفتوح في مكان تاني (البرنامج شغال، أو أمر تسجيل الدخول لسه مفتوح): اقفل التاني وجرب تاني');
    this.name = 'ProfileInUse';
  }
}

/**
 * Opens the program's profile in a real Chromium window (ADR-040): placed off the screen while it publishes, so the
 * admin does not see it, and visible for the one-time login by hand. Never headless: a site tells a headless browser
 * from a person's. One profile is open at a time; a second open throws ProfileInUse.
 */
export async function openProfile(dir: string, options: { visible: boolean }): Promise<BrowserContext> {
  try {
    return await chromium.launchPersistentContext(dir, {
      headless: false,
      viewport: options.visible ? null : WINDOW,
      args: options.visible ? [`--window-size=${WINDOW.width},${WINDOW.height}`] : ['--window-position=-32000,-32000', `--window-size=${WINDOW.width},${WINDOW.height}`],
    });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    if (/ProcessSingleton|already in use|user data directory/i.test(why)) throw new ProfileInUse();
    throw err;
  }
}

/** How long the window shown to the admin stays open at most (PUB-11, ADR-091): the browser's other works wait for it */
export const BROWSER_WINDOW_MS = 15 * 60_000;

/** Why the last window shown to the admin closed: by the admin, from the board, its time, dropped while it waited, or it did not open */
export type WindowEnd = 'closed' | 'asked' | 'time' | 'dropped' | 'failed';

/** The window shown to the admin (PUB-11): none, waiting for a work in progress, or open until a time */
export type WindowState =
  | { state: 'closed'; last?: { site: string; why: WindowEnd; at: Date; error?: string } }
  | { state: 'waiting'; site: string }
  | { state: 'open'; site: string; until: Date };

/** The program's browser, shared by the browser publishers (LinkedIn, WhatsApp) */
export interface Browser {
  /**
   * Opens the profile, runs the work in it and closes it. One work at a time: two posts due in the same minute wait
   * their turn instead of opening the profile twice. A profile that cannot open throws NothingPublished. How long it
   * took to open is logged (FIX-11).
   */
  use<T>(work: (context: BrowserContext) => Promise<T>): Promise<T>;
  /**
   * Shows the profile to the admin in a window on the screen, on `url` (PUB-11, ADR-091): a turn in the same queue, so
   * it waits for a work in progress and the works asked meanwhile wait for it, until the admin closes the window,
   * closeWindow, or its time. False when a window is already asked for.
   */
  show(site: string, url: string): boolean;
  /** The window shown to the admin */
  window(): WindowState;
  /** A window is asked for or open: the browser works asked now wait for it (PUB-11) */
  shown(): boolean;
  /** Closes the window shown to the admin, or drops it while it waits; false when there is none */
  closeWindow(): boolean;
}

export function createBrowser(
  open: (options: { visible: boolean }) => Promise<BrowserContext>,
  log?: Pick<Logger, 'info'>,
  options: { windowMs?: number } = {},
): Browser {
  const { windowMs = BROWSER_WINDOW_MS } = options;
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  };
  // A line that cannot be written changes nothing (RV62-01).
  const say = (line: string) => {
    try {
      log?.info(line);
    } catch {}
  };
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let shown: WindowState = { state: 'closed' };
  /** Ends the window asked for: drops it while it waits, closes it once open */
  let end: ((reason: WindowEnd) => void) | undefined;

  /** The window's turn: opens the profile on the screen and waits until the window is closed or its time is up */
  async function showTurn(site: string, url: string, dropped: () => boolean): Promise<void> {
    if (dropped()) return;
    let context: BrowserContext;
    try {
      context = await open({ visible: true });
    } catch (err) {
      say(`The program's browser did not open on the screen for ${site}: ${why(err)}`);
      // Dropped while it opened: the board already says so, and a window asked again since is not touched (RV107-02).
      if (dropped()) return;
      shown = { state: 'closed', last: { site, why: 'failed', at: new Date(), error: why(err) } };
      end = undefined;
      return;
    }
    if (dropped()) {
      await context.close().catch(() => {});
      say(`The program's browser window for ${site} was dropped while it opened, and closed`);
      return;
    }
    const until = new Date(Date.now() + windowMs);
    const reason = await new Promise<WindowEnd>((resolve) => {
      const timer = setTimeout(() => resolve('time'), windowMs);
      const stop = (r: WindowEnd) => {
        clearTimeout(timer);
        resolve(r);
      };
      end = stop;
      // The admin closing the window ends the browser, or at least its last page (ADR-091).
      context.on('close', () => stop('closed'));
      const watch = (page: Page) => page.on('close', () => context.pages().length === 0 && stop('closed'));
      context.pages().forEach(watch);
      context.on('page', watch);
      shown = { state: 'open', site, until };
      say(`The program's browser is on the screen for ${site} until ${until.toTimeString().slice(0, 5)} (PUB-11); its other works wait`);
      // A page that does not load stays in the window, where the admin sees why.
      void pageOf(context)
        .then(async (page) => {
          await page.goto(url);
          await page.bringToFront();
        })
        .catch((err) => say(`The program's browser window for ${site} did not load ${url}: ${why(err)}`));
    });
    end = undefined;
    await context.close().catch(() => {});
    shown = { state: 'closed', last: { site, why: reason, at: new Date() } };
    say(`The program's browser window for ${site} closed (${reason}); its other works go on`);
  }

  return {
    show(site, url) {
      if (shown.state !== 'closed') return false;
      let dropped = false;
      shown = { state: 'waiting', site };
      // While it waits, ending it drops its turn; the turn, once open, puts its own end here.
      end = (reason) => {
        dropped = true;
        end = undefined;
        shown = { state: 'closed', last: { site, why: reason === 'asked' ? 'dropped' : reason, at: new Date() } };
      };
      void inTurn(() => showTurn(site, url, () => dropped));
      return true;
    },
    window: () => shown,
    shown: () => shown.state !== 'closed',
    closeWindow() {
      if (!end) return false;
      end('asked');
      return true;
    },
    use(work) {
      return inTurn(async () => {
        let context: BrowserContext;
        const opening = Date.now();
        try {
          context = await open({ visible: false });
        } catch (err) {
          throw new NothingPublished(`متصفح البرنامج ماتفتحش: ${err instanceof Error ? err.message : String(err)}`);
        }
        try {
          // Inside the try that closes the browser; a line that cannot be written changes nothing in the post (RV62-01).
          say(`The program's browser opened in ${Math.round((Date.now() - opening) / 1000)} s`);
          return await work(context);
        } finally {
          // The answer is already decided; a window that will not close changes nothing in it.
          await context.close().catch(() => {});
        }
      });
    },
  };
}

/** The pause between a browser publisher's steps, as a person takes: 2 to 6 seconds (ADR-016) */
export const humanPause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2_000 + Math.random() * 4_000));

/** How long the click that publishes may take once the kill switch said go (RV37-01) */
export const POST_CLICK_MS = 1_000;

/** A text without its spaces and line breaks: the sites' editors turn lines into paragraphs */
export const squeeze = (text: string): string => text.replace(/\s+/g, '');

/** Throws NothingPublished when the post has no image, or one that cannot be read */
export function checkImage(image: string, site: string): void {
  if (!image) throw new NothingPublished(`${site} محتاج صورة، والبوست ده من غير صورة`);
  try {
    accessSync(image, constants.R_OK);
  } catch {
    throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${image}`);
  }
}

/** Waits for a button the site enables once the post is ready */
export async function waitEnabled(button: Locator, timeout: number, what: string): Promise<void> {
  const until = Date.now() + timeout;
  while (!(await button.isEnabled({ timeout }))) {
    if (Date.now() > until) throw new Error(`زرار ${what} فضل مقفول`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** Saves the page as `<dir>/<name>-<time>.png` (ADR-042); undefined when it cannot */
export async function screenshot(page: Page, dir: string, name: string, at: Date): Promise<string | undefined> {
  try {
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}-${at.toISOString().replace(/[:.]/g, '-')}.png`);
    await page.screenshot({ path: file });
    return file;
  } catch {
    return undefined;
  }
}

/** The context's page, or a new one; a browser that cannot give one published nothing (RV37-03) */
export async function pageOf(context: BrowserContext): Promise<Page> {
  try {
    return context.pages()[0] ?? (await context.newPage());
  } catch (err) {
    throw new NothingPublished(`متصفح البرنامج مافتحش صفحة: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export interface PublishClick {
  /** The button's name, for the messages */
  what: string;
  /** The site's name in Arabic, for the messages */
  site: string;
  /** How long the button may take to be clickable */
  timeout: number;
  shot: () => Promise<string | undefined>;
  /** Read once the button is ready, right before the kill switch: the last look at the page before the click (RV39-02) */
  ready?: () => Promise<void>;
}

/**
 * The click that publishes (RV37-01, RV38-02, RV38-03, RV39-01, RV48-01):
 * 1. waits until the button can be clicked at once: Playwright's checks without the click (`trial`), then reads where
 *    it is. A button not clickable in time sent nothing;
 * 2. the button must be the top element at its point and enabled, or nothing is clicked. A Playwright click would wait
 *    for a button that was covered meanwhile, and land after the switch went on;
 * 3. asks the kill switch and the platform's switch, and with nothing awaited in between, the mouse clicks at the
 *    point. From the mouse click, any error may have sent it (RV38-03).
 */
export async function publishClick(button: Locator, stillGo: StillGo | undefined, { what, site, timeout, shot, ready }: PublishClick): Promise<void> {
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err));
  let point: { x: number; y: number };
  try {
    await button.click({ trial: true, timeout });
    const box = await button.boundingBox({ timeout });
    if (!box) throw new Error('الزرار مش ظاهر');
    point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await ready?.();
  } catch (err) {
    throw new NothingPublished(`ما اتنشرش على ${site}: زرار ${what} ماكانش جاهز للضغط: ${why(err)}`, await shot());
  }
  let free: boolean;
  try {
    free = await button.evaluate(
      (el, at) => {
        const top = el.ownerDocument.elementFromPoint(at.x, at.y);
        const off = ('disabled' in el && el.disabled === true) || el.getAttribute('aria-disabled') === 'true';
        return top !== null && el.contains(top) && !off;
      },
      point,
      { timeout: POST_CLICK_MS },
    );
  } catch (err) {
    throw new NothingPublished(`ما اتنشرش على ${site}: زرار ${what} اتشال قبل الضغط، فماتضغطش: ${why(err)}`, await shot());
  }
  if (!free) throw new NothingPublished(`ما اتنشرش على ${site}: زرار ${what} اتغطّى أو اتقفل قبل الضغط، فماتضغطش`, await shot());
  // The kill switch, or the platform's switch, may have changed while the post was got ready (RV32-01, APR-07); nothing
  // is awaited between this and the click (RV48-01). A database error here sent nothing.
  let go: boolean | 'late';
  try {
    go = stillGo ? stillGo() : true;
  } catch (err) {
    throw new NothingPublished(`ماقدرتش أتأكد من مفتاح الإيقاف قبل النشر: ${why(err)}`, await shot());
  }
  if (go === 'late') throw new TooLate(await shot());
  if (!go) throw new KillSwitchOn();
  try {
    await button.page().mouse.click(point.x, point.y);
  } catch (err) {
    throw new MayHavePublished(`${site} ماأكدش النشر بعد زرار ${what}: ${why(err)}`, await shot());
  }
}
