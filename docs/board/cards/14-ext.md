---
id: EXT
title: Later
order: 14
kind: requirements
description: Requirements from docs/requirements.md, EXT module. After the first release.
---

## EXT-01 · Stories
> status: todo | priority: P3 | layer: core, ui | size: M | phase: 6 | depends: PUB-03

- [ ] A 1080×1920 version of each design
- [ ] Stories published where the platform's API allows it

#### Log
- 2026-11-23 [created]

## EXT-02 · Weekly report
> status: todo | priority: P3 | layer: core | size: S | phase: 6 | depends: PUB-02

- [ ] Every Sunday at 10:00 the admin gets on Telegram: posts per platform and sector, and clicks once EXT-03 exists

#### Log
- 2026-11-23 [created]

## EXT-03 · Click tracking in both sites
> status: in-progress | priority: P1 | layer: core | size: M | phase: 4 | depends: SRC-02

A change in both sites, the old one first (ADR-003). Moved to the publishing phase so paid teasers (CNT-07) are measured from the start (ADR-007).

- [ ] `/s/{id}?s={platform}` records the click (tender, platform, time) and forwards with `utm_source`, in both systems the same way
- [x] Posts carry the platform in their link
- [ ] Clicks can be told apart for free posts and paid teasers

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] Moved from phase 6 (P3) to phase 4 (P1) with CNT-07 (ADR-007)
- 2026-11-28 [start] Branch `EXT-03-click-tracking`
- 2026-11-28 [decision] ADR-036: every tender link in a post is `public_url` with `?s=<platform>` (each platform's caption, and `s=telegram` in the digest); the archive link stays as it is. The supervisor chose small reviews: three batches on this branch (TenderShare's links, the old site, the new site), one pull request at the end
- 2026-11-28 [note] Part 1 of 3 done: `trackedUrl` in `src/tenders/content/caption.ts`; `captionsFor` in `src/tenders/day-posts.ts` builds each platform's caption with its own link; the digest's links carry `s=telegram`. Tests: `test/caption.test.ts` and `test/day-posts.test.ts` ("EXT-03"). Docs: ADR-036, `docs/specs/api-contract.md` (`public_url`). Next: the old site (recording the click, bots, free or paid), then the new one

## EXT-04 · Educational posts
> status: todo | priority: P3 | layer: core | size: M | phase: 6 | depends: APR-01

- [ ] A fixed content library; its posts go through the same board and approval

#### Log
- 2026-11-23 [created]
