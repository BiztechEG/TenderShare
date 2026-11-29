# Architecture overview

> Status: approved (ARC-01; the split into the engine and the tender idea in §2 and §3, ARC-03 and ADR-017). Rests on ADR-002 (stack and machine), ADR-003 (standalone program, one API contract), ADR-017 (engine and idea apart), ADR-009 (start, libraries), ADR-010 (local board), ADR-014 (backup), ADR-015 and ADR-016 (publishing); the content rules of ADR-005 to ADR-008. Where this file and [../specs/tendershare-plan.md](../specs/tendershare-plan.md) differ, the ADRs win: the program starts at logon by Task Scheduler, not as a Windows service (ADR-009), and the board listens on port 4300, not 4600 (`BOARD_PORT`, ENV-01).

## 1. Context

```
 tenderegypt.com (old Laravel6 now, new TenderEgypt after the cutover)
   │  GET /api/social/tenders   GET /api/social/archive      read only, Bearer secret
   ▼
 TenderShare, one Node process on the admin's Windows PC
   │                        ▲
   │ board on 127.0.0.1     │ Telegram approval bot (admin's chat IDs only)
   ▼                        │
 the admin ─────────────────┘
   │ approves
   ▼
 Telegram channel · Facebook page · Instagram   (official APIs)
 LinkedIn company page · WhatsApp channel       (Playwright, saved browser profile)
```

- **Who uses it:** one admin, on the machine it runs on (board) or from anywhere (Telegram bot). No other users, no sign-in: the board listens on `127.0.0.1` only (ADR-010), the bot answers only the chat IDs in the settings (APR-02).
- **What it reads:** only the two endpoints of [../specs/api-contract.md](../specs/api-contract.md), at `SITE_API_URL`. Tender and archive data come from nowhere else: no site database, no scraped page (ADR-003). The only other requests to the sites are the contract check opening a `public_url` and an archive link on each system to see that they land (SRC-03). The cutover changes that one setting.
- **What it writes to:** the five platforms, and only after the admin approved the post (APR-03). Nothing is ever written to either site.
- **Where it runs:** the admin's Windows PC, under the admin's account, started hidden at logon (ADR-002, ADR-009). It runs only while the PC is on and the admin is logged in.

## 2. Components

One Node process (`src/main.ts`) holds every part; they share one SQLite file. The parts fall in two groups kept apart (ADR-017):

- **The engine** (`src/engine/`) knows posts, approval and publishing, but not what a post is about. It could run another idea without a change.
- **The tender idea** (`src/tenders/`) knows the site, the tenders and how a tender post is written and drawn. It hands the engine ready posts.

`src/config.ts`, `src/log.ts`, `src/program.ts` and `src/main.ts` stay at `src/` and wire the two: `main` reads the settings, makes the logger and hands each part what it needs; `program` opens the database, runs its schema steps, then starts the scheduler and the board, and stops them in the reverse order once the running jobs finish. Nothing under `src/engine/` imports a local file outside it, not even the settings or the log; a test in `npm test` fails if one does. `src/tenders/` may import the engine. Each part is one folder, added by the card that builds it. Paths below written `<DATA_DIR>/…` are under the folder set by `DATA_DIR` (`data/` by default, ENV-01).

| Component | Folder | Responsibility | Requirements |
|---|---|---|---|
| Settings | `src/config.ts` | Reads `.env`, checks every value, stops the start with all problems listed | all |
| Log | `src/log.ts` | Daily log files in `<DATA_DIR>/logs/` | all |
| **Engine** | | | |
| Posts | `src/engine/posts/` | The post, its revisions, its items and its per-platform states (section 3); every state change goes through here, in one transaction, and is logged. Closes approvals at their deadline and approved targets more than an hour past their time (`expire`, at start and every minute, or a late `approve`; PUB-07), comparing moments so Cairo's clock changes count right, and tells the program of each expired target once (`onExpired`, for the alert); it is the only way to a publisher (`due`, then `claim` moves an approved target of the current revision to `publishing`). Tells the idea which of its items are already posted | APR-01, APR-03, PUB-06, PUB-07 |
| Scheduler | `src/engine/schedule/` | croner jobs at fixed Cairo times: the hourly backup check and the jobs the idea gives it (below); the one-minute tick that publishes what is due and expires what missed its approval or its time (ADR-009, PUB-07) | APR-03, PUB-01, PUB-07, ENV-04 |
| Board | `src/engine/board/` | Fastify on `127.0.0.1:4300`, server-rendered HTML and htmx: columns by state; edit caption, time, platforms; approve, reject, regenerate, swap; resolve `unknown` targets; record posts made after a restored copy (ADR-014); the kill switch (ADR-010) | APR-01, APR-04, PUB-06 |
| Approval bot | `src/engine/telegram/` | grammY bot: sends each prepared post, within a minute of it or of a new revision, to the admin's chats with approve, reject and swap buttons for its revision, and takes the buttons off older messages; a press goes through the same actions as the board (`src/engine/posts/actions.ts`); answers no other chat; alerts (failures, unknown results, expired and missed posts, backup errors, and the idea's own alerts such as a failed fetch) | APR-02, APR-03 |
| Publishers | `src/engine/publish/<platform>.ts` | One per platform, all behind the same small interface (publish one claimed target, return its link, or throw `NothingPublished` when nothing went out; ADR-032). `publisher.ts` runs them every minute and at start (`PUBLISH_JOB`): each due target whose platform has a publisher is claimed, sent once and settled at once (`posts.settle`); a platform with no publisher leaves its targets approved. Retries live in that run, not in each publisher (ADR-033): an API publisher's target refused is tried again after 1 and then 5 minutes, each time through `posts.retry` (kill switch checked; none past the post's end or the missed hour, RV30-02), then `failed`; a browser publisher (`browser: true`) is never retried. A publisher that works in steps asks the `StillGo` the run gives it right before the step that makes the post public (`posts.beforeRetry`, ADR-027); when the kill switch went on meanwhile it throws `KillSwitchOn` and the target is approved again (RV32-01). The job does not wait for a run; the program's stop cuts off a waiting retry (the target back to `approved`). Telegram Bot API to `TELEGRAM_CHANNEL` (`sendPhoto`, or a text message for a post with no image such as the digest); Facebook Graph API to `FACEBOOK_PAGE_ID`, one multipart upload to `/{page-id}/photos` as a published photo at the post's time (ADR-015, ADR-034); Instagram Graph API to `INSTAGRAM_ACCOUNT_ID` with the page token: Meta's limit asked, an unpublished Facebook photo's image URL (ADR-006), a container waited until ready, then `media_publish` (ADR-035); Facebook and Instagram share one Graph client (`graph.ts`); LinkedIn and WhatsApp by Playwright with the saved profile, through one shared `createBrowser` that opens it off the screen for one post at a time (`browser.ts`, ADR-040); LinkedIn from `LINKEDIN_PAGE_ID`'s admin composer by the English names in `LINKEDIN_UI` (ADR-042); WhatsApp to the channel named `WHATSAPP_CHANNEL` on WhatsApp Web by the English names in `WHATSAPP_UI`, published once the update shows as delivered (ADR-043). A browser failure throws `NothingPublished` before the step that publishes and `MayHavePublished` after it, each with a screenshot the run saves on the target and names in the alert. Retries per ADR-016 | PUB-01 to PUB-06 |
| Backup | `src/engine/db/backup.ts` | The daily copy of the database into `BACKUP_DIR` (`<DATA_DIR>/backups` when not set) and the `BACKUP_KEEP` (14) kept; each copy marks itself as one (ADR-014, ADR-028) | ENV-04, ENV-06 |
| **Tender idea** | | | |
| Site client | `src/tenders/site/` | Calls the two endpoints with the secret; retries, then alerts; checks each answer against the contract before it is used. The 07:00 fetch asks for the free tenders, then, while teasers are on, the paid ones and keeps their order (a failed or refused paid fetch is told, takes away the older order, and the teasers' places take free tenders). The day's fetch is done when both have ended; a stop between them fetches again at the next start | SRC-04, CNT-07 |
| Contract check | `src/tenders/site/compare.ts`, `contract-check.ts`; `npm run contract:check` | Asks the old and new system the same questions (free and paid tenders, archive days) and lists every field that differs, with ADR-011's two allowances; opens one tender link and each archive link on each; exit 1 on any difference. Settings `CHECK_LEGACY_URL`, `CHECK_NEW_URL`, their secrets, and `CHECK_<SYSTEM>_SITE_URL` where each system's pages are opened; passes only when everything was checked | SRC-03 |
| Selection | `src/tenders/content/` | Picks the day's free tenders, paid teasers and the 09:00 Telegram digest's 3 to 5 tenders by the rules, per platform. The digest (`src/tenders/day-posts.ts`) is made with the day's posts until 08:30: the free single posts' tenders first, then the next best; a text message with no image, no swap and no new image (ADR-032) | CNT-01, CNT-06, CNT-07, PUB-01 |
| Captions | `src/tenders/content/` | Fills the approved templates from API values only. A line whose value is missing is dropped, except the entity of a free tender: `null` gives the generic wording (ADR-005). Telegram and LinkedIn versions; the paid teaser (ADR-024) and archive templates are separate (ADR-007, ADR-008); a paid tender that came with a hidden field is refused, not posted. Builds each link: `public_url`, plus the platform once click tracking is live in both sites (EXT-03) | CNT-02, CNT-05, CNT-07, CNT-08, EXT-03 |
| Day posts | `src/tenders/day-posts.ts` | Once the day's fetch has succeeded (after the 07:00 fetch, at start, and every 15 minutes from 07:00 to 21:45 while a failure lasts; one alert a day), makes the day's posts once: the best tenders by the selection, every n-th post a paid tender's teaser (`PAID_EVERY`, ADR-024; a post with no tender of its kind left takes one of the other kind; the two kinds share one mix of sectors; it waits for the paid fetch to end), each with its captions, its feed image (saved in `<DATA_DIR>/images/<day>/`) and one target per platform, the n-th post of the day at that platform's n-th time (`POST_TIMES_<PLATFORM>`). A time whose approval has already closed is dropped, also one that closed while the images were made; a tender whose post cannot show its text is passed over and the list made again without it, so the sectors stay mixed. Prepare, swap and new image run one at a time. All of the day's posts and the mark that the day is done are saved in one transaction. Gives the board and the bot swap (the best tender left of the post's kind, never one another swap has just given; one swapped out never comes back) and new image (a new image from OpenAI, or else another image of the sector than the one shown, drawn from the same record as the captions). Each post's image is its own, from OpenAI (CNT-09, ADR-026), once the tender's text is known to fit; without a key, past the day's cap or after a failure it takes a library image and the board says why | CNT-10, CNT-07, CNT-09 |
| Archive post | `src/tenders/archive-post.ts` | From `ARCHIVE_FROM` to `ARCHIVE_UNTIL` (08:00 to 15:00), at :00 and :30 and at start, asks `GET /api/social/archive` for today until the archive exists. With at least `ARCHIVE_MIN_TENDERS` tenders (50) it makes one `archive` post on `ARCHIVE_PLATFORMS` (ADR-025): the list caption, the archive image (saved as `<DATA_DIR>/images/<day>/archive.png`), each target at the minute it was made, and the end of the day as its end; the bot is asked to send it at once. The post and the day's `archives` row are saved in one transaction, so a day gets one archive post at most; a day with too few tenders, or with no archive by the last check, gets its row too and no post. A site that does not answer is asked again at the next check; a refusal, a broken answer or a post that could not be made is told once a day, and the last check without a post tells the admin; so does the first check after the window when the program missed the last one. Swap and new image are refused for it | CNT-08 |
| Images | `src/tenders/render/` | HTML templates to PNG with Playwright (1080×1350), the Cairo font and the logo embedded; `npm run feed:samples` writes samples to `data/samples/`. The feed post (`templates/feed.html`): the title fitted to two lines and the sector image. A paid tender's teaser shows the "للمشتركين" lock badge and a locked card in place of the deposit, with no entity. Rotates the sector image library. Each post's own image (`generated-images.ts`, CNT-09, ADR-023, ADR-026): `POST /v1/images/generations` with `OPENAI_IMAGE_MODEL` (gpt-image-2) at `OPENAI_IMAGE_QUALITY` (medium), one 1536×1024 JPEG saved in `<DATA_DIR>/images/<day>/generated/`; the prompt is the title, category and sector with every number taken out (never the entity), then the library's style; at most `OPENAI_IMAGES_PER_DAY` (10) a Cairo day; a request has 2 minutes and one that timed out counts in the cap, and a failure leaves the API alone for 10; an image made for a post that was not saved is used by the tender's next post image; the key goes only in the Authorization header and is taken out of every message. The archive post (`templates/archive.html`, no generated image): the date, the count, the top 3 sectors with bars, and the site's strip; a long sector name is made smaller, then cut at a word with "…" | CNT-03, CNT-04, CNT-07, CNT-08, CNT-09 |

### How the idea and the engine work together

What the idea gives the engine, once at start:

- **Its jobs:** for tenders, the 07:00 fetch and prepare and the 08:00 to 15:00 archive checks (SRC-04, CNT-08). The engine's scheduler runs them.
- **A rule per post kind:** whether a post of that kind waits for its time or goes out as soon as it is approved, and for one that waits, how long before its time approval closes. For tenders (`src/tenders/kinds.ts`): `free`, `paid` and `digest` wait for their time and close 30 minutes before it (APR-03); `archive` goes out once approved (ADR-008). The engine applies the rule to every new time too, and refuses a post of a kind it was not given.
- **Regenerate and swap:** the engine calls the idea back when the admin asks for one on the board or the bot. The idea answers with the post's new content (and for a swap its new items), which the engine saves as a new revision. `program` makes them once the posts exist (`actions`), so the idea's code can use the program's database and posts.

What the idea gives the engine for each post: a **ready post**, with the kind, the caption per platform, the image file, the platform and time of each target, the items it is built on (an item is a kind and the idea's ID for it: for tenders, `tender` with the tender's ID, or `archive_day` with the date), and, when it has one, its **end**: a fixed time after which none of its targets is approved or published. For tenders, an archive post ends at the end of its archive day (ADR-008); the other kinds have none.

A target's approval deadline is the earlier of its kind's closing time before the target's time and the post's end; a post that goes out once approved closes at its end. The end is saved with the post and never moves: a new time past it is refused, so an archive post cannot be moved to the next day, and sending a failed or unknown target again is possible only before it.

What the engine gives the idea: creating a post, the list of its items already posted (for "never posted before", CNT-01), an alert on Telegram, and the logger `main` made.

The restore page (ADR-014) records each post with its items by the idea's IDs; for tenders, the admin types the tender ID.

Rules every component keeps:

- **Numbers and dates come only from the API** (ADR-003, the tender idea). Captions and images are filled from the stored API record of the tender; a test compares every number and date in the output with that record (phase 1 gate).
- **Nothing is published without approval** (APR-03, the engine):
  - An approval is for one revision of the post: its items, caption, image, and each target's platform and time. Any edit, regenerate, swap or new time makes a new revision and puts every `approved` target of the post back to `prepared`. The bot's buttons carry the revision they were sent with; a button of an older revision is refused and the admin is told.
  - Once any target of a post is `publishing` or `published`, its items, caption and image are fixed: edit, regenerate and swap are refused. Only a target not yet published can get a new time. Every publish attempt records in `events` the revision it sent, so a published target always belongs to the items of its post.
  - Approving checks, in the same transaction, that the target is `prepared`, the revision is the current one and the approval deadline has not passed (section 3). A late approval is refused.
  - At start, the expiry and missed checks run before the board and the bot accept any action.
  - Only the posts component moves a target to `approved`, and only on the admin's action from the board or the bot.
- **The kill switch stops everything at once** (APR-04, the engine): the board's switch (kept in `settings_state` over a restart), `KILL_SWITCH=on` in `.env`, which the board cannot lift (ADR-027), or a database that is a restored copy (it holds `backup_copy`), lifted only from the restore page (ADR-028, ENV-06); while any is on, `due()` gives nothing and no target moves to `publishing`, and the board shows a red bar saying so. Approval and editing go on. A publisher checks the switch again before every attempt and, with `beforeRetry()`, every retry (a browser publisher also right before the step that publishes, after its pauses); a retry waiting when the switch goes on is dropped and its target goes back to `approved`, since nothing was published (ADR-016). A target that already has its platform ID stays `publishing` for PUB-06 to settle, so it is never sent twice. A request already sent to a platform cannot be called back; its answer is recorded as usual. Nothing is ever scheduled on a platform, so there is nothing remote to cancel (ADR-015). When it goes off, an approved target it held less than an hour past its time goes out; one more than an hour past goes back to the board for a new time (PUB-07, ADR-027).
- **Never twice** (PUB-06, ADR-016, the engine): a target moves to `publishing` in one transaction that checks it is `approved`, has no external ID and the kill switch is off, and only that run calls the platform. The external ID is saved as soon as the platform answers. An unknown result is never retried by itself.
- **A daily limit per platform** (PUB-03, PUB-04, PUB-05, the engine, ADR-039): `DAILY_LIMIT_<PLATFORM>`, by default LinkedIn and WhatsApp 2, Instagram 10, none for Telegram and Facebook. A platform's count for a Cairo day is its targets planned that day that are `approved`, or that reached `publishing` whatever came of it (`published`, `failed`, `unknown`), every kind of post counted, with the posts recorded on the restore page. Approving a post with a target that would pass its platform's limit is refused as a whole (take the platform off or move it to another day). The transaction that moves a target to `publishing` counts again the targets that reached `publishing`; a target past the limit there is not published: it is `expired` with `LIMIT_NOTE`, the admin is alerted once, and it waits on the board for a new time like a missed post. A limit the day's posts, the digest and the archive do not fit under stops the start. How many posts the idea prepares a day (CNT-06, CNT-07) is the idea's own setting.
- **Caption limits** (FIX-01, the engine, ADR-044): each platform's limits are in `CAPTION_LIMITS` (`src/engine/caption-limits.ts`): Telegram 1024 with a photo and 4096 as text, Facebook 63,206, Instagram 2200 and 30 hashtags, LinkedIn 3000, WhatsApp 1024. The posts refuse a caption over them when a post is made, a caption is edited, a platform is added, on new content, when a target is sent again and on approval, with the length and the limit; each publisher refuses one before sending anything. The tender idea checks a tender's captions before its image: one over a limit is passed over and logged, and the digest drops tenders from its end until it fits.
- **Paid teasers cannot leak** (the tender idea). The program never receives a paid tender's entity, deposit, booklet or details (ADR-007); the teaser template has no place for them.

## 3. Data

Everything the program keeps lives in one SQLite file, `<DATA_DIR>/tendershare.db` (ADR-002, better-sqlite3 per ADR-009). The engine's tables are created by numbered schema steps in `src/engine/db/`, the idea's by its own in `src/tenders/db/`; the engine's run first, at start. The idea never writes the engine's tables: it goes through the posts component (ADR-017).

The engine's tables:

| Table | Holds |
|---|---|
| `posts` | One prepared post: its kind (named by the idea; for tenders `free`, `paid`, `digest`, `archive`), its end if it has one, current revision, caption per platform, image file |
| `post_items` | The items a post is built on: the item kind and the idea's ID for it. For tenders: one `tender` for `free` and `paid`, 3 to 5 for `digest`, one `archive_day` for `archive`. "Never posted before" (CNT-01) is answered from here: an item in any post, whatever came of it, is not offered again (APR-01) |
| `post_targets` | One row per post and platform: planned time, state, the revision it was approved at, who approved it and when, the platform's external ID, attempts, last error, screenshot path for browser publishers |
| `events` | Every state change and publish attempt with its time and source (board, bot, scheduler, restore): the publish log |
| `bot_messages` | The approval bot's message with buttons for one revision of a post, per admin chat, and when its buttons were taken off (APR-02) |
| `settings_state` | Values the admin changes while it runs and the engine's own marks: the kill switch, the day of the last successful backup (`last_backup`), and in a copy only, when it was made (`backup_copy`, ADR-028) |
| `schema_steps` | Each schema step run, by owner (`engine`, `tenders`), number and name. A database holding a step the program does not know, or a known step under another name, stops the start (ENV-05) |

The tender idea's tables:

| Table | Holds |
|---|---|
| `tenders` | Each tender as the API returned it (the JSON and the fields selection needs), with when it was fetched. Captions and images are built from this, never from a later fetch. A paid tender's `site_rank` is its place in the last paid fetch (the site's order, ADR-007); only those it returned are teased |
| `tender_fetches` | Each fetch: its Cairo day, free or paid, `since`, the outcome (`ok`, `failed`, `refused`, `stopped`), tries, how many tenders were stored and how many left out for their own problems (SRC-08, ADR-020), and the reason. The fetch at start looks here for today's successful one (SRC-04) |
| `archives` | One row per Cairo day once its archive is decided (CNT-08): `posted` (with the post), `too_few` or `missing`, the archive as the endpoint sent it, and the reason. A day with a row is not asked again |
| `generated_images` | Each image made by OpenAI (CNT-09): its Cairo day, the tender and the file; the day's rows are the count kept under `OPENAI_IMAGES_PER_DAY`; a request that timed out has a row with no file |
| `image_usage` | Which library image was used when, so an image does not repeat back to back (CNT-04); written once the post image is made |
| `prepared_days` | Each Cairo day whose posts were made, when, and how many: a day is prepared once (CNT-10) |
| `swapped_out` | Each tender the admin swapped out of a post, so no later selection takes it (CNT-10) |
| `rendered_images` | Each post image made: the tender record it was drawn from and the library image it shows, so a new image uses the same record as the captions and another library image (CNT-10); the generated image it shows, or why it shows a library image instead: `off`, `cap` or `failed` (CNT-09) |

States of a post on one platform (`post_targets.state`):

```
prepared ──approve (before the deadline, current revision)──► approved
   ▲  │                                                        │
   │  │ reject ──► rejected                                    │ its time comes (archive: at once)
   │  │                                                        ▼
   │  └─ deadline passes ──► expired (alert)               publishing ──► published (external ID saved)
   │                                                           │
   │                                                           ├─ nothing published (API publishers: after 2 retries) ──► failed (alert)
   │                                                           ├─ kill switch on before a retry ──► approved
   │                                                           ├─ browser publisher fails ──► failed (alert, screenshot)
   │                                                           └─ result unknown, or found here at start ──► unknown (alert)
   │
   ├── any edit, regenerate, swap or new time of an approved post (new revision)
   ├── expired, with a new time (new revision); a missed target is one (below)
   └── failed or unknown: the admin sends it again with a new time (new revision; the board asks first for an unknown one)
 unknown ── the admin checks the platform ──► published ("لقيته: اتنشر", link entered), or sent again as failed is
 failed, unknown ── "شيله" ──► rejected
 publishing at start (the program stopped while sending) ──► published if its link was saved, else unknown (alert)
```

- **Approval deadline:** the kind's closing time and the post's end, both given by the idea (section 2). For tenders, a scheduled post (`free`, `paid`, `digest`) must be approved 30 minutes before its time (APR-03). An archive post is published as soon as it is approved, and its deadline is the end of its day; an archive post not approved by then is dropped (ADR-008).
- **Held back by the daily limit** (ADR-039): an approved target whose platform already reached its limit that day when its time comes is `expired` with `LIMIT_NOTE` and the reason `limit`; it stays on the board like a missed one (below) until given a new time or taken off.
- **Missed** (PUB-07, ADR-030): an approved target of a kind that waits for its time, more than one hour past it (the PC was off, or the kill switch held it), is not published: `due` and `claim` refuse it, and `expire` (at start and every minute, whether the switch is on or not) moves it to `expired` with the reason `missed` and a note shown on the board, and tells the admin once. At exactly one hour it still goes out. It stays on the board, whatever day it closed, until the admin gives it a new time or takes it off with "شيله" (ADR-031). A new time is a new revision, so it is approved again before it goes out. An archive post is not affected (its end of day rules it). While a restored copy waits for its restore page, `expire` closes nothing (ADR-029), but `due` and `claim` still refuse it.
- **Failed and unknown** follow ADR-016: only the admin sends a failed or unknown target again. Its old time and deadline have passed, so sending again works like missed: the admin sets a new time, which is a new revision approved again before its new deadline. An archive post goes back to `prepared` and is published when approved again, only until the end of its day; after that it is dropped (ADR-008).

Files next to the database, all under `<DATA_DIR>/` (ignored by Git, or outside the project):

- `<DATA_DIR>/images/`: the rendered PNGs, one folder per day.
- `<DATA_DIR>/browser-profile/`: the Chromium profile logged in to LinkedIn and WhatsApp (`npm run browser:login -- linkedin|whatsapp`, with the program stopped).
- `<DATA_DIR>/screenshots/`: the page when a browser publisher failed, `<platform>-<target>-<time>.png` (ADR-042).
- `<DATA_DIR>/logs/`: daily logs.

In the repository (no client data, no secrets): the HTML templates (`templates/`), the sector image library (`assets/sectors/`, CNT-04), fonts and the logo.

Secrets (site API secret, Telegram bot token, Meta page token) live only in `.env` (CLAUDE.md). The browser profile is a secret too and never leaves `<DATA_DIR>`.

## 4. Hosting and operations

- **Install:** the admin's PC, Windows 11, Node 22.18 or later. A release tag is checked out, `npm ci`, `.env` filled from `.env.example`, Playwright's Chromium installed, then `scripts\task-install.ps1` (README). The board then answers on `http://127.0.0.1:4300`.
- **Start and restart:** the Task Scheduler task starts it hidden at logon, restarts it after a failure, and a 5-minute repeat brings it back if it was killed (ADR-009, ENV-01). Nothing runs while the admin is logged off; PUB-07 handles posts whose time passed meanwhile.
- **Update:** `scripts\task-remove.ps1` (it disables the task and stops the program), check out the new tag, `npm ci`, `scripts\task-install.ps1 -StartNow`. The schema steps run at start; a step never deletes data.
- **Watching it:** the board's `/health`; alerts on Telegram for a fetch that failed after its retries, a failed publish (with a screenshot for browser publishers), an unknown result, an expired or missed post, and a failed backup. Logs in `<DATA_DIR>/logs/`.
- **Cutover:** change `SITE_API_URL`, restart, run the contract check (SRC-03). Old posted links keep working only once the new site has FE-38 and the archive redirect (plan risks).
- **Backup** (ADR-014, ENV-04): at start and every hour, when no copy has succeeded yet that Cairo day, the program copies the database with SQLite's online backup into `BACKUP_DIR` as `tendershare-YYYY-MM-DD.db` and keeps the last 14 copies (`BACKUP_KEEP`). The copy is written under a temporary name and renamed once whole, and holds `backup_copy` and that day's `last_backup`, so a program started on it knows it runs from a copy and makes no second copy that day (ADR-028). Without `BACKUP_DIR` the copies go to `<DATA_DIR>/backups` and every start warns that they are on the same PC. A failed copy is logged each time, alerted once a day, and tried again the next hour. Every check also deletes the copies past the kept number and any part a stopped copy left; only a file with a copy's name that holds `backup_copy` counts as a copy, so a file put there by hand is never deleted, and a delete that fails is tried again at the next check (RV25-03 to RV25-05). The browser profile is not copied (a lost one means one new login).
- **Restore** (ADR-014, ADR-028, ENV-06): run `scripts\task-remove.ps1` and check no TenderShare `node` process is left; turn the kill switch setting on in `.env`; put the copy in place of `<DATA_DIR>/tendershare.db` (the old file and its `-wal` and `-shm` files renamed together, so no `-wal` of the old database is left beside the copy); `scripts\task-install.ps1 -StartNow`. The restored database holds `backup_copy`, so the kill switch is on by itself: the start log and the board's red bar say the program runs from a copy made at that time and link to the restore page (`/restore`). Tenders posted after the copy are unknown to the restored program, so the admin goes through every post on each platform since the copy's time. Until then the engine makes no post, swaps no item (the swap is refused before the idea picks) and closes nothing by itself, so the day's posts and the archive wait and every target of the copy stays as it was (ADR-029, RV27-01, RV27-02). On the restore page, a post of the copy not yet settled (`prepared`, `approved`, `publishing`, `failed` or `unknown`) found on its platform gets its link and becomes `published`; one the copy shows `publishing` with no platform ID that is not there goes back to `approved`. A post not in the copy is recorded with its platform, time, link and items (tender IDs, or the archive's day, as the idea reads them) as a post of kind `restored` with one `published` target, so its tenders count as posted (CNT-01), the day's archive counts as done, and nothing is ever sent for it; an item a listed post has on the same platform is refused there. After the restore, an item recorded there for a platform is never approved or swapped in on that platform again, so a copy's target revived with a new time cannot repeat it. Each record is one transaction and an event with source `restore`. "Done" (it asks first) deletes `backup_copy`; publishing comes back once the setting is off too, and the day-posts job's next run makes the day.

## 5. Open points

- **Meta photo URL lifetime:** whether an unpublished photo's URL lives long enough for Instagram is checked in PUB-03 (ADR-006).
