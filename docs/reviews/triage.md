# Review triage

> The reviewer only reads; its output is kept as written in `batch-N.md`. Claude checks every finding against the files, then marks it **accepted and fixed**, **supervisor decision**, **client question** or **rejected** with the reason.

## Batches

| Batch | Scope | Reviewer | Status |
|---|---|---|---|
| 1 | ENV-01 (branch `ENV-01-skeleton`) | Codex | triaged: 6 accepted and fixed |
| 2 | SRC-01, SRC-05, ENV-03 (old site worktree `I:\wamp64\www\Laravel6-social`, cards, contract) | Codex | triaged: 6 accepted and fixed |
| 3 | SRC-02, SRC-06, SRC-07 (new site worktree, branches `SRC-06-social-archive-api` and `SRC-07-import-category-sectors`; ADR-011, cards, contract) | Codex | triaged: 5 accepted and fixed |
| 4 | ENV-02 (pull request #1, already merged, and branch `ENV-02-main-rule`; ADR-012, ADR-013) | Codex | triaged: 1 accepted and fixed |

<!-- One section per batch:

## Batch 1: <scope>

| Finding | Verdict | What was done |
|---|---|---|
| RV1-01 | accepted and fixed | … (file, commit) |

-->

## Batch 1: ENV-01

Fixes on branch `ENV-01-skeleton` (not committed yet). `npm run typecheck` and `npm test` (10 tests) pass.

| Finding | Verdict | What was done |
|---|---|---|
| RV1-01 | accepted and fixed | `scripts/task-remove.ps1` runs `Disable-ScheduledTask` before stopping the task and its node process, so the 5-minute repeat cannot start a new copy during removal |
| RV1-02 | accepted and fixed | `src/config.ts`: a `DATA_DIR` inside the project must be `data/` or below it (the only ignored folder); outside the project is allowed. Tests in `test/config.test.ts` |
| RV1-03 | accepted and fixed | `src/config.ts` parses `SITE_API_URL` with `new URL()` (http or https, a host). Tests for `http://host:abc`, `http://[broken`, `ftp://…`, `https://` |
| RV1-04 | accepted and fixed | `src/main.ts` writes a settings error at startup to `data/logs/` as well; README says so. Tried by starting without `.env`: the reason is in the log file |
| RV1-05 | accepted and fixed | README: stopping the task leaves node running and the repeat restarts it, so run `task-remove.ps1` before `npm start` by hand and `task-install.ps1` after. Also found: the script paths in README and the ENV-01 card held a tab where a backslash and `t` were meant; fixed |
| RV1-06 | accepted and fixed | README step 1: the admin's machine checks out a release tag (`docs/process.md` §7); development skips that step |

## Batch 2: SRC-01, SRC-05, ENV-03

Code fixes in the old site worktree `I:\wamp64\www\Laravel6-social` (branch `SRC-01-social-tenders-api`, not committed yet); card and contract fixes on branch `SRC-05-old-site-archive`. `php artisan test --filter='Social(Archive|Tenders)ApiTest'`: 21 pass.

| Finding | Verdict | What was done |
|---|---|---|
| RV2-01 | accepted and fixed | `routes/api.php`: `throttle:30,1,social`, a counter of its own. Test `test_src01_allows_30_requests_a_minute_counted_apart_from_the_rest_of_the_api` (30 other API requests, then 30 social pass, the 31st is `429`, the next minute passes); it fails without the prefix |
| RV2-02 | accepted and fixed | `SocialArchiveController`: one grouped query; the total is the sum of every sector's count (a tender without a sector included), so no sector exceeds it; names that differ only in spaces merged; ties by name in code point order. Contract updated. Two tests added. A test of a change between two queries no longer applies: there is one query |
| RV2-03 | accepted and fixed | A bug in my card update: SRC-02's criteria back to `[ ]` |
| RV2-04 | accepted and fixed | SRC-03's criterion and the contract's check section allow `meta.generated_at` (format checked only) and the archive's `public_url` (opened instead) to differ |
| RV2-05 | accepted and fixed | `up()` and `down()` tried with and without `user_cases` on the local `tenderegypt_testing` (all four paths work; database left as migrated); written on the ENV-03 card. No automated test: MySQL commits the test transaction on every schema change and this PHP has no SQLite; the fresh-database path runs on every `RefreshDatabase` test |
| RV2-06 | accepted and fixed | Paid is `free = 0` only, as in the contract. `tenders.free` is `tinyint(1) NOT NULL` in the data copy (359,759 zeros, 40,285 ones, no NULL) |

## Batch 3: SRC-02, SRC-06, SRC-07

Code fixes in the new site, not committed yet: API on branch `SRC-06-social-archive-api` (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`), import on branch `SRC-07-import-category-sectors` (temporary worktree `F:\Biztech\Projects\Tender\TenderEgypt-src07`). Card and contract fixes on branch `SRC-07-import-sectors`. `tests/Feature/Api`: 399 pass; `LegacyImportTest` with `LegacyLinkResolveTest`: 58 pass; `openapi_spec_validator` OK.

| Finding | Verdict | What was done |
|---|---|---|
| RV3-01 | accepted and fixed | Confirmed by a test that failed with `Duplicate entry`: a name missing from the target and present twice on the old site was added twice. `checkCategories()` adds each trimmed name once; `categorySectors()` then gives it the listed sector. The real data is not affected (its seed has the copier category) |
| RV3-02 | accepted and fixed | Confirmed: `limit=201` in the query with `{"limit":1}` in a JSON body answered `200`. Both controllers validate `$request->query()` with `Validator::make`, as the old site does; tests send a conflicting body |
| RV3-03 | accepted and fixed | ADR-011 stays as decided; SRC-03's criteria and the contract now state the allowances as checkable rules: the exact tender field pairs, and for the archive only dates up to 2026-10-16 (the last day an affected tender was added), with `tender_count` equal, other sectors equal where both list them, the two sectors moving one way only, and a sector listed on one side no higher than the other side's fifth |
| RV3-04 | accepted and fixed | `401`, `404` and `422` bodies are the old site's (no `success`; `422` is `{message: "invalid query", errors}` from the controller, not the global handler). `TenderEGApi.openapi.yaml` says so. Tests assert the bodies |
| RV3-05 | accepted and fixed | SRC-06's criterion reworded to what is done: the resolver answers the day's path (tested); the visitor's 301 is FE-38, not built, a cutover blocker on the new site's runbook, whose own check opens an old `/archive/{slug}` link |

## Batch 4: ENV-02

Fixes on branch `ENV-02-main-rule`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV4-01 | accepted and fixed | A green pull request alone does not test the `main` criterion. The card's test now has manual steps: the merge button offers only "Squash and merge"; a throwaway pull request with a failing test turns `checks` red and is closed unmerged; before a merge, `checks` is green on the last commit and the card has its `[approved]` line |
