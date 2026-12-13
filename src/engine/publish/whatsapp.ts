import path from 'node:path';
import type { Locator, Page } from 'playwright';
import { type Browser, checkImage, humanPause, pageOf, publishClick, screenshot, squeeze, waitEnabled } from './browser.ts';
import type { Logger } from '../logger.ts';
import { checkCaptionFits, MayHavePublished, NothingPublished, PageDidNotOpen, type Publisher } from './publisher.ts';

export const WHATSAPP_SITE = 'https://web.whatsapp.com/';

/**
 * What the publisher looks for on the page, by role and accessible name, read from WhatsApp Web in English on
 * 2026-11-29 (ADR-043). When WhatsApp changes its page, this is the one place to change.
 */
export const WHATSAPP_UI = {
  channels: 'Channels',
  channelList: 'Channel list',
  channelInfo: (channel: string) => `Channel info ${channel}`,
  /**
   * The admin's message box, in the open channel's pane, by the start of its name: WhatsApp kept a renamed channel's
   * old name after it ("Type a message to Test Chanel", read on 2026-12-13, FIX-21, ADR-090)
   */
  composer: /^Type a message to /,
  attach: 'Attach',
  photos: 'Photos & videos',
  caption: 'Add a caption',
  photo: (file: string) => `Open photo, ${file}`,
  send: 'Send 1 selected',
  /** The status icon of an update WhatsApp took; before it, "wds-ic-status-pending" */
  delivered: 'wds-ic-delivered',
  /** The open channel's pane, and the attribute that holds each update's id there */
  pane: '#main',
  updateId: 'data-id',
  /** The QR code page a browser that is not linked shows */
  login: /Scan this QR code|Log in to WhatsApp|Log into WhatsApp|Steps to log in/i,
} as const;

/** How long each step may take, in ms */
export const WHATSAPP_WAITS = {
  /** WhatsApp Web loading the chats; once more after a reload (FIX-11) */
  load: 60_000,
  /** A pane, the menu, the photo preview */
  step: 30_000,
  /** The update showing in the channel after Send */
  sent: 60_000,
};

export interface WhatsAppPublisherOptions {
  /** The program's browser, linked to WhatsApp by its QR code, with an account that is an admin of the channel (ADR-040) */
  browser: Browser;
  /** The channel's name, exactly as WhatsApp shows it */
  channel: string;
  /** Where the screenshots of a failure go, `<DATA_DIR>/screenshots` */
  screenshotDir: string;
  /** The pause between steps, as a person takes; 2 to 6 seconds by default (the tests give none) */
  pause?: () => Promise<void>;
  waits?: Partial<typeof WHATSAPP_WAITS>;
  now?: () => Date;
  /** Where how long WhatsApp Web took to load, and its reload, are written (FIX-11) */
  log?: Pick<Logger, 'info' | 'warn'>;
}

/** Said when WhatsApp Web shows its QR code instead of the chats; the board's browser page first (PUB-11) */
export const LOGIN_NOTE = 'واتساب ويب طلب ربط الجهاز (QR code): من البورد افتح "متصفح البرنامج" ← واتساب وامسح الكود من الموبايل (أو وقّف البرنامج وشغّل npm run browser:login -- whatsapp)، وبعدها اديله ميعاد جديد';

/**
 * The WhatsApp channel's publisher (PUB-05, ADR-040, ADR-042, ADR-043), through the program's browser at the post's
 * time:
 * 1. opens WhatsApp Web, reloaded once if it is still loading (FIX-11, ADR-055), then the channel from the channel
 *    list; a QR code means the link to the phone ran out;
 * 2. attaches the image through Attach, Photos & videos;
 * 3. types the caption line by line in the preview (Shift+Enter between lines: Enter sends), and checks it reads back
 *    the same and the image is still there;
 * 4. asks the kill switch, then clicks Send and waits until the update shows in the channel as delivered.
 * Nothing is public before Send, so a failure in steps 1 to 3 is NothingPublished; after it, MayHavePublished. Each
 * failure leaves a screenshot. Never retried (ADR-016), but when WhatsApp Web did not load at all, its reload
 * included (PageDidNotOpen: tried once more, PUB-10, ADR-067). WhatsApp Web shows no link to an update (only a copy button,
 * which would overwrite the admin's clipboard), so WhatsApp Web's address stands in for it.
 */
export function createWhatsAppPublisher({ browser, channel, screenshotDir, pause = humanPause, now = () => new Date(), log, ...options }: WhatsAppPublisherOptions): Publisher {
  const waits = { ...WHATSAPP_WAITS, ...options.waits };

  return {
    browser: true,
    held: () => browser.shown(),
    async publish({ post, target }, stillGo) {
      const caption = (post.captions.whatsapp ?? '').replace(/\r\n?/g, '\n');
      checkCaptionFits('whatsapp', caption, true);
      // The update is known by the caption's letters and digits: without any, any new update would pass for it (RV75-01).
      if (!captionPlain(caption)) throw new NothingPublished('كابشن واتساب مافيهوش ولا حرف ولا رقم، فالبرنامج مش هيقدر يتأكد إن الرسالة نزلت: اكتب له كابشن من البورد');
      checkImage(post.image, 'واتساب');

      return browser.use(async (context) => {
        const page = await pageOf(context);
        const shot = () => screenshot(page, screenshotDir, `whatsapp-${target.id}`, now());
        const linkGone = () => page.getByText(WHATSAPP_UI.login).first().isVisible().catch(() => false);
        const sendButton = page.getByRole('button', { name: WHATSAPP_UI.send, exact: true });
        // The updates the channel had before Send, read again once Send is ready (RV39-02).
        const known = new Set<string>();
        const remember = async () => {
          for (const id of await updateIds(page)) known.add(id);
        };

        try {
          const channels = page.getByRole('button', { name: WHATSAPP_UI.channels, exact: true });
          const loaded = channels.or(page.getByText(WHATSAPP_UI.login)).first();
          const started = Date.now();
          const notOpen = (err: unknown) => new PageDidNotOpen(`ما اتنشرش على واتساب: واتساب ويب مافتحش: ${err instanceof Error ? err.message : String(err)}`);
          const lang = async () => (await page.locator('html').getAttribute('lang', { timeout: waits.step }).catch(() => null)) ?? '';
          const notEnglish = (got: string) => new NothingPublished(`لغة واتساب ويب "${got}"، والبرنامج بيقرا الصفحة بالإنجليزي: خلّي لغة واتساب ويب English من Settings ← General ← Language`);
          try {
            await page.goto(WHATSAPP_SITE, { waitUntil: 'domcontentloaded', timeout: waits.step });
          } catch (err) {
            throw notOpen(err);
          }
          // WhatsApp Web can stay on its loading page. Nothing is sent before Send, so it is reloaded once (FIX-11, ADR-055).
          try {
            await loaded.waitFor({ timeout: waits.load });
          } catch {
            // A page in another language opened, but its English names never show: that is no page that did not open,
            // and no reload or retry helps it (RV84-01).
            const got = await lang();
            if (got && !/^en/i.test(got)) throw notEnglish(got);
            log?.warn(`Post ${post.id} on WhatsApp: WhatsApp Web had not loaded in ${secondsSince(started)} s; reloading it once`);
            try {
              await page.reload({ waitUntil: 'domcontentloaded', timeout: waits.step });
            } catch (err) {
              throw notOpen(err);
            }
            try {
              await loaded.waitFor({ timeout: waits.load });
            } catch {
              throw new PageDidNotOpen(`واتساب ويب فضل بيحمّل ${secondsSince(started)} ثانية ومافتحش، حتى بعد reload مرة`);
            }
          }
          log?.info(`Post ${post.id} on WhatsApp: WhatsApp Web loaded in ${secondsSince(started)} s`);
          if (await linkGone()) throw new NothingPublished(LOGIN_NOTE);
          const got = await lang();
          if (!/^en/i.test(got)) throw notEnglish(got);

          await pause();
          await channels.click({ timeout: waits.step });
          const listed = page.getByRole('navigation', { name: WHATSAPP_UI.channelList }).getByText(channel, { exact: true }).first();
          try {
            await listed.click({ timeout: waits.step });
            await page.getByRole('button', { name: WHATSAPP_UI.channelInfo(channel), exact: true }).waitFor({ timeout: waits.step });
          } catch {
            throw new NothingPublished(`القناة "${channel}" مش موجودة في قنوات الحساب ده: اتأكد إن WHATSAPP_CHANNEL مكتوب زي اسمها في واتساب بالظبط`);
          }
          // Only an admin of the channel has the message box; it may show a moment after the header (RV38-04).
          try {
            await page.locator(WHATSAPP_UI.pane).getByRole('textbox', { name: WHATSAPP_UI.composer }).first().waitFor({ timeout: waits.step });
          } catch {
            throw new NothingPublished(`مالقيتش خانة الكتابة في القناة "${channel}": غالباً الحساب ده مش أدمن عليها، أو واتساب غيّر شكل الصفحة (شوف الصورة)`);
          }
          await remember();

          await pause();
          await page.getByRole('button', { name: WHATSAPP_UI.attach, exact: true }).click({ timeout: waits.step });
          const [chooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: waits.step }),
            page.getByRole('menuitem', { name: WHATSAPP_UI.photos, exact: true }).click({ timeout: waits.step }),
          ]);
          await chooser.setFiles(post.image);
          const photo = page.getByRole('tab', { name: WHATSAPP_UI.photo(path.basename(post.image)) });
          await photo.waitFor({ timeout: waits.step });

          await pause();
          const box = page.getByRole('textbox', { name: WHATSAPP_UI.caption, exact: true });
          await box.click({ timeout: waits.step });
          // Enter sends: lines are split with Shift+Enter, and no text is typed that could hold a line break.
          const lines = caption.split('\n');
          for (const [i, line] of lines.entries()) {
            if (line) await page.keyboard.insertText(line);
            if (i < lines.length - 1) await page.keyboard.press('Shift+Enter');
          }
          // The editor turns the lines into paragraphs: compared without the spaces and line breaks.
          if (squeeze(await box.innerText()) !== squeeze(caption)) throw new Error('الكابشن اللي اتكتب في واتساب مش زي الكابشن المعتمد');
          if (!(await photo.isVisible())) throw new Error('الصورة اتشالت من الرسالة بعد الكابشن');
          await pause();
          await waitEnabled(sendButton, waits.step, 'Send');
        } catch (err) {
          const why = err instanceof Error ? err.message : String(err);
          if (err instanceof PageDidNotOpen) throw new PageDidNotOpen(why, await shot());
          const message = err instanceof NothingPublished ? why : (await linkGone()) ? LOGIN_NOTE : `ما اتنشرش على واتساب: ${why}`;
          throw new NothingPublished(message, await shot());
        }

        await publishClick(sendButton, stillGo, { what: 'Send', site: 'واتساب', timeout: waits.step, shot, ready: remember });
        // The click landed: from here, a failure may have published it (ADR-016).
        try {
          const until = Date.now() + waits.sent;
          await sendButton.waitFor({ state: 'hidden', timeout: waits.sent });
          const update = await newUpdate(page, known, caption, until);
          await update.getByRole('img', { name: WHATSAPP_UI.delivered, exact: true }).waitFor({ state: 'attached', timeout: Math.max(until - Date.now(), 1) });
        } catch (err) {
          throw new MayHavePublished(`واتساب ماأكدش النشر بعد زرار Send: ${err instanceof Error ? err.message : String(err)}`, await shot());
        }
        return WHATSAPP_SITE;
      });
    },
  };
}

/** Whole seconds since a time in ms */
const secondsSince = (start: number) => Math.round((Date.now() - start) / 1000);

/**
 * A text as compared with an update: its letters and digits only. WhatsApp shows emoji as images, turns a line that
 * starts with "\u2022 ", "- " or "1. " into a list item whose mark is not in its text (read from the real channel on
 * 2026-12-06, FIX-13), and *bold* or _italic_ marks into formatting.
 */
const plain = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '');

/**
 * The caption as WhatsApp shows it, compared: without a numbered list's "1. " at the start of a line. Only the caption
 * loses it: on the page that number is the list's mark, and a number the text itself holds stays (RV75-02).
 */
const captionPlain = (caption: string) => plain(caption.replace(/^[ \t]*\d+\.[ \t]+/gm, ''));

/** The ids of the open channel's updates, oldest first */
function updateIds(page: Page): Promise<string[]> {
  return page.locator(`${WHATSAPP_UI.pane} [${WHATSAPP_UI.updateId}]`).evaluateAll((all, name) => all.map((el) => el.getAttribute(name) ?? ''), WHATSAPP_UI.updateId);
}

/**
 * The update this Send made (RV38-01): the channel's newest, with an id it did not have before Send, that reads like
 * the caption (ADR-066). An older update that loads above it, or one sent before, is never taken for it. The publisher
 * waits on it until WhatsApp marks it delivered: before that it is still uploading, and closing the browser would leave
 * it pending, as the first real run did (2026-11-29).
 */
async function newUpdate(page: Page, known: Set<string>, caption: string, until: number): Promise<Locator> {
  const start = captionPlain(caption).slice(0, 60);
  for (;;) {
    const id = (await updateIds(page)).at(-1);
    if (id && !known.has(id) && /^[\w.@:-]+$/.test(id)) {
      const update = page.locator(WHATSAPP_UI.pane).getByRole('row').filter({ has: page.locator(`[${WHATSAPP_UI.updateId}="${id}"]`) }).last();
      if (plain(await update.innerText({ timeout: 1_000 }).catch(() => '')).includes(start)) return update;
    }
    if (Date.now() > until) throw new Error('الرسالة الجديدة ماظهرتش في القناة');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
