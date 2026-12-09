# ADR-069: The follow line is one link to the page listing every platform

- Status: accepted
- Date: 2026-12-09
- Cards: CNT-20, CNT-11

## Context

ADR-050 (CNT-11) ends every caption with "تابعنا كمان على: …", each other platform's name and link. With every
platform set the line is about 120 to 150 characters, and LinkedIn's company link opens only for a reader logged in.
A platform added later (the WhatsApp channel once it is announced) needs a `.env` change and a restart. The company
has a Linktree page, `https://linktr.ee/tenderegypt`, that lists them all. On 2026-12-09 (S21) the supervisor chose to
use it for the follow line only; the site's links stay as they are.

## Decision

- A setting, `FOLLOW_HUB`, takes the page's whole http or https address (otherwise the program does not start). Empty
  or unset, the line is ADR-050's.
- Set, every caption on Telegram, Facebook, LinkedIn and WhatsApp, of every kind of post (tender, paid teaser, digest,
  archive, educational), has the line "تابعنا على كل منصاتنا: <link>" in place of ADR-050's line, in the same place.
- Instagram keeps ADR-050's line with the account names, since a caption's links do not open there.
- The site's links (`/s/<id>`, `/s/a/<date>`, with `s=<platform>`) and the WhatsApp contact line do not change.
- This replaces only the line's text outside Instagram, when `FOLLOW_HUB` is set; the rest of ADR-050 stands (the
  place in the caption, the caption limits, the `FOLLOW_*` settings used on Instagram and when the page is not set).

## Consequences

- The line is about 50 characters, so the captions are shorter and a long tender that was passed over may fit.
- A platform added to the page shows in the line with no `.env` change or restart; the program does not read the page,
  so a wrong link on it is fixed on Linktree.
- The setting takes effect at the next start for posts made after it; posts already made keep their line (ADR-050).
- Clicks through the page are counted by Linktree, not by the site's `social_clicks`; the site's own links are counted
  as before.
