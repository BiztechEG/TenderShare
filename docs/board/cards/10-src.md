---
id: SRC
title: Site data API
order: 10
kind: requirements
description: Requirements from docs/requirements.md, SRC module. The endpoint is built in the site repositories, the old one first (ADR-003).
---

## SRC-01 · The old site serves GET /api/social/tenders
> status: done | priority: P0 | layer: core | size: M | phase: 2

Built in `I:\wamp64\www\Laravel6` on its own branch, following [specs/api-contract.md](../../specs/api-contract.md). The secret check follows the existing `gcs.secret` middleware.

- [x] Answers only active, not expired tenders whose add date is between `since` and today (never a future add date), at most `limit`
- [x] `access=free` (default): free tenders (`free = 1`), newest first; `access=paid`: paid tenders, highest deposit first, with `entity`, `deposit`, `document_price` and `details` always `null` (ADR-007)
- [x] Every key of the contract is present; unknown values are `null`; a zero deposit or booklet price is `null`
- [x] `public_url` is the site's `/s/{id}` link
- [x] Without the key, or with a wrong one, the answer is `401`; the endpoint writes nothing
- [x] Feature tests in the old project cover the cases of the contract's check list, including no hidden field in a paid item

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] Contract extended with `access=paid` for CNT-07 (ADR-007)
- 2026-11-24 [start] Started before ARC-01 at the supervisor's request (the contract is agreed). Old site: worktree `I:\wamp64\www\Laravel6-social`, branch `SRC-01-social-tenders-api` from `002-gcs-tender-sync`
- 2026-11-24 [issue] The old site's tests could not build a fresh database (`user_cases` has no migration); fixed as ENV-03 on the same branch
- 2026-11-24 [done] `GET /api/social/tenders` in the old site: `access=free|paid`, paid items with `entity`, `deposit`, `document_price`, `details` always `null`, paid ordered by deposit; `401` without the key, `422` on a bad query, 30 requests a minute, read only. Files (worktree `I:\wamp64\www\Laravel6-social`): `app/Http/Controllers/Api/SocialTendersController.php`, `app/Http/Middleware/VerifySocialSecret.php`, `app/Http/Kernel.php`, `config/services.php`, `routes/api.php`, `.env.example`, `tests/Feature/SocialTendersApiTest.php`. Test: `php artisan test --filter=SocialTendersApiTest` (10 pass); by hand, set `SOCIAL_API_SECRET` and call `/api/social/tenders?since=<2 days ago>` with `Authorization: Bearer <secret>`, then add `&access=paid`. Tried over HTTP against the local copy `aws_tender_live_2026_10_31`
- 2026-11-24 [note] While building SRC-05: one-line fields now collapse inner runs of spaces (real sector names have double spaces); contract field rules updated, test extended
- 2026-11-24 [fix] RV2-01: the 30-a-minute limit has its own counter (`throttle:30,1,social`), so other API requests from the same address no longer use it up; test for the 31st request, the next minute and the isolation
- 2026-11-24 [fix] RV2-06: paid means `free = 0` only, as the contract says (`tenders.free` is `NOT NULL`, so the `NULL` branch never matched anything)
- 2026-11-25 [note] `depends: ARC-01` removed at the supervisor's decision: the endpoint rests on the agreed contract and ADR-003, not on the architecture overview, and it was started before ARC-01 at the supervisor's request
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code is on the old site's branch `SRC-01-social-tenders-api`

## SRC-02 · The new site serves the same endpoint
> status: done | priority: P0 | layer: core | size: M | phase: 2 | depends: SRC-01

Built in `F:\Biztech\Projects\Tender\TenderEgypt` on its own branch, the same answer as SRC-01.

- [x] Same filter on the new tables (`is_free`, `scopePublished()`, `due_date`), same `access` rules, order and limit
- [x] The answer matches SRC-01 key for key; only `meta.system` is `new`
- [x] `public_url` is `https://tenderegypt.com/s/{id}` with the id the old link used
- [x] `TenderEGApi.openapi.yaml` documents it in the same commit, as that project's `CLAUDE.md` requires
- [x] Feature tests in the new project cover the same cases

#### Log
- 2026-11-23 [created]
- 2026-11-24 [start] New site: worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, branch `SRC-02-social-tenders-api` from `main` (f6672155); TenderShare branch `SRC-02-new-site-endpoint`
- 2026-11-24 [issue] The new site's `BlockAutomatedApiClients` answers `403` to a program's User-Agent (`node-fetch`, `undici`, …), which TenderShare is. `api/social/*` added to `tender_guard.blocked_agents_except`; the secret guards the path
- 2026-11-24 [note] Compared with SRC-01 on the same data (old copy `aws_tender_live_2026_10_31`, its import `tender_trial_2026_11_03`, "now" fixed at 2026-10-31 10:00, `since=2026-10-29`): free 48 and paid 200 items, same ids, same order, every field the same except `sector` on 2 paid items. Cause in the new site's import, not the endpoint: `MasterDataImport::categoryMap()` matches categories by name, so the old category 694 "توريد وصيانة ماكينات تصوير" (sector "اجهزة حاساب و برمجيات") became the same-named category of "كتب و ادوات مكتبية": 4,960 tenders, 67 of them open. SRC-03 will show it; the fix belongs to the new site's import
- 2026-11-24 [done] `GET /api/social/tenders` in the new site, the same answer as SRC-01 with `meta.system: new`: `scopePublished()`, `is_free` flag only (not age), `due_date` today or later, `tender_date` from `since` to today; Arabic text else English; amounts as integers when whole; `public_url` from `tenderShortUrl()`; `401` without the key, `422` on a bad query, 30 a minute in its own bucket, read only; documented in `TenderEGApi.openapi.yaml` (new `socialSecret` scheme, folder "Social posting"). Files (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, branch `SRC-02-social-tenders-api`): `app/Http/Controllers/Api/SocialTendersController.php`, `app/Http/Middleware/VerifySocialSecret.php`, `bootstrap/app.php`, `config/services.php`, `config/tender_guard.php`, `routes/api.php`, `.env.example`, `TenderEGApi.openapi.yaml`, `tests/Feature/Api/SocialTendersApiTest.php`. Test: `php artisan test --filter=SocialTendersApiTest` (13 pass), also `BlockAutomatedApiClientsTest` and `LegacyLinkResolveTest` (26 pass); `python -m openapi_spec_validator TenderEGApi.openapi.yaml` OK; route list vs spec: only the two excluded callback routes differ. By hand: set `SOCIAL_API_SECRET`, call `/api/social/tenders?since=<2 days ago>` with `Authorization: Bearer <secret>`, then `&access=paid`
- 2026-11-24 [fix] RV3-02, RV3-04: the query string itself is validated (a body sent with the GET is ignored), and `401` and `422` have the old site's bodies (`{message: "unauthorized"}`, `{message: "invalid query", errors}`); tests for both. Branch `SRC-06-social-archive-api`, which holds SRC-02 too
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code stays on the new site's branch `SRC-06-social-archive-api`, not pushed or merged, by the supervisor's choice


## SRC-05 · The old site serves GET /api/social/archive
> status: done | priority: P1 | layer: core | size: S | phase: 2 | depends: SRC-01

Built in `I:\wamp64\www\Laravel6` with SRC-01's secret check, following [specs/api-contract.md](../../specs/api-contract.md) (ADR-008). Reads the `archives` row of the date.

- [x] `?date=YYYY-MM-DD` answers the day's archive, or `404` when the archive of that date does not exist yet
- [x] `tender_count` and the sector counts are counted from the day's active tenders, not copied from a stored total
- [x] `public_url` is the site's archive link of that day
- [x] Without the key the answer is `401`; the endpoint writes nothing; feature tests cover these cases

#### Log
- 2026-11-24 [created]
- 2026-11-24 [start] Old site worktree `I:\wamp64\www\Laravel6-social`, same branch as SRC-01 (`SRC-01-social-tenders-api`)
- 2026-11-24 [done] `GET /api/social/archive?date=` in the old site: `404` until the day's `archives` row exists, `tender_count` and the top 5 sectors counted from the day's active tenders (free and paid), `public_url` the `/archive/{slug}` page; same key, limit and read-only rule as SRC-01. Files (worktree `I:\wamp64\www\Laravel6-social`): `app/Http/Controllers/Api/SocialArchiveController.php`, `routes/api.php`, `.env.example`, `tests/Feature/SocialArchiveApiTest.php`. Test: `php artisan test --filter=SocialArchiveApiTest` (8 pass); by hand, `/api/social/archive?date=<today>` with `Authorization: Bearer <secret>` (`404` before the day's send order, then the counts). Over HTTP against `aws_tender_live_2026_10_31`: 2026-10-30 gave 251 tenders and 2026-10-31 gave 168, the same as the stored totals
- 2026-11-24 [fix] RV2-02: the total and the sector counts come from one query (the total is the sum of every sector's count, a tender without a sector included), so a sector can never exceed the total; sector names that differ only in spaces are merged; a tie is ordered by name in code point order, written in the contract. Tests: 10 pass
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code is on the old site's branch `SRC-01-social-tenders-api`

## SRC-06 · The new site serves the same archive endpoint
> status: done | priority: P1 | layer: core | size: S | phase: 2 | depends: SRC-05, SRC-02

Built in `F:\Biztech\Projects\Tender\TenderEgypt` from `TenderArchive`, the same answer as SRC-05.

- [x] The answer matches SRC-05 key for key for the same date; only `meta.system` differs; `public_url` is the new front end's `/ar/archive/{yyyy}/{mm}/{dd}`
- [x] The new site resolves an old archive link (`/archive/{slug}`) to the same day: `GET api/legacy/resolve?type=day` answers this `public_url`'s path (a test ties the two). The visitor's 301 is FE-38 in the new front end, not built yet; it blocks the cutover on the new site's runbook, and FE-38's own check opens an old `/archive/{slug}` link on the trial server
- [x] `TenderEGApi.openapi.yaml` documents it in the same commit; feature tests cover the same cases

Assumption: `public_url` is allowed to differ between the two systems for the archive, since the pages differ; the contract check compares every other field.

#### Log
- 2026-11-24 [created]
- 2026-11-24 [start] Branches `SRC-06-new-site-archive` here and `SRC-06-social-archive-api` in the new site (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, from `SRC-02-social-tenders-api`)
- 2026-11-24 [note] The new site's archive page lists the published tenders whose `archive_id` is the day's archive, not the tenders of a date; the import put every old tender in the archive of its `add_date`, so counting by `archive_id` gives the old site's "active, added that day". Old `/archive/{slug}` links: `GET api/legacy/resolve?type=day` already answers `archive/{yyyy}/{mm}/{dd}`, and FE-38 (the website's 301) is on the new site's cutover runbook; a test ties the resolver's path to this `public_url`
- 2026-11-24 [note] Compared with SRC-05 on the same data (old copy `aws_tender_live_2026_10_31`, its import `tender_trial_2026_11_03`, 51 archive days: the last 30, 20 random back to 2019, and 2024-12-31, which has two archive rows; plus one day with no archive): the same status on all 52, the same `tender_count` on all 51, `sectors` the same on 22 and different on 29. Over all 2,852 days by SQL only three sector keys differ, all from the new site's import: the category merge of the SRC-02 note (4,947 published tenders move from "اجهزة حاساب و برمجيات" to "كتب و ادوات مكتبية"), and 93 old tenders with no category (`cat_id` 0 or 14) that the import gave its fallback category "غير مصنف" (id 375), which sits under "اجهزة حاساب و برمجيات", where the old site counts them under no sector. Both fixes belong to the new site's import; SRC-03 will show them
- 2026-11-24 [done] `GET /api/social/archive` in the new site, the same answer as SRC-05 with `meta.system: new`: the day's `TenderArchive` (lowest id), `404` until it exists; `tender_count` and the top five `sectors` from one grouped query over its published tenders (Arabic sector name else English, spaces collapsed, names that differ in spaces merged, ties in code point order); `public_url` `frontendUrl('ar', 'archive/{yyyy}/{mm}/{dd}')`; the same key, throttle bucket and guard exception as SRC-02; documented in `TenderEGApi.openapi.yaml`. Files (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, branch `SRC-06-social-archive-api`): `app/Http/Controllers/Api/SocialArchiveController.php`, `routes/api.php`, `TenderEGApi.openapi.yaml`, `tests/Feature/Api/SocialArchiveApiTest.php`. Test: `php artisan test --filter=SocialArchiveApiTest` (11 pass), with `SocialTendersApiTest`, `LegacyLinkResolveTest` and `BlockAutomatedApiClientsTest` 50 pass; `python -m openapi_spec_validator TenderEGApi.openapi.yaml` OK. By hand: `/api/social/archive?date=<a day with an archive>` with `Authorization: Bearer <secret>`, then a day without one (`404`)
- 2026-11-24 [fix] RV3-02, RV3-04: as on SRC-02, and the `404` body is the old site's (`{message: "no archive for this date yet"}`). RV3-05: the old-link criterion now says what is done (the resolver, tested) and what is not (FE-38's 301, a cutover blocker on the new site's runbook)
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code stays on the new site's branch `SRC-06-social-archive-api`, not pushed or merged, by the supervisor's choice


## SRC-07 · The new site's import keeps the old sectors
> status: done | priority: P1 | layer: core | size: S | phase: 2 | depends: SRC-06

Fixed in `F:\Biztech\Projects\Tender\TenderEgypt` (`app/Services/LegacyImport`) before the cutover. Found by the SRC-02 and SRC-06 comparisons (their log notes). Scope set by ADR-011: the new site requires unique category names and a sector for every category, so the old sectors cannot all be kept.

- [x] The one category "توريد وصيانة ماكينات تصوير" sits under "اجهزة حاساب و برمجيات" after the import, the sector of old category 694 (`legacy.category_sector_from`), and stays there when the import runs again
- [x] The 301 tenders of old category 695 and the 93 with no old category are left as they are, a known difference (ADR-011)
- [x] The import's own tests cover the move; a failing test came first
- [x] On the local copies: a dry run of the `master` step moves exactly one category, and a SQL comparison of every archive day's sector counts, with the move applied, leaves only the differences ADR-011 accepts

#### Log
- 2026-11-24 [created] The supervisor chose a card for both import differences
- 2026-11-24 [start] Branches `SRC-07-import-sectors` here and `SRC-07-import-category-sectors` in the new site (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, from `main`)
- 2026-11-24 [issue] Matching categories by name and sector cannot work: the new site has a unique index on `category_name_ar` (and on `category_name_en` and the slugs), so one name cannot sit in two sectors; and `tenders.category_id` and `categories.sector_id` are `NOT NULL`, so a tender cannot be left with no sector. The first attempt was reverted, and the supervisor decided the scope (ADR-011)
- 2026-11-24 [decision] ADR-011: the copier category goes under computers, where 4,949 of its 5,250 old tenders were; the 301 of old category 695 and the 93 with no category are accepted differences, which SRC-03 allows
- 2026-11-24 [note] The scratchpad's worktree autoloader was behind Composer's, so `artisan` in the worktree loaded classes that also exist in the main checkout from the main checkout. It now goes in front. The earlier SRC-02 and SRC-06 comparisons are not affected: their controllers and middleware exist only in the worktree, and their routes, config and `bootstrap/app.php` are read from the worktree's base path
- 2026-11-24 [done] `config/legacy.php` `category_sector_from` lists old category 694; `MasterDataImport::categorySectors()` gives the matching new category that old category's sector (listed in the report as `category_sector_set`, or `category_sector_not_set` when the category or sector is not found), after the categories are checked. `docs/plans/legacy-migration-plan.md` says so. Files (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`, branch `SRC-07-import-category-sectors`): `app/Services/LegacyImport/MasterDataImport.php`, `config/legacy.php`, `tests/Feature/Console/LegacyImportTest.php`, `docs/plans/legacy-migration-plan.md`. Test: `php artisan test --filter=LegacyImportTest` (with `LegacyLinkResolveTest`, 57 pass; the new test fails without the change). On the local copies: `legacy:import --only=master --dry-run` reports `category_sector_set: 1`; the SQL comparison over 2,852 days with the move applied leaves 301 tenders of old category 695 (last day 2026-10-16) and the 93 with no category (last day 2026-10-01), down from 4,947 + 93. The trial import was not run again, so `/api/social/*` on `tender_trial_2026_11_03` still shows the old merge until the next trial import
- 2026-11-24 [fix] RV3-01: on a target whose seed lacks a name the old site has twice, `checkCategories()` tried to add it twice and broke the unique index before `categorySectors()` ran. It now adds each name once; test `test_a_name_only_the_old_site_has_in_two_sectors_is_added_once_in_the_listed_ones_sector` (failed with `Duplicate entry` first). Not on the real data: its seed has the copier category
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code stays on the new site's branch `SRC-07-import-category-sectors`, not pushed or merged, by the supervisor's choice

## SRC-03 · Contract check between the two systems
> status: done | priority: P1 | layer: core, infra | size: S | phase: 2 | depends: SRC-02, ENV-01

- [x] Before the comparison the new system's trial import is run again with SRC-07's fix, with the supervisor's agreement, and the copier category is checked to sit under "اجهزة حاساب و برمجيات" there
- [x] `npm run contract:check` asks both systems with the same `since` (both `access` values) and the same archive date, and lists every tender and field that differs
- [x] It exits non-zero on any difference except `meta.system`, `meta.generated_at` (checked only as a Cairo ISO 8601 time), the archive's `public_url` (each system's own archive page, checked by opening it) and the two import differences ADR-011 accepts, exactly as below
- [x] Tenders: on one tender, only `category` "توريد وصيانة ماكينات تصوير" with `sector` "كتب و ادوات مكتبية" (old) and "اجهزة حاساب و برمجيات" (new), or `category` and `sector` `null` (old) with "غير مصنف" and "اجهزة حاساب و برمجيات" (new)
- [x] Archive: dates after 2026-10-16 (the last day an affected tender was added) match exactly. Up to it, `tender_count` matches; every other sector listed in both answers has the same count; "كتب و ادوات مكتبية" may only be lower on the new site and "اجهزة حاساب و برمجيات" only higher; a sector listed in only one answer has a count no higher than the other answer's fifth

Read as (to confirm): a sector missing from a list of five is allowed when its count is no higher than that list's fifth, books and computers too; an answer that lists fewer than five lists all it has, so a sector missing from it is allowed only for the two moves ("كتب و ادوات مكتبية" missing on the new site, "اجهزة حاساب و برمجيات" missing on the old one). Each system must also say which one it is (`meta.system`). The check passes only when everything was checked: a tender link opened on each system's own site (`CHECK_<SYSTEM>_SITE_URL`, since both send the same production address).
- [x] It opens one `public_url` on each system and reports when the link does not reach a tender page; the old site's tender page sending a visitor on to `/login` counts as reaching it (ADR-021)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] RV3-03: ADR-011's allowances written as checkable rules (the tender field pairs; archive dates up to 2026-10-16 only, with what may move), since the archive answer lists only the top 5 sectors
- 2026-11-26 [note] The supervisor deployed the old site's branch (`SRC-01-social-tenders-api`) on the server; the new system is not tried yet, so this card still waits
- 2026-11-27 [start] Branch `SRC-03-contract-check`: the check itself first, with fake sites; the real run needs the trial import again and both systems served
- 2026-11-27 [done] `npm run contract:check [-- --since YYYY-MM-DD] [--date YYYY-MM-DD ...]` (defaults: two days back, yesterday): asks both systems the free and paid tenders and each archive day, checks each answer against the contract, compares them field by field with ADR-011's two allowances, opens one tender link and each archive link on each system, prints the differences, the allowed ones and what it saw; exit 0 same, 1 different, 2 bad settings. Files: `src/tenders/site/compare.ts` (the rules), `src/tenders/site/contract-check.ts` (the run and the report), `src/tenders/site/contract-check-cli.ts`, `src/tenders/site/contract.ts` (`readArchiveAnswer`, for CNT-08 too), `src/tenders/site/client.ts` (`getArchive`; one request path for both endpoints), `src/config.ts` (`loadCheckConfig`: `CHECK_LEGACY_URL`, `CHECK_NEW_URL`, their secrets falling back to `SOCIAL_API_SECRET`). Test: `npm test` (`test/contract-check.test.ts`, SRC-03); by hand against two fake systems over HTTP it printed the copier allowance and "The two systems answer the same." (exit 0). The first criterion and the real run wait: the trial import again (the supervisor's agreement), then both systems served on the same data
- 2026-11-27 [fix] RV15-01 to RV15-08: secrets hidden everywhere in the report; tender and archive links proved by their page; each system's links opened on its own site (`CHECK_LEGACY_SITE_URL`, `CHECK_NEW_SITE_URL`); a check with anything unchecked does not pass; the fifth holds for books and computers against a list of five; a sector listed twice refused; strict days in the command (review batch 15)
- 2026-11-27 [progress] The supervisor agreed to run the trial import again and said the new system only has to show its API works (it is not live yet; the old one matters), and that its pages not opening until FE-38 is fine. The `master` step from the new site's branch `SRC-07-import-category-sectors` on the local `tender_trial_2026_11_03` (source `aws_tender_live_2026_10_31`): dry run then run, `category_sector_set: 1`; "توريد وصيانة ماكينات تصوير" (id 317) now sits under "اجهزة حاساب و برمجيات"
- 2026-11-27 [decision] ADR-021: the old site's tender page asks a visitor to log in (its route is in the `auth` group); the check accepts a link that passes through the tender's own page and ends at `/login` on the same site, and follows each redirect itself to see it
- 2026-11-27 [note] Real run, both systems served locally over HTTP on the same data (old: a clean worktree of `002-gcs-tender-sync` on `aws_tender_live_2026_10_31`; new: `SRC-06-social-archive-api` on `tender_trial_2026_11_03`; the same link host on both, `https://tenderegypt.com`): `--since 2026-10-01` and 15 archive days (2026-10-01 to 2026-11-02). Free 9 and paid 69 tenders, the same ids, order and fields on both; 13 archive days the same, 2 within ADR-011 (computers +1 on 2026-10-01 and 2026-10-10, the tenders with no category), 2 days with no archive on either. The old tender link opens the tender's page, then `/login` (ADR-021); every old archive link opens its page. Left: the new system's tender and archive pages answer 404, since its front end is not served (FE-38), which the supervisor accepts, so the run exits 1 on those 14 lines only
- 2026-11-27 [approved] The supervisor merged pull request #13

## SRC-04 · Daily fetch at 07:00
> status: done | priority: P0 | layer: core | size: S | phase: 3 | depends: SRC-01, ENV-05

- [x] At 07:00 Cairo time the program asks `SITE_API_URL` for the free tenders since two days back (`access=free`, `limit=200`, the secret as a Bearer token) and stores them in `tenders`: the record as the API sent it, the fields selection needs, when it was first and last fetched
- [x] The answer is validated against the contract: every key of every tender with its type, dates as `YYYY-MM-DD`, `published_on` from `since` to today, `deadline` not passed, `access` as asked, amounts and `meta`. A malformed answer is refused whole, nothing of it is stored, and the alert lists what is wrong
- [x] When the site does not answer (no connection, a timeout, a `5xx` or `429`) it tries again, then alerts the admin; a `401` or a malformed answer is not tried again, since it will not change by itself
- [x] Each fetch is recorded in `tender_fetches` (when, `since`, the outcome, how many, the reason); an answer that reaches `limit` is logged as a warning, since more tenders may exist
- [x] At start, after 07:00, when today has no successful fetch yet, the fetch runs at once (the machine may have been off at 07:00)
- [x] The alert goes through a callback from `main`; until the Telegram bot exists (APR-02) it is an error line in the log
- [x] Tests for each rule, with the site answer faked (no network)

Assumptions, waiting for the supervisor:
- Three tries in all, five minutes apart (07:00, 07:05, 07:10), each with a 30-second limit
- A tender fetched again is updated to the site's latest values; a post already made keeps its own caption
- Paid tenders (`access=paid`) are fetched by CNT-07, which uses them
- A key the contract does not have refuses the answer too: the contract has no rule for added keys, so a change on the site is caught here before it reaches a post

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `SRC-04-daily-fetch`. Criteria written out: the contract checks, which failures are tried again, the fetch record, the catch-up at start
- 2026-11-27 [done] The 07:00 fetch with its tries, the contract check and the fetch at start. Files: `src/tenders/site/contract.ts` (the check), `src/tenders/site/client.ts` (the request and which failures are tried again), `src/tenders/site/daily-fetch.ts` (the job, storing, the alert, `dueAtStart`), `src/tenders/db/steps.ts` (`tenders`, `tender_fetches`), `src/tenders/dates.ts` (Cairo day, shared with selection), `src/main.ts` (wiring). Test: `npm test` (`test/contract.test.ts`, `test/daily-fetch.test.ts`); by hand, run `npm start` after 07:00 against a site with the endpoint: the log says "fetching now" then "Fetched N free tenders", `tenders` and `tender_fetches` have the rows, and a second start the same day does not fetch again. The wiring in `main` is checked only by hand, since it depends on the clock
- 2026-11-27 [note] Batch 12 (Codex): 11 findings, all accepted and fixed. Worth noting: the secret is scrubbed from every reason (RV12-01), the status decides before the body is read (RV12-02), each try takes its own Cairo day (RV12-03), and the contract check is now as strict as the contract: `/s/{id}`, the Cairo offset, exact top-level and `meta` keys, one-line fields, no HTML in `details`, `limit` and newest first (RV12-04 to RV12-09)
- 2026-11-27 [approved] The supervisor merged pull request #10
- 2026-11-27 [decision] ADR-020: a malformed tender will be left out instead of refusing the whole answer; the change is card SRC-08

## SRC-08 · A malformed tender is left out, not the whole answer
> status: done | priority: P1 | layer: core | size: S | phase: 3 | depends: SRC-04

- [x] A problem of one tender (a missing or extra key, a wrong value, a date out of range, a link that is not its `/s/{id}`) leaves out only that tender: it is not stored, the rest of the answer is, and the alert lists each tender left out and why
- [x] A problem of the answer as a whole still refuses all of it: not JSON, the top keys or `meta`, more than `limit`, not newest first, a tender listed twice
- [x] A sign of a leak still refuses all of it: a tender whose `access` is not the one asked, or a paid tender with a hidden field filled (ADR-007)
- [x] `tender_fetches` records how many tenders were left out; a fetch that left some out still counts as today's successful fetch
- [x] Tests for each rule

#### Log
- 2026-11-27 [created] From the supervisor's answer on SRC-04's refusal of a malformed answer
- 2026-11-27 [decision] ADR-020: a malformed tender is left out; the answer is refused whole only for a break of its shape or a sign of a leak
- 2026-11-27 [start] Branch `SRC-08-skip-bad-tender`
- 2026-11-27 [done] The contract check sorts each problem: a tender's own problem leaves it out (`leftOut`), a break of the answer's shape or a sign of a leak still throws. The daily fetch stores the rest, alerts with every tender left out (the secret scrubbed), and records `left_out` (schema step tenders 2). Files: `src/tenders/site/contract.ts`, `src/tenders/site/daily-fetch.ts`, `src/tenders/db/steps.ts`, `docs/architecture/overview.md` §3. Test: `npm test` (`test/contract.test.ts`, `test/daily-fetch.test.ts`, the SRC-08 cases); by hand, a site answer with one tender whose title has two spaces: the log says "(1 left out)", the alert names that tender, the other tender is in `tenders`
- 2026-11-27 [note] Batch 13 (Codex): 5 findings, all accepted and fixed: the secret scrubbed in its JSON form too (RV13-01), a paid tender missing a hidden field is left out, not a leak (RV13-02), every tender left out is named (RV13-03), and tests for a left-out tender that breaks the shape and for the upgrade from step 1 (RV13-04, RV13-05)
- 2026-11-27 [approved] The supervisor merged pull request #11

## SRC-09 · The archive endpoint sends the day's sector count
> status: done | priority: P3 | layer: core | size: M | phase: 6 | depends: SRC-05, SRC-06, CNT-15

A change in both sites, the old one first (ADR-003). Split out of CNT-15 by the supervisor on 2026-12-04 (S18): the archive post names its top 3 sectors and gives only a count of the rest, but the endpoint sends only the top 5, so CNT-15 counts the rest from those (at most "وقطاعين كمان").

- [x] [specs/api-contract.md](../../specs/api-contract.md) adds `sector_count`: the number of sectors with at least one of the day's tenders (free and paid, counted like `sectors`), a whole number, at least the number of `sectors` sent
- [x] The old site (`I:\wamp64\www\Laravel6`) sends it, with its feature test
- [x] Then the new site (`F:\Biztech\Projects\Tender\TenderEgypt`) sends the same, in its OpenAPI file, with its test
- [ ] The contract check (SRC-03) compares it, and both systems answer the same for a sample day (the comparison is built and tested; the live sample day waits on the two sites' deploy)
- [x] The program's archive check requires it; the archive post, its caption and its alt text count the rest as `sector_count − 3` ("و18 قطاع تاني"); nothing when it is 3 or less
- [x] Tests for each rule

Assumption: a tender without a sector is not counted as a sector, as in `sectors` today.

#### Log
- 2026-12-04 [created] From the supervisor's answer on CNT-15's archive count: a new field in the API rather than the count from the top 5
- 2026-12-05 [start] Branch `SRC-09-archive-sector-count` in the worktree `../TenderShare-SRC-09`
- 2026-12-05 [note] Up to 2026-10-16 the two systems may differ by one sector in `sector_count`: ADR-011's moves can empty office supplies on the new site and add computers to it. The contract check allows exactly a gap of one on those days, as it already allows their sector counts to move
- 2026-12-05 [note] The program reads the live old site (`SITE_API_URL`) and now refuses an archive answer without `sector_count`: after the merge, restart the live program only once the old site's change is deployed, or the day's archive post fails its check (the admin is told) until it is
- 2026-12-05 [done] Both sites send `sector_count` = every sector the day's tenders fall in, merged as `sectors` is (`count($sectors)` before the top five are cut): old site `app/Http/Controllers/Api/SocialArchiveController.php` and `tests/Feature/SocialArchiveApiTest.php` (12 pass); new site the same controller, `tests/Feature/Api/SocialArchiveApiTest.php` (14 pass) and `TenderEGApi.openapi.yaml`; both on fresh local `ts_src09_*_testing` databases. TenderShare: `src/tenders/site/contract.ts` requires it (a whole number, not below the sectors listed, equal to them when fewer than five, not above `tender_count`); `src/tenders/site/compare.ts` compares it (a gap of one allowed up to 2026-10-16, ADR-011); the caption, the image (`src/tenders/render/archive.ts`) and the alt text count the rest from it, the alt text also counting the names it leaves out for length; `docs/specs/api-contract.md`. Test: `npx vitest run test/archive-post.test.ts test/caption.test.ts test/contract-check.test.ts`, `node tools/checks/run-checks.mjs`; in each site `php vendor/bin/phpunit` on the archive test file. Site commits, not pushed: old `b957099` (branch `002-gcs-tender-sync`), new `1ef540bc` (`main`); after the deploy, `npm run contract:check -- --since YYYY-MM-DD --date YYYY-MM-DD`
- 2026-12-05 [fix] Review batch 69 (Codex, 3 findings, all accepted and fixed): RV69-01 the one-sector gap up to 2026-10-16 is allowed only when the lists allow it (one fewer: office supplies no longer listed on the new system; one more: computers not listed on the legacy one), `src/tenders/site/compare.ts`; RV69-02 the reader refuses a `sector_count` whose unlisted sectors cannot each have a tender (`sum + unlisted > tender_count`), `src/tenders/site/contract.ts`; RV69-03 the alt text still counts the day's sectors ("في 21 قطاع") when every name is left out for length, `src/tenders/content/caption.ts`. Tests in `test/contract-check.test.ts` and `test/caption.test.ts` (RV69-0x); checks pass
- 2026-12-05 [approved] The supervisor approved the merge of PR #70 after review batch 69 (the live sample day of the contract check waits on the sites' deploy)

## SRC-10 · The daily fetch keeps trying after its tries at 07:00 fail
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: SRC-04

On 2026-12-06 the PC's Wi-Fi adapter stopped working from about 06:11 to 12:03 (DNS timeouts, then the Intel AC 8260 reset
itself). The fetch failed at 07:00, 07:05 and 07:10 ("The site gave no answer: fetch failed"), the alert could not reach
Telegram either, and nothing tried again that day: no post was made until the supervisor's restart at 12:07, when the
start-up fetch (SRC-04) ran and the day's posts were made, one of them dropped for its passed times. The archive post and
the weekly report already retry every 30 minutes and every hour; the fetch should too.

- [x] After the 3 tries at 07:00 fail with a retryable reason (no answer, a timeout, a `5xx` or `429`), the fetch runs
  again on its own every 30 minutes until one succeeds or the day's last try (21:30, the last half hour of the day-posts
  job's window; one try each time, no waits between) has failed
- [x] A fetch that succeeds later makes the day's posts at once, as the start-up fetch does; posts whose times passed are
  dropped as now
- [x] A `401` or a malformed answer is not tried again (as SRC-04): it will not change by itself
- [x] The admin is alerted once when the day's fetch first fails and once when a later try succeeds, not at every try
  (each failed retry is only logged; the last at 21:30 is told); an alert that could not be sent (no network) is logged
  as now
- [x] A restart in the middle does not fetch twice: a successful fetch ends the retries for the day
- [x] Tests for each rule, with the site answer and the clock faked

Assumptions: every 30 minutes, the last try at 21:30; one alert at failure, one at recovery and one at the last failed try.

#### Log
- 2026-12-06 [created] From the supervisor's message (S19): no post on 2026-12-06; the fetch failed at 07:00 to 07:10 with the PC offline and was not tried again until a restart at 12:07
- 2026-12-06 [start] In a worktree from `main` `ebc62bd`, branch `SRC-10-fetch-retry`
- 2026-12-06 [done] A free fetch that failed for no answer is tried again every 30 minutes until 21:30 (`RETRY_JOB` `*/30 7-21 * * *`): one quiet try each time, never while another fetch runs or after a stop; the one that works alerts once, fetches the paid tenders and makes the day's posts; a failed try at 21:30 alerts as the last; a `401`, a malformed answer, a success or a new day ends it. The first alert says the retries come. Files: `src/tenders/site/daily-fetch.ts` (`retry`, `retryJob`, `tries`/`quiet` options), `src/main.ts` (the job), `test/daily-fetch.test.ts` (8 SRC-10 tests), `docs/architecture/overview.md`. Test: `npx vitest run test/daily-fetch.test.ts`; live: with the PC offline at 07:00, `logs` shows "failed again … within 30 minutes" each half hour, and the posts come within 30 minutes of the network's return
- 2026-12-06 [fix] RV73-01: whether today's fetch failed is read from `tender_fetches`, so a restart between the failure and its recovery still alerts each once (3 tests)
- 2026-12-06 [approved] The supervisor approved the merge of PR #74 after review batch 73
