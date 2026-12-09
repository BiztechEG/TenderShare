import { defineConfig } from 'vitest/config';

// FIX-17: on a starved CI runner, tests that take under 0.5 s alone ran past Vitest's default 5 s. Under 24 busy
// loops on 12 cores (the suite 2.5 times slower than on those runs), 14 tests in 6 files failed at 5 s and the
// slowest test with no limit of its own took 21.3 s; this is near three times that. Every test and hook that sets no
// limit of its own gets it, and a test that really hangs still fails at it, named by Vitest. Tests that spawn a
// process keep their own limit, above the spawn's (FIX-12, FIX-16).
export const TEST_LIMIT_MS = 60_000;

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    testTimeout: TEST_LIMIT_MS,
    hookTimeout: TEST_LIMIT_MS,
  },
});
