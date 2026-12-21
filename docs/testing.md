# Testing

What gets tested in TenderShare, with which tools, and what must pass before a pull request is opened and before it is merged. The flow around it is in [process.md](process.md).

## 1. Test levels and tools

- **Unit and integration tests:** Vitest (ADR-009), files in `test/*.test.ts`, run with `npm test`. Each `describe` or test name starts with the requirement or card ID (`CNT-05 entity name setting`).
- **Time limits:** a test or hook gets 60 s unless it sets its own (`TEST_LIMIT_MS` in `vitest.config.ts`, FIX-17), so a starved CI runner does not fail a fast test; a test that spawns a process gives the spawn its own limit and itself a higher one, so a hung child fails with its reason (FIX-12, FIX-16).
- **HTTP routes of the board:** Fastify's `inject` in Vitest, no real port.
- **Type check:** `npm run typecheck` (`tsc`, strict); it is a check like the tests.
- **Site API:** tests use recorded answers shaped like [specs/api-contract.md](specs/api-contract.md), never the live site. The live comparison of both systems is `npm run contract:check` (SRC-03).
- **Rendered images and browser publishers:** Playwright; image tests compare the text put into the template with the API values, not pixels. A fake site answers every request itself and never sends a redirect: Playwright does not route the request after one, so it reaches the real site. The LinkedIn tests fail on any request their fake did not answer, one that never ends included (`test/fixtures/browser-leaks.ts`, FIX-24).

## 2. What must be tested

- **Every rule of a requirement:** workflow transitions, numbering, calculations, permissions, validation. The test name or attribute carries the requirement ID (`ORD-01`).
- **Every acceptance criterion** is covered by an automated test or by a manual step in the card's "How to test". A criterion with neither is not done.
- **Every bug** gets a test that fails before the fix and passes after it, named with the bug's requirement ID.
- **Every data change** (migration, import, data fix) is tried on a copy of realistic data before it runs anywhere real.
- Not tested on purpose: framework code, generated code and plain getters. Say so in the card when a criterion is left to manual testing.

## 3. Test data

- Synthetic data only: never client data in tests, fixtures, screenshots or demos.
- Each test sets up the data it needs and does not depend on another test's order.
- Shared fixtures and builders live next to the tests, one place per kind of data.

## 4. Checks before a pull request and before merge

`node tools/checks/run-checks.mjs` runs these in order from `.project/config.json` → `delivery.checks`, stops at the first failure, and exits 1 when one fails:

1. `node tools/board/build-board.mjs --check`
2. `npm run typecheck`
3. `npm test`

- **Coverage:** No minimum: coverage is a hint, not a gate. Section 2 says what must be tested.
- `/devflow:pr open` runs the checks before the pull request is opened, and `/devflow:pr merge` runs them again on the branch brought up to date with `main`. A failing check is fixed, never skipped.
- CI runs the same list on every pull request to `main` and every push to it: `.github/workflows/checks.yml` (job `checks`, Windows, Node 22; ADR-012). `main` takes changes only through a pull request merged (squash) with that job green; GitHub Free does not enforce this on a private repository, so it is kept by hand (ADR-013).
- Adding a check (lint, format, a second test project) means adding it to `delivery.checks` and to this list.

## 5. Manual testing

- Every `[done]` log line says how to test the card by hand: the command, or the screen and the steps, and what you should see.
- The supervisor tries every card in `review` before approving it; what failed goes back to the card as an `[issue]` log line.
