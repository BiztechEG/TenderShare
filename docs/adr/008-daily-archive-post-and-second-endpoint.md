# ADR-008: A daily archive post, fed by a second read-only endpoint

- Status: accepted
- Date: 2026-11-24
- Cards: CNT-08, SRC-05, SRC-06

## Context

Every day the site publishes the day's tender archive: in the old system a row in `archives` (created when the admin registers the day's send order, between about 08:00 and 13:30, with `tender_count`), shown publicly at `/archive/{slug}`; in the new system a `TenderArchive` row, shown at `/archive/{year}/{month}/{day}`. Measured on 2026-11-24 over a month: 109 to 650 tenders on working days, as few as 13 on a Friday or Saturday. The archive page is open to visitors and lists the day's tenders, so it is a better landing page than a single paid tender.

The supervisor proposed a fixed daily post announcing that the archive is ready. ADR-003 gave the site one endpoint for tenders; the archive is a different thing with its own timing.

## Decision

- Each site serves a second read-only endpoint behind the same key: `GET /api/social/archive?date=YYYY-MM-DD`, defined in [../specs/api-contract.md](../specs/api-contract.md). Built in the old system first, then the same answer in the new one.
- The post is a fixed template with no generated image: the date, the number of tenders, the top sectors and their counts, and the archive link. Every number comes from the endpoint.
- The archive is not ready at 07:00, so the program asks every 30 minutes from 08:00 to 15:00 (settings). When the archive appears, it prepares the post and sends it for approval on Telegram at once; it is published as soon as it is approved.
- Below a minimum number of tenders (a setting, 50 to start) no archive post is made that day.

## Consequences

- The site now has two endpoints for TenderShare; ADR-003's rules (both systems, old first, identical answers, contract check) apply to both.
- An archive post that is not approved by the end of the day is dropped, not carried over.
- The old archive links (`/archive/{slug}`, an Arabic slug) differ from the new ones; posted links break at the cutover unless the new system redirects them. This joins FE-38 on the cutover checklist.
