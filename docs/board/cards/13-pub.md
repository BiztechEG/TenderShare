---
id: PUB
title: Publishing
order: 13
kind: requirements
description: Requirements from docs/requirements.md, PUB module. Telegram first, then Facebook and Instagram, then the browser publishers.
---

## PUB-01 · Telegram channel
> status: done | priority: P0 | layer: core | size: M | phase: 4 | depends: APR-03, ENV-04, ENV-06, PUB-07

Needs the bot added as an admin of the channel with posting rights only. It comes after PUB-07, so no publisher ever runs before the one-hour rule for late posts (review batch 24 RV24-01).

- [x] Approved posts go out with `sendPhoto` at the set times (10:00, 14:30, 20:00 by default, in the settings)
- [x] An approved archive post (CNT-08) goes out at once, not at a set time
- [x] A 09:00 "مناقصات النهارده" message with 3 to 5 tenders and their links, a `digest` post that goes through the same approval (APR-03)
- [ ] A test post on a private test channel before the real one (the supervisor: `TELEGRAM_CHANNEL` set to the test channel, a post approved, then the real channel)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [start] Branch `PUB-01-telegram-channel`
- 2026-11-28 [decision] The digest is a text message with the links and no image, made of the day's best free tenders: the single posts' tenders first, then the next best (the supervisor)
- 2026-11-28 [decision] ADR-032: one publisher interface and a minute's run; no retries until PUB-06 (refused: `failed`, maybe sent: `unknown`, both alerted); the link is the external ID; `TELEGRAM_CHANNEL`; the digest's form and tenders
- 2026-11-28 [done] `PUBLISH_JOB` runs every minute and at start: each due target whose platform has a publisher is claimed, sent once, and settled at once (`posts.settle`: `published` with its link, or `failed`/`unknown` with the reason and an alert). The Telegram publisher sends `sendPhoto` with the Telegram caption, or a text message for a post with no image; it checks the caption limits and the image before any call, and hides the token. `TELEGRAM_CHANNEL` (`@name` or `-100…`, needs the token). The digest: kind `digest`, Telegram at 09:00, no image, `TELEGRAM_DIGEST_SIZE` tenders, made with the day's posts until 08:30, none with fewer than 3, no swap and no new image; the bot shows a post with no image as text with no missing-image note. Files: `src/engine/publish/publisher.ts`, `src/engine/publish/telegram.ts`, `src/engine/posts/posts.ts` (`settle`), `src/engine/telegram/bot.ts`, `src/program.ts`, `src/config.ts`, `src/main.ts`, `src/tenders/content/caption.ts` (`buildDigestCaption`), `src/tenders/day-posts.ts`, `.env.example`, `test/publish.test.ts`, `test/config.test.ts`, `test/caption.test.ts`, `test/day-posts.test.ts`, `test/approval-bot.test.ts`, `test/program.test.ts`, ADR-032, `docs/architecture/overview.md`, `README.md`. Test: `npx vitest run test/publish.test.ts test/day-posts.test.ts`; by hand: make a private channel, add the bot as an admin with posting rights only, set `TELEGRAM_CHANNEL`, `npm start`, give a post a time more than 30 minutes ahead (approval closes 30 minutes before it), approve it: it goes out at its time and the board shows it published
- 2026-11-28 [fix] Review batch 29: RV29-01 an answer the database could not take is kept, alerted with its link and saved again at the next run, never sent again; RV29-02 the publish event at the revision that was sent (`approved_revision`); RV29-03 the `TELEGRAM_CHANNEL` error no longer echoes the value (a pasted token); RV29-04 the test-channel step uses a time more than 30 minutes ahead; RV29-05 a test for the 4096 text limit. Files: `src/engine/publish/publisher.ts`, `src/engine/posts/posts.ts`, `src/config.ts`, `README.md`, `test/publish.test.ts`, `test/config.test.ts`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-06 · Retries, alerts and no double posting
> status: done | priority: P0 | layer: core | size: S | phase: 4 | depends: PUB-01

- [x] API publishers retry twice with a wait, only when the platform's answer shows nothing was published, then mark the target failed and alert the admin (ADR-016)
- [x] A browser publisher does not retry: the first failure marks it failed and alerts (ADR-016); the screenshot is PUB-04's and PUB-05's
- [x] A timeout, a lost answer, or a target found in `publishing` at start becomes `unknown`, is alerted and never retried by itself; the board lets the admin mark it published or send it again
- [x] Sending a failed or unknown target again needs a new time (a new revision) and a new approval before its new deadline; an archive post only until the end of its day (ADR-016)
- [x] A target moves to `publishing` in one transaction (approved, no external ID, kill switch off); a post with an `external_id` for a platform is never sent to it again
- [x] Tests: lost answer, stop before the ID is saved, two runs at once, an ID already there, a failed and an unknown target sent again after their time, an archive post sent again after the end of its day
- [x] Every API publisher's retry checks the kill switch first (`posts.retry`, in the engine's publishing run) and is dropped when it is on, with one engine test that turns it on between an attempt and its retry; PUB-04 and PUB-05 call `posts.beforeRetry(targetId)` before the step that publishes (ADR-027, ADR-033, RV24-04)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [note] Review batch 24 RV24-04: ADR-027's "PUB-02 to PUB-05" leaves out Telegram; the criterion above covers PUB-01 too
- 2026-11-28 [decision] ADR-027: each publisher calls `posts.beforeRetry(targetId)` before every retry; false means the kill switch is on, the target is back to `approved` and the retry is dropped (APR-04 built it)
- 2026-11-26 [decision] Retries per publisher, browser publishers do not retry, unknown results never retried by themselves (ADR-016, review batch 5 RV5-01, RV5-06)
- 2026-11-28 [start] Branch `PUB-06-retries`
- 2026-11-28 [decision] ADR-033: retries run in the engine's publishing run (waits 1 and 5 minutes, `posts.retry` checks the kill switch), not in each publisher; the minute's job does not wait for a run; the stop cuts off waiting retries; a target found `publishing` at start is `unknown`; the board settles failed and unknown targets. The last criterion is reworded to match
- 2026-11-28 [issue] A stop while an attempt was being sent left its retry to wait its full minute after the stop; the wait now ends at once when the program is stopping (test "a stop while an attempt is sent…")
- 2026-11-28 [done] `createPublishing` sends every claimed target at once; a `NothingPublished` answer is retried after 1 and then 5 minutes (`RETRY_WAITS_MS`), each time through `posts.retry` (the kill switch is checked, the attempt counted, a `retrying` event logged), and then the target is `failed` with one alert ("بعد 3 محاولات"). A lost answer is `unknown` at once. A browser publisher (`browser: true`) is not retried. `stop()` cuts off a waiting retry (back to `approved`, `retry dropped` with `stopped`) and waits for the sends going; the program's job no longer waits for a run. At start `posts.interrupted()` makes a `publishing` target `unknown` (`INTERRUPTED_NOTE`, with an alert), or `published` when its link was saved, except on a restored copy. `due` and `claim` skip a target with an external ID. On the board an unknown target has "لقيته: اتنشر" with its link (`markPublished`), and both failed and unknown have "ابعته تاني في الميعاد ده" (`setTime`, now for failed and unknown too, asking first for an unknown one) and "شيله" (`reject`, now for failed and unknown too). Files: `src/engine/publish/publisher.ts`, `src/engine/posts/posts.ts` (`retry`, `dropRetry`, `interrupted`, `markPublished`, `setTime`, `reject`, `due`, `claim`), `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/program.ts` (`interruptedText`, `retryWaits`, the stop), `test/retries.test.ts`, `test/publish.test.ts`, `test/posts.test.ts`, `test/program.test.ts`, ADR-033, `docs/architecture/overview.md`. Test: `npx vitest run test/retries.test.ts`; by hand: with `TELEGRAM_CHANNEL` set to the test channel, approve a post and turn the network off just before its time: the log shows the retries and, after about 6 minutes, the board shows it failed with "ابعته تاني في الميعاد ده" and the alert comes; give it a new time and approve it again
- 2026-11-28 [fix] Review batch 30: RV30-01 targets left `publishing` are settled only once the board listens, so a second program on the same database stops at its port first; RV30-02 no retry past the post's end or the missed hour (`posts.retry` answers `late`, the target fails with an alert); RV30-03 the scheduler and the publishing stop at once; RV30-04 a retry dropped after the post changed goes back to `prepared`; RV30-05 a database error in a retry or its drop saves the target `failed` with an alert; RV30-06 `dropRetry` is one transaction; RV30-07 tests for a restored copy and a stale revision on `/published`. Files: `src/engine/posts/posts.ts`, `src/engine/publish/publisher.ts`, `src/program.ts`, `test/retries.test.ts`, `test/program.test.ts`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-07 · Posts missed while the machine was off
> status: done | priority: P1 | layer: core | size: S | phase: 4 | depends: APR-03

The rule lives in the engine (`due`, `claim` and start), so it is built before the first publisher (PUB-01).

- [x] At start, a post more than one hour past its time is not published; it returns to the board for a new time and the admin is told
- [x] A new time is a new revision and is approved again before it goes out; tests at exactly one hour, past one hour, and after the new time
- [x] The same rule holds for approved targets the kill switch held past their time, when it goes off (ADR-027)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [decision] ADR-027: targets the kill switch held past their time follow the same one-hour rule when it goes off
- 2026-11-28 [note] Review batch 24 RV24-01: depends on APR-03 instead of PUB-01, and PUB-01 now depends on it, so the first publisher cannot send a post held for hours
- 2026-11-28 [start] Branch `PUB-07-missed-posts`
- 2026-11-28 [decision] ADR-030: a missed target becomes `expired` with the reason `missed` and a note on the board (no new state); `due`, `claim` and `expire` all check the hour; archive posts are exempt
- 2026-11-28 [note] The restore tests' post moved from 10:00 to 11:30, so it is not missed at the 12:00 restore
- 2026-11-28 [done] An approved target of a kind that waits for its time, more than 60 minutes past it, is refused by `due` and `claim`, and `expire` (at start and every minute) moves it to `expired` with `last_error` = the missed note and an `expired` event with `reason: 'missed'`; the admin's alert says it was not published late and needs a new time. `setTime` brings it back to `prepared` (new revision) and clears the note. The kill switch case follows from `expire` running while the switch is on. Files: `src/engine/posts/posts.ts` (`MISSED_AFTER_MINUTES`, `MISSED_NOTE`, `missed()`, `Expired.reason`), `src/program.ts` (`expiredText`), `test/missed.test.ts`, `test/program.test.ts`, `test/restore.test.ts`, ADR-030, `docs/architecture/overview.md`. Test: `npx vitest run test/missed.test.ts test/program.test.ts`; by hand: approve a post, stop the program until more than an hour after its time, then `npm start` again: the alert comes, and the board shows it expired with the note and the time form
- 2026-11-28 [decision] ADR-031: a missed post stays on the board until the admin gives it a new time or takes it off ("شيله"), whatever day it closed (RV28-01, the supervisor)
- 2026-11-28 [fix] Review batch 28: RV28-01 a missed target listed until the admin acts, with "شيله" (the post's reject, which now takes missed targets and clears the note); RV28-02 tests for the expiry while the switch is still on and on a restored copy; RV28-03 `setPlatforms` clears the note of a platform put back. Files: `src/engine/posts/posts.ts` (`isMissed`, `list`, `reject`, `setPlatforms`), `src/engine/board/page.ts`, `test/missed.test.ts`, `test/restore.test.ts`, ADR-031
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-02 · Facebook page
> status: done | priority: P0 | layer: core | size: M | phase: 4 | depends: PUB-06

Needs a Meta app, full rights on the page and a long-lived page token. The scheduling window is checked against Meta's current documentation.

- [x] Approved posts are published to `/{page-id}/photos` at their time by the program, not scheduled inside Facebook (ADR-015)
- [ ] A test post appears on the page at its time; with the kill switch on, it does not

#### Log
- 2026-11-23 [created]
- 2026-11-28 [decision] ADR-033: the retries, the kill switch check before each and the stop live in the engine's publishing run; this publisher only sends once and throws `NothingPublished` when nothing went out
- 2026-11-26 [decision] Published at its time by the program, not scheduled inside Facebook (ADR-015, review batch 5 RV5-02)
- 2026-11-28 [start] Branch `PUB-02-facebook-page`
- 2026-11-28 [decision] ADR-034: one multipart upload to `/{page-id}/photos` (`published=true`, the token in the body), the link from `post_id`; a 4xx with Meta's error is `NothingPublished`, a 5xx, a timeout or a lost answer is unknown; `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_TOKEN`, `FACEBOOK_GRAPH_VERSION` (`v26.0`, Meta's latest Graph API version on 2026-11-28). The "scheduling window" above no longer applies (ADR-015)
- 2026-11-28 [done] `createFacebookPublisher` sends a claimed target as one multipart `POST /{version}/{page-id}/photos` (`source` the image, `message` the Facebook caption, `published=true`, `access_token` in the body) and gives back `https://www.facebook.com/<post_id>`. A 4xx with Meta's error, a connection that never reached Meta, or a post with no readable image is `NothingPublished` (retried by the engine, ADR-033); an expired or revoked token says to make a new one; a 5xx, a success without an ID, a 120-second timeout or a lost answer is unknown. The token is cut out of every message. The never-sent network codes moved to `notSentCode` in `publisher.ts`, shared with Telegram. Settings `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_TOKEN` (both or neither, never repeated in an error) and `FACEBOOK_GRAPH_VERSION` (`v26.0`); `main.ts` adds the publisher when both are set and says so at start. README: making the Meta app and the long-lived page token, and the test post. Files: `src/engine/publish/facebook.ts`, `src/engine/publish/publisher.ts`, `src/engine/publish/telegram.ts`, `src/config.ts`, `src/main.ts`, `.env.example`, `test/facebook.test.ts`, `test/config.test.ts`, ADR-034, `README.md`, `docs/architecture/overview.md`. Test: `npx vitest run test/facebook.test.ts test/config.test.ts`; by hand: the README's Facebook steps, then a post more than 30 minutes ahead appears on the page at its time, and with the kill switch on the next one does not. The second criterion waits for that test on the real page
- 2026-11-28 [fix] Review batch 31: RV31-01 a body cut off after Meta answered may have gone out (unknown, never retried), even with a never-sent code; RV31-02 the `FACEBOOK_GRAPH_VERSION` error no longer repeats its value; RV31-03 the README switches the app to Live (in development mode the public does not see its posts) and checks the test post logged out; RV31-04 Meta's answer is hidden before it is cut short, so no part of the token is left. Files: `src/engine/publish/facebook.ts`, `src/config.ts`, `README.md`, `test/facebook.test.ts`, `test/config.test.ts`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-08 · Question: public image URL for Instagram
> status: done | priority: P1 | layer: docs | size: S | phase: 4

Proposed: upload the image to Facebook as an unpublished photo and use its URL, so the sites need no change. The alternative is an upload endpoint in both sites.

- [x] The supervisor's choice recorded as an ADR (ADR-006)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [decision] Unpublished Facebook photo (ADR-006)

## PUB-03 · Instagram business account
> status: done | priority: P1 | layer: core | size: M | phase: 4 | depends: PUB-02, PUB-08

Needs an Instagram business account linked to the page and `instagram_content_publish`.

- [x] The image comes from an unpublished Facebook photo; how long Meta keeps its URL usable is checked against the current documentation (ADR-006): no lifetime is documented, and it does not matter, since Instagram fetches the image before publishing (ADR-035)
- [x] Approved posts are published in two steps (container, then publish) at their time
- [x] Meta's own daily limit is asked before each post (ADR-035); the engine's daily limit, counted as in PUB-04, moves to PUB-04
- [ ] A test post appears on the account at its time

#### Log
- 2026-11-23 [created]
- 2026-11-28 [decision] ADR-033: the retries, the kill switch check before each and the stop live in the engine's publishing run; this publisher only sends once and throws `NothingPublished` when nothing went out
- 2026-11-28 [start] Branch `PUB-03-instagram`
- 2026-11-28 [decision] ADR-035 (the supervisor chose the limit): Meta's `content_publishing_limit` is asked before each post, and the engine's daily limit is built in PUB-04, where Instagram gets its setting; four steps (limit, unpublished photo, container waited until `FINISHED`, `media_publish`); any failure before `media_publish` is `NothingPublished`; the link is the `permalink`, or the media ID when it cannot be read; one Graph client for Facebook and Instagram
- 2026-11-28 [done] `createInstagramPublisher` asks `content_publishing_limit` (refuses at the total), uploads the image as an unpublished page photo and reads its largest `images` URL, makes the container with it and the Instagram caption, looks at its `status_code` at once and after 2, 5 and 10 seconds, then calls `media_publish` and reads the `permalink` (`https://www.instagram.com/?media=<id>` when it cannot). Nothing is public before `media_publish`, so every failure before it is `NothingPublished` (retried by the engine); at `media_publish` Meta's refusal is `NothingPublished`, and a 5xx, a timeout, a body cut off or a success without an ID is unknown. Captions over 2,200 characters or 30 hashtags are refused before anything is sent. `graph.ts` holds the Graph client both Meta publishers use (the token in a POST's body or a GET's `Authorization` header, cut out of every message); `facebook.ts` moved onto it unchanged and shares `uploadPhoto`. Setting `INSTAGRAM_ACCOUNT_ID`, which needs the page settings; `main.ts` adds the publisher and says so at start. README: the use cases and permissions for both, and finding the account's ID. Files: `src/engine/publish/instagram.ts`, `src/engine/publish/graph.ts`, `src/engine/publish/facebook.ts`, `src/config.ts`, `src/main.ts`, `.env.example`, `test/instagram.test.ts`, `test/config.test.ts`, ADR-035, `README.md`, `docs/architecture/overview.md`. Test: `npx vitest run test/instagram.test.ts test/facebook.test.ts test/config.test.ts`; by hand: the README's steps, then an Instagram post more than 30 minutes ahead appears on the account at its time. The last criterion waits for that test
- 2026-11-28 [fix] Review batch 32: RV32-01 the engine gives each publisher `StillGo` (`posts.beforeRetry`, ADR-027), and Instagram asks it right before `media_publish`, so a kill switch turned on while the container gets ready stops the post (back to `approved`, `KillSwitchOn`); RV32-02 Meta's parsed error message is hidden again, for a token written with JSON escapes; RV32-03 the README finds the account ID with the user token; RV32-04 the README adds `ads_read` and `ads_management` for a role through a Business Manager. Files: `src/engine/publish/publisher.ts`, `src/engine/publish/instagram.ts`, `src/engine/publish/graph.ts`, `README.md`, `test/instagram.test.ts`
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-04 · LinkedIn company page through the browser
> status: done | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-06

- [x] A browser profile for the program; the admin logs in once by hand
- [x] Approved posts go to the company page with human-like pauses; the daily limit is a setting (2 to start, the day's post and the archive post: ADR-039)
- [x] The limit counts the day's targets that are approved or reached `publishing`, with posts recorded after a restore; approving past it is refused, and it is checked again before publishing (docs/architecture/overview.md §2)
- [x] The same engine limit applies to Instagram, with its own setting (moved from PUB-03, ADR-035)
- [x] When the page looks different or posting fails, the post is marked failed with a screenshot, and not retried without the admin (after Post it is `unknown`, ADR-016, ADR-042)
- [x] Right before the step that publishes, it asks `posts.beforeRetry(targetId)`; when the kill switch went on during the pauses, nothing is sent and the target is back to `approved` (ADR-027, RV24-06)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [decision] ADR-033: a browser publisher says `browser: true` and is never retried by the engine; it still calls `posts.beforeRetry(targetId)` right before the step that publishes
- 2026-11-28 [decision] ADR-035: the engine's daily limit per platform is built here, and Instagram gets its own setting (moved from PUB-03)
- 2026-11-29 [start] Branch `PUB-04-linkedin-page`. Two parts, each with its own review batch: the engine's daily limit, then the LinkedIn publisher
- 2026-11-29 [decision] ADR-039 (the supervisor chose to count every post and start LinkedIn at 2): `DAILY_LIMIT_<PLATFORM>` (LinkedIn and WhatsApp 2, Instagram 10); approving past it refused as a whole; one held back at its time waits on the board like a missed post; a limit the day's posts do not fit under stops the start
- 2026-11-29 [decision] ADR-040 (the supervisor): the browser publishers use a real Chromium window kept off the screen; the one-time login opens it visible
- 2026-11-29 [progress] Part 1 of 2 done: the daily limit in `src/engine/posts/posts.ts` (`dailyLimits`, `overLimit`, `approve`, `claim`, `LIMIT_NOTE`, `waitsForNewTime` in place of `isMissed`), `src/config.ts` (`DAILY_LIMIT_<PLATFORM>`), `src/program.ts` (`expiredText` for `limit`), `src/main.ts`, `.env.example`, ADR-039, overview §2 and §3. Test: `npx vitest run test/daily-limit.test.ts test/config.test.ts test/missed.test.ts`. Next: its review batch, then the LinkedIn publisher
- 2026-11-29 [decision] ADR-041 (the supervisor): LinkedIn forbids browser automation that posts, so the page may be restricted; the browser publisher is built now with its safeguards, the supervisor asks for LinkedIn's Community Management API in parallel, and PUB-09 moves LinkedIn to it once granted
- 2026-11-29 [fix] Review batch 36: RV36-01 a test that a post recorded on the restore page after an approval holds that target back at its time; RV36-02 the requirement and this card start the limit at 2, the day's post and the archive (ADR-039)
- 2026-11-29 [note] The supervisor logged in to a test account and page (145502081) with `npm run browser:login -- linkedin`; Claude read its admin page and composer, filled it and discarded it without posting
- 2026-11-29 [decision] ADR-042: the publisher's steps, the English names in one table, one browser work at a time, and a screenshot with every browser failure saved on the target and named in the alert
- 2026-11-29 [progress] Part 2 built: `src/engine/publish/browser.ts` (`openProfile`, `createBrowser`), `src/engine/publish/linkedin.ts`, `src/browser-login.ts` (`npm run browser:login`), `MayHavePublished` and the screenshot in `publisher.ts` and `posts.settle`, `LINKEDIN_PAGE_ID`, README. Test: `npx vitest run test/linkedin.test.ts test/publish.test.ts test/config.test.ts`. Next: a real post on the test page with the supervisor's OK, then review batch 37
- 2026-11-29 [issue] The first real run (the supervisor's OK) stopped before Post, so nothing was published. A link in the caption makes LinkedIn show a link preview in the media button's place, and the file chooser wait was left unhandled. Fixed: the image goes in before the caption, both waits fail together, and the test page now acts the same way (ADR-042)
- 2026-11-29 [note] Real post on the test page with the supervisor's OK: published in 31 s as the page, with its paragraphs, hashtags and image, and its link read from the "View post" notice (`/feed/update/urn:li:share:…`). LinkedIn shortens a link in the caption to `lnkd.in`, which still leads to the site
- 2026-11-29 [fix] Review batch 37: RV37-01 the Post click waits at most a second after the kill switch, so it never lands after the switch went on; RV37-02 the link is the "View post" notice's; RV37-03 a page that will not open publishes nothing; RV37-04 the save-failure alert names the screenshot too
- 2026-11-29 [done] The daily limit per platform (ADR-039) and the LinkedIn page publisher through the program's browser (ADR-040 to ADR-042): `src/engine/posts/posts.ts`, `src/engine/publish/browser.ts`, `linkedin.ts`, `publisher.ts`, `src/browser-login.ts`, `src/config.ts`, README. Test: `npm test`; live: `npm run browser:login -- linkedin`, set `LINKEDIN_PAGE_ID`, approve a post more than 30 minutes ahead
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-05 · WhatsApp channel through WhatsApp Web
> status: done | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-04

- [x] The admin links WhatsApp Web once with the QR code in the program's browser profile
- [x] Approved posts go to the channel the same way as PUB-04, with the same limits and failure handling
- [x] Right before the step that publishes, it asks `posts.beforeRetry(targetId)` as in PUB-04, so a kill switch turned on during the pauses sends nothing (ADR-027, RV24-06)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [decision] ADR-033: a browser publisher says `browser: true` and is never retried by the engine; it still calls `posts.beforeRetry(targetId)` right before the step that publishes
- 2026-11-29 [decision] ADR-039: WhatsApp's daily limit is in the engine already (`DAILY_LIMIT_WHATSAPP`, 2: the day's post and the archive)
- 2026-11-29 [decision] ADR-042: WhatsApp uses the same shared browser (`createBrowser`), `npm run browser:login -- whatsapp`, and the screenshot with every failure
- 2026-11-29 [start] Branch `PUB-05-whatsapp-channel`. The supervisor links a test WhatsApp account by its QR code and gives a test channel; Claude reads WhatsApp Web's channel page before building the publisher, as for PUB-04
- 2026-11-29 [decision] ADR-040: a real Chromium window kept off the screen, with the same saved profile; the QR code login opens it visible
- 2026-11-29 [note] Read WhatsApp Web (English) through the linked test account without sending: the channel list, the attach menu, the photo preview and its caption editor, where Enter sends and Shift+Enter makes a new line. The shared steps (pauses, screenshot, image check, enabled button) moved from `linkedin.ts` to `browser.ts`
- 2026-11-29 [issue] The one real test update (supervisor's OK) reached the channel, but the publisher returned while it was still pending: it waited on an icon the page does not have, and the program closes the browser as soon as the publisher returns
- 2026-11-29 [fix] The publisher waits for this update's `wds-ic-delivered` icon; the fake page shows the real pending and delivered icons, and its test failed before the fix
- 2026-11-29 [decision] ADR-043: the channel by its exact name (`WHATSAPP_CHANNEL`), the image then the caption line by line, Send after the kill switch, `published` once delivered, WhatsApp Web's address as the link
- 2026-11-29 [fix] RV38-01: the update is the channel's newest by its `data-id`, new since Send, read without emoji; the first-line match could never find a real caption, which starts with an emoji WhatsApp shows as an image
- 2026-11-29 [fix] RV38-02, RV38-03: the shared `publishClick` checks the button clickable (trial) before the kill switch, and any click error after it is `MayHavePublished`; LinkedIn uses it too. RV38-04: the message box is waited for
- 2026-11-29 [fix] RV39-01: after the kill switch nothing waits: the button is hit tested at its point and clicked with the mouse, or not clicked. RV39-02: the channel's updates are read again right before the kill switch
- 2026-11-29 [done] WhatsApp channel publisher on WhatsApp Web (`WHATSAPP_CHANNEL`), with the shared browser steps and click; two real updates on the test channel, delivered. Files: `src/engine/publish/whatsapp.ts`, `browser.ts`, `linkedin.ts`, `src/config.ts`, `src/main.ts`, tests `whatsapp`, `browser`, `linkedin`, `config`, ADR-043, README. Test: `npm test`; `WHATSAPP_CHANNEL` in `.env`, then an approved post is in the channel at its time
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## PUB-09 · LinkedIn company page through the official API
> status: blocked | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-04

LinkedIn forbids browser automation that posts (ADR-041). Its Community Management API posts as the company page with
the `w_organization_social` permission: access is asked for in the LinkedIn Developer Portal with a verified business
email and organization; the Development tier allows 500 calls an app a day. The member who authorizes the app needs an
admin or content admin role on the page.

- [ ] The supervisor has asked LinkedIn for the Community Management API for the company page, and the answer is recorded
- [ ] Granted: approved LinkedIn posts go out through the API at their time, behind the same publisher interface (ADR-032), with retries like the other API publishers (ADR-033); the browser publisher is no longer used for LinkedIn
- [ ] The access token's lifetime and how it is renewed are checked against LinkedIn's current docs, and the admin is told before it runs out
- [ ] Refused: the browser publisher stays, and the reason is recorded here

#### Log
- 2026-11-29 [created] ADR-041: the supervisor chose the browser now and the official API once LinkedIn grants it
- 2026-11-29 [blocked] Waits on LinkedIn's answer to the supervisor's request for the Community Management API

## PUB-10 · A browser publisher retries once when its page did not open
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: PUB-04, PUB-05

On 2026-12-09 at 11:32 (S21), with the network back but slow, the archive post (42) failed on LinkedIn and WhatsApp
with `page.goto: Timeout 30000ms exceeded`, on the first page (`src/engine/publish/linkedin.ts`,
`src/engine/publish/whatsapp.ts`); ADR-016 gives browser publishers no retry. Nothing had been typed, so nothing could
have gone out. ADR-067 allows one retry for that case only.

- [x] A browser publisher tells "the page did not open" (the first page's load timed out or failed, nothing typed) apart from any other failure
- [x] That case tries once more 5 minutes later, through the publishing run's retries (ADR-033), the kill switch and the platform's switch checked again before it
- [x] The retry is dropped, and the target fails as today, when the post's time ran out meanwhile (TooLate)
- [x] Any failure after the page opened keeps ADR-016's rule: no retry, a screenshot and an alert; an unknown result stays `unknown`
- [x] The log and the alert say which attempt failed
- [x] Tests (names start "PUB-10"): the page not opening then opening, not opening twice, a failure after typing (no retry), the kill switch on before the retry

#### Log
- 2026-12-09 [created] The supervisor's choice (S21): one retry when the page itself did not open (ADR-067)
- 2026-12-09 [start] Branch `PUB-10-browser-retry` in the worktree `../TenderShare-PUB-10`. The publishers throw `PageDidNotOpen` (a NothingPublished) when their first page's load fails; the publishing run gives that case, on a browser publisher, one retry 5 minutes later through `posts.retry`
- 2026-12-09 [done] `PageDidNotOpen` (a `NothingPublished`) in `src/engine/publish/publisher.ts`, thrown by `linkedin.ts` when the admin posts page's `goto` fails and by `whatsapp.ts` when WhatsApp Web's `goto` or its reload fails or it is still loading after the reload, each with its screenshot. The publishing run waits `BROWSER_RETRY_WAIT_MS` (5 minutes) after that error on a browser publisher's first attempt only, then goes through the same `posts.retry` (kill switch, platform switch, post's time; `TooLate` gets no retry); any other browser failure stays final, `MayHavePublished` stays `unknown`, and the unknown alert names the attempt ("في المحاولة رقم 2"). Docs: README, `docs/architecture/overview.md`. Tests: `test/retries.test.ts`, `test/linkedin.test.ts`, `test/whatsapp.test.ts` (15 "PUB-10" tests; the FIX-11 stuck-after-reload test now expects `PageDidNotOpen`). How to test: `npx vitest run -t "PUB-10"`; `node tools/checks/run-checks.mjs` passes
- 2026-12-09 [note] PR #83, batch 84 (Codex): 3 findings, all accepted and fixed (RV84-01 in part), triage in `docs/reviews/triage.md`
- 2026-12-09 [fix] RV84-01: WhatsApp Web in another language fails at once with the language note, not reloaded or retried as a page that did not open
- 2026-12-09 [fix] RV84-02: the screenshot stays on the failed target and in the alert when the retry is not made (time ran out, or the database could not record it)
- 2026-12-09 [fix] RV84-03: a test checks the 5-minute default wait with fake timers

- 2026-12-09 [approved] The supervisor approved PUB-10 and asked to merge PR #83

## PUB-11 · The program's browser opened from the board
> status: done | priority: P2 | layer: core, ui | size: M | phase: 6 | depends: PUB-04, PUB-05

On 2026-12-13 (S27) the WhatsApp posts failed, and the supervisor had no way to see the channel as the program sees
it: the program's browser stays off the screen (ADR-040), and logging it in is a command run with the program stopped.
The board gets a page that shows that browser on the screen, while the program runs (ADR-091).

- [x] A page "متصفح البرنامج" (`/browser`), linked in the board's header when LinkedIn or WhatsApp is set up, has a button per set-up browser platform (even with its switch off): WhatsApp Web, and the LinkedIn company page's admin page
- [x] A button opens the program's own profile in a window on the screen, on that page, after a browser work in progress (a post, a LinkedIn comments read); one window at a time
- [x] The browser works asked while the window is open wait; the window closes when the admin closes it, from the page's close button, or after 15 minutes, then they go on
- [x] The page shows the window's state (closed, waiting for a work to finish, open until HH:MM), updates by itself, and says why the last one closed or could not open
- [x] The page says Telegram, Facebook and Instagram go through their APIs, so they have no browser
- [x] The QR code and LinkedIn login alerts, and the LinkedIn block alert, point to this page first; `npm run browser:login` stays for when the program is stopped; README and `docs/architecture/overview.md` say so
- [x] Tests with `PUB-11` in their names; `run-checks.mjs` passes, the PR's CI passes
- Assumption: 15 minutes is enough to look or to log in, and short enough for a post due meanwhile (it waits, well within PUB-07's hour); a constant, no setting

#### Log
- 2026-12-13 [created] The supervisor's message (S27): no way from the board to open the program's browser; "نحل بهدوء والطريقة الافضل" (ADR-091)
- 2026-12-13 [start] Branch `PUB-11-program-browser-from-board` in the worktree `../TenderShare-PUB-11`
- 2026-12-13 [done] The board's "متصفح البرنامج" page (`/browser`, `src/engine/board/browser-page.ts`, routes in `server.ts`): a button per set-up browser platform asks the shared browser's new `show` (`src/engine/publish/browser.ts`), a turn in the same queue that opens the profile on the screen (`openProfile` visible) on WhatsApp Web or the LinkedIn admin posts page, after the work in progress, and holds the other works until the window (the browser or its last page) is closed, the page's button closes it or `BROWSER_WINDOW_MS` (15 min) passes; `window()` gives its state, polled every 3 s by the page; `closeWindow` closes it or drops it while it waits. Wired in `main.ts` and `program.ts` when LinkedIn or WhatsApp is set up. The QR code, LinkedIn login and LinkedIn block alerts point to the page first, `npm run browser:login` stays for a stopped program; README, overview and `.env.example` say so. Tests: `test/browser-window.test.ts` (14, `PUB-11`: a real headless Chromium for the queue, a stand-in window for the board). `run-checks.mjs` passes. How to test: after the merge and a restart, open http://127.0.0.1:4300/browser from the header, press "افتح واتساب": a Chromium window shows WhatsApp Web with the program's login; the page says until when it stays open; close it by hand or with "اقفل الشباك", and the page says why it closed
- 2026-12-13 [fix] RV107-01: while the window is asked for or open, the LinkedIn and WhatsApp publishers are `held` and the run leaves their due targets `approved`, unclaimed (a restart no longer leaves them `unknown`); LinkedIn comments are not read and replies or hides wait for a later check (`publisher.ts`, `linkedin.ts`, `whatsapp.ts`, `comments/linkedin.ts`)
- 2026-12-13 [fix] RV107-02: a window cancelled while it opens is closed at once and no longer overwrites one asked again meanwhile (`browser.ts`); tests in `browser-window.test.ts` and `linkedin-comments.test.ts`
- 2026-12-13 [approved] The supervisor, in the session: work card after card, open, review and merge until needed
