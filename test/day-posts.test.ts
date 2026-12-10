import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CaptionMode, Config, ImageMode } from '../src/config.ts';
import { BACKUP_COPY_KEY } from '../src/engine/db/backup.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { captionOver } from '../src/engine/caption-limits.ts';
import { adminActions } from '../src/engine/posts/actions.ts';
import { createPosts, type Post, PostRefused, type Posts, type ReadyPost } from '../src/engine/posts/posts.ts';
import { actionsByKind } from '../src/tenders/archive-post.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { AI_CAPTION_NOTE, type AiCaptions, CAPTION_FALLBACK_NOTES, createAiCaptions, OPENING_CHECK_NOTES, programCaptions, type TextApi, TextApiError } from '../src/tenders/content/ai-captions.ts';
import { buildAltText, buildCaption, buildDigestCaption, captionFor, followLine, TEASER_CTA, trackedUrl } from '../src/tenders/content/caption.ts';
import { createDayPosts, DIGEST_KIND, FALLBACK_NOTES, FULL_IMAGE_HOLD, MODE_NOTES } from '../src/tenders/day-posts.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { feedHtml, RenderError, type Renderer, STORY_SIZE, storyHtml } from '../src/tenders/render/feed.ts';
import { createGeneratedImages, FULL_IMAGE_SIZE, fullImagePrompt, type GeneratedImages, type ImageApi, ImageApiError, imagePrompt } from '../src/tenders/render/generated-images.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { paidTender, tender } from './fixtures/tenders.ts';

// A whole JPG as far as the library checks it (start and end markers).
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0x11, 0x22, 0xff, 0xd9]);
/** The title of a tender whose post the fake renderer cannot show whole */
const TOO_LONG = 'عنوان مايظهرش كامل';
const DAY = '2026-11-27';

const RULES: Pick<Config, 'postsPerDay' | 'postTimes' | 'paidEvery' | 'skippedTenderTypes' | 'entityNameMode'> & { digestSize?: number; follow?: Config['follow'] } = {
  postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 },
  postTimes: {
    telegram: ['10:00', '14:30', '20:00'],
    facebook: ['10:00', '14:30', '20:00'],
    instagram: ['10:00', '14:30', '20:00'],
    linkedin: ['10:00'],
    whatsapp: ['10:00'],
  },
  paidEvery: 3,
  skippedTenderTypes: ['استدراك', 'نتيجة'],
  entityNameMode: 'real',
};

// The posts' times are local, as in the program, where main sets Cairo.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

function tempDir(name: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), `tendershare-${name}-`));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A library whose general images (the fixture's sector has no main sector of its own) are these files */
function library(names: string[]): string {
  const dir = tempDir('library');
  mkdirSync(path.join(dir, 'general'));
  for (const name of names) writeFileSync(path.join(dir, 'general', name), JPG);
  return dir;
}

/** Five tenders, best first by deposit; `over` changes some of them */
const FIVE = [5000, 4000, 3000, 2000, 1000].map((amount, i) => tender({ id: 101 + i, deposit: { amount, currency: 'جنيه' } }));

interface SetupOptions {
  tenders?: Tender[];
  fetched?: boolean;
  /** How today's paid fetch ended, 'ok' by default; null when it has not run (CNT-07) */
  paidFetch?: 'ok' | 'failed' | 'refused' | 'stopped' | null;
  /** The Cairo day the clock is on, DAY by default */
  day?: string;
  at?: string;
  images?: string[];
  rules?: typeof RULES;
  render?: Renderer['render'];
  /** Runs before each render, with the page's HTML */
  onRender?: (html: string) => void;
  /** Stands in for the posts component given to the day posts */
  wrapPosts?: (posts: Posts) => Posts;
  /** The image API's images (CNT-09), made with the test's database, data folder, log and clock; none by default */
  generated?: (db: Db, dataDir: string, log: Logger, now: () => Date) => GeneratedImages;
  /** What makes the post images (CNT-16); the scene by default */
  imageMode?: ImageMode;
  /** What writes the tender captions (CNT-17); the template by default */
  captionMode?: CaptionMode;
  /** The AI's caption openings (CNT-17), made with the test's database, log and clock; none by default */
  captioned?: (db: Db, log: Logger, now: () => Date) => AiCaptions;
}

function setup(options: SetupOptions = {}) {
  const today = options.day ?? DAY;
  const dataDir = tempDir('day-posts');
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  const store = db.prepare('INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at, site_rank) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  // The paid tenders take their places in the order given, as the paid fetch stores the site's order (CNT-07).
  let rank = 0;
  for (const t of options.tenders ?? FIVE) store.run(t.id, t.access, t.published_on, t.deadline, JSON.stringify(t), 'a', 'a', t.access === 'paid' ? ++rank : null);
  const fetch = db.prepare("INSERT INTO tender_fetches (day, started_at, finished_at, access, since, outcome, tries) VALUES (?, 'a', 'a', ?, '2026-11-25', ?, 1)");
  fetch.run(today, 'free', 'failed');
  if (options.fetched ?? true) fetch.run(today, 'free', 'ok');
  const paidFetch = options.paidFetch === undefined ? 'ok' : options.paidFetch;
  if (paidFetch !== null) fetch.run(today, 'paid', paidFetch);

  let clock = new Date(`${today}T${options.at ?? '07:05'}`);
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const browsers = { opened: 0, closed: 0 };
  const pages: string[] = [];
  /** Each render's size, in order: 'feed' or 'story' (EXT-01) */
  const sizes: string[] = [];
  const renderer = async (): Promise<Renderer> => {
    browsers.opened++;
    const render: Renderer['render'] =
      options.render ??
      (async (html) => {
        if (html.includes(TOO_LONG)) throw new RenderError('The post cannot show its text: the title is too long');
        return { png: Buffer.from(`png ${browsers.opened}`), titleLines: 2 };
      });
    return {
      render: async (html, size) => {
        pages.push(html);
        sizes.push(size === STORY_SIZE ? 'story' : size === undefined ? 'feed' : `${size.width}x${size.height}`);
        options.onRender?.(html);
        return render(html, size);
      },
      close: async () => {
        browsers.closed++;
      },
    };
  };
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const libraryDir = library(options.images ?? ['1.jpg', '2.jpg', '3.jpg']);
  const generated = options.generated?.(db, dataDir, log, () => clock);
  const captions = options.captioned?.(db, log, () => clock);
  const make = (on: Db, given: Posts, captionMode = options.captionMode, reader = captions) =>
    createDayPosts({ db: on, posts: given, log, dataDir, rules: options.rules ?? RULES, libraryDir, renderer, now: () => clock, ...(generated ? { images: generated } : {}), ...(options.imageMode ? { imageMode: options.imageMode } : {}),
      ...(captionMode ? { captionMode } : {}),
      ...(reader ? { captions: reader } : {}),
    });
  const day = make(db, options.wrapPosts ? options.wrapPosts(posts) : posts);
  /** Each post's tender and its feed targets; the stories are tested on their own (EXT-01) */
  const made = () =>
    posts.list().map((p) => ({ tender: Number(p.items[0]!.id), targets: p.targets.filter((t) => t.format === 'feed').map((t) => `${t.platform} ${t.at.slice(11)}`) }));
  /** Each post's story targets */
  const stories = () => posts.list().map((p) => p.targets.filter((t) => t.format === 'story').map((t) => `${t.platform} ${t.at.slice(11)} ${t.state}`));
  /** Each post's tender and kind, in order */
  const kinds = () => posts.list().map((p) => `${p.items[0]!.id} ${p.kind}`);
  return {
    db,
    dataDir,
    posts,
    day,
    browsers,
    logged,
    made,
    stories,
    kinds,
    pages,
    sizes,
    libraryDir,
    admin: adminActions(posts, day.actions, 'board'),
    /**
     * The program started again: a new connection to the same database, and nothing kept in memory; maybe in another
     * caption mode, with its own captions reader made on the new connection
     */
    restart: (captionMode = options.captionMode, captioned?: (db: Db, log: Logger) => AiCaptions) => {
      const again = openDatabase(dataDir);
      cleanup.push(() => again.close());
      return make(again, createPosts(again, { kinds: TENDER_KINDS, now: () => clock }), captionMode, captioned ? captioned(again, log) : captions);
    },
    at: (time: string) => {
      clock = new Date(`${today}T${time}`);
    },
  };
}

describe('PUB-01 the 09:00 Telegram digest (ADR-032)', () => {
  const digestOf = (posts: Posts) => posts.list().find((p) => p.kind === DIGEST_KIND);

  it("is made with the day's posts: the single posts' tenders first, topped up with the next best, on Telegram at 09:00, with no image", async () => {
    const { day, posts, db, logged } = setup({ rules: { ...RULES, digestSize: 5 } });
    expect(await day.prepare()).toBe(4);
    const digest = digestOf(posts)!;
    expect(digest).toMatchObject({ kind: 'digest', endsAt: null, image: '', revision: 1 });
    expect(digest.items.map((i) => i.id)).toEqual(['101', '102', '103', '104', '105']);
    expect(digest.targets.map((t) => [t.platform, t.at, t.state])).toEqual([['telegram', `${DAY}T09:00`, 'prepared']]);
    expect(digest.captions).toEqual({ telegram: buildDigestCaption(FIVE) });
    expect(db.prepare('SELECT post_count FROM prepared_days').get()).toEqual({ post_count: 4 });
    expect(logged.at(-1)).toContain('; the 09:00 digest with 5 tenders');
    // Its tenders count as posted (CNT-01): none of them is offered again.
    expect([...posts.itemsInPosts('tender')].sort()).toEqual(['101', '102', '103', '104', '105']);
  });

  it("takes only the single posts' tenders when they are enough, and free ones only", async () => {
    const tenders = [...FIVE, paidTender({ id: 201, deposit: null })];
    const { day, posts } = setup({ tenders, rules: { ...RULES, digestSize: 3 } });
    await day.prepare();
    expect(posts.list().map((p) => `${p.items[0]!.id} ${p.kind}`)).toContain('201 paid');
    expect(digestOf(posts)!.items.map((i) => i.id)).toEqual(['101', '102', '103']);
  });

  it('is not made once its approval has closed (08:59, APR-13), nor with fewer than 3 tenders; the single posts are', async () => {
    const late = setup({ at: '08:59', rules: { ...RULES, digestSize: 5 } });
    expect(await late.day.prepare()).toBe(3);
    expect(digestOf(late.posts)).toBeUndefined();
    expect(late.logged.at(-1)).toContain('; no 09:00 digest (its approval has closed, or fewer than 3 tenders)');
    const few = setup({ tenders: FIVE.slice(0, 2), rules: { ...RULES, digestSize: 5 } });
    expect(await few.day.prepare()).toBe(2);
    expect(digestOf(few.posts)).toBeUndefined();
  });

  it('is named on the board and the bot, and has no swap and no new image', async () => {
    const { day, posts } = setup({ rules: { ...RULES, digestSize: 3 } });
    await day.prepare();
    const digest = digestOf(posts)!;
    const actions = actionsByKind({ [DIGEST_KIND]: day.digestActions }, day.actions);
    expect(actions.describe!(digest)).toBe('📋 مناقصات النهارده الساعة 09:00 · 3 مناقصات: 101، 102، 103');
    await expect(actions.swap!(digest)).rejects.toThrow('البوست ده مينفعش يتبدّل');
    await expect(actions.regenerate!(digest)).rejects.toThrow('مينفعش تتعمل صورة جديدة للبوست ده');
  });
});

describe('ENV-06 the day posts on a restored copy', () => {
  it('makes no post until the restore page is done, opening no browser; then the next run makes the day (RV26-01)', async () => {
    const { db, day, posts, browsers } = setup();
    db.prepare('INSERT INTO settings_state (key, value, changed_at) VALUES (?, ?, ?)').run(BACKUP_COPY_KEY, '2026-11-26T06:00:00.000Z', 'a');
    expect(await day.prepare()).toBeNull();
    expect(browsers.opened).toBe(0);
    expect(posts.list()).toEqual([]);
    posts.finishRestore();
    expect(await day.prepare()).toBe(3);
  });
});

describe('CNT-10 the day posts', () => {
  it("makes the day's posts after its fetch: the best tenders, each platform's n-th post at its n-th time", async () => {
    const { day, made, posts, db, browsers } = setup();
    expect(await day.prepare()).toBe(3);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 10:00', 'facebook 10:00', 'instagram 10:00', 'linkedin 10:00', 'whatsapp 10:00'] },
      { tender: 102, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 103, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    const first = posts.list()[0]!;
    expect(first).toMatchObject({ kind: 'free', endsAt: null, revision: 1, items: [{ kind: 'tender', id: '101' }] });
    expect(first.targets.every((t) => t.state === 'prepared')).toBe(true);
    expect(db.prepare('SELECT day, post_count FROM prepared_days').all()).toEqual([{ day: DAY, post_count: 3 }]);
    expect(browsers).toEqual({ opened: 1, closed: 1 });
  });

  it('takes every number and date from the stored tender: the captions are the template filled with it (ADR-003)', async () => {
    const { day, posts } = setup();
    await day.prepare();
    const [first, second] = posts.list();
    const on = (p: Platform) => buildCaption({ ...FIVE[0]!, public_url: trackedUrl(FIVE[0]!.public_url, p) }, 'real');
    expect(first!.captions).toEqual({
      telegram: on('telegram').telegram,
      facebook: on('facebook').feed,
      instagram: on('instagram').feed,
      linkedin: on('linkedin').feed,
      whatsapp: on('whatsapp').whatsapp,
    });
    // CNT-15: the deposit is left for the site.
    expect(first!.captions.facebook).not.toContain('5,000');
    // A post gets captions only for the platforms it goes to.
    expect(Object.keys(second!.captions)).toEqual(['telegram', 'facebook', 'instagram']);
  });

  it("saves each post's image in the data folder and gives each a library image, the least used first", async () => {
    const { day, posts, dataDir, db } = setup();
    await day.prepare();
    const images = posts.list().map((p) => p.image);
    expect(images).toEqual([101, 102, 103].map((id) => path.join(dataDir, 'images', DAY, `${id}.png`)));
    expect(readFileSync(images[0]!, 'utf8')).toBe('png 1');
    expect(db.prepare('SELECT image, tender_id FROM image_usage ORDER BY id').all()).toEqual([
      { image: 'general/1.jpg', tender_id: 101 },
      { image: 'general/2.jpg', tender_id: 102 },
      { image: 'general/3.jpg', tender_id: 103 },
    ]);
  });

  it('makes nothing before a fetch succeeds, and a day once: a second call, or two at once, make no more', async () => {
    const before = setup({ fetched: false });
    expect(await before.day.prepare()).toBeNull();
    expect(before.made()).toEqual([]);
    expect(before.browsers.opened).toBe(0);

    const { day, made } = setup();
    expect(await Promise.all([day.prepare(), day.prepare()])).toEqual([3, 3]);
    expect(await day.prepare()).toBeNull();
    expect(made()).toHaveLength(3);
  });

  it('drops a slot whose approval has closed; the best tenders take the slots still open', async () => {
    const { day, made, logged } = setup({ at: '09:59' });
    expect(await day.prepare()).toBe(2);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 102, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    expect(logged).toContain("Today's posts made: 2; 1 whose times had passed were dropped");
  });

  it("APR-13: made at 07:00, the morning's posts keep a 07:02 time and drop only the 07:01 ones, whose approval has closed", async () => {
    const early = ['07:01', '07:02', '10:00'];
    const rules = { ...RULES, postTimes: { ...RULES.postTimes, telegram: early, facebook: early, instagram: early } };
    const { day, made } = setup({ at: '07:00', rules });
    expect(await day.prepare()).toBe(3);
    // The first slot keeps only its LinkedIn and WhatsApp 10:00 times.
    expect(made()).toEqual([
      { tender: 102, targets: ['telegram 07:02', 'facebook 07:02', 'instagram 07:02'] },
      { tender: 101, targets: ['linkedin 10:00', 'whatsapp 10:00'] },
      { tender: 103, targets: ['telegram 10:00', 'facebook 10:00', 'instagram 10:00'] },
    ]);
  });

  it('a day started after its last slot closed makes no post, opens no browser, and is done', async () => {
    const { day, made, db, browsers } = setup({ at: '19:59' });
    expect(await day.prepare()).toBe(0);
    expect(made()).toEqual([]);
    expect(browsers.opened).toBe(0);
    expect(db.prepare('SELECT post_count FROM prepared_days WHERE day = ?').get(DAY)).toEqual({ post_count: 0 });
  });

  it('with fewer tenders than slots, makes fewer posts (CNT-06); never one already in a post or not a candidate', async () => {
    const tenders = [
      ...FIVE.slice(0, 2),
      tender({ id: 201, deposit: { amount: 9000, currency: 'جنيه' }, type: 'نتيجة' }),
      tender({ id: 202, deposit: { amount: 9000, currency: 'جنيه' }, deadline: '2026-11-30' }),
      tender({ id: 203, deposit: { amount: 9000, currency: 'جنيه' }, access: 'paid' }),
    ];
    const { day, made, posts, logged } = setup({ tenders });
    posts.create({ kind: 'free', captions: { telegram: 'قديم' }, image: 'x.png', items: [{ kind: 'tender', id: '101' }], targets: [{ platform: 'telegram', at: `${DAY}T21:00` }] });
    expect(await day.prepare()).toBe(1);
    expect(made().map((p) => p.tender)).toEqual([102, 101]);
    expect(logged).toContain("Today's posts made: 1 of 3 (not enough tenders)");
  });

  it("passes over a tender whose post cannot show its text, and takes the next (CNT-03)", async () => {
    const tenders = FIVE.map((t) => (t.id === 101 ? { ...t, title: TOO_LONG } : t));
    const { day, made, logged } = setup({ tenders });
    expect(await day.prepare()).toBe(3);
    expect(made().map((p) => p.tender)).toEqual([102, 103, 104]);
    expect(logged).toContain('Tender 101 was passed over: The post cannot show its text: the title is too long');
  });

  it('makes none of the posts when the browser fails, leaves the day to do, and tries again next time', async () => {
    let broken = true;
    const { day, made, db, at } = setup({
      render: async () => {
        if (broken) throw new Error('browser crashed');
        return { png: Buffer.from('png'), titleLines: 1 };
      },
    });
    await expect(day.prepare()).rejects.toThrow('browser crashed');
    expect(made()).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM prepared_days').get()).toEqual({ n: 0 });
    broken = false;
    at('07:20');
    expect(await day.prepare()).toBe(3);
  });
});

describe('CNT-10 swap and new image', () => {
  it('swap puts the best tender left in the post, with its captions for the same platforms and a new image', async () => {
    const { day, posts, admin, dataDir } = setup();
    await day.prepare();
    const second = posts.list()[1]!;
    expect(await admin.swap(second.id, 1)).toBe(`البوست ${second.id} اتبدّل`);
    const swapped = posts.get(second.id)!;
    const on = (p: Platform) => buildCaption({ ...FIVE[3]!, public_url: trackedUrl(FIVE[3]!.public_url, p) }, 'real');
    expect(swapped).toMatchObject({
      revision: 2,
      items: [{ kind: 'tender', id: '104' }],
      captions: { telegram: on('telegram').telegram, facebook: on('facebook').feed, instagram: on('instagram').feed },
    });
    expect(Object.keys(swapped.captions)).toEqual(['telegram', 'facebook', 'instagram']);
    expect(swapped.image).toBe(path.join(dataDir, 'images', DAY, '104.png'));
  });

  it('never brings back a tender swapped out, and says so when none is left', async () => {
    const { day, posts, admin, db } = setup();
    await day.prepare();
    const id = posts.list()[0]!.id;
    await admin.swap(id, 1); // 101 → 104
    await admin.swap(id, 2); // 104 → 105
    expect(posts.get(id)!.items).toEqual([{ kind: 'tender', id: '105' }]);
    await expect(admin.swap(id, 3)).rejects.toThrow(new PostRefused(`مفيش بديل تاني للبوست ${id}`));
    // Kept, so no later day's selection takes them either.
    expect(db.prepare('SELECT tender_id, post_id FROM swapped_out ORDER BY tender_id').all()).toEqual([
      { tender_id: 101, post_id: id },
      { tender_id: 104, post_id: id },
    ]);
  });

  it("new image renders the post again with the sector's next image, into a new file", async () => {
    const { day, posts, admin } = setup({ images: ['1.jpg', '2.jpg', '3.jpg', '4.jpg'] });
    await day.prepare();
    const first = posts.list()[0]!;
    expect(await admin.regenerate(first.id, 1)).toBe(`البوست ${first.id}: صورة جديدة`);
    const after = posts.get(first.id)!;
    expect(after.revision).toBe(2);
    expect(after.image).not.toBe(first.image);
    expect(existsSync(first.image) && existsSync(after.image)).toBe(true);
    expect(after.items).toEqual(first.items);
    expect(after.captions).toEqual(first.captions);
  });

  it('new image has nothing to give when the sector has only the image the post shows', async () => {
    const { day, posts, admin, browsers } = setup({ images: ['1.jpg'] });
    await day.prepare();
    const first = posts.list()[0]!;
    await expect(admin.regenerate(first.id, 1)).rejects.toThrow(new PostRefused(`مفيش صورة تانية للبوست ${first.id} لسه`));
    expect(browsers.opened).toBe(1);
  });

  it('names the tender for the admin', async () => {
    const { day, posts } = setup();
    await day.prepare();
    // With the design it took (CNT-15): the day's first post takes the first.
    expect(day.actions.describe!(posts.list()[0]!)).toBe('مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · 🎨 تصميم A · 🖼️ صورة من المكتبة: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)');
  });
});

describe('CNT-10 review batch 20', () => {
  it('two swaps at once never give the same tender (RV20-01)', async () => {
    const { day, posts, admin } = setup();
    await day.prepare();
    const [a, b] = posts.list();
    await Promise.all([admin.swap(a!.id, 1), admin.swap(b!.id, 1)]);
    expect([a, b].map((p) => posts.get(p!.id)!.items[0]!.id).sort()).toEqual(['104', '105']);
  });

  it('a time whose approval closes while the images are made is dropped then; the rest of the day is kept (RV20-02)', async () => {
    let renders = 0;
    const t = setup({
      at: '09:55',
      onRender: () => {
        if (++renders === 1) t.at('09:59');
      },
    });
    expect(await t.day.prepare()).toBe(2);
    expect(t.made()).toEqual([
      { tender: 102, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 103, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    expect(t.logged).toContain("Today's posts made: 2; 1 whose times had passed were dropped");
  });

  it("new image is drawn from the record the post's captions came from, not a later fetch (RV20-03)", async () => {
    const { day, posts, admin, db, pages } = setup();
    await day.prepare();
    db.prepare('UPDATE tenders SET record = ? WHERE id = 101').run(JSON.stringify({ ...FIVE[0]!, title: 'عنوان أحدث', deadline: '2027-03-09' }));
    const first = posts.list()[0]!;
    await admin.regenerate(first.id, 1);
    expect(pages.at(-1)).toContain('مناقصة تجريبية 101');
    expect(pages.at(-1)).not.toContain('عنوان أحدث');
    expect(pages.at(-1)).not.toContain('مارس');
  });

  it("CNT-15 a new image and a swap keep the post's design, and the next post still takes the next one (ADR-060)", async () => {
    const { day, posts, admin, pages } = setup();
    await day.prepare();
    const [first, second, third] = posts.list();
    expect([first, second, third].map((p) => day.actions.headline!(p!)!.tags.find((t) => t.text.startsWith('🎨'))!.text)).toEqual(['🎨 تصميم A', '🎨 تصميم B', '🎨 تصميم C']);
    await admin.regenerate(first!.id, 1);
    expect(pages.at(-2)).toContain('Design A,');
    expect(day.actions.describe!(posts.get(first!.id)!)).toContain(' · 🎨 تصميم A');
    await admin.swap(second!.id, 1);
    expect(posts.get(second!.id)!.items).toEqual([{ kind: 'tender', id: '104' }]);
    expect(pages.at(-2)).toContain('Design B,');
    expect(day.actions.describe!(posts.get(second!.id)!)).toContain(' · 🎨 تصميم B');
  });

  /** Each post's design as the board names it */
  const designsOf = (day: ReturnType<typeof setup>['day'], list: readonly Post[]) => list.map((p) => day.actions.headline!(p)!.tags.find((t) => t.text.startsWith('🎨'))?.text ?? null);

  it("CNT-15 a day's first post takes the design after the day before's first, so each platform and hour has every design (RV63-03)", async () => {
    const shown = [];
    for (const [date, before] of [['2026-11-27', '2026-11-26'], ['2026-11-28', '2026-11-27'], ['2026-11-29', '2026-11-28']] as const) {
      const { day, posts } = setup({ day: date, tenders: FIVE.map((t) => ({ ...t, published_on: before })) });
      await day.prepare();
      shown.push(designsOf(day, posts.list()));
    }
    expect(shown).toEqual([
      ['🎨 تصميم A', '🎨 تصميم B', '🎨 تصميم C'],
      ['🎨 تصميم B', '🎨 تصميم C', '🎨 تصميم A'],
      ['🎨 تصميم C', '🎨 تصميم A', '🎨 تصميم B'],
    ]);
  });

  it("CNT-15 a slot whose time has passed keeps its place's design: the later posts take theirs (RV63-03)", async () => {
    const { day, posts } = setup({ at: '12:00' });
    await day.prepare();
    expect(designsOf(day, posts.list())).toEqual(['🎨 تصميم B', '🎨 تصميم C']);
  });

  it('CNT-15 a design is taken only with its saved post: a day refused records none, and its retry the same (RV63-01)', async () => {
    let creates = 0;
    const { day, posts, db } = setup({
      wrapPosts: (p) =>
        ({
          ...p,
          create: (ready: ReadyPost) => {
            if (++creates === 2) throw new PostRefused('مرفوض للتجربة');
            return p.create(ready, 'idea');
          },
        }) as Posts,
    });
    const taken = () => db.prepare('SELECT design, post_id FROM post_designs WHERE turn = 1 ORDER BY rowid').all();
    await expect(day.prepare()).rejects.toThrow('مرفوض للتجربة');
    expect(taken()).toEqual([]);
    await day.prepare();
    const list = posts.list();
    expect(taken()).toEqual(list.map((p, i) => ({ design: 'abc'[i], post_id: p.id })));
  });

  it("CNT-15 the admin's own image keeps the post's design: a swap after it takes the same and moves no turn (RV63-02)", async () => {
    const { day, posts, pages, db, dataDir, restart } = setup();
    await day.prepare();
    const second = posts.list()[1]!;
    const own = path.join(dataDir, 'own.png');
    writeFileSync(own, 'png');
    posts.replaceContent(second.id, 1, { image: own }, 'board', 'own image');
    // The admin's own image is no design: the board names none.
    expect(designsOf(day, [posts.get(second.id)!])).toEqual([null]);
    const turns = () => db.prepare('SELECT COUNT(*) AS n FROM post_designs WHERE turn = 1').get();
    expect(turns()).toEqual({ n: 3 });
    // After a restart too, the swap takes the post's design B.
    const again = restart();
    await adminActions(posts, again.actions, 'board').swap(second.id, 2);
    expect(pages.at(-2)).toContain('Design B,');
    expect(designsOf(day, [posts.get(second.id)!])).toEqual(['🎨 تصميم B']);
    expect(turns()).toEqual({ n: 3 });
  });

  it('new image takes another image of the sector even when each one is in a post today (RV20-04)', async () => {
    const { day, posts, admin, db } = setup();
    await day.prepare();
    const first = posts.list()[0]!;
    expect(await admin.regenerate(first.id, 1)).toBe(`البوست ${first.id}: صورة جديدة`);
    expect(db.prepare('SELECT library_image FROM rendered_images WHERE file = ?').get(posts.get(first.id)!.image)).toEqual({ library_image: 'general/2.jpg' });
  });

  it('an image counts as used only once its post image is made: a failed render leaves the turn as it was (RV20-05)', async () => {
    let fail = false;
    const { day, posts, admin, db } = setup({
      images: ['1.jpg', '2.jpg', '3.jpg', '4.jpg'],
      render: async () => {
        if (fail) throw new Error('browser crashed');
        return { png: Buffer.from('png'), titleLines: 1 };
      },
    });
    await day.prepare();
    const uses = () => (db.prepare('SELECT image FROM image_usage ORDER BY id').all() as { image: string }[]).map((r) => r.image);
    const before = uses();
    const first = posts.list()[0]!;
    fail = true;
    await expect(admin.regenerate(first.id, 1)).rejects.toThrow('browser crashed');
    expect(uses()).toEqual(before);
    fail = false;
    await admin.regenerate(first.id, 1);
    expect(uses()).toEqual([...before, 'general/4.jpg']);
  });

  it('a tender passed over leaves the sectors mixed (RV20-06)', async () => {
    const money = (amount: number) => ({ amount, currency: 'جنيه' });
    const tenders = [
      tender({ id: 1, sector: 'قطاع أ', deposit: money(5000) }),
      tender({ id: 2, sector: 'قطاع ب', deposit: money(4000), title: TOO_LONG }),
      tender({ id: 3, sector: 'قطاع أ', deposit: money(3000) }),
      tender({ id: 4, sector: 'قطاع ب', deposit: money(2000) }),
    ];
    const { day, made } = setup({ tenders });
    expect(await day.prepare()).toBe(3);
    expect(made().map((p) => p.tender)).toEqual([1, 4, 3]);
  });

  it('a restart does not make the day again: its mark is in the database (RV20-07)', async () => {
    const { day, made, restart } = setup();
    await day.prepare();
    expect(await restart().prepare()).toBeNull();
    expect(made()).toHaveLength(3);
  });

  it('a post refused after the first was made saves none of the day, and the day stays to do (RV20-07)', async () => {
    let creates = 0;
    const { day, made, db } = setup({
      wrapPosts: (p) =>
        ({
          ...p,
          create: (ready: ReadyPost) => {
            if (++creates === 2) throw new PostRefused('مرفوض للتجربة');
            return p.create(ready);
          },
        }) as Posts,
    });
    await expect(day.prepare()).rejects.toThrow('مرفوض للتجربة');
    expect(made()).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM prepared_days').get()).toEqual({ n: 0 });
  });

  it("follows each platform's own count and times (RV20-07)", async () => {
    const rules = {
      ...RULES,
      postsPerDay: { telegram: 2, facebook: 1, instagram: 0, linkedin: 1, whatsapp: 0 },
      postTimes: { ...RULES.postTimes, telegram: ['09:00', '18:00'], facebook: ['12:00'], linkedin: ['08:00'] },
    };
    const { day, made } = setup({ rules });
    expect(await day.prepare()).toBe(2);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 09:00', 'facebook 12:00', 'linkedin 08:00'] },
      { tender: 102, targets: ['telegram 18:00'] },
    ]);
  });

  it('a time in the hour Cairo repeats when its clock goes back is given (RV20-07)', async () => {
    const tenders = FIVE.map((t) => ({ ...t, published_on: '2026-10-28', deadline: '2026-11-20' }));
    const rules = { ...RULES, postTimes: { ...RULES.postTimes, telegram: ['10:00', '14:30', '23:30'] } };
    const { day, posts } = setup({ tenders, rules, day: '2026-10-29' });
    expect(await day.prepare()).toBe(3);
    expect(posts.list()[2]!.targets.map((t) => `${t.platform} ${t.at}`)).toContain('telegram 2026-10-29T23:30');
  });

  it("the image shows the stored tender's numbers and dates, as the API sent them (ADR-003, RV20-07)", async () => {
    const { day, pages } = setup();
    await day.prepare();
    // The post shows only the hook, the city and the deadline (CNT-15): no deposit.
    expect(pages[0]).toContain('الثلاثاء 15 ديسمبر');
    expect(pages[0]).toContain('مناقصة تجريبية 101');
    expect(pages[0]).not.toContain('5,000');
  });
});

/** Three paid tenders in the site's order (highest deposit first, a deposit it does not send) */
const PAID = [201, 202, 203].map((id) => paidTender({ id }));

describe('CNT-07 paid teasers in the day posts', () => {
  it('makes every third post a paid teaser: the 20:00 post; LinkedIn and WhatsApp keep their one free post (ADR-024)', async () => {
    const { day, made, kinds, logged } = setup({ tenders: [...FIVE, ...PAID] });
    expect(await day.prepare()).toBe(3);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 10:00', 'facebook 10:00', 'instagram 10:00', 'linkedin 10:00', 'whatsapp 10:00'] },
      { tender: 102, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 201, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    expect(kinds()).toEqual(['101 free', '102 free', '201 paid']);
    expect(logged).toContain("Today's posts made: 3 (1 paid)");
  });

  it("a teaser's captions and image show none of the entity, deposit, booklet or details, and no subscriber wording (CNT-15)", async () => {
    const { day, posts, pages } = setup({ tenders: [...FIVE, ...PAID] });
    await day.prepare();
    const teaser = posts.list()[2]!;
    expect(teaser.captions.facebook).toBe(buildCaption({ ...PAID[0]!, public_url: trackedUrl(PAID[0]!.public_url, 'facebook') }, 'real').feed);
    for (const caption of Object.values(teaser.captions)) {
      expect(caption).toContain(TEASER_CTA);
      expect(caption).not.toMatch(/مشترك|اشترك/);
      expect(caption).not.toContain('جهة');
      expect(caption).not.toContain('💰');
    }
    // Each post renders its image, then its story (EXT-01): the teaser's are the 5th and 6th pages.
    for (const page of pages.slice(4, 6)) {
      expect(page).not.toMatch(/مشترك/);
      expect(page).toContain('مناقصة تجريبية 201');
      expect(page).not.toContain('جهة');
    }
  });

  it("takes paid tenders in the site's order with CNT-01's rules: in the window, deadline far enough, never posted, sectors mixed", async () => {
    const six = { ...RULES.postsPerDay, telegram: 6 };
    const rules = { ...RULES, postsPerDay: six, postTimes: { ...RULES.postTimes, telegram: ['10:00', '11:00', '12:00', '13:00', '14:00', '20:00'] } };
    const paid = [
      paidTender({ id: 301, deadline: '2026-11-30' }), // its deadline is too near
      paidTender({ id: 302, sector: 'قطاع أ' }),
      paidTender({ id: 303, sector: 'قطاع أ' }),
      paidTender({ id: 304, sector: 'قطاع ب' }),
      paidTender({ id: 305, published_on: '2026-11-20' }), // published before the window
    ];
    const { day, kinds } = setup({ tenders: [...FIVE, tender({ id: 106 }), ...paid], rules });
    await day.prepare();
    // The site's order gives 302 first; then 304, since 303 is of the sector just used.
    expect(kinds().filter((k) => k.endsWith('paid'))).toEqual(['302 paid', '304 paid']);
  });

  it('never takes a paid tender the last paid fetch did not return: the site no longer lists it', async () => {
    const { db, day, kinds } = setup({ tenders: [...FIVE, ...PAID] });
    db.prepare('UPDATE tenders SET site_rank = NULL WHERE id = 201').run();
    await day.prepare();
    expect(kinds()[2]).toBe('202 paid');
  });

  it('a teaser with no paid tender left takes a free one, and a free post with none left takes a paid one (ADR-024)', async () => {
    const noPaid = setup();
    await noPaid.day.prepare();
    expect(noPaid.kinds()).toEqual(['101 free', '102 free', '103 free']);

    const oneFree = setup({ tenders: [tender({ id: 101 }), ...PAID] });
    await oneFree.day.prepare();
    expect(oneFree.kinds()).toEqual(['101 free', '201 paid', '202 paid']);
  });

  it('makes no teaser with PAID_EVERY 0, even when the free tenders run out', async () => {
    const { day, kinds } = setup({ tenders: [tender({ id: 101 }), ...PAID], rules: { ...RULES, paidEvery: 0 } });
    expect(await day.prepare()).toBe(1);
    expect(kinds()).toEqual(['101 free']);
  });

  it("swap keeps the post's kind: a teaser gets the next paid tender, a free post never a paid one (ADR-024)", async () => {
    const { day, posts, admin } = setup({ tenders: [tender({ id: 101 }), tender({ id: 102 }), ...PAID.slice(0, 2)] });
    await day.prepare();
    const [first, , teaser] = posts.list();
    expect(await admin.swap(teaser!.id, 1)).toBe(`البوست ${teaser!.id} اتبدّل`);
    const swapped = posts.get(teaser!.id)!;
    expect(swapped).toMatchObject({ kind: 'paid', items: [{ kind: 'tender', id: '202' }] });
    expect(swapped.captions.telegram).toContain(TEASER_CTA);
    // No free tender is left: the free post is not given the paid one.
    await expect(admin.swap(first!.id, 1)).rejects.toThrow(new PostRefused(`مفيش بديل تاني للبوست ${first!.id}`));
    expect(posts.get(first!.id)!.items).toEqual(first!.items);
  });

  it('marks a teaser as paid for the admin, on the board and in the bot', async () => {
    const { day, posts } = setup({ tenders: [...FIVE, ...PAID] });
    await day.prepare();
    const [free, , teaser] = posts.list();
    expect(day.actions.describe!(teaser!)).toBe('🔒 مدفوعة · مناقصة 201 · قطاع تجريبي: مناقصة تجريبية 201 · 🎨 تصميم C · 🖼️ صورة من المكتبة: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)');
    expect(day.actions.describe!(free!)).toBe('مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · 🎨 تصميم A · 🖼️ صورة من المكتبة: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)');
  });

  it('FIX-07: gives the board free or paid, the number, the sector and the city as tags over the title', async () => {
    const { day, posts } = setup({ tenders: [...FIVE, ...PAID] });
    await day.prepare();
    const [free, , teaser] = posts.list();
    const note = { text: '🖼️ صورة من المكتبة: OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)' };
    expect(day.actions.headline!(teaser!)).toEqual({
      title: 'مناقصة تجريبية 201',
      tags: [{ text: '🔒 مدفوعة', strong: true }, { text: 'مناقصة 201' }, { text: 'قطاع تجريبي' }, { text: 'القاهرة' }, { text: '🎨 تصميم C' }, note],
    });
    expect(day.actions.headline!(free!)!.tags.slice(0, 2)).toEqual([{ text: 'مجانية' }, { text: 'مناقصة 101' }]);
  });

  it('refuses a paid tender that came with a hidden field: it is passed over and logged, the next one is taken', async () => {
    const leaked = paidTender({ id: 201, entity: 'جهة مسربة' });
    const { day, kinds, logged, pages } = setup({ tenders: [...FIVE, leaked, PAID[1]!] });
    await day.prepare();
    expect(kinds()[2]).toBe('202 paid');
    expect(logged).toContain('Paid tender 201 came with entity, which the site must never send for it: it is not posted');
    expect(pages.join('')).not.toContain('جهة مسربة');
  });
});

describe('CNT-07 review batch 21', () => {
  it("waits for today's paid fetch to end: not while it runs, nor after a stop; after a failure it makes the day (RV21-02)", async () => {
    for (const paidFetch of [null, 'stopped'] as const) {
      const { day, made } = setup({ tenders: [...FIVE, ...PAID], paidFetch });
      expect(await day.prepare(), String(paidFetch)).toBeNull();
      expect(made()).toEqual([]);
    }
    for (const paidFetch of ['failed', 'refused'] as const) {
      const { day } = setup({ paidFetch });
      expect(await day.prepare(), paidFetch).toBe(3);
    }
    // With teasers off, there is no paid fetch to wait for.
    const off = setup({ paidFetch: null, rules: { ...RULES, paidEvery: 0 } });
    expect(await off.day.prepare()).toBe(3);
  });

  it('shares one mix of sectors between the free and the paid posts of the day (RV21-03)', async () => {
    const tenders = [
      tender({ id: 101, sector: 'قطاع أ', deposit: { amount: 2000, currency: 'جنيه' } }),
      tender({ id: 102, sector: 'قطاع ب', deposit: { amount: 1000, currency: 'جنيه' } }),
      paidTender({ id: 201, sector: 'قطاع ب' }),
      paidTender({ id: 202, sector: 'قطاع ج' }),
    ];
    const { day, kinds } = setup({ tenders });
    await day.prepare();
    // The site puts 201 first, but its sector was just used by a free post while 202's is not used yet.
    expect(kinds()).toEqual(['101 free', '102 free', '202 paid']);
  });
});

/** A fake image API: each image is a whole JPG with the call's number in it; `fail` makes a call throw */
function fakeApi(fail: (call: number) => boolean = () => false) {
  const prompts: string[] = [];
  /** Each ask's size; undefined is the landscape scene */
  const sizes: (string | undefined)[] = [];
  const api: ImageApi = {
    async generate(prompt, size) {
      prompts.push(prompt);
      sizes.push(size);
      if (fail(prompts.length)) throw new ImageApiError('OpenAI answered 500');
      return Buffer.concat([JPG.subarray(0, -2), Buffer.from(`image ${prompts.length}`), JPG.subarray(-2)]);
    },
  };
  return { api, prompts, sizes };
}

describe('CNT-09 generated images in the day posts', () => {
  const generatedBy = (api: ImageApi, perDay = 10) => (db: Db, dataDir: string, log: Logger, now: () => Date) => createGeneratedImages({ db, dataDir, log, api, perDay, now });
  const shown = (db: Db) => db.prepare('SELECT tender_id, library_image, generated_image, fallback FROM rendered_images ORDER BY rowid').all();

  it("gives each of the day's posts its own image from the API, from the tender's prompt, and no library image", async () => {
    const { api, prompts } = fakeApi();
    const { day, posts, db, dataDir, pages } = setup({ generated: generatedBy(api) });
    await day.prepare();
    expect(prompts).toHaveLength(3);
    // The tender's prompt, its digits taken out (ADR-023).
    expect(prompts[0]).toBe(imagePrompt(FIVE[0]!));
    expect(prompts[0]).not.toContain('101');
    const files = [101, 102, 103].map((id) => path.join(dataDir, 'images', DAY, 'generated', `${id}.jpg`));
    expect(shown(db)).toEqual(files.map((file, i) => ({ tender_id: 101 + i, library_image: null, generated_image: file, fallback: null })));
    expect(readFileSync(files[0]!).toString('latin1')).toContain('image 1');
    // The post shows the generated image; the library is not used.
    expect(pages.at(-1)).toContain(`data:image/jpeg;base64,${readFileSync(files[2]!).toString('base64')}`);
    expect(db.prepare('SELECT COUNT(*) AS n FROM image_usage').get()).toEqual({ n: 0 });
    // The board says the AI made the scene (CNT-16).
    expect(day.actions.describe!(posts.list()[0]!)).toBe('مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · 🎨 تصميم A · 🤖 مشهد AI');
    expect(db.prepare('SELECT image_mode FROM rendered_images').all()).toEqual([{ image_mode: 'scene' }, { image_mode: 'scene' }, { image_mode: 'scene' }]);
  });

  it("takes library images once the day's cap is reached, and the board says so", async () => {
    const { api, prompts } = fakeApi();
    const { day, posts, db } = setup({ generated: generatedBy(api, 2) });
    await day.prepare();
    expect(prompts).toHaveLength(2);
    expect(shown(db)).toMatchObject([{ fallback: null }, { fallback: null }, { library_image: 'general/1.jpg', generated_image: null, fallback: 'cap' }]);
    expect(day.actions.describe!(posts.list()[2]!)).toBe('مناقصة 103 · قطاع تجريبي: مناقصة تجريبية 103 · 🎨 تصميم C · 🖼️ صورة من المكتبة: صور النهارده من OpenAI خلصت');
  });

  it('takes a library image when the API fails, and leaves the API alone for 10 minutes so no post waits on it again', async () => {
    const { api, prompts } = fakeApi((call) => call === 1);
    const { day, posts, db, at, admin, logged } = setup({ generated: generatedBy(api) });
    await day.prepare();
    // The first call failed: the other two posts did not ask.
    expect(prompts).toHaveLength(1);
    expect(shown(db)).toMatchObject([{ fallback: 'failed' }, { fallback: 'failed' }, { fallback: 'failed' }]);
    expect(day.actions.describe!(posts.list()[0]!)).toContain('🖼️ صورة من المكتبة: OpenAI ماردش بصورة');
    expect(logged.join('\n')).toContain('No generated image for tender 101');
    // After the pause, "new image" asks the API again.
    at('07:16');
    await admin.regenerate(posts.list()[0]!.id, 1);
    expect(prompts).toHaveLength(2);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, library_image: null, fallback: null });
  });

  it('asks the API for a new image on "new image", and a swap gives the new tender its own image', async () => {
    const { api, prompts } = fakeApi();
    const { day, posts, admin, db } = setup({ generated: generatedBy(api) });
    await day.prepare();
    const [first, second] = posts.list();
    await admin.regenerate(first!.id, 1);
    expect(posts.get(first!.id)!.image).not.toBe(first!.image);
    await admin.swap(second!.id, 1);
    expect(prompts).toHaveLength(5);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 104, library_image: null, fallback: null });
  });

  it('spends no image on a tender whose post cannot show its text', async () => {
    const { api, prompts } = fakeApi();
    const tenders = FIVE.map((t) => (t.id === 101 ? { ...t, title: TOO_LONG } : t));
    const { day, made } = setup({ tenders, generated: generatedBy(api) });
    await day.prepare();
    expect(made().map((m) => m.tender)).toEqual([102, 103, 104]);
    expect(prompts).toHaveLength(3);
    expect(prompts.some((p) => p.includes(TOO_LONG))).toBe(false);
  });

  it("pays for no image twice when the day's posts fail after their images were made: the retry uses them (RV23-01)", async () => {
    const { api, prompts } = fakeApi();
    let renders = 0;
    let crash = true;
    // Each post is rendered 4 times (its fit and its story's, then both with its image): the 7th render is the second
    // post with its image.
    const render: Renderer['render'] = async () => {
      if (++renders === 7 && crash) throw new Error('The browser crashed');
      return { png: Buffer.from(`png ${renders}`), titleLines: 2 };
    };
    const { day, posts, db, dataDir } = setup({ generated: generatedBy(api), render });
    await expect(day.prepare()).rejects.toThrow('The browser crashed');
    expect(prompts).toHaveLength(2);
    crash = false;
    expect(await day.prepare()).toBe(3);
    expect(prompts).toHaveLength(3);
    const showing = posts.list().map((p) => (db.prepare('SELECT generated_image FROM rendered_images WHERE file = ?').get(p.image) as { generated_image: string }).generated_image);
    expect(showing).toEqual([101, 102, 103].map((id) => path.join(dataDir, 'images', DAY, 'generated', `${id}.jpg`)));
  });

  it('pays for no image twice when "new image" fails after it was made, and gives it on the next ask (RV23-01, RV23-02)', async () => {
    const { api, prompts } = fakeApi();
    let crash = false;
    const render: Renderer['render'] = async () => {
      if (crash) throw new Error('The browser crashed');
      return { png: Buffer.from('png'), titleLines: 2 };
    };
    const { day, posts, admin, db, dataDir } = setup({ generated: generatedBy(api), render });
    await day.prepare();
    const first = posts.list()[0]!;
    crash = true;
    await expect(day.actions.regenerate!(first)).rejects.toThrow('The browser crashed');
    expect(prompts).toHaveLength(4);
    crash = false;
    await admin.regenerate(first.id, 1);
    expect(prompts).toHaveLength(4);
    const now = db.prepare('SELECT generated_image FROM rendered_images WHERE file = ?').get(posts.get(first.id)!.image);
    expect(now).toEqual({ generated_image: path.join(dataDir, 'images', DAY, 'generated', '101-2.jpg') });
    // Once shown, the next "new image" is a new one.
    await admin.regenerate(first.id, 2);
    expect(prompts).toHaveLength(5);
  });

  it('gives "new image" a library image once the cap is reached, without asking the API, and the board says why', async () => {
    const { api, prompts } = fakeApi();
    const { day, posts, admin, db } = setup({ generated: generatedBy(api, 3) });
    await day.prepare();
    const first = posts.list()[0]!;
    await admin.regenerate(first.id, 1);
    expect(prompts).toHaveLength(3);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, library_image: 'general/1.jpg', generated_image: null, fallback: 'cap' });
    expect(day.actions.describe!(posts.get(first.id)!)).toContain('🖼️ صورة من المكتبة: صور النهارده من OpenAI خلصت');
  });
});

describe('CNT-16 the image mode (ADR-059)', () => {
  const generatedBy = (api: ImageApi, perDay = 10) => (db: Db, dataDir: string, log: Logger, now: () => Date) => createGeneratedImages({ db, dataDir, log, api, perDay, now });
  const shown = (db: Db) => db.prepare('SELECT tender_id, library_image, generated_image, fallback, image_mode FROM rendered_images ORDER BY rowid').all();
  const frame = (html: string) => html.includes('<div class="frame">');

  it('CNT-16 template: never asks the image API, each post takes the design with a library image, and the board says so', async () => {
    const { api, prompts } = fakeApi();
    const { day, posts, db, pages, admin } = setup({ generated: generatedBy(api), imageMode: 'template' });
    await day.prepare();
    expect(prompts).toEqual([]);
    expect(shown(db)).toMatchObject([1, 2, 3].map(() => ({ generated_image: null, fallback: null, image_mode: 'template' })));
    // No fit is tried before the image: there is no image to pay for.
    expect(pages).toHaveLength(6);
    expect(day.actions.describe!(posts.list()[0]!)).toBe(`مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · 🎨 تصميم A · ${MODE_NOTES.template}`);
    // "New image" takes another library image, still without the API.
    const first = posts.list()[0]!;
    await admin.regenerate(first.id, 1);
    expect(posts.get(first.id)!.image).not.toBe(first.image);
    expect(prompts).toEqual([]);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, fallback: null, image_mode: 'template' });
  });

  it("CNT-16 full: the API makes each post's whole image, portrait, from its API values; the post and its story show it in the frame", async () => {
    const { api, prompts, sizes } = fakeApi();
    const { day, posts, db, dataDir, pages, sizes: rendered } = setup({ generated: generatedBy(api), imageMode: 'full' });
    await day.prepare();
    expect(prompts).toEqual(FIVE.slice(0, 3).map(fullImagePrompt));
    expect(sizes).toEqual([FULL_IMAGE_SIZE, FULL_IMAGE_SIZE, FULL_IMAGE_SIZE]);
    const files = [101, 102, 103].map((id) => path.join(dataDir, 'images', DAY, 'generated', `${id}-full.jpg`));
    expect(shown(db)).toEqual(files.map((file, i) => ({ tender_id: 101 + i, library_image: null, generated_image: file, fallback: null, image_mode: 'full' })));
    // Each post: its design's fit and its story's are tried first (the design is its fallback), then the frame twice.
    expect(pages.map(frame)).toEqual([1, 2, 3].flatMap(() => [false, false, true, true]));
    expect(rendered.slice(0, 4)).toEqual(['feed', 'story', 'feed', 'story']);
    expect(pages[3]).toContain('class="story"');
    expect(pages[2]).toContain(`data:image/jpeg;base64,${readFileSync(files[0]!).toString('base64')}`);
    expect(db.prepare('SELECT COUNT(*) AS n FROM image_usage').get()).toEqual({ n: 0 });
    // The admin is told to check the AI's words and numbers before approving; no design A, B or C (RV65-01).
    expect(day.actions.describe!(posts.list()[0]!)).toBe(`مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · ${MODE_NOTES.full}`);
    expect(day.actions.headline!(posts.list()[0]!)!.tags.at(-1)).toEqual({ text: MODE_NOTES.full, strong: true });
  });

  it('CNT-16 full: "new image" asks for a new whole image, and a swap gives the new tender its own', async () => {
    const { api, prompts, sizes } = fakeApi();
    const { day, posts, admin, db, dataDir } = setup({ generated: generatedBy(api), imageMode: 'full' });
    await day.prepare();
    const [first, second] = posts.list();
    await admin.regenerate(first!.id, 1);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, generated_image: path.join(dataDir, 'images', DAY, 'generated', '101-full-2.jpg'), image_mode: 'full' });
    await admin.swap(second!.id, 1);
    expect(prompts.at(-1)).toBe(fullImagePrompt(FIVE[3]!));
    expect(sizes).toHaveLength(5);
    expect(sizes.every((s) => s === FULL_IMAGE_SIZE)).toBe(true);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 104, image_mode: 'full' });
  });

  it("CNT-16 full: over the day's cap, failing or off, a post takes the design with a library image, and the board says why", async () => {
    const capped = setup({ generated: generatedBy(fakeApi().api, 1), imageMode: 'full' });
    await capped.day.prepare();
    expect(shown(capped.db)).toMatchObject([{ image_mode: 'full' }, { image_mode: 'template', fallback: 'cap', library_image: 'general/1.jpg' }, { image_mode: 'template', fallback: 'cap' }]);
    expect(capped.pages.map(frame)).toEqual([false, false, true, true, false, false, false, false]);
    expect(capped.day.actions.describe!(capped.posts.list()[1]!)).toContain(`🖼️ ${FALLBACK_NOTES.cap}`);
    expect(capped.day.actions.describe!(capped.posts.list()[1]!)).not.toContain(MODE_NOTES.full);

    const failing = setup({ generated: generatedBy(fakeApi(() => true).api), imageMode: 'full' });
    await failing.day.prepare();
    expect(shown(failing.db)).toMatchObject([1, 2, 3].map(() => ({ image_mode: 'template', fallback: 'failed' })));
    expect(failing.pages.some(frame)).toBe(false);

    const off = setup({ imageMode: 'full' });
    await off.day.prepare();
    expect(shown(off.db)).toMatchObject([1, 2, 3].map(() => ({ image_mode: 'template', fallback: 'off' })));
    expect(off.day.actions.describe!(off.posts.list()[0]!)).toContain(`🖼️ ${FALLBACK_NOTES.off}`);
  });

  it('CNT-16 full: spends no image on a tender whose fallback design cannot show its text', async () => {
    const { api, prompts } = fakeApi();
    const tenders = FIVE.map((t) => (t.id === 101 ? { ...t, title: TOO_LONG } : t));
    const { day, made } = setup({ tenders, generated: generatedBy(api), imageMode: 'full' });
    await day.prepare();
    expect(made().map((m) => m.tender)).toEqual([102, 103, 104]);
    expect(prompts).toHaveLength(3);
  });

  it('CNT-16 RV65-01: a whole AI image is its own look: no design A, B or C is recorded or shown for it', async () => {
    const { api } = fakeApi();
    const { day, posts, db, admin } = setup({ generated: generatedBy(api), imageMode: 'full' });
    const recorded = () => db.prepare('SELECT COUNT(*) AS n FROM post_designs').get();
    await day.prepare();
    expect(recorded()).toEqual({ n: 0 });
    const first = posts.list()[0]!;
    expect(day.actions.headline!(first)!.tags.some((t) => t.text.startsWith('🎨'))).toBe(false);
    await admin.regenerate(first.id, first.revision);
    expect(recorded()).toEqual({ n: 0 });
    expect(day.actions.describe!(posts.get(first.id)!)).toBe(`مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · ${MODE_NOTES.full}`);
  });

  it('CNT-16 RV65-02: a whole AI image that does not load gives its tender the design with a library image, made and on "new image"', async () => {
    const { api, prompts } = fakeApi();
    let broken = true;
    const render: Renderer['render'] = async (html) => {
      if (broken && frame(html)) throw new RenderError("The post cannot show its text: the AI's image did not load");
      return { png: Buffer.from('png'), titleLines: 2 };
    };
    const { day, posts, db, admin, made } = setup({ generated: generatedBy(api), imageMode: 'full', render });
    await day.prepare();
    // Not passed over: the template is the whole image's fallback (ADR-059).
    expect(made().map((m) => m.tender)).toEqual([101, 102, 103]);
    expect(shown(db)).toMatchObject([1, 2, 3].map(() => ({ library_image: expect.any(String), generated_image: null, fallback: 'failed', image_mode: 'template' })));
    const first = posts.list()[0]!;
    expect(day.actions.describe!(first)).toBe(`مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101 · 🎨 تصميم A · 🖼️ ${FALLBACK_NOTES.failed}`);
    // "New image" asks for a new whole image, not the broken one again; it does not load either.
    await admin.regenerate(first.id, first.revision);
    expect(prompts).toHaveLength(4);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, fallback: 'failed', image_mode: 'template' });
    // Once one loads, the post shows it.
    broken = false;
    await admin.regenerate(first.id, posts.get(first.id)!.revision);
    expect(prompts).toHaveLength(5);
    expect(shown(db).at(-1)).toMatchObject({ tender_id: 101, fallback: null, image_mode: 'full' });
  });

  it('CNT-16 RV65-03: an image made before CNT-16 takes its mode from what it shows: the AI scene, or the template', () => {
    const older = openDatabase(tempDir('older'));
    cleanup.push(() => older.close());
    runSchemaSteps(older, [ENGINE_SCHEMA, { ...TENDERS_SCHEMA, steps: TENDERS_SCHEMA.steps.filter((s) => s.step < 11) }]);
    const add = older.prepare("INSERT INTO rendered_images (file, tender_id, record, library_image, generated_image, fallback, rendered_at) VALUES (?, 1, '{}', ?, ?, ?, 'a')");
    add.run('scene.png', null, 'generated/1.jpg', null);
    add.run('library.png', 'general/1.jpg', null, null);
    add.run('capped.png', 'general/2.jpg', null, 'cap');
    runSchemaSteps(older, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
    expect(older.prepare('SELECT file, image_mode FROM rendered_images ORDER BY rowid').all()).toEqual([
      { file: 'scene.png', image_mode: 'scene' },
      { file: 'library.png', image_mode: 'template' },
      { file: 'capped.png', image_mode: 'template' },
    ]);
  });
});

describe('EXT-01 stories with the day posts (ADR-051, ADR-052)', () => {
  it("renders each post's story beside its image, with the same values laid out tall; Facebook and Instagram take it a minute after the post", async () => {
    const { day, posts, db, dataDir, pages, sizes, stories, libraryDir } = setup();
    expect(await day.prepare()).toBe(3);
    expect(sizes).toEqual(['feed', 'story', 'feed', 'story', 'feed', 'story']);
    const first = posts.list()[0]!;
    const { library_image } = db.prepare('SELECT library_image FROM rendered_images WHERE file = ?').get(first.image) as { library_image: string };
    // CNT-15: the first tender post takes the first design.
    const options = { entityNameMode: 'real' as const, image: path.join(libraryDir, library_image), design: 'a' as const };
    expect(pages.slice(0, 2)).toEqual([feedHtml(FIVE[0]!, options), storyHtml(FIVE[0]!, options)]);
    expect(posts.list().map((p) => p.storyImage)).toEqual([101, 102, 103].map((id) => path.join(dataDir, 'images', DAY, `${id}-story.png`)));
    expect(readFileSync(first.storyImage!, 'utf8')).toBe('png 1');
    expect(stories()).toEqual([
      ['facebook 10:01 prepared', 'instagram 10:01 prepared'],
      ['facebook 14:31 prepared', 'instagram 14:31 prepared'],
      ['facebook 20:01 prepared', 'instagram 20:01 prepared'],
    ]);
    // Only the post's own image is recorded: the story is drawn from it.
    expect(db.prepare('SELECT COUNT(*) AS n FROM rendered_images').get()).toEqual({ n: 3 });
  });

  it('the 09:00 digest has no image, so no story', async () => {
    const { day, posts } = setup({ rules: { ...RULES, digestSize: 5 } });
    await day.prepare();
    const digest = posts.list().find((p) => p.kind === DIGEST_KIND)!;
    expect(digest.storyImage).toBeNull();
    expect(digest.targets.map((t) => `${t.platform} ${t.format}`)).toEqual(['telegram feed']);
  });

  it('a post going to neither Facebook nor Instagram keeps its story image but takes no story', async () => {
    const rules = {
      ...RULES,
      postsPerDay: { telegram: 3, facebook: 0, instagram: 0, linkedin: 1, whatsapp: 1 },
      postTimes: { ...RULES.postTimes, facebook: [], instagram: [] },
    };
    const { day, posts, stories } = setup({ rules });
    await day.prepare();
    expect(stories()).toEqual([[], [], []]);
    expect(posts.list()[0]!.storyImage).not.toBeNull();
  });

  it('passes over a tender whose story cannot show its text, like its post, and writes none of its images', async () => {
    const render: Renderer['render'] = async (html, size) => {
      if (size === STORY_SIZE && html.includes('مناقصة تجريبية 101')) throw new RenderError('The story cannot show its text: the title is too long');
      return { png: Buffer.from('png'), titleLines: 2 };
    };
    const { day, made, logged, dataDir } = setup({ render });
    expect(await day.prepare()).toBe(3);
    expect(made().map((m) => m.tender)).toEqual([102, 103, 104]);
    expect(logged).toContain('Tender 101 was passed over: The story cannot show its text: the title is too long');
    expect(existsSync(path.join(dataDir, 'images', DAY, '101.png'))).toBe(false);
    expect(existsSync(path.join(dataDir, 'images', DAY, '101-story.png'))).toBe(false);
  });

  it("spends no generated image on a tender whose story cannot show its text: the story's fit is tried first", async () => {
    const { api, prompts } = fakeApi();
    const render: Renderer['render'] = async (html, size) => {
      if (size === STORY_SIZE && html.includes('مناقصة تجريبية 101')) throw new RenderError('The story cannot show its text');
      return { png: Buffer.from('png'), titleLines: 2 };
    };
    const { day, made } = setup({ render, generated: (db, dataDir, log, now) => createGeneratedImages({ db, dataDir, log, api, perDay: 10, now }) });
    await day.prepare();
    expect(made().map((m) => m.tender)).toEqual([102, 103, 104]);
    expect(prompts).toEqual([102, 103, 104].map((id) => imagePrompt(FIVE.find((t) => t.id === id)!)));
  });

  it('"new image" and a swap give the post a new story image beside the new image; the old files stay', async () => {
    const { day, posts, admin, dataDir } = setup({ images: ['1.jpg', '2.jpg', '3.jpg', '4.jpg'] });
    await day.prepare();
    const [first, second] = posts.list();
    await admin.regenerate(first!.id, 1);
    const renewed = posts.get(first!.id)!;
    expect(renewed.storyImage).toBe(path.join(dataDir, 'images', DAY, '101-2-story.png'));
    expect(renewed.image).toBe(path.join(dataDir, 'images', DAY, '101-2.png'));
    expect(existsSync(first!.storyImage!) && existsSync(renewed.storyImage!)).toBe(true);
    await admin.swap(second!.id, 1);
    expect(posts.get(second!.id)!.storyImage).toBe(path.join(dataDir, 'images', DAY, '104-story.png'));
    // The stories keep their times.
    expect(posts.get(second!.id)!.targets.filter((t) => t.format === 'story').map((t) => t.at.slice(11))).toEqual(['14:31', '14:31']);
  });
});

describe('EXT-03 the platform in the post links', () => {
  it("each platform's caption links to the tender with its own platform; nothing else in the caption changes", async () => {
    const { day, posts } = setup();
    await day.prepare();
    const [first] = posts.list();
    const url = FIVE[0]!.public_url;
    for (const [platform, caption] of Object.entries(first!.captions)) {
      const links = caption!.split('\n').filter((line) => line.startsWith('https://'));
      expect(links, platform).toEqual([`${url}?s=${platform}`]);
      expect(caption!.split(`${url}?s=${platform}`).join(url)).toBe(captionFor(buildCaption(FIVE[0]!, 'real'), platform as Platform));
    }
  });
});

describe('FIX-01 no post is offered with a caption over its platforms limits', () => {
  /** A title that makes the tender's caption on that platform exactly `length` characters */
  const titleFor = (base: Tender, platform: Platform, length: number): string => {
    const size = (n: number) => {
      const caption = buildCaption({ ...base, title: 'ا'.repeat(n), public_url: trackedUrl(base.public_url, platform) }, 'real');
      return captionFor(caption, platform).length;
    };
    const title = 'ا'.repeat(1 + (length - size(1)) / (size(2) - size(1)));
    expect(size(title.length)).toBe(length);
    return title;
  };
  const withTitle = (id: number, title: string) => FIVE.map((t) => (t.id === id ? { ...t, title } : t));

  it('FIX-01 passes over a tender whose WhatsApp caption is 1025 characters, and logs it; takes one at 1024', async () => {
    const over = setup({ tenders: withTitle(101, titleFor(FIVE[0]!, 'whatsapp', 1025)) });
    expect(await over.day.prepare()).toBe(3);
    expect(over.made().map((p) => p.tender)).toEqual([102, 103, 104]);
    expect(over.logged).toContain('Tender 101 was passed over: its whatsapp caption is 1025 characters, over the limit of 1024');
    // It was passed over before its image was asked for or drawn.
    expect(over.pages.some((html) => html.includes('ا'.repeat(500)))).toBe(false);

    const fits = setup({ tenders: withTitle(101, titleFor(FIVE[0]!, 'whatsapp', 1024)) });
    expect(await fits.day.prepare()).toBe(3);
    expect(fits.made().map((p) => p.tender)).toEqual([101, 102, 103]);
    expect(fits.posts.list()[0]!.captions.whatsapp).toHaveLength(1024);
  });

  it('FIX-01 a swap passes over a tender whose caption is over a platform limit, and gives the next', async () => {
    const { day, posts, admin, logged } = setup({ tenders: withTitle(104, titleFor(FIVE[3]!, 'telegram', 1025)) });
    await day.prepare();
    const second = posts.list()[1]!;
    expect(await admin.swap(second.id, 1)).toBe(`البوست ${second.id} اتبدّل`);
    expect(posts.get(second.id)!.items).toEqual([{ kind: 'tender', id: '105' }]);
    expect(logged).toContain('Tender 104 was passed over: its telegram caption is 1025 characters, over the limit of 1024');
  });

  it("FIX-01 the digest leaves tenders off its end until it fits Telegram's 4096, and logs it", async () => {
    const long = 'ا'.repeat(2000);
    const tenders = FIVE.map((t) => (t.id >= 104 ? { ...t, title: long } : t));
    expect(buildDigestCaption(tenders).length).toBeGreaterThan(4096);
    expect(buildDigestCaption(tenders.slice(0, 4)).length).toBeLessThanOrEqual(4096);
    const { day, posts, logged } = setup({ tenders, rules: { ...RULES, digestSize: 5 } });
    expect(await day.prepare()).toBe(4);
    const digest = posts.list().find((p) => p.kind === DIGEST_KIND)!;
    expect(digest.items.map((i) => i.id)).toEqual(['101', '102', '103', '104']);
    expect(logged).toContain("The 09:00 digest left out 1 tender: its caption was over Telegram's limit of 4096");
    // The tender left out is not counted as posted.
    expect(posts.itemsInPosts('tender').has('105')).toBe(false);
  });
});

describe('FIX-01 review batch 40 (day posts)', () => {
  it('RV40-02 a swap checks only the platforms the post still goes to', async () => {
    const tenders = FIVE.map((t) => (t.id === 104 ? { ...t, title: 'ا'.repeat(1100) } : t));
    const { day, posts, admin } = setup({ tenders });
    await day.prepare();
    const second = posts.list()[1]!;
    // Telegram (1024) is taken off; Facebook and Instagram take the long caption.
    posts.setPlatforms(second.id, 1, ['facebook', 'instagram'], 'board');
    expect(await admin.swap(second.id, 2)).toBe(`البوست ${second.id} اتبدّل`);
    expect(posts.get(second.id)!.items).toEqual([{ kind: 'tender', id: '104' }]);
  });

  it('RV40-03 no digest when fewer than 3 tenders fit in 4096; the day posts are saved', async () => {
    const tenders = FIVE.map((t) => ({ ...t, title: 'ا'.repeat(1400) }));
    expect(buildDigestCaption(tenders.slice(0, 3)).length).toBeGreaterThan(4096);
    const rules = {
      ...RULES,
      digestSize: 5,
      postsPerDay: { telegram: 0, facebook: 3, instagram: 3, linkedin: 0, whatsapp: 0 },
      postTimes: { ...RULES.postTimes, telegram: [], linkedin: [], whatsapp: [] },
    };
    const { day, posts, logged } = setup({ tenders, rules });
    expect(await day.prepare()).toBe(3);
    expect(posts.list().map((p) => p.kind)).not.toContain(DIGEST_KIND);
    expect(logged).toContain("No 09:00 digest: 3 tenders' caption is over Telegram's limit of 4096");
  });
});

describe('APR-07 the day posts and a platform switched off on the board (ADR-046)', () => {
  it('are made without a platform switched off, and the log says it was left out', async () => {
    const { day, made, posts, logged } = setup();
    posts.setPlatformSwitch('facebook', false);
    posts.setPlatformSwitch('linkedin', false);
    expect(await day.prepare()).toBe(3);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 10:00', 'instagram 10:00', 'whatsapp 10:00'] },
      { tender: 102, targets: ['telegram 14:30', 'instagram 14:30'] },
      { tender: 103, targets: ['telegram 20:00', 'instagram 20:00'] },
    ]);
    expect(Object.keys(posts.list()[0]!.captions).sort()).toEqual(['instagram', 'telegram', 'whatsapp']);
    expect(logged.at(-1)).toContain('; switched off on the board, so left out: facebook, linkedin');
  });

  it('with Telegram switched off, make no digest and say why', async () => {
    const { day, posts, logged } = setup({ rules: { ...RULES, digestSize: 5 } });
    posts.setPlatformSwitch('telegram', false);
    expect(await day.prepare()).toBe(3);
    expect(posts.list().some((p) => p.kind === DIGEST_KIND)).toBe(false);
    expect(posts.list().flatMap((p) => p.targets.map((t) => t.platform))).not.toContain('telegram');
    expect(logged.at(-1)).toContain('; no 09:00 digest (Telegram is switched off)');
  });

  it('with every platform switched off, the day waits: no post, no browser, not marked done; made once one is on, for the times still open (ADR-047)', async () => {
    const { day, posts, browsers, db, made, logged, at } = setup();
    for (const p of ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const) posts.setPlatformSwitch(p, false);
    expect(await day.prepare()).toBeNull();
    expect(await day.prepare()).toBeNull();
    expect(browsers.opened).toBe(0);
    expect(db.prepare('SELECT 1 FROM prepared_days').get()).toBeUndefined();
    expect(logged).toEqual(["Today's posts wait: every platform is switched off on the board; they are made once one is on, for the times still open"]);
    at('12:00');
    posts.setPlatformSwitch('telegram', true);
    expect(await day.prepare()).toBe(2);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 14:30'] },
      { tender: 102, targets: ['telegram 20:00'] },
    ]);
  });

  it('every platform switched off while the images are made: the day waits too (ADR-047)', async () => {
    let turn = () => {};
    const { day, posts, db } = setup({ onRender: () => turn() });
    turn = () => {
      for (const p of ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const) posts.setPlatformSwitch(p, false);
    };
    expect(await day.prepare()).toBeNull();
    expect(posts.list()).toEqual([]);
    expect(db.prepare('SELECT 1 FROM prepared_days').get()).toBeUndefined();
    turn = () => {};
    posts.setPlatformSwitch('facebook', true);
    expect(await day.prepare()).toBe(3);
  });

  it('with only the digest on Telegram, the day waits while Telegram is off, and makes the digest once it is on (RV51-03)', async () => {
    const rules = { ...RULES, postsPerDay: { telegram: 0, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 }, digestSize: 5 };
    const { day, posts, db } = setup({ rules });
    for (const p of ['telegram', 'facebook', 'instagram', 'linkedin', 'whatsapp'] as const) posts.setPlatformSwitch(p, false);
    expect(await day.prepare()).toBeNull();
    expect(db.prepare('SELECT 1 FROM prepared_days').get()).toBeUndefined();
    posts.setPlatformSwitch('telegram', true);
    expect(await day.prepare()).toBe(1);
    expect(posts.list().map((p) => p.kind)).toEqual([DIGEST_KIND]);
  });

  it('turned on later, a post made before keeps its platforms', async () => {

    const other = setup();
    other.posts.setPlatformSwitch('facebook', false);
    await other.day.prepare();
    other.posts.setPlatformSwitch('facebook', true);
    expect(other.posts.list()[0]!.targets.map((t) => t.platform)).not.toContain('facebook');
  });

  it('with the platforms of the most posts switched off, the day has fewer posts, and no paid teaser before its place (RV48-04)', async () => {
    const { day, posts, made, kinds, pages } = setup({ tenders: [...FIVE, ...PAID] });
    for (const p of ['telegram', 'facebook', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    expect(await day.prepare()).toBe(1);
    expect(made()).toEqual([{ tender: 101, targets: ['linkedin 10:00', 'whatsapp 10:00'] }]);
    expect(kinds()).toEqual(['101 free']);
    // The post and its story.
    expect(pages).toHaveLength(2);
  });

  it('the paid teaser keeps its place with LinkedIn and WhatsApp switched off (RV48-04)', async () => {
    const { day, posts, made, kinds } = setup({ tenders: [...FIVE, ...PAID] });
    posts.setPlatformSwitch('linkedin', false);
    posts.setPlatformSwitch('whatsapp', false);
    expect(await day.prepare()).toBe(3);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 10:00', 'facebook 10:00', 'instagram 10:00'] },
      { tender: 102, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 201, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    expect(kinds()).toEqual(['101 free', '102 free', '201 paid']);
  });

  it('a platform switched off while the images are made is left out of them, and a post with no platform left is not made (RV48-02)', async () => {
    let turn = () => {};
    const { day, posts, made, logged } = setup({ rules: { ...RULES, digestSize: 5 }, onRender: () => turn() });
    turn = () => {
      for (const p of ['telegram', 'facebook', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    };
    expect(await day.prepare()).toBe(1);
    expect(made()).toEqual([{ tender: 101, targets: ['linkedin 10:00', 'whatsapp 10:00'] }]);
    expect(Object.keys(posts.list()[0]!.captions).sort()).toEqual(['linkedin', 'whatsapp']);
    expect(posts.list().some((p) => p.kind === DIGEST_KIND)).toBe(false);
    expect(logged.at(-1)).toBe("Today's posts made: 1; no 09:00 digest (Telegram is switched off); switched off on the board, so left out: telegram, facebook, instagram");
  });
});

describe('CNT-11 the line asking to follow the other platforms, in the day posts', () => {
  const FOLLOW: Config['follow'] = {
    telegram: { url: 'https://t.me/TenderEgyptEG', name: '@TenderEgyptEG' },
    facebook: { url: 'https://www.facebook.com/TenderEgypt', name: 'TenderEgypt' },
    instagram: { url: 'https://www.instagram.com/tenderegypt', name: '@tenderegypt' },
    linkedin: { url: 'https://www.linkedin.com/company/tenderegypt', name: null },
    whatsapp: { url: 'https://whatsapp.com/channel/0029Va', name: null },
  };

  it("CNT-11 each platform's caption, free and paid, carries that platform's own line; the digest carries Telegram's", async () => {
    const { day, posts } = setup({ tenders: [...FIVE, ...PAID], rules: { ...RULES, digestSize: 3, follow: FOLLOW } });
    await day.prepare();
    const singles = posts.list().filter((p) => p.kind !== DIGEST_KIND);
    expect(singles.map((p) => p.kind)).toContain('paid');
    for (const post of singles) {
      for (const [platform, caption] of Object.entries(post.captions) as [Platform, string][]) {
        expect(caption.split('\n'), `${post.id} ${platform}`).toContain(followLine(platform, FOLLOW));
      }
    }
    const digest = posts.list().find((p) => p.kind === DIGEST_KIND)!;
    expect(digest.captions.telegram!.endsWith(`\n${followLine('telegram', FOLLOW)}`)).toBe(true);
  });

  it("CNT-20 with the page listing every platform, every caption but Instagram's, free and paid, and the digest end with that one link", async () => {
    const hub: Config['follow'] = { ...FOLLOW, hub: 'https://linktr.ee/tenderegypt' };
    const { day, posts } = setup({ tenders: [...FIVE, ...PAID], rules: { ...RULES, digestSize: 3, follow: hub } });
    await day.prepare();
    const singles = posts.list().filter((p) => p.kind !== DIGEST_KIND);
    expect(singles.map((p) => p.kind)).toContain('paid');
    const seen = new Set<Platform>();
    for (const post of singles) {
      for (const [platform, caption] of Object.entries(post.captions) as [Platform, string][]) {
        seen.add(platform);
        const lines = caption.split('\n');
        if (platform === 'instagram') {
          expect(lines, `${post.id} ${platform}`).toContain(followLine('instagram', FOLLOW));
          expect(caption).not.toContain('linktr.ee');
        } else {
          expect(lines, `${post.id} ${platform}`).toContain('تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt');
          expect(caption).not.toContain('تابعنا كمان على');
        }
        // The site's link and the WhatsApp contact stay as they are.
        expect(caption).toContain(`s=${platform}`);
        expect(caption).toContain('wa.me/');
      }
    }
    expect([...seen].sort()).toEqual(['facebook', 'instagram', 'linkedin', 'telegram', 'whatsapp']);
    const digest = posts.list().find((p) => p.kind === DIGEST_KIND)!;
    expect(digest.captions.telegram!.endsWith('\nتابعنا على كل منصاتنا: https://linktr.ee/tenderegypt')).toBe(true);
  });

  it('CNT-11 the line counts in the limits (FIX-01): a tender whose WhatsApp caption fits only without it is passed over', async () => {
    const line = followLine('whatsapp', FOLLOW)!;
    const base = FIVE[0]!;
    const size = (title: string) => buildCaption({ ...base, title, public_url: trackedUrl(base.public_url, 'whatsapp') }, 'real').whatsapp.length;
    const title = `${base.title} ${'ب'.repeat(1024 - size(base.title) - line.length - 1)}`;
    expect(size(title) + line.length + 1).toBe(1025);
    const tenders = FIVE.map((t) => (t.id === 101 ? { ...t, title } : t));
    const { day, made, logged } = setup({ tenders, rules: { ...RULES, follow: FOLLOW } });
    await day.prepare();
    expect(made().map((p) => p.tender)).toEqual([102, 103, 104]);
    expect(logged).toContain('Tender 101 was passed over: its whatsapp caption is 1025 characters, over the limit of 1024');
  });

  it("RV56-03 the digest that fits Telegram's 4096 only without the line leaves a tender off its end", async () => {
    const line = followLine('telegram', FOLLOW)!;
    const pad = 4096 - line.length - buildDigestCaption(FIVE).length;
    const tenders = FIVE.map((t, i) => ({ ...t, title: `${t.title}${'ا'.repeat(Math.floor(pad / 5) + (i === 4 ? pad % 5 : 0))}` }));
    expect(buildDigestCaption(tenders).length).toBe(4096 - line.length);
    expect(buildDigestCaption(tenders, line).length).toBe(4097);
    const rules = {
      ...RULES,
      digestSize: 5,
      follow: FOLLOW,
      postsPerDay: { telegram: 0, facebook: 3, instagram: 3, linkedin: 0, whatsapp: 0 },
      postTimes: { ...RULES.postTimes, telegram: [], linkedin: [], whatsapp: [] },
    };
    const { day, posts, logged } = setup({ tenders, rules });
    await day.prepare();
    const digest = posts.list().find((p) => p.kind === DIGEST_KIND)!;
    expect(digest.items.map((i) => i.id)).toEqual(['101', '102', '103', '104']);
    expect(digest.captions.telegram).toBe(buildDigestCaption(tenders.slice(0, 4), line));
    expect(logged).toContain("The 09:00 digest left out 1 tender: its caption was over Telegram's limit of 4096");
  });
});

describe('CNT-14 the alt text of a day post (ADR-053)', () => {
  it("is made with the post from its tender, takes the swapped-in tender's, and stays with a new image", async () => {
    const { day, posts, admin } = setup({ images: ['1.jpg', '2.jpg', '3.jpg', '4.jpg'] });
    await day.prepare();
    const [first, second] = posts.list();
    expect(first!.altText).toBe(buildAltText(FIVE[0]!, 'real'));
    await admin.swap(second!.id, 1);
    expect(posts.get(second!.id)!.altText).toBe(buildAltText(FIVE[3]!, 'real'));
    await admin.regenerate(first!.id, 1);
    expect(posts.get(first!.id)!.altText).toBe(buildAltText(FIVE[0]!, 'real'));
  });
});

describe('CNT-17 the caption mode in the day posts (ADR-059, ADR-062)', () => {
  /** The AI's opening for a fixture tender: only its own values, the deadline as the template writes it */
  const aiLines = (id: number) => ['🚀 فرصة جديدة في القاهرة', `مناقصة عامة لمناقصة تجريبية ${id}`, '📅 آخر موعد: الثلاثاء 15 ديسمبر 2026'];
  /** A fake text API answering `answer(tender id)`, and the tenders it was asked for */
  const fakeText = (answer: (id: number) => string[] | Error = aiLines) => {
    const asked: number[] = [];
    const api: TextApi = {
      write: async (_instructions, input) => {
        const id = Number(/مناقصة تجريبية (\d+)/u.exec(input)![1]);
        asked.push(id);
        const answered = answer(id);
        if (answered instanceof Error) throw answered;
        return answered.join('\n');
      },
    };
    return { api, asked };
  };
  const captionedBy = (api: TextApi | null) => (db: Db, log: Logger, now: () => Date) =>
    createAiCaptions({ db, log, api, model: 'gpt-6.1-terra', perDay: 30, entityNameMode: 'real', now });
  const tenderOf = (post: Post) => FIVE.find((t) => t.id === Number(post.items[0]!.id))!;
  /** The tender's caption on a platform, opened with `opening` (the template's when null) */
  const expected = (t: Tender, platform: Platform, opening: string[] | null, follow: Config['follow'] | undefined = undefined) =>
    captionFor(buildCaption({ ...t, public_url: trackedUrl(t.public_url, platform) }, 'real', followLine(platform, follow), opening), platform);

  it("CNT-17 ai: one ask per tender, and every platform's caption opens with its lines; the rest and the alt text stay the program's", async () => {
    const { api, asked } = fakeText();
    const { day, posts, admin } = setup({ captionMode: 'ai', captioned: captionedBy(api) });
    await day.prepare();
    expect(asked).toEqual([101, 102, 103]);
    for (const post of posts.list()) {
      const t = tenderOf(post);
      expect(Object.keys(post.captions).length).toBeGreaterThan(0);
      for (const [platform, caption] of Object.entries(post.captions) as [Platform, string][]) {
        expect(caption, `${t.id} ${platform}`).toBe(expected(t, platform, aiLines(t.id)));
      }
      expect(post.altText).toBe(buildAltText(t, 'real'));
      // The admin is told to read the AI's words and numbers before approving.
      expect(day.actions.describe!(post).endsWith(` · ${AI_CAPTION_NOTE}`)).toBe(true);
      expect(day.actions.headline!(post)!.tags.at(-1)).toEqual({ text: AI_CAPTION_NOTE, strong: true });
    }
    // "New image" keeps the caption and asks nothing; a swap's new tender gets its own ask.
    const [first, second] = posts.list();
    await admin.regenerate(first!.id, 1);
    expect(posts.get(first!.id)!.captions).toEqual(first!.captions);
    await admin.swap(second!.id, 1);
    expect(asked).toEqual([101, 102, 103, 104]);
    expect(posts.get(second!.id)!.captions.telegram).toBe(expected(FIVE[3]!, 'telegram', aiLines(104)));
  });

  it('APR-15: with APPROVAL=off a caption the AI wrote does not hold its post: it goes out on its checks, the note stays a warning (ADR-059, ADR-082)', async () => {
    const { api } = fakeText();
    const { day, posts } = setup({ captionMode: 'ai', captioned: captionedBy(api) });
    await day.prepare();
    const all = posts.list();
    expect(all).toHaveLength(3);
    for (const post of all) {
      expect(day.actions.describe!(post).endsWith(` · ${AI_CAPTION_NOTE}`)).toBe(true);
      expect(day.holds(post)).toBeNull();
    }
  });

  it('CNT-17 template: never asks, the captions are the template\'s and the board says nothing of the caption', async () => {
    const { api, asked } = fakeText();
    const { day, posts } = setup({ captionMode: 'template', captioned: captionedBy(api) });
    await day.prepare();
    expect(asked).toEqual([]);
    for (const post of posts.list()) {
      for (const [platform, caption] of Object.entries(post.captions) as [Platform, string][]) expect(caption).toBe(expected(tenderOf(post), platform, null));
      expect(day.actions.describe!(post)).not.toContain('كابشن');
    }
  });

  it('CNT-17 RV66-13: failing, refused or off, a post takes the template caption and the board says why, a refused one which check', async () => {
    const cases: [TextApi | null, string][] = [
      [fakeText(() => new TextApiError('OpenAI answered 500')).api, CAPTION_FALLBACK_NOTES.failed],
      // The deposit is not among the values the AI is given (ADR-003): its number sends the caption back.
      [fakeText((id) => [...aiLines(id), `التأمين ${FIVE.find((t) => t.id === id)!.deposit!.amount} جنيه`]).api, `${CAPTION_FALLBACK_NOTES.rejected} (${OPENING_CHECK_NOTES.number})`],
      [fakeText((id) => [...aiLines(id), 'تابعنا على t.me/x']).api, `${CAPTION_FALLBACK_NOTES.rejected} (${OPENING_CHECK_NOTES.link})`],
      [null, CAPTION_FALLBACK_NOTES.off],
    ];
    for (const [api, note] of cases) {
      const { day, posts } = setup({ captionMode: 'ai', captioned: captionedBy(api) });
      await day.prepare();
      expect(posts.list()).toHaveLength(3);
      for (const post of posts.list()) {
        for (const [platform, caption] of Object.entries(post.captions) as [Platform, string][]) expect(caption, note).toBe(expected(tenderOf(post), platform, null));
        expect(day.actions.describe!(post).endsWith(` · ✍️ ${note}`), note).toBe(true);
        expect(day.actions.headline!(post)!.tags.at(-1)).toEqual({ text: `✍️ ${note}` });
      }
    }
    // After a failure the API is left alone: one ask, not three.
    const failing = fakeText(() => new TextApiError('OpenAI answered 500'));
    await setup({ captionMode: 'ai', captioned: captionedBy(failing.api) }).day.prepare();
    expect(failing.asked).toEqual([101]);
  });

  it("CNT-17 ai: an opening that takes a caption over its platform's limit gives the template's, which fits (FIX-01)", async () => {
    const followWith = (n: number): Config['follow'] => ({
      telegram: { url: `https://t.me/${'a'.repeat(n)}`, name: '@TenderEgyptEG' },
      facebook: { url: null, name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
    });
    const longer = (id: number) => [...aiLines(id), 'ا'.repeat(300)];
    const t = FIVE[0]!;
    // The first post, the only one on WhatsApp, has its template caption there at the limit exactly.
    const pad = 1024 - expected(t, 'whatsapp', null, followWith(0)).length;
    const follow = followWith(pad);
    expect(expected(t, 'whatsapp', null, follow)).toHaveLength(1024);
    expect(expected(t, 'whatsapp', longer(101), follow).length).toBeGreaterThan(1024);
    const { api, asked } = fakeText(longer);
    const { day, posts } = setup({ captionMode: 'ai', captioned: captionedBy(api), rules: { ...RULES, follow } });
    await day.prepare();
    expect(asked).toEqual([101, 102, 103]);
    const [first, second] = posts.list();
    expect(first!.captions.whatsapp).toBe(expected(t, 'whatsapp', null, follow));
    expect(first!.captions.telegram).toBe(expected(t, 'telegram', null, follow));
    expect(day.actions.describe!(first!).endsWith(` · ✍️ ${CAPTION_FALLBACK_NOTES.long}`)).toBe(true);
    // The others are not on WhatsApp: their AI captions fit.
    expect(second!.captions.telegram).toBe(expected(FIVE[1]!, 'telegram', longer(102), follow));
    expect(day.actions.describe!(second!).endsWith(` · ${AI_CAPTION_NOTE}`)).toBe(true);
  });

  it('RV66-11: the AI is not asked for a post no longer to be offered: its platforms switched off while the images were made', async () => {
    const { api, asked } = fakeText();
    let turn = () => {};
    const { day, posts, made } = setup({ captionMode: 'ai', captioned: captionedBy(api), onRender: () => turn() });
    turn = () => {
      for (const p of ['telegram', 'facebook', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    };
    await day.prepare();
    expect(made().map((m) => m.tender)).toEqual([101]);
    expect(asked).toEqual([101]);
    expect(posts.list()[0]!.captions.linkedin).toBe(expected(FIVE[0]!, 'linkedin', aiLines(101)));
  });

  it('RV66-12: after a switch to CAPTION_MODE=template, a post the AI wrote is still marked to be read; a template one says nothing', async () => {
    // Tender 102's opening is refused: its post has the template caption.
    const { api } = fakeText((id) => (id === 102 ? [...aiLines(id), 'التأمين 4000 جنيه'] : aiLines(id)));
    const { day, posts, restart } = setup({ captionMode: 'ai', captioned: captionedBy(api) });
    await day.prepare();
    // The reader is made again as the program makes it, on the new connection, with the key still set (RV67-06).
    const settings = { captionMode: 'template', captions: { apiKey: 'sk-test', model: 'gpt-6.1-terra', perDay: 30 }, entityNameMode: 'real' } as const;
    const later = restart('template', (db, log) => programCaptions(settings, db, log, () => api));
    const [first, second] = posts.list();
    expect(later.actions.describe!(first!).endsWith(` · ${AI_CAPTION_NOTE}`)).toBe(true);
    expect(later.actions.headline!(first!)!.tags.at(-1)).toEqual({ text: AI_CAPTION_NOTE, strong: true });
    expect(day.actions.describe!(second!)).toContain(CAPTION_FALLBACK_NOTES.rejected);
    expect(later.actions.describe!(second!)).not.toContain('كابشن');
  });

  it('RV67-02: the switches and the times are read again before each ask: a post closed while an earlier one was asked is not asked', async () => {
    let switchOff = () => {};
    const { api, asked } = fakeText((id) => {
      if (id === 101) switchOff();
      return aiLines(id);
    });
    const { day, posts, made } = setup({ captionMode: 'ai', captioned: captionedBy(api) });
    switchOff = () => {
      for (const p of ['telegram', 'facebook', 'instagram'] as const) posts.setPlatformSwitch(p, false);
    };
    await day.prepare();
    expect(asked).toEqual([101]);
    expect(made().map((m) => m.tender)).toEqual([101]);

    // While 101 is asked the clock reaches 14:29: the 10:00 and 14:30 posts' approvals close (APR-13), the 20:00 one's is open.
    let late = () => {};
    const timed = fakeText((id) => {
      if (id === 101) late();
      return aiLines(id);
    });
    const other = setup({ captionMode: 'ai', captioned: captionedBy(timed.api) });
    late = () => other.at('14:29');
    await other.day.prepare();
    expect(timed.asked).toEqual([101, 103]);
    expect(other.made().map((m) => m.tender)).toEqual([103]);
  });

  it("RV67-01: a swap's AI caption must fit every platform the post still holds open, one switched off too: else the template's", async () => {
    // Only the Telegram follow link is set, padded so the WhatsApp template captions of 101 and 104 fit, at the limit.
    const followWith = (n: number): Config['follow'] => ({
      telegram: { url: `https://t.me/${'a'.repeat(n)}`, name: '@TenderEgyptEG' },
      facebook: { url: null, name: null },
      instagram: { url: null, name: null },
      linkedin: { url: null, name: null },
      whatsapp: { url: null, name: null },
    });
    const t = FIVE[3]!;
    const follow = followWith(1024 - Math.max(...[FIVE[0]!, t].map((x) => expected(x, 'whatsapp', null, followWith(0)).length)));
    const longer = [...aiLines(104), 'ا'.repeat(300)];
    expect(captionOver('whatsapp', expected(t, 'whatsapp', longer, follow), true)).not.toBeNull();
    const { api, asked } = fakeText((id) => (id === 104 ? longer : aiLines(id)));
    const { day, posts, admin } = setup({ captionMode: 'ai', captioned: captionedBy(api), rules: { ...RULES, follow } });
    await day.prepare();
    const post = posts.list().find((p) => p.targets.some((target) => target.platform === 'whatsapp'))!;
    // The lines fit every platform of the post but WhatsApp.
    for (const p of new Set(post.targets.map((target) => target.platform))) {
      if (p !== 'whatsapp') expect(captionOver(p, expected(t, p, longer, follow), true), p).toBeNull();
    }
    posts.setPlatformSwitch('whatsapp', false);
    await admin.swap(post.id, 1);
    expect(asked).toEqual([101, 102, 103, 104]);
    const swapped = posts.get(post.id)!;
    expect(swapped.items[0]!.id).toBe('104');
    expect(swapped.captions.whatsapp).toBe(expected(t, 'whatsapp', null, follow));
    expect(swapped.captions.telegram).toBe(expected(t, 'telegram', null, follow));
    expect(day.actions.describe!(swapped).endsWith(` · ✍️ ${CAPTION_FALLBACK_NOTES.long}`)).toBe(true);
  });
});

describe('APR-15 a post the program does not approve by itself (ADR-077, ADR-082)', () => {
  const generatedBy = (api: ImageApi, perDay = 10) => (db: Db, dataDir: string, log: Logger, now: () => Date) => createGeneratedImages({ db, dataDir, log, api, perDay, now });

  it('APR-15: a post whose whole image the AI made waits for the admin, with why; a design over the cap, or any other post, does not', async () => {
    const full = setup({ generated: generatedBy(fakeApi().api, 1), imageMode: 'full' });
    await full.day.prepare();
    const [made, capped] = full.posts.list();
    expect(full.day.holds(made!)).toBe(FULL_IMAGE_HOLD);
    expect(full.day.holds(capped!)).toBeNull();
    // An image the day posts did not render (one the admin uploaded) is the admin's own.
    expect(full.day.holds({ ...made!, image: 'own/1.png' })).toBeNull();

    const template = setup({ generated: generatedBy(fakeApi().api), imageMode: 'template' });
    await template.day.prepare();
    expect(template.posts.list().map((p) => template.day.holds(p))).toEqual([null, null, null]);
  });
});
