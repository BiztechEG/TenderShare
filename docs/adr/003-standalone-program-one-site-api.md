# ADR-003: A standalone program fed by one API contract in both site systems

- Status: accepted
- Date: 2026-11-23
- Cards: ARC-01, SRC-01, SRC-02, SRC-03, APR-03

## Context

The first specification ([claude.ai artifact](https://claude.ai/artifact/8v6mb88XiBUqEABBkXDEKG)) built the social publishing inside the site's Laravel project, reading the database directly. The supervisor wants a separate program they can run on its own, mostly automatic.

The site exists twice: the old system (`I:\wamp64\www\Laravel6`, Laravel 9) is live, and the new one (`F:\Biztech\Projects\Tender\TenderEgypt`, Laravel API with a Next.js front end) replaces it at the cutover. Their tender tables differ (`free`/`deposit`/`end_date` against `is_free`/`insurance_value`/`due_date`). The supervisor's rule: every change to the site is made in the old system first, then the same way in the new one, so everything works after the move.

Options were a read-only database user, the existing public API, or a dedicated endpoint. The supervisor chose an API. The public API hides the issuing entity from visitors and limits signed-in accounts to 6 tender pages a minute, so it does not fit.

## Decision

- TenderShare is a standalone program. It never connects to a site database.
- Each site serves one read-only endpoint, `GET /api/social/tenders`, behind a secret key, with the response defined in [../specs/api-contract.md](../specs/api-contract.md). The two answers are identical except `meta.system`.
- The program reads the site's address from `SITE_API_URL`; the cutover changes that one setting.
- A contract check compares both systems' answers before and after the cutover.
- Posts link to `public_url`, which both systems build as `https://tenderegypt.com/s/{id}`, so links already posted keep working after the move.
- Nothing is published without the admin's approval (board or Telegram bot).
- Numbers and dates in captions and images come only from the API.

## Consequences

- Any new field the program needs is a change in both systems, the old one first, plus a contract version note.
- The program does not depend on how either system stores tenders.
- The new front end must handle old `/s/{id}` links before the cutover (its item FE-38), or every posted link answers 404 after the move.
- Click tracking per platform needs `/s/{id}` to accept the platform, again in both systems (EXT-03).
