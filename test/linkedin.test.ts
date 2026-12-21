import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Browser as Chromium, type BrowserContext, chromium, type Request, type Route } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Claimed, createPosts } from '../src/engine/posts/posts.ts';
import { createBrowser } from '../src/engine/publish/browser.ts';
import { CAPTION_LIMITS } from '../src/engine/caption-limits.ts';
import { createLinkedInPublisher, linkedInBlock } from '../src/engine/publish/linkedin.ts';
import { ALT_TEXT_MAX } from '../src/tenders/content/caption.ts';
import { KillSwitchOn, MayHavePublished, NothingPublished, PageDidNotOpen, PlatformBlocked } from '../src/engine/publish/publisher.ts';
import { postsDb, ready, TEST_KINDS, withCaptions } from './fixtures/posts.ts';

const PAGE = '145502081';
const CAPTION = 'مناقصة توريد أجهزة كمبيوتر\n\nآخر موعد: 10 ديسمبر 2026\nhttps://www.tenderegypt.com/ar/tenders/501\n#مناقصات #مصر';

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

/**
 * The addresses of requests the fake did not answer, such as the request after a redirect it sent: those reach the
 * real site, and a slow network then fails the test (FIX-24). Every test ends with none.
 */
const leaked: string[] = [];
afterEach(() => {
  expect(leaked.splice(0), 'requests that reached the real LinkedIn').toEqual([]);
});
/** Records the context's requests that `answered` does not hold */
function watchLeaks(context: BrowserContext, answered: WeakSet<Request>): void {
  const check = (request: Request) => {
    if (!answered.has(request)) leaked.push(request.url());
  };
  context.on('response', (response) => check(response.request()));
  context.on('requestfailed', check);
}
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-linkedin-'));
  dirs.push(dir);
  return dir;
}

interface Site {
  /** The page's language; `en` by default */
  lang?: string;
  /** The admin page sends to the login page, as when the session ran out */
  loggedOut?: boolean;
  /** Post leaves the composer open with an error, as when LinkedIn refuses */
  postFails?: boolean;
  /** LinkedIn shows no "View post" notice after Post */
  noNotice?: boolean;
  /** The composer has no media button, as when LinkedIn changed its page */
  noMedia?: boolean;
  /** Something covers Post once the caption is in, gone 1.5 seconds later */
  postCovered?: boolean;
  /** The page lists an older post's link above everything */
  oldPostLink?: boolean;
  /** The image editor's alt text (CNT-14): none, a panel whose Add does nothing, one whose field has another name (RV59-01), or one whose Add keeps it late (RV76-01) */
  altText?: 'none' | 'stuck' | 'unknown-field' | 'late';
  /** How many loads of the admin page fail, as on 2026-12-09 with the network back but slow (PUB-10) */
  pageFails?: number;
  /** The admin page shows LinkedIn's security check or its notice that the account is restricted (ENG-04) */
  notice?: 'check' | 'restricted';
  /** The admin page is shown as to a visitor, in LinkedIn's English or Arabic, as when LinkedIn logged the browser out (FIX-23) */
  visitor?: 'en' | 'ar';
}

/**
 * A stand-in for LinkedIn's admin page, with the roles and names the publisher looks for (read from the real page on
 * 2026-11-29): Start a post opens the composer; Add media opens a file chooser, then an image editor with Next; Post
 * is enabled once the image is in. What Post sent is recorded.
 */
function fakeLinkedIn(site: Site = {}) {
  const posted: { text: string; file: string; alt: string; moreMedia: boolean }[] = [];
  let opens = 0;
  let uncovered = false;
  const adminHtml = () => `<!doctype html><html lang="${site.lang ?? 'en'}"><body>
${site.oldPostLink ? '<a href="/feed/update/urn:li:activity:7300000000000000000/">older post</a>' : ''}
<button id="start">Start a post</button>
${posted.map((p, i) => `<div data-urn="urn:li:activity:74000000000000000${i}">${p.text}</div>`).join('')}
<div data-urn="urn:li:activity:7300000000000000000">بوست قديم</div>
<script>
let file = '';
let alt = '';
document.getElementById('start').onclick = () => {
  const c = document.createElement('div');
  c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Create post modal'); c.id = 'composer';
  c.innerHTML = '<div role="textbox" contenteditable="true" aria-label="Text editor for creating content" id="editor"></div>'
    + '<button id="media">Add media</button><button id="post" disabled>Post</button>';
  document.body.append(c);
  if (${site.noMedia ? 'true' : 'false'}) document.getElementById('media').remove();
  // LinkedIn makes a link preview from a link in the text, and it takes the media button's place (2026-11-29).
  document.getElementById('editor').addEventListener('input', () => {
    // Once the caption is in, something covers Post for 2.5 seconds.
    if (${site.postCovered ? 'true' : 'false'} && file && !window.covered) {
      window.covered = true;
      const cover = document.createElement('div');
      cover.style.cssText = 'position:fixed;inset:0;z-index:9;background:rgba(0,0,0,.1)';
      document.body.append(cover);
      // Told before it goes, so the test knows whether the kill switch was asked while Post was covered.
      setTimeout(async () => { await fetch('/__uncovered', { method: 'POST' }); cover.remove(); }, 1500);
    }
    if (!file && document.getElementById('editor').innerText.includes('https://') && document.getElementById('media')) {
      document.getElementById('media').replaceWith(Object.assign(document.createElement('a'), { href: 'https://www.tenderegypt.com', textContent: 'link preview' }));
    }
  });
  if (document.getElementById('media')) document.getElementById('media').onclick = () => {
    const input = document.createElement('input'); input.type = 'file';
    input.onchange = () => {
      file = input.files[0].name;
      const e = document.createElement('div'); e.setAttribute('role', 'dialog'); e.setAttribute('aria-label', 'Editor'); e.id = 'imageEditor';
      // The editor as read on 2026-12-06 (FIX-14): its own Add (more media) and Back (to the composer, without the image).
      e.innerHTML = '<h2>Editor</h2><div id="editorView">' + (${JSON.stringify(site.altText ?? '')} === 'none' ? '' : '<button id="alt">Alternative text</button>')
        + '<button id="moreMedia">Add</button><button id="editorBack">Back</button><button id="next">Next</button></div>';
      document.body.append(e);
      const view = document.getElementById('editorView');
      document.getElementById('moreMedia').onclick = () => { window.moreMedia = true; };
      document.getElementById('editorBack').onclick = () => e.remove();
      // The alt text panel (read on 2026-12-06): it takes the editor's place until Add keeps the text or Back leaves it;
      // its Add is disabled while the field is empty.
      if (document.getElementById('alt')) document.getElementById('alt').onclick = () => {
        const p = document.createElement('div'); p.id = 'altPanel';
        const label = ${JSON.stringify(site.altText ?? '')} === 'unknown-field' ? 'Describe this image' : 'Alt text*';
        // Its Back, named by aria-label only, shares a header with the heading (read on 2026-12-06, RV76-01).
        p.innerHTML = '<div class="header"><button id="altBack" aria-label="Back"></button><h3>Add alt text</h3></div><label for="altField">' + label + '</label>'
          + '<textarea id="altField" maxlength="1000" placeholder="How would you describe this image?"></textarea><button id="altAdd" disabled>Add</button>';
        view.style.display = 'none';
        e.append(p);
        const leave = () => { p.remove(); view.style.display = ''; };
        const field = document.getElementById('altField');
        field.oninput = () => { document.getElementById('altAdd').disabled = !field.value; };
        document.getElementById('altAdd').onclick = () => {
          if (${JSON.stringify(site.altText ?? '')} === 'stuck') return;
          // Late: Add keeps the text after the publisher stopped waiting (1 s in the tests), while it is trying the
          // panel's Back, which cannot be clicked until after the panel closed.
          if (${JSON.stringify(site.altText ?? '')} === 'late') {
            document.getElementById('altBack').disabled = true;
            setTimeout(() => { alt = field.value; leave(); }, 1200);
            setTimeout(() => { document.getElementById('altBack').disabled = false; }, 1500);
            return;
          }
          alt = field.value; leave();
        };
        document.getElementById('altBack').onclick = leave;
      };
      document.getElementById('next').onclick = () => {
        e.remove();
        const img = document.createElement('img'); img.alt = 'Image preview'; img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
        document.getElementById('media').replaceWith(img);
        document.getElementById('post').disabled = false;
      };
    };
    input.click();
  };
  document.getElementById('post').onclick = async () => {
    await fetch('/__posted', { method: 'POST', body: JSON.stringify({ text: document.getElementById('editor').innerText, file, alt, moreMedia: !!window.moreMedia }) });
    if (${site.postFails ? 'true' : 'false'}) { c.append('Something went wrong'); return; }
    c.remove();
    if (!${site.noNotice ? 'true' : 'false'}) {
      const a = document.createElement('a'); a.href = '/feed/update/urn:li:share:7400000000000000001/?utm=x'; a.textContent = 'View post';
      document.body.append(a);
    }
  };
};
</script></body></html>`;

  let failed = 0;
  const answered = new WeakSet<Request>();
  const handle = async (route: Route) => {
    answered.add(route.request());
    const url = new URL(route.request().url());
    if (url.pathname === '/__uncovered') {
      uncovered = true;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === '/__posted') {
      posted.push(JSON.parse(route.request().postData() ?? '{}'));
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === `/company/${PAGE}/admin/page-posts/published/`) {
      if (failed < (site.pageFails ?? 0)) {
        failed++;
        return route.abort('timedout');
      }
      // LinkedIn sends a logged-out browser to its login page.
      if (site.loggedOut) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<script>location.replace("https://www.linkedin.com/login?session_redirect=x")</script>' });
      if (site.visitor) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: visitorHtml(site.visitor) });
      if (site.notice) {
        const heading = site.notice === 'check' ? 'Let’s do a quick security check' : 'Your account has been restricted';
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><body><h1>${heading}</h1></body></html>` });
      }
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: adminHtml() });
    }
    if (url.pathname === '/login') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html lang="en"><body>Sign in</body></html>' });
    return route.fulfill({ status: 404, body: '' });
  };

  const browser = createBrowser(async (): Promise<BrowserContext> => {
    opens++;
    const context = await chromiumBrowser.newContext();
    await context.route('https://www.linkedin.com/**', handle);
    watchLeaks(context, answered);
    return context;
  });
  return { browser, posted, opens: () => opens, uncovered: () => uncovered };
}

/**
 * A LinkedIn post as a visitor sees it, built like the real one read on 2026-12-21 (FIX-23): LinkedIn's visitor header
 * with Sign in and Join now, Like and Comment as links to its sign-up, and its "Sign in to view more content" box. The
 * address stays the page's own. In Arabic, LinkedIn's names change but its links do not.
 */
function visitorHtml(lang = 'en'): string {
  const [signIn, join, more] = lang === 'en' ? ['Sign in', 'Join now', 'Sign in to view more content'] : ['تسجيل الدخول', 'انضم الآن', 'تسجيل الدخول لعرض مزيد من المحتوى'];
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"></head><body>
<header><nav><a href="https://www.linkedin.com/signup/cold-join?trk=public_post_nav-header-join">${join}</a>
<a href="https://www.linkedin.com/login?fromSignIn=true&trk=public_post_nav-header-signin">${signIn}</a></nav></header>
<main><h1>Tender Egypt - مناقصات مصر’s Post</h1><p>كابشن لينكدإن</p>
<a href="https://www.linkedin.com/signup/cold-join?trk=public_post_like-cta">Like</a>
<a href="https://www.linkedin.com/signup/cold-join?trk=public_post_comment-cta">Comment</a></main>
<div role="dialog"><h2>${more}</h2><a href="https://www.linkedin.com/signup/cold-join">${join}</a></div>
</body></html>`;
}

function imageFile(): string {
  const file = path.join(tempDir(), '501.png');
  writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  return file;
}

function claimed(over: Parameters<typeof ready>[0] = {}): Claimed {
  const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T08:00') });
  const id = posts.create(ready({ image: imageFile(), captions: { linkedin: CAPTION }, targets: [{ platform: 'linkedin', at: '2026-11-27T10:00' }], ...over }));
  const post = posts.get(id)!;
  return { post, target: post.targets[0]! };
}

function publisher(browser: ReturnType<typeof fakeLinkedIn>['browser'], screenshotDir = tempDir(), errors: string[] = []) {
  let pauses = 0;
  const made = createLinkedInPublisher({
    log: { error: (text) => errors.push(text) },
    browser,
    pageId: PAGE,
    screenshotDir,
    pause: async () => {
      pauses++;
    },
    waits: { step: 5_000, posted: 1_500, link: 1_500, alt: 1_000 },
    now: () => new Date('2026-11-27T10:00:30'),
  });
  return { publisher: made, pauses: () => pauses, screenshotDir };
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

describe('PUB-04 the LinkedIn publisher', { timeout: 30_000 }, () => {
  it('posts the caption and the image from the page admin composer and gives back the post link', async () => {
    const site = fakeLinkedIn();
    const { publisher: linkedin, pauses } = publisher(site.browser);
    const item = claimed();
    expect(linkedin.browser).toBe(true);
    expect(await linkedin.publish(item, () => true)).toBe('https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/');
    expect(site.posted).toHaveLength(1);
    expect(squeeze(site.posted[0]!.text)).toBe(squeeze(CAPTION));
    expect(site.posted[0]!.file).toBe('501.png');
    // Human-like pauses between the steps (ADR-016).
    expect(pauses()).toBeGreaterThanOrEqual(4);
  });

  it('reads the link from the newest post that starts like the caption when LinkedIn shows no notice', async () => {
    const site = fakeLinkedIn({ noNotice: true });
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toBe('https://www.linkedin.com/feed/update/urn:li:activity:740000000000000000/');
  });

  it('never clicks Post when the kill switch went on while the post was got ready', async () => {
    const site = fakeLinkedIn();
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => false));
    expect(err).toBeInstanceOf(KillSwitchOn);
    expect(site.posted).toEqual([]);
  });

  it('publishes nothing and says to log in again when LinkedIn sends to its login page, with a screenshot', async () => {
    const site = fakeLinkedIn({ loggedOut: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('npm run browser:login -- linkedin');
    const shot = (err as NothingPublished).screenshot!;
    expect(path.basename(shot)).toMatch(/^linkedin-1-2026-11-27T\d\d-00-30-000Z\.png$/);
    expect(existsSync(shot)).toBe(true);
    expect(site.posted).toEqual([]);
  });

  it('ENG-04 a security check or a restricted account on the admin page is PlatformBlocked with a screenshot: all LinkedIn work stops', async () => {
    for (const [notice, says] of [
      ['check', 'لينكدإن طلب security check'],
      ['restricted', 'الحساب عليه قيود (restricted)'],
    ] as const) {
      const site = fakeLinkedIn({ notice });
      const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
      expect(err).toBeInstanceOf(PlatformBlocked);
      expect((err as PlatformBlocked).platform).toBe('linkedin');
      expect(err.message).toContain(says);
      expect(err.message).toContain('npm run browser:login -- linkedin');
      expect(existsSync((err as PlatformBlocked).screenshot!)).toBe(true);
      expect(site.posted).toEqual([]);
    }
  });

  it('FIX-23 a LinkedIn page shown as to a visitor, in English or Arabic, is a logout: PlatformBlocked with a screenshot', async () => {
    for (const visitor of ['en', 'ar'] as const) {
      const site = fakeLinkedIn({ visitor });
      const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
      expect(err).toBeInstanceOf(PlatformBlocked);
      expect(err.message).toContain('لينكدإن طلب تسجيل الدخول تاني');
      expect(err.message).toContain('npm run browser:login -- linkedin');
      expect(existsSync((err as PlatformBlocked).screenshot!)).toBe(true);
      expect(site.posted).toEqual([]);
    }
  });

  it('FIX-23 a logged-in page whose posts link to a sign-in and a sign-up is not a logout (RV110-01)', async () => {
    const context = await chromiumBrowser.newContext();
    const page = await context.newPage();
    try {
      await page.setContent(`<!doctype html><html><body><header><nav><a href="/feed/">Home</a></nav></header>
<main><p>سجّل <a href="https://example.com/login">هنا</a> أو <a href="https://example.com/signup">اشترك</a></p>
<p><a href="https://www.linkedin.com/login">Sign in</a> <a href="https://www.linkedin.com/signup/cold-join">Join now</a></p></main>
</body></html>`);
      expect(await linkedInBlock(page)).toBeNull();
      await page.setContent(visitorHtml());
      expect(await linkedInBlock(page)).toContain('لينكدإن طلب تسجيل الدخول تاني');
    } finally {
      await context.close();
    }
  });

  it('publishes nothing when LinkedIn is not in English: its buttons are read by their English names', async () => {
    const site = fakeLinkedIn({ lang: 'ar' });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('English');
  });

  it('says it may have published when the composer stays open after Post, with a screenshot', async () => {
    const site = fakeLinkedIn({ postFails: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(MayHavePublished);
    expect(err).not.toBeInstanceOf(NothingPublished);
    expect(existsSync((err as MayHavePublished).screenshot!)).toBe(true);
    expect(site.posted).toHaveLength(1);
  });

  it('publishes nothing, with a screenshot and no stray error, when the composer has no media button', async () => {
    const site = fakeLinkedIn({ noMedia: true });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('ما اتنشرش على لينكدإن');
    expect(existsSync((err as NothingPublished).screenshot!)).toBe(true);
    expect(site.posted).toEqual([]);
  });

  it('asks the kill switch only once Post can be clicked at once, so the click never waits after it (RV37-01, RV38-02)', async () => {
    const site = fakeLinkedIn({ postCovered: true });
    const asked: boolean[] = [];
    const stillGo = () => {
      asked.push(site.uncovered());
      return true;
    };
    expect(await publisher(site.browser).publisher.publish(claimed(), stillGo)).toBe('https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/');
    expect(asked).toEqual([true]);
    expect(site.posted).toHaveLength(1);
  });

  it('takes the link of the View post notice, not an older post link on the page (RV37-02)', async () => {
    const site = fakeLinkedIn({ oldPostLink: true });
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toBe('https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/');
  });

  it('publishes nothing when the browser cannot open a page (RV37-03)', async () => {
    const browser = createBrowser(
      async () =>
        ({
          pages: () => [],
          newPage: async () => {
            throw new Error('Target page, context or browser has been closed');
          },
          close: async () => {},
        }) as unknown as BrowserContext,
    );
    const err = await failure(publisher(browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('has been closed');
  });

  it('refuses a caption over 3000 characters or a missing image before opening the browser', async () => {
    const site = fakeLinkedIn();
    const { publisher: linkedin } = publisher(site.browser);
    const long = await failure(linkedin.publish(withCaptions(claimed(), { linkedin: 'ا'.repeat(CAPTION_LIMITS.linkedin.characters + 1) }), () => true));
    expect(long).toBeInstanceOf(NothingPublished);
    expect(long.message).toContain('3000');
    const missing = await failure(linkedin.publish(claimed({ image: path.join(tempDir(), 'gone.png') }), () => true));
    expect(missing).toBeInstanceOf(NothingPublished);
    expect(site.opens()).toBe(0);
  });
});

describe('PUB-04 the program browser', () => {
  it('runs one work at a time, so two posts due together never open the profile twice', async () => {
    let open = 0;
    let most = 0;
    const browser = createBrowser(async () => {
      open++;
      most = Math.max(most, open);
      return { pages: () => [], close: async () => void open-- } as unknown as BrowserContext;
    });
    const work = () => browser.use(async () => new Promise((resolve) => setTimeout(() => resolve('done'), 30)));
    expect(await Promise.all([work(), work(), work()])).toEqual(['done', 'done', 'done']);
    expect(most).toBe(1);
  });

  it('publishes nothing when the profile will not open, and the next work still runs', async () => {
    let calls = 0;
    const browser = createBrowser(async () => {
      if (++calls === 1) throw new Error('ProcessSingleton');
      return { close: async () => {} } as unknown as BrowserContext;
    });
    const err = await failure(browser.use(async () => 'x'));
    expect(err).toBeInstanceOf(NothingPublished);
    expect(err.message).toContain('ProcessSingleton');
    expect(await browser.use(async () => 'second')).toBe('second');
  });
});

describe('CNT-14 the LinkedIn image alt text (ADR-053)', { timeout: 30_000 }, () => {
  const ALT = 'مناقصة عامة من الهيئة القومية للأنفاق لتوريد أجهزة كمبيوتر. مناقصات مصر';

  it('CNT-14 FIX-14 gives the image the post alt text through the real panel (Alternative text, Alt text*, Add) before Next', async () => {
    const site = fakeLinkedIn();
    const errors: string[] = [];
    await publisher(site.browser, tempDir(), errors).publisher.publish(claimed({ altText: ALT }), () => true);
    expect(site.posted).toHaveLength(1);
    expect(site.posted[0]!.alt).toBe(ALT);
    // The editor's own Add (more media) is not the panel's.
    expect(site.posted[0]!.moreMedia).toBe(false);
    expect(errors).toEqual([]);
  });

  it('FIX-14 an alt text of the longest length the program writes reaches LinkedIn whole (its field takes 1,000)', async () => {
    const site = fakeLinkedIn();
    const errors: string[] = [];
    const long = 'م'.repeat(ALT_TEXT_MAX);
    await publisher(site.browser, tempDir(), errors).publisher.publish(claimed({ altText: long }), () => true);
    expect(site.posted[0]!.alt).toBe(long);
    expect(errors).toEqual([]);
  });

  it('CNT-14 a post without an alt text never opens the alt text panel', async () => {
    const site = fakeLinkedIn();
    await publisher(site.browser).publisher.publish(claimed(), () => true);
    expect(site.posted[0]!.alt).toBe('');
  });

  it('FIX-14 RV76-01 an Add that keeps the text late never makes it click the editor own Back, which drops the image', async () => {
    const site = fakeLinkedIn({ altText: 'late' });
    const errors: string[] = [];
    expect(await publisher(site.browser, tempDir(), errors).publisher.publish(claimed({ altText: ALT }), () => true)).toBe(
      'https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/',
    );
    expect(site.posted).toHaveLength(1);
    expect(site.posted[0]!.file).not.toBe('');
    expect(site.posted[0]!.moreMedia).toBe(false);
    // It stopped waiting before the text was kept, so it says so, though LinkedIn kept it.
    expect(errors).toHaveLength(1);
  });

  it.each(['none', 'stuck', 'unknown-field'] as const)('CNT-14 publishes without it, and logs why, when the alt text cannot be set (%s)', async (altText) => {
    const site = fakeLinkedIn({ altText });
    const errors: string[] = [];
    expect(await publisher(site.browser, tempDir(), errors).publisher.publish(claimed({ altText: ALT }), () => true)).toBe(
      'https://www.linkedin.com/feed/update/urn:li:share:7400000000000000001/',
    );
    expect(site.posted).toHaveLength(1);
    expect(site.posted[0]!.alt).toBe('');
    expect(site.posted[0]!.moreMedia).toBe(false);
    expect(squeeze(site.posted[0]!.text)).toBe(squeeze(CAPTION));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Post \d+ on LinkedIn: its image went without its alt text/);
  });
});

describe('PUB-10 the LinkedIn admin page that did not open (ADR-067)', { timeout: 30_000 }, () => {
  it('PUB-10: an admin page that does not load is PageDidNotOpen, with a screenshot, and nothing typed or posted', async () => {
    const site = fakeLinkedIn({ pageFails: 1 });
    const err = await failure(publisher(site.browser).publisher.publish(claimed(), () => true));
    expect(err).toBeInstanceOf(PageDidNotOpen);
    expect(err.message).toMatch(/^ما اتنشرش على لينكدإن: صفحة البوستات مافتحتش: /);
    expect(existsSync((err as PageDidNotOpen).screenshot!)).toBe(true);
    expect(site.posted).toEqual([]);
    // The next attempt finds the page and posts.
    expect(await publisher(site.browser).publisher.publish(claimed(), () => true)).toMatch(/^https:\/\/www\.linkedin\.com\/feed\/update\//);
    expect(site.posted).toHaveLength(1);
  });

  it('PUB-10: a page that opened and then failed is not PageDidNotOpen: the login page, a missing media button', async () => {
    const login = await failure(publisher(fakeLinkedIn({ loggedOut: true }).browser).publisher.publish(claimed(), () => true));
    expect(login).toBeInstanceOf(NothingPublished);
    expect(login).not.toBeInstanceOf(PageDidNotOpen);
    const noMedia = await failure(publisher(fakeLinkedIn({ noMedia: true }).browser).publisher.publish(claimed(), () => true));
    expect(noMedia).toBeInstanceOf(NothingPublished);
    expect(noMedia).not.toBeInstanceOf(PageDidNotOpen);
  });
});
