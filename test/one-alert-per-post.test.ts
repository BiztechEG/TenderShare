import { describe, expect, it } from 'vitest';
import { createPosts, type Expired } from '../src/engine/posts/posts.ts';
import { expiredText, expiredTexts } from '../src/program.ts';
import { postsDb, ready, TEST_KINDS } from './fixtures/posts.ts';

/** Posts made at 08:00 on 2026-11-27 and never approved; the clock then moves to `at` and the minute's job runs */
function closedAt(at: string, ...made: Parameters<typeof ready>[0][]) {
  const db = postsDb();
  let clock = new Date('2026-11-27T08:00');
  const calls: Expired[][] = [];
  const posts = createPosts(db, { kinds: TEST_KINDS, now: () => clock, onExpired: (e) => calls.push(e) });
  for (const over of made) posts.create(ready(over));
  clock = new Date(at);
  posts.expire();
  return calls;
}

const TAIL = 'مش هيتنشر. تقدر تديله ميعاد جديد من البورد';

describe('APR-17 one alert per post, not one per platform', () => {
  it('the targets of one post closed in the same run are one alert naming all its platforms, each time shown', () => {
    const calls = closedAt('2026-11-27T09:31', { storyImage: 'C:/data/images/2026-11-27/1-story.png' });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.map((e) => e.target.platform + (e.target.format === 'story' ? ' story' : ''))).toEqual(['telegram', 'facebook', 'facebook story']);
    expect(expiredTexts(calls[0]!)).toEqual([
      `البوست 1 على تليجرام وفيسبوك (ميعاده 2026-11-27 10:00) وستوري فيسبوك (ميعاده 2026-11-27 10:01) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
    ]);
  });

  it('one time for all its platforms is written once', () => {
    const calls = closedAt('2026-11-27T09:31', {});
    expect(expiredTexts(calls[0]!)).toEqual([`البوست 1 على تليجرام وفيسبوك (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`]);
  });

  it('different posts stay separate alerts, in the order they closed', () => {
    const calls = closedAt('2026-11-27T09:31', {}, { items: [{ kind: 'tender', id: '502' }], targets: [{ platform: 'telegram', at: '2026-11-27T10:00' }] });
    expect(expiredTexts(calls[0]!)).toEqual([
      `البوست 1 على تليجرام وفيسبوك (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
      `البوست 2 على تليجرام (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
    ]);
  });

  it('different reasons for one post stay separate alerts', () => {
    const [[telegram, facebook]] = closedAt('2026-11-27T09:31', {}) as [Expired[]];
    const ended: Expired = { ...facebook!, reason: 'ended', closedAt: '2026-11-27T09:00' };
    expect(expiredTexts([telegram!, ended])).toEqual([
      `البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
      'البوست 1 على فيسبوك (ميعاده 2026-11-27 10:00) اتوافق عليه بس ماتنشرش قبل آخره 2026-11-27 09:00: اتشال ومش هيتنشر',
    ]);
  });

  it('approvals that closed at different moments name each one beside its time', () => {
    const calls = closedAt('2026-11-27T11:31', {
      targets: [
        { platform: 'telegram', at: '2026-11-27T10:00' },
        { platform: 'facebook', at: '2026-11-27T12:00' },
      ],
    });
    expect(calls[0]!.map((e) => e.closedAt)).toEqual(['2026-11-27T09:30', '2026-11-27T11:30']);
    expect(expiredTexts(calls[0]!)).toEqual([
      `البوست 1 على تليجرام (ميعاده 2026-11-27 10:00، الموافقة قفلت 2026-11-27 09:30) وفيسبوك (ميعاده 2026-11-27 12:00، الموافقة قفلت 2026-11-27 11:30) ماتوافقش عليه قبل ما الموافقة تقفل: ${TAIL}`,
    ]);
  });

  it('targets at one time whose approvals closed at different moments name each close (RV113-01)', () => {
    const [[telegram, facebook]] = closedAt('2026-11-27T09:32', {}) as [Expired[]];
    const later: Expired = { ...facebook!, closedAt: '2026-11-27T09:31' };
    expect(expiredTexts([telegram!, later])).toEqual([
      `البوست 1 على تليجرام (ميعاده 2026-11-27 10:00، الموافقة قفلت 2026-11-27 09:30) وفيسبوك (ميعاده 2026-11-27 10:00، الموافقة قفلت 2026-11-27 09:31) ماتوافقش عليه قبل ما الموافقة تقفل: ${TAIL}`,
    ]);
  });

  it("the day's limit on several platforms names each platform's setting", () => {
    const [[telegram, facebook]] = closedAt('2026-11-27T09:31', {}) as [Expired[]];
    const limit = (e: Expired): Expired => ({ ...e, reason: 'limit', closedAt: '2026-11-27T09:31' });
    expect(expiredTexts([limit(telegram!), limit(facebook!)])).toEqual([
      'البوست 1 على تليجرام وفيسبوك (ميعاده 2026-11-27 10:00) ماتنشرش: تليجرام وفيسبوك وصلوا لحدهم في اليوم ده (DAILY_LIMIT_TELEGRAM و DAILY_LIMIT_FACEBOOK). اديله ميعاد في يوم تاني من البورد ووافق عليه تاني، أو شيله',
    ]);
  });

  it('one target alone reads as it did before, for each reason (RV113-02)', () => {
    const [[telegram, , story]] = closedAt('2026-11-27T09:31', { storyImage: 'C:/data/images/2026-11-27/1-story.png' }) as [Expired[]];
    const as = (e: Expired, reason: Expired['reason'], closed: string): Expired => ({ ...e, reason, closedAt: closed });
    expect([
      expiredText(telegram!),
      expiredText(story!),
      expiredText(as(telegram!, 'limit', '2026-11-27T10:00')),
      expiredText(as(telegram!, 'missed', '2026-11-27T11:00')),
      expiredText(as(telegram!, 'ended', '2026-11-27T09:00')),
    ]).toEqual([
      `البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
      `البوست 1 على ستوري فيسبوك (ميعاده 2026-11-27 10:01) ماتوافقش عليه قبل 2026-11-27 09:30: ${TAIL}`,
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) ماتنشرش: تليجرام وصل لحده في اليوم ده (DAILY_LIMIT_TELEGRAM). اديله ميعاد في يوم تاني من البورد ووافق عليه تاني، أو شيله',
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) اتوافق عليه بس ماتنشرش، وعدّى على ميعاده أكتر من ساعة (الجهاز كان مقفول، أو النشر كان واقف، أو المنصة كانت مقفولة من البورد): مش هيتنشر متأخر. اديله ميعاد جديد من البورد ووافق عليه تاني',
      'البوست 1 على تليجرام (ميعاده 2026-11-27 10:00) اتوافق عليه بس ماتنشرش قبل آخره 2026-11-27 09:00: اتشال ومش هيتنشر',
    ]);
    expect(expiredTexts([])).toEqual([]);
  });
});
