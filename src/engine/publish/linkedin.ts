import type { Page } from 'playwright';
import { type Browser, checkImage, humanPause, pageOf, publishClick, screenshot, squeeze, waitEnabled } from './browser.ts';
import { checkCaptionFits, MayHavePublished, NothingPublished, PageDidNotOpen, PlatformBlocked, type Publisher } from './publisher.ts';

export const LINKEDIN_SITE = 'https://www.linkedin.com';

/**
 * What the publisher looks for on the page, by role and accessible name, read from LinkedIn's English page on
 * 2026-11-29 (ADR-042). When LinkedIn changes its page, this is the one place to change.
 */
export const LINKEDIN_UI = {
  startPost: 'Start a post',
  composer: 'Create post modal',
  editor: 'Text editor for creating content',
  addMedia: 'Add media',
  next: 'Next',
  preview: 'Image preview',
  post: 'Post',
  viewPost: 'View post',
  /**
   * The image editor's alternative text (CNT-14, ADR-053), read from the real page on 2026-12-06 (FIX-14): the editor
   * dialog, its button, the panel it opens (its heading), the panel's field ("Alt text*"), the button that keeps the
   * text (disabled while the field is empty) and the one that leaves the panel. The editor has an Add (more media)
   * and a Back (to the composer) of its own, hidden while the panel is open.
   */
  imageEditor: 'Editor',
  altText: 'Alternative text',
  altPanel: 'Add alt text',
  altField: /^alt text/i,
  altSave: 'Add',
  altCancel: 'Back',
} as const;

/** How long each step may take, in ms */
export const LINKEDIN_WAITS = {
  /** A page, the composer, the image editor */
  step: 30_000,
  /** The composer closing after Post: LinkedIn's sign that it took the post */
  posted: 60_000,
  /** The "View post" link after it */
  link: 15_000,
  /** Each step of the image's alt text, which is never waited on long (ADR-053) */
  alt: 5_000,
};

export interface LinkedInPublisherOptions {
  /** The program's browser, logged in to LinkedIn as an admin of the page (ADR-040) */
  browser: Browser;
  /** The company page's number, from its admin link `linkedin.com/company/<number>/admin` */
  pageId: string;
  /** Where the screenshots of a failure go, `<DATA_DIR>/screenshots` */
  screenshotDir: string;
  /** The pause between steps, as a person takes; 2 to 6 seconds by default (the tests give none) */
  pause?: () => Promise<void>;
  waits?: Partial<typeof LINKEDIN_WAITS>;
  now?: () => Date;
  /** Told when the image's alt text could not be set; the post goes out without it (ADR-053) */
  log?: { error(text: string): void };
}

/** Said when LinkedIn does not show the page's admin, and no sign-in page or security check either; the board's browser page first (PUB-11) */
export const LOGIN_NOTE = 'لينكدإن طلب تسجيل الدخول (أو الحساب مش أدمن على الصفحة): من البورد افتح "متصفح البرنامج" ← لينكدإن وادخل (أو وقّف البرنامج وشغّل npm run browser:login -- linkedin)، وبعدها اديله ميعاد جديد';

/** What the admin does after a LinkedIn block (ENG-04, ADR-083); the board's browser page first (PUB-11) */
export const BLOCK_STEPS =
  'كل شغل لينكدإن وقف (النشر وقراية التعليقات والرد عليها ومسحها) ولينكدإن اتقفلت من البورد. من البورد افتح "متصفح البرنامج" ← لينكدإن وادخل أو عدّي فحص الأمان (أو وقّف البرنامج وشغّل npm run browser:login -- linkedin وبعدين شغّله)، وبعدين افتح لينكدإن من البورد';

/** The headings of LinkedIn's notices that stop all its work (ENG-04, ADR-083), in English (ADR-042) */
const BLOCK_HEADINGS = {
  restricted: /(account|profile) (has been |is |was )?(temporarily )?(restricted|suspended)/i,
  check: /security (check|verification)|verify (that )?(it'?s|it is) (you|really you)|unusual activity/i,
};

/**
 * LinkedIn's visitor header, shown on any of its pages when the browser is logged out, at the page's own address
 * (FIX-23): links to its own sign-in and sign-up in the page's header, the same in every language (read on the real
 * page on 2026-12-21). A logged-in page has neither there; such links in a post or a comment are not read (RV110-01).
 */
const VISITOR_LINKS = { signIn: 'header a[href^="https://www.linkedin.com/login"]', join: 'header a[href^="https://www.linkedin.com/signup"]' };

/**
 * Whether LinkedIn shows a sign-in page, a security check or a restriction notice instead of the page asked for
 * (ENG-04, ADR-083), or the page as a visitor sees it (FIX-23): the alert's message with the steps, or null. Read
 * from the address first, then the page's headings and links; a page still loading counts as none.
 */
export async function linkedInBlock(page: Page): Promise<string | null> {
  let where = '';
  try {
    where = new URL(page.url()).pathname;
  } catch {
    // Not a page of the site yet.
  }
  if (where.startsWith('/checkpoint/')) return `لينكدإن طلب security check (يتأكد إن ده انت): ${BLOCK_STEPS}`;
  if (/^\/(login|uas\/|authwall|signup)/.test(where)) return `لينكدإن طلب تسجيل الدخول تاني: ${BLOCK_STEPS}`;
  try {
    if ((await page.getByRole('heading', { name: BLOCK_HEADINGS.restricted }).count()) > 0) return `لينكدإن بيقول إن الحساب عليه قيود (restricted): ${BLOCK_STEPS}`;
    if ((await page.getByRole('heading', { name: BLOCK_HEADINGS.check }).count()) > 0) return `لينكدإن طلب security check (يتأكد إن ده انت): ${BLOCK_STEPS}`;
    const shown = (selector: string) => page.locator(selector).filter({ visible: true }).count();
    if ((await shown(VISITOR_LINKS.signIn)) > 0 && (await shown(VISITOR_LINKS.join)) > 0) {
      return `لينكدإن طلب تسجيل الدخول تاني (الصفحة ظاهرة زي ما الزائر بيشوفها، بـ Sign in وJoin now): ${BLOCK_STEPS}`;
    }
  } catch {
    // The page moved on while it was read: what it moved to is read next time.
  }
  return null;
}

/**
 * The LinkedIn company page's publisher (PUB-04, ADR-040, ADR-041, ADR-042), through the program's browser at the
 * post's time:
 * 1. opens the page's admin posts, where the composer posts as the page; a sign-in page, a security check or a
 *    restriction notice, then or at any step before Post, is PlatformBlocked: all LinkedIn work stops (ENG-04);
 * 2. opens the composer and adds the image through the media button, gives it the post's alt text when it can
 *    (CNT-14: never in the way, a failure is only logged), then Next;
 * 3. puts the caption in after the image, and checks it reads back the same and the image is still there;
 * 4. asks the kill switch, then clicks Post and waits for the composer to close;
 * 5. reads the post's link from the "View post" notice, or the page's newest post.
 * Nothing is public before Post, so a failure in steps 1 to 3 is NothingPublished; after it, MayHavePublished. Each
 * failure leaves a screenshot. Never retried (ADR-016), but when the admin posts page did not load at all
 * (PageDidNotOpen: tried once more, PUB-10, ADR-067).
 */
export function createLinkedInPublisher({ browser, pageId, screenshotDir, pause = humanPause, now = () => new Date(), log, ...options }: LinkedInPublisherOptions): Publisher {
  const waits = { ...LINKEDIN_WAITS, ...options.waits };
  const adminPosts = `${LINKEDIN_SITE}/company/${pageId}/admin/page-posts/published/`;

  return {
    browser: true,
    held: () => browser.shown(),
    async publish({ post, target }, stillGo) {
      const caption = post.captions.linkedin ?? '';
      checkCaptionFits('linkedin', caption, true);
      checkImage(post.image, 'لينكدإن');

      return browser.use(async (context) => {
        const page = await pageOf(context);
        const shot = () => screenshot(page, screenshotDir, `linkedin-${target.id}`, now());
        // LinkedIn may send to its login page at once or a moment after the page loads.
        const onAdmin = () => new URL(page.url()).pathname.startsWith(`/company/${pageId}/admin`);
        const composer = page.getByRole('dialog', { name: LINKEDIN_UI.composer });
        const postButton = composer.getByRole('button', { name: LINKEDIN_UI.post, exact: true });

        try {
          try {
            await page.goto(adminPosts, { waitUntil: 'domcontentloaded', timeout: waits.step });
          } catch (err) {
            throw new PageDidNotOpen(`ما اتنشرش على لينكدإن: صفحة البوستات مافتحتش: ${err instanceof Error ? err.message : String(err)}`);
          }
          // A sign-in page or a security check stops all LinkedIn work, not only this post (ENG-04, ADR-083).
          const block = await linkedInBlock(page);
          if (block) throw new PlatformBlocked('linkedin', block);
          if (!onAdmin()) throw new NothingPublished(LOGIN_NOTE);
          const lang = (await page.locator('html').getAttribute('lang')) ?? '';
          if (!/^en/i.test(lang)) throw new NothingPublished(`لغة لينكدإن في الحساب ده "${lang}"، والبرنامج بيقرا الصفحة بالإنجليزي: خليها English من Settings ← Account preferences ← Language`);

          await pause();
          await page.getByRole('button', { name: LINKEDIN_UI.startPost, exact: true }).click({ timeout: waits.step });
          await composer.waitFor({ timeout: waits.step });

          // The image goes in before the caption: a link in the caption makes LinkedIn show a link preview, which
          // takes the media button's place (read on the real page, 2026-11-29). Both waits fail together.
          await pause();
          const [chooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: waits.step }),
            composer.getByRole('button', { name: LINKEDIN_UI.addMedia, exact: true }).click({ timeout: waits.step }),
          ]);
          await chooser.setFiles(post.image);
          if (post.altText) {
            const failed = await addAltText(page, post.altText, waits.alt);
            if (failed) log?.error(`Post ${post.id} on LinkedIn: its image went without its alt text (${failed})`);
          }
          await pause();
          await page.getByRole('button', { name: LINKEDIN_UI.next, exact: true }).click({ timeout: waits.step });
          const preview = composer.getByRole('img', { name: LINKEDIN_UI.preview });
          await preview.waitFor({ timeout: waits.step });

          await pause();
          const editor = composer.getByRole('textbox', { name: LINKEDIN_UI.editor });
          await editor.click({ timeout: waits.step });
          await page.keyboard.insertText(caption);
          // Quill turns the lines into paragraphs: compared without the spaces and line breaks.
          const written = await editor.innerText();
          if (squeeze(written) !== squeeze(caption)) throw new Error('الكابشن اللي اتكتب في لينكدإن مش زي الكابشن المعتمد');
          if (!(await preview.isVisible())) throw new Error('الصورة اتشالت من البوست بعد الكابشن');
          await pause();
          await waitEnabled(postButton, waits.step, 'Post');
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          if (err instanceof PageDidNotOpen) throw new PageDidNotOpen(why, await shot());
          // LinkedIn may show it a moment after the page loaded, in the middle of a step.
          const block = err instanceof PlatformBlocked ? why : await linkedInBlock(page);
          if (block) throw new PlatformBlocked('linkedin', block, await shot());
          const message = err instanceof NothingPublished ? why : !onAdmin() ? LOGIN_NOTE : `ما اتنشرش على لينكدإن: ${why}`;
          throw new NothingPublished(message, await shot());
        }

        await publishClick(postButton, stillGo, { what: 'Post', site: 'لينكدإن', timeout: waits.step, shot });
        // The click landed: from here, a failure may have published it (ADR-016).
        try {
          await composer.waitFor({ state: 'hidden', timeout: waits.posted });
        } catch (err) {
          throw new MayHavePublished(`لينكدإن ماأكدش النشر بعد زرار Post: ${err instanceof Error ? err.message : String(err)}`, await shot());
        }
        return postLink(page, adminPosts, caption, waits.link);
      });
    },
  };
}

/**
 * Gives the image in LinkedIn's image editor its alt text (CNT-14, ADR-053, FIX-14): its button, its field, then the
 * panel's Add. Gives back why it could not, after leaving the panel if it is open, or null when it was set.
 */
async function addAltText(page: Page, altText: string, timeout: number): Promise<string | null> {
  const editor = page.getByRole('dialog', { name: LINKEDIN_UI.imageEditor, exact: true });
  const panel = editor.getByRole('heading', { name: LINKEDIN_UI.altPanel, exact: true });
  try {
    await editor.getByRole('button', { name: LINKEDIN_UI.altText, exact: true }).click({ timeout });
    const field = editor.getByRole('textbox', { name: LINKEDIN_UI.altField });
    await field.fill(altText, { timeout });
    // The editor's own Add is hidden while the panel is open: the one shown is the panel's.
    await editor.getByRole('button', { name: LINKEDIN_UI.altSave, exact: true }).click({ timeout });
    await field.waitFor({ state: 'hidden', timeout });
    return null;
  } catch (err) {
    const why = err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
    // Leaves the panel, whatever its field is named, so Next can be reached (RV59-01). Its Back is looked for only
    // beside its heading: should the panel close meanwhile, none is found, never the editor's own Back, which would
    // drop the image (RV76-01).
    if (await panel.isVisible().catch(() => false)) {
      await panel.locator('xpath=..').getByRole('button', { name: LINKEDIN_UI.altCancel, exact: true }).click({ timeout }).catch(() => undefined);
    }
    return why;
  }
}

/**
 * The post's link (ADR-042): from the "View post" notice LinkedIn shows, else the newest post on the page's admin
 * posts that starts like the caption. It is out already, so when neither can be read the admin posts page stands in.
 */
async function postLink(page: Page, adminPosts: string, caption: string, timeout: number): Promise<string> {
  const toUpdate = (href: string) => {
    const url = new URL(href, LINKEDIN_SITE);
    return `${LINKEDIN_SITE}${url.pathname}`;
  };
  try {
    // The notice's own link, not any post link the page lists (RV37-02).
    const notice = page.getByRole('link', { name: LINKEDIN_UI.viewPost }).and(page.locator('a[href*="/feed/update/urn:li:"]')).first();
    await notice.waitFor({ state: 'attached', timeout });
    const href = await notice.getAttribute('href');
    if (href) return toUpdate(href);
  } catch {
    // Read below.
  }
  try {
    await page.goto(adminPosts, { waitUntil: 'domcontentloaded', timeout });
    const start = caption.split('\n').find((line) => line.trim())?.trim().slice(0, 30) ?? '';
    const newest = page.locator('[data-urn^="urn:li:activity:"]', { hasText: start }).first();
    await newest.waitFor({ state: 'attached', timeout });
    const urn = await newest.getAttribute('data-urn');
    if (urn) return `${LINKEDIN_SITE}/feed/update/${urn}/`;
  } catch {
    // The stand-in below.
  }
  return adminPosts;
}
