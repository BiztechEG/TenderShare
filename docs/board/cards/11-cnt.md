---
id: CNT
title: Post content
order: 11
kind: requirements
description: Requirements from docs/requirements.md, CNT module. Selection, caption and design; rules from the original specification (S2).
---

## CNT-01 · Selecting the day's tenders
> status: done | priority: P0 | layer: core | size: M | phase: 3

- [x] Only tenders published in the last 48 hours, with a deadline at least 5 days away, never posted before
- [x] Sectors are mixed: no two posts of the same sector on one day when another is available, and a sector that has to repeat never comes twice in a row while another is left
- [x] Highest deposit first, then known entities (free posts; paid teasers take the site's order, CNT-07)
- [x] The counts per platform are settings (3 for Facebook and Instagram, 3 to 5 for Telegram)
- [x] On a day with fewer candidates than the count, fewer posts go out; the 48-hour window is never widened (CNT-06)
- [x] Tender types that are not an open call are skipped; a setting lists them (`استدراك`, `نتيجة`; confirmed by the supervisor on 2026-11-26)

Assumptions, to confirm with the supervisor:

- `published_on` is a date with no time, so "the last 48 hours" is: published today or on the two days before (the same `since` as SRC-04's fetch).
- Deposits are compared by amount, whatever the currency.
- The 09:00 digest lists the best tenders of the same day, so it can name the tenders of that day's single posts.
- LinkedIn and WhatsApp get 1 post a day to start (as PUB-04's limit); every count is a setting.
- Tenders with no sector count as one sector when sectors are mixed.

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] Found while building SRC-01: the old site's types include `استدراك` (amendment, 80 a month) and `نتيجة` (result, 23 a month), which are not calls for bids; the API returns `type` and selection skips them
- 2026-11-26 [note] The supervisor confirmed the skipped types: `استدراك` and `نتيجة` only
- 2026-11-26 [start] Branch `CNT-01-selection`. Selection is a pure function on tenders shaped like the API contract, tested on recorded answers, so it starts before SRC-04's fetch
- 2026-11-26 [done] `selectTenders` in `src/tenders/content/select.ts`: free tenders published today or the two days before, deadline at least 5 days away, not posted, type not skipped; ranked by deposit, known entity, newest; sectors mixed; each platform gets its count of the best posts and the digest its size; fewer posts on a short day. Settings `POSTS_PER_DAY_<PLATFORM>` (0 to 10), `TELEGRAM_DIGEST_SIZE` (3 to 5), `SKIPPED_TENDER_TYPES`. The tender shape of the contract in `src/tenders/site/tender.ts`, the platform list in `src/engine/platforms.ts`. Running it at 07:00 on fetched tenders and the posted IDs is SRC-04's and APR-01's. Files: `src/tenders/content/select.ts`, `src/tenders/site/tender.ts`, `src/engine/platforms.ts`, `src/config.ts`, `.env.example`, `test/select.test.ts`, `test/fixtures/tenders.ts`, `test/config.test.ts`. Test: `npm test` (`CNT-01` and `CNT-06` tests)
- 2026-11-26 [fix] RV9-01 to RV9-03 (batch 9): a repeated sector is never the one just picked while another is left; tests for currencies, a 0 deposit, full ties, a count above the digest size and every count 0
- 2026-11-26 [approved] The supervisor approved the selection; the assumptions above stay listed until they are confirmed or changed. Branch `CNT-01-selection` goes to `main` as a squash merge once its `checks` job is green
- 2026-11-26 [note] `depends: SRC-04` removed: the selection needs only the contract's tender shape (`src/tenders/site/tender.ts`), not the fetch; it is the 07:00 prepare step that will call it on the fetched tenders

## CNT-02 · Caption from the approved template
> status: done | priority: P0 | layer: core | size: S | phase: 3 | depends: CNT-01

The template is in the original specification, section 5, and does not change without the supervisor's approval.

- [x] A line whose value is `null` is dropped; "غير محدد" never appears
- [x] The "who is it for" line and hashtags come from a fixed map per sector
- [x] A Telegram version with the same content, without hashtags
- [x] The entity line follows `ENTITY_NAME_MODE` (`real` by default, `generic` = "جهة كبيرة"); a `null` entity uses the generic wording (ADR-005)
- [x] A test proves every number and date in the caption equals the API value

Assumptions, waiting for the supervisor:
- The wording of the sector map (`src/tenders/content/sectors.ts`, 39 sectors) is a draft for approval
- The sector is written as the site names it (for example "اجهزة حاساب و برمجيات"), spelling included
- The "short link" is the API's `public_url` (`/s/{id}`), the same on Telegram
- Amounts with Western digits and thousands commas, then the API's currency; the deadline as "الخميس 10 ديسمبر 2026"
- The caption with hashtags goes to Facebook, Instagram, LinkedIn and WhatsApp; only Telegram drops them

#### Log
- 2026-11-23 [created]
- 2026-11-26 [start] Branch `CNT-02-caption`, on top of `CNT-01-selection` (not merged yet). The template is section 5 of the publishing specification (source S2). The sector names for the map were read from the live database with the read-only user: 39 sectors
- 2026-11-26 [done] `buildCaption(tender, entityNameMode)` in `src/tenders/content/caption.ts` writes the template's lines in order and drops a line, or its part, when the API has no value; empty or "غير محدد" counts as no value. `src/tenders/content/sectors.ts` holds the "who is it for" line and hashtag of the 39 live sectors. The result has `feed` and `telegram` (no hashtag line). Test: `npm test`, `test/caption.test.ts` (23 tests, `CNT-02` and `CNT-05`), including every number and date against the API values and the weekday and month names against `Intl` for Egyptian Arabic
- 2026-11-26 [fix] RV10-01: amounts are written exactly as the API sends them, never rounded
- 2026-11-26 [fix] RV10-03: the number test compares every number in order, Arabic-Indic digits included
- 2026-11-26 [decision] ADR-018: with no type the opening sentence says "طارحة عملية لـ…" (RV10-02, the supervisor)
- 2026-11-26 [approved] The supervisor merged pull request #8; the sector map wording and the listed assumptions still wait for confirmation

## CNT-03 · Feed design rendered from HTML
> status: done | priority: P0 | layer: core, ui | size: M | phase: 3 | depends: CNT-02, CNT-04

- [ ] 1080×1350 PNG in the approved style: logo, type badge, title, sub-line, sector image, three cards (city, deadline, deposit or booklet), navy strip with site and WhatsApp (built, with the company logo; waits for the sector images of CNT-04 and the supervisor's look at the samples)
- [x] Colors `#F55601` (the logo's, ADR-022) and `#1F2A44`, light beige background, local Cairo or Tajawal font
- [x] A long title shrinks to fit at most two lines
- [x] A test proves every number and date in the image text equals the API value

Assumptions (to confirm): until the logo file is given (`assets/brand/logo.svg` or `.png`) the post shows the name "مناقصات مصر" as text; a missing city, or a missing deposit and booklet price, drops its card; the deadline card shows the weekday in its label; a title, sub-line or type too long is cut between whole words and ends with "…" (the caption has it whole); a post whose text cannot be shown whole is not made.

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start]
- 2026-11-27 [note] The supervisor allowed starting before CNT-04 with a temporary image: a navy placeholder until the sector images are approved
- 2026-11-27 [done] `templates/feed.html` (the design, Cairo font embedded) filled by `src/tenders/render/feed.ts` (`feedText`, `feedHtml`, `createRenderer`: one Chromium for many posts, the title fitted to two lines and a card's value shrunk then wrapped, never cut). `npm run feed:samples` writes three samples to `data/samples/`. Test: `npm test` (`test/feed.test.ts`, CNT-03), then `npm run feed:samples` and open the PNGs
- 2026-11-27 [fix] RV14-01 to RV14-06: one-pass slot filling; text cut only between whole words; a post whose text cannot be shown whole is refused with `RenderError`; an unknown currency left out (review batch 14)
- 2026-11-27 [note] The supervisor merged pull request #12; the card stays in review for the logo, the CNT-04 images and the supervisor's look at the samples
- 2026-11-27 [progress] Branch `CNT-03-logo`: the company logo from the supervisor's file (`New_tender_logo.png`, a transparent PNG), its empty margins cut and scaled to 252 px high (three times the 84 px it is shown at), is `assets/brand/logo.png`, which the post shows in place of the wordmark. Test: `npm run feed:samples`, then look at `data/samples/`
- 2026-11-27 [decision] ADR-022: the design's orange is the logo's `#F55601` (was `#E8792B`), so the post shows one orange
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-04 · Sector image library
> status: done | priority: P1 | layer: core | size: S | phase: 3 | depends: ENV-01

- [x] 3 to 5 images per main sector, generated once with AI and kept in the project (`assets/sectors/<main sector>/`)
- [x] The site's 39 sectors are grouped into 13 main sectors, plus `general` for a tender with no sector or an unknown one; the supervisor approved the grouping
- [x] The program rotates them so an image does not repeat back to back: of the sector's images, one never used yet, else the one used longest ago; each use is recorded in `image_usage`
- [x] `npm run images:check` lists what the library still lacks; a file that is not a usable image is left out and named; the start logs a warning while the library is not complete
- [x] The supervisor approved the images

The supervisor made the images once with an AI image tool from the prompts in `assets/sectors/README.md`: landscape 1536×1024, at most 1 MB each.

#### Log
- 2026-11-23 [created]
- 2026-11-27 [start] Branch `CNT-04-sector-images`. The reference spec allows stock or AI images, 3 to 5 per main sector; the code, the grouping and the prompts are done here, the images come from the supervisor
- 2026-11-27 [note] The supervisor approved the 13 main sectors (`IMAGE_GROUPS`). The card waits for the images; SRC-08 goes meanwhile
- 2026-11-27 [decision] ADR-023: each day's post image comes from OpenAI's image API (CNT-09); this library stays, made once by the supervisor from its prompts, as the fallback
- 2026-11-27 [progress] The supervisor's 60 images (`E:Advs WorksTenderEgyptTenderEgypt_Sector_Photos`) copied as they are into `assets/sectors/`: 14 folders, 4 or 5 each, all 1536×1024 JPEG, the largest 880 KB; `npm run images:check` says the library is complete. `npm run feed:samples` now shows each sample with its main sector's first image (the samples use the site's real sector names). Waits for the supervisor's look at the samples
- 2026-11-27 [note] The supervisor approved the images after looking at the samples
- 2026-11-27 [fix] Review batch 17: reading the library never throws, a folder or file it cannot read is named (RV17-01); an image cut short is left out (RV17-02, start and end checked, pixels not decoded); the start's warning tested through `libraryWarning()` (RV17-03)
- 2026-11-27 [done] `src/tenders/render/sector-images.ts`: the 39 sectors in 13 main sectors plus `general` (`IMAGE_GROUPS`), the library reader and its checks, `pickSectorImage` (never used first, else the one used longest ago, each use in `image_usage`, tenders schema step 3). `npm run images:check` (`check-images.ts`); `main` warns at start while the library is not complete. `assets/sectors/`: the supervisor's 60 images and the prompts README. `npm run feed:samples` shows each sample with its sector's image. Test: `npm test` (`test/sector-images.test.ts`, CNT-04), `npm run images:check` (says complete), `npm run feed:samples` and open `data/samples/`. The daily post takes its image when CNT-10 prepares posts
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-05 · Question: name the entity or not
> status: done | priority: P1 | layer: docs | size: S | phase: 3

The original specification leaves it to the management: the real name of the issuing entity, or "جهة كبيرة".

- [x] The supervisor's answer recorded as an ADR and as a setting in CNT-02 (ADR-005)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [decision] A setting, real name by default (ADR-005); criterion added to CNT-02

## CNT-06 · Question: a day with too few free tenders
> status: done | priority: P1 | layer: docs | size: S | phase: 3

Measured on 2026-11-24 with the read-only user on the live database (old schema), 2026-10-10 to 2026-11-24, active free tenders whose deadline is at least 7 days after their add date:

- Sunday to Thursday: usually 8 to 24 a day. Friday and Saturday: 2 to 7.
- Over two days (the 48-hour window) the smallest pool was 7 (2026-11-13 and 14). The most a day needs is 5 (Telegram), so a short day is rare.
- Sectors over 30 days: facilities management 3.3 a day, auctions 2.0, construction 1.2, transport 0.8, the other 33 sectors under 0.6 each.

Recommendation: post fewer on a short day; never reach back past 48 hours.

- [x] Daily volume of free tenders measured
- [x] The supervisor chose: post fewer, or reach back to older tenders; recorded in CNT-01's rules

#### Log
- 2026-11-23 [created]
- 2026-11-24 [progress] Volume measured with the read-only user (numbers above); waits on the supervisor's choice
- 2026-11-24 [decision] Post fewer on a short day; rule added to CNT-01. The supervisor also raised a paid-tender teaser post; under discussion, not recorded yet
- 2026-11-24 [note] The paid-teaser idea was agreed and recorded as CNT-07 (ADR-007); it also widens the pool on short days

## CNT-07 · Paid-tender teasers
> status: done | priority: P1 | layer: core, ui | size: M | phase: 3 | depends: CNT-01, CNT-02, CNT-03, SRC-01

Decided with the supervisor on 2026-11-24 (ADR-007). The goal is more paid subscribers: the post shows that the tender exists and the reader subscribes to see the rest.

- [x] The program asks the site for paid tenders with `access=paid` and takes them in the site's order (highest deposit first); the same rules as CNT-01 apply (last 48 hours, deadline at least 5 days away, never posted, mixed sectors)
- [x] The share of paid posts per platform per day is a setting; it starts at 1 out of every 3
- [x] A teaser caption shows only the title, type, sector, city, deadline and link, and ends with a call to subscribe to see the entity, deposit and booklet
- [x] A teaser design: the CNT-03 template with a "للمشتركين" lock badge, the city and deadline cards, and a locked card in place of the deposit
- [x] A test proves a teaser's caption and image contain no entity, deposit, booklet or details, and the program refuses a paid item whose hidden fields are not `null`
- [x] Teasers go through the same board and approval (APR-03) and are marked as paid on the board

Assumption: the Telegram 09:00 "مناقصات النهارده" message stays free tenders only.

#### Log
- 2026-11-24 [created]
- 2026-11-27 [start] Branch `CNT-07-paid-teasers` from main, after CNT-10 (the day's posts) was merged
- 2026-11-27 [decision] ADR-024: every third post of the day is a teaser (`PAID_EVERY`, the 20:00 post with the default times; LinkedIn and WhatsApp stay free), a free or paid post missing takes the other kind, swap keeps the kind, and the teaser caption speaks of an opportunity
- 2026-11-27 [done] Paid teasers. `PAID_EVERY` (`src/config.ts`, `.env.example`, default 3). The 07:00 fetch asks for `access=paid` after the free tenders and keeps the site's order in `tenders.site_rank` (tenders schema step 5, `src/tenders/site/daily-fetch.ts`); a failed paid fetch is told and the day goes on. `selectTenders` takes paid tenders in the order given (`access: 'paid'`). `src/tenders/day-posts.ts`: every n-th post is a teaser of kind `paid`, a post with no tender of its kind takes the other kind, swap keeps the kind, describe marks a teaser `🔒 مدفوعة` on the board and in the bot. `buildCaption` writes the teaser template (ADR-024) and `feedText` the teaser design (`templates/feed.html`: the lock badge and the locked card); both refuse a paid tender that came with a hidden field (`HiddenFieldsError`), which the day passes over and logs. Test: `npm test` (CNT-07 in `test/day-posts.test.ts`, `caption.test.ts`, `feed.test.ts`, `select.test.ts`, `daily-fetch.test.ts`, `config.test.ts`); `npm run feed:samples` and open `data/samples/feed-paid-teaser.png`; live: after 07:00 the board shows the 20:00 post marked `🔒 مدفوعة`
- 2026-11-27 [fix] Review batch 21 (`docs/reviews/triage.md`): a paid fetch that does not succeed takes away the older order, so the teasers take free tenders (RV21-01); the day's posts wait for the paid fetch to end and a stop between the two fetches again at start (`fetchDone`, RV21-02); free and paid posts share one mix of sectors (`after` in `selectTenders`, RV21-03)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-08 · Daily archive post
> status: done | priority: P1 | layer: core, ui | size: M | phase: 3 | depends: SRC-05, APR-02, CNT-03

Decided with the supervisor on 2026-11-24 (ADR-008). Measured: the old site's archive appears between about 08:00 and 13:30; 109 to 650 tenders on working days, as few as 13 on a weekend day.

- [x] From 08:00 to 15:00 (settings) the program asks `GET /api/social/archive?date=<today>` every 30 minutes until the archive exists
- [x] A fixed HTML template (no generated image) rendered to PNG: the date, the number of tenders, the top 3 sectors with their counts, and the site's strip; a caption from a fixed template with the archive link
- [x] Every number and the date come from the endpoint; a test proves it
- [x] The post goes for approval on Telegram at once and to the board; once approved it is due at once on the chosen platforms (published by the phase 4 publishers, PUB-01 first); not approved by the end of the day, it is dropped
- [x] Below a minimum count (a setting, 50 to start) no post is made that day
- [x] A day's archive is posted at most once

#### Log
- 2026-11-24 [created]
- 2026-11-27 [start] Branch `CNT-08-archive-post` from main, after CNT-07 was merged
- 2026-11-27 [decision] ADR-025: the archive post goes to every platform by default (`ARCHIVE_PLATFORMS`), with the list caption (date, count, the top 3 sectors, the archive link)
- 2026-11-27 [done] `src/tenders/archive-post.ts`: from `ARCHIVE_FROM` to `ARCHIVE_UNTIL`, at :00 and :30 and at start, asks the archive endpoint for today; at least `ARCHIVE_MIN_TENDERS` tenders make one `archive` post on `ARCHIVE_PLATFORMS` (list caption `buildArchiveCaption`, image `templates/archive.html` via `src/tenders/render/archive.ts`, targets at the current minute, end `<day>T23:59`), offered to the bot at once; the post and the day's `archives` row (tenders step 6) in one transaction, so one a day; too few tenders or no archive by the last check give a row and no post (the last one alerts); a refusal, a broken answer or a failed render alerted once a day and tried again. Swap and new image refused for it (`actionsByKind` in `main`). Settings `ARCHIVE_*` (`src/config.ts`, `.env.example`). The feed renderer's slot filling shared (`fillTemplate`, `brandSlots`). Test: `npm test` (`test/archive-post.test.ts`, `test/config.test.ts` CNT-08); live: `npm start` between 08:00 and 15:00 with the site API reachable and today's archive on the site, then the bot sends the archive post and the board shows it
- 2026-11-27 [note] The board and the bot still show "swap" and "new image" on an archive post (the engine's buttons are per program, not per kind); pressing them says the archive post cannot be changed
- 2026-11-28 [fix] Review batch 22 (`docs/reviews/triage.md`, review agent): a check after the window with the day undecided writes `missing` and alerts once (RV22-01, RV22-02); a one-word sector name too long is cut letter by letter (RV22-03); the image of a post that could not be saved is deleted, more tests (RV22-04); the last "no archive" alert points at the endpoint and `SITE_API_URL` (RV22-05); `ARCHIVE_MIN_TENDERS` from 1 (RV22-06)
- 2026-11-28 [decision] ADR-029: on a restored copy the archive check waits for the restore page, and a day's archive recorded there counts as done (ENV-06)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-09 · Daily post image from OpenAI's image API
> status: done | priority: P1 | layer: core | size: M | phase: 3 | depends: CNT-03, CNT-04

Asked by the supervisor on 2026-11-27 (ADR-023): the sector library (CNT-04) is made once by the supervisor from its prompts; the image of each day's post comes from the API.

- [x] For each tender chosen for the day, the program asks OpenAI's image API for one landscape image from a prompt built from the tender's title, category and sector and the fixed style of `assets/sectors/README.md`; the prompt carries no number or date (digits are taken out of the title) and not the entity field
- [x] The key, the model and a daily cap on images are settings (`src/config.ts`, `.env.example`, tests); the key lives only in `.env`
- [x] When the API fails, times out, is not set or the day's cap is reached, the post takes a sector library image instead and the board says so; a post never waits on the API
- [x] The image is saved in the data folder with the post and shown on the board for approval with the rest of the post; "regenerate the image" (APR-01) asks again
- [x] Tests with a fake API cover the prompt, the fallback, the cap and that the key never reaches a log

Confirmed by the supervisor on 2026-11-27: the same image serves every platform of that tender; the daily cap starts at 10; the image is made when the day's posts are prepared, after the 07:00 fetch.

#### Log
- 2026-11-27 [created] The supervisor asked for the daily post images to come from an image API, OpenAI's, while the sector library stays made by hand from its prompts
- 2026-11-27 [decision] ADR-023: OpenAI's image API makes each day's post image; the sector library is the fallback
- 2026-11-27 [note] The supervisor confirmed the three assumptions
- 2026-11-28 [start] Branch `CNT-09-ai-post-image` from main, after CNT-08 was merged
- 2026-11-28 [decision] ADR-026: `gpt-image-2` at `medium` quality (settings), the cap counts every image of the day, a failure pauses the API for 10 minutes, and the board names a library fallback and its reason
- 2026-11-28 [done] Each day's post gets its own image from OpenAI (`gpt-image-2`, medium, 1536×1024 JPEG): the prompt is the title, category and sector with every number taken out, never the entity, then the library's style; it is asked only once the tender's text fits; at most `OPENAI_IMAGES_PER_DAY` (10) a Cairo day, a 2-minute limit per request and a 10-minute pause after a failure; otherwise a library image, and the board and the bot name the reason; "new image" asks OpenAI again. Files: `src/tenders/render/generated-images.ts` (new), `src/tenders/day-posts.ts`, `src/tenders/db/steps.ts` (step 7: `generated_images`, `rendered_images.generated_image` and `fallback`), `src/config.ts`, `.env.example`, `src/main.ts`, ADR-026, `docs/architecture/overview.md`; tests `test/generated-images.test.ts` (new), `test/day-posts.test.ts`, `test/config.test.ts`. Test: `npm test`; live: put `OPENAI_API_KEY` in `.env`, `npm start`, and after the day's posts are made the board shows each post with its own image (the start log names the model, quality and cap)
- 2026-11-28 [fix] Review batch 23: an image paid for and not shown is used by the tender's next post image (RV23-01, RV23-02); a timed-out request counts in the cap (RV23-04); the "off" note fits a cap of 0 too (RV23-03); the prompt never quotes the Arabic (RV23-06); RV23-05 rejected
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-10 · Prepare the day's posts after the fetch
> status: done | priority: P0 | layer: core | size: M | phase: 3 | depends: APR-01, SRC-04, CNT-01, CNT-02, CNT-03

Found while starting APR-01: no card turned the morning's fetch into posts, which phase 3's goal needs (`docs/plan.md`). It goes on APR-01's branch, once the posts component exists.

- [x] After the day's successful fetch (SRC-04), the selection (CNT-01) picks the day's tenders; each gets its captions (CNT-02) and its feed image (CNT-03), saved under `<DATA_DIR>/images/<day>/`, and goes to the engine as a ready post with one target per chosen platform at that platform's time for its place in the day
- [x] Each platform's post times are a setting (Facebook, Instagram and Telegram 10:00, 14:30, 20:00 by default, PUB-01); a time already past when the day is prepared is not used
- [x] A day is prepared once: a restart, or a second fetch the same day, makes no second set of posts; "never posted before" comes from the engine's items (CNT-01)
- [x] Swap on the board (APR-01) gives the post the next candidate of the day not yet in a post, with its captions and image as a new revision; none left, the board says so
- [x] Tests: a fetched day becomes its posts with the right targets and times; preparing twice makes nothing more; swap; every number and date in the captions and the image comes from the stored tender (ADR-003)

Confirmed by the supervisor on 2026-11-27: LinkedIn's and WhatsApp's one post a day (PUB-04, PUB-05) is the day's first post, at 10:00; a time whose approval has closed is dropped; "new image" takes the sector's next library image (CNT-04) until CNT-09.

#### Log
- 2026-11-27 [created] Found while starting APR-01: nothing prepared the day's posts from the morning fetch
- 2026-11-27 [start] Branch `CNT-10-day-posts`, made from `APR-02-telegram-bot` (the bot's swap button uses the same actions)
- 2026-11-27 [note] The supervisor confirmed: LinkedIn's and WhatsApp's one post is the day's first, at 10:00 (a setting); a time whose approval has already closed when the day is prepared is dropped, not moved; "new image" takes the next image of the sector's library (CNT-04) until CNT-09 brings the API's images
- 2026-11-27 [done] `src/tenders/day-posts.ts`: `prepare()` makes the day's free posts once its fetch is ok (selection, captions, image rendered into `<DATA_DIR>/images/<day>/`, a target per platform at its n-th time; a time whose approval closed is dropped, a tender whose text does not fit is passed over; all posts and the `prepared_days` row in one transaction); swap (the best tender left, captions for the post's platforms, new image; the one swapped out kept in `swapped_out`), new image (the sector's next library image, none when it has only the one shown), describe. Tenders schema step 4. Settings `POST_TIMES_<PLATFORM>` (`src/config.ts`, `.env.example`). `program` takes an `actions` factory made with the posts; `main` prepares after an ok fetch and at start, and alerts a failure. Test: `npm test` (`test/day-posts.test.ts`, `test/config.test.ts` CNT-10, `test/program.test.ts` CNT-10); live: `npm start` after 07:00 with the site API reachable, then the board shows the day's posts and the bot sends them
- 2026-11-27 [fix] Review batch 20 (`docs/reviews/triage.md`): prepare, swap and new image one at a time, a swap's tender kept out of other swaps (RV20-01); a time that closed while the images were made dropped, not the whole day, and the `day-posts` job every 15 minutes while a failure lasts (RV20-02); `rendered_images` (tenders step 4): a new image drawn from the captions' record and never the image shown (RV20-03, RV20-04); an image's use written once its PNG is made (RV20-05); the list made again without a tender passed over (RV20-06); more tests (RV20-07)
- 2026-11-27 [decision] ADR-024 (on CNT-07's branch): every third post of the day is a paid teaser, a post with no tender of its kind left takes the other kind, and swap keeps the kind
- 2026-11-28 [decision] ADR-029: on a restored copy the day's posts wait for the restore page; the job's next run after it makes the day (ENV-06)
- 2026-12-01 [approved] The supervisor approved it as done, after phase 4's live test on all five platforms

## CNT-11 · A call to follow the other platforms in every caption
> status: done | priority: P2 | layer: core | size: S | phase: 4 | depends: CNT-02, CNT-07, CNT-08

The supervisor's request on 2026-12-01 (S11): every caption on each platform asks the reader to follow the others.

- [x] Every caption ends with a line "تابعنا كمان على: …" naming the other platforms with their public links, not the platform it is posted on
- [x] On Instagram, where a caption's links do not open, the line names the accounts instead of links
- [x] Every kind of post: free tenders, paid teasers, the archive post and the day's digest
- [x] The links and account names are settings in `.env` (in `.env.example` and its test); a platform with none set is left out of the line
- [x] The line counts in each platform's caption limits (FIX-01)
- [x] Tests for each platform's line, a platform left out, and the limits

Assumption: the line's wording is "تابعنا كمان على:" followed by each platform's name and link; shown to the supervisor on a sample before the merge.

#### Log
- 2026-12-01 [created] The supervisor's request while redesigning the board live (S11): a "follow us" line with links, on every kind of post
- 2026-12-02 [start] Branch `CNT-11-follow-line`
- 2026-12-02 [decision] ADR-050: one line "تابعنا كمان على: <platform> <link> | …" after the WhatsApp line, so before the hashtags rather than at the very end; Instagram shows the names, or the link without https:// when no name is set
- 2026-12-02 [done] `followLine` in `src/tenders/content/caption.ts` builds each platform's line; `buildCaption` (free and paid), `buildArchiveCaption` and `buildDigestCaption` take it; `day-posts.ts` and `archive-post.ts` pass each platform's own, so the caption limits check it with the rest. Settings `FOLLOW_<PLATFORM>` and `FOLLOW_NAME_<PLATFORM>` in `src/config.ts` and `.env.example` (Telegram's filled, the others empty until the supervisor gives them). Tests: `test/caption.test.ts`, `test/config.test.ts`, `test/day-posts.test.ts`, `test/archive-post.test.ts` (CNT-11). To test: set the `FOLLOW_*` values in `.env`, restart, and read the captions of the next day's posts on the board: each platform names the others, Instagram's with the names
- 2026-12-02 [note] The supervisor approved the line's form and place on the sample (ADR-050 accepted); the real links for Facebook, Instagram, LinkedIn and WhatsApp go in their `.env` when they are ready
- 2026-12-02 [fix] RV56-02: an address setting must spell out http:// or https:// and hold no space (`https:host` was mended by URL and passed); RV56-03: tests for the line shrinking the digest and stopping an archive post; RV56-01 rejected (the admin's edit is theirs)
- 2026-12-02 [approved] The supervisor approved the line on the sample and merged pull request #52; the real links for Facebook, Instagram, LinkedIn and WhatsApp still go in their `.env`
- 2026-12-06 [note] The follow links set in the live `.env` and the program restarted (20:59): Facebook `facebook.com/Tender.Egypt` and Instagram `@tender.egypt` (names read from the Graph API), LinkedIn by the page's number (no short link known, no name), WhatsApp left empty until the channel is announced; every platform's line checked from the loaded settings. Captions made from then on carry it

## CNT-12 · The program follows the site's corrected sector names
> status: done | priority: P1 | layer: core | size: S | phase: 4 | depends: CNT-02, CNT-04

A review of the first day's posts (S12) found misspelled sector names from the site ("اجهزة حاساب و برمجيات", "وسائل النقل و انتقال") in the image, the caption and the archive post. The supervisor corrected the names in the site's database (ADR-048); the program must follow them with no gap.

- [x] The sector wording (CNT-02), the sector images (CNT-04) and the contract check's ADR-011 sectors are keyed by the corrected names, read from the live database after the change
- [x] A tender with a former name (fetched before the change, or from a system not corrected yet) gets the same sector wording and images; small spelling differences are ignored
- [x] `npm run contract:check` fails on a sector known under neither name
- [x] A test per rule: a tender with a former name and one with the corrected name get the same "who is it for" line, hashtag and sector image (CNT-12)
- [x] Moved to PM-03: `npm run contract:check` shows the same names on both systems once the new system is corrected too

#### Log
- 2026-12-01 [created] From the review of the first day's posts (S12); the supervisor chose to correct the names in the databases themselves and asked for the list of corrections
- 2026-12-01 [start] Branch `CNT-12-corrected-sector-names`, stacked on `FIX-07-board-as-approved` (the running program serves the working tree, and FIX-07 waits for its pull request)
- 2026-12-01 [decision] ADR-048: names corrected at the source; the program knows each sector under its corrected and its former name; the contract check fails on one it does not know
- 2026-12-01 [note] The supervisor corrected the names the same day; the live database (read-only, `tender_reader`) holds the 39 corrected names with their slugs unchanged, one more than the list given ("تكنولوجيا واتصالات")
- 2026-12-01 [done] Tables re-keyed to the corrected names (`src/tenders/content/sectors.ts`, `src/tenders/render/sector-images.ts`, `src/tenders/site/compare.ts`); `FORMER_NAMES` and `sectorKey` (`src/tenders/content/sector-names.ts`) used by the caption wording, the image groups, the day's sector mix and the contract check, which names unknown sectors. Test: `npm test` ("CNT-12", `test/sector-names.test.ts`, `test/contract-check.test.ts`)
- 2026-12-01 [fix] Review batch 53: tests for the ADR-011 moves under the former names and with one system corrected (RV53-01), a former and a corrected name as one sector in the day's mix (RV53-02) and an unknown archive sector (RV53-03); the limit of the loose match written beside `looseName` (RV53-04); `docs/specs/api-contract.md` says the two moves take either name (RV53-05)
- 2026-12-02 [approved] the supervisor, after the squash merge of pull request #48

## CNT-13 · A free tender's opening sentence without "طارحة"
> status: done | priority: P1 | layer: core | size: S | phase: 4 | depends: CNT-02

A review of the first day's posts (S12): "مكتب الخبير... طارحة مزايدة لـعملية بيع..." has the wrong gender for a masculine entity and a doubled "لـعملية". The supervisor chose the form "<type> من <entity> لـ<title>".

- [x] The sentence is "<type> من <entity> لـ<title>." with the ل joined to the title, for example "مزايدة من مكتب الخبير المثمن أحمد عزت علي لبيع خطوط إنتاج ..." (the entity is "مكتب الخبير المثمن أحمد عزت علي"; its title "عملية بيع خطوط إنتاج ..." loses "عملية")
- [x] A title starting with "عملية " loses that word; a title starting with "ال" takes "لل" ("للتوريد", not "لالتوريد")
- [x] With no type the sentence still reads (ADR-018), and with the entity hidden it says "جهة كبيرة" (CNT-05)
- [x] The caption's length limits still hold (FIX-01); tests for each rule (CNT-13)
- [x] A sample caption shown to the supervisor before the merge

#### Log
- 2026-12-01 [created] From the review of the first day's posts (S12); the supervisor chose "<type> من <entity>"
- 2026-12-02 [start] Branch `CNT-13-opening-sentence`, from `main`
- 2026-12-02 [decision] ADR-049 (supersedes ADR-018): "<type> من <entity> ل<title>."; no type says "عملية"; a leading "عملية" dropped, "ال" takes "لل", a title not starting with an Arabic letter keeps "لـ"
- 2026-12-02 [done] `forTitle()` and the new opening sentence "<type> من <entity> ل<title>." in `src/tenders/content/caption.ts` (no type: "عملية"; a leading "عملية"/"عمليه" dropped; "ال" takes "لل"; a title not starting with an Arabic letter keeps "لـ"); ADR-049 supersedes ADR-018; tests `test/caption.test.ts` ("CNT-13", and the CNT-02 and CNT-05 expectations in the new form), `test/whatsapp.test.ts` sample text. Test: `npm test`; live: the next day's posts on the board open with "<type> من <entity> ل…". Waits on the supervisor: the sample caption before the merge
- 2026-12-02 [fix] Review batch 55: direction marks before the title no longer hide "عملية" or "ال" (RV55-01); any Arabic letter, "ٱ" too, takes "ل" joined (RV55-02)
- 2026-12-02 [note] Pull request #50 was squash-merged before the batch 55 fixes were committed; they reach `main` on the branch `CNT-13-review-fixes`
- 2026-12-02 [approved] the supervisor, by merging pull request #50 (the sample caption included)

## CNT-14 · Alt text on every published image, and the posts' search wording
> status: done | priority: P2 | layer: core | size: M | phase: 4 | depends: CNT-02, PUB-02, PUB-03, PUB-04

The supervisor's message on 2026-12-02 (S14): Facebook shows the program's images with its own guessed alt text, "May be an image of text". Every place that takes an alt text gets one, and the posts get whatever helps them be found.

- [x] Each post's alt text is written from its values from the API only (ADR-003): for a free tender its type, entity (or "جهة كبيرة", CNT-05), title, sector, city and deadline; for a paid teaser only its public fields; for the archive post its day, count and top sectors; ending with "مناقصات مصر"
- [x] It is kept with the post, shown on the board, and goes with every image the platform lets it set: Facebook's photo (`alt_text_custom`), Instagram's post (`alt_text`), LinkedIn's image (its "Alternative text" field in the browser publisher), and the stories where the API takes it (EXT-01)
- [x] It is made again with a new image, a swap or the admin's own image (APR-08); within each platform's alt text limit
- [x] Telegram and WhatsApp take no alt text: left as they are, said in the card's done line
- [x] Search wording: the caption's first line names what the tender is and where (sector and city) before anything else, and the hashtags take the city as well as the sector (assumption below)
- [x] Tests per platform: the alt text sent, its limit, and a post without one still published (CNT-14)
- [ ] Tried live on Facebook: the published image shows the program's alt text

Assumption: "any SEO improvement" means the posts' own wording on the platforms (alt text, the first line, hashtags), not the site's pages; the site's link previews (title and image of `/s/{id}`) are site work and would be a card of their own. To confirm with the supervisor before the work starts.
Assumption: Instagram's `alt_text` and Facebook's `alt_text_custom` are checked against Meta's current docs when the card starts; a field the API no longer takes is left out and said on the card.

#### Log
- 2026-12-02 [created] From the supervisor's message (S14)
- 2026-12-03 [note] The supervisor confirmed the first assumption: the posts' own wording only (alt text, first line, hashtags), not the site's link previews. Meta's docs checked: `alt_text_custom` on a page photo, `alt_text` on an Instagram image post only (not stories)
- 2026-12-03 [start] ADR-053. On `EXT-01-stories`'s working tree (EXT-01 and FIX-09 not committed; snapshot `refs/wip/before-cnt14` to commit CNT-14 apart)
- 2026-12-03 [done] `buildAltText`, `buildArchiveAltText` and `cityHashtag` in `src/tenders/content/caption.ts` (at most 400 characters, the title shortened first; a paid teaser names no entity); the first line "⚡ <type> | <sector> | <city>" and the city hashtag, the 📍 line gone (free and paid; archive and digest unchanged). `posts.alt_text` (schema step 5, `src/engine/db/steps.ts`, `src/engine/posts/posts.ts`): written by `src/tenders/day-posts.ts` (a swap writes the new tender's) and `src/tenders/archive-post.ts`; a new image or the admin's own image keeps it, as it describes the post (ADR-053). Sent by `src/engine/publish/facebook.ts` (`alt_text_custom` on the post and the story photo), `instagram.ts` (`alt_text` on a post, none on a story: the API takes none), `linkedin.ts` (the image editor's alternative text, never in the way: a failure is logged and the post goes on). Shown read-only under the captions on the board (`src/engine/board/page.ts`). Telegram and WhatsApp take no alt text: unchanged. Tests: `npm test` ("CNT-14" in `test/caption.test.ts`, `facebook`, `instagram`, `linkedin`, `posts`, `database`, `day-posts`, `archive-post`, `board`). Not yet: the live check on Facebook, and LinkedIn's field names read from the real page, both waiting on the supervisor's go (the page is public)
- 2026-12-03 [fix] Review batch 59: LinkedIn's alt text panel is left by Cancel once its button was clicked, whatever its field is named, so the post goes on (RV59-01); the 400-character limit shortens the parts in turn and never cuts the deadline, the paid line or "مناقصات مصر", and the archive's leaves its last sectors out (RV59-02). Test: `npx vitest run test/linkedin.test.ts test/caption.test.ts`
- 2026-12-03 [approved] the supervisor, by merging pull request #58 (into `FIX-09-image-less-line`, stacked); it reaches main with this branch, the batch 59 fixes included. The live check on Facebook and LinkedIn still waits on the supervisor's go

## CNT-15 · A new design for every post: less on the image, a call to comment
> status: done | priority: P1 | layer: core | size: L | phase: 6 | depends: EXT-04

The supervisor on 2026-12-04 (S18), after the EXT-04 samples: the posts' and the stories' templates and the educational posts all need a better design. Giving every detail lowers engagement, so the post shows less and invites the viewer to comment for the rest (ADR-058).

- [x] Three design directions (tender post and story, paid teaser, archive, educational post) as samples (`data/samples/directions/`)
- [x] All three directions kept (ADR-060): `POST_DESIGN` = `A` | `B` | `C` | `rotate` (default `rotate`, in turn so each platform and hour gets every design); each post records its design, and the board shows it
- [x] Every direction in every template, feed and story: the image shows a short hook, the city and the deadline, nothing more (no entity, deposit or booklet price); the WhatsApp number in the caption only
- [x] No "مشترك" / "للمشتركين" wording on any image or caption; a paid teaser simply shows less
- [x] Captions shorter: the hook, a few lines, a call to comment, and the link, always kept and short (EXT-05 for the archive)
- [x] Numbers and dates still from the API only, in the template's text (ADR-003); alt text follows the new content (CNT-14)
- [x] The archive post: a word that fits every kind of announcement ("فرصة", not "مناقصة"), its top sectors by name and only a count for the rest ("و18 قطاع تاني", from the API), and "القائمة كاملة متاحة دلوقتي على موقعنا" instead of "أرشيف اليوم جاهز". The count of the rest is from the 5 sectors the endpoint sends for now; the day's real number moves to SRC-09 (the supervisor, 2026-12-04)
- [x] Samples approved by the supervisor (`npm run feed:samples`)

Assumption: the subscription lessons of EXT-04 may still say "اشترك" (they are about the subscription); only the "للمشتركين" labels go. To confirm with the samples.
Assumption: the call to comment is an invitation the admin answers by hand for now; an automatic reply is not asked for (the supervisor kept the link in every post instead).

#### Log
- 2026-12-04 [created] From the supervisor's conversation (S18)
- 2026-12-04 [decision] ADR-058: less on the image (hook, city, deadline), a call to comment, the link always kept and short, no subscriber wording
- 2026-12-04 [decision] ADR-060: the three directions (A the photo leads, B the deadline leads, C the opportunity ticket) are all kept and taken in turn, or one fixed by `POST_DESIGN`; compared by clicks (CNT-18); the WhatsApp number leaves the image
- 2026-12-04 [note] The supervisor on the archive post: a general word for every kind of announcement instead of "مناقصة", only a count for the sectors after the top ones, and a better line than "أرشيف اليوم جاهز" (for example "القائمة متاحة الآن على موقعنا")
- 2026-12-04 [start] Branch CNT-15-new-post-designs, from EXT-04's branch (the lesson templates are redone too)
- 2026-12-04 [progress] The three designs in `templates/{a,b,c}/{tender,archive,lesson}.html` (shared `base.css`, `fit.js`; the old six templates removed), `src/tenders/render/designs.ts` (`POST_DESIGN`, rotation per family, `post_designs`, tenders step 10), the design on the board and in the bot ("🎨 تصميم A"), kept on a swap or a new image. Captions in three forms (`captionFor`): a question to comment on Facebook, Instagram and LinkedIn only; no money line, no subscriber wording (`TEASER_CTA`); the archive's "فرصة" wording, top 3 sectors and a count of the rest, `ARCHIVE_CTA`. Checks pass (`node tools/checks/run-checks.mjs`); samples in `data/samples/{a,b,c}/`
- 2026-12-04 [issue] The archive's "و18 قطاع تاني" needs the day's number of sectors: the archive endpoint sends only the top 5 (api-contract), so for now the rest is counted from those 5 (at most "وقطاعين كمان"). A new field (for example `sector_count`) in both sites, old first (ADR-003), would give the real number
- 2026-12-04 [note] The supervisor chose a new API field for the archive's sector count: card SRC-09 (both sites, old first); CNT-15 ships with the count from the 5 sectors sent
- 2026-12-04 [note] The supervisor approved the samples of the three designs (`data/samples/{a,b,c}/`)
- 2026-12-04 [done] Three designs, all kept and taken in turn (ADR-060), with less on the image and a call to comment (ADR-058). Files: `templates/{a,b,c}/{tender,archive,lesson}.html`, `templates/base.css`, `templates/fit.js` (the six old templates removed); `src/tenders/render/designs.ts` (new: `POST_DESIGN`, rotation per family, `post_designs`), `src/tenders/render/{feed,archive,lesson,samples}.ts`; `src/tenders/content/caption.ts` (three caption forms, `captionFor`, no money or subscriber wording, the archive's "فرصة" wording and count of the rest), `src/tenders/content/lessons.ts`; `src/tenders/{day-posts,archive-post,lesson-post}.ts` (the design taken, kept on a swap or a new image, shown on the board and in the bot); `src/tenders/db/steps.ts` (tenders step 10); `src/config.ts`, `.env.example`, `src/main.ts` (`POST_DESIGN`); `docs/architecture/overview.md`. Test: `npm test` (`test/designs.test.ts` new; `test/caption.test.ts`, `test/day-posts.test.ts`, `test/feed.test.ts`, `test/archive-post.test.ts`, `test/lesson-post.test.ts`, `test/config.test.ts`, the CNT-15 cases); `node tools/checks/run-checks.mjs` passes. By hand: `npm run feed:samples` and look at `data/samples/{a,b,c}/`; with `npm start`, the day's three posts take A, B and C ("🎨 تصميم A" on the board), a new image keeps its post's design, and `POST_DESIGN=B` in `.env` gives every new post B
- 2026-12-05 [fix] Review batch 63: a tender post's design is taken only in the transaction that saves the post, with its `post_id`, so a day refused or stopped moves no turn (RV63-01); a post keeps its design after the admin's own image, through its last recorded design (`ofPost`), and a swap after it takes the same (RV63-02); with `rotate` a day's tender posts take the designs by their place in the day from a first that moves on each day, so LinkedIn's and WhatsApp's one post and each hour get every design over three days (RV63-03, `ofSlot`); text breaks only between words, a word too wide is made smaller or the post refused, and an archive's sector name is cut with "…" (RV63-04, RV22-03); the educational caption asks a question on Facebook, Instagram and LinkedIn (RV63-05); the "full-details" lesson no longer says "المشترك" and a test checks every lesson's caption and image (RV63-06). A second report of the same batch: a site address too long for its line refuses the post rather than leave it (RV63-04, second report); the archive's short link stays EXT-05's (RV63-07). Tests in `test/designs.test.ts`, `test/day-posts.test.ts`, `test/feed.test.ts`, `test/lesson-post.test.ts`; checks pass
- 2026-12-05 [approved] the supervisor, merge of PR #66 on GitHub; running live since the 13:41 restart

## CNT-16 · The post image's mode as a setting: all AI, AI scene, or the template
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: CNT-15

The supervisor on 2026-12-04 (S18): since the image is already made with AI (CNT-09), it could make the whole image, the current system staying for when AI is off or unavailable; a setting, so it can be changed if the AI writes something wrong, as the admin reviews every post anyway (ADR-059).

- [x] `IMAGE_MODE`: `full` (the AI makes the whole image, its text included, from the post's API values), `scene` (the AI makes the scene, the template writes the text), `template` (the template with a library image)
- [x] AI off, failing or over `OPENAI_IMAGES_PER_DAY`: the template with a library image, and the board says so (ADR-026)
- [x] The board shows which mode made each image, so the admin checks an AI-written image's text before approving
- [x] Feed and story; the story's own size and safe areas
- [x] Tests per mode and for each fallback (CNT-16)

Assumption: the default is `scene`, as it keeps the numbers exact; to confirm with the samples.

#### Log
- 2026-12-04 [created] From the supervisor's conversation (S18)
- 2026-12-04 [decision] ADR-059: the image and the caption modes are settings; an AI-written text is checked by the admin's review; the templates are the fallback
- 2026-12-05 [start] In the worktree ../TenderShare-CNT-16 on branch CNT-16-image-mode, on top of CNT-15 (the live folder stays on main)
- 2026-12-05 [note] Full mode: one 1024×1536 portrait serves both sizes; the post cuts it to 4:5, the story shows it whole on navy; the prompt keeps the text an eighth of the height from the top and bottom and leaves the top-right corner empty for the program's logo. Its texts are the design's own (the title cut at a word to 90 characters, the city, the deadline, the site); the entity, deposit and booklet are never sent. The design is still fit-checked before an image is paid for, as it is the fallback
- 2026-12-05 [note] Scene posts now say "🤖 مشهد AI" on the board and in the bot, so every image names what made it; a full image's tag is shown strong, as its text must be read before approving
- 2026-12-05 [done] `IMAGE_MODE` (full, scene default, template) in config.ts and .env.example; full prompt and portrait size in generated-images.ts, `templates/full.html` and `fullHtml` in feed.ts; day-posts.ts picks by mode, falls back to the template, saves `rendered_images.image_mode` (schema step 11) and shows the mode notes; overview.md updated. Tests: config, generated-images, feed, day-posts (5 new mode tests), daily-fetch; 1003 pass. To test: set `IMAGE_MODE=template` and run a day (no OpenAI call, "🖼️ القالب بصورة من المكتبة" on the board); `IMAGE_MODE=full` with a key makes `<id>-full.jpg` and shows "⚠️ الصورة كلها AI…"
- 2026-12-05 [note] Paid sample of full mode (2 images, about $0.10, `data/samples/full/`): the AI wrote every Arabic text right, but the feed's crop cut the site and a long title's deadline, as the AI did not keep the eighth from the edges; found again by review batch 65 (RV65-04)
- 2026-12-05 [decision] ADR-061: a whole AI image records no design A, B or C; the board shows only its AI note; CNT-18 compares it as a look of its own (RV65-01)
- 2026-12-05 [fix] Review batch 65: a full image is shown whole, never cut, in the post and in the story's safe area, the logo on its top-right corner (RV65-04); one that does not load gives the post its design with a library image, `failed`, in the day's posts and on new image, not passing the tender over (RV65-02); older images take their mode from what they show in step 11 (RV65-03); no design recorded for a full image (RV65-01, ADR-061). Files: `templates/full.html`, `src/tenders/day-posts.ts`, `src/tenders/db/steps.ts`, `test/day-posts.test.ts`, `test/feed.test.ts`. Test: `npx vitest run test/day-posts.test.ts test/feed.test.ts`; the samples `data/samples/full/*-v2*.png`
- 2026-12-05 [approved] the supervisor, merge of PR #67 on GitHub; running live since the 13:41 restart

## CNT-17 · The caption's mode as a setting: written by AI, or the templates
> status: done | priority: P2 | layer: core | size: M | phase: 6 | depends: CNT-15

The supervisor on 2026-12-04 (S18): the caption written by AI too, as a setting (ADR-059).

- [x] `CAPTION_MODE`: `ai` (an AI writes the caption from the post's API values and the approved style of CNT-15) or `template` (the current builders)
- [x] AI off or failing: the template caption, and the board says so
- [x] The program, not the AI, adds the link, the WhatsApp line, the follow line (CNT-11) and the hashtags, and checks each platform's caption length
- [x] Every platform's caption, Telegram's without hashtags; the alt text stays the program's (CNT-14)
- [x] Tests per mode and for the fallback (CNT-17)

Assumption: the same OpenAI key as the images (`OPENAI_API_KEY`), a text model chosen when the card starts and recorded in an ADR.

#### Log
- 2026-12-04 [created] From the supervisor's conversation (S18)
- 2026-12-04 [decision] ADR-059: the caption's mode is a setting; the templates are the fallback
- 2026-12-05 [decision] ADR-062: `gpt-6.1-terra` through the Responses API, at most 30 asks a day; tender posts only; the AI writes the opening lines; a wrong deadline, a number not in the values, a link or subscriber wording, or an over-long caption gives the template caption; `template` by default
- 2026-12-05 [start] In the worktree ../TenderShare-CNT-17 on branch CNT-17-caption-mode (the live folder stays on main)
- 2026-12-05 [done] `CAPTION_MODE` (`template` default, `ai`), `OPENAI_CAPTION_MODEL` and `OPENAI_CAPTIONS_PER_DAY` in config.ts and .env.example; `src/tenders/content/ai-captions.ts` (new: the Responses API client, the facts and instructions, the checks, one ask per tender kept in `caption_openings`, schema step 12); caption.ts: `openingLines` (the template's opening, the paid teaser's merged in) and `buildCaption(..., opening)`; day-posts.ts asks after the image, checks each platform's length with the AI lines, and shows the caption note on the board and in the bot; main.ts wires it; overview.md updated. Tests: ai-captions (new), caption, day-posts, config, daily-fetch. Test: `npm test`; to see it live, `CAPTION_MODE=ai` in `.env` with the key, restart before the 07:00 posts, and the board marks each post "⚠️ كابشن AI" or the template and why
- 2026-12-05 [note] Review batch 66 (Codex, second account): 13 findings, all accepted and fixed (docs/reviews/triage.md)
- 2026-12-05 [fix] RV66-01, RV66-07, RV66-08, RV66-09: any ask is final and recorded before it is sent; lines asked with other facts or entity mode give the template (`changed`); off comes before a stored opening (`caption_openings.input`, `failed_check`)
- 2026-12-05 [fix] RV66-02 to RV66-06, RV66-10: whole numbers, no other date, any domain, phone numbers and calls, subscriber wording without diacritics or hamza; a malformed answer is a text API error
- 2026-12-05 [fix] RV66-11, RV66-12, RV66-13: the ask after the times and platforms are re-checked; the AI mark kept after a restart in template mode; the board names the failed check
- 2026-12-05 [note] Re-review batch 67 of the fixes (Codex, second account): 6 findings, all accepted and fixed
- 2026-12-05 [fix] RV67-01 to RV67-06: a swap's AI lines fit every open platform; switches and times read again before each ask; a day of a month must be a value's as written; a value's own domain-like word (ASP.NET) passes; 1,500 is 1500; main's captions reader is `programCaptions`, tested in both modes
- 2026-12-05 [approved] the supervisor, merge of PR #68 on GitHub after review batches 66 and 67; `CAPTION_MODE` stays `template` until set to `ai`

## CNT-18 · Compare the designs by their clicks
> status: done | priority: P3 | layer: core | size: S | phase: 6 | depends: CNT-15, EXT-06

The supervisor on 2026-12-04 (S18): the three directions are taken in turn and the best is found by the clicks on the posts' short links (ADR-060).

- [x] Each published post's design is known by its tender (CNT-15 records it); one with the AI's whole image counts as a look of its own (ADR-061)
- [x] The weekly report (EXT-02) shows the clicks per design over the week, from EXT-06's clicks per tender, with the number of posts of each, so a design with fewer posts is not judged by its total (ADR-064)
- [x] Tests (CNT-18)

Assumption: a few weeks of posts are needed before a difference means something; the report gives the counts, the supervisor decides when to fix one design with `POST_DESIGN`.

#### Log
- 2026-12-04 [created] From the supervisor's conversation (S18)
- 2026-12-04 [decision] ADR-060: the designs are compared by link clicks from EXT-06
- 2026-12-05 [decision] ADR-061: a post with the AI's whole image has no design; it is compared as a look of its own, from `rendered_images.image_mode`
- 2026-12-05 [start] In the worktree ../TenderShare-CNT-18 on branch CNT-18-design-clicks (the live folder stays on main)
- 2026-12-05 [decision] ADR-064: the supervisor chose the week's tender posts with their clicks that week (clicks per post), and Telegram clicks on a tender also in that week's digest left out of the comparison, on one line
- 2026-12-05 [done] The weekly report gives, after the clicks per sector, the clicks per look: designs A, B, C (`post_designs`), the whole AI image (`rendered_images.image_mode` `full`) and another image (the admin's own or one before CNT-15), each with its tender posts published that week (each once), their people's clicks that week from the platforms they went out on, and the clicks per post; a Telegram click on a tender also in that week's digest counts for no look and shows on one line; no lines when no post has a design or the site did not answer. Files: `src/tenders/weekly-report.ts` (`Look`, `lookLines`, `lookOf`), `test/weekly-report.test.ts` ("CNT-18", 3 new), ADR-064, `docs/adr/README.md`, `docs/architecture/overview.md`. Test: `npx vitest run test/weekly-report.test.ts`; `node tools/checks/run-checks.mjs`; live: the Sunday report after the designs' first week (2026-12-13 10:00, the week 2026-12-06 to 2026-12-12) shows the looks' lines
- 2026-12-05 [note] Review batch 70 (Codex): 2 findings, both accepted and fixed (docs/reviews/triage.md)
- 2026-12-05 [fix] RV70-01: a digest tender's Telegram clicks go on the digest line even when its post did not go out on Telegram; RV70-02: tests for a week of whole AI images only and the rounding of clicks per post (`test/weekly-report.test.ts`)
- 2026-12-05 [approved] the supervisor, merge of PR #71 on GitHub after review batch 70

## CNT-19 · Design B rebalanced: a smaller governorate, even spacing
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: CNT-15

The supervisor on 2026-12-06 (S20), with design B's post of a land sale in Beni Suef: the governorate box and the
balance and spacing need work. In `templates/b/tender.html` the governorate (`.city`) is a large white box beside the
deadline calendar (`.cal`) holding one word, often a word the title already has ("بني سويف"), and the blocks do not share
the height evenly: an empty band is left above the call to action.

- [x] The governorate takes a small place (one line with the pin under the title, no box and no "المحافظة" label)
  instead of a box as large as the deadline's; a tender with no governorate still lays out well (`.no-city`)
- [x] The space from the photo to the call to action is shared evenly: no empty band, the deadline and the title keep
  their sizes or grow; checked with a short title, a three-line title, and no governorate
- [x] The story (1080×1920) of design B gets the same change
- [x] Designs A and C, and design B's other templates, are unchanged
- [x] Samples before and after (`npm run feed:samples`) shown to the supervisor before the card is finished

Assumption: only design B's tender post and story; the photo and its "صورة توضيحية" label stay.

#### Log
- 2026-12-06 [created] From the supervisor's message (S20) with design B's post of 2026-12-06: the governorate box and the balance and spacing
- 2026-12-06 [start] In a worktree from `main` `ebc62bd`, branch `CNT-19-design-b-balance`
- 2026-12-06 [note] `templates/b/tender.html` only: the governorate is a line under the title (pin, name at 40px, 48 in the story) in one block with it; the deadline is one card across the page (the orange label, the day at 120px, 150 in the story, the weekday and month); the page ends 34px above the call to action, whose height is now fixed by its line height, so every gap is the same; the photo takes what was saved. Before and after shown to the supervisor
- 2026-12-06 [done] Design B's tender post and story rebalanced: the governorate a line under the title, the deadline one card across the page, even gaps down to the call to action. Files: `templates/b/tender.html`. Test: `npm run feed:samples`, then `data/samples/b/feed-*.png` and `story-*.png` (a short title, a long one, no governorate, a paid teaser); `npx vitest run test/feed.test.ts` (every design fits, a long city kept whole)
- 2026-12-06 [approved] the supervisor, merge of PR #75 on GitHub after review batch 74
- 2026-12-06 [note] The supervisor looked at design B's new posts on the board, and at designs A and C and the AI captions: all fit, nothing to change

## CNT-20 · The follow line is one Linktree link
> status: done | priority: P2 | layer: core | size: S | phase: 6 | depends: CNT-11

The supervisor on 2026-12-09 (S21): the follow line ("تابعنا كمان على: …", `followLine` in
`src/tenders/content/caption.ts`) lists up to four long links (about 120 characters at the end of every caption), and
LinkedIn's (`/company/145502081`) opens only when logged in. One link to the company's Linktree page lists them all,
and a new platform (the WhatsApp channel once announced) is added there with no `.env` change or restart.

- [x] A new setting (`FOLLOW_HUB`, in `src/config.ts`, `.env.example` and its test) takes the page's whole `http(s)` address; empty keeps today's line
- [x] Set, the follow line on Telegram, Facebook, LinkedIn and WhatsApp is one line with that link, on every kind of post (tender, paid teaser, digest, archive, educational)
- [x] Instagram keeps today's line with the account names (links do not open in its captions)
- [x] The site's links (`/s/<id>`, `/s/a/<date>`, with `s=<platform>`) and the `wa.me` contact line do not change
- [x] Captions made before the change keep their line; the change shows from the next posts made
- [x] Tests (names start "CNT-20"): the line per platform with the setting set and empty, a bad address refused at start

Assumption (kept, ADR-069): the line reads "تابعنا على كل منصاتنا: <link>"; the supervisor may give other wording.

#### Log
- 2026-12-09 [created] The supervisor's choice (S21) after the review of the first live days: the follow line through `https://linktr.ee/tenderegypt`, the site's links unchanged
- 2026-12-09 [note] The supervisor fixed the Linktree page's WhatsApp link to `wa.me/201211117218` (it read `wa.me/01211117218`); that assumption is dropped
- 2026-12-09 [start] Branch `CNT-20-follow-linktree`; the line is built in one place (`followLine`), so every kind of post takes it
- 2026-12-09 [done] `FOLLOW_HUB` (src/config.ts, refused at start unless a whole http(s) address) and one branch in `followLine` (src/tenders/content/caption.ts): set, every caption but Instagram's ends with "تابعنا على كل منصاتنا: <link>"; Instagram keeps the names; captions are stored when the post is made, so posts already made keep their line. ADR-069, `.env.example`, overview. Tests "CNT-20" in config, caption, day-posts, archive-post and lesson-post. Test: `npm test -- -t CNT-20`; live: set `FOLLOW_HUB=https://linktr.ee/tenderegypt` in `.env`, run `scripts	ask-restart.ps1`, and the next day's captions on the board end with the Linktree line except Instagram's
- 2026-12-09 [fix] RV80-01: an address setting written `https:///host` or with backslashes is refused at start (`isHttpUrl`, src/config.ts), not mended by URL and shown as written
- 2026-12-09 [approved] The supervisor approved the merge of PR #80 after review batch 80 (RV80-01 fixed)

## CNT-21 · The archive is asked for every hour, and a day's archive may come the next day
> status: done | priority: P1 | layer: core | size: M | phase: 6 | depends: CNT-08

On 2026-12-11 the site's archive came out after 15:00 (358 tenders), the program gave up at `ARCHIVE_UNTIL` and no
archive post was made; it was made by hand at 20:37 (the `missing` row deleted, `ARCHIVE_UNTIL=23:30` in `.env` for now,
a restart). The supervisor (S26): ask once an hour with no cutoff until the day's archive comes; a day's archive may
come the next day, especially Friday's, which comes on Saturday with Saturday's.

- [x] From `ARCHIVE_FROM` the program asks once an hour (and at start) for every day still waiting: today, and yesterday when yesterday's archive did not come
- [x] Yesterday's archive found the next day makes its own post, before today's, with its own date, ending at the end of the day it is made
- [x] A day is given up (`missing`, one alert) only at the last check of the day after it (23:00) with no archive; `ARCHIVE_UNTIL` is dropped (a value left in `.env` is ignored with a warning, not refused)
- [x] Every other CNT-08 rule stays: one post a day at most, the minimum count, the platforms switched off, the restore page
- [x] Tests with the ID CNT-21; `run-checks.mjs` passes, the PR's CI passes

Assumption: no ask before `ARCHIVE_FROM` (08:00); asked every hour to the end of the day (the last check at 23:00); a day waits until the next day's last check, not longer (ADR-088).

#### Log
- 2026-12-11 [created] From the supervisor's message on the missing archive of 2026-12-11 and the answer "اسأل مرة كل ساعة بدون توقف حتي يصدر لنفس اليوم لكن ممكن الارشيف ينزل تاني يوم خصوصا يوم الجمعة" (S26)
- 2026-12-11 [start] Branch `CNT-21-archive-hourly-next-day`, worktree `../TenderShare-CNT-21`
- 2026-12-11 [done] The archive job runs every hour (`0 * * * *`) from `ARCHIVE_FROM` to the end of the day; each check asks for the days still waiting, yesterday's first, then today's (`src/tenders/archive-post.ts`, `checkOnce` and `checkDay`). Yesterday's archive found today is posted with its own date and image folder, due at once and ending with today. Today is never given up; yesterday at the next day's 23:00 check, or at the next check when its wait ended with the program stopped (RV22-01), with the same reasons and one alert; a failure is told once for each archive day. `ARCHIVE_UNTIL` is no longer read: one left in `.env` is named in the log at start (`src/config.ts` `ignored`, `src/main.ts`). ADR-088; `.env.example`, overview.md. Test: `npx vitest run test/archive-post.test.ts test/config.test.ts` (the CNT-21 tests: yesterday's post first, Friday's and Saturday's on Saturday, the 23:00 give-up, the overdue day, one alert per day); live: with the archive not yet on the site, the log says `The archive of <day> is not on the site yet; asking again within the hour` each hour
- 2026-12-11 [note] Review batch 104 (Codex): RV104-01 rejected, the failure alert and the give-up alert are two different things (as in CNT-08); ADR-088's wording made explicit
- 2026-12-11 [approved] The supervisor's standing approval to merge card after card ("اشتغل تاسك ورا تاسك وارفع وادمج انا موافق")
