---
id: ENV
title: Environment
order: 2
kind: work
description: Development environment, solution skeleton, build, tests and CI.
---

## ENV-01 · Development environment and solution skeleton
> status: done | priority: P0 | layer: infra | size: M | phase: 0 | depends: ARC-02

- [x] The tools ADR-002 left open are chosen and recorded as an ADR: board web framework, Telegram library, scheduler, test runner, Windows service install
- [x] `CLAUDE.md` Code conventions and Commands filled; build and test commands in `delivery.checks`; `docs/testing.md` section 1 filled
- [x] The project builds and its (empty) test suite runs with the commands in `CLAUDE.md`
- [x] A new machine can be set up from `README.md` alone: tool versions, build, test and run steps, and the local URL, followed as written
- [x] Shared build settings in one place; warnings that matter are errors

#### Log
- 2026-11-23 [created]
- 2026-11-23 [note] Two criteria moved here from ARC-02
- 2026-11-24 [decision] Start at logon by Task Scheduler; grammY, Vitest, croner, better-sqlite3 (ADR-009). The board framework waits on the supervisor: a local board, or inside the site's admin panel
- 2026-11-24 [decision] Local board with Fastify and htmx, not inside the site's admin panel (ADR-010)
- 2026-11-24 [start] Branch `ENV-01-skeleton`
- 2026-11-24 [issue] Task Scheduler's restart-on-failure did not restart the program after it was killed (it covers only a failed start). Fixed with a second trigger that repeats every 5 minutes with `IgnoreNew`
- 2026-11-24 [issue] Stopping the task ended conhost but left node running; `task-remove.ps1` now stops the node process too
- 2026-11-24 [done] Skeleton: TypeScript run directly by Node 22.18+ (tsc checks only, strict), Vitest, settings from `.env` (`src/config.ts`), daily log files, Fastify board on 127.0.0.1 with `/health`, Task Scheduler install/remove scripts; ADR-009, ADR-010. Files: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/`, `test/`, `scripts/`, `.env.example`, `README.md`, `CLAUDE.md`, `docs/testing.md`, `.project/config.json`, `.gitignore`. Test: `npm install`, `node tools/checks/run-checks.mjs` (3 checks pass); copy `.env.example` to `.env`, set any `SOCIAL_API_SECRET`, `npm start`, open http://127.0.0.1:4300/health; `scripts\task-install.ps1 -StartNow` then the same URL with no window, kill node.exe and it is back within 5 minutes, `scripts\task-remove.ps1` stops it. README followed as written in a fresh copy
- 2026-11-24 [fix] RV1-01: `task-remove.ps1` disables the task before stopping it, so the 5-minute repeat cannot start a new copy meanwhile
- 2026-11-24 [fix] RV1-02: `DATA_DIR` inside the project must be `data/` or below it (the only ignored folder); outside the project is allowed; tests
- 2026-11-24 [fix] RV1-03: `SITE_API_URL` is parsed with `new URL()` (http or https, a host); tests for a bad port, a broken host, another scheme
- 2026-11-24 [fix] RV1-04: a settings error at startup is also written to `data/logs/` (run hidden there is no console)
- 2026-11-24 [fix] RV1-05, RV1-06: README: before `npm start` by hand run `task-remove.ps1` (stopping the task leaves node running and the repeat restarts it), and the admin's machine installs a release tag. Also fixed: the script paths in README and in this card had a tab where a backslash and t were meant
- 2026-11-25 [note] Run `npm test` from `I:\` with a capital drive letter: from `i:\` Vitest loads itself twice and every suite fails before it starts (`Cannot read properties of undefined (reading 'config')`)
- 2026-11-25 [approved] The supervisor approved the merge of branch `ENV-01-skeleton`

## ENV-02 · Remote repository and CI
> status: done | priority: P1 | layer: infra | size: S | phase: 0

The supervisor chooses where the repository lives (GitHub private, Azure DevOps, self-hosted Gitea or Forgejo, or local only), records it as an ADR and sets `.project/config.json` → `delivery.host` (`github`, `gitea`, `azure`, `local`). Pull requests follow `docs/process.md` §6.

- [x] Remote chosen, recorded as an ADR and set in `delivery.host` (ADR-004)
- [x] CI runs the same checks as `delivery.checks` on every pull request (not needed when local only)
- [x] `main` is protected: merge only through a reviewed pull request whose checks pass (not needed when local only). Kept by hand: GitHub Free does not enforce rulesets on a private repository (ADR-013)

#### Log
- 2026-11-23 [created]
- 2026-11-23 [decision] github, squash merge, no coverage minimum (ADR-004)
- 2026-11-25 [start] Branch `ENV-02-remote-ci`
- 2026-11-25 [decision] CI on GitHub Actions, on Windows with Node 22, running `delivery.checks` (ADR-012)
- 2026-11-25 [note] The supervisor created the private repository `BiztechEG/TenderShare`; `main` pushed as `origin`
- 2026-11-25 [note] Pull request #1 (the workflow and ADR-012): the `checks` job ran green on GitHub, and the supervisor merged it with a merge commit (`89899eb`), not a squash, before this card was closed
- 2026-11-25 [issue] The supervisor's ruleset for `main` is not enforced: GitHub Free does not enforce rulesets on a private repository. Kept by hand; the repository's merge button set to squash only (ADR-013)
- 2026-11-25 [done] Repository `BiztechEG/TenderShare` (private) with CI: `.github/workflows/checks.yml` runs `npm ci` and `node tools/checks/run-checks.mjs` on Windows with Node 22 on every pull request to `main` and every push to it (ADR-012); the rule for `main` kept by hand (ADR-013). Files: `.github/workflows/checks.yml`, `docs/adr/012-ci-github-actions-windows.md`, `docs/adr/013-main-rule-not-enforced-on-free-plan.md`, `docs/adr/README.md`, `docs/testing.md`. Test: open a pull request to `main`; the `checks` job runs and must be green (it was on pull request #1). By hand (ADR-013): the pull request's merge button offers only "Squash and merge"; a throwaway branch with a failing test, opened as a pull request, turns `checks` red and is closed unmerged, branch deleted; before any merge, `checks` is green on the pull request's last commit and the card has its `[approved]` line
- 2026-11-25 [fix] RV4-01: the test above gained the manual steps for the `main` rule; a green pull request alone does not test it
- 2026-11-26 [approved] The supervisor approved ENV-02 and ADR-013; branch `ENV-02-main-rule` goes to `main` as a squash merge once its `checks` job is green

## ENV-03 · The old site's tests can build a fresh database
> status: done | priority: P0 | layer: infra | size: S | phase: 2

Found while testing SRC-01: in `I:\wamp64\www\Laravel6` no migration creates `user_cases` (the table was made by hand on the server), so `migrate:fresh` stops at `2026_02_15_191000_create_follow_up_classifications_table.php` and every test that uses `RefreshDatabase` fails, the project's own tests included. Fixed on the SRC-01 branch there, in its own commit.

- [x] That migration alters `user_cases` only when the table exists (the pattern `2025_10_13_215935_add_performance_indexes.php` already uses), and its `down()` names the right table
- [x] On the server nothing changes: the migration has already run there
- [x] `php artisan test` builds the test database from the migrations

#### Log
- 2026-11-24 [created]
- 2026-11-24 [start] Old site worktree `I:\wamp64\www\Laravel6-social`, branch `SRC-01-social-tenders-api`
- 2026-11-24 [note] With the fix the whole suite runs: 35 pass, 55 fail for reasons that were already there and are outside this card (columns missing from migrations such as `plans.free_plan` and `telegrams.gen`, classes such as `App\Services\Tenders\TargetDateResolver` that do not exist on this branch)
- 2026-11-24 [done] `database/migrations/2026_02_15_191000_create_follow_up_classifications_table.php` alters `user_cases` only when it exists; `down()` used the wrong name `usercases`. Test: in `I:\wamp64\www\Laravel6-social`, `php artisan test --filter=SocialTendersApiTest` builds the test database and passes
- 2026-11-24 [fix] RV2-05: `up()` and `down()` tried with and without `user_cases` on the local test database `tenderegypt_testing` (all four paths work, the database left as migrated). No automated test: in MySQL every schema change commits the test's transaction, and this PHP has no SQLite. The fresh-database path (no `user_cases`) runs on every `RefreshDatabase` test
- 2026-11-25 [approved] The supervisor approved the merge of branch `SRC-07-import-sectors` (one local pull request for SRC-01, SRC-05, ENV-03, SRC-02, SRC-06, SRC-07). The code is on the old site's branch `SRC-01-social-tenders-api`

## ENV-04 · Daily database backup
> status: done | priority: P1 | layer: infra | size: S | phase: 4 | depends: SRC-04, APR-01

Found while writing the architecture overview (ARC-01): the database lives only on the admin's PC. ADR-014, ADR-028.

- [x] At start and every hour, when no copy has succeeded yet that Cairo day, the database is copied with SQLite's online backup into `BACKUP_DIR`, file name with the date; never two copies the same day; copies older than the last 14 (a setting) are deleted from that folder only
- [x] Each copy holds, in its own `settings_state`, the time it was made (`backup_copy`) and that day as its last copy; the running database never gets `backup_copy` (ADR-028)
- [x] Tests: a start with today's copy already made, a start on a new day, a failed copy tried again the next hour, a non-default `DATA_DIR`
- [x] `BACKUP_DIR` and the number of copies are settings in `src/config.ts` and `.env.example`, with tests; `BACKUP_DIR` inside the project must be under `data/`; not set, it is `<DATA_DIR>/backups`, and a start with the copies inside `DATA_DIR` warns that they are on the same PC (ADR-028)
- [x] A failed copy is logged and alerted, and the program keeps running
- [x] README describes restoring a copy as ADR-014 lists it (task removed and no `node` left, kill switch on, copy in `<DATA_DIR>`, posts since the copy recorded before the switch goes off)

#### Log
- 2026-11-26 [created]
- 2026-11-26 [decision] Daily copy to a folder in the settings, 14 kept, browser profile not copied (ADR-014)
- 2026-11-26 [note] RV5-03, RV5-04, RV5-10, RV5-11: ADR-014 and the criteria now give the hourly catch-up, the restore steps and paths under `DATA_DIR`
- 2026-11-26 [note] RV6-01: posts made after the copy are recorded on a restore page before the kill switch goes off; depends on APR-01 for the board
- 2026-11-28 [start] Branch `ENV-04-daily-backup` from main, after APR-04 was merged
- 2026-11-28 [decision] ADR-028: without `BACKUP_DIR` the copies go to `<DATA_DIR>/backups` with a start warning; each copy marks itself; the restore page, the automatic stop on a restored copy and the restore drill move to ENV-06 (the supervisor, 2026-11-28)
- 2026-11-28 [done] `src/engine/db/backup.ts` (new): `createBackup(db, { dir, keep })`; `run()` makes the day's copy `tendershare-YYYY-MM-DD.db` with better-sqlite3's online `backup()` under a `.part` name, writes `backup_copy` and `last_backup` into the copy (one file, journal mode delete), renames it once whole, then records `last_backup` in the running database and deletes the program's copies past `keep`; any other file in the folder stays. `src/program.ts`: the `backup` option, the hourly job `database-backup` and a run at start; a failure is logged each time, alerted once a day, and never stops the program. `src/config.ts`: `BACKUP_DIR` (default `<DATA_DIR>/backups`, inside the project only under `data/`), `BACKUP_KEEP` (14, 1 to 365), `backupWarning`; `src/main.ts` warns at start when the copies are inside `DATA_DIR`. README: "Backups and restoring a copy" with ADR-014's steps (and the Windows environment note). ADR-028; `docs/architecture/overview.md`. Tests: `test/backup.test.ts` (new), `test/program.test.ts`, `test/config.test.ts` (names start "ENV-04"), passing in Cairo and UTC. How to test: `npm test`; live: `npm start`, the log says "Database copied to …" and the warning about the same PC; `data/backups/tendershare-<today>.db` exists; restart and no second copy is made
- 2026-11-28 [fix] Review batch 25: RV25-01 a folder named `..backups` in the project is refused; RV25-03 only files holding a copy's mark are counted and deleted; RV25-04 leftover parts deleted; RV25-05 pruning at every check, a failed delete logged and tried again; RV25-02, RV25-06 README restore steps: a hand start stopped and checked by `main.ts` and `/health`, targets `approved` or `publishing`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## ENV-06 · Restore page and a restored copy that stops publishing
> status: done | priority: P1 | layer: core, ui | size: S | phase: 4 | depends: ENV-04, APR-04

Split from ENV-04 (ADR-028). Needed before the first publisher (PUB-01): until something is published, no post can be missing from a copy.

- [x] While the database holds `backup_copy` (a restored copy), the kill switch is on with the reason `restored`, the start log says so, and the board shows the copy's time (ADR-028)
- [x] A restore page on the board records a post made after the copy (its platform, link, time and its tender or tenders) as published (source `restore`). Test: a post made and published after the copy, recorded there, is not selected again (CNT-01) and its target is never sent again
- [x] On the restore page the admin says every post since the copy is recorded (it asks first); that deletes `backup_copy` and lifts the stop, unless the setting or the board's switch still holds it
- [x] README's restore steps, followed as written once on a test `DATA_DIR`, including waiting past the 5-minute repeat

#### Log
- 2026-11-28 [created] Split from ENV-04 by the supervisor's choice (ADR-028)
- 2026-11-28 [decision] ADR-028: a restored copy stops publishing by itself until the restore page is done
- 2026-11-28 [start] Branch `ENV-06-restore-page`, made from `ENV-04-daily-backup` (its pull request is not merged yet); rebased on `main` once it is
- 2026-11-28 [issue] Restore drill: a stopped program leaves `tendershare.db-wal` and `-shm` beside the old file, and README step 3 said to delete them, which drops the old database's last changes. Step 3 now renames them with the old file (`tendershare.db.broken-wal`)
- 2026-11-28 [note] Restore drill run in a throwaway worktree with a test `.env` (port 4310, no tokens, a closed site port) and `node src/main.ts` by hand: steps 1 to 5 as written, including both checks again after 5 minutes, the start warning with both reasons, no second copy that day, the copy's post recorded with its link, a post made after the copy recorded, "done" leaving the stop to `KILL_SWITCH=on`, and publishing back after `KILL_SWITCH=off` and a restart. Registering a Task Scheduler task was refused by Claude Code's permission check, so steps 1 and 4 with `task-remove.ps1`/`task-install.ps1` wait for the supervisor (last criterion open)
- 2026-11-28 [done] A restored copy stops publishing by itself: `killSwitch()` has a third reason, `restored` (the copy's time from `backup_copy`), the start log names it with the restore page's address, and the board's red bar shows the copy's time and links to `/restore`. The restore page lists the copy's approved or publishing posts (record a link: published, never sent again; "not published": back to approved), records a post made after the copy as a post of kind `restored` with one published target and its tender IDs (CNT-01 counts them), lists what was recorded, and "خلصت التسجيل" (asks first) deletes `backup_copy`. Files: `src/engine/posts/posts.ts`, `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/program.ts`, `src/main.ts`, `src/tenders/day-posts.ts`, `test/restore.test.ts`, `test/program.test.ts`, `test/kill-switch.test.ts`, README (restore steps 2, 3, 5), `docs/architecture/overview.md`. Test: `npm test`; by hand, the README restore steps on a test `DATA_DIR`, then open `/` and `/restore` on the board
- 2026-11-28 [decision] ADR-029: no post is made or swapped while restoring; the restore page lists every unsettled target of the copy and records the idea's item kinds (tenders, the archive day)
- 2026-11-28 [fix] Review batch 26 (Codex): RV26-01 nothing new while restoring, every unsettled target listed, a duplicate record of a listed post refused; RV26-02 "not published" refused for a target with a platform ID; RV26-03 an archive day can be recorded and counts as done; RV26-04 tender IDs and days checked, Arabic digits read; RV26-05 a record that fails part way leaves nothing (tests in `test/restore.test.ts`, `test/archive-post.test.ts`, `test/day-posts.test.ts`)
- 2026-11-28 [fix] Review batch 27 (Codex, re-review of batch 26): RV27-01 nothing expires while restoring, and an item recorded on the restore page for a platform is never approved there again (a copy's target revived after cannot repeat it); RV27-02 the swap is refused on a copy before the idea picks, and never swaps in an item recorded on one of the post's platforms; RV27-03 a tender ID is any whole number above 0 that fits, as the API contract takes it
- 2026-11-28 [note] Task Scheduler steps of the restore drill run with the supervisor's permission, in a throwaway worktree with a test `.env` (port 4310, no tokens, a closed site port) and a task named `TenderShare-drill` (both scripts take `-TaskName`, so no real task was touched): `task-install.ps1 -StartNow` started it hidden and made the start copy; step 1 `task-remove.ps1` left no node and no board, also after 5 minutes 40 seconds; steps 2 and 3 as written; step 4 `task-install.ps1 -StartNow` started it from the copy with the red bar, the restore link and the start warning naming the copy and `KILL_SWITCH=on`; "done" left only the setting's stop; `KILL_SWITCH=off`, steps 1 and 4 again: no stop. The drill task and worktree were removed after
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## ENV-05 · Database and scheduler
> status: done | priority: P0 | layer: core, infra | size: M | phase: 3 | depends: ENV-01

Found while planning SRC-04: no card owned the SQLite file, its schema steps or the croner jobs (overview §2 and §3, ADR-009). Only the frame is built here; each table comes with the card that uses it.

- [x] At start the program opens `<DATA_DIR>/tendershare.db` with better-sqlite3 (made if missing, WAL, foreign keys on) and closes it on stop; a database that cannot be opened stops the start with the reason logged
- [x] Schema steps are numbered per owner, the engine's (`src/engine/db/`) first, then the tender idea's (`src/tenders/db/`), and recorded in `schema_steps`; each runs once, in one transaction with its record, so a failed step leaves nothing behind and stops the start with its owner, number and name logged
- [x] A database holding a step this program does not know (made by a newer version), or a known step under another name, stops the start
- [x] The engine's first step creates `settings_state` (key, value, when it changed)
- [x] The scheduler (`src/engine/schedule/`) runs each job at its fixed Cairo time with croner, `Africa/Cairo` set on the job itself, summer time included; a job that fails is logged with its name and still runs next time; a run still going when its next time comes is skipped with a warning; two jobs with one name are refused
- [x] Tests for each rule; the boundary test covers the new engine folders

#### Log
- 2026-11-26 [created]
- 2026-11-26 [start] Branch `ENV-05-database-scheduler`. Installed `better-sqlite3`, `croner` and `@types/better-sqlite3` (ADR-009)
- 2026-11-26 [issue] A file that is not a database left its connection open and locked; `openDatabase` now closes it before failing (found by its test)
- 2026-11-26 [note] croner's `protect` does not cover `trigger()`, so the scheduler keeps its own guard against a run overlapping the last one
- 2026-11-26 [done] `src/engine/db/database.ts` (open, schema steps), `src/engine/db/steps.ts` (`settings_state`), `src/engine/schedule/scheduler.ts`, `src/engine/logger.ts`; the start and stop in `src/program.ts`, called by `src/main.ts`; `schema_steps` in overview §3. Test: `npm test`, `test/database.test.ts`, `test/scheduler.test.ts` and `test/program.test.ts` (30 tests, `ENV-05`); `npm start` makes `<DATA_DIR>/tendershare.db` and logs the step run
- 2026-11-26 [fix] RV11-01, RV11-03: stop waits for a running job; any thrown value is logged, and a job that throws at once no longer stays marked as running
- 2026-11-26 [fix] RV11-02, RV11-04: the start is `startProgram`, tested on each failure; a `DATA_DIR` that cannot hold the log folder is logged
- 2026-11-26 [issue] The `checks` job failed at `npm ci`: it adds `node-gyp rebuild` for `better-sqlite3`, and the runner has no Visual Studio. Reproduced with a fresh clone (CRLF) and `npm ci`
- 2026-11-26 [decision] ADR-019: `.npmrc` turns install scripts off; `better-sqlite3` loads its bundled binary. The fresh clone then passes every check. The supervisor accepted it on 2026-11-27
- 2026-11-27 [approved] The supervisor merged pull request #9

## ENV-07 · Backup copies kept off the machine
> status: todo | priority: P2 | layer: infra | size: S | phase: 6 | depends: ENV-04, PM-03

Split from PM-03 by the supervisor's choice (ADR-085): release 1.1.0 keeps the copies in `data\backups` on the same PC, so a failed disk or a lost PC takes the database and its copies with it (ADR-028).

- [ ] `BACKUP_DIR` in the live `.env` names a cloud-synced folder or a drive kept apart from the PC (the admin chooses it), and the start no longer warns that the copies are on the same PC
- [ ] The day's copy is made there (`tendershare-YYYY-MM-DD.db`), and the copies already in `data\backups` are moved there or kept as the admin chooses
- [ ] Once synced, that copy opened from the other place passes `PRAGMA integrity_check`
- [ ] README's backup section says which folder the admin chose and how a copy is opened from the other place

#### Log
- 2026-12-11 [created] From PM-03's `BACKUP_DIR` criteria, moved here by the supervisor's choice (ADR-085)

## ENV-08 · Meta's Advanced Access for the message replies
> status: in-progress | priority: P2 | layer: infra | size: S | phase: 6 | depends: ENG-05, ENV-09

Found on 2026-12-12 with the new page token: ENG-05's replies to Messenger messages reach only people with a role on the app. Meta refused the reply to a customer with `(#551) This person isn't available at the moment (subcode 1545041)`, while the supervisor's own message got its reply. The app TenderPublisher is Live, but `pages_messaging` (and the other new permissions) say "Ready for testing", that is Standard Access. Comment reading and comment replies on the page work with it.

- [x] `docs/meta-app-review.md` holds what Meta's App Review asks for `pages_messaging` and `instagram_manage_messages`: how the app uses each, the screencast's steps and what must be in place first
- [ ] The supervisor submits the request from the app's dashboard once ENV-09's paragraph is live on tenderegypt.com (the data deletion instructions URL, ADR-089); the card log says when
- [ ] Meta grants Advanced Access to `pages_messaging`: a reply approved on Telegram reaches a customer with no role on the app (no `(#551)` in the log)
- [ ] The same for `instagram_manage_messages` with an Instagram direct message
- Assumption: Meta's review needs Business Verification of the company; if it does, the supervisor does it first

#### Log
- 2026-12-12 [created] The supervisor chose to ask Meta for App Review after the refused Messenger reply
- 2026-12-12 [start] Branch `ENV-08-meta-app-review`
- 2026-12-12 [progress] `docs/meta-app-review.md` written: what to set up first (one call in 30 days, Business Verification, a tester for the screencast, Instagram's message access), the texts for `pages_messaging` and `instagram_manage_messages` (they say a message's text goes to OpenAI to sort it and draft the reply), the screencast's steps with English captions; README's messages paragraph links it
- 2026-12-12 [note] No review batch: docs only, no code
- 2026-12-12 [approved] The documents part merged under the supervisor's standing request to merge card after card; the card stays `in-progress` until Meta answers
- 2026-12-12 [fix] RV105-01: the texts say a message goes to OpenAI with the public data and link of the tender it links to, and nothing else about the person
- 2026-12-12 [decision] ADR-089: RV105-02, a person's message data is deleted by hand on request, told in a privacy policy paragraph on both sites (ENV-09), whose address is the data deletion URL; submit after ENV-09 is live (the supervisor, 2026-12-12)
- 2026-12-12 [progress] ENV-09 is live: the data deletion instructions URL is `https://tenderegypt.com/privacy-policy#social-messages`; the request can go once every permission shows Completed

## ENV-09 · The privacy policy tells about the Page messages and their deletion
> status: done | priority: P2 | layer: infra | size: S | phase: 6 | depends: ENG-05

Meta's App Review (ENV-08) asks for a data deletion instructions URL. The site's privacy policy gives a general right to delete one's data but says nothing about the messages and comments sent to the Page and the Instagram account, or the AI service they go to (RV105-02, ADR-089).

- [x] The privacy policy of the old site (`I:\wamp64\www\Laravel6`, `resources/views/static/privacy.blade.php`) has a paragraph with its own anchor: messages and comments to the Facebook Page and Instagram account are read by an internal tool to answer them; their text, with the public data of a tender they link to, goes to OpenAI's API to sort them and draft a reply; they are kept on the company's computer to avoid answering twice; a person asks for their deletion by a message to the Page or at info@tenderegypt.com, done within 30 days
- [x] The new site (`TenderEgypt`, its `privacy_policy` legal page sections) has the same paragraph, Arabic and English, the same way
- [x] The paragraph is live on `https://tenderegypt.com/privacy-policy`, and `docs/meta-app-review.md` gives its address as the data deletion instructions URL
- Assumption: the supervisor approves the paragraph's wording before it goes on the sites; approved 2026-12-12 with the AI service named only as an external provider, not by name

#### Log
- 2026-12-12 [created] From review batch 105 (RV105-02) and the supervisor's choice of a privacy policy paragraph only (ADR-089)
- 2026-12-12 [start] Drafting the paragraph (Arabic and English) for the supervisor's approval; the anchor is `social-messages` on both sites
- 2026-12-12 [decision] The supervisor approved the wording, with the AI service named in the privacy policy only as "an external AI service provider" (not OpenAI); `docs/meta-app-review.md` still names OpenAI to Meta's reviewers
- 2026-12-12 [progress] Old site: `resources/views/static/privacy.blade.php` has the paragraph under `<h4 id="social-messages">` before the terms, last updated 12 December 2026 (Laravel6 `002-gcs-tender-sync` `360bab0`, committed, not pushed: the branch holds 9 earlier unpushed commits). New site: migration `2026_12_12_100000_add_social_messages_privacy_section` adds the `social-messages` section before "Your Rights" once and renumbers the rest, the seeder has it, `tests/Feature/Api/PrivacyPolicySocialMessagesTest` (3 tests PASS) (TenderEgypt `main` `dcf4a471`, committed, not pushed: `main` holds 2 earlier unpushed commits). `docs/meta-app-review.md` gives `https://tenderegypt.com/privacy-policy#social-messages`. Left: the old site's upload to the live server, with the supervisor's OK
- 2026-12-12 [done] The privacy policy tells how the Facebook Page and Instagram messages and comments are handled (an internal tool, an external AI service provider, kept on the company's computers) and how to have them deleted (a Page message or info@tenderegypt.com, within 30 days). Old site `360bab0` uploaded by the supervisor with ftp-kr and live: `https://tenderegypt.com/privacy-policy#social-messages` shows the paragraph and "12 ديسمبر 2026" (the email is shown through Cloudflare's email protection, like the page's other address). New site `dcf4a471` (migration, seeder, 3 tests PASS) waits for its deploy. Test: open that address, the heading "رسائل وتعليقات صفحاتنا على فيسبوك وإنستجرام" is there; new site: `php artisan test --filter=PrivacyPolicySocialMessagesTest`
- 2026-12-12 [approved] The supervisor, in the session: work card after card, open and merge until needed; the wording approved in the session
