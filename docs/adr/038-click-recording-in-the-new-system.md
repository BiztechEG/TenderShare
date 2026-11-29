# ADR-038: In the new system the backend records a post's click and the website forwards it

- Status: accepted
- Date: 2026-11-29
- Cards: EXT-03

## Context

ADR-037 has `/s/{id}?s=<platform>` record a click in `social_clicks` and forward with `utm_source`, the same in both
systems (ADR-003). In the old site one controller does both. In the new system the website (Next.js, its own
developer) answers `/s/{id}`: its server asks the backend's `GET api/legacy/resolve?type=short&id={id}`, caches a `200`
for a day and answers the visitor with a `301` (the new system's FE-38). So the backend never sees the visitor, a cached
answer would record nothing, and a browser keeps a `301` and does not come back on the next click.

The supervisor chose on 2026-11-29: the backend records, and the website gets a change request.

## Decision

- **Backend (TenderEgypt):** `api/legacy/resolve` takes an optional `s`. With `type=short`, a tender the public may see
  and an `s` that is one of the five platforms, it records one row in `social_clicks`: the same table, columns and rules
  as ADR-037 (`access` from the tender's `is_free` flag, the API's rule). Its answer then carries
  `data.query` = `utm_source=<platform>&utm_medium=social`, and `Cache-Control: no-store`.
  - Any other `s` is ignored, never a `422`: the website treats a `422` as a `410`.
  - The visitor's User-Agent is `X-Visitor-User-Agent`, taken only with the website's `X-Frontend-Key`
    (`TenderGuardContext`, as the tender guard does); without the key, the request's own User-Agent.
  - Every other answer stays as it is today.
- **Website (change request FE-40 in the new system's `docs/plans/port-from-laravel6-fe-changes-2.md`):** for
  `/s/{id}` with `s`, pass `s` on, send the visitor's User-Agent as `X-Visitor-User-Agent` with `X-Frontend-Key`,
  do not cache the call, and answer with a `302` (not a `301`) to `/ar/{path}?{query}`. `/s/{id}` without `s` stays as
  FE-38 says.
- **Until the website does FE-40,** the new system forwards TenderShare's links as before and records nothing. The old
  site records from now on.

## Consequences

- EXT-03's "records the click in both systems" is met for the new system only once FE-40 ships; the card says so.
- The resolve budget (30 a minute per address) also limits clicks from one address: enough for people, and a bot
  hammering one address is not worth counting.
- A tracked link is answered with a `302` and a plain one with a `301`, so search engines still move old links for good.
