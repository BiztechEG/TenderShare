---
id: FIX
title: Gaps found on the way
order: 3
kind: work
description: Gaps found while doing another card or in a review, each on its own card (docs/process.md).
---

## FIX-01 · Caption length checked before approval
> status: todo | priority: P2 | layer: core, ui | size: S | phase: 4 | depends: EXT-03

Found in review batch 33 (RV33-01, EXT-03). Today only the publishers check a caption's length, at publish time: a
caption over a platform's limit is refused then (nothing goes out, the admin gets an alert), though it was approved.
EXT-03 adds up to 12 characters to each link (`?s=instagram`). The risk is small, since a title must fit the post's image,
but nothing stops it before approval.

- [ ] Each platform's caption limits are in one place, used both by its publisher and by this check (Telegram 1024 with a photo and 4096 as text, Instagram 2200 characters and 30 hashtags; Facebook's, LinkedIn's and WhatsApp's confirmed from their docs)
- [ ] No post is offered for approval with a caption over one of its platforms' limits, when the day's posts are made or on a swap. Assumption: such a tender is passed over and logged, like one whose text does not fit the image (CNT-03); confirmed with the supervisor when the card starts
- [ ] A caption edit on the board or in the bot that goes over the platform's limit is refused, saying the length and the limit
- [ ] Tests at each limit, with the card ID in their names

#### Log
- 2026-11-28 [created] From RV33-01 (review batch 33, EXT-03); the supervisor chose a card of its own

## FIX-02 · The sites refuse LinkedIn's preview bot
> status: todo | priority: P2 | layer: core | size: S | phase: 4 | depends: EXT-03

Found while doing EXT-03 (2026-11-28). LinkedIn's preview bot says `LinkedInBot/1.0 (compatible; Mozilla/5.0;
Apache-HttpClient +http://www.linkedin.com)`. The old site's `BlockAutomatedClients` refuses every User-Agent naming
`Apache-HttpClient` (`config/tender_guard.php`, `blocked_agents`) with a 403, before `/s/{id}` and the tender's page.
So a LinkedIn post's tender link gets no preview, and its bot's visit is not recorded (ADR-037). Older than EXT-03.
The new system's website refuses it the same way: its FE-07 list in `proxy.js` names `Apache-HttpClient` (noted in FE-40).

- [ ] The supervisor decides whether LinkedIn's preview bot may read the public pages (`/s/{id}` and a tender's page), with what check
- [ ] The same rule in both systems (ADR-003), with a test that LinkedIn's User-Agent is forwarded and any other `Apache-HttpClient` is still refused
- [ ] Checked against the other preview bots TenderShare's platforms use (facebookexternalhit, TelegramBot, WhatsApp)

#### Log
- 2026-11-28 [created] Found while writing EXT-03's old-site tests: LinkedIn's real User-Agent got a 403

## FIX-03 · A SRC-01 test of the old site fails on a local database
> status: todo | priority: P3 | layer: core | size: S | phase: 4 | depends: ENV-03

Found while doing EXT-03 (2026-11-28). In the old site, `SocialTendersApiTest::test_src01_paid_access_orders_by_deposit_without_sending_it`
inserts a tender with a null `deposit`, and the local `tenderegypt_testing` database refuses it ("Column 'deposit'
cannot be null"). It fails the same way without EXT-03's changes.

- [ ] Find whether the test or the testing schema is wrong (the live column, read only, decides)
- [ ] The test passes, and still checks that a tender with no deposit comes last in the paid list

#### Log
- 2026-11-28 [created] Found while running the old site's tests for EXT-03; fails without EXT-03's changes too

## FIX-04 · The new system records post clicks once its website ships FE-40
> status: blocked | priority: P2 | layer: core | size: S | phase: 4 | depends: EXT-03

Moved from EXT-03 (2026-11-29, the supervisor's choice). In the new system `/s/{id}` is answered by the website
(Next.js), not the backend (ADR-038). The backend already records a click in `api/legacy/resolve` when it gets
`s=<platform>`; the website must pass it on. The change request is FE-40 in the new site's
`docs/plans/port-from-laravel6-fe-changes-2.md`, for the website developer.

- [ ] The website ships FE-40: `/s/{id}?s=<platform>` asks `api/legacy/resolve` with `s`, the visitor's User-Agent and the website's key, never caches that call, and answers a 302 to the tender with `data.query`
- [ ] The `social_clicks` migration is run on the new system's server (the supervisor)
- [ ] A test click with `?s=telegram` on the new system adds one row to its `social_clicks` and lands on the tender with `utm_source=telegram`
- [ ] The same click on both systems gives the same row (platform, free or paid, bot mark)

#### Log
- 2026-11-29 [created] Moved from EXT-03: the new system's backend records clicks, its website does not pass them on yet
- 2026-11-29 [blocked] Waits on the website developer to ship FE-40
