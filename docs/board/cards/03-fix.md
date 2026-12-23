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
- [ ] The website ships FE-42: `/s/a/<YYYY-MM-DD>?s=<platform>` asks `api/legacy/resolve?type=archive&date=…` the same way and answers a 302 to the day's archive with `data.query`; a test click on the new system adds one archive row and lands on that day's page (EXT-05, ADR-065)

#### Log
- 2026-11-29 [created] Moved from EXT-03: the new system's backend records clicks, its website does not pass them on yet
- 2026-11-29 [blocked] Waits on the website developer to ship FE-40
- 2026-12-05 [note] EXT-05 adds FE-42 (the archive's short link `/s/a/<date>`) for the same developer, followed here (the supervisor's choice, ADR-065)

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

## FIX-07 · The board matches its approved mockup
> status: done | priority: P2 | layer: ui | size: M | phase: 4 | depends: APR-05, APR-07

Found on 2026-12-01: the supervisor opened the board and said it does not match the mockup approved for APR-05 (the
mockup in APR-05's log). Compared side by side at 1440 wide, with posts waiting and without: the header is two dark rows
with the rule note squeezed into it; a post's name is one long line ("🔒 مدفوعة · مناقصة … · القطاع: العنوان") in place
of tags over the title; only a post's own platforms show; the side's names wrap over three lines with a line per
platform; what needs the admin is crowded; with nothing waiting the page says only "مفيش". Behaviour and rules stay as
they are (APR-01, APR-03, APR-04, APR-07): the page's layout only, redesigned live with the supervisor.

- [x] One dark band: the name and the pages, the status, the platforms' switches and the kill switch; under it a light line with the rule (nothing goes out without approval, and each post's approval closes at the time shown on it: the closing time differs by kind, APR-03, so the line names no fixed half hour; RV52-03)
- [x] A post shows its tags (free or paid, the item's number, its sector, its city) over its title, from the idea; the bot and the history keep the one line
- [x] All five platforms show on a waiting post, the ones it is not on dashed
- [x] "اضغط على الصورة تكبر" under the image
- [x] The side: each post on one or two short lines (name cut with "…", the time and platforms), its links and actions small on the left
- [x] What needs the admin: the platform, the state and why in red, "ابعته تاني" and "شيله" clear
- [x] Nothing waiting: one line that says so, and when the next post goes out
- [x] Each platform in its own colour wherever it is named (chips, the side, the switches, the history page), so the eye tells them apart (the supervisor's request, live)
- [x] A mark before each state in its colour: ✓ out, ⏳ waiting or still to come, ✗ failed, missed or rejected (the supervisor's request, live)
- [x] A click on a post's image opens it in a window inside the page, with the post's captions beside it; Esc, ✕ or a click outside closes it (the supervisor's request, live)
- [x] The time and platforms panel redone: a row each; the time picked in Arabic (a day up to the post's last day, at most 14 days ahead; a time every 15 minutes, a time past the post's end on its last day refused when sent, as every time the board sends; RV52-02) in place of the browser's date field; the platforms as toggles in their colours (the supervisor's request, live)
- [x] Every button and field on every page in one look, with hover, focus and press; approve stands out, reject and stop in red (the supervisor's request, live)
- [x] The board's tests still pass, with tests for the tags, the five platforms, the colours, the marks, the image window and the Arabic time picker
- [x] Checked by eye at 1440 and 1024 pixels wide, in Arabic, right to left

#### Log
- 2026-12-01 [created] The supervisor's request on seeing the live board: redesign it live where it differs from the approved mockup
- 2026-12-01 [start] Compared with the mockup on a copy of the database with posts put back to waiting; branch `FIX-07-board-as-approved`
- 2026-12-01 [done] The board as its mockup: the rule on a light line under the status bar (out of the header), a waiting post's tags over its title from the idea's new `headline` (tenders: free or paid, number, sector, city; archive: its day and count), all five platforms with the ones it is not on dashed, "اضغط على الصورة تكبر", the side on short lines (name cut, links at the end, a line per time), what needs the admin with its reason in red and "شيله" beside the name, one line with the next post when nothing waits, and `/favicon.ico`. Files: `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/engine/posts/actions.ts` (`Headline`), `src/tenders/day-posts.ts`, `src/tenders/archive-post.ts`, `docs/architecture/overview.md`; tests `test/board.test.ts`, `test/day-posts.test.ts`, `test/archive-post.test.ts`. Test: `npx vitest run test/board.test.ts`; by eye: restart the program and open `http://127.0.0.1:4300` at 1440 and 1024 wide
- 2026-12-01 [progress] The supervisor's requests on the live redesign: each platform in its brand colour (`.p-<platform>`, `platformName`), a coloured mark before each state (`stateMark`, the board and the history page), and the image opening in a `<dialog>` with the post's captions (a `<template>` beside each image; the history page's images too). Their two requests on the program itself are APR-08 and CNT-11. Test: `npx vitest run test/board.test.ts test/history.test.ts test/platform-switches.test.ts`; by eye: click a post's image
- 2026-12-01 [progress] The time and platforms panel redone (`timeInput` gives a day and a time; `/posts/:id/time` and `/times` take `day` and `time` as well as `at`), the platforms as coloured toggles, and one style for every button, select, date and text field (the board, the history page, the restore page). Test: `npx vitest run test/board.test.ts`; by eye: open "✎ غيّر الميعاد أو المنصات" on a post
- 2026-12-01 [note] Checked by eye during the live redesign at 1440 and 1024 wide (screenshots shown to the supervisor); the supervisor said the board fits ("البورد مناسبة")
- 2026-12-01 [fix] Review batch 52: the history page's image window shows the captions of all the post's platforms, a rejected post's too (RV52-01); tests for one platform's own day and time and for a full time coming first (RV52-05); the criteria say the 14-day cap and the rule line as written (RV52-02, RV52-03)
- 2026-12-02 [approved] the supervisor, after the squash merge of pull request #47

## FIX-08 · A program test reads the repository's .env
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: ENV-05

Found while doing EXT-01 (2026-12-02). `test/program.test.ts` ("a database that cannot be opened", ENV-05) runs
`src/main.ts` from the repository's root, so main reads the repository's own `.env` for every setting the test does not
set. With EXT-01 a daily limit counts stories (ADR-052): the supervisor's `.env` (`DAILY_LIMIT_FACEBOOK=4`) fails the
settings check first, and the test fails on that, not on the database it checks. Any setting in a developer's `.env`
can do the same.

- [x] The test runs main from a temporary root with no `.env` (`linkedRoot()`, as FIX-06's test does), so only the
  settings it gives are read
- [x] It still checks the exit, the reason on stderr and the line in `DATA_DIR`'s log
- [x] The full suite passes with any `.env` in the repository (checked with a low daily limit there)

#### Log
- 2026-12-02 [created] Found while running the full suite for EXT-01: ENV-05 failed on the settings check, not the database
- 2026-12-04 [start] In a worktree from `3bfd77d` (APR-10's batch 60 fixes not committed yet), branch `FIX-08-test-env`
- 2026-12-04 [done] `runMain` in `test/program.test.ts` ("ENV-05 main logs why it could not start") now runs main from `linkedRoot()` every time, so no `.env` is read, and gives it only the four settings plus `PATH`, `SystemRoot`, `TEMP` and `TMP` from the shell, so a setting in the shell cannot leak in either; the two tests still check the exit, stderr and the log line. Checked with `DAILY_LIMIT_FACEBOOK=1` in the repository's `.env` (it failed first, as the card says) and in the shell: `npx vitest run test/program.test.ts`, then the full suite (916) and `run-checks.mjs` with that `.env` and no override. By hand: put `DAILY_LIMIT_FACEBOOK=1` in `.env`, run `npx vitest run test/program.test.ts -t FIX-08`; the `$env:DAILY_LIMIT_FACEBOOK='8'` workaround is no longer needed
- 2026-12-04 [approved] the supervisor, in the session; merged as pull request #61 (squash)

## FIX-09 · A post without an image breaks its line on the board
> status: done | priority: P2 | layer: ui | size: S | phase: 4 | depends: FIX-07

The supervisor's screenshot on 2026-12-03: on the board's side lists (approved, published, attention) the Telegram
post with no image (PUB-01's 09:00 "مناقصات النهارده" message) shows "📋 ..." as its name and its time and platform
cut into one word per line. Cause: a side line is a grid of `44px | text | end` (`.item` in `src/engine/board/page.ts`),
and `image()` returns nothing for a post without an image, so the text falls into the 44px column. The waiting card and
the history page keep their image's cell and are not hit.

- [x] A side line of a post without an image keeps the 44px place, with a plain mark instead of the image (not a link
  to an image that does not exist), so its name and line show as on any other post
- [x] Checked on every side list: approved, published and the attention list
- [x] A test (name starts "FIX-09"): a post without an image renders a placeholder in its side line, and no image link
- [x] Looked at in the browser with a post without an image beside one with an image

#### Log
- 2026-12-03 [created] The supervisor's screenshot: the Telegram-only post's line on the approved list is broken; cause found in `sideItem`
- 2026-12-03 [start] On `EXT-01-stories`'s working tree, EXT-01 not committed yet (it touches the same `page.ts`); the branch `FIX-09-image-less-line` is made from EXT-01's commit when the supervisor says commit, FIX-09's part kept apart as a patch
- 2026-12-03 [done] `sideItem` in `src/engine/board/page.ts` puts a plain "نص" square (`.thumb.none`, 44px) in the image's place when a post has no image, so its name and line keep their columns on the approved, published and attention lists (one function draws all three). Test: `npx vitest run test/board.test.ts -t FIX-09` (an approved and a published Telegram-only post: the mark, no image link). Looked at in Chromium with an image-less post under one with an image. By hand: `npm start`, the day's Telegram message on the board's side
- 2026-12-03 [approved] the supervisor, by merging pull request #57 (into `EXT-01-stories`, stacked); it reaches main with CNT-14's branch

## FIX-10 · A platform's own new time checks its story's approval and clears an old approval
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: EXT-01

Found in review batch 60 of APR-10 (2026-12-04, RV60-01 and RV60-02, fixed there in `setTimesAgain` only). The same
two gaps are in the older `setTime` and `setTimes` (`src/engine/posts/posts.ts`, EXT-01):

- A story moved with its post goes a minute after it but never past the post's end (`storyTime`). Held at the end, its
  approval closes a minute before its post's, yet only the post's time is checked. Example: post's end and new time
  23:59, clock 23:28:30: the time is taken, then the story expires as soon as it is approved.
- A failed target sent again goes back to `prepared` with its old `approved_revision`, `approved_by` and `approved_at`.
  Nothing is published by it (`claim` checks the state and the revision), but the record says it is approved.

- [x] `setTime` and `setTimes` check every story they move with `checkTime(post, storyTo, 'story')` before any change
- [x] A target sent again (`setTime`'s `move`) has its three approval fields cleared, as `newRevision` does
- [x] Tests (names start "FIX-10"), failing before the fix: both refusals change nothing; a failed feed and story sent
  again by their own time keep no approval

#### Log
- 2026-12-04 [created] Found in review batch 60 (APR-10): RV60-01 and RV60-02 hold for `setTime` and `setTimes` too
- 2026-12-04 [start] In a worktree from `1cd048d` (APR-10 with its batch 60 fixes), branch `FIX-10-own-time-approval`
- 2026-12-04 [done] In `src/engine/posts/posts.ts`: `setTime` checks the story it moves with its post (`checkTime(post, storyTo, 'story')`) and `setTimes` every story it moves, after the "nothing to change" return and before any change, so a refused time changes nothing; `setTime`'s `move` clears `approved_revision`, `approved_by` and `approved_at` on a target it sends again, as `setTimesAgain` does. Tests in `test/times-again.test.ts` (all four failed before the fix): `setTime` and `setTimes` at 23:28:30 for a post ending 23:59 refuse 23:59 with the story's closing time (23:28) and leave the targets, the revision and the record as they were; a failed feed and story sent again by the post's time, and a failed story by its own time, keep no approval. Run: `npx vitest run test/times-again.test.ts -t FIX-10`; `run-checks.mjs` passes
- 2026-12-04 [approved] the supervisor, in the session; merged as pull request #62 (squash)

## FIX-11 · WhatsApp Web stuck on its loading page fails the post
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: PUB-05

Found in the first live run after the restart (2026-12-04, post 15 at 17:00): Telegram, Facebook, Instagram and
LinkedIn went out, WhatsApp did not. WhatsApp Web stayed on its loading page for the whole 60-second wait (the
screenshot shows the logo and an empty progress bar, no QR code), and the attempt failed with a raw Playwright
timeout. The browser took about three minutes to reach the page after LinkedIn, and the log did not say where.
The supervisor chose a reload inside the same attempt (ADR-055).

- [x] WhatsApp Web that shows neither its chats nor its QR code after `WHATSAPP_WAITS.load` is reloaded once and
  waited for again; nothing is typed before that, so a reload cannot publish twice
- [x] Still loading after the reload: nothing published, with a screenshot and a plain Arabic message; no third load,
  no automatic retry (ADR-016)
- [x] The log says how long the program's browser took to open, how long WhatsApp Web took to load, and the reload
- [x] Tests (names start "FIX-11"), failing before the fix

#### Log
- 2026-12-04 [created] Post 15 on WhatsApp failed at 17:05 on WhatsApp Web's loading page (`data/screenshots/whatsapp-39-…`); the supervisor chose a reload within the attempt (ADR-055)
- 2026-12-04 [start] In a worktree from `main` `590c062`, branch `FIX-11-whatsapp-reload`
- 2026-12-04 [done] In `src/engine/publish/whatsapp.ts`: after `goto`, a page that shows neither Channels nor the QR code within `waits.load` is reloaded once (`page.reload`) and waited for again; still loading, `NothingPublished` "واتساب ويب فضل بيحمّل N ثانية ومافتحش، حتى بعد reload مرة" with its screenshot; an optional `log` gets "had not loaded in N s; reloading it once" and "WhatsApp Web loaded in N s". `src/engine/publish/browser.ts`: `createBrowser` takes an optional `log` and writes "The program's browser opened in N s". `src/main.ts` hands both the program's logger. ADR-055. Tests in `test/whatsapp.test.ts` (all four failed before the fix): a page that loads in time is loaded once and its time logged; a page stuck once is reloaded and published; a page stuck twice publishes nothing, with a screenshot, after two loads; the browser's opening time is logged. Run: `npx vitest run test/whatsapp.test.ts -t FIX-11`; `run-checks.mjs` passes. Live: the next WhatsApp post's log shows "WhatsApp Web loaded in N s"
- 2026-12-04 [fix] RV62-01: `createBrowser` writes the opening time inside the `try` that closes the browser, and ignores a line that cannot be written (test "RV62-01")
- 2026-12-04 [approved] the supervisor, in the session; merged as pull request #63 (squash)

## FIX-12 · The program tests that start main time out under load
> status: done | priority: P3 | layer: infra | size: S | phase: 6 | depends: FIX-08

Seen several times since FIX-08 (last on 2026-12-05): under the full `run-checks.mjs` load, `test/program.test.ts`
fails now and then with Vitest's "Test timed out in 5000ms" on "a database that cannot be opened" (FIX-08) or "a
DATA_DIR that is a file" (RV11-02), and passes when run alone. Likely cause: both run `node src/main.ts` with
`spawnSync` (`runMain`, limit 20 s), but the test itself keeps Vitest's default 5 s, so a slow start of Node on a busy
machine fails the test before main has answered. A flaky check hides real failures and costs a rerun before each pull
request.

- [x] The cause is confirmed (a slow run reproduced, or the time main takes measured under the full suite's load)
- [x] Each test that starts main has a time limit above the spawn's own, or the spawn is made so a slow start cannot
  fail the test; no other test's limit is raised
- [x] Main still has to answer: a main that hangs fails the test with a clear reason, not a silent wait
- [x] `run-checks.mjs` passes several times in a row with no timeout in `test/program.test.ts`

#### Log
- 2026-12-05 [created] From NEXT.md: `test/program.test.ts` times out now and then under `run-checks.mjs` (5 s) and passes alone
- 2026-12-05 [start] In a worktree from `main` `4acefb6`, branch `FIX-12-main-test-timeout`
- 2026-12-05 [done] Cause confirmed: the two tests take about 1 s alone and 3 to 4 s under the full suite against Vitest's 5 s, and with every core busy (24 busy loops on 12 cores) both failed with "Test timed out in 5000ms" (main took 14 to 17 s). `test/program.test.ts`: `MAIN_LIMIT_MS` (30 s) for main's spawn, the ENV-05 describe's own limit 10 s above it, and `exited()`, which fails a child killed at its limit with that limit and its stderr named (test "FIX-12"). After it, the same load passes (about 12 s each) and `run-checks.mjs` passed three times in a row. Test: `npx vitest run test/program.test.ts -t "ENV-05 main logs"`
- 2026-12-06 [fix] RV72-01: a test that the limits stay in order (`MAIN_LIMIT_MS` above 17 s, the test's `task.timeout` above it), failing when either is reverted
- 2026-12-06 [approved] The supervisor approved FIX-12 and its merge after review batch 72 (1 finding, fixed)

## FIX-13 · WhatsApp confirms an update that did go out
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: PUB-05, FIX-11

Post 24 (the archive post, 2026-12-06 12:12) was sent to the WhatsApp channel, but the publisher saved it as `unknown`
("may or may not have been published": "الرسالة الجديدة ماظهرتش في القناة") and asked the admin to look; the
supervisor confirmed it went out, and its link was saved by hand. Its screenshot
(`data/screenshots/whatsapp-78-2026-12-06T10-14-12-681Z.png`) shows the new update at 12:13 with its image and caption
and one tick. `newUpdate` in `src/engine/publish/whatsapp.ts` takes the channel's newest update only when its id is
new, matches its pattern and its text starts like the caption (first 60 characters, no emoji or spaces): one of these
did not hold on the real page. A false `unknown` makes the admin check the channel by hand after every post.

- [x] The cause is found from the real page (the update's id attribute, its row and its text as WhatsApp shows them) and said in the log
- [x] A test with that page's shape fails first, then passes: such an update is confirmed and its link saved
- [x] An update that really did not appear still ends `unknown` (RV38-01: an older update is never taken for it)
- [x] Seen live: the next WhatsApp post is saved `published` with its link, with no message to the admin

#### Log
- 2026-12-06 [created] From post 24: the supervisor confirmed it reached the WhatsApp channel though the program saved it `unknown`
- 2026-12-06 [start] In the worktree `TenderShare-FIX-13`; the real channel page is read with the program's profile while no LinkedIn or WhatsApp post is due (only post 26 at 20:00, API platforms), nothing sent
- 2026-12-06 [issue] The cause, from the real channel page (read with the program's profile, nothing sent): WhatsApp shows the lines that start with "• " as a list (`<ul><li>`), and the bullets are not in the update's text. Post 24's first bullet is within the caption's first 60 characters, so its text never matched; post 23's fell just after them. The id (`3EB0…`, the one `#main [data-id]`), the row and its `wds-ic-delivered` icon were as the publisher expects
- 2026-12-06 [decision] ADR-066: the update is matched by the caption's first 60 letters and digits only (no emoji, spaces, punctuation, bullets, `1. ` or formatting marks); replaces only that text rule of ADR-043's step 7
- 2026-12-06 [done] `plain` in `src/engine/publish/whatsapp.ts` keeps letters and digits only, after a line's `1. `; the fake WhatsApp in `test/whatsapp.test.ts` shows "• " lines as the real page does, and three FIX-13 tests use post 24's caption (confirmed and its link returned, failing first; no update after Send still `unknown`; an older delivered update with the same caption never taken, RV38-01). The link stays WhatsApp Web's address (ADR-043). Files: `whatsapp.ts`, `whatsapp.test.ts`, ADR-066, overview. Test: `npx vitest run test/whatsapp.test.ts`; live: the next archive post on WhatsApp ends `published` with no message to the admin
- 2026-12-06 [fix] Review batch 75: RV75-01 a WhatsApp caption with no letter or digit is refused before the browser (any new update would pass for it); RV75-02 a numbered list's `1. ` is left out of the caption only, so a number a list line holds still matches; RV75-03 the no-update test now closes the preview and shows no update (`noUpdate`), with an earlier delivered one with the caption. ADR-066 says the first two
- 2026-12-06 [note] The supervisor approved the merge of PR #76 after review batch 75; the live criterion waits on the next WhatsApp post after the program is restarted from `main`, then the card is `done`
- 2026-12-09 [approved] Live criterion met and approved by the supervisor: posts 27, 31, 33, 37 (2026-12-07, 08) and 42 (2026-12-09, after its new time) saved `published` on WhatsApp with no message to the admin (archive posts 31, 37, 42 open with the bullets that hid the match before)

## FIX-14 · LinkedIn's image gets its alt text
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: PUB-04, CNT-14

CNT-14 sends the alt text through LinkedIn's image editor in the browser, with the field names guessed, not read
from the real page (its log). Posts 23 and 24 (the archive posts of 2026-12-05 and 2026-12-06), the only LinkedIn posts
with an alt text so far, both went without it: "its image went without its alt text (locator.click: Timeout 5000ms
exceeded.)". The post itself still went out, as built (RV59-01). So the alt text has never reached LinkedIn.

- [x] LinkedIn's alt text button and field are read from the real company-page editor (`npm run browser:login -- linkedin` profile, the program stopped, nothing posted) and said in the log
- [x] The publisher uses them: a test with that page's shape fails first, then passes
- [x] A failure there still never stops the post (RV59-01) and is still logged
- [x] Seen live: the next LinkedIn post with an alt text shows it on the published image, with no error in the log

#### Log
- 2026-12-06 [created] From the log of posts 23 and 24: LinkedIn's alt text step timed out both days
- 2026-12-06 [start] In the worktree `TenderShare-FIX-14`; the real company-page editor is read with the program's profile while the program runs (it opens the profile only for a LinkedIn or WhatsApp post, none due before tomorrow's archive post), a sample image added, nothing posted (the composer discarded)
- 2026-12-06 [issue] The cause, from the real page (2026-12-06, LinkedIn in English): the image editor is a dialog named "Editor" with a button "Alternative text"; it opens a panel "Add alt text" with a textbox "Alt text*" (1,000 characters at most) and a button **"Add"**, disabled until the field has text, and a "Back" button. The publisher looked for Save, Done or Apply, so its click timed out and Back left the panel. A second read filled the field and clicked Add: the panel closed, and reopened it showed the text with an "Update" button. The editor itself also has an "Add" (more media) and a "Back" (to the composer), hidden while the panel is open
- 2026-12-06 [done] `LINKEDIN_UI` in `src/engine/publish/linkedin.ts` holds the real names (the "Editor" dialog, "Alternative text", the "Add alt text" panel, the "Alt text*" field, the panel's "Add" and "Back"); `addAltText` looks only inside the Editor dialog, clicks Add after the field is filled, and clicks Back only while the panel's heading shows (the editor's own Back would drop the image). The fake LinkedIn in `test/linkedin.test.ts` now has the real page's shape (the panel takes the editor's place, Add disabled while empty, the editor's own Add and Back); the CNT-14 test failed first, then passed, with a FIX-14 test for a 400-character alt text; the three failure cases (no button, Add does nothing, another field name) still post without it and log why. A dry run of the worktree's publisher on the real page with the kill switch on: the alt text set with no error, Next, the caption, then it stopped before Post; nothing posted. Files: `linkedin.ts`, `linkedin.test.ts`, overview. Test: `npx vitest run test/linkedin.test.ts`; live: the next LinkedIn archive post logs no "went without its alt text" and its image shows the alt text
- 2026-12-06 [fix] Review batch 76: RV76-01 the panel's Back is looked for only beside its "Add alt text" heading (read from the real page: they share a header), so a panel closed meanwhile by a late Add never leads to the editor's own Back, which drops the image; test: a late Add still posts with the image (failed before)
- 2026-12-06 [note] The supervisor approved the merge of PR #77 after review batch 76; the live criterion waits on the next LinkedIn post after the program is restarted from `main`, then the card is `done`
- 2026-12-09 [approved] Live criterion met by the log and approved by the supervisor: posts 27, 31, 33, 37 (2026-12-07, 08) and 42 (2026-12-09, after its new time) published on LinkedIn, each with its alt text (172 to 211 characters), and no "went without its alt text" line; the published images were not opened in a browser

## FIX-15 · A restart that really restarts the program
> status: done | priority: P2 | layer: infra | size: S | phase: 6 | depends: ENV-01

Restarting the program after a `.env` change (2026-12-06, the CNT-11 follow links): `Stop-ScheduledTask` ended conhost
only, the node process running `src\main.ts` kept port 4300, and the new copy started by `Start-ScheduledTask` exited
at once ("The board could not start on port 4300: listen EADDRINUSE"). `/health` still answered from the old copy, so
the restart looked done while the old settings stayed. `task-remove.ps1` already stops that node process (ENV-01); there
is no way to restart without removing the task, and the README does not say how.

- [x] `scripts\task-restart.ps1` stops the task and the node process running this folder's `src\main.ts`, starts the task, and says it is running only when `/health` answers from a new process; otherwise it fails with what it saw
- [x] The node-stopping step is shared with `task-remove.ps1`, not copied
- [x] README and the Commands in `CLAUDE.md` say how to restart after a `.env` change, and that ending the task in Task Scheduler leaves the program running
- [x] Tried on the admin's machine: a restart gives a new process ID and the log's startup lines; a second run right after works too

#### Log
- 2026-12-06 [created] Found while restarting the program for the CNT-11 follow links: the stopped task left node holding port 4300, and the new copy exited with EADDRINUSE
- 2026-12-06 [start] `task-restart.ps1` with the node-stopping step and the board port in one shared file; the new process is the one listening on the port, not one of the stopped ones
- 2026-12-06 [done] `scripts\task-restart.ps1` (new): checks the task and `BOARD_PORT` before stopping anything, stops the task and this folder's node through `Stop-TenderShare`, starts the task, and says it runs (version, process ID, the log's lines since the start) only when the process listening on the port is a new node running this folder's `src\main.ts` and `/health` answers ok; it fails with exit code 1 and what it saw (who holds the port, the log's lines) when the program exits at start or nothing answers within 90 s (`-TimeoutSeconds`). `scripts\common.ps1` (new) holds the settings reading (`BOARD_PORT`, `DATA_DIR`), the process lookup and the stop step, used by `task-remove.ps1` and `task-restart.ps1`, and the port by `task-install.ps1`. Tried on a task of its own (`TenderShareFake`, a fake `main.ts` serving `/health` on 4399, in the scratchpad): install, two restarts in a row (a new PID each time), the port held by another node (fails naming it, with the log's EADDRINUSE), a program that exits at start, no such task, a bad `BOARD_PORT` (nothing stopped), then remove; the live program untouched. Docs: README, `CLAUDE.md` Commands, overview. Test `task-scripts` (new): the scripts parse, and the stop step and the port reading are only in `common.ps1`. The live criterion waits for the merge. Test: after the merge, in the live folder `powershell -ExecutionPolicy Bypass -File scripts\task-restart.ps1` prints `Stopped 'TenderShare' (process <old>)`, then `TenderShare <version> runs: process <new>` and the start log lines; run it again at once: another new process
- 2026-12-06 [fix] Review batch 77, all 5 accepted: RV77-01 a failed stop or start enables the task again and says the program's state, the log never stops the restart; RV77-02 a process still there after the stop fails remove and restart (remove no longer says "Stopped and removed"); RV77-03 only a node whose first argument is this folder's `src\main.ts` is stopped; RV77-04 `BOARD_PORT` read as a number the way `src/config.ts` reads it; RV77-05 `test/task-scripts.test.ts` runs the restart and remove on a fake program with the task cmdlets replaced (fails with the node stop removed)
- 2026-12-06 [fix] CI on Windows Server: the tests use the temp folder's long path (the runner's is `RUNNER~1`), and the stop waits on the process's own exit (`WaitForExit` on the handle taken before the kill) rather than its absence from the process list, where an ending process can still show
- 2026-12-06 [approved] The supervisor approved the merge of FIX-15 (pull request #78, squash) after review batch 77 (5 findings, fixed) and green CI; the status stays `review` until the live criterion: two restarts in a row on the admin's machine
- 2026-12-07 [note] Live criterion met: in the live folder `scripts	ask-restart.ps1` twice in a row, each exit code 0: `Stopped 'TenderShare' (process 17696)` then `runs: process 34912` with the startup log lines (01:28:56); then `Stopped 'TenderShare' (process 34912)` then `runs: process 8328` (01:29:06). Afterwards only node 8328 runs `src\main.ts` and holds port 4300. Waits for the supervisor's approval to close
- 2026-12-07 [approved] The supervisor approved closing FIX-15 after the two live restarts

## FIX-16 · The PowerShell parse test times out on a slow CI runner
> status: done | priority: P2 | layer: infra | size: S | phase: 6 | depends: FIX-15

On 2026-12-09 the CI's Windows runner was slower than usual (`npm test` 177 s and 189 s against about 160 s), and
"FIX-15: every script parses in Windows PowerShell" (`test/task-scripts.test.ts:15`) failed twice in a row with
Vitest's "Test timed out in 5000ms" (runs 48350762037 on PR #83 and 48353057594 on `main` `b92800e`); a rerun passed.
The test starts `powershell.exe` cold with `execFileSync` and keeps Vitest's default 5 s, so a slow start fails it
before PowerShell has parsed anything. Each failure costs a CI rerun before a merge (FIX-12 was the same for main).

- [x] The cause is confirmed (the time `powershell.exe` takes for the parse measured, alone and under the full suite's load)
- [x] The test has a time limit above what a slow start takes, with the spawn's own limit below it, so a PowerShell that hangs fails with a clear reason; no other test's limit is raised
- [x] A script with a parse error still fails the test
- [x] `run-checks.mjs` passes locally, and the PR's CI passes (the CI is checked on the PR before the merge)

#### Log
- 2026-12-09 [created] Found after PUB-10's merge: the FIX-15 parse test timed out at 5 s on CI twice on 2026-12-09 (PR #83 and `main`), and a rerun passed
- 2026-12-09 [note] Priority P2 (the supervisor): the rerun on `main` `b92800e` failed again on this test alone, so `main`'s CI stays red until it is fixed
- 2026-12-09 [start] Branch `FIX-16-powershell-test-timeout` in the worktree `../TenderShare-FIX-16`: measure the parse's time, then give the test its own limit above the spawn's, as FIX-12 did for main
- 2026-12-09 [done] Cause confirmed: the parse takes 0.3 s alone, 0.67 s in the full suite and 7.8 s under 24 busy loops (failed at 5 s). PowerShell now runs with `spawnSync` and its own 30 s limit, under the test's 40 s, and a kill names the limit; new tests: a broken script is still reported, the limits stay in order, a killed child fails with its reason. RV77-04's PowerShell call keeps the default limit (the card raises no other test's). Files: `test/task-scripts.test.ts`. Test: `npx vitest run test/task-scripts.test.ts` (passed at 5.1 s under 24 busy loops), `node tools/checks/run-checks.mjs`
- 2026-12-09 [fix] RV85-01: each parse test checks its own limit and PowerShell runs through `runLimited`, which the killed-child test also uses, so removing either limit fails a test (checked by removing both)
- 2026-12-09 [approved] The supervisor approved the merge of PR #84 once its CI passes

## FIX-17 · Any test can time out at Vitest's default 5 s on a slow CI runner
> status: done | priority: P2 | layer: infra | size: S | phase: 6 | depends: FIX-16

On 2026-12-09 `main`'s CI on `f5a3842` (a hand-off commit that changed only `NEXT.md` and `docs/history/`) failed on
one test of 1241: "a time whose approval closes while the images are made is dropped then; the rest of the day is
kept (RV20-02)" (`test/day-posts.test.ts:449`) timed out at 5000 ms (run 48371694717). The same code passed on
`382640b` minutes before, and the test takes 75 ms locally: it has no real timer or wait (a fake clock and renderer).
In the same run the PowerShell tests of `test/task-scripts.test.ts` took 69 s, so the runner was starved. FIX-12 and
FIX-16 raised the limit of the tests that spawn a process, one at a time; this is the third timeout from load, now in a
test that spawns nothing, so fixing tests one by one does not end it.

- [x] The cause is confirmed (the test's time measured alone and under load, as FIX-12 and FIX-16 did)
- [x] Vitest's default limit (`testTimeout` in `vitest.config.ts`) is raised to a value a starved runner stays under, with the reason in a comment; the tests that set their own limit (FIX-12, FIX-16) keep them in order (each spawn's limit under its test's)
- [x] A test that really hangs still fails, with Vitest's timeout naming it
- [x] `run-checks.mjs` passes locally, and the PR's CI passes (the CI is checked on the PR before the merge)

#### Log
- 2026-12-09 [created] Found after the hand-off `f5a3842`: RV20-02 in `test/day-posts.test.ts` timed out at 5 s on `main`'s CI (run 48371694717) with code that had just passed; the supervisor asked for a rerun and this card
- 2026-12-09 [note] The rerun (run 48371694717, attempt 2) failed again at 5 s on another test of the same file that spawns nothing: "CNT-09 generated images in the day posts > spends no image on a tender whose post cannot show its text"; `npm test` took 225 s both times (about 160 s on earlier green runs) and `test/task-scripts.test.ts` 88 s, so `main`'s CI stays red until this card is done
- 2026-12-09 [start] Branch `FIX-17-default-test-timeout` in the worktree `../TenderShare-FIX-17`: measure the test alone and under load, then raise Vitest's default limit in `vitest.config.ts`
- 2026-12-09 [done] Cause confirmed: RV20-02 takes 0.08 s alone (its file's slowest 0.4 s); under 24 busy loops on 12 cores `test/day-posts.test.ts` alone failed 5 tests at 5 s (slowest 10.5 s), and the full suite 14 tests in 6 files (`day-posts`, `feed`, `own-image`, `scheduler`, `sector-images`, `task-scripts` RV77-04), the slowest with no limit of its own at 19.1 s, then 21.3 s; that load ran the suite in 573 s against 225 s on the failed CI runs. `vitest.config.ts`: `TEST_LIMIT_MS` 60 s for `testTimeout` and `hookTimeout` (a hook times out the same way), with the reason; the spawn tests keep their 40 s over their spawn's 30 s (FIX-12, FIX-16). New `test/test-limits.test.ts`: a test with no limit gets 60 s (fails with `--testTimeout=5000`), the limit is over 2.5 times the slowest measured and at most 120 s. A test that never ends failed with "Test timed out in 60000ms" and its name (a temporary file, removed). After it, `day-posts` under the same load passed 98 of 98. Files: `vitest.config.ts`, `test/test-limits.test.ts`, `test/task-scripts.test.ts` (comments), `docs/testing.md`. Test: `npx vitest run test/test-limits.test.ts`, `node tools/checks/run-checks.mjs`; the PR's CI
- 2026-12-09 [note] The first local `run-checks.mjs` failed once in `test/whatsapp.test.ts:320` on Playwright's own 3 s click limit inside the test (not Vitest's), with the machine's memory nearly full; it passed alone (31 of 31) and in the next full run. If it fails on CI it gets its own card
- 2026-12-09 [approved] The supervisor approved FIX-17 and the merge of PR #85 after review batch 89 (no findings) and a green CI

## FIX-18 · The new site's sector names checked against the old site's
> status: blocked | priority: P2 | layer: core | size: S | phase: 6 | depends: CNT-12, SRC-09

Split from PM-03 (ADR-085): the check waits on the new site's deploy, so the release does not. Run it together with SRC-09's live sample day.

- [ ] From CNT-12: once the new system's sector names are corrected too (ADR-048), `npm run contract:check` shows the same names on both and no sector the program does not know

#### Log
- 2026-12-11 [created] From PM-03's last criterion, moved here with the release 1.1.0 decision (ADR-085); blocked until the new site is deployed

## FIX-19 · An Instagram post refused at media_publish but published anyway is not sent again
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: PUB-03

On 2026-12-11 post 49's Instagram feed target (205, at 14:30) failed three times with "إنستجرام رفض: Application
request limit reached", and the account shows the post three times (14:30:13, 14:31:30, 14:36:52): each `media_publish`
answered with Meta's 4xx error and still published. The program reads any 4xx refusal as "nothing went out" (ADR-016)
and tried again after 60 s and 300 s. The app's usage read at 16:50 was 1% and the publishing quota 5 of 100, and the
comments reads and the post's story went out in the same minutes, so the refusal was not a real limit.

- [x] A refused `media_publish` (post or story) is tried again only when the container's `status_code` shows it was not published
- [x] A container that shows `PUBLISHED` is a published target, with the link of the account's newest post with its caption (a story: its newest story) since the attempt
- [x] When the container cannot be read, or it is published but its post is not found, the target is `unknown`: never sent again, the admin told
- [x] Meta's `error_subcode`, when it gives one, is in the refusal's message
- [x] Tests for each case with the ID FIX-19; `run-checks.mjs` passes, the PR's CI passes

#### Log
- 2026-12-11 [created] Found from the supervisor's question on post 49's Instagram failure: three copies on the account; the supervisor asked to delete the two extra copies and start this fix
- 2026-12-11 [start] Branch `FIX-19-instagram-published-twice` in the worktree `../TenderShare-FIX-19`
- 2026-12-11 [issue] Deleting the two extra copies (18103588175102666, 18136414954759597) through the Graph API was refused: "(#10) Insufficient permissions to access this data"; the page token lacks `instagram_manage_contents` (ADR-082), so they are deleted by hand from the Instagram app
- 2026-12-11 [done] `instagram.ts`: after a refused `media_publish` (`afterRefusal`) the container's `status_code` is read: `FINISHED`/`ERROR`/`EXPIRED` keep the refusal (NothingPublished, retried as before); `PUBLISHED` returns the permalink of the account's newest post with the same caption (a story: newest story) timestamped from a minute before the attempt; no answer, another status, or no such post is a plain error (`unknown`, no retry, the admin told to look at the account). `graph.ts`: `refused` adds ` (subcode N)` when Meta gives `error_subcode`. ADR-086; `docs/architecture/overview.md`. Tests: six new FIX-19 tests in `test/instagram.test.ts` (failing first, then passing), the old media_publish refusal test now with a `FINISHED` container. Test: `npx vitest run test/instagram.test.ts`, `node tools/checks/run-checks.mjs` (all passed, `npm test` 105 s)
- 2026-12-11 [note] Review batch 103: RV103-01 rejected (a stop waits for a send going, looks included; a kill mid-look leaves the target `unknown` at start), RV103-02 accepted
- 2026-12-11 [fix] RV103-02: the publisher keeps the media IDs it made public itself and leaves them out of a refused post's candidates, so a story of another post sent at the same time is not taken for it. ADR-087. Test: `test/instagram.test.ts` RV103-02 (34 passed)
- 2026-12-11 [approved] The supervisor, under the standing request to work card after card and merge ("اشتغل تاسك ورا تاسك وارفع وادمج انا موافق لحد ما تحتاجني")
- 2026-12-11 [note] Review batch 102 (Codex): one finding, RV102-01, accepted and fixed
- 2026-12-11 [fix] RV102-01: after `PUBLISHED`, the link is taken only when exactly one post with the caption (a story: one story) is found since the attempt; two or more leave the target `unknown`
- 2026-12-11 [approved] The supervisor asked for this fix after post 49's three copies, under the standing request to merge each card after its review

## FIX-20 · An Instagram post refused at media_publish is never sent again
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: FIX-19

FIX-19 did not stop the copies. On 2026-12-11 post 50 (20:00) and the archive post 52 (21:44) were refused three times
each with "Application request limit reached (subcode 2207051)", and each attempt published the post again: three
copies each. Right after the refusal the container did not read `PUBLISHED` yet, so FIX-19 kept the refusal and the
post was sent again after 60 s and 300 s. Subcode 2207051 is Instagram's action block on the account.

- [x] A refused `media_publish` (post or story) is never sent again, whatever the refusal
- [x] After it the account's latest posts (a story: stories) are read a few times over about two minutes; the only post with its caption (a story: the only story) since the attempt saves the target published with its link
- [x] Not found by the last look, or two candidates: the target is `unknown`, the admin told with the refusal and the container's ID
- [x] Tests for each case with the ID FIX-20; `run-checks.mjs` passes, the PR's CI passes

#### Log
- 2026-12-11 [created] Found from the supervisor's report that Instagram failed again at 20:00: post 50 has three copies on the account despite FIX-19. Post 50's target 210 was marked published on its first copy (Dg0UoxajeV6) with the supervisor's OK; the supervisor deleted its two extra copies and switched Instagram off on the board until this fix is in
- 2026-12-11 [start] Branch `FIX-20-instagram-refusal-never-retried` in the worktree `../TenderShare-FIX-20`
- 2026-12-11 [issue] While the question about switching Instagram off was open, the archive post 52 was approved and its Instagram post was refused three times and published three times (Dg0giAaDBkI, Dg0grJsjGmC, Dg0hRbjFdG0); its target 216 is `failed`
- 2026-12-11 [done] `instagram.ts`: after a refused `media_publish`, `afterRefusal` no longer reads the container and never rethrows the refusal: it reads the account's latest posts (a story: stories) after `LOOK_WAITS_MS` (5, 15, 30, 60 s; `lookWaits` option), and the only post with the caption (a story: the only story) since a minute before the attempt is returned as the link; two candidates stop the looks; none by the last look is a plain error naming the refusal and the container (`unknown`, no retry, the admin told). ADR-087 supersedes ADR-086; `docs/architecture/overview.md`. Tests: the FIX-19 block rewritten as FIX-19/FIX-20 in `test/instagram.test.ts` (failing first: 9 failed, then 33 passed), RV32-02 moved to the container step. Test: `npx vitest run test/instagram.test.ts`, `node tools/checks/run-checks.mjs` (all passed, `npm test` 70 s)

## FIX-21 · WhatsApp publishing stopped after the channel was renamed: the message box kept the old name
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: PUB-05

Found from the supervisor's report on 2026-12-13 that WhatsApp posts fail. Post 53 (2026-12-12 17:15) and post 58
(2026-12-13 10:01) failed with "الحساب ده مش أدمن على القناة "مناقصات مصر | Tender Egypt"", though their screenshots
show the channel open with the admin's "Type an update" box. The channel was renamed from "Test Chanel" after post 57
(2026-12-12 14:06), the last one published. Read on 2026-12-13 through the program's profile, nothing sent: the channel
list and the "Channel info" button carry the new name, but the message box is still "Type a message to Test Chanel".
The publisher looks for "Type a message to <WHATSAPP_CHANNEL>" (ADR-043 step 3), finds none and says the account is
not an admin.

- [x] The message box is found in the open channel's pane by the start of its name ("Type a message to "), whatever channel name follows
- [x] A channel with no such box still publishes nothing; the alert says the box was not found, most likely because the account is not an admin, with the screenshot
- [x] Tests with the ID FIX-21, failing first; `run-checks.mjs` passes, the PR's CI passes
- [x] Checked on the real channel through the program's profile, nothing sent: the box is found

#### Log
- 2026-12-13 [created] From the supervisor's report that WhatsApp posts fail; the cause read on the real page with the program's profile, nothing sent
- 2026-12-13 [start] Branch `FIX-21-whatsapp-composer-by-pane` in the worktree `../TenderShare-FIX-21`
- 2026-12-13 [done] `WHATSAPP_UI.composer` is now the start of the box's name (`/^Type a message to /`), looked for inside the channel's pane (`#main`); none there is still NothingPublished, the alert now "مالقيتش خانة الكتابة في القناة …: غالباً الحساب ده مش أدمن عليها، أو واتساب غيّر شكل الصفحة (شوف الصورة)". Checked on the real channel with the program's profile, nothing typed or sent: one box in `#main`, "Type a message to Test Chanel", and Attach. ADR-090 (replaces only ADR-043's step 3 box lookup), `docs/architecture/overview.md`. Files: `src/engine/publish/whatsapp.ts`, `test/whatsapp.test.ts` (the fake page takes the channel's name, the box's old name and a box outside the pane; 2 FIX-21 tests failed first, then 33 passed). Test: `npx vitest run test/whatsapp.test.ts`, `node tools/checks/run-checks.mjs`; live, the next approved post with WhatsApp shows on the channel
- 2026-12-13 [fix] RV106-01: a test gives the box in the channel's pane another name (the fake page takes the box's whole name): nothing is published; it fails if the name rule is removed. 34 tests pass
- 2026-12-13 [approved] The supervisor, in the session: work card after card, open, review and merge until needed

## FIX-22 · An Instagram post refused at media_publish is found on the account: its caption comes back with CRLF line breaks
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: FIX-20

Found from the supervisor's report on 2026-12-21 that the program fails every day to tell whether an Instagram post went
out. Since 2026-12-18 20:00 Meta answers every feed `media_publish` with "Application request limit reached (subcode
2207051)" and publishes the post all the same: posts 84, 85, 86, 87, 88, 90, 91, 92, 94, 95 and 99 are all on the
account (read on 2026-12-21 with the page token, read only; the Business Use Case usage was 1%). FIX-20's look reads
the account's latest posts and keeps the one whose caption equals the post's, but Instagram gives the caption back with
`\r\n` where the program sent `\n`: no post ever matches, so every target is `unknown` and the admin marks it by hand.
With the line breaks made the same, each of the 10 latest posts matches its own post and no other.

- [x] After a refused `media_publish`, a post on the account whose caption differs from the post's only by its line breaks (`\r\n` or `\r` for `\n`) or by spaces at its ends is the post
- [x] A post with another caption is still not taken; two candidates still leave it `unknown`
- [x] Tests with the ID FIX-22, the first failing before the fix; `run-checks.mjs` passes, the PR's CI passes
- Assumption: only the comparison changes; Meta's false refusal itself is Meta's (FIX-19, FIX-20, ADR-087) and is not worked around here

#### Log
- 2026-12-21 [created] From the supervisor's report that Instagram fails daily to know if a post went out; the cause read from the log, the database and the account's latest posts (read only), nothing sent
- 2026-12-21 [start] Branch `FIX-22-instagram-caption-line-breaks` in the worktree `../TenderShare-FIX-22`
- 2026-12-21 [done] `instagram.ts`: `afterRefusal` compares the account's caption with the post's through `sameCaption` (`\r\n` and `\r` made `\n`, the ends trimmed); the rest of FIX-20's look is unchanged. `docs/architecture/overview.md`. Tests: two `FIX-22` tests in `test/instagram.test.ts` (failing first: 2 failed, then 36 passed). Test: `npx vitest run test/instagram.test.ts -t FIX-22`, `node tools/checks/run-checks.mjs` (all passed, `npm test` 95 s); live: the next feed post refused by Meta is saved published with its link, no alert
- 2026-12-21 [fix] RV109-01: a post or story found after a refusal joins the publisher's own media (`mine`), so a second refused post never takes its link; test `RV109-01` failed first
- 2026-12-21 [note] The first checks run after RV109-01 failed once in `test/linkedin-comments.test.ts:526` (expected 'security check' in the error), not touched by this card; the second run passed (`npm test` 99.5 s)
- 2026-12-21 [approved] The supervisor, in the session: commit, PR, review, merge and restart (and post 91's Instagram target saved published)

## FIX-23 · A LinkedIn post page seen as a visitor is a logout, not a changed page
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: ENG-04

Found in the look at the live program on 2026-12-21 (S29). On 2026-12-18 at 11:46 the LinkedIn comments reader opened 13 post pages and found no Comment button on any; its picture (`data/screenshots/linkedin-comments-2026-12-18T09-46-20-970Z.png`) shows the post as a visitor sees it, with "Sign in" and "Join now" and a "Sign in to view more content" box. `linkedInBlock` (`src/engine/publish/linkedin.ts`) looks for a sign-in address or heading only, so the alert said LinkedIn may have changed the page. LinkedIn stayed on until post 85's publish at 23:10 met the login page and switched it off; since then nothing goes to LinkedIn.

- [x] A LinkedIn page that shows the visitor's "Sign in" / "Join now" instead of the logged-in page is a login block: the same alert and switch-off as the login page (ADR-083), from the comments reader and the publisher alike
- [x] A post page with the member logged in that shows no post is still passed over as now
- [x] Tests with `FIX-23` in their names, the first failing before the fix (a page built like the 2026-12-18 picture); `node tools/checks/run-checks.mjs` passes
- Assumption: told from the page itself (the Sign in / Join now links of LinkedIn's visitor header), not from the address, which stays the post's
- Assumption: a logged-in LinkedIn page shows no visible link to both `/login` and `/signup`; checked on the real visitor page only, as the program's browser is logged out

#### Log
- 2026-12-21 [created] From the supervisor's request to record the improvements found in the live program's 2026-12-07 to 2026-12-21 run (S29)
- 2026-12-21 [start] The visitor's header of a LinkedIn page read as a login block, failing test first (worktree `TenderShare-FIX-23`)
- 2026-12-21 [done] `linkedInBlock` reads LinkedIn's visitor header (visible links to its sign-in and sign-up, in any language) as a login block, so the comments reader and the publisher turn LinkedIn off with the login alert; `src/engine/publish/linkedin.ts`, `test/linkedin.test.ts`, `test/linkedin-comments.test.ts`, `docs/architecture/overview.md`; test: `npx vitest run test/linkedin.test.ts test/linkedin-comments.test.ts -t FIX-23` (both failed before the fix); checked against the real visitor page in English and Arabic
- 2026-12-21 [fix] RV117-01: the guard is one file (`test/fixtures/browser-leaks.ts`) and catches a request never routed when it starts, so one that never ends is caught too; RV117-02: the fake check page is known by its address alone
- 2026-12-21 [fix] RV110-01: the visitor links only in the page's header and on LinkedIn's own address (`header a[href^="https://www.linkedin.com/login"]`, `/signup`), so links in a post or a comment do not switch LinkedIn off; test `RV110-01`
- 2026-12-21 [approved] The supervisor approved the merge of PR #107 and the program's restart

## FIX-24 · The ENG-04 security check test fails now and then under the full run
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: ENG-04

Found on 2026-12-21 (S29) while doing FIX-22, FIX-23 and ENG-09. `test/linkedin-comments.test.ts` "ENG-04 a security check turns LinkedIn off and tells the admin once with its picture; nothing more opens until it is on again" failed four times in the full local `npm test` (each after about 5.2 s) and passed every time it ran alone or with the LinkedIn files only. The test's limit is 60 s (`TEST_LIMIT_MS`, FIX-17), so it is not the test's own timeout: about 5 s is the fake LinkedIn's `waits.step` (5 000 ms), so one of the reader's page waits (the security check's redirect, the page's `lang`, or the delete's step after the switch is turned on again) most likely runs out under load and gives another error than the one the test expects.

- [x] Reproduced under load (for instance with busy loops beside the run, as FIX-17 did) and the failing assertion and wait named in the card's log (not reproduced by load: the cause is the network, see the log)
- [x] Fixed at the cause: the test waits for what it needs, or the program's own handling is fixed if the wait shows a real bug (a security check under a slow page must still turn LinkedIn off)
- [x] The test passes under the same load 10 times in a row; the other LinkedIn tests with the same 5 s waits checked for the same gap
- [x] Not needed (no rule of the program changes, only the fake): tests with `FIX-24` in their names where a rule changes; `node tools/checks/run-checks.mjs` passes
- Assumption: only the test is at fault (the live reader's waits are 30 s); a real bug found on the way stays in this card only if it is the same wait

#### Log
- 2026-12-21 [created] From the supervisor's request to give the flaky ENG-04 security check test its own card (failed in the full run on FIX-22, FIX-23 and twice on ENG-09)
- 2026-12-21 [start] Reproducing it under load, then fixing the wait that runs out
- 2026-12-21 [note] The failing assertion is `expect(err).toBeInstanceOf(PlatformBlocked)` (the error was "صفحة البوست على لينكدإن مافتحتش", NotReached): the post page's `page.goto` in `open()` ran out of its 5 s `step`. Not reproduced with 24 or 48 busy loops, nor in 4 full runs. The cause: the fake sends the post page as a 302 to `/checkpoint/challenge/test`, and Playwright does not route the request after a redirect, so the browser asked the real linkedin.com (it answered 400 with an empty page, and the address alone made it a security check); with a slow network that took over 5 s
- 2026-12-21 [done] The fake's security check moves its own address with `history.replaceState` instead of a redirect, and both LinkedIn test files fail on any request their fake did not answer (`watchLeaks`); no other LinkedIn fake sends a redirect; `test/linkedin-comments.test.ts`, `test/linkedin.test.ts`, `docs/testing.md`; test: `npx vitest run test/linkedin-comments.test.ts test/linkedin.test.ts` (putting the 302 back fails the ENG-04 test on its request to the real site); 10 runs in a row under 24 busy loops passed
- 2026-12-23 [approved] The supervisor approved the merge of PR #113 and the program's restart

## FIX-25 · The start log names LinkedIn among the comments read every few minutes
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: ENG-09

Found on 2026-12-23 after the restart with APR-17, APR-18, ENG-07, ENG-08 and FIX-24. With `LINKEDIN_COMMENT_READS_PER_DAY=0` the start log says "Comments read every 5 minutes on Telegram, Facebook, Instagram, LinkedIn", then "LinkedIn's comments are not read". `src/main.ts` puts LinkedIn in that list whenever LinkedIn is set up, but since ENG-09 (ADR-092) LinkedIn's comments are read only once or twice a day at random times, or not at all with 0. The log is the only fault: the reading itself follows the setting.

- [x] The "every N minutes" line names only the platforms read on that schedule (Telegram, Facebook, Instagram), never LinkedIn; LinkedIn's own line keeps saying how often it is read (0, 1 or 2 times a day)
- [x] With LinkedIn the only platform set up, no "every N minutes" line with an empty list: only LinkedIn's line
- [x] Tests with `FIX-25` in their names, failing first on the old line; `node tools/checks/run-checks.mjs` passes

#### Log
- 2026-12-23 [created] From the supervisor's request, after the 2026-12-23 restart showed LinkedIn among the comments read every 5 minutes while `LINKEDIN_COMMENT_READS_PER_DAY` is 0
- 2026-12-23 [start] Moving the start log's comments lines to a function the tests can call
- 2026-12-23 [done] `commentsStartLines` in `src/config.ts` gives the "every N minutes" line for Telegram, Facebook and Instagram only, and LinkedIn's own line; `src/main.ts` logs them; `test/config.test.ts`; test: `npx vitest run test/config.test.ts -t FIX-25` (both failed before the function)
- 2026-12-23 [approved] The supervisor approved the merge of PR #114 and the program's restart
