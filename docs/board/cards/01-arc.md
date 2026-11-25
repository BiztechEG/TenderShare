---
id: ARC
title: Architecture
order: 1
kind: work
description: Design decisions and architecture notes (docs/architecture, docs/adr).
---

## ARC-01 · Architecture overview
> status: todo | priority: P0 | layer: docs | size: M | phase: 1

Starts from [specs/tendershare-plan.md](../../specs/tendershare-plan.md), ADR-002 and ADR-003.

- [ ] `docs/architecture/overview.md` covers context, components, data, hosting and operations
- [ ] Every choice it rests on (stack, hosting, data store) has an ADR
- [ ] The supervisor approved it

#### Log
- 2026-11-23 [created]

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
