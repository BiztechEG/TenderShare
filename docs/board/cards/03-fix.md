---
id: FIX
title: Gaps found on the way
order: 3
kind: work
description: Gaps found while doing another card or in a review, each on its own card (docs/process.md).
---

## FIX-01 · Caption length checked before approval
> status: done | priority: P2 | layer: core, ui | size: S | phase: 4 | depends: EXT-03

Found in review batch 33 (RV33-01, EXT-03). Today only the publishers check a caption's length, at publish time: a
caption over a platform's limit is refused then (nothing goes out, the admin gets an alert), though it was approved.
EXT-03 adds up to 12 characters to each link (`?s=instagram`). The risk is small, since a title must fit the post's image,
but nothing stops it before approval.

- [x] Each platform's caption limits are in one place, used both by its publisher and by this check (Telegram 1024 with a photo and 4096 as text, Instagram 2200 characters and 30 hashtags; Facebook's, LinkedIn's and WhatsApp's confirmed from their docs)
- [x] No post is offered for approval with a caption over one of its platforms' limits, when the day's posts are made or on a swap. Assumption: such a tender is passed over and logged, like one whose text does not fit the image (CNT-03); confirmed with the supervisor when the card starts
- [x] A caption edit on the board that goes over the platform's limit is refused, saying the length and the limit
- [x] Not needed (the bot has no caption edit; the refusal is in the posts, so any edit is refused): a caption edit in the bot
- [x] Tests at each limit, with the card ID in their names

#### Log
- 2026-11-28 [created] From RV33-01 (review batch 33, EXT-03); the supervisor chose a card of its own
- 2026-11-29 [start] One table of caption limits in the engine, used by the publishers, the day's posts, swaps and caption edits
- 2026-11-29 [decision] ADR-044: the supervisor confirmed passing over such a tender and logging it; Facebook takes 63,206 (the guides' figure, Meta publishes none); no bot check, as the bot does not edit captions. LinkedIn 3000 is from its help, WhatsApp 1024 from guides and the Business Platform
- 2026-11-29 [fix] RV40-01: approval and a target sent again check the caption too. RV40-02: a swap checks only the open targets' platforms. RV40-03: a test for no digest when fewer than 3 fit
- 2026-11-29 [done] `CAPTION_LIMITS` in `src/engine/caption-limits.ts`, used by the five publishers (Facebook now checks too) and by the posts (made, caption edited, platform added, new content, sent again, approval); the day's posts and swaps pass over a tender with a caption over a limit before its image and log it; the digest drops tenders from its end until it fits. Files: `caption-limits.ts` (new), `posts.ts`, `publisher.ts` and the publishers, `src/tenders/day-posts.ts`, ADR-044, overview; tests `caption-limits` (new), `day-posts`, `board`, `facebook`, the publisher tests. Test: `npm test`; on the board, a Telegram caption of 1025 characters is refused with its length and the limit
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## FIX-02 · The sites refuse LinkedIn's preview bot
> status: done | priority: P2 | layer: core | size: S | phase: 4 | depends: EXT-03

Found while doing EXT-03 (2026-11-28). LinkedIn's preview bot says `LinkedInBot/1.0 (compatible; Mozilla/5.0;
Apache-HttpClient +http://www.linkedin.com)`. The old site's `BlockAutomatedClients` refuses every User-Agent naming
`Apache-HttpClient` (`config/tender_guard.php`, `blocked_agents`) with a 403, before `/s/{id}` and the tender's page.
So a LinkedIn post's tender link gets no preview, and its bot's visit is not recorded (ADR-037). Older than EXT-03.
The new system's website refuses it the same way: its FE-07 list in `proxy.js` names `Apache-HttpClient` (noted in FE-40).

- [x] The supervisor decides whether LinkedIn's preview bot may read the public pages (`/s/{id}` and a tender's page), with what check
- [x] The same rule in both systems (ADR-003), with a test that LinkedIn's User-Agent is forwarded and any other `Apache-HttpClient` is still refused
- [x] Checked against the other preview bots TenderShare's platforms use (facebookexternalhit, TelegramBot, WhatsApp)

#### Log
- 2026-11-28 [created] Found while writing EXT-03's old-site tests: LinkedIn's real User-Agent got a 403
- 2026-11-29 [start] Reading both sites' bot guards before the supervisor's decision
- 2026-11-29 [note] The new system's API never refused `Apache-HttpClient` (the mobile app sends Java agents); only its website's planned FE-07 would. The other previews name no listed tool
- 2026-11-29 [decision] ADR-045: the supervisor chose to let through a User-Agent that starts with `LinkedInBot/` and contains `linkedin.com`, on every page; any other listed tool in it is still refused
- 2026-11-29 [fix] RV41-01: the refusal tests now prove the check goes on after it skips `Apache-HttpClient`: Apache alone, and LinkedIn's agent with a tool listed before it, after it and last; FE-41's tests too
- 2026-11-29 [done] Old site (`I:\wamp64\www\Laravel6`): `allowed_agents` in `config/tender_guard.php` and `BlockAutomatedClients::allowed()`, tests in `BlockAutomatedClientsTest` and `SocialClicksTest` (FIX-02). New system (`TenderEgypt`): FE-41 amends FE-07 in `docs/plans/port-from-laravel6-fe-changes-2.md` (and the FE-07 and FE-40 notes), and `BlockAutomatedApiClientsTest` lists the previews as not refused. ADR-045. Test: in the old site, `php vendor/bin/phpunit --filter "BlockAutomatedClientsTest|SocialClicksTest"` with `DB_HOST=127.0.0.1`; in the new one, `php artisan test --filter BlockAutomatedApiClientsTest`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## FIX-03 · A SRC-01 test of the old site fails on a local database
> status: done | priority: P3 | layer: core | size: S | phase: 4 | depends: ENV-03

Found while doing EXT-03 (2026-11-28). In the old site, `SocialTendersApiTest::test_src01_paid_access_orders_by_deposit_without_sending_it`
inserts a tender with a null `deposit`, and the local `tenderegypt_testing` database refuses it ("Column 'deposit'
cannot be null"). It fails the same way without EXT-03's changes.

- [x] Find whether the test or the testing schema is wrong (the live column, read only, decides)
- [x] The test passes, and still checks that a tender with no deposit comes last in the paid list

#### Log
- 2026-11-28 [created] Found while running the old site's tests for EXT-03; fails without EXT-03's changes too
- 2026-11-30 [start] Comparing the test, the local testing schema and the live `tenders.deposit` column (read only)
- 2026-11-30 [note] The test was wrong: the live `tenders.deposit` is `int NOT NULL DEFAULT 0` (read only, 2026-11-30), with no null among 367,533 paid tenders and 178,799 at 0; the testing schema and the 2026-08-12 backup say the same. Only the 2017 migration says nullable. The new system's SRC-02 test already uses 0
- 2026-11-30 [done] Old site (`I:wamp64wwwLaravel6`): `test_src01_paid_access_orders_by_deposit_without_sending_it` in `tests/Feature/SocialTendersApiTest.php` gives the tender with no deposit 0, not null; it still comes last. Test: `php vendor/bin/phpunit --filter SocialTendersApiTest` with `DB_HOST=127.0.0.1` and the local root user: OK (11 tests)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## FIX-04 · The new system records post clicks once its website ships FE-40
> status: blocked | priority: P2 | layer: core | size: S | phase: 4 | depends: EXT-03

Moved from EXT-03 (2026-11-29, the supervisor's choice). In the new system `/s/{id}` is answered by the website
(Next.js), not the backend (ADR-038). The backend already records a click in `api/legacy/resolve` when it gets
`s=<platform>`; the website must pass it on. The change request is FE-40 in the new site's
`docs/plans/port-from-laravel6-fe-changes-2.md`, for the website developer.

- [ ] The website ships FE-40: `/s/{id}?s=<platform>` asks `api/legacy/resolve` with `s`, the visitor's User-Agent and the website's key, never caches that call, and answers a 302 to the tender with `data.query`
- [ ] The `social_clicks` migration is run on the new system's server (the supervisor)
- [ ] A test click with `?s=telegram` on the new system adds one row to its `social_clicks` and lands on the tender with `utm_source=telegram`
- [ ] The same click on both systems gives the same row (platform, free or paid, bot mark)

#### Log
- 2026-11-29 [created] Moved from EXT-03: the new system's backend records clicks, its website does not pass them on yet
- 2026-11-29 [blocked] Waits on the website developer to ship FE-40

## FIX-05 · A site answer that is not JSON says what came instead
> status: done | priority: P2 | layer: core | size: S | phase: 4 | depends: SRC-04

Found on 2026-11-30: the daily fetch and the archive failed all day with "The site's answer breaks the contract: the
answer is not JSON". The site (WAMP serving an old 2024 copy of the old site with PHP 8.1) answered 200 with an
HTML page of xdebug warnings, but neither the log nor the alert said so: finding it took reading Apache's setup.

- [x] The error says the status, the content type and the first characters of the answer (tags and runs of spaces
  removed, at most about 200 characters), in the log and the alert
- [x] Nothing secret goes in it: the request's key is never part of the answer, and the URL's query is not logged
- [x] Tests for the tenders and the archive endpoints (SRC-04, CNT-08)

#### Log
- 2026-11-30 [created] Found when the daily fetch failed on an HTML answer; the supervisor chose a card
- 2026-11-30 [start] The site client's not-JSON error gets the status, the content type and the answer's first characters
- 2026-11-30 [done] `src/tenders/site/client.ts`: an answer that is not JSON now says its status, its content type and up to 200 characters of its text (tags, scripts, styles and runs of spaces removed; the secret replaced by ***), so today's WAMP page would have read "( ! ) Deprecated: …" in the alert. Tests: `test/site-client.test.ts` (FIX-05, SRC-04, CNT-08), `npx vitest run test/site-client.test.ts`
- 2026-11-30 [fix] Review batch 43 (RV43-01 to 04): the secret hidden in the content type too, links in the answer shown as `[a link]`, a script or style with a spaced or missing closing tag left out, and the details checked in the daily fetch's and the archive's alerts (`test/daily-fetch.test.ts`, `test/archive-post.test.ts`)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## FIX-06 · A program test writes into the real log
> status: done | priority: P3 | layer: core | size: S | phase: 4 | depends: ENV-01

Found on 2026-11-30: `test/program.test.ts` ("a DATA_DIR that is a file", RV11-02) starts the program with a file as
`DATA_DIR`. The program then logs the error through its fallback logger in the repository's own `data/logs/`, so every
test run adds an `ERROR The log folder could not be made in …\a-file` line to the running program's log.

- [x] The test leaves the repository's `data/` untouched, and still checks that the reason is logged
- [x] The fallback stays where an admin looks for it when `.env` is wrong (README says `data/logs/`)

#### Log
- 2026-11-30 [created] Found in the program's log while looking into the failed fetch; the supervisor chose a card
- 2026-11-30 [start] The test runs main from a temporary root that links to the repository's code, so the fallback log lands in that root's data/logs
- 2026-11-30 [done] `test/program.test.ts`: the RV11-02 test runs main from a temporary root with the repository's `src` and `node_modules` linked in (`--preserve-symlinks-main`), and checks the reason in that root's `data/logs`; no program code changed. Test: `npx vitest run test/program.test.ts -t ENV-05`
- 2026-11-30 [fix] RV47-01: the test no longer reads the repository's real log to show it is untouched (runtime data, docs/testing.md §3); the fallback is the root main runs from, which the test proves
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms
