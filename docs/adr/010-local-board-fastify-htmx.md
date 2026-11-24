# ADR-010: The approval board is a local Fastify app with server-rendered HTML and htmx

- Status: accepted
- Date: 2026-11-24
- Cards: ENV-01, APR-01

## Context

ADR-002 left the board's web framework open. The supervisor also asked whether the board should live in the site's admin panel instead.

The program and its images live on the admin's machine, which the site's server cannot reach. A board inside the admin panel would need the program to upload every post and image to the site, plus new tables, pages and write endpoints in both site systems, moved again at the cutover. It would turn the read-only link of ADR-003 into a write path into the live database. Approving from anywhere, its one gain, is already given by the Telegram bot (APR-02).

## Decision

- The board is part of TenderShare and serves on `localhost` only.
- Fastify serves HTML rendered on the server; htmx handles the in-page actions (approve, reject, edit, swap). No front-end build and no SPA framework.

## Consequences

- No change to either site for the board; the site API stays read only.
- Only the admin's machine opens the board; approving away from it goes through the Telegram bot.
- If more people must approve from other machines later, that is a new decision.
