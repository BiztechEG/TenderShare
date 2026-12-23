---
id: ENG
title: Comments and messages
order: 15
kind: requirements
description: Requirements from docs/requirements.md, ENG module. Replies to comments and messages on the platforms.
---

## ENG-01 · Read and sort the comments
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: PUB-01, PUB-02, PUB-03

The program reads the comments on its own posts and sorts them, so the next cards can answer or hide them (S25).

- [x] Every few minutes (a setting) the new comments on the program's posts are read: Telegram from the channel's linked discussion group (the bot an admin there), Facebook and Instagram through the Graph API
- [x] Telegram: a comment is a reply in the thread of the channel post's automatic forward to the group (`is_automatic_forward`, its forward origin naming the channel post); only those threads are read, each tied to its channel post, and other group messages are left out
- [x] Facebook: a post's comments are read with `filter=stream` (replies included) and every page of the cursor followed to the last one already kept; Instagram's the same through its paging
- [x] Each comment is kept once (platform, post, comment ID, author's name, text, time) and never handled twice, a restart included
- [x] Each is sorted by AI: question, thanks, negative or spam, other; the program's own replies and the admin's are left out
- [x] A platform not set up (no discussion group, a missing permission) is said once in the log and on Telegram, and the others go on
- [x] Tests for each rule, with `ENG-01` in their names
- Needs: the channel linked to a discussion group with the bot an admin in it; the token's user able to moderate the page (Meta's MODERATE task); the page token with `pages_read_user_content`, `pages_manage_engagement` and `instagram_manage_comments` (the supervisor)
- Assumption: only comments on posts the program published are read, not older posts made by hand
- Assumption: the check runs every 5 minutes by default

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-074: AI replies from the tender's data to questions and thanks, negative comments hidden, LinkedIn through the browser, polling
- 2026-12-10 [fix] RV93-04, RV93-07: Facebook comments read with `filter=stream` and all pages; Telegram comments tied to the channel post's thread; the MODERATE task in the needs
- 2026-12-10 [start] Branch `ENG-01-read-comments` (worktree `../TenderShare-ENG-01`)
- 2026-12-10 [decision] ADR-078: which posts are read (7 days after publishing), Telegram through the bot's updates and the forwards' threads, Facebook and Instagram polled to the last comment kept, kept once by (platform, comment ID), the program's and the admin's own left out, sorted by OpenAI with 3 tries
- 2026-12-10 [issue] A reply to a channel post whose forward came before the start (the program off) was dropped, because the group check came before the thread was opened from the reply; fixed with a failing test first
- 2026-12-10 [note] OpenAI not answering (no network, timeout, 401/403/404/429, 5xx) counts no try against a comment, so an outage leaves none unsorted; a comment still unsorted after 3 of its own failures is only logged: the admin's alert waits on ENG-02
- 2026-12-10 [done] Comments read every `COMMENTS_EVERY_MINUTES` (5 by default, 0 off) on the posts published in the last 7 days: Telegram's from the replies in the threads of the channel posts' automatic forwards to the linked discussion group (the bot handed the group's messages before the `TELEGRAM_CHAT_IDS` filter), Facebook's with `filter=stream` and Instagram's through every page to the last comment kept; each kept once in `comments` (a restart included), the program's own and the admin's left out, sorted by OpenAI (`OPENAI_COMMENT_MODEL`, the caption model by default) into question, thanks, negative or spam, other; a platform not set up told once in the log and on Telegram and read again when it is. Files: `src/engine/comments/` (`comments.ts`, `store.ts`, `telegram.ts`, `meta.ts`, `sort.ts`, new), `src/engine/db/steps.ts` (step 7), `src/engine/publish/telegram.ts`, `src/engine/telegram/bot.ts`, `src/program.ts`, `src/main.ts`, `src/config.ts`, `src/tenders/content/ai-captions.ts` (`TextApiError.unavailable`), `.env.example`, README, ADR-078, overview; tests `comments` (new), `program`, `ai-captions`, `config`, `database` ("ENG-01"). Test: `npm test`; live, after linking the channel to a discussion group with the bot an admin and making the page token with `pages_read_user_content` and `instagram_manage_comments`, a comment on a new post shows in the `comments` table within 5 minutes with its sort
- 2026-12-10 [fix] Review batch 94: RV94-01 an Instagram comment's replies past their first page are read through the replies' own paging
- 2026-12-10 [approved] The supervisor, in the session: merge and go on card after card; the live test waits on the discussion group and the Meta permissions

## ENG-02 · Reply to questions and thanks
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: ENG-01

- [x] A question gets a reply under the comment, written by AI from the post's tender: every number, date and link in it comes from the API (ADR-003); a thanks gets a short reply
- [x] The reply is checked before it goes (no number, date or link that is not in the tender's data; length; language); one that fails is not published and goes to the admin on Telegram with the comment, to answer from the bot
- [x] `REPLY_APPROVAL` in `.env` (`on` by default, `off`), apart from the posts' `APPROVAL`, in `src/config.ts`, `.env.example` and its test; the start log says which
- [x] With it on, the reply waits for a press on the bot; with it off, it goes at once and the admin gets it on Telegram with a "امسح" button that asks first, then deletes the reply; the kill switch (APR-04) stops the replies too
- [x] A cap a day on AI replies (a setting); over it, the comment goes to the admin
- [x] Each reply is recorded with its comment, and a comment gets one reply at most
- [x] Tests for each rule, with `ENG-02` in their names
- Decision: replies by AI from the tender's data, checked; the supervisor, 2026-12-10 (ADR-074)
- Decision: replies have their own approval setting, apart from the posts'; the supervisor, 2026-12-10 (ADR-075)

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-074: AI replies from the tender's data to questions and thanks, negative comments hidden, LinkedIn through the browser, polling
- 2026-12-10 [decision] ADR-075: replies wait for approval by `REPLY_APPROVAL`, apart from the posts' `APPROVAL`
- 2026-12-10 [start] Branch `ENG-02-reply-comments` (worktree `../TenderShare-ENG-02`)
- 2026-12-10 [decision] ADR-079: questions and thanks of the last 24 hours answered (thanks fixed, questions by AI from the post's tenders, checked); failures, the cap and posts with no tender go to the admin to answer by replying; one reply per comment
- 2026-12-10 [done] Questions and thanks of the last 24 hours get one reply each (`comment_replies`, unique by comment, a restart included): a thanks a fixed one; a question the AI's (`OPENAI_COMMENT_MODEL`) from the facts of the post's tenders as the API sent them, checked (length, lines, Arabic, only the tenders' links for that platform, no stray number, date, phone, hashtag, mention, subscriber wording or markdown). A failed check, `NO_ANSWER`, a post with no tender, an unsorted comment or the `OPENAI_REPLIES_PER_DAY` cap (30) goes to the admin chats to answer by replying to the message, or "سيبه". `REPLY_APPROVAL=on` waits for "انشر الرد ✅"/"متردش" (a reply with another text replaces it); `off` sends at once with "امسح" (asks, then deletes on the platform); the start log says which. Sent as the bot's reply in the discussion group, `POST /{comment}/comments` on Facebook, `/replies` on Instagram; not reached waits, refused is `failed`, a lost answer `unknown` (both told, never resent); the kill switch and the platform switches hold them; no bot or no admin chats: no replies, logged. Files: `src/engine/comments/replies.ts`, `src/tenders/replies.ts` (new), `src/engine/db/steps.ts` (step 8), `src/engine/publish/graph.ts` (DELETE), `src/engine/telegram/bot.ts` (presses and admin texts handed on), `src/program.ts`, `src/main.ts`, `src/config.ts`, `src/tenders/content/ai-captions.ts` (`facts`, `strayFact`), `.env.example`, README, ADR-079, overview; tests `replies`, `tender-replies` (new), `program`, `config`, `database` ("ENG-02"). Test: `npm test`; live, with the bot and `TELEGRAM_CHAT_IDS`, a question on a new tender post brings the reply to the admin chats with "انشر الرد ✅" within 5 minutes, and pressing it puts the reply under the comment
- 2026-12-10 [fix] RV95-01 (rejected, test added): a test shows the kill switch or the platform switch turned while a reply is sent holds the next ones of the same round; RV95-02: a test deletes an Instagram reply by its ID (`test/replies.test.ts`)
- 2026-12-10 [approved] The supervisor, in the session: merge it and go on card after card; the live test waits on the discussion group and the Meta permissions

## ENG-03 · Hide negative comments and spam
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: ENG-01

- [x] A comment sorted negative or spam is hidden on Facebook and Instagram, deleted on Telegram (it cannot hide), its text kept in the program
- [x] The admin is told on Telegram with the comment's text and where it was
- [x] Tests for each rule, with `ENG-03` in their names
- Assumption: a comment the AI is not sure about is left as it is and sent to the admin, not hidden

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-074: AI replies from the tender's data to questions and thanks, negative comments hidden, LinkedIn through the browser, polling
- 2026-12-10 [start] Branch `ENG-03-hide-comments` (worktree `../TenderShare-ENG-03`)
- 2026-12-10 [decision] ADR-080: negative and spam comments of any age read hidden right after the sort with no approval (Facebook `is_hidden`, Instagram `hide`, Telegram deleted), the text kept, one alert each; not reached waits, refused fails, a lost answer tried 3 times; the kill switch and platform switches hold them
- 2026-12-10 [done] A comment sorted negative or spam is hidden in the same comments' check, once (`comment_hides`, unique by comment, a restart included), 20 a check, oldest first: Facebook `POST /{comment}` `is_hidden=true`, Instagram `hide=true`, Telegram deleted by the bot in the discussion group; its text stays in `comments` and the admin chats get the sort, platform, post and link, author, time and text (1000 characters). Not reached waits with no try counted (the platform skipped for that check, logged once); refused is `failed` and the admin told to hide it by hand; a lost answer is tried again, `failed` and told after 3; Telegram's "not found" is `gone` (or hidden after a lost answer). The kill switch, the platform switches and the stop hold it; a platform with no settings waits. The assumption holds: an unsorted comment is not hidden, ENG-02 sends it to the admin. The calls' failure sorting moved from `replies.ts` to the shared `calls.ts`. Files: `src/engine/comments/hides.ts`, `calls.ts` (new), `comments.ts`, `replies.ts`, `telegram.ts`, `src/engine/db/steps.ts` (step 9), `.env.example`, README, ADR-080, overview; tests `hides` (new), `comments`, `database` ("ENG-03"). Test: `npm test`; live, with the bot's "Delete messages" right in the discussion group and the page token with `pages_manage_engagement` and `instagram_manage_comments`, a spam comment on a new post is hidden (deleted on Telegram) within 5 minutes and the admin chats get it with its text
- 2026-12-10 [fix] RV96-01: only Telegram's "message to delete not found" makes a comment `gone`, a "chat not found" is a refusal told to the admin; RV96-02: a platform turned off, not set up or not reached no longer holds the other platforms' comments behind the 20 a check (`src/engine/comments/calls.ts`, `hides.ts`, `test/hides.test.ts`)
- 2026-12-10 [approved] The supervisor, in the session: merge and go on card after card; the live test waits on the bot's delete right in the discussion group and the Meta permissions

## ENG-04 · LinkedIn comments through the browser
> status: done | priority: P3 | layer: core | size: M | phase: 6 | depends: ENG-02, ENG-03, PUB-04

- [x] The comments on the company page's posts are read in the program's browser (the LinkedIn profile already logged in, PUB-04), with ENG-01's sorting
- [x] Questions and thanks are answered as the company page, negative ones and spam hidden or deleted, with ENG-02 and ENG-03's rules
- [x] A page that did not open or changed is logged with a screenshot and alerted once, as the browser publishers do (ADR-016); nothing is answered twice (a page that did not load is logged once and read again at the next check, with no alert, as ENG-01's platforms not reached: ADR-083, RV99-02)
- [x] The browser is shared with the publishers: a check never runs while a post is being published
- [x] A daily cap on LinkedIn replies and hides (a setting, 5 by default) and a human-like pause between actions; over the cap, the comment goes to the admin on Telegram with its suggested reply
- [x] A LinkedIn security check, sign-in page or restriction notice stops all LinkedIn work, publishing included, and alerts once with a screenshot until the admin signs in again
- [x] Tests for each rule, with `ENG-04` in their names
- Decision: through the browser now, not waiting for LinkedIn's API; the supervisor, 2026-12-10 (ADR-074)
- Decision: with a small cap, the account's risk accepted as for publishing; the supervisor, 2026-12-10 (ADR-076)

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-074: AI replies from the tender's data to questions and thanks, negative comments hidden, LinkedIn through the browser, polling
- 2026-12-10 [decision] ADR-075: replies wait for approval by `REPLY_APPROVAL`, apart from the posts' `APPROVAL`
- 2026-12-10 [decision] ADR-076: through the browser with a small daily cap, a security check stops all LinkedIn work (RV93-01)
- 2026-12-11 [issue] Not started: a read-only look at the company page in the program's browser (the program stopped and restarted, the supervisor's approval) found no comments on any post (1 follower), so a comment's reply, delete and hide controls could not be read; waits for a test comment from another account on a page post
- 2026-12-11 [start] Branch `ENG-04-linkedin-comments` (worktree `../TenderShare-ENG-04`); the supervisor wrote a test comment and a reply on a page post, read in the program's browser (the program stopped and restarted) and deleted with their approval
- 2026-12-11 [decision] ADR-083: how the page is read, what acts as the page ("Switch to different account"), hiding as deleting, the daily cap (`LINKEDIN_ACTIONS_PER_DAY`, 0 for none) and the stop (`PlatformBlocked` turns LinkedIn's switch off)
- 2026-12-11 [done] LinkedIn's comments are read in the program's browser from each feed post's page (a post under a day old hourly, older every 6 hours), kept and sorted as ENG-01's; their replies (the replies' LinkedIn client) and deletes (the hides', LinkedIn has no hide) act as the page, through `publishClick` with the kill switch, LinkedIn's switch and the day's cap read right before the click. Over the cap an automatic reply goes to the admin with its text, an approved one waits, a delete is left to the admin. A sign-in page, a security check or a restriction notice, in a read, a reply, a delete or a post, is `PlatformBlocked`: LinkedIn's switch goes off, the admin is told once with a screenshot, a post being published goes back to approved. Files: `src/engine/comments/linkedin.ts` (new), `comments.ts`, `hides.ts`, `replies.ts`, `src/engine/publish/linkedin.ts`, `publisher.ts`, `src/config.ts`, `src/program.ts`, `src/main.ts`, `.env.example`, ADR-083, README, overview. Test: `npx vitest run test/linkedin-comments.test.ts test/linkedin.test.ts` (a fake LinkedIn post page in Chromium with comments, replies, the identity dialog, a comment's menu and Delete dialog, the Reply editor, a security check), then `node tools/checks/run-checks.mjs`. Live: the reply's send button and another person's comment menu were not on the real page when it was read; the first live reply and delete need a comment from another account
- 2026-12-11 [fix] RV99-01: a post page with no link to the admin member's profile keeps nothing and is NotSetUp with its screenshot, so the admin's own comments are never answered; RV99-02: ADR-083 and the criterion say a page that did not load is logged once and read at the next check, with no alert
- 2026-12-11 [approved] The supervisor, in the session: work card after card, open, review and merge until needed

## ENG-05 · Reply to Facebook and Instagram messages
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: ENG-02

- [x] New messages to the Facebook page and the Instagram account are read every few minutes through the Graph API (Conversations), each kept once
- [x] A question or thanks gets a reply with ENG-02's rules, sent within Meta's 24-hour window; a reply that would be late is not sent and the admin is told
- [x] A message the program cannot answer, or a negative one, goes to the admin on Telegram with its text and a link to the conversation
- [x] Tests for each rule, with `ENG-05` in their names
- Needs: the page token with `pages_messaging` and `pages_manage_metadata`, and `instagram_basic` and `instagram_manage_messages` for Instagram (the supervisor; Meta may ask for App Review)
- Assumption: a message names no tender: the reply uses the site's general facts only, or the message goes to the admin

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-074: AI replies from the tender's data to questions and thanks, negative comments hidden, LinkedIn through the browser, polling
- 2026-12-10 [decision] ADR-075: replies wait for approval by `REPLY_APPROVAL`, apart from the posts' `APPROVAL`
- 2026-12-10 [start] Branch `ENG-05-reply-messages` (worktree `../TenderShare-ENG-05`)
- 2026-12-10 [decision] ADR-081: messages read in the comments' job through `/{page}/conversations`, a question answered only from a tender it links to, every message reply waits for the press (a sent message cannot be deleted), `late` 10 minutes before the 24-hour window closes
- 2026-12-10 [done] Messenger's and Instagram's messages of the last 24 hours are read in the comments' job, kept once in `messages` (engine step 10), sorted like the comments, and answered through the comments' reply flow made generic (`createReplyFlow`), with `dm-` buttons and always the admin's press; a question gets the AI's answer only when it links to a tender the program has (`tenderMessageReplies`), otherwise it goes to the admin with a link to the page's inbox; a reply past the window is `late` and told. Files: `src/engine/comments/messages.ts`, `replies.ts`, `meta.ts`, `src/engine/db/steps.ts`, `src/tenders/replies.ts`, `src/program.ts`, `src/main.ts`; tests in `test/messages.test.ts`, `test/tender-replies.test.ts`, `test/database.test.ts`. Test: `npm test`; live, with `pages_messaging` on the page token, send the page a message with a tender's link and press "انشر الرد ✅" on the bot
- 2026-12-10 [fix] RV97-01: Messenger's conversations have no `link` field, so the listing no longer asks for it and each message links to the page's inbox; RV97-02: the permissions named are now `pages_messaging`, `pages_manage_metadata`, `instagram_basic` and `instagram_manage_messages`
- 2026-12-10 [approved] The supervisor, in the session: work card after card, open, review and merge until needed

## ENG-06 · Comments and replies on the board
> status: done | priority: P3 | layer: ui | size: M | phase: 6 | depends: ENG-02, ENG-03, ENG-04, ENG-05

- [x] A board page lists the comments and messages per day and per post: the text, its sort, the program's reply or that it was hidden, and links to them
- [x] The admin can delete a reply and show a hidden comment again (where the platform allows), each recorded
- [x] Tests for each rule, with `ENG-06` in their names

#### Log
- 2026-12-10 [created] From the supervisor's request in the session (S25)
- 2026-12-10 [decision] ADR-075: hiding a comment waits for no approval; it is undone here
- 2026-12-10 [fix] RV93-03: depends on ENG-04 and ENG-05 too, whose comments and messages it lists
- 2026-12-11 [start] Branch `ENG-06-comments-board` (worktree `../TenderShare-ENG-06`)
- 2026-12-11 [decision] ADR-084: the `/comments` page by Cairo day and post, a sent reply deleted through the replies' queue, a Facebook or Instagram hide undone and recorded (engine step 12); no button where the platform cannot
- 2026-12-11 [done] The board's "التعليقات" page (`/comments`): a Cairo day's comments by post with their sort, reply, hide and links, then its messages; "امسح الرد" deletes a sent comment reply (`deleteReply`, `deleted_by` `"board"`), "ظهّره تاني" shows a Facebook or Instagram hide again (`show`, `shown_at`/`shown_by`, engine step 12, never hidden again). Files: `src/engine/board/comments.ts`, `src/engine/board/server.ts`, `src/engine/comments/{replies,hides,comments}.ts`, `src/engine/db/steps.ts`, `src/program.ts`, tests `test/comments-board.test.ts`, `test/replies.test.ts`, `test/hides.test.ts`, `test/database.test.ts`. Test: `npx vitest run test/comments-board.test.ts test/replies.test.ts test/hides.test.ts -t ENG-06`; on the running program open `http://127.0.0.1:4300/comments`, pick a day with comments, press "امسح الرد" on a sent reply and check it is gone from its platform and the page says "اتمسح من البورد"
- 2026-12-11 [fix] RV100-01: two presses of "ظهّره تاني" at once called Meta twice; a second press while one runs is now refused and calls nothing
- 2026-12-11 [approved] The supervisor, in the session: work card after card, open, review and merge until needed

## ENG-07 · A tender link of the company's own site is not spam
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: ENG-05

Found on 2026-12-17 while recording ENG-05's Meta App Review screencast. The AI sorter's rule says a "link or a number to contact someone else" is spam (`src/engine/comments/sort.ts`). A Messenger and an Instagram message "هل التقديم متاح ؟" with `https://tenderegypt.com/s/<id>` were sorted spam (messages 18 and 19), so no reply was drafted and the admin got no Telegram notice: a customer's real question about a tender is dropped without a word. Two earlier messages with an Instagram link and no question were sorted question, so the sort on a link is also unstable. Meta's reviewers will send exactly this kind of message.

- [x] A comment or message that carries a link to a tender page of the company's own site is sorted by what it asks, not as spam: tested with a fake AI that answers `spam` to any text that still holds a link
- [x] A link to any other place can still make it spam
- [x] The comments and the messages share the rule (one sorter)
- [x] Tests with `ENG-07` in their names, the first failing before the fix; `node tools/checks/run-checks.mjs` passes
- [ ] Checked live: a message with a question and a tender's link gets a reply drafted and the admin's Telegram notice, with no hand edit (after the merge and a restart)
- Assumption: the rule is in code, not only in the AI's instructions: the site's tender links are replaced by a neutral word before the AI reads the text (the same link pattern as `TENDER_LINK` in `src/tenders/replies.ts`); a rule in the prompt alone is not stable
- Open, not in this card: a message sorted spam is never told to the admin (it is silent by design in ENG-03/ENG-05); the supervisor decides if it should be

#### Log
- 2026-12-17 [created] From the supervisor's request to record it (S28), after the screencast attempt: messages 18 and 19 re-sorted to `question` by hand in the database, and a temporary `sort.ts` edit used for the recording, reverted
- 2026-12-21 [start] The site's tender links made plain before the sort
- 2026-12-21 [done] `ownTenderLinks` (`src/tenders/replies.ts`) turns each link to a tender page of the site (host of the newest tender's `public_url`) into `OWN_TENDER_LINK`, which `aiSorter`'s instructions call never spam; the program builds one sorter from the database for the comments and the messages. Files: `src/engine/comments/sort.ts`, `src/tenders/replies.ts`, `src/program.ts`, `src/main.ts`, `test/tender-replies.test.ts`, `test/comments.test.ts`, ADR-096, overview. Test: `npx vitest run test/tender-replies.test.ts test/comments.test.ts -t ENG-07`; the live check waits for the merge and a restart
- 2026-12-21 [fix] RV115-01, RV115-02: a tender link is matched as whole path segments from where a host can start, so a link of another place joined by a comma or ending in the site's name is kept; RV115-03: a program test for the one sorter of the comments and the messages
- 2026-12-23 [approved] The supervisor approved the merge of PR #111 and the program's restart

## ENG-08 · A message reply shows when Meta's 24 hours end, with a reminder before
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: ENG-05

Found in the look at the live program on 2026-12-21 (S29). Meta lets the page answer a message only within 24 hours of the person's last message (ENG-05). Replies 3 to 7 (to three people, 2026-12-16 to 2026-12-18) were pressed after that and were not sent ("is late and is not sent"); the admin had no sign of the time left.

- [x] The bot's message of a reply waiting for the admin says until when it can be sent (Cairo time), from the person's last message
- [x] 2 hours before that, a reply still waiting gets one reminder on Telegram to each admin, with the person's name and the platform
- [x] None for a reply already decided, and none a second time; a window that closed while the program was off gets none
- [x] Tests with `ENG-08` in their names; `node tools/checks/run-checks.mjs` passes
- Assumption: 2 hours before; the window closing still tells the admin as now

#### Log
- 2026-12-21 [created] From the supervisor's request to record the improvements found in the live program's 2026-12-07 to 2026-12-21 run (S29)
- 2026-12-21 [start] Branch `ENG-08-message-window-shown`, worktree `../TenderShare-ENG-08`
- 2026-12-21 [decision] ADR-097: the time shown is 10 minutes before 24 hours from the person's newest message (when the reply goes no more); one reminder 2 hours before it, kept in `message_replies.reminded_at` (engine step 13)
- 2026-12-21 [done] `until` in the reply source, `remindAll` and the line in `messageText` (`src/engine/comments/replies.ts`), `src/engine/comments/messages.ts`, step 13 in `src/engine/db/steps.ts`; docs: ADR-097, `docs/architecture/overview.md`. Test: `npx vitest run test/messages.test.ts test/database.test.ts -t ENG-08`
- 2026-12-21 [fix] RV116-01 to RV116-03: a window that closed during the round gets the late notice, not a reminder; the reminder's mark and alert are kept in one transaction; a network error in the admin's messages no longer skips the reminders. RV116-04: a test of no second reminder after a restart and a newer message
- 2026-12-23 [approved] The supervisor approved the merge of PR #112 and the program's restart

## ENG-09 · LinkedIn's comments read once or twice a day, at random times
> status: done | priority: P1 | layer: core | size: S | phase: 6 | depends: ENG-04

LinkedIn sent the account a warning on 2026-12-21 (S30). ENG-04 read each post of the last 7 days hourly while under a day old, then every 6 hours, and all of them after every start: about 50 post pages a day at a steady rhythm. LinkedIn has been switched off since 2026-12-18 (a logout), so nothing was read when this was asked; it stays off until this is merged and the program restarted.

- [x] `LINKEDIN_COMMENT_READS_PER_DAY` (1 by default, 0 to 2) reads a Cairo day; 0 reads none; in `src/config.ts`, `.env.example` and its test
- [x] The day's times are random from 10:00 (or the moment they are picked, if later) to 22:00 Cairo, 3 hours apart, new each day, kept in the database: a restart reads nothing more that day
- [x] A time missed while the program was off is read at the next check before 22:00; several missed make one read; a read that fails waits for the next time
- [x] ADR-092 replaces ADR-083's reading pace only; the replies, deletes, cap and the stop on a block stay
- [x] Tests with `ENG-09` in their names; `node tools/checks/run-checks.mjs` passes
- Assumption: each read opens all the LinkedIn posts of the last 7 days (10 at most), as before; the window and the 3 hours are fixed in the code, not settings

#### Log
- 2026-12-21 [created] From the supervisor's message that LinkedIn sent a warning (S30); they chose once a day by default, 10:00 to 22:00, and LinkedIn kept off until the merge
- 2026-12-21 [start] Branch `ENG-09-linkedin-comments-daily`, worktree `../TenderShare-ENG-09`
- 2026-12-21 [decision] ADR-092: 1 read a day by default (0 to 2), random times from 10:00 to 22:00, 3 hours apart, kept in `settings_state`; replaces only ADR-083's reading pace
- 2026-12-21 [done] The reads follow the day's random times (`todaysReads`, `takeRead` in `src/engine/comments/linkedin.ts`), setting in `src/config.ts`, `src/main.ts`, `.env.example`; docs: ADR-092, `docs/architecture/overview.md`, `README.md`. Test: `npx vitest run test/linkedin-comments.test.ts test/config.test.ts -t ENG-09`
- 2026-12-21 [fix] RV111-01, RV111-03, RV111-04, RV111-06: a read never less than 3 hours after the day's last (`last` kept), times picked where a check still comes before 22:00 and 3 hours and a check apart (`checkEvery` from `COMMENTS_EVERY_MINUTES`), no page when the browser's turn comes at 22:00; tests for each and for a failed read not read again before the next time
- 2026-12-21 [decision] ADR-093 (RV111-05, the supervisor): a LinkedIn comment gets a reply up to 24 hours from when the program read it (`kept_at`), not from when it was written; test `npx vitest run test/replies.test.ts -t RV111-05`
- 2026-12-21 [fix] RV112-01, RV112-02, RV112-03 (ADR-094): a read's 3 hours count from when it opens its pages, a day first asked at its last check before 22:00 reads then, and tests that a LinkedIn comment read over 24 hours ago gets no reply, read again or after a restart; test `npx vitest run test/linkedin-comments.test.ts test/replies.test.ts -t RV112`
- 2026-12-21 [approved] The supervisor approved the merge of PR #108 and the program's restart
