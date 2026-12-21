# TenderShare

برنامج مستقل بيشتغل على جهاز الأدمن: كل يوم بيجيب المناقصات المجانية الجديدة من موقع مناقصات مصر عن طريق API واحد بنفس الشكل في النظام القديم والجديد، ويختار منها، ويكتب الكابشن بالقالب المعتمد، ويعمل التصميمات، ويحطها على بورد للموافقة. بعد موافقة الأدمن (من البورد أو من بوت تليجرام) بينشر في المواعيد المحددة على تليجرام وفيسبوك وإنستجرام بالـ API الرسمي، وعلى صفحة الشركة في لينكدإن وقناة واتساب بمتصفح أوتوماتيك. مفيش حاجة بتتنشر من غير موافقة، إلا لو الأدمن قفل الموافقة (`APPROVAL=off`): ساعتها البرنامج بيوافق لوحده وبيبعت للأدمن كل بوست اتنشر بزرار يمسحه.

## Run it

Needs Windows, Git and **Node.js 22.18 or later** (an LTS release; the program runs its TypeScript directly).

1. Get the code and install. On the admin's machine install a release tag, never a branch (`docs/process.md` §7), with `npm ci`, which installs exactly the versions in `package-lock.json`; for development, skip the `checkout` and use `npm install`. Then install the Chromium that Playwright drives: it draws the post images and runs the LinkedIn and WhatsApp publishers:
   ```
   git clone <repository URL> TenderShare
   cd TenderShare
   git checkout v<version>
   npm ci
   npx playwright install chromium
   ```
2. Copy `.env.example` to `.env` and fill it in. `SITE_API_URL` is the site the program reads (the old system today), `SOCIAL_API_SECRET` is the key the site's `.env` holds ([docs/specs/api-contract.md](docs/specs/api-contract.md)). `.env` and the `data/` folder never go to Git. A variable of the same name set in Windows (System or User environment variables) wins over `.env`, so leave the program's settings out of Windows: an old `OPENAI_API_KEY` there once hid the one in `.env`.
   For the Telegram approval bot (APR-02): make a bot with BotFather, put its token in `TELEGRAM_BOT_TOKEN`, start the program, send the bot `/start` and read your chat ID in the log (`ignored an update from chat …`), then put it in `TELEGRAM_CHAT_IDS` and start again. Without a token the bot is off and alerts go to the log only. An alert Telegram did not take (no network, a chat that has not started the bot) is kept and sent once it answers, saying when it happened; a restart keeps it (APR-11). 30 minutes before a post's time, the posts still waiting for approval then come in one reminder there (APR-12).
   For publishing without approval (APR-15, ADR-082): `APPROVAL=off` (default `on`) makes the program approve each post by itself and publish it at its time. It needs the bot and `TELEGRAM_CHAT_IDS`: without them the program does not start, as no delete button would reach the admin. The bot still offers each post before its time, saying "اتوافق عليه لوحده", with reject and swap but no approve button. Once it is out the admin gets "✅ اتنشر" with its links and "امسحه 🗑️", which asks once more, then deletes it from Telegram (within 48 hours, Telegram's limit), Facebook and Instagram (its delete needs `instagram_manage_contents` on the page token; a Facebook story is deleted by hand) and names LinkedIn's and WhatsApp's to delete by hand. A delete that failed keeps the button. A post the program does not approve by itself still waits for the admin, with the reason on the board and in the bot: one with a full AI image (`IMAGE_MODE=full`, ADR-077), or one an approval rule refuses. Turned back `on`, what the program approved and has not sent waits for the admin again.
   For publishing to the Telegram channel (PUB-01): add the same bot to the channel as an admin with the right to post messages only, and put the channel's `@name` (or its ID, `-100…`, for a private one) in `TELEGRAM_CHANNEL`. Try it first on a private test channel: give a post a time a few minutes ahead (approval closes 1 minute before it, APR-13), approve it, and check it goes out at that time, then put the real channel there and start again. Without `TELEGRAM_CHANNEL` nothing is published to Telegram.
   For publishing to the Facebook page (PUB-02, ADR-034) and the Instagram account (PUB-03, ADR-035), once, by someone with full rights on the page. The Instagram account must be a business account linked to the page; one page token serves both:
   1. At developers.facebook.com make an app (type Business). Under **Use cases** add "Manage everything on your Page" and, under its Customize, the permissions `pages_manage_posts` and `pages_read_engagement`. For Instagram also add the Instagram use case that works with Facebook Login ("Manage messaging & content on Instagram"), with `instagram_basic` and `instagram_content_publish`. The Graph API Explorer lists only the permissions the app's use cases hold. If your role on the page comes through a Business Manager (Meta Business Suite) rather than the page itself, Instagram also needs `ads_read` and `ads_management` (RV32-04). Then, in App Settings > Basic, give it a privacy policy URL (a page on the company site) and switch it to **Live**. In development mode Meta shows what the app posts only to the people with a role on the app, so the public would not see the posts (RV31-03).
   2. In the Graph API Explorer pick the app, ask for a **user** token with `pages_show_list`, `pages_read_engagement` and `pages_manage_posts` (and `instagram_basic`, `instagram_content_publish` for Instagram, plus `ads_read` and `ads_management` in the Business Manager case above), and allow the page and its Instagram account.
   3. Make it long-lived: in the Access Token Debugger press "Extend Access Token".
   4. With the long-lived user token, ask the Explorer for `me/accounts`. The page's `access_token` there is a page token that does not expire; its `id` is the page's ID.
   5. Put them in `FACEBOOK_PAGE_TOKEN` and `FACEBOOK_PAGE_ID` in `.env`, never in a chat or a file in Git, and start again. The start log says `Facebook posts go to page …`.
   For Instagram, ask the Explorer with the long-lived **user** token from step 3 for `<page ID>?fields=instagram_business_account` (RV32-03); put that `id` in `INSTAGRAM_ACCOUNT_ID`. The start log says `Instagram posts go to account …`.
   6. Check it once: give a post a time a few minutes ahead, approve it, and check it is on the page at that time with its link on the board. Open that link in a private browser window, logged out (or with an account that has no role on the app), and check the public sees it. Then turn the kill switch on and check that the next post does not go out. Do the same for an Instagram post: it appears on the account with its link on the board.

   A token that stops working (a changed password or role) makes the post fail with an alert saying to make a new one. Without both settings nothing is published to Facebook. `FACEBOOK_GRAPH_VERSION` (`v26.0`) is raised only when Meta's changelog retires it.

   For publishing to the LinkedIn company page (PUB-04, ADR-040, ADR-042), through the program's own browser:
   1. Use a LinkedIn account that is an admin of the page, with LinkedIn's language set to **English** (Settings > Account preferences > Language): the program reads the page's buttons by their English names.
   2. Stop the program (`scripts\task-remove.ps1`), then run `npm run browser:login -- linkedin`. A Chromium window opens on LinkedIn's login page: log in by hand (the password never passes through the program), then close the window. The session stays in `<DATA_DIR>/browser-profile/`, which is a secret like `.env`.
   3. Put the page's number from its admin link (`linkedin.com/company/<number>/admin`) in `LINKEDIN_PAGE_ID`, and start again. The start log says `LinkedIn posts go to company page …`.
   4. Check it once as for Facebook: a post a few minutes ahead, approved, is on the page at its time with its link on the board.

   The window publishes off the screen, with pauses between the steps, and is not retried (ADR-016), except when its first page did not open at all: then it tries once more 5 minutes later (ADR-067, PUB-10). When LinkedIn asks to log in again, or its page has changed, the post fails with an alert that names a screenshot in `<DATA_DIR>/screenshots/`; if it asked to log in, open LinkedIn from the board's "متصفح البرنامج" and log in (below), or repeat step 2. LinkedIn's rules forbid automated posting, so the page may be restricted; it moves to LinkedIn's official API once granted (ADR-041, PUB-09).

   For publishing to the WhatsApp channel (PUB-05, ADR-040, ADR-043), through the same browser:
   1. Use a WhatsApp account that is an admin of the channel, with WhatsApp Web's language in **English**.
   2. Stop the program, then run `npm run browser:login -- whatsapp`. Scan the QR code with the phone (WhatsApp > Linked devices), wait for the chats to show, then close the window.
   3. Put the channel's name, exactly as WhatsApp shows it, in `WHATSAPP_CHANNEL`, and start again. The start log says `WhatsApp posts go to channel …`.
   4. Check it once: a post a few minutes ahead, approved, is in the channel at its time. The board shows WhatsApp Web's address as its link: WhatsApp Web gives no link to an update.

   An update is `published` only once WhatsApp shows it as delivered. One still pending a minute after Send is `unknown`: look at the channel before posting it again. When the phone's link ran out the post fails with an alert saying to open WhatsApp from the board's "متصفح البرنامج" and scan the QR code again (below), or to repeat step 2. WhatsApp's terms forbid automated sending, so the account may be restricted.

   While the program runs, the board's "متصفح البرنامج" page (in the header, PUB-11, ADR-091) opens that same browser on the screen, with its login, on LinkedIn's admin posts page or on WhatsApp Web: to see a problem as the program sees it, scan WhatsApp's QR code again or log in to LinkedIn, without stopping the program. The window opens once the browser work in progress (a post, or a read of LinkedIn's comments) ends. The browser works asked while it is open wait until it closes: when the admin closes it, from the page's button, or by itself after 15 minutes, so a post due meanwhile waits approved and goes out a little late, and LinkedIn's comments are read at a later check. Telegram, Facebook and Instagram go through their APIs and have no browser.

   For reading the comments on the program's posts (ENG-01, ADR-078): every `COMMENTS_EVERY_MINUTES` (5; `0` turns it off) the program reads the comments on its posts of the last 7 days and sorts each by AI (question, thanks, negative, spam, other) with `OPENAI_API_KEY` and `OPENAI_COMMENT_MODEL` (the captions' model when empty); without a key they are kept unsorted.
   - Telegram: in the channel's settings link it to a discussion group (Discussion), and make the approval bot an admin of that group. Its comments come through the bot while the program runs; Telegram keeps them for 24 hours when it is off.
   - Facebook and Instagram: the page token also needs `pages_read_user_content` (and `pages_read_engagement`); Instagram's needs `instagram_manage_comments`. Make the token again as above with them.
   - LinkedIn (ENG-04, ADR-083), with `LINKEDIN_PAGE_ID` and the program's browser logged in as above: until LinkedIn's API is set up (PUB-09) the page's comments are read in that browser `LINKEDIN_COMMENT_READS_PER_DAY` times a Cairo day (1; `0` for none, `2` at most), at random times from 10:00 to 22:00 that change every day (ENG-09, ADR-092), with LinkedIn in English. Its replies and deletes (LinkedIn cannot hide a comment, so a negative one or spam is deleted, for good) are made as the page, with a pause like a person's, at most `LINKEDIN_ACTIONS_PER_DAY` (5; `0` for none) a Cairo day. Over it, a reply that would go by itself comes to the admin chats with its text, an approved one waits for the next day, and a comment to delete is left to the admin. A sign-in page, a security check or a restriction notice, met in a read, a reply, a delete or a post, turns LinkedIn off on the board and tells the admin once with a screenshot: open LinkedIn from the board's "متصفح البرنامج" and log in or pass the check (or stop the program, run `npm run browser:login -- linkedin` and start it), then turn LinkedIn on from the board.
   - A platform that is not set up (no discussion group, the bot not an admin, a missing permission) is said once on Telegram; the others are read. The log says `Comments: <platform> is read again` once it works.

   A comment sorted negative or spam is hidden right after its sort, with no approval (ENG-03, ADR-080): hidden on Facebook and Instagram (its author and their friends still see it there), deleted in the discussion group on Telegram, which cannot hide one, and for good. Its text stays in the program, and the admin chats get each with its text, post, link, author and time. Facebook's needs `pages_manage_engagement` on the page token, Instagram's `instagram_manage_comments`, Telegram's the bot's "Delete messages" right in the discussion group. A refusal (a missing right) or 3 lost answers tell the admin to hide it by hand, and it is not tried again; a platform not reached waits for the next check. The kill switch and the platform's switch hold the hides.

   For replying to them (ENG-02, ADR-079), the approval bot and `TELEGRAM_CHAT_IDS` must be set (without them the start log says the comments get no replies). A question or thanks of the last 24 hours gets one reply under it: a thanks a short fixed one; a question the AI's answer from its post's tender data (`OPENAI_COMMENT_MODEL`), checked for any number, date or link not in that data, its length and its language. What fails the check, a post with no tender, or a question over `OPENAI_REPLIES_PER_DAY` (30 a Cairo day) comes to the admin chats: reply to that message with the text to publish, or press "سيبه".
   - `REPLY_APPROVAL=on` (default): each reply comes with "انشر الرد ✅" and "متردش"; replying to the message with another text publishes that text instead. `off`: the reply goes at once and comes with "امسح", which asks once more, then deletes it on its platform. The start log says which. The kill switch stops the replies too.
   - Facebook's replies need `pages_manage_engagement` on the page token, Instagram's `instagram_manage_comments`; Telegram's need the bot allowed to send in the discussion group.
   - A reply that was refused, or whose answer was lost (it may have gone), is never sent again by itself: the admin is told to look.

   The messages to the Facebook page and the Instagram account (ENG-05, ADR-081) are read in the same job, those of the last 24 hours, each kept once, and sorted the same way. A thanks gets a fixed reply; a question with a link to a tender the program has gets the AI's answer from that tender; a question with no such link, a negative message or one the AI could not sort comes to the admin chats with a link to the page's inbox, to answer by replying. Every message reply waits for "انشر الرد ✅" whatever `REPLY_APPROVAL` says, since a sent message cannot be deleted. Meta lets the page answer only within 24 hours of the sender's last message: a reply not sent 10 minutes before that is not sent, and the admin is told to answer from the inbox. They need `pages_messaging` and `pages_manage_metadata` on the page token (with the comments' `pages_read_engagement`), and `instagram_basic` and `instagram_manage_messages` for Instagram's, asked by someone with the page's messaging task; without them the admin is told once and the comments go on. With Standard Access ("Ready for testing" in the app) the replies reach only people with a role on the app and anyone else's is refused with `(#551)`: Advanced Access needs Meta's App Review, whose texts and screencast steps are in [docs/meta-app-review.md](docs/meta-app-review.md) (ENV-08).

   The board's "التعليقات" page (`/comments`, ENG-06, ADR-084) shows one Cairo day at a time, today first, with the nearest days that have any: the comments by post, each with its time, platform, author, text, sort, a link to its post, the program's reply and its state, and whether it was hidden; then the day's messages with their replies and a link to the conversation. "امسح الرد" deletes a sent reply to a comment from its platform (as the bot's "امسح" does), and "ظهّره تاني" shows again a comment the program hid on Facebook or Instagram, which is then never hidden again by itself. Telegram's and LinkedIn's were deleted, so they cannot come back, and a message's reply cannot be deleted: those have no button. Both ask first, work with the kill switch on, and say on the page why when the platform refused.
3. Check and test:
   ```
   npm run typecheck
   npm test
   ```
4. Run it in a terminal: `npm start`. It prints `TenderShare <version> started` and the approval board opens at **http://127.0.0.1:4300** and `/health` answers (`BOARD_PORT` changes the port). The board opens only on this machine. `Ctrl+C` stops it. The board's top bar has a switch for each platform (APR-07): one turned off gets nothing published and is left out of new posts until it is turned on, so a test on one platform can keep the others off. On a waiting or approved post, "صورة من عندك" puts an image of the admin's own in place of the made one (APR-08): a PNG or JPEG of at most 8 MB, kept in `data/images/own/`; the post waits for approval again, and the board warns when its shape does not fit Instagram. Logs are in `data/logs/`, including the reason when the settings in `.env` are wrong and it does not start.
5. Start it with Windows, hidden, as the logged-in admin (ADR-009):
   ```
   powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow
   ```
   It starts at logon and, if it stops, again within 5 minutes. It also puts a **TenderShare** icon, with the company's gavel, on the desktop: the admin opens the board from it, or by typing `http://127.0.0.1:4300` in a browser on this machine (APR-09). The icon takes the port from `BOARD_PORT` when the install runs, so after changing `BOARD_PORT` run `task-install.ps1` again to update it. The board does not open from another device; away from the machine, approve through the Telegram bot. To stop and remove it (the desktop icon too): `powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1`. Stopping the task alone is not enough: it leaves node running and the 5-minute repeat starts it again. So before running `npm start` by hand, run `task-remove.ps1`, and afterwards `task-install.ps1` again.

   **After a change in `.env`**, restart it so it reads the new settings (FIX-15):
   ```
   powershell -ExecutionPolicy Bypass -File scripts\task-restart.ps1
   ```
   It stops the task and the program, starts the task again, and waits until the board's `/health` answers from the new copy. It then prints the version, the new process ID and the program's log lines since the start (`TenderShare <version> started`). If the new copy does not come up within 90 seconds (`-TimeoutSeconds` changes it), or exits at start, it says so with what it saw (who holds the port, the log's reason, such as a wrong setting) and exits with code 1. Do not restart by ending the task in Task Scheduler and running it again: ending it leaves the old program running with the old settings, and the new copy exits at once because the port is taken, while the board still answers from the old one.

## Updating to a new release

In PowerShell in the program's folder:
```
powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1
git fetch --tags
git checkout v<new version>
npm ci
npx playwright install chromium
powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow
```
`.env` and `data/` stay as they are. Add any new setting the release's `CHANGELOG.md` section names from `.env.example` to `.env`. The database steps run at start and never delete data. The start log says `TenderShare <new version> started`.

## Backups and restoring a copy

The program copies its database once a day (ENV-04, ADR-014): at start, then every hour until that day's copy succeeds. The copies are `tendershare-YYYY-MM-DD.db` in `BACKUP_DIR`; the last `BACKUP_KEEP` (14) are kept and older ones are deleted from that folder only. Set `BACKUP_DIR` to a OneDrive folder or another drive: left empty it is `<DATA_DIR>/backups`, on the same PC, and every start warns about it (ADR-028). A copy that fails is logged and alerted, and tried again the next hour. The browser profile is not copied; if it is lost, log in to LinkedIn and WhatsApp again once.

To restore a copy (ADR-014), in PowerShell in the program's folder:

1. Stop the program and remove its task, so the 5-minute repeat cannot start it during the restore:
   ```
   powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1
   ```
   If it was started by hand with `npm start`, stop it with `Ctrl+C` in its terminal too. Then check that it is not running, with both of these:
   ```
   Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*main.ts*' } | Select-Object ProcessId, CommandLine
   curl.exe -s http://127.0.0.1:4300/health
   ```
   The first must list no TenderShare `node` (a program started with `npm start` shows as `node src/main.ts`), and the second must print nothing, as no board answers (use your `BOARD_PORT` if you changed it). Wait 5 minutes and run both again: they must still show nothing.
2. Turn the kill switch on in `.env`: `KILL_SWITCH=on` (APR-04). A restored copy stops publishing by itself too (step 5); this is a second guard (ADR-028).
3. In `<DATA_DIR>` (`data\` by default), put the copy in place of `tendershare.db`: rename the old file to `tendershare.db.broken`, and any `tendershare.db-wal` and `tendershare.db-shm` next to it to `tendershare.db.broken-wal` and `tendershare.db.broken-shm` (the `-wal` file holds the old database's last changes, so it stays with it). Then copy `tendershare-YYYY-MM-DD.db` from `BACKUP_DIR` as `tendershare.db`; no `-wal` or `-shm` file named `tendershare.db` may be left next to it. Restore only the program's own copies: a copy made by hand does not know it is one (ADR-028).
4. Start it again:
   ```
   powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow
   ```
5. Open the board (`http://127.0.0.1:4300`). A red bar says the program runs from a copy and when the copy was made. Nothing is published, and no new post is made, until you finish the restore page (ENV-06, ADR-028, ADR-029). Open the restore page from that bar (`/restore`) and go through every post on each platform since the copy's time:
   - A post the page lists (the copy's posts not yet published, whatever their state) that you find on its platform: paste its link and press "اتنشر". It is saved as published and never sent again.
   - A post the page shows as publishing that is not on its platform: press "ماتنشرش". It goes back to approved and waits for its time.
   - Any other listed post that is not on its platform did not go out: leave it, or reject it or give it a new time on the board.
   - A post you find that the page does not list (made after the copy): record it with its platform, time and link, and what it was on: its tender IDs, or for an archive post its day (YYYY-MM-DD). Its tenders then count as posted (CNT-01), the day's archive is not made again, and it is never sent again. A post of the list cannot be recorded this way: record it from the list.

   When every post is recorded, press "خلصت التسجيل". That lifts the copy's own stop, and the day's posts are made within 15 minutes if they were not yet. Then set `KILL_SWITCH=off` in `.env` and start the program again with steps 1 and 4. Until something is published, which starts with PUB-01, no post can be missing from a copy.

Before a pull request: `node tools/checks/run-checks.mjs` runs every check (`--list` shows them; `docs/testing.md` §4).

## Where things are

| Path | What |
|---|---|
| `NEXT.md` | Where work stopped and what comes next |
| `docs/` | Requirements, plan, decisions (ADR), architecture, board, reviews ([docs/README.md](docs/README.md)) |
| `src/` | The program (`main.ts` starts it) |
| `test/` | Vitest tests, named with requirement IDs |
| `scripts/` | Windows logon task install and removal |
| `tools/board/` | Board generator: `node tools/board/build-board.mjs`, then open `docs/board/board.html` |
| `tools/review/` | Independent review batches |
| `CHANGELOG.md` | What changed in each release |

## How we work

See [docs/process.md](docs/process.md).
