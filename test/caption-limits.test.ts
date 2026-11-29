import { describe, expect, it } from 'vitest';
import { CAPTION_LIMITS, captionOver, captionProblem } from '../src/engine/caption-limits.ts';
import type { Platform } from '../src/engine/platforms.ts';
import { createPosts, PostRefused } from '../src/engine/posts/posts.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

const text = (n: number) => 'ا'.repeat(n);
const tags = (n: number) => Array.from({ length: n }, (_, i) => `#وسم${i}`).join(' ');

describe('FIX-01 each platform caption limit', () => {
  const photo: [Platform, number][] = [
    ['telegram', 1024],
    ['facebook', 63_206],
    ['instagram', 2200],
    ['linkedin', 3000],
    ['whatsapp', 1024],
  ];

  it.each(photo)('FIX-01 a %s caption with a photo fits at %i characters and not one more', (platform, limit) => {
    expect(CAPTION_LIMITS[platform].characters).toBe(limit);
    expect(captionOver(platform, text(limit), true)).toBeNull();
    expect(captionOver(platform, text(limit + 1), true)).toEqual({ of: 'characters', count: limit + 1, limit, image: true });
  });

  it('FIX-01 a Telegram text message (no image) fits at 4096 characters and not one more', () => {
    expect(captionOver('telegram', text(4096), false)).toBeNull();
    expect(captionProblem('telegram', text(4097), false)).toBe('الرسالة 4097 حرف، وتليجرام بياخد 4096 بس: قصّرها');
  });

  it('FIX-01 an Instagram caption fits with 30 hashtags and not 31', () => {
    expect(captionOver('instagram', tags(30), true)).toBeNull();
    expect(captionProblem('instagram', tags(31), true)).toBe('الكابشن فيه 31 هاشتاج، وإنستجرام بياخد 30 بس');
    // Only Instagram counts hashtags.
    expect(captionOver('facebook', tags(31), true)).toBeNull();
  });

  it('FIX-01 the note says the length and the limit', () => {
    expect(captionProblem('telegram', text(1025), true)).toBe('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره');
    expect(captionProblem('whatsapp', text(1025), true)).toBe('الكابشن 1025 حرف، وواتساب بياخد 1024 بس: قصّره');
    expect(captionProblem('linkedin', text(3000), true)).toBeNull();
  });
});

describe('FIX-01 the posts refuse a caption over its platform limit', () => {
  const setup = () => createPosts(postsDb(), { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
  const refusal = (work: () => unknown): Error => {
    try {
      work();
    } catch (err) {
      return err as Error;
    }
    throw new Error('not refused');
  };

  it('FIX-01 a post is not made with a caption over one of its platforms limits, and is at the limit', () => {
    const posts = setup();
    const over = refusal(() => posts.create(ready({ captions: { telegram: text(1025), facebook: 'x' } })));
    expect(over).toBeInstanceOf(PostRefused);
    expect(over.message).toBe('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره');
    expect(posts.list()).toEqual([]);
    expect(posts.create(ready({ captions: { telegram: text(1024), facebook: 'x' } }))).toBeGreaterThan(0);
    // A post with no image is a Telegram text message: 4096.
    expect(posts.create(ready({ image: '', items: [{ kind: 'tender', id: '502' }], captions: { telegram: text(4096) }, targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] }))).toBeGreaterThan(0);
  });

  it('FIX-01 a caption edit over the limit is refused with its length and the limit; one at the limit is saved', () => {
    const posts = setup();
    const id = posts.create(ready());
    const over = refusal(() => posts.setCaption(id, 1, 'telegram', text(1025), 'board'));
    expect(over).toBeInstanceOf(PostRefused);
    expect(over.message).toBe('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره');
    expect(posts.get(id)!.revision).toBe(1);
    // Counted once trimmed, as it is saved.
    posts.setCaption(id, 1, 'telegram', `  ${text(1024)}\r\n`, 'board');
    expect(posts.get(id)!.captions.telegram).toBe(text(1024));
  });

  it('FIX-01 a platform added to a post is refused when its caption is over its limit', () => {
    const posts = setup();
    const id = posts.create(ready({ captions: { telegram: 'x', facebook: 'x', instagram: tags(31) } }));
    const over = refusal(() => posts.setPlatforms(id, 1, ['telegram', 'facebook', 'instagram'], 'board'));
    expect(over).toBeInstanceOf(PostRefused);
    expect(over.message).toBe('الكابشن فيه 31 هاشتاج، وإنستجرام بياخد 30 بس');
    expect(posts.get(id)!.targets.map((t) => t.platform)).toEqual(['telegram', 'facebook']);
  });

  it('FIX-01 new content (a swap) is refused when a caption is over its platform limit', () => {
    const posts = setup();
    const id = posts.create(ready());
    const over = refusal(() => posts.replaceContent(id, 1, { captions: { telegram: 'x', facebook: text(63_207) } }, 'idea', 'item swapped'));
    expect(over).toBeInstanceOf(PostRefused);
    expect(over.message).toBe('الكابشن 63207 حرف، وفيسبوك بياخد 63206 بس: قصّره');
    expect(posts.get(id)!.revision).toBe(1);
  });
});

describe('FIX-01 review batch 40', () => {
  const setup = () => {
    const db = postsDb();
    const posts = createPosts(db, { kinds: TEST_KINDS, now: () => new Date('2026-11-27T06:00:00Z') });
    // A caption saved before FIX-01, or given to a target that was not open, can be over its platform's limit.
    const saveCaptions = (id: number, captions: Record<string, string>) => db.prepare('UPDATE posts SET captions = ? WHERE id = ?').run(JSON.stringify(captions), id);
    return { db, posts, saveCaptions };
  };

  it('RV40-01 approval is refused while a caption waiting for it is over its platform limit', () => {
    const { posts, saveCaptions } = setup();
    const id = posts.create(ready());
    saveCaptions(id, { telegram: text(1025), facebook: 'x' });
    expect(() => posts.approve(id, 1, 'board', 'board')).toThrow(new PostRefused('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره'));
    expect(posts.get(id)!.targets.map((t) => t.state)).toEqual(['prepared', 'prepared']);
  });

  it('RV40-01 a failed target is not sent again for approval with a caption over its limit', () => {
    const { db, posts } = setup();
    const id = posts.create(ready());
    db.prepare("UPDATE post_targets SET state = 'failed' WHERE platform = 'telegram'").run();
    // A swap may change the caption of a target that is not open.
    posts.replaceContent(id, 1, { captions: { telegram: text(1025), facebook: 'x' } }, 'idea', 'item swapped');
    expect(() => posts.setTime(id, 2, 'telegram', '2026-11-27T20:00', 'board')).toThrow(new PostRefused('الكابشن 1025 حرف، وتليجرام بياخد 1024 بس مع الصورة: قصّره'));
    expect(posts.get(id)!.targets[0]!.state).toBe('failed');
  });
});
