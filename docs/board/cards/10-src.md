---
id: SRC
title: Site data API
order: 10
kind: requirements
description: Requirements from docs/requirements.md, SRC module. The endpoint is built in the site repositories, the old one first (ADR-003).
---

## SRC-01 · The old site serves GET /api/social/tenders
> status: todo | priority: P0 | layer: core | size: M | phase: 2 | depends: ARC-01

Built in `I:\wamp64\www\Laravel6` on its own branch, following [specs/api-contract.md](../../specs/api-contract.md). The secret check follows the existing `gcs.secret` middleware.

- [ ] Answers only active, not expired tenders whose add date is between `since` and today (never a future add date), at most `limit`
- [ ] `access=free` (default): free tenders (`free = 1`), newest first; `access=paid`: paid tenders, highest deposit first, with `entity`, `deposit`, `document_price` and `details` always `null` (ADR-007)
- [ ] Every key of the contract is present; unknown values are `null`; a zero deposit or booklet price is `null`
- [ ] `public_url` is the site's `/s/{id}` link
- [ ] Without the key, or with a wrong one, the answer is `401`; the endpoint writes nothing
- [ ] Feature tests in the old project cover the cases of the contract's check list, including no hidden field in a paid item

#### Log
- 2026-11-23 [created]
- 2026-11-24 [note] Contract extended with `access=paid` for CNT-07 (ADR-007)

## SRC-02 · The new site serves the same endpoint
> status: todo | priority: P0 | layer: core | size: M | phase: 2 | depends: SRC-01

Built in `F:\Biztech\Projects\Tender\TenderEgypt` on its own branch, the same answer as SRC-01.

- [ ] Same filter on the new tables (`is_free`, `scopePublished()`, `due_date`), same `access` rules, order and limit
- [ ] The answer matches SRC-01 key for key; only `meta.system` is `new`
- [ ] `public_url` is `https://tenderegypt.com/s/{id}` with the id the old link used
- [ ] `TenderEGApi.openapi.yaml` documents it in the same commit, as that project's `CLAUDE.md` requires
- [ ] Feature tests in the new project cover the same cases

#### Log
- 2026-11-23 [created]

## SRC-05 · The old site serves GET /api/social/archive
> status: todo | priority: P1 | layer: core | size: S | phase: 2 | depends: SRC-01

Built in `I:\wamp64\www\Laravel6` with SRC-01's secret check, following [specs/api-contract.md](../../specs/api-contract.md) (ADR-008). Reads the `archives` row of the date.

- [ ] `?date=YYYY-MM-DD` answers the day's archive, or `404` when the archive of that date does not exist yet
- [ ] `tender_count` and the sector counts are counted from the day's active tenders, not copied from a stored total
- [ ] `public_url` is the site's archive link of that day
- [ ] Without the key the answer is `401`; the endpoint writes nothing; feature tests cover these cases

#### Log
- 2026-11-24 [created]

## SRC-06 · The new site serves the same archive endpoint
> status: todo | priority: P1 | layer: core | size: S | phase: 2 | depends: SRC-05, SRC-02

Built in `F:\Biztech\Projects\Tender\TenderEgypt` from `TenderArchive`, the same answer as SRC-05.

- [ ] The answer matches SRC-05 key for key for the same date; only `meta.system` differs; `public_url` is the new front end's `/archive/{year}/{month}/{day}`
- [ ] Old archive links (`/archive/{slug}`) reach the same day after the cutover (a redirect in the new system or its front end); on the cutover checklist next to FE-38
- [ ] `TenderEGApi.openapi.yaml` documents it in the same commit; feature tests cover the same cases

Assumption: `public_url` is allowed to differ between the two systems for the archive, since the pages differ; the contract check compares every other field.

#### Log
- 2026-11-24 [created]

## SRC-03 · Contract check between the two systems
> status: todo | priority: P1 | layer: core, infra | size: S | phase: 2 | depends: SRC-02, ENV-01

- [ ] `npm run contract:check` asks both systems with the same `since` (both `access` values) and the same archive date, and lists every tender and field that differs
- [ ] It exits non-zero on any difference except `meta.system`
- [ ] It opens one `public_url` on each system and reports when the link does not reach a tender page

#### Log
- 2026-11-23 [created]

## SRC-04 · Daily fetch at 07:00
> status: todo | priority: P0 | layer: core | size: S | phase: 3 | depends: SRC-01, ENV-01

- [ ] At 07:00 Cairo time the program asks `SITE_API_URL` for tenders since two days back and stores them
- [ ] The answer is validated against the contract; a malformed answer is refused and reported
- [ ] When the site does not answer it retries, then alerts the admin on Telegram

#### Log
- 2026-11-23 [created]
