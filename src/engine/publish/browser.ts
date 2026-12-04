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

/** The program's browser, shared by the browser publishers (LinkedIn, WhatsApp) */
export interface Browser {
  /**
   * Opens the profile, runs the work in it and closes it. One work at a time: two posts due in the same minute wait
   * their turn instead of opening the profile twice. A profile that cannot open throws NothingPublished. How long it
   * took to open is logged (FIX-11).
   */
  use<T>(work: (context: BrowserContext) => Promise<T>): Promise<T>;
}

export function createBrowser(open: () => Promise<BrowserContext>, log?: Pick<Logger, 'info'>): Browser {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    use(work) {
      const run = async () => {
        let context: BrowserContext;
        const opening = Date.now();
        try {
          context = await open();
        } catch (err) {
          throw new NothingPublished(`متصفح البرنامج ماتفتحش: ${err instanceof Error ? err.message : String(err)}`);
        }
        try {
          // Inside the try that closes the browser; a line that cannot be written changes nothing in the post (RV62-01).
          try {
            log?.info(`The program's browser opened in ${Math.round((Date.now() - opening) / 1000)} s`);
          } catch {}
          return await work(context);
        } finally {
          // The answer is already decided; a window that will not close changes nothing in it.
          await context.close().catch(() => {});
        }
      };
      const result = queue.then(run, run);
      queue = result.catch(() => {});
      return result;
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
