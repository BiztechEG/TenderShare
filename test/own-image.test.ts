import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildBoardServer, MAX_IMAGE_BYTES } from '../src/engine/board/server.ts';
import { checkImage, fitsInstagram, imageFileInfo, imageInfo } from '../src/engine/image.ts';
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

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A whole PNG of this size (8-bit grey, all black), padded to `size` bytes by a text chunk when asked */
function png(width: number, height: number, size?: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth; colour type 0 (grey), compression, filter and interlace 0
  const parts = [PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(height * (1 + width))))];
  const end = chunk('IEND', Buffer.alloc(0));
  const used = parts.reduce((n, p) => n + p.length, 0) + end.length;
  if (size !== undefined && size > used) parts.push(chunk('tEXt', Buffer.alloc(Math.max(0, size - used - 12), 0x61)));
  return Buffer.concat([...parts, end]);
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A PNG's first bytes only: its signature and IHDR, with no image data */
function pngHead(width: number, height: number): Buffer {
  return png(width, height).subarray(0, 33);
}

/**
 * A JPEG made of its segments: an optional EXIF orientation, APP segments of `padding` bytes, a baseline frame (SOF0)
 * of this stored size, a scan and its end
 */
function jpeg(width: number, height: number, orientation?: number, order: 'II' | 'MM' = 'II', padding = 0): Buffer {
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
    parts.push(segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])));
  }
  // A JFIF APP0 before the frame, as most files have
  parts.push(segment(0xe0, Buffer.from([0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])));
  // A colour profile or the like, as large as asked, in segments of at most 64 KB
  for (let left = padding; left > 0; left -= 65000) parts.push(segment(0xe2, Buffer.alloc(Math.min(left, 65000))));
  parts.push(jpegFrame(width, height));
  parts.push(segment(0xda, Buffer.from([0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00])), Buffer.alloc(64, 0x55), Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}
function segment(marker: number, data: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
}
function jpegFrame(width: number, height: number): Buffer {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  return sof;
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

  it('takes a whole PNG or JPEG only: its size from the header is not enough (RV57-01)', () => {
    expect(checkImage(png(1080, 1350))).toEqual({ type: 'png', width: 1080, height: 1350 });
    expect(checkImage(jpeg(1600, 900))).toEqual({ type: 'jpeg', width: 1600, height: 900 });
    expect(checkImage(jpeg(4032, 3024, 6))).toEqual({ type: 'jpeg', width: 3024, height: 4032 });
    // The header alone reads, but is not an image
    expect(imageInfo(pngHead(1080, 1350))).toEqual({ type: 'png', width: 1080, height: 1350 });
    expect(checkImage(pngHead(1080, 1350))).toBeNull();
    // A PNG cut short, one with a chunk changed (its CRC no longer matches), one with no image data, one whose data is not zlib
    const whole = png(100, 100);
    expect(checkImage(whole.subarray(0, whole.length - 12))).toBeNull();
    const changed = Buffer.from(whole);
    changed[40] = changed[40]! ^ 0xff;
    expect(checkImage(changed)).toBeNull();
    const ihdr = whole.subarray(8, 33);
    expect(checkImage(Buffer.concat([PNG_SIGNATURE, ihdr, chunk('IEND', Buffer.alloc(0))]))).toBeNull();
    expect(checkImage(Buffer.concat([PNG_SIGNATURE, ihdr, chunk('IDAT', Buffer.from('not zlib at all')), chunk('IEND', Buffer.alloc(0))]))).toBeNull();
    // Image data of the wrong size for its header: a 100×100 header over 10×10 data
    expect(checkImage(Buffer.concat([PNG_SIGNATURE, ihdr, png(10, 10).subarray(33)]))).toBeNull();
    // JPEG: header only, cut before its end, a frame whose length is wrong, a scan with no frame
    const frame = jpegFrame(1600, 900);
    expect(checkImage(Buffer.concat([Buffer.from([0xff, 0xd8]), frame, Buffer.from([0xff, 0xd9])]))).toBeNull();
    const j = jpeg(1600, 900);
    const scan = j.subarray(j.indexOf(Buffer.from([0xff, 0xda])));
    expect(checkImage(j.subarray(0, j.length - 2))).toBeNull();
    const shortFrame = Buffer.from(frame);
    shortFrame.writeUInt16BE(2, 2);
    expect(checkImage(Buffer.concat([Buffer.from([0xff, 0xd8]), shortFrame, scan]))).toBeNull();
    expect(checkImage(Buffer.concat([Buffer.from([0xff, 0xd8]), scan]))).toBeNull();
  });

  it('reads the size of a JPEG whose frame comes after its first megabyte (RV57-03)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-image-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(path.join(dir, 'big.jpg'), jpeg(1000, 2000, undefined, 'II', 1_300_000));
    expect(imageFileInfo(path.join(dir, 'big.jpg'))).toEqual({ type: 'jpeg', width: 1000, height: 2000 });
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

  it('refuses a post with one platform open and another publishing, published or unknown, removing the file it saved (RV57-04)', async () => {
    for (const state of ['publishing', 'published', 'unknown']) {
      const { db, posts, id, made, upload, saved } = setup();
      posts.approve(id, 1, 'board', 'board');
      db.prepare("UPDATE post_targets SET state = ? WHERE post_id = ? AND platform = 'facebook'").run(state, id);
      const events = posts.events([id]).get(id)!.length;
      const res = await upload(png(1080, 1080));
      expect(res.body, state).toContain('محتواه مبقاش ينفع يتغيّر');
      const post = posts.get(id)!;
      expect(post.revision).toBe(1);
      expect(post.image).toBe(made);
      expect(post.targets.find((t) => t.platform === 'telegram')!.state).toBe('approved');
      expect(posts.events([id]).get(id)!.length).toBe(events);
      expect(saved(), state).toEqual([]);
    }
  });

  it('refuses a header with no image after it, as not an image (RV57-01)', async () => {
    const { posts, id, upload, saved } = setup();
    expect((await upload(pngHead(1080, 1350))).body).toContain('الملف ده مش صورة PNG ولا JPEG');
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

  it('still warns after a reload for a JPEG whose frame comes after its first megabyte (RV57-03)', async () => {
    const { app, upload } = setup(onInstagram);
    expect((await upload(jpeg(1000, 2000, undefined, 'II', 1_300_000), 1, 'big.jpg')).body).toContain('مش مناسب لإنستجرام');
    expect((await app.inject({ method: 'GET', url: '/' })).body).toContain('مقاس الصورة 1000×2000 مش مناسب لإنستجرام');
  });

  it('warns when Instagram is added to a post whose image does not fit', async () => {
    const { app, posts, id, upload } = setup();
    await upload(png(1000, 2000));
    posts.setPlatforms(id, 2, ['telegram', 'facebook', 'instagram'], 'board');
    expect((await app.inject({ method: 'GET', url: '/' })).body).toContain('مقاس الصورة 1000×2000 مش مناسب لإنستجرام');
  });
});
