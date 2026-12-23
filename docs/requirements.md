# Requirements

Every requirement of TenderShare with a stable ID. Format: [conventions.md](conventions.md) §3.

- IDs never change and are never reused. A dropped requirement keeps its row with status `dropped`.
- Every requirement has a card with the same ID on the board (`docs/board/cards/`).
- `Type`: `feature`, `change`, `bug`, `data-fix`, `question`. `Status`: `agreed`, `pending`, `dropped`.

## Sources

| Code | Source | Date |
|---|---|---|
| S1 | Kickoff conversation | 2026-11-23 |
| S2 | [Publishing specification (claude.ai artifact)](https://claude.ai/artifact/8v6mb88XiBUqEABBkXDEKG), adapted by [specs/tendershare-plan.md](specs/tendershare-plan.md) | 2026-11-23 |
| S3 | Conversation with the supervisor: paid-tender teasers and the daily archive post | 2026-11-24 |
| S4 | Supervisor's decision on the import differences found by the SRC-02 and SRC-06 comparisons | 2026-11-24 |
| S5 | Supervisor's decisions on review batch 5 (architecture overview) | 2026-11-26 |
| S6 | Supervisor's answer on refusing a malformed site answer: either way, the more suitable one (ADR-020) | 2026-11-27 |
| S7 | Conversation with the supervisor: each day's post images made through OpenAI's image API (ADR-023) | 2026-11-27 |
| S8 | Supervisor's decision on LinkedIn's rules against browser automation: the browser now, the official API once granted (ADR-041) | 2026-11-29 |
| S9 | Conversation with the supervisor: the approval board's design, after seeing it with a real post | 2026-11-30 |
| S10 | Conversation with the supervisor before the first real test posts: a switch per platform (ADR-046) | 2026-11-30 |
| S11 | Conversation with the supervisor while redesigning the board live: the admin's own image, and a call to follow the other platforms in every caption | 2026-12-01 |
| S12 | A review of the first day's real posts, brought by the supervisor, and the supervisor's answers on it | 2026-12-01 |
| S13 | Conversation with the supervisor: how the admin opens the board, and a desktop icon for it | 2026-12-01 |
| S14 | The supervisor's message: Facebook shows the program's images with its own alt text ("May be an image of text") | 2026-12-02 |
| S15 | The supervisor's message: a post whose time passed is given a new time platform by platform; it should be one choice for all platforms at once | 2026-12-03 |
| S16 | Conversation with the supervisor on EXT-02: the weekly report goes out with posts first; the clicks need an endpoint in both sites, a card of its own | 2026-12-04 |
| S17 | Conversation with the supervisor on EXT-04: a weekly educational post on three platforms, the subscription's benefits in the library, and a cost a day instead of the price | 2026-12-04 |
| S18 | Conversation with the supervisor after the EXT-04 samples: every post's design redone, fewer details and a call to comment, no subscriber wording, the image and the caption made by AI as settings, every link short; the three design directions taken in turn and compared by clicks | 2026-12-04 |
| S19 | The supervisor's message: no post went out on 2026-12-06; the 07:10 alert said the site did not answer (the PC's Wi-Fi was down from about 06:11 to 12:03) | 2026-12-06 |
| S20 | The supervisor's message with design B's post of 2026-12-06 (a land sale in Beni Suef): the governorate box and the balance and spacing need work | 2026-12-06 |
| S21 | Conversation with the supervisor reviewing the program's first live days (2026-12-07 to 2026-12-09): the Wi-Fi down from about 08:00 to 11:30 on 2026-12-09 lost the admin's alerts and failed the archive post on LinkedIn and WhatsApp; the 09:00 and 10:00 posts approved late most days; the follow line through the company's Linktree page | 2026-12-09 |
| S22 | The supervisor's message: approval is taken until a minute before the post's time, not 30 minutes, and a post can be given the first time after now | 2026-12-09 |
| S23 | Conversation with the supervisor: the clicks on every tracked link, per design and per platform, as a report inside the program, not only the weekly Telegram message | 2026-12-09 |
| S24 | Conversation with the supervisor: more than one account in `TELEGRAM_CHAT_IDS` takes the approval messages; the history must say which one approved, by the person's Telegram name | 2026-12-10 |
| S25 | Conversation with the supervisor: the program replies to comments on every platform where it can, and to Facebook and Instagram messages; questions and thanks get a reply written by AI from the tender's data, negative comments and spam are hidden; LinkedIn through the program's browser now. Approval before publishing was only until the program is stable: a setting turns it off, then posts and replies go out directly and the admin fixes a problem afterwards | 2026-12-10 |
| S26 | The supervisor's message: on 2026-12-11 the archive came out on the site after 15:00, so no archive post was made; the program asks once an hour with no cutoff until a day's archive comes, and a day's archive may come the next day (Friday's on Saturday, with Saturday's) | 2026-12-11 |
| S27 | The supervisor's message: WhatsApp posts fail, and the board has no way to open WhatsApp or another platform in the program's own browser, as the program sees it, to understand a problem or log in without code; solve it calmly, the best way | 2026-12-13 |
| S28 | Conversation with the supervisor while recording ENG-05's Meta App Review screencast: a Messenger and an Instagram message with a question and a link to a tender of the site were sorted spam and dropped with no notice; the supervisor asked to record the fix | 2026-12-17 |
| S29 | Conversation with the supervisor: a look at how the live program ran from 2026-12-07 to 2026-12-21 (its database, log and alerts); the supervisor asked to record the improvements found as cards | 2026-12-21 |
| S30 | The supervisor's message: LinkedIn sent the account a warning; stop reading the LinkedIn comments, once or twice a day is enough, and not at fixed times | 2026-12-21 |
| S31 | Conversation with the supervisor: the archive post of Tuesday 2026-12-22 (post 105) closed unapproved at the end of its day and the board offered no way to give it a new time or remove it | 2026-12-23 |

## SRC · Site data API

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| SRC-01 | The old site (`Laravel6`) serves `GET /api/social/tenders` as [specs/api-contract.md](specs/api-contract.md) defines: active, not expired tenders added since a date, free ones by default and paid ones (public fields only) on request, read only, behind a secret key | feature | S1, S3 | agreed |
| SRC-02 | The new site (`TenderEgypt`) serves the same endpoint with an identical answer (only `meta.system` differs) and documents it in its OpenAPI file | feature | S1 | agreed |
| SRC-03 | A contract check asks both systems the same question and reports every field that differs | feature | S1 | agreed |
| SRC-05 | The old site serves `GET /api/social/archive?date=`: the day's archive date, tender count, top sectors with counts, and public link, read only, behind the same key (ADR-008) | feature | S3 | agreed |
| SRC-06 | The new site serves the same archive endpoint with an identical answer, and old archive links keep working after the cutover | feature | S3 | agreed |
| SRC-07 | The new site's legacy import keeps the old tenders in their old sectors as far as the new site allows (ADR-011): the copier category the old site has in two sectors sits under computers, where most of its tenders were; the rest is a known, accepted difference | bug | S4 | agreed |
| SRC-04 | Every day at 07:00 Cairo time the program fetches candidate tenders from `SITE_API_URL`; when the site does not answer it retries, then alerts the admin | feature | S1, S2 | agreed |
| SRC-08 | A tender that breaks the contract is left out and reported, and the rest of the answer is kept; a break of the answer as a whole, or a sign that paid fields leak, still refuses all of it (ADR-020) | change | S6 | agreed |
| SRC-09 | The archive endpoint (`GET /api/social/archive`) also sends `sector_count`, the number of sectors with at least one of the day's tenders, in both site systems (the old one first, ADR-003) and in the API contract; the archive post and caption count the sectors after their top 3 from it ("و18 قطاع تاني"), not from the top 5 the endpoint sends | change | S18 | agreed |
| SRC-10 | When the daily fetch fails after its tries at 07:00 because the site gives no answer, the program keeps trying on its own through the day until it succeeds, then makes the day's posts; the admin is alerted once when it fails and once when it recovers | change | S19 | agreed |

## CNT · Post content

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| CNT-01 | Selection: free tenders published in the last 48 hours, deadline at least 5 days away, never posted before; mixed sectors, highest deposit first; counts per platform in the settings (3 for Facebook and Instagram, 3 to 5 for Telegram) | feature | S2 | agreed |
| CNT-02 | The caption follows the approved template; a line whose value is unknown is dropped, never written as "غير محدد"; the "who is it for" line and hashtags come from a fixed map per sector; a Telegram version without hashtags | feature | S2 | agreed |
| CNT-03 | The feed design (1080×1350) is a fixed HTML template rendered to PNG in the approved style; every number and date comes from the API; a long title shrinks to at most two lines | feature | S2 | agreed |
| CNT-04 | A library of 3 to 5 AI-generated images per main sector, made once and kept in the project; the program rotates them so an image does not repeat back to back | feature | S1, S2 | agreed |
| CNT-05 | Does a post name the issuing entity, or say "جهة كبيرة"? Answer: a setting, real name by default (ADR-005) | question | S2 | agreed |
| CNT-06 | What happens on a day with fewer free tenders than the daily count: post fewer, or reach back to older ones? Answer: post fewer | question | S1 | agreed |
| CNT-07 | Paid-tender teasers: a share of each day's posts (1 in 3 to start, a setting) shows a paid tender with only its public fields (title, type, sector, city, dates, link), a lock badge and a call to subscribe; the site API never sends the entity, deposit, booklet or details of a paid tender (ADR-007) | feature | S3 | agreed |
| CNT-08 | Daily archive post: once the site's archive of the day exists, a fixed-template post (no generated image) with the date, the number of tenders, the top sectors and the archive link goes for approval on Telegram and is published once approved; no post below a minimum count (ADR-008) | feature | S3 | agreed |
| CNT-09 | Each day's feed post gets its own illustrative image, made through OpenAI's image API from the tender's subject and the fixed style, with no text, numbers or logos; the sector library (CNT-04) is the fallback when the API fails, is not set or reaches the daily cap; the image is approved with the post (ADR-023) | feature | S7 | agreed |
| CNT-10 | Every morning, after the day's fetch, the program prepares the day's posts: the selection (CNT-01), each post's captions (CNT-02) and image (CNT-03), handed to the engine with a target per platform at that platform's set time, so they wait on the board for approval; a day is prepared once | feature | S2 | agreed |
| CNT-11 | Every caption, on every platform and every kind of post, ends with a line asking to follow the other platforms, with each one's public link (on Instagram, where links do not open, the account names); the links are settings | feature | S11 | agreed |
| CNT-12 | The site's sector names are corrected in both systems by the supervisor (spelling, `و` joined to the next word); the program follows the corrected names with no gap: its sector wording, sector images and contract check know both the old and the corrected name of each sector | change | S12 | agreed |
| CNT-13 | A free tender's opening sentence reads "<type> من <entity> لـ<title>" with no "طارح/طارحة", and a leading "عملية" is dropped from the title | change | S12 | agreed |
| CNT-14 | Every image the program publishes carries its own alt text, written from the post's values from the API, wherever the platform lets it be set (Facebook, Instagram, LinkedIn, and the stories), instead of the platform's guess ("May be an image of text"); plus the search improvements the posts can take | feature | S14 | agreed |
| CNT-15 | Every post's design is redone (tender post and story, paid teaser, archive, educational post): the image shows only a short hook, the city and the deadline; the caption gives less and invites comments, the link always kept and short; no "مشترك" wording; three design directions, all kept and taken in turn or one fixed by a setting | change | S18 | agreed |
| CNT-16 | The post image's mode is a setting: the whole image made by AI with its text (the admin reviews it), an AI scene with the text written by the template, or the template with a library image; with AI off, failing or over its daily cap, the template | feature | S18 | agreed |
| CNT-17 | The caption's mode is a setting: written by AI from the post's values, or the current templates; with AI off or failing, the template | feature | S18 | agreed |
| CNT-18 | The three designs are compared by the clicks on their posts' short links, so the supervisor can keep the best one | feature | S18 | agreed |
| CNT-19 | Design B's tender post and story are rebalanced: the governorate no longer takes a large box of its own beside the deadline, and the space is shared evenly from the photo to the call to action, with no empty band | change | S20 | agreed |
| CNT-20 | The follow line (CNT-11) is one link to the company's Linktree page (`https://linktr.ee/tenderegypt`, a setting) on Telegram, Facebook, LinkedIn and WhatsApp, every kind of post; Instagram keeps the account names; the site's links (`/s/<id>`, `/s/a/<date>`) and the WhatsApp contact line stay as they are | change | S21 | agreed |
| CNT-21 | The day's archive is asked for once an hour with no cutoff in the day until it comes; a day whose archive did not come by its end is asked for the next day too, and its post is made then (Friday's archive comes on Saturday, with Saturday's); replaces CNT-08's 08:00 to 15:00 window | change | S26 | agreed |

## APR · Approval

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| APR-01 | A board on localhost shows posts by state (waiting, approved, published, failed); the admin edits the caption, time and platforms, approves, rejects, regenerates the image or swaps the tender | feature | S1, S2 | agreed |
| APR-02 | A Telegram approval bot sends each prepared post with approve, reject and swap buttons, and answers only the chat IDs in the settings | feature | S2 | agreed |
| APR-03 | Nothing is published without approval; a post not approved 30 minutes before its time is not published and the admin is alerted | feature | S1, S2 | agreed |
| APR-04 | A kill switch on the board and in the settings stops all publishing at once | feature | S2 | agreed |
| APR-05 | The board is laid out for a quick, safe decision: the posts waiting for approval take most of the screen, a status bar shows the day, the last fetch, the next post and the kill switch, and each post shows when its approval closes, its time in one Arabic format and a larger image | feature | S9 | agreed |
| APR-06 | A history page, apart from the board, day by day with the newest first: every post published with each platform's link, rejected or past its approval with the reason, filtered by date, platform and state, searched by tender number, and each post's record of what happened to it (who approved from where, edits, publish tries and their errors) | feature | S9 | agreed |
| APR-07 | A switch per platform on the board: turned off, nothing is published to that platform and new posts are made without it; the switches are kept across restarts, and the kill switch still stops everything | feature | S10 | agreed |
| APR-08 | On the board the admin replaces a post's image with one of their own (PNG or JPEG, up to 8 MB); the post waits for approval again, as after any edit, and the board warns when the image does not fit Instagram | feature | S11 | agreed |
| APR-09 | The install puts an icon on the admin's desktop, with the company's mark, that opens the board in the browser; removing the program removes it | feature | S13 | agreed |
| APR-10 | A post whose time passed on several platforms (missed, approval passed, or failed) is given one new time for all of them at once on the board, and waits for approval again; one platform can still be given its own time | feature | S15 | agreed |
| APR-11 | An alert to the admin that Telegram did not take (the network down) is kept and sent once Telegram answers again, in order, saying when it happened; none is lost to a restart | feature | S21 | agreed |
| APR-12 | 30 minutes before a post's time, the admin gets one reminder on Telegram listing the posts still waiting for approval that are due then; none when all are decided (approval closes 1 minute before, APR-13) | feature | S21 | agreed |
| APR-13 | A post that waits for its time can be approved until 1 minute before it, not 30 (changes APR-03's 30 minutes); a new time can be any minute that leaves that minute, the first after now included; ADR-068 | change | S22 | agreed |
| APR-14 | An approval, rejection or swap through the Telegram bot records who pressed it: the person's Telegram name and @username as they were at the press, and the chat ID; the history shows the name beside "من تليجرام" | feature | S24 | agreed |
| APR-15 | A setting (`APPROVAL`, on by default) turns approval off for the posts: then every post is published at its time with no approval, and the admin gets each one on Telegram as it goes out with a button that deletes it; with it on, APR-03 stands; a post with a full AI image waits for approval either way; the replies have their own setting (ENG-02); ADR-073, ADR-075, ADR-077 | change | S25 | agreed |
| APR-16 | The history page links the screenshot of a failed or unknown target, and the board shows it, from the program's screenshots folder only | feature | S27 | agreed |
| APR-17 | The alerts the program sends at the same moment about the same post for the same reason (approval closed, missed, the day's limit) are one message per admin naming all its platforms, not one per platform | change | S29 | agreed |
| APR-18 | An archive post still waiting for approval 30 minutes after it was made gets one reminder on Telegram; it is still published as soon as it is approved (ADR-008) | feature | S29 | agreed |
| APR-19 | A post whose approval passed can be given a new time on the board or removed from it; an archive post with nothing out yet can be given a time after its own day, approval passed or not, and still goes out once approved; one going out after its day says the day's date instead of "النهارده" in its caption and image; ADR-098, ADR-099 | change | S31 | agreed |

## PUB · Publishing

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| PUB-01 | Approved posts go to the Telegram channel through the Bot API at the set times (10:00, 14:30, 20:00 by default), plus a 09:00 "مناقصات النهارده" message with 3 to 5 tenders | feature | S2 | agreed |
| PUB-02 | Approved posts go to the Facebook page through the Graph API, published by the program at their time, not scheduled inside Facebook (ADR-015) | feature | S2, S5 | agreed |
| PUB-03 | Approved posts go to the Instagram business account through the Graph API | feature | S2 | agreed |
| PUB-04 | Approved posts go to the LinkedIn company page through a saved browser profile the admin logged in once; a daily limit in the settings (2 to start, the day's post and the archive post: ADR-039) | feature | S1 | agreed |
| PUB-05 | Approved posts go to the WhatsApp channel through WhatsApp Web in the same way | feature | S1 | agreed |
| PUB-06 | API publishers retry twice with a wait when nothing was published, then mark the post failed and alert the admin; browser publishers do not retry and alert with a screenshot; a result that is not known is never retried by itself; a post is never published twice (ADR-016) | feature | S2, S5 | agreed |
| PUB-07 | When the machine was off, a post more than one hour past its time is not published late; it goes back to the board for a new time | feature | S1 | agreed |
| PUB-08 | How does Instagram get the image at a public URL: an unpublished Facebook photo (proposed) or an upload endpoint in both sites? Answer: an unpublished Facebook photo (ADR-006) | question | S1 | agreed |
| PUB-09 | Once LinkedIn grants the Community Management API, approved LinkedIn posts go out through it instead of the browser, behind the same publisher interface (ADR-041) | feature | S8 | agreed |
| PUB-10 | A browser publisher (LinkedIn, WhatsApp) whose page did not open, nothing typed in it, tries once more 5 minutes later; any later failure keeps PUB-06's rule (no retry, an alert); ADR-067 | change | S21 | agreed |
| PUB-11 | A board page, "متصفح البرنامج", opens the program's own browser profile in a window on the screen, on WhatsApp Web or the LinkedIn company page's admin page as the program sees it, while the program runs: for the admin to see a problem, scan the QR code or log in, with no command. A browser work in progress finishes first; the browser works asked meanwhile wait until the admin closes the window, the board closes it, or 15 minutes pass. Telegram, Facebook and Instagram go through their APIs and have no browser; ADR-091 | feature | S27 | agreed |

## EXT · Later

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| EXT-01 | Story design (1080×1920) and story publishing | feature | S2 | agreed |
| EXT-02 | A weekly report to the admin on Telegram: posts and clicks per platform and sector | feature | S2 | agreed |
| EXT-03 | Click tracking: `/s/{id}` records the platform a visitor came from, in both site systems | feature | S2 | agreed |
| EXT-04 | Educational posts from a fixed content library: tips on tenders and the subscription's benefits (a cost a day, never the price), one a week (S17) | feature | S2, S17 | agreed |
| EXT-05 | The archive post's link is a short, tracked link like the tenders' (`/s/…?s=<platform>`), in both site systems; deferred by the supervisor on 2026-12-01 | feature | S12 | agreed |
| EXT-06 | The sites answer the clicks recorded in `social_clicks` through the API (`GET /api/social/clicks`), the same in both systems; the weekly report (EXT-02) adds them | feature | S16 | agreed |
| EXT-07 | A clicks report on the board: for a range of days, the people's clicks on every tracked link (each tender post's short link and the archive link), per platform (the traffic source), per design (CNT-18) and per sector, from `GET /api/social/clicks` only | feature | S23 | agreed |

## ENG · Comments and messages

| ID | Requirement | Type | Source | Status |
|---|---|---|---|---|
| ENG-01 | Every few minutes the program reads the new comments on its own posts on Telegram (the channel's linked discussion group), Facebook and Instagram, and sorts each one: a question, thanks, negative or spam, or other | feature | S25 | agreed |
| ENG-02 | A question or thanks gets a reply under the comment, written by AI from the post's tender: numbers, dates and links only from the API (ADR-003), checked before it goes; a reply the checks do not pass is not published and goes to the admin on Telegram to answer; a setting of its own (`REPLY_APPROVAL`, on by default), apart from the posts' `APPROVAL`: on, a reply waits for a press on the bot; off, it goes at once and the admin gets it with a delete button; ADR-074, ADR-075 | feature | S25 | agreed |
| ENG-03 | A negative comment or spam is hidden (deleted where the platform cannot hide it, its text kept in the program), and the admin is told with its text | feature | S25 | agreed |
| ENG-04 | LinkedIn comments on the company page's posts are read, answered and hidden through the program's browser, with ENG-01 to ENG-03's rules and a small daily cap, until LinkedIn's API (PUB-09); ADR-076 | feature | S25 | agreed |
| ENG-05 | Messages to the Facebook page (Messenger) and the Instagram account get the same replies as comments (ENG-02's rules), within Meta's 24-hour window; a message the program cannot answer, or one that is negative, goes to the admin on Telegram | feature | S25 | agreed |
| ENG-06 | The board shows the comments and messages with the program's replies and what it hid, per post and per day; the admin can delete a reply or show a hidden comment again | feature | S25 | agreed |
| ENG-07 | A link to a tender's page on the company's own site never makes a comment or a message spam: a question that carries one is sorted by what it asks and is answered by ENG-02's and ENG-05's rules; links to other places can still make it spam | bug | S28 | agreed |
| ENG-08 | A message reply waiting for the admin shows until when Meta's 24-hour window lets it be sent, and the admin gets one reminder on Telegram 2 hours before that window closes while it still waits | feature | S29 | agreed |
| ENG-09 | LinkedIn's comments (ENG-04) are read once a Cairo day by default (a setting, 0 to 2, 0 for none), at random times from 10:00 to 22:00 picked each day, 3 hours apart; a restart reads nothing more; ADR-092 | change | S30 | agreed |
