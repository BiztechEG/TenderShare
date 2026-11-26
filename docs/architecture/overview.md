# Architecture overview

> Status: draft for the supervisor's approval (ARC-01). Rests on ADR-002 (stack and machine), ADR-003 (standalone program, one API contract), ADR-009 (start, libraries), ADR-010 (local board), ADR-014 (backup), ADR-015 and ADR-016 (publishing); the content rules of ADR-005 to ADR-008. Where this file and [../specs/tendershare-plan.md](../specs/tendershare-plan.md) differ, the ADRs win: the program starts at logon by Task Scheduler, not as a Windows service (ADR-009), and the board listens on port 4300, not 4600 (`BOARD_PORT`, ENV-01).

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

One Node process (`src/main.ts`) holds every part; they share the settings, the log and the SQLite file. Each part is one folder under `src/`, added by the card that builds it. Paths below written `<DATA_DIR>/…` are under the folder set by `DATA_DIR` (`data/` by default, ENV-01).

| Component | Folder | Responsibility | Requirements |
|---|---|---|---|
| Settings | `src/config.ts` | Reads `.env`, checks every value, stops the start with all problems listed | all |
| Log | `src/log.ts` | Daily log files in `<DATA_DIR>/logs/` | all |
| Site client | `src/site/` | Calls the two endpoints with the secret; retries, then alerts; checks each answer against the contract before it is used | SRC-04 |
| Contract check | `src/site/` + a command | Asks the old and new system the same question and lists every field that differs; opens one `public_url` and one archive link on each | SRC-03 |
| Scheduler | `src/schedule/` | croner jobs at fixed Cairo times (07:00 fetch and prepare, 08:00 to 15:00 archive checks, the hourly backup check) and the one-minute tick that publishes what is due and expires what missed its approval (ADR-009) | SRC-04, CNT-08, PUB-01, PUB-07, APR-03, ENV-04 |
| Selection | `src/content/` | Picks the day's free tenders, paid teasers and the 09:00 Telegram digest's 3 to 5 tenders by the rules, per platform | CNT-01, CNT-06, CNT-07, PUB-01 |
| Captions | `src/content/` | Fills the approved templates from API values only. A line whose value is missing is dropped, except the entity of a free tender: `null` gives the generic wording (ADR-005). Telegram and LinkedIn versions; the paid teaser and archive templates are separate (ADR-007, ADR-008). Builds each link: `public_url`, plus the platform once click tracking is live in both sites (EXT-03) | CNT-02, CNT-05, CNT-07, CNT-08, EXT-03 |
| Images | `src/render/` | HTML template to PNG with Playwright (feed 1080×1350); rotates the sector image library | CNT-03, CNT-04, CNT-07 |
| Posts | `src/posts/` | The post, its revisions and its per-platform states (section 3); every state change goes through here, in one transaction, and is logged | APR-01, APR-03, PUB-06, PUB-07 |
| Board | `src/board/` | Fastify on `127.0.0.1:4300`, server-rendered HTML and htmx: columns by state; edit caption, time, platforms; approve, reject, regenerate, swap; resolve `unknown` targets; record posts made after a restored copy (ADR-014); the kill switch (ADR-010) | APR-01, APR-04, PUB-06 |
| Approval bot | `src/telegram/` | grammY bot: sends each prepared post with approve, reject and swap buttons for its revision; alerts (failures, unknown results, expired and missed posts, fetch and backup errors) | APR-02, APR-03 |
| Publishers | `src/publish/<platform>.ts` | One per platform, all behind the same small interface (publish one target, return its external ID). Telegram Bot API; Facebook Graph API, published at the post's time (ADR-015); Instagram Graph API with the image from an unpublished Facebook photo (ADR-006); LinkedIn and WhatsApp by Playwright with the saved profile. Retries per ADR-016 | PUB-01 to PUB-06 |

Rules every component keeps:

- **Numbers and dates come only from the API** (ADR-003). Captions and images are filled from the stored API record of the tender; a test compares every number and date in the output with that record (phase 1 gate).
- **Nothing is published without approval** (APR-03):
  - An approval is for one revision of the post: its tender or tenders, caption, image, and each target's platform and time. Any edit, regenerate, swap or new time makes a new revision and puts every `approved` target of the post back to `prepared`. The bot's buttons carry the revision they were sent with; a button of an older revision is refused and the admin is told.
  - Once any target of a post is `publishing` or `published`, its tenders, caption and image are fixed: edit, regenerate and swap are refused. Only a target not yet published can get a new time. Every publish attempt records in `events` the revision it sent, so a published target always belongs to the tenders of its post.
  - Approving checks, in the same transaction, that the target is `prepared`, the revision is the current one and the approval deadline has not passed (section 3). A late approval is refused.
  - At start, the expiry and missed checks run before the board and the bot accept any action.
  - Only the posts component moves a target to `approved`, and only on the admin's action from the board or the bot.
- **The kill switch stops everything at once** (APR-04): the board's switch or the setting in `.env`; while either is on, no target moves to `publishing`. A publisher checks the switch again before every attempt and every retry; a retry waiting when the switch goes on is dropped and its target goes back to `approved`, since nothing was published (ADR-016). A request already sent to a platform cannot be called back; its answer is recorded as usual. Nothing is ever scheduled on a platform, so there is nothing remote to cancel (ADR-015).
- **Never twice** (PUB-06, ADR-016): a target moves to `publishing` in one transaction that checks it is `approved`, has no external ID and the kill switch is off, and only that run calls the platform. The external ID is saved as soon as the platform answers. An unknown result is never retried by itself.
- **Paid teasers cannot leak.** The program never receives a paid tender's entity, deposit, booklet or details (ADR-007); the teaser template has no place for them.

## 3. Data

Everything the program keeps lives in one SQLite file, `<DATA_DIR>/tendershare.db` (ADR-002, better-sqlite3 per ADR-009). The tables are created by numbered schema steps in `src/db/`, run at start.

| Table | Holds |
|---|---|
| `tenders` | Each tender as the API returned it (the JSON and the fields selection needs), with when it was fetched. Captions and images are built from this, never from a later fetch |
| `archives` | Each day's archive answer and whether its post was made |
| `posts` | One prepared post: kind (`free`, `paid`, `digest`, `archive`), the archive day for an archive post, current revision, caption per platform, image file |
| `post_tenders` | The tenders of a post: one for `free` and `paid`, 3 to 5 for `digest`. "Never posted before" (CNT-01) is read from here and `post_targets` |
| `post_targets` | One row per post and platform: planned time, state, the revision it was approved at, who approved it and when, the platform's external ID, attempts, last error, screenshot path for browser publishers |
| `events` | Every state change and publish attempt with its time and source (board, bot, scheduler): the publish log |
| `image_usage` | Which library image was used when, so an image does not repeat back to back (CNT-04) |
| `settings_state` | Values the admin changes while it runs and the program's own marks: the kill switch, daily limits used, the last successful backup |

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
   ├── missed: approved, more than one hour past its time at start (alert); the admin sets a new time
   └── failed: the admin sends it again with a new time (new revision)
 unknown ── the admin checks the platform ──► published (link entered), or sent again as failed is
```

- **Approval deadline:** a scheduled post (`free`, `paid`, `digest`) must be approved 30 minutes before its time (APR-03). An archive post is published as soon as it is approved, and its deadline is the end of its day; an archive post not approved by then is dropped (ADR-008).
- **Missed** (PUB-07): an approved target more than one hour past its time when the program starts is not published; the admin is told and it waits on the board. A new time is a new revision, so it is approved again before it goes out.
- **Failed and unknown** follow ADR-016: only the admin sends a failed or unknown target again. Its old time and deadline have passed, so sending again works like missed: the admin sets a new time, which is a new revision approved again before its new deadline. An archive post goes back to `prepared` and is published when approved again, only until the end of its day; after that it is dropped (ADR-008).

Files next to the database, all under `<DATA_DIR>/` (ignored by Git, or outside the project):

- `<DATA_DIR>/images/`: the rendered PNGs, one folder per day.
- `<DATA_DIR>/browser-profile/`: the Chromium profile logged in to LinkedIn and WhatsApp.
- `<DATA_DIR>/logs/`: daily logs.

In the repository (no client data, no secrets): the HTML templates (`templates/`), the sector image library (`assets/sectors/`, CNT-04), fonts and the logo.

Secrets (site API secret, Telegram bot token, Meta page token) live only in `.env` (CLAUDE.md). The browser profile is a secret too and never leaves `<DATA_DIR>`.

## 4. Hosting and operations

- **Install:** the admin's PC, Windows 11, Node 22.18 or later. A release tag is checked out, `npm ci`, `.env` filled from `.env.example`, Playwright's Chromium installed, then `scripts\task-install.ps1` (README). The board then answers on `http://127.0.0.1:4300`.
- **Start and restart:** the Task Scheduler task starts it hidden at logon, restarts it after a failure, and a 5-minute repeat brings it back if it was killed (ADR-009, ENV-01). Nothing runs while the admin is logged off; PUB-07 handles posts whose time passed meanwhile.
- **Update:** `scripts\task-remove.ps1` (it disables the task and stops the program), check out the new tag, `npm ci`, `scripts\task-install.ps1 -StartNow`. The schema steps run at start; a step never deletes data.
- **Watching it:** the board's `/health`; alerts on Telegram for a fetch that failed after its retries, a failed publish (with a screenshot for browser publishers), an unknown result, an expired or missed post, and a failed backup. Logs in `<DATA_DIR>/logs/`.
- **Cutover:** change `SITE_API_URL`, restart, run the contract check (SRC-03). Old posted links keep working only once the new site has FE-38 and the archive redirect (plan risks).
- **Backup** (ADR-014, ENV-04): at start and every hour, when no copy has succeeded yet that Cairo day, the program copies the database with SQLite's online backup into `BACKUP_DIR` and keeps the last 14 copies. A failed copy alerts and is tried again the next hour. The browser profile is not copied (a lost one means one new login).
- **Restore** (ADR-014): run `scripts\task-remove.ps1` and check no TenderShare `node` process is left; turn the kill switch setting on in `.env`; put the copy in place of `<DATA_DIR>/tendershare.db` (and delete any `-wal` or `-shm` file next to it); `scripts\task-install.ps1 -StartNow`. Tenders posted after the copy are unknown to the restored program, so before turning the kill switch off the admin goes through every post on each platform since the copy's time (the board shows it) and records each one on the board's restore page with its link and its tender or tenders: it is saved as published, its tenders count as posted (CNT-01) and its target is never sent again. Targets the copy shows as `approved` or `publishing` that are not among them are rejected or given a new time.

## 5. Open points

- **Meta photo URL lifetime:** whether an unpublished photo's URL lives long enough for Instagram is checked in PUB-03 (ADR-006).
