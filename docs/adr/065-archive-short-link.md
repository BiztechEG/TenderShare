# ADR-065: The archive's link is a short `/s/a/<date>` link in both sites, its clicks counted and reported

- Status: accepted
- Date: 2026-12-05
- Cards: EXT-05, FIX-04, EXT-06, EXT-02

## Context

A tender's link in a post is short and tracked: `/s/<id>?s=<platform>` (EXT-03, ADR-036, ADR-037). The archive post's
link is the site's own archive page as `GET /api/social/archive` gives it in `public_url`: on the old site the long,
percent-encoded `/archive/<slug>`, on the new one `/ar/archive/<yyyy>/<mm>/<dd>`, with no `s=`, so its clicks are not
counted (S12). ADR-058 asks for every post link to be short. In the new system `/s/…` is answered by the website
(Next.js), which asks the backend's `api/legacy/resolve` (ADR-038); the website's part is the website developer's.

The supervisor chose on 2026-12-05:

- the API's `public_url` itself becomes the short link, rather than a new field or a link TenderShare builds;
- the archive's clicks are counted by `GET /api/social/clicks` and shown in the weekly report, in this card;
- the new website's part is FE-42, followed on FIX-04 with FE-40 (same developer, same kind of change).

## Decision

- **The link:** `/s/a/<YYYY-MM-DD>` on the site's short-link address (the old site's `app.url`, the new one's
  `app.short_url`, as for `/s/<id>`). `GET /api/social/archive` answers it as `public_url` in both systems.
- **Opening it:** the day's archive is the one the API takes (the lowest `id` of that date). When there is one, a click
  with `s=<platform>` (the five platforms of ADR-036) is recorded and the visitor sent on (302) to the day's archive page
  with `utm_source=<platform>&utm_medium=social`; without `s`, or with another value, the visitor is sent on and nothing
  is recorded. A date with no archive goes to the archive list, nothing recorded. A path that is not a date is not found.
  The new system: `api/legacy/resolve?type=archive&date=<YYYY-MM-DD>` (with `s`) answers the day's page and records the
  click; the website's `/s/a/<date>` calls it (FE-42).
- **Recording:** in the same `social_clicks` table: `tender_id` may be null, a new `archive_date` (date) names the
  archive, `access` is null for an archive; a row has a tender or an archive date, never both. The bot mark and the
  no-personal-data rule are ADR-037's.
- **Answering:** `GET /api/social/clicks` keeps `tenders` for tender clicks only and adds `archives`: one row per
  archive day and platform with a click in the range (by `clicked_at`, as for tenders), `{date, platform, clicks, bots}`,
  sorted by date then platform.
- **TenderShare:** the archive post's caption on each platform carries `public_url` with `s=<platform>` (`trackedUrl`,
  as for tenders); the weekly report shows the people's clicks on archive links per platform on their own line, and the
  bots' line counts the archive's bots too. An answer without `archives` (a site not updated yet) is still read, with no
  archive line; `contract:check` reports it as a difference.
- **Order:** TenderShare first (it reads both answers), then the old site, then the new one (ADR-003).

## Consequences

- Every post link is short and counted; the archive's long link in posts already out keeps working.
- `public_url` is the same address in both systems now, but `contract:check` still opens each system's link rather than
  comparing it; it follows the short link to a day's archive page (`…/archive/<day>`).
- The new system counts archive clicks only once the website ships FE-42 (FIX-04); until then its `/s/a/<date>` is not
  found, which blocks the move to the new system like FE-38 does.
- A site's `archives` list has no sector or access: the archive is every sector and free to see.
