# ADR-041: LinkedIn is published through the browser now, and moves to the official API once LinkedIn approves it

- Status: accepted
- Date: 2026-11-29
- Cards: PUB-04, PUB-09

## Context

PUB-04 publishes to the LinkedIn company page through the program's browser (ADR-002, ADR-040). While building it, Claude found that LinkedIn's own help pages forbid bots and browser automation that create or share posts, and that an account using them may be restricted ("Prohibited software and extensions", "Automated activity on LinkedIn"). The plan lists that risk; its answer so far is one post a day, only after approval, pauses, and no retry (ADR-016).

LinkedIn also has an official way to post as a company page: the Community Management API with the `w_organization_social` permission. Access is asked for in the Developer Portal: an approved use case, a verified business email and a verified organization. The first tier (Development) allows 500 calls an app a day, far above two posts a day. The member who authorizes the app needs an admin or content admin role on the page.

The options were the browser only, the API only (LinkedIn waits for approval, which may take long or be refused), or the browser now and the API once approved. The supervisor chose the last, on 2026-11-29.

## Decision

- PUB-04 builds the browser publisher as planned (ADR-040), with its safeguards: one post a day plus the archive (ADR-039), only after approval, human-like pauses, no retry.
- The supervisor asks LinkedIn for the Community Management API in parallel, for the company page.
- Card PUB-09 replaces the browser publisher with one on the official API once access is granted. It keeps the same publisher interface (ADR-032), so the engine, the board and the limits do not change.

## Consequences

- LinkedIn posting starts with PUB-04, but the risk of a restricted page stays until PUB-09 ships. Watching the page's health in the first weeks is the admin's.
- PUB-09 waits on LinkedIn's approval. If it is refused, the browser stays and PUB-09 records why.
- WhatsApp (PUB-05) is not affected: its channel has no comparable API for this use.
