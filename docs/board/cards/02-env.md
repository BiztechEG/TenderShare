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
