import path from 'node:path';
import { type BrowserContext, chromium } from 'playwright';
import { NothingPublished } from './publisher.ts';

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
   * their turn instead of opening the profile twice. A profile that cannot open throws NothingPublished.
   */
  use<T>(work: (context: BrowserContext) => Promise<T>): Promise<T>;
}

export function createBrowser(open: () => Promise<BrowserContext>): Browser {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    use(work) {
      const run = async () => {
        let context: BrowserContext;
        try {
          context = await open();
        } catch (err) {
          throw new NothingPublished(`متصفح البرنامج ماتفتحش: ${err instanceof Error ? err.message : String(err)}`);
        }
        try {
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
