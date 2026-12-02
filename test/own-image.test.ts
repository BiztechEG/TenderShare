import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildBoardServer, MAX_IMAGE_BYTES } from '../src/engine/board/server.ts';
import { fitsInstagram, imageFileInfo, imageInfo } from '../src/engine/image.ts';
import { createPosts, type ReadyPost } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const cleanup: (() => unknown)[] = [];
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'Africa/Cairo';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

/** A PNG's first bytes: its signature and IHDR with this size (enough for the board to read it) */
function png(width: number, height: number, size = 64): Buffer {
  const b = Buffer.alloc(Math.max(size, 33));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

/** A JPEG's first segments: an optional EXIF orientation, then a baseline frame (SOF0) of this stored size */
function jpeg(width: number, height: number, orientation?: number, order: 'II' | 'MM' = 'II'): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  if (orientation !== undefined) {
    const tiff = Buffer.alloc(26);
    tiff.write(order, 0, 'latin1');
    const u16 = (v: number, at: number) => (order === 'II' ? tiff.writeUInt16LE(v, at) : tiff.writeUInt16BE(v, at));
    const u32 = (v: number, at: number) => (order === 'II' ? tiff.writeUInt32LE(v, at) : tiff.writeUInt32BE(v, at));
    u16(42, 2);
    u32(8, 4);
    u16(1, 8); // one entry
    u16(0x0112, 10);
    u16(3, 12); // SHORT
    u32(1, 14);
    u16(orientation, 18);
    const data = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(data.length + 2, 2);
    parts.push(head, data);
  }
  // A JFIF APP0 before the frame, as most files have
  parts.push(Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]));
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  parts.push(sof, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

describe('APR-08 image type and size from the content', () => {
  it('reads a PNG and a JPEG by their bytes, whatever their name', () => {
    expect(imageInfo(png(1080, 1350))).toEqual({ type: 'png', width: 1080, height: 1350 });
    expect(imageInfo(jpeg(1600, 900))).toEqual({ type: 'jpeg', width: 1600, height: 900 });
  });

  it('swaps a JPEG turned by its camera (EXIF orientation 6 or 8), in either byte order', () => {
    expect(imageInfo(jpeg(4032, 3024, 6))).toEqual({ type: 'jpeg', width: 3024, height: 4032 });
    expect(imageInfo(jpeg(4032, 3024, 8, 'MM'))).toEqual({ type: 'jpeg', width: 3024, height: 4032 });
    expect(imageInfo(jpeg(4032, 3024, 1))).toEqual({ type: 'jpeg', width: 4032, height: 3024 });
  });

  it('refuses anything else: text, a GIF, a cut PNG, a JPEG with no frame', () => {
    expect(imageInfo(Buffer.from('not an image at all, just text'))).toBeNull();
    expect(imageInfo(Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1'))).toBeNull();
    expect(imageInfo(png(10, 10).subarray(0, 20))).toBeNull();
    expect(imageInfo(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it('reads a file from its first bytes; a missing file is null', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-image-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(path.join(dir, 'a.jpg'), png(800, 1000));
    expect(imageFileInfo(path.join(dir, 'a.jpg'))).toEqual({ type: 'png', width: 800, height: 1000 });
    expect(imageFileInfo(path.join(dir, 'none.png'))).toBeNull();
  });

  it('fits Instagram from 4:5 to 1.91:1, both ends included', () => {
    expect(fitsInstagram({ width: 1080, height: 1350 })).toBe(true);
    expect(fitsInstagram({ width: 1080, height: 1351 })).toBe(false);
    expect(fitsInstagram({ width: 1910, height: 1000 })).toBe(true);
    expect(fitsInstagram({ width: 1911, height: 1000 })).toBe(false);
    expect(fitsInstagram({ width: 1000, height: 1000 })).toBe(true);
  });
});

function setup(over: Partial<ReadyPost> = {}, withDir = true) {
  const db = postsDb();
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
  const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-own-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const made = path.join(dir, 'made.png');
  writeFileSync(made, png(1080, 1350));
  const imageDir = path.join(dir, 'images', 'own');
  const app = buildBoardServer({ version: 't', posts, ...(withDir ? { imageDir } : {}) });
  cleanup.push(() => app.close());
  const id = posts.create(ready({ image: made, ...over }));
  /** The board's upload as htmx sends it: a form with the file */
  const upload = async (bytes: Buffer | null, revision = posts.get(id)!.revision, name = 'mine.png') => {
    const form = new FormData();
    form.append('revision', String(revision));
    form.append('image', bytes === null ? new Blob([]) : new Blob([new Uint8Array(bytes)]), bytes === null ? '' : name);
    const request = new Request('http://127.0.0.1:4300/', { method: 'POST', body: form });
    return app.inject({
      method: 'POST',
      url: `/posts/${id}/own-image`,
      headers: { 'content-type': request.headers.get('content-type')!, 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
      payload: Buffer.from(await request.arrayBuffer()),
    });
  };
  const saved = () => (existsSync(imageDir) ? readdirSync(imageDir) : []);
  return { db, posts, app, id, made, imageDir, upload, saved };
}

describe('APR-08 the admin puts their own image on a post', () => {
  it('shows "صورة من عندك" beside "صورة جديدة" on a waiting and an approved post, only when the board keeps images', async () => {
    const { app, posts, id } = setup();
    const first = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(first).toContain(`hx-post="/posts/${id}/own-image"`);
    expect(first).toContain('hx-encoding="multipart/form-data"');
    expect(first).toContain('accept="image/png,image/jpeg"');
    posts.approve(id, 1, 'board', 'board');
    const approved = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(approved).toContain(`hx-post="/posts/${id}/own-image"`);

    const none = setup({}, false);
    expect((await none.app.inject({ method: 'GET', url: '/' })).body).not.toContain('own-image');
  });

  it('keeps the image in the data folder; the post gets a new revision and waits for approval again', async () => {
    const { posts, id, made, imageDir, upload, saved } = setup();
    posts.approve(id, 1, 'board', 'board');
    const bytes = png(1080, 1080, 500);
    const res = await upload(bytes);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('صورتك اتحطت (1080×1080) ومستنية موافقتك');
    const post = posts.get(id)!;
    expect(post.revision).toBe(2);
    expect(post.targets.map((t) => t.state)).toEqual(['prepared', 'prepared']);
    expect(post.image).not.toBe(made);
    expect(path.dirname(post.image)).toBe(imageDir);
    expect(post.image).toMatch(new RegExp(`post-${id}-[0-9a-f]{8}\\.png$`));
    expect(readFileSync(post.image).equals(bytes)).toBe(true);
    expect(saved()).toHaveLength(1);
    // The made image stays where it was; the board shows the new one
    expect(existsSync(made)).toBe(true);
    expect(res.body).toContain(`/posts/${id}/image?r=2`);
  });

  it('keeps a JPEG as .jpg whatever its name, and serves it as JPEG', async () => {
    const { app, posts, id, upload } = setup();
    expect((await upload(jpeg(1200, 1000), 1, 'photo.png')).statusCode).toBe(200);
    expect(posts.get(id)!.image).toMatch(/\.jpg$/);
    const image = await app.inject({ method: 'GET', url: `/posts/${id}/image` });
    expect(image.headers['content-type']).toBe('image/jpeg');
  });

  it('refuses a file that is not a PNG or JPEG by its content, even named .png, and keeps nothing', async () => {
    const { posts, id, upload, saved } = setup();
    const res = await upload(Buffer.from('<html>not an image</html>'), 1, 'evil.png');
    expect(res.body).toContain('الملف ده مش صورة PNG ولا JPEG');
    expect(res.body).toContain('flash err');
    expect(posts.get(id)!.revision).toBe(1);
    expect(saved()).toEqual([]);
  });

  it('refuses an image over 8 MB with the reason, whether the form passes the body limit or not', async () => {
    const { posts, id, upload, saved } = setup();
    // Just over 8 MB: read, then refused by its size
    const just = await upload(png(1080, 1080, MAX_IMAGE_BYTES + 1));
    expect(just.statusCode).toBe(200);
    expect(just.body).toContain('الصورة أكبر من 8 ميجا');
    // Far over: refused by the body's size before it is read, still with the board and the reason
    const far = await upload(png(1080, 1080, MAX_IMAGE_BYTES + 200 * 1024));
    expect(far.statusCode).toBe(200);
    expect(far.body).toContain('الصورة أكبر من 8 ميجا');
    expect(far.body).toContain('<main id="board">');
    expect(posts.get(id)!.revision).toBe(1);
    expect(saved()).toEqual([]);
    // Exactly 8 MB is taken
    expect((await upload(png(1080, 1080, MAX_IMAGE_BYTES))).body).toContain('صورتك اتحطت');
  });

  it('refuses no file, a stale revision (removing the file it saved) and a post with nothing open', async () => {
    const { db, posts, id, upload, saved } = setup();
    expect((await upload(null)).body).toContain('اختار صورة PNG أو JPEG الأول');
    const stale = await upload(png(1080, 1080), 7);
    expect(stale.body).toContain('اتغيّر من ساعة ما فتحته');
    expect(saved()).toEqual([]);
    db.prepare("UPDATE post_targets SET state = 'published' WHERE post_id = ?").run(id);
    expect((await upload(png(1080, 1080))).body).toContain('مفيهوش منصة مستنية الموافقة أو متوافق عليها');
    expect(posts.get(id)!.revision).toBe(1);
    expect(saved()).toEqual([]);
  });

  it('refuses an upload not sent from the board page (no htmx header)', async () => {
    const { app, id } = setup();
    const res = await app.inject({ method: 'POST', url: `/posts/${id}/own-image`, headers: { 'content-type': 'multipart/form-data; boundary=x' }, payload: '--x--' });
    expect(res.statusCode).toBe(403);
  });

  it('records in the post history that the admin put their own image (APR-06)', async () => {
    const { app, posts, id, upload } = setup();
    await upload(png(1200, 1000));
    const event = posts.events([id]).get(id)!.find((e) => e.action === 'own image');
    expect(event).toMatchObject({ source: 'board', revision: 2, detail: { type: 'png', width: 1200, height: 1000 } });
    const history = (await app.inject({ method: 'GET', url: '/history?day=2026-11-27' })).body;
    expect(history).toContain('الأدمن حط صورة من عنده من البورد (1200×1000)');
  });
});

describe('APR-08 the board warns when the image does not fit Instagram', () => {
  const onInstagram = {
    targets: [
      { platform: 'telegram' as const, at: '2026-11-27T10:00' },
      { platform: 'instagram' as const, at: '2026-11-27T10:00' },
    ],
  };

  it('warns, without refusing, on the upload and on the post while it goes to Instagram', async () => {
    const { app, posts, id, upload } = setup(onInstagram);
    const res = await upload(png(1000, 2000));
    expect(res.body).toContain('صورتك اتحطت (1000×2000)');
    expect(res.body).toContain('مقاس الصورة 1000×2000 مش مناسب لإنستجرام');
    expect(posts.get(id)!.revision).toBe(2);
    const board = (await app.inject({ method: 'GET', url: '/' })).body;
    expect(board).toContain('<p class="warn">⚠️ مقاس الصورة 1000×2000 مش مناسب لإنستجرام');
    // Approved, it shows on its side line
    posts.approve(id, 2, 'board', 'board');
    expect((await app.inject({ method: 'GET', url: '/' })).body).toContain('⚠️ مقاس إنستجرام');
  });

  it('says nothing when the image fits, or the post does not go to Instagram', async () => {
    const fits = setup(onInstagram);
    expect((await fits.upload(png(1080, 1350))).body).not.toContain('مش مناسب لإنستجرام');
    const notThere = setup();
    expect((await notThere.upload(png(1000, 2000))).body).not.toContain('مش مناسب لإنستجرام');
    expect((await notThere.app.inject({ method: 'GET', url: '/' })).body).not.toContain('مش مناسب لإنستجرام');
  });

  it('warns when Instagram is added to a post whose image does not fit', async () => {
    const { app, posts, id, upload } = setup();
    await upload(png(1000, 2000));
    posts.setPlatforms(id, 2, ['telegram', 'facebook', 'instagram'], 'board');
    expect((await app.inject({ method: 'GET', url: '/' })).body).toContain('مقاس الصورة 1000×2000 مش مناسب لإنستجرام');
  });
});
