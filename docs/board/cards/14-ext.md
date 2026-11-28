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
- 2026-11-28 [note] RV33-01: checking a caption's length before approval was missing before this card; the supervisor chose a card of its own, FIX-01
- 2026-11-28 [fix] RV33-02: ADR-036's Consequences says a post given a new image gets the new links; it does not, since a new image keeps the post's captions (the admin may have edited them). Only new and swapped posts get the new links. The accepted ADR is not rewritten
- 2026-11-28 [decision] ADR-037: the supervisor chose a table and `utm_source`; preview bots recorded with a bot mark; free or paid from the tender itself. The table `social_clicks`, the same in both systems, with no personal data
- 2026-11-28 [issue] LinkedIn's preview bot is refused with a 403 by the old site's `BlockAutomatedClients` (its User-Agent names `Apache-HttpClient`), before `/s/{id}`: older than this card, moved to FIX-02
- 2026-11-28 [issue] The old site's `test_src01_paid_access_orders_by_deposit_without_sending_it` fails on the local testing database with and without this card's changes: moved to FIX-03
- 2026-11-28 [progress] Part 2 of 3 written in the old site (`I:\wamp64\www\Laravel6`, uncommitted): migration `2026_11_28_120000_create_social_clicks_table.php`, `HomeController::short` records the click and forwards with `utm_source`, `tests/Feature/SocialClicksTest.php` ("ext03", 7 tests pass). Test: `php vendor/bin/phpunit --filter SocialClicksTest` on a local `tenderegypt_testing`. Next: its review batch, then the new site

## EXT-04 · Educational posts
> status: todo | priority: P3 | layer: core | size: M | phase: 6 | depends: APR-01

- [ ] A fixed content library; its posts go through the same board and approval

#### Log
- 2026-11-23 [created]
