# Changelog

All notable changes to TenderShare. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/). Each version is a Git tag (`vX.Y.Z`); entries name their card IDs.

## [Unreleased]

## [1.1.0] - 2026-12-11

Stories, a weekly educational post, three post designs, comments and replies, an approval that can be turned off, and statistics and comments pages on the board. To update from 1.0.0, follow README's "Updating to a new release"; `.env` and `data/` stay as they are and every new setting has a default, so the program starts without touching `.env`. Settings worth a look in `.env.example`: the `FOLLOW_*` links and `FOLLOW_HUB` (the follow line), `EDUCATION_DAILY_COST`, `DAILY_LIMIT_FACEBOOK` and `DAILY_LIMIT_INSTAGRAM` (now counting each post's story and the educational post: set below the day's count, 10 with the defaults, the program refuses to start), and `COMMENTS_EVERY_MINUTES`, `REPLY_APPROVAL` and `LINKEDIN_ACTIONS_PER_DAY` for comments and messages.

### Added
- A story for every post with an image, on Instagram and Facebook: made in its own 1080x1920 design, published one minute after its post, approved with it under the same rules; the board and the history show it apart with its own state and link, and "شيل الستوري" takes it away (EXT-01).
- One educational post a week on a set day and time (Tuesday 12:00 by default) on Telegram, Facebook and Instagram, with its story: a lesson from a fixed library of 12 (tips on tenders and the subscription's benefits, never its price), through the same approval (EXT-04).
- A weekly report to the admin on Telegram, Sundays at 10:00: last week's published posts per platform and per sector, the clicks per platform (free, paid and the archive link apart) and per sector, the bots on one line, and which system answered; it goes out without clicks when the site does not answer (EXT-02, EXT-06, EXT-05).
- Three post designs, A (the photo leads), B (the deadline leads) and C (the opportunity ticket), taken in turn so every platform gets each one; the image shows only a short hook, the city and the deadline and invites a comment for the rest; `POST_DESIGN` fixes one, and the board shows each post's design (CNT-15, CNT-19).
- `IMAGE_MODE`: OpenAI makes the scene and the design writes the text (default), OpenAI makes the whole image, or the design takes a sector library image; the board says which one made each image and when the template took over (CNT-16).
- `CAPTION_MODE`: the approved template (default) or an AI-written opening from the tender's values, checked for the deadline, numbers, links and length, falling back to the template and saying so on the board (CNT-17).
- The weekly report compares the designs: each one's posts, clicks and clicks per post, so the best one can be fixed with `POST_DESIGN` (CNT-18).
- A "الإحصائيات" page on the board: for the last 7 days or a range of up to 92, the clicks per platform, per design, per sector, per post link and per archive day, read from the site's click API when the page opens (EXT-07).
- Every caption ends with "تابعنا كمان على: …", naming the other platforms with their links, or their account names on Instagram; with `FOLLOW_HUB` set it is one link to the company's Linktree page on every platform but Instagram (CNT-11, CNT-20).
- An alt text on every published image (Facebook photo, Instagram post, LinkedIn image), written from the post's API values and shown on the board; the caption's first line names the type, sector and city, and the hashtags take the city (CNT-14).
- "صورة من عندك" on a waiting or approved post: the admin puts their own PNG or JPEG (up to 8 MB), with a warning when its shape does not fit Instagram (APR-08).
- A TenderShare icon on the desktop, made by `scripts\task-install.ps1`, that opens the board on its port (APR-09).
- One "غيّر الميعاد لكل المنصات" form for a post whose time passed on several platforms, giving all of them the same new time (APR-10).
- An alert Telegram did not take is kept and sent when Telegram answers again, in order, saying it is late and when it happened; a restart keeps them (APR-11).
- A Telegram reminder 30 minutes before a post's time listing the posts still waiting for approval (APR-12).
- The history shows who pressed approve, reject or swap on the bot: their Telegram name, @username and chat ID (APR-14).
- `APPROVAL=off`: the program approves each post by itself and publishes it at its time; the admin gets its links on Telegram with a "امسح" button that deletes it from Telegram, Facebook and Instagram and names LinkedIn's and WhatsApp's to delete by hand; the kill switch still stops everything and a full-AI image still waits for the admin (APR-15).
- The comments on the program's posts of the last 7 days (Telegram's discussion group, Facebook, Instagram) are read every 5 minutes, kept once and sorted by AI as question, thanks, negative, spam or other (ENG-01).
- A thanks gets a short reply and a question gets an AI answer from the post's tender, checked against the API's values; a reply that fails the check goes to the admin on Telegram; `REPLY_APPROVAL` decides if each reply waits for a press (default) or goes at once with a delete button; a daily cap limits the AI's answers (ENG-02).
- A negative comment or spam is hidden at once on Facebook and Instagram and deleted on Telegram, and the admin is told with its text (ENG-03).
- LinkedIn's comments are read, answered and deleted as the company page through the program's browser, under a daily cap with human-like pauses; a security check or restriction stops LinkedIn work and alerts once (ENG-04).
- The messages to the Facebook page and the Instagram account are read and sorted; a reply always waits for the admin's press, a message the program cannot answer goes to the admin with a link, and a reply past Meta's 24-hour window is not sent (ENG-05).
- A "التعليقات" page on the board: one day's comments by post with their sort, reply and hide, then its messages; "امسح الرد" deletes a sent reply and "ظهّره تاني" shows a hidden comment again (ENG-06).
- A short, tracked link for the archive post, `/s/a/<date>?s=<platform>`, so its clicks are counted too (EXT-05).
- `scripts\task-restart.ps1`: restarts the program after a `.env` change and says it runs only when `/health` answers from a new process (FIX-15).

### Changed
- The board follows the approved mockup: one dark band with the status, the platform switches and the kill switch, with the rule on a light line under it; a post's tags over its title; all five platforms on a waiting post; "اضغط على الصورة تكبر" (FIX-07).
- On the board each platform has its own colour and each state a mark (✓ out, ⏳ waiting, ✗ failed, missed or rejected); a click on an image opens it in a window with the captions beside it; the time is picked in Arabic and the platforms are toggles; every button looks the same (FIX-07).
- Approval now closes 1 minute before a post's time, not 30, and a new time is taken from 2 minutes ahead, which the board's picker offers beside the quarter hours (APR-13).
- A free tender's caption opens with "<type> من <entity> ل<title>" in place of "طارحة", and no longer doubles "ل" (CNT-13).
- Captions are shorter: the hook, a few lines, a call to comment and the link; no "مشترك" or "للمشتركين" wording and no entity, deposit or booklet price on the image (CNT-15).
- The archive post says "فرصة", names its top sectors and counts the rest ("و18 قطاع تاني") from the site's real sector count, and says the full list is on the site (CNT-15, SRC-09).
- The sector wording and images follow the site's corrected sector names, and a tender with a former name gets the same ones (CNT-12).
- The daily limits count each post's story and the educational post, so Instagram's day is 10 and Facebook's is 10 on the educational weekday (EXT-01, EXT-04).
- `npm run contract:check` also compares the archive's sector count, the short archive link and the click answers of the two systems, and fails on a sector it does not know (SRC-09, EXT-05, EXT-06, CNT-12).
- The daily fetch is tried again every 30 minutes until 21:30 after its three tries at 07:00 fail on a missing answer, a timeout, a `5xx` or a `429`; the admin is alerted once at the failure and once at the recovery, and a `401` or malformed answer is not retried (SRC-10).
- LinkedIn and WhatsApp (browser) publishers try once more, 5 minutes later, when their first page did not open and nothing was typed; any failure after that still has no retry (PUB-10).

### Fixed
- A post with no image (the 09:00 Telegram message) no longer breaks its line on the board's side lists (FIX-09).
- A story moved with its post can no longer be given a time after its approval has closed, and a failed post sent again no longer keeps its old approval (FIX-10).
- WhatsApp Web stuck on its loading page is reloaded once; still stuck, nothing is published and the admin gets a screenshot and a message (FIX-11).
- A WhatsApp update that did go out is confirmed and its link saved, instead of ending as "unknown" and sending the admin to check the channel (FIX-13).
- LinkedIn's image now gets its alt text; before, its button was not found and the image went without it (FIX-14).
- A restart after a `.env` change really restarts the program; before, the old copy kept the port and the new one exited (FIX-15).
- After a Wi-Fi outage at 07:00 the day's posts are no longer left unmade until a manual restart, and the alerts of that outage are no longer lost (SRC-10, APR-11).

### Sites
These changes are in the sites' own repositories, not in TenderShare:
- The old system (`Laravel6`) sends `sector_count` on the archive, answers the short archive link `/s/a/<date>` and records its clicks, and answers `GET /api/social/clicks`; deployed on 2026-12-06, with the LinkedIn preview-bot change of 1.0.0 (FIX-02) (SRC-09, EXT-05, EXT-06).
- The new system (`TenderEgypt`) has the same three changes on its `main`, pushed but not deployed yet; the program refuses an archive answer without `sector_count`, so point `SITE_API_URL` only at a system that sends it (SRC-09, EXT-05, EXT-06).
- The sector names the supervisor corrected in the old site's database (ADR-048) are what the program now follows (CNT-12).

### Known issues
- The new system's website does not pass a post's click on yet (FE-40), nor answer the archive's short link `/s/a/<date>` (FE-42, it answers 404), so clicks are recorded only while the old system serves the site (FIX-04, waits on the website developer).
- The new system's sector names are not corrected yet, so `npm run contract:check` does not show the same names on both until they are (CNT-12, FIX-18, ADR-085).
- Comments and messages need the Telegram channel linked to a discussion group with the bot an admin there (with the "Delete messages" right), and a Facebook and Instagram page token with `pages_read_user_content`, `pages_manage_engagement`, `instagram_manage_comments`, and for messages `pages_messaging`, `pages_manage_metadata`, `instagram_basic` and `instagram_manage_messages`; Meta may ask for App Review. A platform not set up is told once on Telegram and skipped (ENG-01, ENG-02, ENG-03, ENG-05).
- LinkedIn's replies and deletes were tried only on a fake page: they wait for a comment from another account and the supervisor's go-ahead (ENG-04).
- `APPROVAL=off` has not been tried live; Instagram's delete needs `instagram_manage_contents` on the page token, and LinkedIn's and WhatsApp's posts are always deleted by hand (APR-15).
- Stories, and the alt text on Facebook, are not yet checked by eye on the real Instagram account and Facebook page (EXT-01, CNT-14).
- LinkedIn and WhatsApp are published through the program's browser: a change in their pages can stop those publishers until it is fixed (LinkedIn's API is asked for in PUB-09, which waits on LinkedIn's answer).
- `BACKUP_DIR` is still empty by the supervisor's choice, so the daily database copy stays on the same PC and every start warns about it; moving it off the machine is ENV-07 (ENV-04, ADR-028, ADR-085).
- The WhatsApp channel is "Test Chanel", not announced yet: when it is renamed, `WHATSAPP_CHANNEL` takes the new name exactly, or WhatsApp posts fail with "channel not found"; the follow line has no WhatsApp link until then (PUB-05, CNT-11).
- The lesson that names the subscription's cost a day is left out until `EDUCATION_DAILY_COST` is set (EXT-04).
- The designs' clicks per look show in the weekly report from 2026-12-13, so a few weeks of posts are needed before a difference means something (CNT-18).

## [1.0.0] - 2026-12-01

The first release, installed on the admin's machine (PM-03). Every setting it reads is in `.env.example`; README has the install and the update steps.

### Added
- The program runs on the admin's Windows machine, started hidden at logon by the Task Scheduler and again within 5 minutes if it stops, with its approval board on `http://127.0.0.1:4300` and `/health` (ENV-01, ENV-05).
- The day's tenders are fetched at 07:00 from the site's `GET /api/social/tenders`, the same in the old and the new system; a malformed tender is left out, not the whole answer (SRC-01, SRC-02, SRC-04, SRC-08).
- The day's posts are made after the fetch: free tenders never posted before, with paid-tender teasers in between, captions from the approved template, and images drawn from an HTML design with a sector library picture or one made by OpenAI's image API (CNT-01, CNT-02, CNT-03, CNT-04, CNT-07, CNT-09, CNT-10).
- The daily archive post, once the day's archive appears on the site's `GET /api/social/archive` (SRC-05, SRC-06, CNT-08).
- Approval on the board and through the Telegram bot; nothing is published without it, approval closes 30 minutes before a post's time, and a kill switch stops all publishing (APR-01, APR-02, APR-03, APR-04).
- The board puts the posts waiting for approval first, with a status bar (the day, the last fetch, the next post, the kill switch), when each approval closes, one time for all platforms and a larger image; a history page lists what went out before today (APR-05, APR-06).
- A switch per platform on the board: a platform switched off gets nothing published and is left out of the day's new posts (APR-07).
- Publishing at the set times to the Telegram channel, the Facebook page and the Instagram account through their official APIs, and to the LinkedIn company page and the WhatsApp channel through the program's own browser (PUB-01, PUB-02, PUB-03, PUB-04, PUB-05).
- Retries and alerts for a failed post, never a post sent twice, and posts missed while the machine was off (PUB-06, PUB-07).
- Each platform's caption limits checked before a post is offered for approval (FIX-01).
- A site answer that is not JSON is reported with what came instead (FIX-05).
- A daily copy of the database to `BACKUP_DIR`, and a restore page; a restored copy publishes nothing until the admin has recorded what went out since it was made (ENV-04, ENV-06).
- Click tracking: each post's link goes through the site's `/s/{id}?s=<platform>`, which records the click (EXT-03).
- The contract check between the two systems: `npm run contract:check` (SRC-03).

### Sites
These changes are in the sites' own repositories, not in TenderShare:
- The old system (`Laravel6`) and the new one (`TenderEgypt`) serve the two endpoints above, and the new system's import keeps the old sectors (SRC-01, SRC-02, SRC-05, SRC-06, SRC-07).
- Click tracking on both, recorded in `social_clicks` (EXT-03).
- The old site lets LinkedIn's preview bot through, so a LinkedIn post's link has a preview (FIX-02, ADR-045).

### Known issues
- The new system's website does not pass a post's click on yet, so clicks are recorded only while the old system serves the site (FIX-04, waits on the website's FE-40).
- The old site's FIX-02 commit is not deployed yet: until it is, a LinkedIn post's link shows no preview.
- LinkedIn and WhatsApp are published through the program's browser: a change in their pages can stop those publishers until it is fixed (LinkedIn's API is asked for in PUB-09). A failed post raises an alert and is never sent twice.
