---
id: ARC
title: Architecture
order: 1
kind: work
description: Design decisions and architecture notes (docs/architecture, docs/adr).
---

## ARC-01 · Architecture overview
> status: done | priority: P0 | layer: docs | size: M | phase: 1

Starts from [specs/tendershare-plan.md](../../specs/tendershare-plan.md), ADR-002 and ADR-003.

- [x] `docs/architecture/overview.md` covers context, components, data, hosting and operations
- [x] Every choice it rests on (stack, hosting, data store) has an ADR
- [x] The supervisor approved it

#### Log
- 2026-11-23 [created]
- 2026-11-26 [start] Branch `ARC-01-overview`
- 2026-11-26 [decision] Daily database copy to `BACKUP_DIR`, 14 kept, browser profile not copied (ADR-014); the work is card ENV-04, which PUB-01 now depends on
- 2026-11-26 [done] `docs/architecture/overview.md`: context, the components with their folders and requirements, the rules every component keeps (approval per revision, kill switch, never twice, no paid leak), the SQLite tables and the per-platform post states, hosting and operations (install, start, update, alerts, cutover, backup and restore), the open point left to PUB-03. Every choice points to its ADR (002, 003, 005 to 010, 014 to 016). Files: `docs/architecture/overview.md`, `docs/adr/014-daily-database-backup.md`, `docs/adr/015-facebook-published-at-its-time-by-the-program.md`, `docs/adr/016-retry-policy-per-publisher.md`, `docs/adr/README.md`, `docs/requirements.md` (PUB-02, PUB-06), cards in `02-env.md` (ENV-04), `12-apr.md`, `13-pub.md`. Test: read the overview against the ADRs and requirements; `node tools/board/build-board.mjs --check` passes
- 2026-11-26 [decision] Facebook published at its time by the program (ADR-015); browser publishers do not retry, unknown results never retried by themselves (ADR-016). Both from review batch 5
- 2026-11-26 [fix] RV5-01 to RV5-15 (batch 5): approval per revision and deadline checked when approving, archive and digest posts, `unknown` and `missed` paths, backup catch-up and restore, paths under `DATA_DIR`, links for EXT-03, the entity `null` rule, the contract check's link requests
- 2026-11-26 [fix] RV6-01 to RV6-05 (batch 6, re-review of the batch 5 fixes): posts made after a restored copy recorded before publishing resumes; a post's content fixed once a target goes out, time per target; the kill switch checked before every retry; failed and unknown targets sent again with a new time; the archive exception in APR-03's criteria
- 2026-11-26 [approved] The supervisor approved the architecture overview and ADR-014 to ADR-016; branch `ARC-01-overview` goes to `main` as a squash merge once its `checks` job is green

## ARC-03 · Engine and tender idea kept apart
> status: done | priority: P1 | layer: docs, core | size: M | phase: 1

The supervisor wants the program to work with other ideas later, not only tenders. Inside this repository, the core engine (posts, approval, publishing) and the tender idea (what is posted and how it is written) are kept apart, so the engine can move to its own project later without being rewritten (ADR-017).

- [x] `docs/architecture/overview.md` §2 puts every component under `src/engine/` (posts and revisions, approval rules, board, approval bot, kill switch, scheduler, publishers, backup) or `src/tenders/` (site client, contract check, selection, captions, images, paid teasers, archive, digest); `config`, `log` and `main` stay at `src/` and wire the two
- [x] The hand-off is written in §2: the idea gives the engine ready posts (kind, caption per platform, image, time and platform per target, the items it is built on) and a deadline rule per post kind (30 minutes before for `free`, `paid` and `digest`; the end of the day for `archive`); the engine calls the idea back only to regenerate a post or swap an item
- [x] §3: `post_tenders` becomes `post_items` (the item kind and the idea's ID for it); the idea keeps its own tables; "never posted before" (CNT-01) is asked by the idea from the engine, which reads `post_items` and `post_targets`
- [x] `src/board/` moves to `src/engine/board/`, and a test in `npm test` fails when a file under `src/engine/` imports a local file outside it (the tender idea, the settings, the log)
- [x] `docs/plan.md`: phase 1's estimate includes this card
- [x] The supervisor approved it

#### Log
- 2026-11-26 [created] The supervisor asked to keep the engine apart from the tender idea now, and a separate project only later
- 2026-11-26 [decision] ADR-017: engine and tender idea apart in one repository; the engine never imports the idea; a separate project only after phase 4 and a second idea
- 2026-11-26 [start] Branch `ARC-03-engine-boundary`
- 2026-11-26 [done] `docs/architecture/overview.md` §2 splits the components into the engine (`src/engine/`: posts, scheduler, board, approval bot, publishers, backup) and the tender idea (`src/tenders/`: site client, contract check, selection, captions, images) and adds how the two work together (the idea's jobs, a rule per post kind, regenerate and swap, ready posts with their items); each rule names its part. §3 splits the tables, `post_tenders` became `post_items`, schema steps per part. The board moved to `src/engine/board/`; `test/boundary.test.ts` fails when an engine file imports a local file outside `src/engine/` (rule made stricter than first written: not the settings or the log either; ADR-017 updated). Phase 1 estimate in `docs/plan.md`. Files: `docs/architecture/overview.md`, `docs/adr/017-engine-and-tender-idea-apart.md`, `docs/adr/README.md`, `docs/plan.md`, `CLAUDE.md`, `src/engine/board/server.ts`, `src/main.ts`, `test/board.test.ts`, `test/boundary.test.ts`. Test: `npm test` (the boundary test); read §2 and §3 against ADR-017
- 2026-11-26 [fix] RV8-01 to RV8-04 (batch 8): the boundary test reads the syntax tree (rolldown's parser) and refuses imports it cannot check and `file:` URLs; the per-platform daily limits are the engine's; a post's fixed end (the archive day) that a new time cannot pass
- 2026-11-26 [approved] The supervisor approved the engine and tender idea split and ADR-017; branch `ARC-03-engine-boundary` goes to `main` as a squash merge once its `checks` job is green

## ARC-02 · Choose the stack
> status: done | priority: P0 | layer: docs | size: S | phase: 0

The supervisor chooses the language, framework, data store and test tools; each choice is an ADR and goes into `CLAUDE.md` → Stack, Code conventions and Commands.

- [x] Stack chosen and recorded as an ADR (ADR-002)
- [x] Moved to ENV-01: `CLAUDE.md` Code conventions and Commands, once the remaining tools are chosen (`CLAUDE.md` Stack is filled)
- [x] Moved to ENV-01: build and test commands in `delivery.checks`, and `docs/testing.md` section 1

#### Log
- 2026-11-23 [created]
- 2026-11-23 [decision] Node.js and TypeScript on the admin's Windows machine, SQLite, Playwright (ADR-002); board framework, Telegram library, scheduler, test runner and service install left to ENV-01
- 2026-11-25 [approved] The supervisor approved the stack (ADR-002, with ADR-009 and ADR-010 from ENV-01)
