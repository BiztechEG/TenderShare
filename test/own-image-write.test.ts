import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBoardServer } from '../src/engine/board/server.ts';
import { createPosts } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

// A disk that fills while the admin's own image is written: part of the file is there, then the write fails.
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const writeFileSync: typeof fs.writeFileSync = (file, data, options) => {
    if (typeof file === 'string' && path.basename(path.dirname(file)) === 'own') {
      fs.writeFileSync(file, 'part');
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    fs.writeFileSync(file, data, options);
  };
  return { ...fs, default: { ...fs, writeFileSync }, writeFileSync };
});

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const done of cleanup.splice(0).reverse()) await done();
});

function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc(height * (1 + width)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('APR-08 the admin puts their own image on a post', () => {
  it('leaves no part of the file and the post as it was when the write fails (RV57-02)', async () => {
    const posts = createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    const dir = mkdtempSync(path.join(tmpdir(), 'tendershare-own-'));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const made = path.join(dir, 'made.png');
    writeFileSync(made, png(10, 10));
    const imageDir = path.join(dir, 'own');
    const app = buildBoardServer({ version: 't', posts, imageDir, log: { info: () => {}, warn: () => {}, error: () => {} } as never });
    cleanup.push(() => app.close());
    const id = posts.create(ready({ image: made }));

    const form = new FormData();
    form.append('revision', '1');
    form.append('image', new Blob([new Uint8Array(png(1080, 1080))]), 'mine.png');
    const request = new Request('http://127.0.0.1:4300/', { method: 'POST', body: form });
    const res = await app.inject({
      method: 'POST',
      url: `/posts/${id}/own-image`,
      headers: { 'content-type': request.headers.get('content-type')!, 'hx-request': 'true', origin: 'http://127.0.0.1:4300' },
      payload: Buffer.from(await request.arrayBuffer()),
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('flash err');
    expect(existsSync(imageDir) ? readdirSync(imageDir) : []).toEqual([]);
    const post = posts.get(id)!;
    expect(post.revision).toBe(1);
    expect(post.image).toBe(made);
  });
});
