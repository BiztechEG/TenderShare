# ADR-063: The sites answer the clicks as rows per tender; the weekly report sums them, bots on one line

- Status: accepted
- Date: 2026-12-05
- Cards: EXT-06, EXT-02, CNT-18

## Context

EXT-03 records a post's click in each site's `social_clicks` (ADR-037, ADR-038), and ADR-056 left the clicks out of the
weekly report until both sites answer them through `GET /api/social/clicks`; TenderShare never reads a site's database
(ADR-003). EXT-06 asks for the clicks over a date range per platform and per sector, free and paid apart, bots apart, and
per tender so CNT-18 can compare the designs (ADR-060). The answer must be the same in both systems, the old one first.

The supervisor chose on 2026-12-05: rows per tender that TenderShare sums, rather than sections summed by the sites; and
in the report the people's clicks per platform and per sector with the bots on one line.

## Decision

- **Request:** `GET /api/social/clicks?from=YYYY-MM-DD&to=YYYY-MM-DD`, the same secret, limit and guard as the other
  `api/social/*` endpoints. Both dates are required and inclusive, Cairo dates of `clicked_at`; `to` before `from`, or a
  range over 92 days, is a `422`. Read only.
- **Answer:** `data.from`, `data.to` and `data.tenders`: one row per tender, platform and access that has a click in the
  range, `{ id, sector, platform, access, clicks, bots }`.
  - `clicks` counts the rows with `is_bot` false, `bots` the rows with it true; a row has at least one of them.
  - `access` is the one recorded at the click (ADR-037), so a tender that changed between free and paid has two rows.
  - `sector` is the tender's sector now, by the rules of `GET /api/social/tenders` (spaces folded; in the new system
    Arabic, or English when the Arabic is empty); `null` when it has none or the tender is gone.
  - Sorted by `id`, then `platform`, then `access`, so the two answers compare row by row.
  - `meta` as in the other endpoints: `system` is `legacy` or `new`, the only difference allowed with `generated_at`.
- **The sites only count; TenderShare sums.** The per-platform, per-sector and per-design numbers are built by the
  program from the rows, so the two PHP systems keep the least logic to keep identical.
- **Weekly report (EXT-02):** the same Sunday-to-Saturday week as the posts. Per platform the people's clicks, free and
  paid apart; per sector the people's clicks; then one line with the bots' opens, not counted. It names the system that
  answered (`meta.system`). A site that does not answer does not hold the report back: it goes out with the posts and a
  line that the clicks could not be read this week.

## Consequences

- One endpoint answers the report and CNT-18 alike; a new view of the clicks needs no site change.
- The answer grows with the tenders clicked in the range: small at this volume (a few hundred rows a week at most).
- Until the new system's website ships FE-40 (FIX-04), the new system answers with no rows for its website's clicks; the
  report names the system, so a week with none there is read for what it is.
- Each system counts only the clicks it recorded (ADR-037), so the two answers differ in their counts by design.
  `npm run contract:check` asks both over the same range (`--since` to today) and fails on an answer that breaks the
  contract or on a tender both answer with different sectors; different counts are shown, not failed. The two sector
  moves of the import (ADR-011) are allowed and listed: a row has no category, so the sectors alone are matched
  ("كتب وأدوات مكتبية" or none on legacy, "أجهزة حاسب وبرمجيات" on new, under either name).
- The range is at most 92 days, so the check asks the last 92 days when `--since` is further back.
