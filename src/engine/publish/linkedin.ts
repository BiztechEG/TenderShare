import { accessSync, constants, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from 'playwright';
import type { Browser } from './browser.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished, type Publisher } from './publisher.ts';

/** LinkedIn's limit on a post's text */
export const LINKEDIN_CAPTION_LIMIT = 3000;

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
} as const;

/**
 * How long the Post click may wait once the kill switch said go (RV37-01): a click that cannot land at once is dropped,
 * never left waiting to land after the switch went on
 */
export const POST_CLICK_MS = 1_000;

/** How long each step may take, in ms */
export const LINKEDIN_WAITS = {
  /** A page, the composer, the image editor */
  step: 30_000,
  /** The composer closing after Post: LinkedIn's sign that it took the post */
  posted: 60_000,
  /** The "View post" link after it */
  link: 15_000,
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
}

/** Said when LinkedIn shows its login page instead of the page's admin */
export const LOGIN_NOTE = 'لينكدإن طلب تسجيل الدخول (أو الحساب مش أدمن على الصفحة): وقّف البرنامج، شغّل npm run browser:login -- linkedin وادخل، وبعدها اديله ميعاد جديد';

const humanPause = () => new Promise<void>((resolve) => setTimeout(resolve, 2_000 + Math.random() * 4_000));

/**
 * The LinkedIn company page's publisher (PUB-04, ADR-040, ADR-041, ADR-042), through the program's browser at the
 * post's time:
 * 1. opens the page's admin posts, where the composer posts as the page; a login page means the session ran out;
 * 2. opens the composer and adds the image through the media button, then Next;
 * 3. puts the caption in after the image, and checks it reads back the same and the image is still there;
 * 4. asks the kill switch, then clicks Post and waits for the composer to close;
 * 5. reads the post's link from the "View post" notice, or the page's newest post.
 * Nothing is public before Post, so a failure in steps 1 to 3 is NothingPublished; after it, MayHavePublished. Each
 * failure leaves a screenshot. Never retried (ADR-016).
 */
export function createLinkedInPublisher({ browser, pageId, screenshotDir, pause = humanPause, now = () => new Date(), ...options }: LinkedInPublisherOptions): Publisher {
  const waits = { ...LINKEDIN_WAITS, ...options.waits };
  const adminPosts = `${LINKEDIN_SITE}/company/${pageId}/admin/page-posts/published/`;

  return {
    browser: true,
    async publish({ post, target }, stillGo) {
      const caption = post.captions.linkedin ?? '';
      if (caption.length > LINKEDIN_CAPTION_LIMIT) throw new NothingPublished(`الكابشن ${caption.length} حرف، ولينكدإن بياخد ${LINKEDIN_CAPTION_LIMIT} بس: قصّره`);
      if (!post.image) throw new NothingPublished('لينكدإن محتاج صورة، والبوست ده من غير صورة');
      try {
        accessSync(post.image, constants.R_OK);
      } catch {
        throw new NothingPublished(`صورة البوست مش موجودة أو مش بتتقري: ${post.image}`);
      }

      return browser.use(async (context) => {
        let page: Page;
        try {
          page = context.pages()[0] ?? (await context.newPage());
        } catch (err) {
          throw new NothingPublished(`متصفح البرنامج مافتحش صفحة: ${err instanceof Error ? err.message : String(err)}`);
        }
        const shot = async (): Promise<string | undefined> => {
          try {
            mkdirSync(screenshotDir, { recursive: true });
            const file = path.join(screenshotDir, `linkedin-${target.id}-${now().toISOString().replace(/[:.]/g, '-')}.png`);
            await page.screenshot({ path: file });
            return file;
          } catch {
            return undefined;
          }
        };
        // LinkedIn may send to its login page at once or a moment after the page loads.
        const onAdmin = () => new URL(page.url()).pathname.startsWith(`/company/${pageId}/admin`);
        const composer = page.getByRole('dialog', { name: LINKEDIN_UI.composer });
        const postButton = composer.getByRole('button', { name: LINKEDIN_UI.post, exact: true });

        try {
          await page.goto(adminPosts, { waitUntil: 'domcontentloaded', timeout: waits.step });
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
          await enabled(postButton, waits.step);
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          const message = err instanceof NothingPublished ? why : !onAdmin() ? LOGIN_NOTE : `ما اتنشرش على لينكدإن: ${why}`;
          throw new NothingPublished(message, await shot());
        }

        // The kill switch may have gone on while the post was got ready (RV32-01). A database error here sent nothing.
        let go: boolean;
        try {
          go = stillGo ? stillGo() : true;
        } catch (err) {
          throw new NothingPublished(`ماقدرتش أتأكد من مفتاح الإيقاف قبل النشر: ${err instanceof Error ? err.message : String(err)}`, await shot());
        }
        if (!go) throw new KillSwitchOn();

        // A click Playwright gave up on before it could land (covered, disabled meanwhile) sent nothing (RV37-01).
        try {
          await postButton.click({ timeout: POST_CLICK_MS });
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          if (err instanceof Error && err.name === 'TimeoutError') throw new NothingPublished(`زرار Post ماكانش جاهز للضغط بعد مفتاح الإيقاف، فماتضغطش: ${why}`, await shot());
          throw new MayHavePublished(`لينكدإن ماأكدش النشر بعد زرار Post: ${why}`, await shot());
        }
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

const squeeze = (text: string) => text.replace(/\s+/g, '');

/** Waits for a button LinkedIn enables once the post is ready */
async function enabled(button: Locator, timeout: number): Promise<void> {
  const until = Date.now() + timeout;
  while (!(await button.isEnabled({ timeout }))) {
    if (Date.now() > until) throw new Error('زرار Post فضل مقفول');
    await new Promise((resolve) => setTimeout(resolve, 250));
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
