---
id: PUB
title: Publishing
order: 13
kind: requirements
description: Requirements from docs/requirements.md, PUB module. Telegram first, then Facebook and Instagram, then the browser publishers.
---

## PUB-01 · Telegram channel
> status: todo | priority: P0 | layer: core | size: M | phase: 4 | depends: APR-03

Needs the bot added as an admin of the channel with posting rights only.

- [ ] Approved posts go out with `sendPhoto` at the set times (10:00, 14:30, 20:00 by default, in the settings)
- [ ] A 09:00 "مناقصات النهارده" message with 3 to 5 tenders and their links
- [ ] A test post on a private test channel before the real one

#### Log
- 2026-11-23 [created]

## PUB-06 · Retries, alerts and no double posting
> status: todo | priority: P0 | layer: core | size: S | phase: 4 | depends: PUB-01

- [ ] Every publisher retries twice with a wait, then marks the post failed and alerts the admin
- [ ] A browser publisher attaches a screenshot to the alert
- [ ] A post with an `external_id` for a platform is never sent to it again; a test proves it

#### Log
- 2026-11-23 [created]

## PUB-07 · Posts missed while the machine was off
> status: todo | priority: P1 | layer: core | size: S | phase: 4 | depends: PUB-01

- [ ] At start, a post more than one hour past its time is not published; it returns to the board for a new time and the admin is told

#### Log
- 2026-11-23 [created]

## PUB-02 · Facebook page
> status: todo | priority: P0 | layer: core | size: M | phase: 4 | depends: PUB-06

Needs a Meta app, full rights on the page and a long-lived page token. The scheduling window is checked against Meta's current documentation.

- [ ] Approved posts are sent to `/{page-id}/photos` with `published=false` and `scheduled_publish_time`
- [ ] A test post shows as scheduled in Business Suite at the right time

#### Log
- 2026-11-23 [created]

## PUB-08 · Question: public image URL for Instagram
> status: done | priority: P1 | layer: docs | size: S | phase: 4

Proposed: upload the image to Facebook as an unpublished photo and use its URL, so the sites need no change. The alternative is an upload endpoint in both sites.

- [x] The supervisor's choice recorded as an ADR (ADR-006)

#### Log
- 2026-11-23 [created]
- 2026-11-24 [decision] Unpublished Facebook photo (ADR-006)

## PUB-03 · Instagram business account
> status: todo | priority: P1 | layer: core | size: M | phase: 4 | depends: PUB-02, PUB-08

Needs an Instagram business account linked to the page and `instagram_content_publish`.

- [ ] The image comes from an unpublished Facebook photo; how long Meta keeps its URL usable is checked against the current documentation (ADR-006)
- [ ] Approved posts are published in two steps (container, then publish) at their time
- [ ] The daily posting limit is respected

#### Log
- 2026-11-23 [created]

## PUB-04 · LinkedIn company page through the browser
> status: todo | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-06

- [ ] A browser profile for the program; the admin logs in once by hand
- [ ] Approved posts go to the company page with human-like pauses; the daily limit is a setting (1 to start)
- [ ] When the page looks different or posting fails, the post is marked failed with a screenshot, and not retried without the admin

#### Log
- 2026-11-23 [created]

## PUB-05 · WhatsApp channel through WhatsApp Web
> status: todo | priority: P2 | layer: core | size: M | phase: 4 | depends: PUB-04

- [ ] The admin links WhatsApp Web once with the QR code in the program's browser profile
- [ ] Approved posts go to the channel the same way as PUB-04, with the same limits and failure handling

#### Log
- 2026-11-23 [created]
