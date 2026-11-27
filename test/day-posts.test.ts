import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { adminActions } from '../src/engine/posts/actions.ts';
import { createPosts, PostRefused } from '../src/engine/posts/posts.ts';
import { buildCaption } from '../src/tenders/content/caption.ts';
import { createDayPosts } from '../src/tenders/day-posts.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { TENDER_KINDS } from '../src/tenders/kinds.ts';
import { RenderError, type Renderer } from '../src/tenders/render/feed.ts';
import type { Tender } from '../src/tenders/site/tender.ts';
import { tender } from './fixtures/tenders.ts';

// A whole JPG as far as the library checks it (start and end markers).
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0x11, 0x22, 0xff, 0xd9]);
/** The title of a tender whose post the fake renderer cannot show whole */
const TOO_LONG = 'عنوان مايظهرش كامل';
const DAY = '2026-11-27';

const RULES: Pick<Config, 'postsPerDay' | 'postTimes' | 'skippedTenderTypes' | 'entityNameMode'> = {
  postsPerDay: { telegram: 3, facebook: 3, instagram: 3, linkedin: 1, whatsapp: 1 },
  postTimes: {
    telegram: ['10:00', '14:30', '20:00'],
    facebook: ['10:00', '14:30', '20:00'],
    instagram: ['10:00', '14:30', '20:00'],
    linkedin: ['10:00'],
    whatsapp: ['10:00'],
  },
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

function setup(options: { tenders?: Tender[]; fetched?: boolean; at?: string; images?: string[]; render?: Renderer['render'] } = {}) {
  const dataDir = tempDir('day-posts');
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  const store = db.prepare('INSERT INTO tenders (id, access, published_on, deadline, record, first_fetched_at, last_fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const t of options.tenders ?? FIVE) store.run(t.id, t.access, t.published_on, t.deadline, JSON.stringify(t), 'a', 'a');
  const fetch = db.prepare("INSERT INTO tender_fetches (day, started_at, finished_at, access, since, outcome, tries) VALUES (?, 'a', 'a', 'free', '2026-11-25', ?, 1)");
  fetch.run(DAY, 'failed');
  if (options.fetched ?? true) fetch.run(DAY, 'ok');

  let clock = new Date(`${DAY}T${options.at ?? '07:05'}`);
  const posts = createPosts(db, { kinds: TENDER_KINDS, now: () => clock });
  const browsers = { opened: 0, closed: 0 };
  const renderer = async (): Promise<Renderer> => {
    browsers.opened++;
    return {
      render:
        options.render ??
        (async (html) => {
          if (html.includes(TOO_LONG)) throw new RenderError('The post cannot show its text: the title is too long');
          return { png: Buffer.from(`png ${browsers.opened}`), titleLines: 2 };
        }),
      close: async () => {
        browsers.closed++;
      },
    };
  };
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const day = createDayPosts({ db, posts, log, dataDir, rules: RULES, libraryDir: library(options.images ?? ['1.jpg', '2.jpg', '3.jpg']), renderer, now: () => clock });
  const made = () => posts.list().map((p) => ({ tender: Number(p.items[0]!.id), targets: p.targets.map((t) => `${t.platform} ${t.at.slice(11)}`) }));
  return {
    db,
    dataDir,
    posts,
    day,
    browsers,
    logged,
    made,
    admin: adminActions(posts, day.actions, 'board'),
    at: (time: string) => {
      clock = new Date(`${DAY}T${time}`);
    },
  };
}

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
    const caption = buildCaption(FIVE[0]!, 'real');
    expect(first!.captions).toEqual({ telegram: caption.telegram, facebook: caption.feed, instagram: caption.feed, linkedin: caption.feed, whatsapp: caption.feed });
    expect(first!.captions.facebook).toContain('5,000');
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
    const { day, made, logged } = setup({ at: '09:30' });
    expect(await day.prepare()).toBe(2);
    expect(made()).toEqual([
      { tender: 101, targets: ['telegram 14:30', 'facebook 14:30', 'instagram 14:30'] },
      { tender: 102, targets: ['telegram 20:00', 'facebook 20:00', 'instagram 20:00'] },
    ]);
    expect(logged).toContain("Today's posts made: 2; 1 whose times had passed were dropped");
  });

  it('a day started after its last slot closed makes no post, opens no browser, and is done', async () => {
    const { day, made, db, browsers } = setup({ at: '19:30' });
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
    const caption = buildCaption(FIVE[3]!, 'real');
    expect(swapped).toMatchObject({ revision: 2, items: [{ kind: 'tender', id: '104' }], captions: { telegram: caption.telegram, facebook: caption.feed, instagram: caption.feed } });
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
    expect(day.actions.describe!(posts.list()[0]!)).toBe('مناقصة 101 · قطاع تجريبي: مناقصة تجريبية 101');
  });
});
