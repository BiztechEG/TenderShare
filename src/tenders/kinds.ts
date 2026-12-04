import type { KindRule } from '../engine/posts/posts.ts';

/**
 * The tender idea's post kinds and how each goes out (overview §2, APR-03): the day's free and paid posts and the
 * Telegram digest wait for their time and close for approval 30 minutes before it; the archive post goes out as soon
 * as it is approved, until the end of its day (ADR-008). The weekly educational post waits for its time as the day's
 * posts do (EXT-04, ADR-057).
 */
export const APPROVAL_CLOSES_BEFORE_MINUTES = 30;

export const TENDER_KINDS = {
  free: { waitsForTime: true, closesBefore: APPROVAL_CLOSES_BEFORE_MINUTES },
  paid: { waitsForTime: true, closesBefore: APPROVAL_CLOSES_BEFORE_MINUTES },
  digest: { waitsForTime: true, closesBefore: APPROVAL_CLOSES_BEFORE_MINUTES },
  archive: { waitsForTime: false },
  lesson: { waitsForTime: true, closesBefore: APPROVAL_CLOSES_BEFORE_MINUTES },
} as const satisfies Record<string, KindRule>;
