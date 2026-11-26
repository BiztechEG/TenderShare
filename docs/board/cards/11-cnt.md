---
id: CNT
title: Post content
order: 11
kind: requirements
description: Requirements from docs/requirements.md, CNT module. Selection, caption and design; rules from the original specification (S2).
---

## CNT-01 · Selecting the day's tenders
> status: todo | priority: P0 | layer: core | size: M | phase: 3 | depends: SRC-04

- [ ] Only tenders published in the last 48 hours, with a deadline at least 5 days away, never posted before
- [ ] Sectors are mixed: no two posts of the same sector on one day when another is available
- [ ] Highest deposit first, then known entities (free posts; paid teasers take the site's order, CNT-07)
- [ ] The counts per platform are settings (3 for Facebook and Instagram, 3 to 5 for Telegram)
- [ ] On a day with fewer candidates than the count, fewer posts go out; the 48-hour window is never widened (CNT-06)
- [ ] Tender types that are not an open call are skipped; a setting lists them (to start: `استدراك`, `نتيجة`). Assumption, to confirm with the supervisor before this card starts (docs/plan.md, what the supervisor provides)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] Found while building SRC-01: the old site's types include `استدراك` (amendment, 80 a month) and `نتيجة` (result, 23 a month), which are not calls for bids; the API returns `type` and selection skips them

## CNT-02 · Caption from the approved template
> status: todo | priority: P0 | layer: core | size: S | phase: 3 | depends: CNT-01

The template is in the original specification, section 5, and does not change without the supervisor's approval.

- [ ] A line whose value is `null` is dropped; "غير محدد" never appears
- [ ] The "who is it for" line and hashtags come from a fixed map per sector
- [ ] A Telegram version with the same content, without hashtags
- [ ] The entity line follows `ENTITY_NAME_MODE` (`real` by default, `generic` = "جهة كبيرة"); a `null` entity uses the generic wording (ADR-005)
- [ ] A test proves every number and date in the caption equals the API value

#### Log
- 2026-11-23 [created]

## CNT-03 · Feed design rendered from HTML
> status: todo | priority: P0 | layer: core, ui | size: M | phase: 3 | depends: CNT-02, CNT-04

- [ ] 1080×1350 PNG in the approved style: logo, type badge, title, sub-line, sector image, three cards (city, deadline, deposit or booklet), navy strip with site and WhatsApp
- [ ] Colors `#E8792B` and `#1F2A44`, light beige background, local Cairo or Tajawal font
- [ ] A long title shrinks to fit at most two lines
- [ ] A test proves every number and date in the image text equals the API value

#### Log
- 2026-11-23 [created]

## CNT-04 · Sector image library
> status: todo | priority: P1 | layer: core | size: S | phase: 3 | depends: ENV-01

- [ ] 3 to 5 images per main sector, generated once with AI and kept in the project
- [ ] The program rotates them so an image does not repeat back to back
- [ ] The supervisor approved the images

#### Log
- 2026-11-23 [created]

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
> status: todo | priority: P1 | layer: core, ui | size: M | phase: 3 | depends: CNT-01, CNT-02, CNT-03, SRC-01

Decided with the supervisor on 2026-11-24 (ADR-007). The goal is more paid subscribers: the post shows that the tender exists and the reader subscribes to see the rest.

- [ ] The program asks the site for paid tenders with `access=paid` and takes them in the site's order (highest deposit first); the same rules as CNT-01 apply (last 48 hours, deadline at least 5 days away, never posted, mixed sectors)
- [ ] The share of paid posts per platform per day is a setting; it starts at 1 out of every 3
- [ ] A teaser caption shows only the title, type, sector, city, deadline and link, and ends with a call to subscribe to see the entity, deposit and booklet
- [ ] A teaser design: the CNT-03 template with a "للمشتركين" lock badge, the city and deadline cards, and a locked card in place of the deposit
- [ ] A test proves a teaser's caption and image contain no entity, deposit, booklet or details, and the program refuses a paid item whose hidden fields are not `null`
- [ ] Teasers go through the same board and approval (APR-03) and are marked as paid on the board

Assumption: the Telegram 09:00 "مناقصات النهارده" message stays free tenders only.

#### Log
- 2026-11-24 [created]

## CNT-08 · Daily archive post
> status: todo | priority: P1 | layer: core, ui | size: M | phase: 3 | depends: SRC-05, APR-02, CNT-03

Decided with the supervisor on 2026-11-24 (ADR-008). Measured: the old site's archive appears between about 08:00 and 13:30; 109 to 650 tenders on working days, as few as 13 on a weekend day.

- [ ] From 08:00 to 15:00 (settings) the program asks `GET /api/social/archive?date=<today>` every 30 minutes until the archive exists
- [ ] A fixed HTML template (no generated image) rendered to PNG: the date, the number of tenders, the top 3 sectors with their counts, and the site's strip; a caption from a fixed template with the archive link
- [ ] Every number and the date come from the endpoint; a test proves it
- [ ] The post goes for approval on Telegram at once and to the board; once approved it is due at once on the chosen platforms (published by the phase 4 publishers, PUB-01 first); not approved by the end of the day, it is dropped
- [ ] Below a minimum count (a setting, 50 to start) no post is made that day
- [ ] A day's archive is posted at most once

#### Log
- 2026-11-24 [created]
