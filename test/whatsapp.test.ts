import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Browser as Chromium, type BrowserContext, chromium, type Route } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Claimed, createPosts } from '../src/engine/posts/posts.ts';
import { createBrowser } from '../src/engine/publish/browser.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished, PageDidNotOpen } from '../src/engine/publish/publisher.ts';
import { CAPTION_LIMITS } from '../src/engine/caption-limits.ts';
import { createWhatsAppPublisher, WHATSAPP_SITE } from '../src/engine/publish/whatsapp.ts';
import { postsDb, ready, TEST_KINDS, withCaptions } from './fixtures/posts.ts';

const CHANNEL = 'Test Chanel';
// Starts with an emoji like the real captions: WhatsApp shows each emoji of an update as an image.
const CAPTION = '⚡ مناقصة | حاسبات\nمناقصة من وزارة الصحة لتوريد أجهزة كمبيوتر.\n\n📅 متاحة لحد: 10 ديسمبر 2026\nhttps://www.tenderegypt.com/ar/tenders/501\n#مناقصات #مصر';
// Post 24's (2026-12-06, FIX-13): its first bullet is within the first 60 characters, and WhatsApp drops the bullets.
const ARCHIVE_CAPTION = '📋 244 فرصة جديدة النهارده\n📅 الأحد 6 ديسمبر 2026\nأكتر القطاعات:\n• استغلال وإدارة منشآت: 90\n• القطاع الطبي والعلمي: 26\n• مزادات وقيد موردين: 26\n• و27 قطاع تاني\nالقائمة كاملة متاحة دلوقتي على موقعنا 👇\nhttps://tenderegypt.com/archive/2026-12-06?s=whatsapp\n💬 واتساب: wa.me/201211117218\n#مناقصات_مصر #أرشيف_المناقصات #مناقصات';

let chromiumBrowser: Chromium;
beforeAll(async () => {
  chromiumBrowser = await chromium.launch();
});
afterAll(async () => {
  await chromiumBrowser.close();
});

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-whatsapp-'));
  dirs.push(dir);
  return dir;
}

interface Site {
  /** The approved caption, for the updates the page shows with it; CAPTION by default */
  caption?: string;
  /** The page's language; `en` by default */
  lang?: string;
  /** WhatsApp Web shows its QR code, as when the link to the phone ran out */
  loggedOut?: boolean;
  /** The account follows the channel but is not its admin: no message box */
  notAdmin?: boolean;
  /** Send leaves the preview open, as when WhatsApp refuses */
  sendFails?: boolean;
  /** Send closes the preview but no update shows in the channel (RV75-03) */
  noUpdate?: boolean;
  /** The sent update stays pending: WhatsApp never says it is delivered */
  stuck?: boolean;
  /** The channel has an earlier update with the same caption */
  earlier?: boolean;
  /** Once Send is clicked, an older delivered update with the same caption loads above the new one (RV38-01) */
  historyLoads?: boolean;
  /** Something covers Send once the caption is in, gone 1.5 seconds later (RV38-02) */
  sendCovered?: boolean;
  /** Send is handled for 1.5 seconds after the click landed (RV38-03) */
  sendSlow?: boolean;
  /** The message box shows half a second after the channel's header (RV38-04) */
  composerLate?: boolean;
  /** An update with the same caption, already delivered, arrives while the caption is typed (RV39-02) */
  arrivesWhileTyping?: boolean;
  /** The caption box adds a character of its own (RV38-05) */
  captionMangled?: boolean;
  /** The photo leaves the preview once the caption is typed (RV38-05) */
  photoDrops?: boolean;
  /** How many loads of the page stay on its loading page, as on 2026-12-04 (FIX-11) */
  loadsStuck?: number;
  /** How many requests for the page fail, as on 2026-12-09 with the network back but slow (PUB-10) */
  pageFails?: number;
  /** The channel's name in the list and its header; CHANNEL by default */
  channel?: string;
  /** The channel name the message box's label carries: after a rename WhatsApp kept the old one (FIX-21) */
  composerName?: string;
  /** A message box with the same start of name outside the channel's pane, as a chat's could be (FIX-21) */
  strayComposer?: boolean;
  /** The message box's whole name, when WhatsApp renamed the box itself (RV106-01); "Type a message to <name>" by default */
  composerLabel?: string;
}

/**
 * A stand-in for WhatsApp Web, with the roles and names the publisher looks for (read from the real page on
 * 2026-11-29): the chats load a moment after the page; Channels shows the channel list; a channel shows its info
 * button and, for an admin, the message box and Attach; Photos & videos opens a file chooser, then the preview with
 * its caption box and Send. Enter in the caption box sends, as on the real page. What was sent is recorded.
 */
function fakeWhatsApp(site: Site = {}) {
  const sent: { text: string; file: string; byEnter: boolean }[] = [];
  let opens = 0;
  let loads = 0;
  let failed = 0;
  let uncovered = false;
  const flag = (on: boolean | undefined) => (on ? 'true' : 'false');
  const html = (load: number) => `<!doctype html><html lang="${site.lang ?? 'en'}"><body><div id="app">Loading your chats</div>
<script>
const app = document.getElementById('app');
const channel = ${JSON.stringify(site.channel ?? CHANNEL)};
const composerLabel = ${JSON.stringify(site.composerLabel ?? `Type a message to ${site.composerName ?? site.channel ?? CHANNEL}`)};
const caption = ${JSON.stringify(site.caption ?? CAPTION)};
// The same text, for the preview, where \`caption\` is the caption box.
const approved = caption;
// An update as WhatsApp shows it: a row, its message with an id, the emoji as images, its status icon. Lines that
// start with "• " are a list whose bullets are not in the text (read from the real channel on 2026-12-06, FIX-13).
function update(text, id, icon) {
  const row = document.createElement('div'); row.setAttribute('role', 'row');
  const message = document.createElement('div'); message.setAttribute('data-id', id);
  const words = (into, line) => {
    for (const part of line.split(/(\\p{Extended_Pictographic})/u)) {
      if (/\\p{Extended_Pictographic}/u.test(part)) into.append(Object.assign(document.createElement('img'), { alt: part }));
      else into.append(document.createTextNode(part));
    }
  };
  let list = null;
  for (const line of text.split('\\n')) {
    if (line.startsWith('• ')) {
      if (!list) { list = document.createElement('ul'); list.setAttribute('dir', 'ltr'); message.append(list); }
      const item = document.createElement('li'); item.setAttribute('dir', 'auto');
      words(item, line.slice(2));
      list.append(item);
    } else {
      list = null;
      words(message, line);
      message.append(document.createElement('br'));
    }
  }
  const status = document.createElement('span'); status.setAttribute('role', 'img'); status.setAttribute('aria-label', icon);
  message.append(status);
  row.append(message);
  return row;
}
if (${flag(site.loggedOut)}) {
  app.innerHTML = '<h1>Steps to log in</h1><canvas aria-label="Scan this QR code to link a device!"></canvas>';
} else if (${load} <= ${site.loadsStuck ?? 0}) {
  // Stays on its loading page.
} else setTimeout(() => {
  app.innerHTML = '<button id="channels">Channels</button><div id="side"></div><div id="main"></div>';
  document.getElementById('channels').onclick = () => {
    document.getElementById('side').innerHTML = '<nav aria-label="Channel list">'
      + '<div role="button" id="other"><span>' + channel + ' 2</span></div>'
      + '<div role="button" id="mine"><span>' + channel + '</span></div></nav>';
    document.getElementById('mine').onclick = openChannel;
  };
}, 300);

function openChannel() {
  const main = document.getElementById('main');
  main.innerHTML = '<header><button aria-label="Channel info ' + channel + '">' + channel + '</button></header>'
    + '<div id="updates"></div>';
  const updates = document.getElementById('updates');
  updates.append(update('بوست قديم', 'old-1', 'wds-ic-delivered'));
  if (${flag(site.earlier)}) updates.append(update(caption, 'old-2', 'wds-ic-delivered'));
  if (${flag(site.strayComposer)}) document.getElementById('side').insertAdjacentHTML('beforeend', '<div role="textbox" contenteditable="true" aria-label="Type a message to Someone"></div>');
  if (${flag(site.notAdmin)}) return;
  const tools = () => {
    main.insertAdjacentHTML('beforeend', '<div role="textbox" contenteditable="true" aria-label="' + composerLabel + '"></div><button aria-label="Attach">+</button>');
    main.querySelector('[aria-label="Attach"]').onclick = attach;
  };
  if (${flag(site.composerLate)}) setTimeout(tools, 500); else tools();
}

function attach() {
    const menu = document.createElement('div'); menu.setAttribute('role', 'menu');
    menu.innerHTML = '<div role="menuitem">Photos &amp; videos</div><div role="menuitem">Poll</div>';
    document.body.append(menu);
    menu.firstChild.onclick = () => {
      menu.remove();
      const input = document.createElement('input'); input.type = 'file';
      input.onchange = () => preview(input.files[0].name);
      input.click();
    };
}

function preview(file) {
  const p = document.createElement('div'); p.id = 'preview';
  p.innerHTML = '<div role="tab" aria-label="Open photo, ' + file + ', item 1 of 1"><img alt="Preview"></div>'
    + '<div role="textbox" contenteditable="true" aria-label="Add a caption" id="caption"></div>'
    + '<button aria-label="Send 1 selected" id="send">Send</button>';
  document.body.append(p);
  const caption = document.getElementById('caption');
  caption.focus();
  caption.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(file, true); }
  });
  caption.addEventListener('input', () => {
    if (${flag(site.sendCovered)} && !window.covered) {
      window.covered = true;
      const cover = document.createElement('div');
      cover.style.cssText = 'position:fixed;inset:0;z-index:9;background:rgba(0,0,0,.1)';
      document.body.append(cover);
      // Told before it goes, so the test knows whether the kill switch was asked while Send was covered.
      setTimeout(async () => { await fetch('/__uncovered', { method: 'POST' }); cover.remove(); }, 1500);
    }
    if (${flag(site.arrivesWhileTyping)} && !window.arrived) { window.arrived = true; document.getElementById('updates').append(update(approved, 'other-1', 'wds-ic-delivered')); }
    if (${flag(site.captionMangled)} && !window.mangled) { window.mangled = true; caption.append('x'); }
    if (${flag(site.photoDrops)}) document.querySelector('[role="tab"]')?.remove();
  });
  document.getElementById('send').onclick = () => {
    if (${flag(site.sendSlow)}) { const end = Date.now() + 1500; while (Date.now() < end); }
    send(file, false);
  };
}

async function send(file, byEnter) {
  const text = document.getElementById('caption').innerText;
  await fetch('/__sent', { method: 'POST', body: JSON.stringify({ text, file, byEnter }) });
  if (${flag(site.sendFails)}) return;
  document.getElementById('preview').remove();
  if (${flag(site.noUpdate)}) return;
  // WhatsApp's status icon on the update: pending while it uploads, then delivered (read on 2026-11-29).
  // The update shows a moment after the preview closed; an older one may load above meanwhile.
  const row = update(text, 'new-' + Date.now(), 'wds-ic-status-pending');
  const updates = document.getElementById('updates');
  if (${flag(site.historyLoads)}) setTimeout(() => updates.prepend(update(caption, 'old-3', 'wds-ic-delivered')), 50);
  setTimeout(() => updates.append(row), 150);
  if (!${flag(site.stuck)}) setTimeout(() => row.querySelector('[role="img"][aria-label]:last-child').setAttribute('aria-label', 'wds-ic-delivered'), 350);
}
</script></body></html>`;

  const handle = async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/__sent') {
      sent.push(JSON.parse(route.request().postData() ?? '{}'));
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/__uncovered') {
      uncovered = true;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/' && failed < (site.pageFails ?? 0)) {
      failed++;
      return route.abort('timedout');
    }
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(++loads) });
    return route.fulfill({ status: 404, body: '' });
  };

  const browser = createBrowser(async (): Promise<BrowserContext> => {
    opens++;
    const context = await chromiumBrowser.newContext();
    await context.route('https://web.whatsapp.com/**', handle);
    return context;
  });
  return { browser, sent, opens: () => opens, loads: () => loads, uncovered: () => uncovered };
}

function imageFile(): string {
  const file = path.join(tempDir(), '501.png');
  writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  return file;
}

function claimed(over: Parameters<typeof ready>[0] = {}): Claimed {
  const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const id = posts.create(ready({ image: imageFile(), captions: { whatsapp: CAPTION }, targets: [{ platform: 'whatsapp', at: '2026-11-27T10:00' }], ...over }));
  const post = posts.get(id)!;
  return { post, target: post.targets[0]! };
}

function publisher(browser: ReturnType<typeof fakeWhatsApp>['browser'], channel = CHANNEL) {
  let pauses = 0;
  const made = createWhatsAppPublisher({
    browser,
    channel,
    screenshotDir: tempDir(),
    pause: async () => {
      pauses++;
    },
    waits: { load: 5_000, step: 3_000, sent: 1_500 },
    now: () => new Date('2026-11-27T10:00:30'),
  });
  return { publisher: made, pauses: () => pauses };
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (err) {
    return err as Error;
  }
  throw new Error('it did not fail');
}

const squeeze = (text: string) => text.replace(/\s+/g, '');

describe('PUB-05 the WhatsApp channel publisher', { timeout: 30_000 }, () => {
  it('sends the image with the caption to the channel by its Send button, never by Enter', async () => {
    const site = fakeWhatsApp();
    const { publisher: whatsapp, pauses } = publisher(site.browser);
    expect(whatsapp.browser).toBe(true);
    expect(await whatsapp.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
    expect(site.sent[0]!.byEnter).toBe(false);
    expect(squeeze(site.sent[0]!.text)).toBe(squeeze(CAPTION));
    // The lines stay lines.
    expect(site.sent[0]!.text.split('\n').filter((line) => line.trim())).toEqual(CAPTION.split('\n').filter((line) => line.trim()));
    expect(site.sent[0]!.file).toBe('501.png');
    // Human-like pauses between the steps (ADR-016).
    expect(pauses()).toBeGreaterThanOrEqual(4);
  });

  it('never clicks Send when the kill switch went on while the post was got ready', async () => {
    const site = fakeWhatsApp();
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => false));
    expect(err).toBeInstanceOf(KillSwitchOn);
    expect(site.sent).toEqual([]);
  });

  it('publishes nothing and says to link the phone again when WhatsApp Web shows its QR code, with a screenshot', async () => {
    const site = fakeWhatsApp({ loggedOut: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('npm run browser:login -- whatsapp');
    const shot = (err as NothingPublished).screenshot!;
    expect(path.basename(shot)).toMatch(/^whatsapp-1-2026-11-27T\d\d-00-30-000Z\.png$/);
    expect(existsSync(shot)).toBe(true);
  });

  it('publishes nothing when WhatsApp Web is not in English: its buttons are read by their English names', async () => {
    const site = fakeWhatsApp({ lang: 'ar' });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('English');
  });

  it('publishes nothing when no channel has the exact name set, even one that starts like it', async () => {
    const site = fakeWhatsApp();
    const err = await failure(publisher(site.browser, 'Test Chan').publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('WHATSAPP_CHANNEL');
    expect(site.sent).toEqual([]);
  });

  it('publishes nothing when the account is not an admin of the channel', async () => {
    const site = fakeWhatsApp({ notAdmin: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('مش أدمن');
  });

  it('says it may have published when the preview stays open after Send, with a screenshot', async () => {
    const site = fakeWhatsApp({ sendFails: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(existsSync((err as MayHavePublished).screenshot!)).toBe(true);
    expect(site.sent).toHaveLength(1);
  });

  it('waits on the update it sent, not an earlier one with the same caption, until WhatsApp says it is delivered', async () => {
    const site = fakeWhatsApp({ earlier: true, stuck: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(await publisher(fakeWhatsApp({ earlier: true }).browser).publisher.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
  });

  it('is not misled by an older delivered update with the same caption that loads while it waits (RV38-01)', async () => {
    const site = fakeWhatsApp({ historyLoads: true, stuck: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(site.sent).toHaveLength(1);
  });

  it('is not misled by an update with the same caption that arrived while the post was got ready (RV39-02)', async () => {
    const site = fakeWhatsApp({ arrivesWhileTyping: true, stuck: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(site.sent).toHaveLength(1);
  });

  it('asks the kill switch only once Send can be clicked at once, so the click never waits after it (RV37-01, RV38-02)', async () => {
    const site = fakeWhatsApp({ sendCovered: true });
    const asked: boolean[] = [];
    const stillGo = () => {
      asked.push(site.uncovered());
      return true;
    };
    expect(await publisher(site.browser).publisher.publish(claimed(), stillGo)).toBe(WHATSAPP_SITE);
    expect(asked).toEqual([true]);
    expect(site.sent).toHaveLength(1);
  });

  it('never calls a Send that is handled slowly failed: the click is waited out and the update confirmed (RV38-03)', async () => {
    const site = fakeWhatsApp({ sendSlow: true });
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
  });

  it('waits for the message box of a channel that shows it a moment after its header (RV38-04)', async () => {
    const site = fakeWhatsApp({ composerLate: true });
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
  });

  it.each([
    ['the caption reads back different', { captionMangled: true }, 'الكابشن اللي اتكتب'],
    ['the photo left the preview', { photoDrops: true }, 'الصورة اتشالت'],
  ] as const)('publishes nothing, with a screenshot, when %s (RV38-05)', async (_case, over, note) => {
    const site = fakeWhatsApp(over);
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain(note);
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.sent).toEqual([]);
  });

  it('publishes nothing, with a screenshot, when the kill switch cannot be read (RV38-05)', async () => {
    const site = fakeWhatsApp();
    const stillGo = () => {
      throw new Error('database is locked');
    };
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), stillGo));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('database is locked');
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.sent).toEqual([]);
  });

  it('refuses a caption over 1024 characters or a missing image before opening the browser', async () => {
    const site = fakeWhatsApp();
    const { publisher: whatsapp } = publisher(site.browser);
    const long = await failure(whatsapp.publish(withCaptions(claimed(), { whatsapp: 'ا'.repeat(CAPTION_LIMITS.whatsapp.characters + 1) }), () => true));
    expect(long).toBeInstanceOf(NothingPublished);
    expect(long.message).toContain('1024');
    const missing = await failure(whatsapp.publish(claimed({ image: path.join(tempDir(), 'gone.png') }), () => true));
    expect(missing).toBeInstanceOf(NothingPublished);
    expect(site.opens()).toBe(0);
  });
});

describe('FIX-11 WhatsApp Web stuck on its loading page', { timeout: 30_000 }, () => {
  function stuckPublisher(browser: ReturnType<typeof fakeWhatsApp>['browser'], lines: string[]) {
    return createWhatsAppPublisher({
      browser,
      channel: CHANNEL,
      screenshotDir: tempDir(),
      pause: async () => {},
      waits: { load: 1_000, step: 3_000, sent: 1_500 },
      now: () => new Date('2026-11-27T10:00:30'),
      log: { info: (line) => lines.push(line), warn: (line) => lines.push(line) },
    });
  }

  it('loads WhatsApp Web once when it loads in time, and logs how long it took', async () => {
    const site = fakeWhatsApp();
    const lines: string[] = [];
    expect(await stuckPublisher(site.browser, lines).publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.loads()).toBe(1);
    expect(lines).toEqual([expect.stringMatching(/^Post \d+ on WhatsApp: WhatsApp Web loaded in \d+ s$/)]);
  });

  it('reloads it once when it is still loading, then publishes, and says so in the log', async () => {
    const site = fakeWhatsApp({ loadsStuck: 1 });
    const lines: string[] = [];
    expect(await stuckPublisher(site.browser, lines).publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.loads()).toBe(2);
    expect(site.sent).toHaveLength(1);
    expect(lines[0]).toMatch(/WhatsApp Web had not loaded in \d+ s; reloading it once$/);
    expect(lines[1]).toMatch(/WhatsApp Web loaded in \d+ s$/);
  });

  it('publishes nothing, with a screenshot, when it is still loading after the reload; never a third load (PUB-10: the page did not open)', async () => {
    const site = fakeWhatsApp({ loadsStuck: 2 });
    const err = await failure(stuckPublisher(site.browser, []).publish(claimed(), () => true));
    expect(err).toBeInstanceOf(PageDidNotOpen);
    expect(err.message).toMatch(/^واتساب ويب فضل بيحمّل \d+ ثانية ومافتحش، حتى بعد reload مرة$/);
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.loads()).toBe(2);
    expect(site.sent).toEqual([]);
  });

  it("logs how long the program's browser took to open", async () => {
    const lines: string[] = [];
    const browser = createBrowser(async () => chromiumBrowser.newContext(), { info: (line) => lines.push(line) });
    expect(await browser.use(async () => 'done')).toBe('done');
    expect(lines).toEqual([expect.stringMatching(/^The program's browser opened in \d+ s$/)]);
  });

  it('still runs the work and closes the browser when that line cannot be written (RV62-01)', async () => {
    let closed = 0;
    const context = { close: async () => void closed++ } as unknown as BrowserContext;
    const browser = createBrowser(async () => context, {
      info: () => {
        throw new Error('ENOSPC: no space left on device');
      },
    });
    expect(await browser.use(async () => 'done')).toBe('done');
    expect(closed).toBe(1);
  });
});

describe('FIX-13 WhatsApp confirms an update whose caption it shows as a list', { timeout: 30_000 }, () => {
  const archive = () => withCaptions(claimed(), { whatsapp: ARCHIVE_CAPTION });

  it('confirms post 24, whose bullets WhatsApp drops, and returns its link', async () => {
    const site = fakeWhatsApp({ caption: ARCHIVE_CAPTION });
    expect(await publisher(site.browser).publisher.publish(archive(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
    expect(squeeze(site.sent[0]!.text)).toBe(squeeze(ARCHIVE_CAPTION));
  });

  it('still says it may have published when Send closes the preview but no update shows, even with an earlier delivered one with its caption (RV75-03)', async () => {
    const site = fakeWhatsApp({ caption: ARCHIVE_CAPTION, noUpdate: true, earlier: true });
    const err = await failure(publisher(site.browser).publisher.publish(archive(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(err.message).toContain('الرسالة الجديدة ماظهرتش في القناة');
    expect(site.sent).toHaveLength(1);
  });

  it('keeps a number the list line itself starts with: only a numbered list mark of the caption is left out (RV75-02)', async () => {
    const caption = '📋 فرص جديدة\n• 2026. سنة المناقصات الجديدة\n• 15. فرصة للتوريد\nhttps://tenderegypt.com/archive/2026-12-06?s=whatsapp\n#مناقصات';
    const site = fakeWhatsApp({ caption });
    expect(await publisher(site.browser).publisher.publish(withCaptions(claimed(), { whatsapp: caption }), () => true)).toBe(WHATSAPP_SITE);
  });

  it('publishes nothing, before opening the browser, when the caption has no letter or digit to know the update by (RV75-01)', async () => {
    const site = fakeWhatsApp({ caption: '📋 !!! 👇' });
    const err = await failure(publisher(site.browser).publisher.publish(withCaptions(claimed(), { whatsapp: '📋 !!! 👇' }), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('مافيهوش ولا حرف ولا رقم');
    expect(site.opens()).toBe(0);
  });

  it('never takes an older delivered update with the same caption for it (RV38-01)', async () => {
    const site = fakeWhatsApp({ caption: ARCHIVE_CAPTION, historyLoads: true, earlier: true, stuck: true });
    const err = await failure(publisher(site.browser).publisher.publish(archive(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(site.sent).toHaveLength(1);
  });
});

describe('PUB-10 WhatsApp Web that did not open (ADR-067)', { timeout: 30_000 }, () => {
  it('PUB-10: WhatsApp Web that does not load is PageDidNotOpen, with a screenshot, and nothing typed or sent', async () => {
    const site = fakeWhatsApp({ pageFails: 1 });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(PageDidNotOpen);
    expect(err.message).toMatch(/^ما اتنشرش على واتساب: واتساب ويب مافتحش: /);
    expect(existsSync((err as PageDidNotOpen).screenshot!)).toBe(true);
    expect(site.loads()).toBe(0);
    expect(site.sent).toEqual([]);
    // The next attempt finds it and sends.
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
  });

  it('PUB-10: a reload that fails is PageDidNotOpen too', async () => {
    // The first load stays on its loading page; the reload fails.
    let first = true;
    const err = await failure(
      createWhatsAppPublisher({
        browser: createBrowser(async () => {
          const context = await chromiumBrowser.newContext();
          await context.route('https://web.whatsapp.com/**', async (route) => {
            if (new URL(route.request().url()).pathname === '/' && !first) return route.abort('timedout');
            first = false;
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html lang="en"><body>Loading…</body></html>' });
          });
          return context;
        }),
        channel: CHANNEL,
        screenshotDir: tempDir(),
        pause: async () => {},
        waits: { load: 500, step: 3_000, sent: 1_500 },
      }).publish(claimed(), () => true),
    );
    expect(err).toBeInstanceOf(PageDidNotOpen);
    expect(err.message).toMatch(/^ما اتنشرش على واتساب: واتساب ويب مافتحش: /);
  });

  it('PUB-10: a page in another language whose English names never show is not PageDidNotOpen, and is not reloaded (RV84-01)', async () => {
    let loads = 0;
    const err = await failure(
      createWhatsAppPublisher({
        browser: createBrowser(async () => {
          const context = await chromiumBrowser.newContext();
          await context.route('https://web.whatsapp.com/**', async (route) => {
            if (new URL(route.request().url()).pathname === '/') loads++;
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html lang="ar"><body><button>القنوات</button></body></html>' });
          });
          return context;
        }),
        channel: CHANNEL,
        screenshotDir: tempDir(),
        pause: async () => {},
        waits: { load: 500, step: 3_000, sent: 1_500 },
      }).publish(claimed(), () => true),
    );
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err).not.toBeInstanceOf(PageDidNotOpen);
    expect(err.message).toContain('"ar"');
    expect(err.message).toContain('English');
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(loads).toBe(1);
  });

  it('PUB-10: a page that opened and then failed is not PageDidNotOpen: the QR code, an account that is not an admin', async () => {
    const qr = await failure(publisher(fakeWhatsApp({ loggedOut: true }).browser).publisher.publish(claimed(), () => true));
    expect(qr).toBeInstanceOf(NothingPublished);
    expect(qr).not.toBeInstanceOf(PageDidNotOpen);
    const notAdmin = await failure(publisher(fakeWhatsApp({ notAdmin: true }).browser).publisher.publish(claimed(), () => true));
    expect(notAdmin).toBeInstanceOf(NothingPublished);
    expect(notAdmin).not.toBeInstanceOf(PageDidNotOpen);
  });
});

describe("FIX-21 WhatsApp kept the channel's old name on the message box after a rename", { timeout: 30_000 }, () => {
  const renamed = 'مناقصات مصر | Tender Egypt';

  it('FIX-21: publishes to the renamed channel whose message box still carries its old name', async () => {
    const site = fakeWhatsApp({ channel: renamed, composerName: CHANNEL });
    expect(await publisher(site.browser, renamed).publisher.publish(claimed(), () => true)).toBe(WHATSAPP_SITE);
    expect(site.sent).toHaveLength(1);
  });

  it("FIX-21: publishes nothing when the channel's pane has no message box, even with one elsewhere on the page, and says why with a screenshot", async () => {
    const site = fakeWhatsApp({ notAdmin: true, strayComposer: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('خانة الكتابة');
    expect(err.message).toContain('مش أدمن');
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.sent).toEqual([]);
  });

  it("RV106-01 FIX-21: publishes nothing when the box in the channel's pane has another name, as if WhatsApp renamed the box itself", async () => {
    const site = fakeWhatsApp({ composerLabel: 'Write an update' });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('خانة الكتابة');
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.sent).toEqual([]);
  });
});
