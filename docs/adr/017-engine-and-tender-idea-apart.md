# ADR-017: The core engine and the tender idea kept apart in one repository

- Status: accepted
- Date: 2026-11-26
- Cards: ARC-03

## Context

The supervisor wants the program to work later with other ideas, not only tenders. The design in [architecture/overview.md](../architecture/overview.md) is mostly general already: posts and their revisions, approval, the per-platform states, the board, the approval bot, the kill switch, the scheduler, the publishers, retries and the backup do not depend on what is posted. What is specific to tenders is the site API and its contract check, the selection rules, the caption and image templates, paid teasers, the archive post, the digest and the "never posted before" rule.

The options were: a separate engine project now; a boundary inside this repository now and a separate project later; or nothing until the program is finished. A separate project now would guess the engine's interface from one idea, and its hardest parts (approval per revision, browser publishing, no double posts, retries) are not yet proven on real platforms, so every fix would touch two projects. Waiting would mean rewriting code that mixes the two. No code of these parts exists yet, so drawing the boundary now costs only documents and about a day. The supervisor chose the boundary now and a separate project later (2026-11-26).

## Decision

- **Two folders:** `src/engine/` holds posts and revisions, the approval rules, the board, the approval bot, the kill switch, the scheduler, the publishers and the backup. `src/tenders/` holds the site client, the contract check, selection, captions, images, paid teasers, the archive post and the digest. `config`, `log` and `main` stay at `src/` and wire the two.
- **One direction:** nothing under `src/engine/` imports a local file outside it: not the tender idea, and not `src/config.ts` or `src/log.ts` either; `main` hands the engine its settings and a logger. `src/tenders/` may import the engine. A test in `npm test` fails if an engine file imports outside its folder.
- **The hand-off:** the idea gives the engine ready posts: the kind, the caption per platform, the image, the time and platform of each target, the items the post is built on, and its end when it has one: a fixed time after which none of its targets goes out, whatever new time it gets (for tenders: the end of the archive day for `archive`). It also gives a rule per post kind: whether it waits for its time and how long before it approval closes (for tenders: 30 minutes before for `free`, `paid` and `digest`; `archive` goes out once approved). The engine calls the idea back only to regenerate a post or swap one of its items.
- **Tables:** `post_tenders` becomes `post_items` (the item kind and the idea's ID for it). The engine's tables and the idea's tables live in the same SQLite file, each created by its own schema steps. The idea asks the engine which of its items are already posted (from `post_items` and `post_targets`) for "never posted before".
- **Daily limits per platform** (PUB-03 to PUB-05) are the engine's, counted from its own tables; how many posts the idea prepares a day is the idea's.
- **A separate project** is made only after phase 4, when a second idea is actually wanted; then `src/engine/` moves out as it is.

## Consequences

- The overview's §2 and §3 change (ARC-03), and every later card puts its code in one of the two folders.
- The rules every component keeps (approval per revision, the kill switch, never twice, no paid leak) stay where they are; the paid-leak rule belongs to the idea, the others to the engine.
- About one more working day in phase 1.
- The interface is shaped by one idea only; a second idea may still need changes to it, made when that idea comes.
