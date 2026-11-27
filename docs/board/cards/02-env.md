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
> status: todo | priority: P1 | layer: infra | size: S | phase: 4 | depends: SRC-04, APR-01

Found while writing the architecture overview (ARC-01): the database lives only on the admin's PC. ADR-014.

- [ ] At start and every hour, when no copy has succeeded yet that Cairo day, the database is copied with SQLite's online backup into `BACKUP_DIR`, file name with the date; never two copies the same day; copies older than the last 14 (a setting) are deleted from that folder only
- [ ] Tests: a start with today's copy already made, a start on a new day, a failed copy tried again the next hour, a non-default `DATA_DIR`
- [ ] `BACKUP_DIR` and the number of copies are settings in `src/config.ts` and `.env.example`, with tests; `BACKUP_DIR` inside the project must be under `data/`
- [ ] A failed copy is logged and alerted, and the program keeps running
- [ ] README describes restoring a copy as ADR-014 lists it (task removed and no `node` left, kill switch on, copy in `<DATA_DIR>`, posts since the copy recorded before the switch goes off), followed as written once, including waiting past the 5-minute repeat
- [ ] A restore page on the board records a post made after the copy (its link and its tender or tenders) as published, and the board shows the copy's time while the program runs restored. Test: a post made and published after the copy, recorded there, is not selected again (CNT-01) and its target is never sent again

#### Log
- 2026-11-26 [created]
- 2026-11-26 [decision] Daily copy to a folder in the settings, 14 kept, browser profile not copied (ADR-014)
- 2026-11-26 [note] RV5-03, RV5-04, RV5-10, RV5-11: ADR-014 and the criteria now give the hourly catch-up, the restore steps and paths under `DATA_DIR`
- 2026-11-26 [note] RV6-01: posts made after the copy are recorded on a restore page before the kill switch goes off; depends on APR-01 for the board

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
