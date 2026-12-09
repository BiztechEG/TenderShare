---
id: EXT
title: Later
order: 14
kind: requirements
description: Requirements from docs/requirements.md, EXT module. After the first release.
---

## EXT-01 · Stories
> status: done | priority: P3 | layer: core, ui | size: M | phase: 6 | depends: PUB-03

- [x] A 1080×1920 version of each design: free tender, paid teaser and the archive post, from `templates/story.html` with the post's values from the API only; samples approved by the supervisor before the publishing part
- [x] Every post with an image on Instagram or Facebook gets a story target there, one minute after its post, approved with it and under the same rules (deadline, end, kill switch, platform switch, retries, unknown, alerts) (ADR-051)
- [x] A new time, a change of platforms, a new image, a swap and the admin's own image carry over to the stories; the admin can take a post's stories away
- [x] The board and the history show a story apart from its post, with its own state and link; the bot names it apart in the approval message and its alerts (ADR-054)
- [x] Instagram's story through a `STORIES` container, Facebook's through `photo_stories`; tests for each step and refusal (EXT-01)
- [ ] Tried live on the real Instagram account and Facebook page, with the supervisor's go-ahead

#### Log
- 2026-11-23 [created]
- 2026-12-02 [start] Branch `EXT-01-stories`
- 2026-12-02 [decision] ADR-051: the supervisor chose Instagram and Facebook (the only official APIs with stories), a story for every post with an image, with the post's approval, and the post's design laid out tall; a story is its own target (`format`) one minute after its post
- 2026-12-02 [progress] The story designs: `templates/story.html` and `templates/story-archive.html`, `storyHtml` (`src/tenders/render/feed.ts`), `archiveStoryHtml` (`src/tenders/render/archive.ts`), the renderer takes a size; samples in `data/samples/story-*.png` (`npm run feed:samples`). Tests: `test/feed.test.ts` and `test/archive-post.test.ts` ("EXT-01"). Waiting on the supervisor's approval of the samples before the engine and publishing part
- 2026-12-02 [approved] The supervisor approved the story samples; on to the engine and publishing part
- 2026-12-02 [decision] ADR-052: a story's approval closes with its post's; a new time, platforms and content carry over to it; "شيل الستوري" is a new revision; an archive post's story is due with it; the daily limits count stories (and ADR-051's note that they are only for LinkedIn and WhatsApp is corrected)
- 2026-12-02 [note] Found FIX-08: ENV-05's test of main reads the repository's `.env`, so with the supervisor's `DAILY_LIMIT_FACEBOOK=4` it fails on the settings check (Facebook now needs 8: three posts and the archive, each with its story). It passes with 8
- 2026-12-02 [done] A story is a target of its own (`post_targets.format`, `posts.story_image`, a schema step that keeps the targets' IDs): made with the post on Instagram and Facebook, a minute after it, approved, moved, re-sent, taken off and counted in the daily limits as ADR-052 says; Facebook's through an unpublished photo then `photo_stories`, Instagram's through a `STORIES` container; the board (story line, story image, "شيل الستوري", a failed or unknown story's own time and resolve), the bot and the history page show it as "ستوري <platform>". Files: `src/engine/db/` (`steps.ts`, `database.ts`), `src/engine/posts/` (`posts.ts`, `actions.ts`), `src/engine/platforms.ts`, `src/engine/publish/` (`facebook.ts`, `instagram.ts`, `graph.ts`, `publisher.ts`), `src/engine/board/` (`page.ts`, `server.ts`, `history.ts`), `src/engine/telegram/bot.ts`, `src/config.ts`, `src/program.ts`, `src/tenders/day-posts.ts`, `src/tenders/archive-post.ts`, `.env.example`, ADR-052, overview; tests `stories` (new), `database`, `config`, `daily-limit`, `day-posts`, `archive-post`, `facebook`, `instagram`, `board`, `approval-bot`, `history`, `program` ("EXT-01"). Test: `npm test`; on the board, after raising `DAILY_LIMIT_FACEBOOK` to 8 or more, a post on Facebook or Instagram shows its stories a minute after it. Waits on the live test, with the supervisor's go-ahead
- 2026-12-03 [fix] RV58-01: a story is not sent again alone while its post there expired or failed; the post's time takes it (`setTime`, the board shows no time form for it)
- 2026-12-03 [fix] RV58-02: right before the step that makes a post public, a post past its end or its missed hour is not sent: `beforeRetry` answers `late`, the publishers throw `TooLate`, and it fails with no retry
- 2026-12-03 [fix] RV58-03: "شيل الستوري" shows beside a failed story while any of the post's posts has not gone out, wherever it is on the board
- 2026-12-03 [note] RV58-04 waits on the supervisor: the bot sends no "published" message with a link for any post, so the criterion on the bot showing a story's state and link is not met as written
- 2026-12-03 [decision] ADR-054: the supervisor chose to keep the bot as it is: no "published" message or link for any post; a story is named apart in its approval message and alerts, its link is on the board and the history page; the criterion corrected
- 2026-12-03 [approved] the supervisor, by merging pull request #56 (squash); the batch 58 fixes and ADR-054 go to main with CNT-14's branch

## EXT-02 · Weekly report
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: PUB-02

- [x] Every Sunday at 10:00 the admin gets on Telegram: last week's published posts per platform and per sector
- [x] Clicks: moved to EXT-06 by the supervisor (2026-12-04); until then the report says clicks are not counted yet
- [x] Seen live: the first report in the admin's chats on Sunday 2026-12-06 at 10:00, once the program runs this version

#### Log
- 2026-11-23 [created]
- 2026-12-04 [start] Branch `EXT-02-weekly-report`
- 2026-12-04 [note] The clicks live in the sites' `social_clicks` and no API answers them, while TenderShare may not read a site's database (ADR-003). The supervisor chose the posts now and the clicks as a card of their own: EXT-06
- 2026-12-04 [decision] ADR-056: Sunday 10:00 (or the next hourly check that week; once a week, the first start's week skipped), the seven days before by publish time, per platform (post and story apart, feeds by kind) and per sector (tender posts, each once); clicks not counted yet
- 2026-12-04 [done] `src/tenders/weekly-report.ts`: an hourly job (and a check at start) sends, from Sunday 10:00, the seven days before (Sunday to Saturday, Cairo) to the admin's chats: per platform the targets published in the week (by their published event; feed posts by kind, stories apart), per sector the free and paid posts that went out, each once (sector from `tenders.record`, current name), and a line that clicks are not counted yet; each week once (`weekly_reports`, tenders schema step 8), the first start's week skipped, one that reached no chat sent again within the hour. The engine gives `posts.publishedBetween`; the bot and the program give `tell` (a plain message, no ⚠️; the log with the bot off). Files: `src/tenders/weekly-report.ts` (new), `src/tenders/db/steps.ts`, `src/engine/posts/posts.ts`, `src/engine/telegram/bot.ts`, `src/program.ts`, `src/main.ts`, ADR-056, overview; tests `test/weekly-report.test.ts` (new), `approval-bot`, `daily-fetch` ("EXT-02"). Test: `npm test`; live: the first report on Sunday 2026-12-06 at 10:00
- 2026-12-04 [note] The supervisor merged pull request #64 (`f40bd96`); the live criterion waits on the first report, Sunday 2026-12-06 10:00, after the program is restarted from `main`
- 2026-12-05 [note] The live program was restarted from `main` (`f627db6`, with EXT-02, EXT-04, CNT-15 and CNT-16) at 13:41; the live criterion waits on Sunday 2026-12-06 10:00
- 2026-12-06 [note] The PC's Wi-Fi was down from about 06:11 to 12:03: the report found no site and no Telegram at 10:00, 11:00 and 12:00 and tried again each hour as built; after the restart it was sent at 12:07:35 ("Weekly report sent for 2026-11-29 to 2026-12-05: 67 published"), without clicks since the site answered 404 (EXT-06 is not deployed). Waits on the supervisor to confirm it shows in the admin's chats, then the criterion is ticked and the card is `done`
- 2026-12-06 [approved] the supervisor confirmed the weekly report shows in the admin's chats; live criterion ticked, card `done`

## EXT-03 · Click tracking in both sites
> status: done | priority: P1 | layer: core | size: M | phase: 4 | depends: SRC-02

A change in both sites, the old one first (ADR-003). Moved to the publishing phase so paid teasers (CNT-07) are measured from the start (ADR-007).

- [x] `/s/{id}?s={platform}` records the click (tender, platform, time) and forwards with `utm_source` in the old site; the new system's backend records it the same way in `api/legacy/resolve` (ADR-038)
- [x] Moved to FIX-04: the new system's website ships FE-40, so `/s/{id}?s={platform}` is recorded there too
- [x] Posts carry the platform in their link
- [x] Clicks can be told apart for free posts and paid teasers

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
- 2026-11-29 [fix] RV34-01: a log that cannot be written no longer stops the forward; RV34-02: the bot test covers crawler, spider and preview alone (old site, `tests/Feature/SocialClicksTest.php`, 8 tests)
- 2026-11-29 [decision] ADR-038: in the new system `/s/{id}` is answered by the website (Next.js), so the supervisor chose: the backend records in `api/legacy/resolve`, and the website gets the change request FE-40
- 2026-11-29 [progress] Part 3 of 3 written in the new site (`F:\Biztech\Projects\Tender\TenderEgypt`, uncommitted): migration `2026_11_29_100000_create_social_clicks_table.php`, `app/Services/SocialClickRecorder.php`, `LegacyLinkController` (`s`, `data.query`, `no-store`), `tests/Feature/Api/SocialClicksTest.php` ("ext03", 9 tests; with `LegacyLinkResolveTest`, 18 pass), OpenAPI, FE-40 in `docs/plans/port-from-laravel6-fe-changes-2.md`. Test: `php vendor/bin/phpunit --filter SocialClicksTest` on a local `tender_egypt_testing`. The new system counts clicks only once the website ships FE-40
- 2026-11-29 [progress] Review batch 35 (the new site's part): no findings
- 2026-11-29 [note] The supervisor chose to move the new system's website part (FE-40, by the website developer) to its own card, FIX-04, so this card can go to review
- 2026-11-29 [done] Post links carry `?s=<platform>` (`src/tenders/content/caption.ts`, `src/tenders/day-posts.ts`); the old site records the click in `social_clicks` and forwards with `utm_source` (`HomeController::short`); the new system's backend records it in `api/legacy/resolve` (`SocialClickRecorder`), its website waits on FE-40 (FIX-04). ADR-036, ADR-037, ADR-038; reviews 33 to 35. Test: `npm test` ("EXT-03"); in each site `php vendor/bin/phpunit --filter SocialClicksTest` on a local testing database
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## EXT-04 · Educational posts
> status: done | priority: P3 | layer: core | size: M | phase: 6 | depends: APR-01

The supervisor's choices on 2026-12-04 (S17): Claude drafts the library and the supervisor approves it; one post a week on a set day and time; Telegram, Facebook and Instagram; a new design in the site's brand with its story; the library also gives the subscription's benefits, and a number only as a cost a day, never the price (ADR-057).

- [x] A fixed content library; its posts go through the same board and approval
- [x] The library has tips on tenders and the subscription's real benefits (only what both site systems give); no price, a cost a day only from `EDUCATION_DAILY_COST`
- [x] One post a week on `EDUCATION_DAY` at `EDUCATION_TIME`, on `EDUCATION_PLATFORMS`, with its story; the library cycles, a missed week keeps its lesson
- [x] The supervisor approved the library's texts
- [x] The supervisor approved the design's samples: moved to CNT-15 with the new designs, approved there on 2026-12-04

#### Log
- 2026-11-23 [created]
- 2026-12-04 [start] branch EXT-04-educational-posts, from EXT-02-weekly-report (its schema step 8 and ADR-056 come first)
- 2026-12-04 [decision] ADR-057: one lesson a week from a fixed library (tips and the subscription's real benefits), Telegram, Facebook and Instagram by default, a cost a day from a setting and never the price
- 2026-12-04 [issue] the live `.env` has `DAILY_LIMIT_FACEBOOK=8`; with the educational post Facebook gets 10 on its weekday (3 posts, the archive and the lesson, each with its story), so the settings check refuses to start until it is 10 or more, or Facebook leaves `EDUCATION_PLATFORMS`: the supervisor's choice
- 2026-12-04 [note] After the samples the supervisor asked for every design to be redone (S18, CNT-15): the lesson design and its samples approval move to CNT-15; the library's texts still wait on the supervisor here
- 2026-12-04 [note] the supervisor chose to raise it: the live `.env` now has `DAILY_LIMIT_FACEBOOK=10`, and the settings load
- 2026-12-04 [done] Weekly educational post: a 12-lesson library (7 tips, 5 subscription benefits, one with the cost a day), its design and story, one `lesson` post a week through the same approval, settings `EDUCATION_*`, the daily limits counting it. Files: `src/tenders/content/lessons.ts`, `src/tenders/lesson-post.ts`, `src/tenders/render/lesson.ts`, `templates/lesson.html`, `templates/story-lesson.html`, `src/config.ts`, `src/main.ts`, `src/tenders/kinds.ts`, `src/tenders/db/steps.ts` (step 9 `lesson_weeks`), `src/tenders/weekly-report.ts`, `src/tenders/render/samples.ts`, `.env.example`, ADR-057, overview. Test: `npm test` (`test/lesson-post.test.ts`, config, weekly report); `npm run feed:samples` and look at `data/samples/lesson-*.png` and `story-lesson-*.png`; live: set `EDUCATION_DAY` to today and a time an hour or more ahead, start the program after 07:00, and the post is on the board for approval. Waits on the supervisor: the library's texts and the samples
- 2026-12-04 [note] The supervisor approved the library's texts. `EDUCATION_DAILY_COST` not given yet: while it is empty the lesson with the cost a day is left out; `EDUCATION_URL` stays `https://tenderegypt.com`
- 2026-12-05 [fix] Review batch 64: a lesson post can be recorded on the restore page and counts as its week's (RV64-01); one post a week by the Cairo week, Sunday to Saturday, even after `EDUCATION_DAY` changes (RV64-02); a weekday the program was stopped is recorded missed at the next check (RV64-03); `EDUCATION_PLATFORMS` takes only Telegram, Facebook and Instagram (RV64-04) and refuses a list with none in it (RV64-05). Files: `src/tenders/lesson-post.ts`, `src/tenders/restore-items.ts`, `src/config.ts`, their tests. Test: `npx vitest run test/lesson-post.test.ts test/restore.test.ts test/config.test.ts`
- 2026-12-05 [approved] the supervisor, merge of PR #65 after the triage of batch 64

## EXT-05 · A short, tracked link for the archive post
> status: done | priority: P3 | layer: core | size: M | phase: 6 | depends: EXT-03, CNT-08

A review of the first day's posts (S12): the archive post's link is the site's long, percent-encoded archive address, without `?s=`, so its clicks are not counted. Deferred by the supervisor on 2026-12-01.

- [x] Both site systems answer a short archive link (like `/s/a/<date>?s=<platform>`) the same way: the click recorded in `social_clicks`, then on to the day's archive page
- [x] The archive post's caption uses it, with its platform
- [x] `GET /api/social/clicks` answers the archive's clicks per day and platform in both sites, and the weekly report shows them (the supervisor, 2026-12-05, ADR-065)
- [x] Assumption: the new system's website answers `/s/a/<date>` once FE-42 ships (FIX-04) (moved: FE-42 under FIX-04 carries it, on the website developer)

#### Log
- 2026-12-01 [created] From the review of the first day's posts (S12); deferred by the supervisor
- 2026-12-04 [note] The supervisor asks for every post's link to be short (S18, ADR-058): the tender links already are (`/s/<id>?s=<platform>`), the archive's is the long one, so this card comes with CNT-15
- 2026-12-05 [note] Review batch 63 (RV63-07): CNT-15 ships without it, as its criterion says; this card stays its own, a short archive link in both sites (old first) and the caption using it, in the queue after CNT-15
- 2026-12-05 [start] Branch `EXT-05-archive-short-link` (worktree `../TenderShare-EXT-05`)
- 2026-12-05 [decision] ADR-065: the archive API's `public_url` becomes `/s/a/<YYYY-MM-DD>` in both sites; its clicks recorded in `social_clicks` (`archive_date`), answered by `GET /api/social/clicks` as `archives` and shown in the weekly report; the new website's part is FE-42, followed on FIX-04
- 2026-12-05 [done] The archive's `public_url` is the short `/s/a/<date>` in both sites, its clicks recorded and counted; each platform's archive caption carries it with `?s=<platform>`; the weekly report adds the archive link's clicks per platform and counts their bots; `contract:check` reads `archives` (a site without it is a difference) and follows `/s/a/<date>` to the day's page. Files: `src/tenders/archive-post.ts`, `src/tenders/site/contract.ts`, `src/tenders/site/contract-check.ts`, `src/tenders/weekly-report.ts`, their tests, `docs/specs/api-contract.md`, `docs/architecture/overview.md`, ADR-065; the old site (`routes/web.php`, `HomeController`, `SocialArchiveController`, `SocialClicksController`, a migration, tests) and the new one (`LegacyLinkResolver`, `LegacyLinkController`, `SocialClickRecorder`, `SocialArchiveController`, `SocialClicksController`, `archiveShortUrl`, a migration, tests, the OpenAPI file, FE-42 in the front-end plan). Test: `npx vitest run test/archive-post.test.ts test/weekly-report.test.ts test/contract-check.test.ts`; the old site `php vendor/bin/phpunit --filter "SocialClicks|SocialArchive"`, the new one `php vendor/bin/phpunit --filter "SocialClicks|SocialArchive|SocialTenders|LegacyLinkResolve"` (fresh MySQL test databases); after deploying, `npm run contract:check -- --since <date> --date <date>`
- 2026-12-05 [fix] Review batch 71: `contract:check` requires the short archive link to send on to a day's archive page, never a page at `/s/a/<date>` itself or a year's page (RV71-01; `src/tenders/site/contract-check.ts`, its test); the old site answers 404 for a date no calendar has, as the new one does (RV71-02; `HomeController::shortArchive`, `SocialClicksTest`); both sites test the migration's `down()` and `up()` on a table holding tender clicks (RV71-03; `SocialClicksArchiveMigrationTest`). Test: `npx vitest run test/contract-check.test.ts`; the old site `phpunit --filter "SocialClicks|SocialArchive"` (38 pass), the new one `phpunit --filter "SocialClicks|SocialArchive|SocialTenders|LegacyLinkResolve"` (63 pass)
- 2026-12-05 [approved] the supervisor, in the session; merged as pull request #72 (squash)
- 2026-12-06 [note] The old site is deployed: live `contract:check` on `https://tenderegypt.com` clean on its side; the new site still waits on its deploy

## EXT-06 · Clicks through the API, in both sites
> status: done | priority: P3 | layer: core | size: M | phase: 6 | depends: EXT-02, EXT-03

A change in both sites, the old one first (ADR-003). Split out of EXT-02 by the supervisor on 2026-12-04 (S16).

- [x] Both site systems answer `GET /api/social/clicks` the same way: the clicks recorded in `social_clicks` over a date range, counted per platform and per sector, free and paid apart, preview bots apart; `docs/specs/api-contract.md` updated and `npm run contract:check` covers it
- [x] The weekly report (EXT-02) shows last week's clicks per platform and per sector from it
- [x] The answer can also count the clicks per tender, so the program compares its designs (CNT-18, ADR-060)
- [x] Assumption: the new system counts the website's clicks only once FIX-04 (FE-40) ships; the report says which system answered

#### Log
- 2026-12-04 [created] From EXT-02 (S16)
- 2026-12-04 [decision] ADR-056: clicks only through `GET /api/social/clicks` in both sites, never from `social_clicks`
- 2026-12-04 [note] The supervisor wants the three designs compared by clicks (S18, ADR-060): the clicks per tender are needed too (CNT-18)
- 2026-12-05 [start] Branch `EXT-06-clicks-api` (worktree `../TenderShare-EXT-06`)
- 2026-12-05 [decision] ADR-063: the sites answer rows per tender, platform and access (people's clicks and bots apart, the tender's sector), TenderShare sums them; the report shows the people's clicks per platform (free and paid apart) and per sector, the bots on one line, and names the system that answered
- 2026-12-05 [issue] The local MySQL hung on `migrate:fresh` dropping `tenderegypt_testing`'s tables (an InnoDB dictionary lock between the purge thread and the drop, after an unclean stop); the site tests ran on fresh `ts_ext06_legacy_testing` and `ts_ext06_new_testing` databases instead
- 2026-12-05 [done] Both sites answer `GET /api/social/clicks?from&to` (old site first): rows per tender, platform and access with `clicks` and `bots`, the tender's sector or `null`, sorted, read only, a range of at most 92 days. TenderShare reads it (`getClicks`, `readClicksAnswer`), the weekly report shows the people's clicks per platform (free and paid apart) and per sector, the bots on one line and the system that answered, and still goes out without clicks when the site does not answer; `contract:check` asks both for the clicks and fails only on a contract break, an unknown sector or different sectors (ADR-011 allowed). Files: `src/tenders/site/contract.ts`, `client.ts`, `contract-check.ts`, `contract-check-cli.ts`, `src/tenders/weekly-report.ts`, `src/main.ts`, `test/contract-check.test.ts`, `test/weekly-report.test.ts`, `docs/specs/api-contract.md`, `docs/architecture/overview.md`, ADR-063; old site `app/Http/Controllers/Api/SocialClicksController.php`, `routes/api.php`, `tests/Feature/SocialClicksApiTest.php`; new site the same plus `tests/Feature/Api/SocialClicksApiTest.php` and `TenderEGApi.openapi.yaml`. Test: `npm test` (1096 pass); old site `phpunit --filter "SocialClicks|SocialArchive|SocialTenders"` (37 pass), new site the same (44 pass); after both sites deploy, `npm run contract:check -- --since YYYY-MM-DD --date YYYY-MM-DD` shows the clicks of each system
- 2026-12-05 [fix] RV68-01: the clicks reader refuses an answer that gives one tender two sectors (`src/tenders/site/contract.ts`, test "RV68-01", the contract's `sector` note)
- 2026-12-05 [approved] The supervisor approved the merge of PR #69 after review batch 68
- 2026-12-06 [note] The old site is deployed: live `contract:check` on `https://tenderegypt.com` clean on its side; the new site still waits on its deploy

## EXT-07 · Clicks report on the board
> status: done | priority: P2 | layer: core, ui | size: M | phase: 6 | depends: EXT-06, CNT-18, EXT-05

The weekly report (EXT-02, EXT-06) gives the week's sums once a week on Telegram; the supervisor wants them inside the program, link by link, to pick the best design and see where the visitors come from (S23).

- [x] A "الإحصائيات" page on the board, beside the history, for a range of days (the last 7 days by default, at most 92 as the API allows), read from `GET /api/social/clicks` when the page opens; never from a site database (ADR-003)
- [x] Per link: each tender post published in the range, once, with its tender number and title, day, design, the platforms it went out on and the people's clicks on each and in all, most clicks first; the archive link's clicks per day and platform
- [x] Per platform (the traffic source): the people's clicks, free and paid apart, and the preview bots on one line apart
- [x] Per design (CNT-18, ADR-064): posts, clicks and clicks per post, counted by the same rule as the weekly report (the same code, not a copy)
- [x] Per sector: the people's clicks
- [x] The page names the system that answered; when the site does not answer, it says so and shows no number
- [x] Tests for each rule, with `EXT-07` in their names
- Assumption: the numbers are read live from the site each time the page opens; nothing new is stored
- The last 7 days by default: the supervisor, 2026-12-09
- Assumption: a link's clicks are the clicks of the post's tender from the platforms it went out on in the range, as the weekly report counts them (ADR-064); Linktree's own clicks are not counted (ADR-069)

#### Log
- 2026-12-09 [created] From the supervisor's request in the session (S23): the clicks per link, design and platform as a report inside the program
- 2026-12-09 [start] Branch `EXT-07-clicks-report` (worktree `../TenderShare-EXT-07`)
- 2026-12-09 [decision] ADR-071: the idea adds its own pages to the board (`pages`), `/clicks` read live from the site each time, one counting for the page and the weekly report
- 2026-12-09 [done] The board's "الإحصائيات" (`/clicks`): for a range of days (last 7 by default, at most 92), read from `GET /api/social/clicks` each time it opens, it shows the clicks per platform (free, paid, archive), per design with the best per post marked, every tender post's link with its title, day, design and clicks per platform ("—" where it did not go out), the clicks no post of the range took per tender, the archive link per day, and per sector; the bots and the answering system beside the totals; no number when the site does not answer. The counting moved to `src/tenders/clicks.ts` and the weekly report uses it (its output unchanged). Engine: `pages` on `startProgram` and the board, linked in the header (ADR-071). Files: `src/tenders/clicks.ts`, `src/tenders/clicks-page.ts`, `src/tenders/weekly-report.ts`, `src/engine/board/{server,page,history}.ts`, `src/program.ts`, `src/main.ts`, `test/clicks-page.test.ts`, `test/board.test.ts`, `test/program.test.ts`, `docs/architecture/overview.md`, ADR-071. Test: `npx vitest run test/clicks-page.test.ts test/board.test.ts test/weekly-report.test.ts test/program.test.ts`; on the running program open `http://127.0.0.1:4300/clicks`, then try "آخر 30 يوم" and a range of your own
- 2026-12-09 [fix] RV90-01: a story carries no link (ADR-051), so a post's story targets no longer count as platforms its link went out on (`src/tenders/clicks.ts`); the weekly report gets the same fix
- 2026-12-09 [approved] The supervisor approved EXT-07 and asked to merge PR #86 and restart the program
