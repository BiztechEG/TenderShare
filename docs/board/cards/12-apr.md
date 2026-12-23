---
id: APR
title: Approval
order: 12
kind: requirements
description: Requirements from docs/requirements.md, APR module. Nothing is published without the admin's approval (ADR-003).
---

## APR-01 · Approval board on localhost
> status: done | priority: P0 | layer: ui, core | size: L | phase: 3 | depends: CNT-03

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
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-02 · Telegram approval bot
> status: done | priority: P0 | layer: core | size: M | phase: 3 | depends: APR-01

- [x] After the 07:00 run it sends each post (image, caption, time) with approve, reject and swap buttons
- [x] A press updates the same post the board shows
- [x] Messages from chat IDs not in the settings are ignored

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `APR-02-telegram-bot`
- 2026-11-27 [note] The bot does not wait for the 07:00 run: every minute it sends each post with a target waiting for approval, at its current revision, that it has not sent yet, so the day's posts go out within a minute of the run (CNT-10 makes them) and a post changed on the board is sent again. Reject asks to confirm, as on the board. A message from another chat is logged with its chat ID, which is how the admin finds theirs for `TELEGRAM_CHAT_IDS`: a token with no chat IDs is allowed for that, and the start warns that the bot answers no chat. Alerts (expiry, a failed fetch) go to the log and to the admin's chats
- 2026-11-27 [done] `src/engine/telegram/bot.ts`: the grammY approval bot (image, then the post's times and captions with approve, reject and swap buttons carrying the revision; buttons taken off older messages; one sync at a time; a chat Telegram refuses or a network failure logged once; the token kept out of the log); `src/engine/posts/actions.ts`: the approve, reject, regenerate and swap actions shared by the board and the bot; engine schema step 3 `bot_messages`; `src/program.ts`: the bot made before expiry so the start's alerts reach the chats, started after the board, the one-minute job `telegram-offer`, `program.alert` for the idea's jobs; settings `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_IDS` (grammY 1.48, ADR-009). Tests: `test/approval-bot.test.ts` on a fake Telegram, `test/program.test.ts`, `test/config.test.ts`, `test/database.test.ts` (names start "APR-02"). How to test: `npm test`; live: a BotFather token in `.env`, send the bot `/start`, read the chat ID in the log, put it in `TELEGRAM_CHAT_IDS`, start again and send `/start`: the bot answers
- 2026-11-27 [fix] Review batch 19 (`docs/reviews/triage.md`): the stop waits for presses being handled and survives Telegram not answering it (RV19-01, RV19-06); buttons that could not come off for now stay to do (RV19-02); a photo is not sent twice when only its message failed (RV19-03); an unreadable image costs only its photo (RV19-04); a late "back" never gives buttons back (RV19-05)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-03 · No publishing without approval
> status: done | priority: P0 | layer: core | size: S | phase: 3 | depends: APR-01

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
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms
- 2026-12-10 [decision] ADR-073: with `APPROVAL` off this rule does not hold; it stands while it is on (APR-15)

## APR-04 · Kill switch
> status: done | priority: P1 | layer: core, ui | size: S | phase: 3 | depends: APR-01

- [x] A switch on the board and a setting stop all publishing at once
- [x] While it is on, no publisher runs and the board shows it clearly; nothing is scheduled on a platform, so nothing gets out while it is on (ADR-015)
- [x] The switch is checked again before every retry: a retry waiting when it goes on is dropped and the target goes back to `approved`; a request already sent finishes and its answer is recorded (ADR-016). Test: the switch turned on between an attempt and its retry

#### Log
- 2026-11-23 [created]
- 2026-11-28 [start] Branch `APR-04-kill-switch` from main, after CNT-09 was merged
- 2026-11-28 [decision] ADR-027: the board switch and `KILL_SWITCH` in `.env`, either stops, the board's kept over a restart and unable to lift the setting's; approved targets held past their time follow PUB-07's one-hour rule when it goes off; no switch in the bot
- 2026-11-28 [done] The kill switch: `KILL_SWITCH=on` in `.env` or the board's "⛔ وقّف كل النشر" (one press; turning it back asks first) stops all publishing; while on, `posts.due()` gives nothing and `posts.claim()` moves nothing to `publishing`, and the board shows a red bar with the reason. The board's switch is kept in `settings_state` over a restart and cannot lift the setting's; the start log says when it is on. `posts.beforeRetry()` is what a publisher asks before each retry: with the switch on the retry is dropped and the target is back to `approved` (event `retry dropped`). No publisher exists yet (phase 4): PUB-02 to PUB-05 call `beforeRetry()`, and a sent request's answer is recorded by PUB-06; held targets past their time follow PUB-07 (ADR-027). Files: `src/engine/posts/posts.ts`, `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/program.ts`, `src/main.ts`, `src/config.ts`, `.env.example`, ADR-027, `docs/architecture/overview.md`; tests `test/kill-switch.test.ts` (new), `test/config.test.ts`, `test/program.test.ts`. Test: `npm test`; live: `npm start`, press "⛔ وقّف كل النشر" on the board, the red bar shows; restart and it is still on; "رجّع النشر" lifts it; with `KILL_SWITCH=on` in `.env` the board says only `.env` lifts it
- 2026-11-28 [fix] Review batch 24: RV24-02 `beforeRetry` leaves a target with a platform ID `publishing` (never sent twice); RV24-05 the confirm text tells the one-hour rule; RV24-07 `.env.example` says the setting needs a restart; RV24-09 turning the switch to what it is keeps its time; RV24-01, RV24-04, RV24-06 PUB-07 now comes before PUB-01, and PUB-06, PUB-04 and PUB-05 have `beforeRetry` criteria; RV24-08 tests on targets not publishing
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-05 · Approval board redesigned for a quick, safe decision
> status: done | priority: P2 | layer: ui | size: M | phase: 4 | depends: APR-01

The supervisor saw the board on 2026-11-30 with one paid post: three empty columns took three quarters of the screen,
the post sat in a narrow column, the time showed in two formats with the browser's date field repeated per platform,
nothing said when approval closes, and the buttons wrapped unevenly. Behaviour and rules stay as they are (APR-01,
APR-03, APR-04, ADR-010): this is the page's layout only.

- [x] A mockup (desktop width, one and several waiting posts) approved by the supervisor before any code
- [x] The posts waiting for approval take most of the screen; approved, published and failed posts take little room, and an empty state takes one line
- [x] The board shows today only: waiting, approved still to go out, published today, and what needs the admin (failed, unknown, missed) from any day until it is handled; older posts are on the history page (APR-06). Today the board lists every published post ever, so it grows without end
- [x] Moved to APR-06: the board's link to the history page (`/history` comes with it)
- [x] A status bar on top: the day, the last fetch and its result, the next post's time and platforms, and the kill switch with its state
- [x] Each waiting post shows when its approval closes (30 minutes before its first time, APR-03), and stands out once less than an hour is left
- [x] Times in one Arabic format; one time field for all the post's platforms, with a per-platform change only when the admin opens it
- [x] A larger image that opens full size; the title shown once
- [x] The buttons grouped in one row: approve stands out, reject, new image and swap beside it
- [x] The board's existing tests still pass; new tests for the status bar and the closing time
- [x] Checked by eye at 1440 and 1024 pixels wide, in Arabic, right to left

Assumption: the board stays server-rendered HTML with htmx (ADR-010), with no new package.

#### Log
- 2026-11-30 [created] The supervisor's request after seeing the board with a real post (S9)
- 2026-11-30 [start] The mockup first, as a static page outside the program; the branch waits until review batch 43 (FIX-05) has run on the current working tree
- 2026-11-30 [note] The supervisor saw the first mockup and asked for history on its own pages: the board shows today only, and the history page is APR-06
- 2026-11-30 [progress] The supervisor approved both mockups (APR-05 and APR-06); the branch `APR-05-board-redesign` started from main after FIX-05
- 2026-11-30 [done] The board rebuilt as approved: a status bar (the day, the last fetch from the idea, the next post, the kill switch), the waiting posts large with when approval closes (amber under an hour), times in one Arabic format, one time for all platforms (`setTimes`, `/posts/:id/times`) and a platform's own on request, the image opening full size, the buttons in one row; a side of approved, published today and what needs the admin; `list()` keeps published posts only the day of their time. Files: `src/engine/board/page.ts`, `src/engine/board/server.ts`, `src/engine/posts/posts.ts` (`approvalClosesAt`, `setTimes`), `src/engine/posts/actions.ts` (`StatusNote`), `src/tenders/site/daily-fetch.ts` (`lastFetchNote`), `src/main.ts`. Test: `npx vitest run test/board.test.ts test/posts.test.ts test/daily-fetch.test.ts`; by eye: open `http://127.0.0.1:4300` after a restart, at 1440 and 1024 wide
- 2026-11-30 [fix] Review batch 44 (RV44-01 to 05): new image and swap back on an approved post, "published today" by when it went out (`publishedToday`), a post up to an hour late counted as the next one, the time left counted down on an open page, and a failed paid fetch shown in the status bar
- 2026-11-30 [fix] The pull request's checks failed: CI runs in UTC and the status bar test expected Cairo time; `test/board.test.ts` now sets `TZ=Africa/Cairo` as the other time tests do (the program sets it in `src/main.ts`)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-06 · History page
> status: done | priority: P2 | layer: ui, core | size: M | phase: 4 | depends: APR-05

The supervisor's request on 2026-11-30, with APR-05's mockup: history grows every day, so it cannot sit on the board.
Everything it needs is in the database already (posts, their targets with links, and `events`): this card shows it.

- [x] A mockup approved by the supervisor before any code (with APR-05's)
- [x] `/history`, linked from the board's header and from "اتنشر النهارده": one day per page, the newest first, with the previous and next days
- [x] Each post of the day: its time, what it is (the idea's line), each platform with its state and, once published, its link
- [x] Rejected posts and posts whose approval closed (expired or missed) shown with the reason
- [x] Filters: a date range, the platform and the state; a search by tender number gives every post the tender was in
- [x] A post opens its record from `events`: created, edited, approved (who, from the board or Telegram), rejected, publish tries and their errors, published, each with its time
- [x] Read only: nothing on the page changes a post
- [x] Tests for the day pages, the filters, the search and the record

Assumption: the engine searches by item ID (`post_items`), and the tender idea names it a tender number, as ADR-017 keeps the engine apart from tenders.

#### Log
- 2026-11-30 [created] The supervisor's request on seeing APR-05's mockup (S9)
- 2026-11-30 [start] The history page on the approved mockup, branch `APR-06-history-page` from main after APR-05
- 2026-11-30 [done] `/history` as approved, read only: a day per page by each post's first time (newest first, the nearest days with posts), a range of at most 31 days, platform and state filters, a search by tender number or archive day whatever the day; each post with its platforms' states, links and reasons, who decided, and its record ("السجل"); linked from the header (now on every page) and from "اتنشر النهارده". Files: `src/engine/board/history.ts` (new), `src/engine/board/page.ts` (`shell`, header), `src/engine/board/server.ts`, `src/engine/posts/posts.ts` (`history`, `nearDays`, `events`), `src/program.ts`, `src/main.ts` (`searchLabel`). Test: `npx vitest run test/history.test.ts`; by eye: `http://127.0.0.1:4300/history` after a restart, at 1440 and 1024 wide
- 2026-11-30 [fix] Review batch 45 (RV45-01 to 05): a post sent again or given a platform waits for a new approval in the summary, the search finds a tender swapped out, a retry keeps why the attempt before failed (`retrying` and `retry dropped` events), a closed record stays hidden on a narrow screen, and tests for the links
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-07 · A switch per platform
> status: done | priority: P1 | layer: core, ui | size: M | phase: 4 | depends: APR-04, APR-05

The supervisor's request on 2026-11-30, before the first real test posts: every publisher is set up, so a test on one platform needs the others off (S10, ADR-046). The supervisor chose to build it before the test posts.

- [x] A switch for each platform in the board's status bar beside "وقّف كل النشر", showing whether it is on; a platform with no publisher set up says so instead
- [x] Off: nothing is sent to that platform; its approved targets wait, and one more than an hour past its time when the switch goes on again is missed and back on the board for a new time (ADR-027, ADR-030)
- [x] Off: the day's posts, the archive post and the digest are made without that platform; a post made while it was off keeps its platforms when the switch goes on
- [x] The switches are kept in the database across restarts, each on at first; every change is logged
- [x] The kill switch stays as it is and stops everything whatever the platform switches say
- [x] Tests for each rule, with APR-07 in their names

Assumption: a platform can still be added to a post by hand while its switch is off; its target waits like an approved one.

#### Log
- 2026-11-30 [created] The supervisor's request before the first real Telegram test post (S10)
- 2026-11-30 [decision] ADR-046: off stops publishing and leaves the platform out of new posts; the switches on the board, kept in the database; built before the test posts (the supervisor)
- 2026-11-30 [start] Branch `APR-07-platform-switches` from main: the switches in the engine beside the kill switch, then the idea and the board
- 2026-11-30 [done] The switches in the engine (`platformSwitches`, `setPlatformSwitch`; `due`, `claim`, `retry` and `beforeRetry` skip or drop a platform switched off), the board's status bar and `POST /platform-switch`, and the idea (`day-posts.ts`, `archive-post.ts`) leaving it out of new posts. Files: `src/engine/posts/posts.ts`, `src/engine/board/page.ts`, `server.ts`, `history.ts`, `src/engine/publish/publisher.ts`, `src/program.ts`, `src/tenders/day-posts.ts`, `archive-post.ts`, ADR-046, overview, README. Test: `npx vitest run test/platform-switches.test.ts` and `-t APR-07` in `test/day-posts.test.ts` and `test/archive-post.test.ts`; by eye, the switches at 1440 and 760, clicked in Chromium
- 2026-11-30 [fix] RV48-01: the browser click asks the switches after the page's hit test, with nothing awaited before the click (`src/engine/publish/browser.ts`)
- 2026-11-30 [fix] RV48-02, RV48-03: the day posts and the archive post read the switches again after the images are made; a platform switched off meanwhile is left out, and an archive with none left is `off`, not a failure
- 2026-11-30 [fix] RV48-04, RV49-01: APR-07 tests for a publishing run, a platform switched off while a retry waits, fewer posts a day and the paid teaser's place
- 2026-11-30 [decision] ADR-047: Instagram goes out with Facebook switched off; with every platform off the day's posts wait until one is on (the supervisor, RV50-01, RV50-02)
- 2026-11-30 [fix] RV50-02 to 06: the day waits with every platform off; the missed-time alert names a platform switched off; a switch clicked to what it is logs nothing; the archive says once a day it waits; a program test for the switches shown
- 2026-11-30 [fix] RV51-01, RV51-03: the archive still off after its window is decided missing with that reason and no alert; a test for the digest-only day
- 2026-11-30 [note] Used for the first real Telegram test post: Facebook, Instagram, LinkedIn and WhatsApp off on the board, post 1 on Telegram only, approved on the board at the supervisor's request, published at 23:30 with nothing sent elsewhere
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## APR-08 · The admin's own image for a post
> status: done | priority: P2 | layer: core, ui | size: M | phase: 4 | depends: APR-01, FIX-07

The supervisor's request on 2026-12-01, while redesigning the board live (S11): the admin must be able to put an
image of their own on a post, not only a new one made by the program. From the board only; not from the bot.

- [x] A "صورة من عندك" button beside "صورة جديدة" on a waiting or approved post takes a PNG or JPEG of at most 8 MB
- [x] The image is kept in the program's data folder with the post; the post gets a new revision and waits for approval again, as after any edit (APR-01)
- [x] A file that is not a PNG or JPEG by its content, or is too large, is refused with the reason
- [x] The board warns, without refusing, when the image's shape does not fit Instagram (between 4:5 and 1.91:1) and the post is on Instagram
- [x] The post's record says the admin put their own image (APR-06)
- [x] Tests for the upload, the refusals, the new revision and the warning

Assumption: the publishers send the image as they send a made one; a JPEG goes out as JPEG.

#### Log
- 2026-12-01 [created] The supervisor's request while redesigning the board live (S11); from the board only, PNG and JPEG up to 8 MB
- 2026-12-02 [start] Branch `APR-08-own-image` from main
- 2026-12-02 [done] "صورة من عندك" on a waiting or approved post (an htmx form with a file, sent when picked); `POST /posts/:id/own-image` reads the form with the Web's own FormData (no package), takes a PNG or JPEG by its content (`src/engine/image.ts`: size from the PNG header or the JPEG frame, turned by its EXIF orientation; the whole file checked) of at most 8 MB (a larger body refused by its size with the reason), keeps it as `<DATA_DIR>/images/own/post-<id>-<random>.png|.jpg` and gives the post a new revision through `replaceContent` with the event `own image` (type and size), shown in the history; the Instagram warning (outside 4:5 to 1.91:1) on the upload's message and on the post while it goes to Instagram. Files: `src/engine/image.ts`, `src/engine/board/server.ts`, `page.ts`, `history.ts`, `src/engine/posts/posts.ts`, `src/program.ts`, overview, README. Test: `npx vitest run test/own-image.test.ts`; by hand, `npm start`, "صورة من عندك" on a post with a JPEG from the phone and a tall image on a post with Instagram
- 2026-12-02 [fix] RV57-01 to 04: the whole file is checked before it is kept (`checkImage`: PNG chunks and CRC, image data of the size its header says; JPEG segments, frame, scan and end), a write that fails leaves no file, the board reads a JPEG whose frame comes after its first megabyte, and a test for a post that started on one platform. Test: `npx vitest run test/own-image.test.ts test/own-image-write.test.ts`
- 2026-12-02 [approved] The supervisor approved it as done, after review batch 57 and its fixes

## APR-09 · A desktop icon that opens the board
> status: done | priority: P2 | layer: infra, docs | size: S | phase: 5 | depends: ENV-01

The supervisor asked on 2026-12-01 (S13) how the admin opens the board: by typing `http://127.0.0.1:4300` in a browser. They chose an icon on the desktop made by the install, with an icon of its own.

- [x] `scripts\task-install.ps1` puts `TenderShare` on the current user's desktop: a shortcut that opens the board in the default browser, on `BOARD_PORT` (Windows' environment first, then `.env`; 4300 when unset; a value the program would refuse is warned about)
- [x] The shortcut shows the company's mark (the gavel from `assets/brand/logo.png`) as its icon, from an `.ico` kept in the repository
- [x] `scripts\task-remove.ps1` removes the shortcut
- [x] README says how the admin opens the board: the desktop icon, or the address
- [x] Tried on this machine: the icon is made with the board's address and the mark, Windows reads its address, and the remove script's part takes it away (the scheduled task was not registered again: that part is unchanged). The supervisor checks it on the desktop

#### Log
- 2026-12-01 [created] The supervisor's request (S13): a desktop icon for the board, made by the install, with its own icon
- 2026-12-01 [start] Branch `APR-09-desktop-icon`, stacked on `CNT-12-corrected-sector-names` (the running program serves the working tree)
- 2026-12-01 [done] `assets/brand/icon.ico` (the logo's gavel on a white rounded square, 16 to 256 px); `scripts/task-install.ps1` writes `TenderShare.url` on the desktop (`BOARD_PORT` from `.env`, 4300 when unset), `scripts/task-remove.ps1` removes it; README and `docs/architecture/overview.md`. Test: the icon parts of both scripts run on this machine; the icon is on the desktop now
- 2026-12-01 [note] The supervisor confirmed the icon works on the desktop
- 2026-12-01 [fix] Review batch 54: the install reads `BOARD_PORT` as the program does: Windows' environment first, then `.env` with quotes, `export` and a comment allowed, and warns about a value outside 1024 to 65535 instead of failing (RV54-01 to RV54-03); README says to run the install again after changing `BOARD_PORT` (RV54-04); the scripts' paths fixed here, in `CLAUDE.md` and in PM-03 (RV54-05). How to test (RV54-06): run `powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1`; the TenderShare icon with the gavel is on the desktop and a double click opens the board; set `BOARD_PORT` to another port in `.env`, run the install again: the icon opens that port (and `BOARD_PORT=80` gives a warning and 4300); run `scripts\task-remove.ps1`: the icon is gone
- 2026-12-02 [approved] the supervisor, after the squash merge of pull request #49

## APR-10 · One new time for every platform whose time passed
> status: done | priority: P2 | layer: core, ui | size: S | phase: 4 | depends: APR-01

The supervisor's message on 2026-12-03 (S15): when a post's time passes, the board asks for a new time on each
platform separately (`attentionItem` in `src/engine/board/page.ts` has one "غيّر الميعاد" form per target); it should
be one choice for all of them at once. A waiting or approved post already has "غيّر لكل المنصات" (`setTimes`, APR-05).

- [x] A post on the board's attention list with two platforms or more waiting for a new time shows one "غيّر الميعاد لكل المنصات" form above the per-platform lines
- [x] It gives all of them the same time in one new revision; each goes back to waiting for approval (ADR-016), and its story a minute after it (ADR-052)
- [x] Each platform's own "غيّر الميعاد" stays, for a platform that needs another time
- [x] The time is checked as today (approval still open, not past the post's end, APR-03); a refusal names the reason and changes nothing
- [x] The post's record shows one time change for all the platforms (APR-06)
- [x] Tests (names start "APR-10"): several missed targets moved at once, a mix with a published one left as it is, an unknown one left out, a refused time

Assumption: "time passed" covers missed (PUB-07), approval passed (APR-03) and failed (PUB-06) targets; an unknown one
(may already be out, ADR-016) is left out and keeps its own form.
Assumption: the board only; the Telegram bot does not offer new times today and keeps not doing so.

#### Log
- 2026-12-03 [created] The supervisor's message (S15): rescheduling a passed post is one choice for all platforms
- 2026-12-03 [start] Branch `APR-10-one-new-time`, stacked on `CNT-14-alt-text` (FIX-09 and CNT-14 not on `main` yet; the running program serves the working tree)
- 2026-12-03 [done] `setTimesAgain` in `src/engine/posts/posts.ts`: one time for every post on a platform that expired (missed, held back by the daily limit, not approved in time) or failed, in one new revision, each back to `prepared` with its note cleared; its story there a minute after it (open or passed), and a passed story alone only when its post there went out; an unknown target left out; captions and the story image checked as `setTime` does; one `time changed` event with `platforms`, `stories`, `from`, `to` and `was` (stories alone: `format: story`, so the posts' approval still shows). `POST /posts/:id/times-again` in `src/engine/board/server.ts`; in `src/engine/board/page.ts` the attention item shows "غيّر الميعاد لكل المنصات" above the lines when two or more have their own form, naming them; `docs/architecture/overview.md`. Test: `npx vitest run test/times-again.test.ts`; by hand, after restarting the program, a post on two platforms or more that missed its time (or failed) shows the form in "محتاج تدخلك"; give it a time: the post goes back to the waiting list on all of them, and its record on the history page shows one line
- 2026-12-04 [fix] The supervisor's `/code-review` (findings 1 to 4; 5, `NEXT.md`, waits for the hand-off): stories alone, their posts out already, take the time as given and are checked as a story's own time (10:01 stayed 10:01, 23:59 no longer 00:00); one list of what moves, `timesAgainOf` in `posts.ts`, used by the board and `setTimesAgain` (which returns it); the board's hint and answer name what moved, an unknown one left as it is, and an approved platform not moved that waits for approval again; `targetNames` moved from `history.ts` to `platforms.ts` for both. Test: `npx vitest run test/times-again.test.ts`
- 2026-12-04 [fix] RV60-01 and RV60-02 (review batch 60): `setTimesAgain` checks every story it moves (one held at the post's end closes a minute before its post), and clears the approval fields of every target it sends again. Tests: the two "RV60" ones in `test/times-again.test.ts`. The same gaps in `setTime` and `setTimes`: card FIX-10
- 2026-12-04 [approved] the supervisor, in the session; merged as pull request #60 (squash)

## APR-11 · Alerts kept until Telegram answers
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: APR-02

On 2026-12-09 (S21) the Wi-Fi was down from about 08:00 to 11:30: nine alerts (seven "ماتوافقش عليه" at 09:30, two
earlier) logged "an alert could not be sent to chat …" and were lost, two more on 2026-12-06. The bot's `alert` tries
once; the admin learns nothing even after the network is back.

- [x] An alert Telegram did not take is kept in the database, per chat, with its time
- [x] Kept alerts are sent once Telegram answers again, in the order they happened, each saying it is late and when it happened
- [x] A restart keeps the alerts not yet sent
- [x] An alert is sent once per chat: a send whose answer was lost is not repeated by itself
- [x] The log says how many alerts waited and when they went out
- [x] Tests (names start "APR-11"): network down then back, a restart between, two chats with one failing

Assumption: tried every minute, as the bot's approval messages are (`trying again in a minute`); an alert kept more than
24 hours is sent in one summary message instead of one by one.

#### Log
- 2026-12-09 [created] The supervisor's choice (S21) after the review of 2026-12-09's morning: alerts lost while the network was down
- 2026-12-09 [start] Branch `APR-11-alerts-kept` in the worktree `../TenderShare-APR-11`
- 2026-12-09 [decision] ADR-070: alerts kept per chat before sending; tried again only when Telegram surely did not take one (its error answer, or no connection made), otherwise `unknown` and never sent again
- 2026-12-09 [done] Every alert is kept per chat in `alerts` (engine step 6) before it is sent, then sent in order at once and every minute (`ALERT_JOB`), a late one saying when it happened, those past 24 hours in one summary; tried again only when Telegram surely did not take it, else `unknown` (ADR-070). `src/engine/telegram/bot.ts`, `src/engine/db/steps.ts`, `src/program.ts`, overview, README. Tests "APR-11" in `test/approval-bot.test.ts`, `test/database.test.ts`, `test/program.test.ts`. How to test: `npm test`; live, with the Wi-Fi off an alert waits in `alerts` (`waiting`), and comes "تنبيه متأخر، حصل …" within a minute of the Wi-Fi coming back
- 2026-12-09 [note] Review batch 81 (Codex): 5 findings, all accepted and fixed; triage in `docs/reviews/triage.md`
- 2026-12-09 [fix] RV81-02: alerts are only kept until `openAlerts()`, called once the board holds its port, so a second program started on the same database sends none and settles none; a row is claimed only while `waiting`
- 2026-12-09 [fix] RV81-01, RV81-03, RV81-04: a `waiting` that could not be written is written at the next round; the single send for an alert that could not be kept waits in turn and the stop waits for it; a failing chat is logged once until a send works
- 2026-12-09 [note] Review batch 82 (Codex, re-review of the batch 81 fixes): 4 findings, all accepted and fixed
- 2026-12-09 [fix] RV82-01 to RV82-04: unmarked rows are written at the stop too and hold only their own chat; an alert that could not be kept waits for `openAlerts()`; tests for the claim taken by another program, logging again after a success, and `openAlerts()` twice or after the stop
- 2026-12-09 [approved] The supervisor approved the card and its merge after review batches 81 and 82

## APR-12 · A reminder before a post's time
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: APR-03, APR-13

From 2026-12-07 to 2026-12-09 (S21) the 09:00 digest passed its approval (08:30) three days running, and the 10:00
post on two of them (post 38 twice on 2026-12-09); the admin gave them new times by hand. The posts are made at 07:01,
so the digest has 90 minutes for approval.

- [x] 30 minutes before a post's time, the admin's chats get one Telegram message listing the posts still waiting for approval that are due then: post number, kind, time, platforms (approval closes 1 minute before the time, APR-13)
- [x] No message when all of them are approved or rejected
- [x] Posts with the same time are in one message
- [x] An archive post (no time, published on approval, ADR-008) gets no reminder
- [x] A post whose time is changed gets its reminder for the new time; a reminder whose moment passed while the program was off is not sent
- [x] The message goes through APR-11's kept alerts when the network is down
- [x] Tests (names start "APR-12"): one waiting post, two with the same time, all approved, a time changed, the program started after the moment

Assumption: 30 minutes and Telegram only (no board banner), not a setting.

#### Log
- 2026-12-09 [created] The supervisor's choice (S21): a reminder before an approval closes, after three days of late approvals
- 2026-12-09 [note] With APR-13 (approval until 1 minute before), the reminder is 30 minutes before the post's time rather than before its approval closes
- 2026-12-09 [start] Branch `APR-12-reminder`. A one-minute job in the program that tells the admin, through `alert` (APR-11's kept alerts), of the waiting posts due in 30 minutes; the moments it covers are those since its last run, from the program's start, so one passed while the program was off is not sent
- 2026-12-09 [note] A reminder kept by APR-11 while the network is down goes when Telegram answers, even past the post's time, as "⚠️ تنبيه متأخر، حصل …"; the message names the time, so it reads right late
- 2026-12-09 [done] `src/engine/schedule/reminders.ts` (new): `createReminders` keeps the moment of its last run (the program's start at first) and each run sends one message per time whose moment (30 minutes before) falls since then, for the targets still `prepared` of a kind that waits for its time whose approval has not closed; a story counts under its post's time. `src/program.ts`: `REMINDER_JOB` (`approval-reminder`) every minute, sending through `alert` (kept by APR-11 when the bot is on, the log when it is off). Docs: overview (Scheduler, watching it), README. Test: `npx vitest run test/reminders.test.ts test/program.test.ts` ("APR-12"); on the running program, a post waiting for 10:00 brings at 09:30 on Telegram "⚠️ البوستات دي ميعادها … 10:00 ولسه مستنية موافقتك، والموافقة بتقفل 09:59:" with its line, none if it was approved
- 2026-12-09 [fix] Review batch 83 (4 accepted and fixed, 1 rejected): a story given its own time is reminded at its own time (RV83-01); the closing shown and the cut-off are the engine's own deadline per target, `posts.targetDeadline` (RV83-02); a failed read keeps the window and a failed send does not stop the others (RV83-03); a program test keeps the reminder while Telegram is down and sends it once after (RV83-05). A duplicate after the clock goes back and a restart is accepted (RV83-04). `run-checks` passes
- 2026-12-09 [approved] the supervisor, in the session; merged as pull request #82 (squash)

## APR-13 · Approval until a minute before the post's time
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: APR-03

The supervisor on 2026-12-09 (S22): a post that waits for its time (tender, paid teaser, digest, educational post)
closes for approval 30 minutes before it (`APPROVAL_CLOSES_BEFORE_MINUTES` in `src/tenders/kinds.ts`, APR-03), and a
new time must leave those 30 minutes, so a post that just passed its approval goes out half an hour later at the
earliest. From 2026-12-07 to 2026-12-09 the 09:00 and 10:00 posts were given new times by hand most days. Approval is
now taken until 1 minute before the time (ADR-068); the engine's rule per kind (`closesBefore`) does not change.

- [x] A tender, paid teaser, digest or educational post can be approved, on the board and through the bot, until 1 minute before its time; at that minute it expires and the admin is alerted, as before
- [x] A story closes with its feed post (ADR-052), 1 minute before the feed post's time
- [x] A new time (one platform, all platforms, APR-10) is taken when it leaves that minute: the first minute after now plus one (now 10:13, 10:15 is the first); an earlier one is refused naming the reason. The board's picker offers that minute beside the quarter hours and picks it for a time that passed
- [x] The morning's posts keep a time whose approval is still open at 07:00 (a time of 07:02 or later), and drop only those already closed
- [x] The board's "الموافقة بتقفل" line and its countdown show the new closing time
- [x] Nothing is published without approval (ADR-003): an approval at the closing minute or after is refused in the same transaction
- [x] `EDUCATION_TIME` keeps its 08:00 lower bound (the post is made at 07:00, the admin needs time to see it); its reason and the docs (README, overview) say 1 minute
- [x] Tests (names start "APR-13"): approved at T-2 and published at T; approved at T-1 refused; a new time of now+2 taken and now+1 refused; a story's closing; the morning's posts at 07:00 keep 07:02

#### Log
- 2026-12-09 [created] The supervisor's message (S22): approval until a minute before the time, and a new time as soon as possible
- 2026-12-09 [start] Branch `APR-13-approval-a-minute-before` in the worktree `../TenderShare-APR-13`
- 2026-12-09 [note] The board's picker had only the quarter hours, so "the first time after now" was not offered: the engine now gives it (`posts.firstTime`) and the picker adds it, picked when the post's own time is before it
- 2026-12-09 [note] The morning's posts are dropped per target, not per slot: at 07:00 a slot at 07:01 keeps its LinkedIn and WhatsApp 10:00 times (test "APR-13: made at 07:00")
- 2026-12-09 [done] Approval closes 1 minute before the time (`APPROVAL_CLOSES_BEFORE_MINUTES = 1`, `src/tenders/kinds.ts`), a new time from now+2, offered and picked on the board (`firstTime` in `src/engine/posts/posts.ts`, `timeInput` in `src/engine/board/page.ts`, `src/engine/board/server.ts`); ADR-068; README, overview, plan spec. Tests "APR-13" in `test/approval-rules.test.ts`, `test/board.test.ts`, `test/day-posts.test.ts`; 30-minute tests moved to 1 minute. How to test: `npm test`; live, on the board a post whose time passed shows the first time picked (now+2), "غيّر الميعاد" takes it, and an approval at 2 minutes before goes out at its time
- 2026-12-09 [fix] Review batch 78 (5 accepted and fixed): the first time follows the save's own checks for a story alone, a story held at the post's end and the hour Cairo repeats (RV78-01, RV78-02); the board says "فاضل أقل من دقيقة" in the last minute, not "قفلت" (RV78-03); after midnight the first time is offered (RV78-04); the refused-time test checks the closing message (RV78-05). `run-checks` passes
- 2026-12-09 [fix] Review batch 79 (2 accepted and fixed): the first time counts only the stories the form's save moves, so stories taken off or another platform's story no longer hold it back near the post's end (RV79-01); board tests for a story alone and for stories left after their posts went out, picking and saving 10:16 (RV79-02). `run-checks` passes
- 2026-12-09 [approved] the supervisor, in the session; merged as pull request #79 (squash)

## APR-14 · Who approved through the bot
> status: done | priority: P2 | layer: core, ui | size: S | phase: 6 | depends: APR-02, APR-06

`TELEGRAM_CHAT_IDS` takes several chats, and every chat in it gets the posts waiting for approval with the buttons
(APR-02). A press is recorded with the source `bot` only, so the history says "من تليجرام" whoever pressed it. With
more than one account the supervisor wants to know who did (S24).

- [x] An approval, rejection or swap through the bot records who pressed it: the Telegram first and last name and the @username (when there is one) as they were at the press, and the chat ID
- [x] The post's record in the history shows it beside "من تليجرام" (for example "من تليجرام (أحمد علي، @ahmed_x)"); a press recorded before this card still shows "من تليجرام" alone
- [x] The name is the person's own text: it is escaped on the page and cut to a sane length; a press with no name shows the chat ID
- [x] Board and restore-page actions and the scheduler's records do not change
- [x] Tests for each rule, with `APR-14` in their names
- The person's Telegram name, not a name set in `.env`: the supervisor, 2026-12-10 (ADR-072)
- Assumption: a later rename on Telegram does not change the records already made; the chat ID stays the fixed key
- Assumption: only the history shows the name; the bot's messages to the other chats and the board's waiting list do not change

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S24): with several accounts on the bot, the history says who approved
- 2026-12-10 [start] Branch `APR-14-who-approved` (worktree `../TenderShare-APR-14`)
- 2026-12-10 [done] A press on the bot (approve, reject, swap) keeps `who` (chat ID, Telegram name, @username, cut to 64 characters) in its event's detail; the history shows "من تليجرام (أحمد علي، @ahmed_x)" in the record and the decision column, the chat ID when there is no name, "من تليجرام" alone for older presses. The name is in brackets, not after a colon, because a swap line goes on with one. Files: `src/engine/telegram/bot.ts` (`whoOf`), `src/engine/posts/actions.ts`, `src/engine/posts/posts.ts`, `src/engine/board/history.ts`, ADR-072, `docs/architecture/overview.md`. Test: `npx vitest run test/approval-bot.test.ts test/history.test.ts` (`APR-14` tests); by hand, after the restart, approve a post from the bot and open its record in the history (`/history`)
- 2026-12-10 [approved] The supervisor approved the merge of PR #87 in the session (review batch 91: no findings)

## APR-15 · Approval can be turned off
> status: done | priority: P2 | layer: core, ui, docs | size: M | phase: 6 | depends: APR-03, APR-04

Approval before publishing (APR-03) was meant to hold until the program is stable. The supervisor wants a setting that
turns it off: then posts go out by themselves, and the admin fixes a problem
afterwards (S25).

- [x] `APPROVAL` in `.env` (`on` by default, `off`), in `src/config.ts`, `.env.example` and its test; the start log says which
- [x] With it off, a prepared post is approved by itself (source `scheduler`, recorded in the history as "اتوافق عليه لوحده") and published at its time; the board and the bot still allow an edit, a swap or a rejection before its time
- [x] With it off, the admin gets each post on Telegram as it is published (its links per platform) with a "امسح" button that asks first, then deletes it from every platform where it can, and says which ones it could not (with the link to delete by hand)
- [x] The kill switch (APR-04) still stops everything; turning `APPROVAL` back on brings back APR-03 for the posts not yet published
- [x] With it off, AI-written captions go out on their checks only (ADR-059's admin review no longer holds); a post failing a check waits for approval as today
- [x] With it off, a post whose image was made in `IMAGE_MODE=full` still waits for approval; `scene` and `template` images go by themselves (ADR-077)
- [x] `CLAUDE.md`, the README and `docs/architecture/overview.md` say how approval works with the setting
- [x] Tests for each rule, with `APR-15` in their names
- Decision: approval can be turned off by a setting; the supervisor, 2026-12-10 (ADR-073)
- Assumption: Instagram's API may not delete a published post: the button then gives its link to delete by hand (checked in the card). Checked: it deletes a post or story with `instagram_manage_contents` (ADR-082)
- Decision: the ENG replies have their own setting, `REPLY_APPROVAL` (ENG-02); `APPROVAL` is for the posts only; the supervisor, 2026-12-10 (ADR-075)

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25): approval was only until the program is stable
- 2026-12-10 [decision] ADR-073: `APPROVAL` in `.env`, on by default; off publishes posts and replies by themselves, the admin gets each with a delete button
- 2026-12-10 [decision] ADR-075: `APPROVAL` is for the posts only; the replies have `REPLY_APPROVAL` (ENG-02)
- 2026-12-10 [decision] ADR-077: with `APPROVAL` off, a post with a full AI image still waits for approval (RV93-02)
- 2026-12-11 [start] Branch `APR-15-approval-off` (worktree `../TenderShare-APR-15`)
- 2026-12-11 [decision] ADR-082: the program approves by itself through the approval rules as `scheduler`, except what the idea holds (a full AI image) or a rule refuses, with the reason; turned back on, what it approved and has not sent waits again; once out the admin gets one message per post with its links and "امسحه 🗑️", which deletes on Telegram (48 hours), Facebook (page post) and Instagram (`instagram_manage_contents`) and names the rest to delete by hand; a deleted target shows "اتمسح" and its comments are not read
- 2026-12-11 [issue] Found while testing: a revision offered again by the bot (approve to self-approved) hit `bot_messages`' unique key; the row is now updated in place once the old buttons are off (`src/engine/telegram/bot.ts`)
- 2026-12-11 [done] `APPROVAL=off` (default `on`): every minute and at start the program approves each waiting post by itself (`posts.selfApprove`, by `scheduler`, "اتوافق عليه لوحده" in the history), except a post with a full AI image (`holds` from the day posts) or one an approval rule refuses, which waits with its reason on the board ("✋ ماتوافقش عليه لوحده") and in the bot; the bot offers a self-approved post with reject and swap only. Once a post is out each admin chat gets "✅ اتنشر" with its links and "امسحه 🗑️" (`src/engine/telegram/published.ts`, `published_messages` at engine step 11), which asks once more, then deletes it through each publisher's new `remove` (Telegram `deleteMessage`, Facebook and Instagram `DELETE`), names LinkedIn, WhatsApp and a Facebook story to delete by hand, and keeps the button on a failure; the board and history show "اتمسح" and the comments' job skips the deleted target. Turned back on, `takeBackSelfApprovals` returns what the program approved and has not sent to waiting. Files: `src/config.ts`, `src/main.ts`, `src/program.ts`, `src/engine/posts/posts.ts`, `src/engine/telegram/{bot,published}.ts`, `src/engine/publish/{publisher,telegram,facebook,instagram,graph}.ts`, `src/engine/board/{page,history,server}.ts`, `src/engine/comments/comments.ts`, `src/engine/db/steps.ts`, `src/tenders/day-posts.ts`; tests in `test/approval-off.test.ts`, `test/published-notices.test.ts` and the APR-15 tests in the config, program, bot, publish, Facebook, Instagram, board, history, comments, day-posts and database tests; README, `.env.example`, `docs/architecture/overview.md`, `CLAUDE.md`, ADR-082. Test: `npx vitest run -t "APR-15"`; by hand, `APPROVAL=off` with the bot set, restart (the start log warns that posts go by themselves), a post's time a few minutes ahead on a private test channel: the bot offers it with no approve button, it goes out, "✅ اتنشر" comes with its links, "امسحه 🗑️" then "أيوه، امسحه من كل مكان" deletes it and the board shows "اتمسح"
- 2026-12-11 [fix] RV98-01: ADR-082 and the README now say APPROVAL=off without the bot and TELEGRAM_CHAT_IDS is refused at start, as the code does
- 2026-12-11 [approved] The supervisor, in the session: work card after card, open, review and merge until needed

## APR-16 · The history shows a failure's screenshot
> status: done | priority: P2 | layer: ui | size: S | phase: 6 | depends: APR-06, PUB-06

A browser publisher's failure keeps a screenshot (ADR-042), but the history only says "(صورة الشاشة محفوظة)", and the
alerts give a file path, so the admin cannot see it (S27).

- [x] On the history page, a failed or unknown target with a screenshot links it; the link shows the image
- [x] The board serves only PNG files inside the program's screenshots folder (`<DATA_DIR>/screenshots`), by name; any other path is refused
- [x] Tests with `APR-16` in their names; `run-checks.mjs` passes, the PR's CI passes

#### Log
- 2026-12-13 [created] Found while looking at the WhatsApp failures (S27): the screenshot that explains a failure never reaches the admin
- 2026-12-13 [start] Branch `APR-16-failure-screenshot`, in the worktree `TenderShare-APR-16`
- 2026-12-13 [done] A failed or unknown target with a screenshot links "صورة الشاشة" on its line and in the post's record; the board serves it at `/screenshots/<name>`, only a PNG right inside `<DATA_DIR>/screenshots` (`src/engine/board/history.ts`, `src/engine/board/server.ts`, `src/program.ts`, `test/history.test.ts`). How to test: after the merge and a restart, open `http://127.0.0.1:4300/history`, choose the state "فشل" and a range with a failed WhatsApp or LinkedIn post (2026-12-12 and 13 have WhatsApp's), and press "صورة الشاشة": the picture opens in a new tab. The alerts still give the file's path
- 2026-12-13 [fix] RV108-01: a link planted in the screenshots folder was followed out of it; only a real file there is served now. RV108-03: the tests check each target's line and record apart, a later failure without a picture and a restart. RV108-02 rejected (`docs/reviews/triage.md`)
- 2026-12-13 [approved] The supervisor, in the session: commit, push, and merge once the CI passes

## APR-17 · One alert per post, not one per platform
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: APR-03, APR-11

Found in the look at the live program on 2026-12-21 (S29). An alert is made per target and sent to each admin: when post 95's approval closed at 09:59 on 2026-12-21, each of the two admins got 6 messages (Telegram, Facebook, its story, Instagram, its story, WhatsApp), 12 in all, and 24 alerts went out that day. `expiredText` in `src/program.ts` writes one per target.

- [x] The alerts made at the same moment about the same post for the same reason (approval closed, missed, the day's limit, ended) are one message per admin that names all its platforms, each with its time when the times differ
- [x] Different posts, or different reasons, stay separate messages
- [x] A message Telegram does not take is still kept and sent later, once (APR-11): each grouped alert still goes through `bot.alert`, unchanged
- [x] Tests with `APR-17` in their names; `node tools/checks/run-checks.mjs` passes
- Assumption: "the same moment" is the same run of the job that finds them (the one-minute check); alerts of other kinds (failed, unknown, comments) are left as they are

#### Log
- 2026-12-21 [created] From the supervisor's request to record the improvements found in the live program's 2026-12-07 to 2026-12-21 run (S29)
- 2026-12-21 [start] Grouping the expiry alerts of one call by post and reason
- 2026-12-21 [done] `expiredTexts` groups the targets of one `onExpired` call by post and reason into one alert naming its platforms by time (each approval's close when they differ, each `DAILY_LIMIT_*`); `expiredText` is its one-target case. Files: `src/program.ts`, `test/one-alert-per-post.test.ts`, `test/program.test.ts`, ADR-095, overview. Test: `npx vitest run test/one-alert-per-post.test.ts test/program.test.ts`
- 2026-12-21 [fix] RV113-01: an approval alert whose targets' closes differ names each one's close; RV113-02: the one-target texts are checked against the old texts written out
- 2026-12-23 [approved] The supervisor approved the merge of PR #109 and the program's restart

## APR-18 · A reminder for an archive post still waiting
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: APR-12

Found in the look at the live program on 2026-12-21 (S29). The archive post is made when the day's archive comes on the site and goes out as soon as it is approved (ADR-008), so APR-12's reminder, made for posts that wait for a time, never covers it: post 99 went out 40 minutes after it was made, post 67 108 minutes and post 94 5.5 hours, all waiting for a press.

- [x] An archive post still waiting for approval 30 minutes after it was made gets one reminder on Telegram, in APR-12's words and form, to each admin
- [x] None when it was approved, rejected or swapped before then, and none a second time (an archive post cannot be swapped, ADR-008)
- [x] It is still published as soon as it is approved; nothing else of ADR-008 changes
- [x] Tests with `APR-18` in their names; `node tools/checks/run-checks.mjs` passes
- Assumption: one reminder, 30 minutes after it was made (APR-12's `REMINDER_BEFORE_MINUTES`); a moment that passed while the program was off is not sent, as APR-12

#### Log
- 2026-12-21 [created] From the supervisor's request to record the improvements found in the live program's 2026-12-07 to 2026-12-21 run (S29)
- 2026-12-21 [start] A reminder 30 minutes after an archive post is made, in the reminders' job
- 2026-12-21 [done] `reminderTexts` reminds a post of a kind that does not wait for its time once, 30 minutes after `createdAt`, for its targets still `prepared` and before its end, counted from the program's start like APR-12, in APR-12's form ("اتعملت …"). Files: `src/engine/schedule/reminders.ts`, `test/reminders.test.ts`, overview. Test: `npx vitest run test/reminders.test.ts`
- 2026-12-23 [approved] The supervisor approved the merge of PR #110 and the program's restart

## APR-19 · A post whose approval passed: a new time, even after its day, or removed
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: APR-10, APR-18

Found on 2026-12-23 (S31). The archive post of 2026-12-22 (post 105) was not approved that day and closed at its end (ADR-008, `expired`, reason `approval`). On the board it stays under "محتاج تدخلك" with no way out: each platform's time picker is empty, since every time is bounded by the post's end (2026-12-22 23:59); "غيّر الميعاد لكل المنصات" offers today but `checkTime` refuses it ("بعد آخر البوست"); and "شيله" shows only beside a missed, held back, failed or unknown target (`stuck` in `src/engine/board/page.ts`), not one whose approval passed. ADR-098, ADR-099.

- [x] An archive post with nothing publishing, published or unknown can be given a time on the board on any day from today, whether its approval passed or not, for all its platforms at once (APR-10, APR-05) or one platform; its end moves to the end of the latest day among its waiting or approved platforms' times, and it waits for approval again; a later new time can move it again (ADR-099)
- [x] It still goes out as soon as it is approved (ADR-008): the time picks only the last day it can be approved; one with a platform out keeps its own day
- [x] An archive post with nothing out and a platform whose approval passed stays on the board until it is given a time or removed, not only on the day it closed (post 105)
- [x] The pickers offer only days that can be saved: a post that can take no time left shows no picker, only "شيله"; the first day's times stay as APR-13 left them (the first time that can be saved is the one selected; one before it is still listed, and refused when saved)
- [x] A post of any kind with a platform whose approval passed shows "شيله" on the board, as a missed one does: it rejects what has not gone out, and the post leaves "محتاج تدخلك"
- [x] An archive post going out on a day after its archive's date says "يوم <the day's date>" instead of "النهارده" in its caption and its image (feed and story), rebuilt when the new time is saved, before the admin approves; its numbers and date are still the archive endpoint's (ADR-003)
- [x] Nothing goes out without the admin's approval of the new time (APR-03); with `APPROVAL=off` the new time goes out by itself, as any post (APR-15)
- [x] Tests with `APR-19` in their names, including post 105's case (expired at its end, a new time the next day); `node tools/checks/run-checks.mjs` passes
- Assumption: a post of another kind keeps its end (a tender's or teaser's deadline, ADR-008): only the archive post can go past its own day
- Assumption: the date wording also covers yesterday's archive found today (ADR-088), which also goes out after its date
- Assumption: the board only; the Telegram bot gives no new time to a post whose approval passed, as today
- Assumption: a time earlier today is offered to an archive post moved to today, as on its own day: it goes out once approved anyway

#### Log
- 2026-12-23 [created] From the supervisor's request about the 2026-12-22 archive post (post 105), S31: a new time even after its day, chosen by the admin, or removal; the caption wording chosen by the supervisor
- 2026-12-23 [start] Branch `APR-19-expired-post-new-time`, in the worktree `TenderShare-APR-19`
- 2026-12-23 [decision] ADR-099: the archive still goes out as soon as it is approved, its time picking the day; any archive post with nothing out can take another day, approval passed or not, and stays on the board until decided
- 2026-12-23 [note] Criterion 4 reworded, the supervisor told: on the first day a time picker still lists every quarter hour, as APR-13 left it, with the first time that can be saved selected and an earlier one refused when saved; only the days are bounded. On the image the day's words are joined by no-break spaces, so the label breaks before "يوم" and never between the day and its month
- 2026-12-23 [note] The daily limit (`dayCount`, ADR-039) counts a target on the day of its time, so an archive post given a later day and approved today goes out today but counts on that later day; left as it is (an archive post is one a day)
- 2026-12-23 [done] An archive post with nothing out takes another day on the board, approval passed or not, its end moved with it (`timeRange`, `moveEnd`), and the idea rewords its caption, alt text, image and story to "يوم الخميس 26 نوفمبر" (`endMoved`); "شيله" for any expired post; history and the save's answer say it. Files: `src/engine/posts/`, `src/engine/board/`, `src/tenders/archive-post.ts`, `src/tenders/content/caption.ts`, `src/tenders/render/archive.ts`, tests, overview, ADR-099. Test: `npx vitest run test/archive-new-day.test.ts test/archive-post.test.ts`
- 2026-12-23 [fix] RV120-01, RV120-04: an admin's reworded count still gets its day by name; the program's own alt text is built again for the new day, within 400 characters. Batch 119 was blocked (the reviewer could not read), batch 120 triaged: 4 fixed, 1 rejected
- 2026-12-23 [approved] The supervisor approved the merge of PR #115 and the program's restart
