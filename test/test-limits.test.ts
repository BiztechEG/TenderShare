import { describe, expect, it } from 'vitest';
import config, { TEST_LIMIT_MS } from '../vitest.config.ts';

/**
 * The slowest test with no limit of its own under 24 busy loops on 12 cores (FIX-17), a heavier load than the CI
 * runs that failed: the whole suite took 573 s under it, against 225 s on those runs.
 */
const SLOWEST_UNDER_LOAD_MS = 21_275;

describe('FIX-17 the default test time limit', () => {
  it('a test that sets no limit gets the raised one, and so does a hook', ({ task }) => {
    expect(config.test?.testTimeout).toBe(TEST_LIMIT_MS);
    expect(config.test?.hookTimeout).toBe(TEST_LIMIT_MS);
    expect(task.timeout).toBe(TEST_LIMIT_MS);
  });

  // A limit of 0 turns Vitest's timeout off: a hung test would then hold the CI job until its 15 minutes.
  it('covers the slowest test measured under load, and a hang still fails, long before the CI job ends', () => {
    expect(TEST_LIMIT_MS).toBeGreaterThan(2.5 * SLOWEST_UNDER_LOAD_MS);
    expect(TEST_LIMIT_MS).toBeLessThanOrEqual(120_000);
  });
});
