---
id: APR
title: Approval
order: 12
kind: requirements
description: Requirements from docs/requirements.md, APR module. Nothing is published without the admin's approval (ADR-003).
---

## APR-01 · Approval board on localhost
> status: review | priority: P0 | layer: ui, core | size: L | phase: 3 | depends: CNT-03

- [x] Columns by state: waiting, approved, published, failed
- [x] Each card shows the image, caption, time and platforms; caption, time and platforms can be edited
- [x] Approve, reject, regenerate the image, swap the tender for another candidate (the engine side; the tender idea's regenerate and swap come with CNT-10)
- [x] Reachable only from the machine itself

"Never posted before" (CNT-01) counts a tender in any post, even one rejected or expired, so a tender shown once is not offered again; a swapped-out tender can be offered again (the supervisor confirmed on 2026-11-27).

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `APR-01-approval-board`. First the posts component the board stands on (`src/engine/posts/`: `posts`, `post_items`, `post_targets`, revisions and `events`, overview §3), then the pages. CNT-09's request and ADR-023 ride on this branch
- 2026-11-27 [note] A post published on one platform and still waiting on another shows in both columns, one card per column with that column's platforms
- 2026-11-27 [done] The posts component and the board. `src/engine/posts/posts.ts`: create, list, approve and reject at a revision, edit caption, time and platforms, replace content (regenerate, swap); each change in one transaction and written to `events`; any change makes a new revision and puts approved targets back to waiting; content fixed once a target is publishing, published or unknown; no time after the post's end. Schema step 2 (`src/engine/db/steps.ts`). `src/engine/board/page.ts` and `server.ts`: four columns, edit forms, the buttons through htmx (served locally, `htmx.org` 2.0.11); answers only a Host of 127.0.0.1 or localhost, and an action only with htmx's header and no foreign Origin; refusals shown in Arabic. `src/program.ts` hands the board the posts and the idea's actions. Tests: `test/posts.test.ts`, `test/board.test.ts` (names start "APR-01"). How to test: `npm test`; `npm start` and open `http://127.0.0.1:4300` (empty until CNT-10 prepares posts; a post can be added by hand with `createPosts(db).create(...)`)
- 2026-11-27 [fix] Review batch 16: the board refuses to be shown in another site's frame (RV16-01); published and failed cards show their captions (RV16-02); an unexpected error is logged and shown, not a silent 500 (RV16-03); a day or minute that does not exist is refused (RV16-04); tests for a change failing part way (RV16-05) and step 2 on an existing database (RV16-06)

## APR-02 · Telegram approval bot
> status: review | priority: P0 | layer: core | size: M | phase: 3 | depends: APR-01

- [x] After the 07:00 run it sends each post (image, caption, time) with approve, reject and swap buttons
- [x] A press updates the same post the board shows
- [x] Messages from chat IDs not in the settings are ignored

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `APR-02-telegram-bot`
- 2026-11-27 [note] The bot does not wait for the 07:00 run: every minute it sends each post with a target waiting for approval, at its current revision, that it has not sent yet, so the day's posts go out within a minute of the run (CNT-10 makes them) and a post changed on the board is sent again. Reject asks to confirm, as on the board. A message from another chat is logged with its chat ID, which is how the admin finds theirs for `TELEGRAM_CHAT_IDS`: a token with no chat IDs is allowed for that, and the start warns that the bot answers no chat. Alerts (expiry, a failed fetch) go to the log and to the admin's chats
- 2026-11-27 [done] `src/engine/telegram/bot.ts`: the grammY approval bot (image, then the post's times and captions with approve, reject and swap buttons carrying the revision; buttons taken off older messages; one sync at a time; a chat Telegram refuses or a network failure logged once; the token kept out of the log); `src/engine/posts/actions.ts`: the approve, reject, regenerate and swap actions shared by the board and the bot; engine schema step 3 `bot_messages`; `src/program.ts`: the bot made before expiry so the start's alerts reach the chats, started after the board, the one-minute job `telegram-offer`, `program.alert` for the idea's jobs; settings `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_IDS` (grammY 1.48, ADR-009). Tests: `test/approval-bot.test.ts` on a fake Telegram, `test/program.test.ts`, `test/config.test.ts`, `test/database.test.ts` (names start "APR-02"). How to test: `npm test`; live: a BotFather token in `.env`, send the bot `/start`, read the chat ID in the log, put it in `TELEGRAM_CHAT_IDS`, start again and send `/start`: the bot answers
- 2026-11-27 [fix] Review batch 19 (`docs/reviews/triage.md`): the stop waits for presses being handled and survives Telegram not answering it (RV19-01, RV19-06); buttons that could not come off for now stay to do (RV19-02); a photo is not sent twice when only its message failed (RV19-03); an unreadable image costs only its photo (RV19-04); a late "back" never gives buttons back (RV19-05)

## APR-03 · No publishing without approval
> status: review | priority: P0 | layer: core | size: S | phase: 3 | depends: APR-01

- [x] Only an approved post can reach a publisher
- [x] A scheduled post (`free`, `paid`, `digest`) not approved 30 minutes before its time is not published, and the admin is alerted; an archive post is published as soon as it is approved, until the end of its day, and dropped after (ADR-008)
- [x] An approval is for one revision: an edit, regenerate or swap after approval puts the post back to waiting; a bot button of an older revision is refused; once a target is `publishing` or `published`, the post's tenders, caption and image cannot change and only an unpublished target can get a new time (docs/architecture/overview.md §2)
- [x] An approval after the deadline is refused in the same transaction that would record it; at start, expiry runs before the board and the bot take actions
- [x] Tests cover every rule above, including the board and the bot approving the same post at once, an archive post approved before and after the end of its day, an archive post given a new time on the next day (refused), an edit while a target is `publishing`, and a swap after one platform published

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `APR-03-approval-rules`
- 2026-11-27 [note] The alert goes to the log for now (`Alert: …`); APR-02 sends it on Telegram. A target that expired can be given a new time whose approval is still open: it waits for approval again, and shows under "فشل" on the board the day it expired. Missed approved targets (PUB-07), the kill switch (APR-04) and the daily limits (PUB-03 to PUB-05) are checked by their own cards in `due` and `claim`
- 2026-11-27 [done] `src/engine/posts/posts.ts`: a rule per post kind (`KindRule`, the tender kinds in `src/tenders/kinds.ts`); each target's approval deadline (30 minutes before its time, or the post's end for one that goes out once approved); `approve` expires a late target in the same transaction instead of approving it; every new time (create, time, added platform) must leave its approval open; `expire` closes late prepared targets and approved ones whose post ended; `due` and `claim`, the only way to `publishing`, at the current revision. `src/program.ts`: expiry before the board starts, then the one-minute job `approval-expiry`, with an alert per target. Board: the approval message names a late platform; expired targets under "فشل" with a time form. Tests: `test/approval-rules.test.ts`, `test/board.test.ts`, `test/program.test.ts` (names start "APR-03"), passing in Cairo and UTC. How to test: `npm test`
- 2026-11-27 [fix] Review batch 18: RV18-01 deadlines and due times compared as moments, so Cairo's clock changes count right (a minute the clock skips is refused); RV18-02 a post's end must be a real minute; RV18-03 every expired target, by the job or a late approval, alerted once through `onExpired`; RV18-04 the board shows an expired target the day it expired

## APR-04 · Kill switch
> status: review | priority: P1 | layer: core, ui | size: S | phase: 3 | depends: APR-01

- [x] A switch on the board and a setting stop all publishing at once
- [x] While it is on, no publisher runs and the board shows it clearly; nothing is scheduled on a platform, so nothing gets out while it is on (ADR-015)
- [x] The switch is checked again before every retry: a retry waiting when it goes on is dropped and the target goes back to `approved`; a request already sent finishes and its answer is recorded (ADR-016). Test: the switch turned on between an attempt and its retry

#### Log
- 2026-11-23 [created]
- 2026-11-28 [start] Branch `APR-04-kill-switch` from main, after CNT-09 was merged
- 2026-11-28 [decision] ADR-027: the board switch and `KILL_SWITCH` in `.env`, either stops, the board's kept over a restart and unable to lift the setting's; approved targets held past their time follow PUB-07's one-hour rule when it goes off; no switch in the bot
- 2026-11-28 [done] The kill switch: `KILL_SWITCH=on` in `.env` or the board's "⛔ وقّف كل النشر" (one press; turning it back asks first) stops all publishing; while on, `posts.due()` gives nothing and `posts.claim()` moves nothing to `publishing`, and the board shows a red bar with the reason. The board's switch is kept in `settings_state` over a restart and cannot lift the setting's; the start log says when it is on. `posts.beforeRetry()` is what a publisher asks before each retry: with the switch on the retry is dropped and the target is back to `approved` (event `retry dropped`). No publisher exists yet (phase 4): PUB-02 to PUB-05 call `beforeRetry()`, and a sent request's answer is recorded by PUB-06; held targets past their time follow PUB-07 (ADR-027). Files: `src/engine/posts/posts.ts`, `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/program.ts`, `src/main.ts`, `src/config.ts`, `.env.example`, ADR-027, `docs/architecture/overview.md`; tests `test/kill-switch.test.ts` (new), `test/config.test.ts`, `test/program.test.ts`. Test: `npm test`; live: `npm start`, press "⛔ وقّف كل النشر" on the board, the red bar shows; restart and it is still on; "رجّع النشر" lifts it; with `KILL_SWITCH=on` in `.env` the board says only `.env` lifts it
- 2026-11-28 [fix] Review batch 24: RV24-02 `beforeRetry` leaves a target with a platform ID `publishing` (never sent twice); RV24-05 the confirm text tells the one-hour rule; RV24-07 `.env.example` says the setting needs a restart; RV24-09 turning the switch to what it is keeps its time; RV24-01, RV24-04, RV24-06 PUB-07 now comes before PUB-01, and PUB-06, PUB-04 and PUB-05 have `beforeRetry` criteria; RV24-08 tests on targets not publishing
