---
id: PUB
title: Publishing
order: 13
kind: requirements
description: Requirements from docs/requirements.md, PUB module. Telegram first, then Facebook and Instagram, then the browser publishers.
---

## PUB-01 · Telegram channel
> status: review | priority: P0 | layer: core | size: M | phase: 4 | depends: APR-03, ENV-04, ENV-06, PUB-07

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

## PUB-06 · Retries, alerts and no double posting
> status: todo | priority: P0 | layer: core | size: S | phase: 4 | depends: PUB-01

- [ ] API publishers retry twice with a wait, only when the platform's answer shows nothing was published, then mark the target failed and alert the admin (ADR-016)
- [ ] A browser publisher does not retry: the first failure marks it failed and alerts with a screenshot (ADR-016)
- [ ] A timeout, a lost answer, or a target found in `publishing` at start becomes `unknown`, is alerted and never retried by itself; the board lets the admin mark it published or send it again
- [ ] Sending a failed or unknown target again needs a new time (a new revision) and a new approval before its new deadline; an archive post only until the end of its day (ADR-016)
- [ ] A target moves to `publishing` in one transaction (approved, no external ID, kill switch off); a post with an `external_id` for a platform is never sent to it again
- [ ] Tests: lost answer, stop before the ID is saved, two runs at once, an ID already there, a failed and an unknown target sent again after their time, an archive post sent again after the end of its day
- [ ] Every publisher (PUB-01 to PUB-05) calls `posts.beforeRetry(targetId)` before each retry and stops when it answers false; a test per publisher turns the kill switch on between an attempt and its retry (ADR-027, RV24-04)

#### Log
- 2026-11-23 [created]
- 2026-11-28 [note] Review batch 24 RV24-04: ADR-027's "PUB-02 to PUB-05" leaves out Telegram; the criterion above covers PUB-01 too
- 2026-11-28 [decision] ADR-027: each publisher calls `posts.beforeRetry(targetId)` before every retry; false means the kill switch is on, the target is back to `approved` and the retry is dropped (APR-04 built it)
- 2026-11-26 [decision] Retries per publisher, browser publishers do not retry, unknown results never retried by themselves (ADR-016, review batch 5 RV5-01, RV5-06)

## PUB-07 · Posts missed while the machine was off
> status: review | priority: P1 | layer: core | size: S | phase: 4 | depends: APR-03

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

## PUB-02 · Facebook page
> status: todo | priority: P0 | layer: core | size: M | phase: 4 | depends: PUB-06

Needs a Meta app, full rights on the page and a long-lived page token. The scheduling window is checked against Meta's current documentation.

- [ ] Approved posts are published to `/{page-id}/photos` at their time by the program, not scheduled inside Facebook (ADR-015)
- [ ] A test post appears on the page at its time; with the kill switch on, it does not

#### Log
- 2026-11-23 [created]
- 2026-11-26 [decision] Published at its time by the program, not scheduled inside Facebook (ADR-015, review batch 5 RV5-02)

## PUB-08 · Question: public image URL for Instagram
> status: done | priority: P1 | layer: docs | size: S | phase: 4

Proposed: upload the image to Facebook as an unpublished photo and use its URL, so the sites need no change. The alternative is an upload endpoint in both sites.

- [x] The supervisor's choice recorded as an ADR (ADR-006)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [decision] Unpublished Facebook photo (ADR-006)

## PUB-03 · Instagram business account
> status: todo | priority: P1 | layer: core | size: M | phase: 4 | depends: PUB-02, PUB-08

Needs an Instagram business account linked to the page and `instagram_content_publish`.

- [ ] The image comes from an unpublished Facebook photo; how long Meta keeps its URL usable is checked against the current documentation (ADR-006)
- [ ] Approved posts are published in two steps (container, then publish) at their time
- [ ] The daily posting limit is respected, counted as in PUB-04

#### Log
- 2026-11-23 [created]

## PUB-04 · LinkedIn company page through the browser
> status: todo | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-06

- [ ] A browser profile for the program; the admin logs in once by hand
- [ ] Approved posts go to the company page with human-like pauses; the daily limit is a setting (1 to start)
- [ ] The limit counts the day's targets that are approved or reached `publishing`, with posts recorded after a restore; approving past it is refused, and it is checked again before publishing (docs/architecture/overview.md §2)
- [ ] When the page looks different or posting fails, the post is marked failed with a screenshot, and not retried without the admin
- [ ] Right before the step that publishes, it asks `posts.beforeRetry(targetId)`; when the kill switch went on during the pauses, nothing is sent and the target is back to `approved` (ADR-027, RV24-06)

#### Log
- 2026-11-23 [created]

## PUB-05 · WhatsApp channel through WhatsApp Web
> status: todo | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-04

- [ ] The admin links WhatsApp Web once with the QR code in the program's browser profile
- [ ] Approved posts go to the channel the same way as PUB-04, with the same limits and failure handling
- [ ] Right before the step that publishes, it asks `posts.beforeRetry(targetId)` as in PUB-04, so a kill switch turned on during the pauses sends nothing (ADR-027, RV24-06)

#### Log
- 2026-11-23 [created]
