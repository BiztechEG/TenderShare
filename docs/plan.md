# Plan

Phases, deliverables and gates of TenderShare. The board phases (`docs/board/cards/_phases.md`) use the same numbers.

## Overview

```
0. Setup ─► 1. Architecture ─► 2. Site API ─► 3. Prepare and approve ─► 4. Publish ─► 5. Release ─► 6. Later
```

| # | Phase | Gate (to move on) or closing condition |
|---|---|---|
| 0 | Setup | Repository, board and development environment ready. |
| 1 | Architecture | Main design choices recorded as ADRs and architecture notes; the supervisor approves them. |
| 2 | Site API | `GET /api/social/tenders` and `GET /api/social/archive` live in the old system (`Laravel6`), the same in the new one (`TenderEgypt`), and the contract check passing ([specs/api-contract.md](specs/api-contract.md)). |
| 3 | Prepare and approve | Every morning the next day's posts appear on the board and on Telegram for approval; nothing is published yet. |
| 4 | Publish | Approved posts go out on time on every platform; failures alert, nothing is posted twice. Telegram first, then Facebook, Instagram, then the browser publishers. Click tracking in both sites (EXT-03) measures free posts and paid teasers. |
| 5 | Release | A tagged release running as a service on the admin's machine; CHANGELOG and docs up to date. |
| 6 | Later | Stories, weekly report, educational posts. |

## Estimate

Filled in after the architecture phase: a range per phase, and the assumptions it rests on.

## Risks

| Risk | Impact | What we do about it |
|---|---|---|
| The new front end does not handle old `/s/{id}` links yet (its item FE-38) | Every link posted before the cutover answers 404 after it | Raise it on the cutover checklist; the contract check (SRC-03) also opens one `public_url` on the new system |
| LinkedIn or WhatsApp restricts the account for automated posting | The page or channel loses reach or is blocked | Post only after approval, one a day to start, human-like pauses; stop on the first failure and alert |
| Fewer free tenders a day than the posting count | Empty slots | Post fewer, never reach back past 48 hours (CNT-06); paid teasers widen the pool (CNT-07) |
| Old archive links (`/archive/{slug}`) differ from the new site's (`/archive/{year}/{month}/{day}`) | Posted archive links break at the cutover | A redirect in the new system (SRC-06), on the cutover checklist next to FE-38 |
| A paid teaser leaks what subscribers pay for | Lost subscription value | The site API never sends the hidden fields of a paid tender; tests in both sites and in the program (ADR-007) |
| A site page or Meta permission changes | A publisher fails | Each publisher retries, then marks failed and alerts (PUB-06); nothing is posted twice |
