---
id: ENV
title: Environment
order: 2
kind: work
description: Development environment, solution skeleton, build, tests and CI.
---

## ENV-01 · Development environment and solution skeleton
> status: todo | priority: P0 | layer: infra | size: M | phase: 0 | depends: ARC-02

- [ ] The tools ADR-002 left open are chosen and recorded as an ADR: board web framework, Telegram library, scheduler, test runner, Windows service install
- [ ] `CLAUDE.md` Code conventions and Commands filled; build and test commands in `delivery.checks`; `docs/testing.md` section 1 filled
- [ ] The project builds and its (empty) test suite runs with the commands in `CLAUDE.md`
- [ ] A new machine can be set up from `README.md` alone: tool versions, build, test and run steps, and the local URL, followed as written
- [ ] Shared build settings in one place; warnings that matter are errors

#### Log
- 2026-11-23 [created]
- 2026-11-23 [note] Two criteria moved here from ARC-02
- 2026-11-24 [decision] Start at logon by Task Scheduler; grammY, Vitest, croner, better-sqlite3 (ADR-009). The board framework waits on the supervisor: a local board, or inside the site's admin panel

## ENV-02 · Remote repository and CI
> status: todo | priority: P1 | layer: infra | size: S | phase: 0

The supervisor chooses where the repository lives (GitHub private, Azure DevOps, self-hosted Gitea or Forgejo, or local only), records it as an ADR and sets `.project/config.json` → `delivery.host` (`github`, `gitea`, `azure`, `local`). Pull requests follow `docs/process.md` §6.

- [x] Remote chosen, recorded as an ADR and set in `delivery.host` (ADR-004)
- [ ] CI runs the same checks as `delivery.checks` on every pull request (not needed when local only)
- [ ] `main` is protected: merge only through a reviewed pull request whose checks pass (not needed when local only)

#### Log
- 2026-11-23 [created]
- 2026-11-23 [decision] github, squash merge, no coverage minimum (ADR-004)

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
