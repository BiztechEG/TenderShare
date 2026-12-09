# ADR-071: The clicks report is a board page the idea adds, read live from the site

- Status: accepted
- Date: 2026-12-09
- Cards: EXT-07

## Context

The weekly report (EXT-02, EXT-06, CNT-18) gives the week's clicks once a week on Telegram. The supervisor wants them
inside the program, link by link, for a range of days (S23). The board is the engine's (ADR-010) and imports nothing of
the tender idea (ADR-017), while the clicks, the tenders and the posts' looks are the idea's.

## Decision

- **The idea adds its own read-only pages to the board:** `startProgram` takes `pages`, made once the posts exist as
  `actions` is, each a path, a title and a function that gives the page's body (and its style) from the query; the
  board serves it in its own frame, links it in the header after the history, and shows an unexpected failure as a line
  on the page with the details in the log.
- **`/clicks` ("الإحصائيات")**, for a range of Cairo days (the last 7 by default, at most 92 as the API takes), asks
  `GET /api/social/clicks` each time it opens (ADR-003, ADR-063); nothing new is stored. When the site does not answer,
  the page says so and shows no number.
- **One counting for the report and the page:** the clicks per tender post, per look (ADR-064, over the range in place
  of the week), per platform, per sector and the bots are counted in one place (`src/tenders/clicks.ts`), and each only
  writes them its own way. A click no tender post of the range takes (an older post's, or from a platform the post did
  not go out on) is listed per tender apart; Telegram's digest clicks stay on their own line.

## Consequences

- Opening the page costs one site request; a site that is slow or down makes only this page wait (the request's limit).
- Another page of the idea needs no change in the engine.
- The page's numbers for a Sunday-to-Saturday range are that week's report's.
