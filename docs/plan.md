# Plan

Phases, deliverables and gates of TenderShare. The board phases (`docs/board/cards/_phases.md`) use the same numbers. Where [specs/tendershare-plan.md](specs/tendershare-plan.md) numbers its phases differently, this file wins.

## Overview

```
0. Setup ─► 1. Architecture ─► 2. Site API ─► 3. Prepare and approve ─► 4. Publish ─► 5. Release ─► 6. Later
```

| # | Phase | Deliverables | Gate (to move on) or closing condition |
|---|---|---|---|
| 0 | Setup | Repository on GitHub with CI, the board, the program's skeleton (settings, log, local board with `/health`, logon task) | Repository, board and development environment ready. |
| 1 | Architecture | [architecture/overview.md](architecture/overview.md) with the engine and the tender idea kept apart (ADR-017), the ADRs it rests on, this plan with its estimate and risks | Main design choices recorded as ADRs and architecture notes; the supervisor approves them. |
| 2 | Site API | `GET /api/social/tenders` and `GET /api/social/archive` in both systems; the contract check command and its report | Both endpoints live in the old system (`Laravel6`), the same in the new one (`TenderEgypt`), and the contract check passing ([specs/api-contract.md](specs/api-contract.md)). |
| 3 | Prepare and approve | 07:00 fetch, selection (free, paid teasers, archive), captions, rendered images, the approval board, the Telegram approval bot, the approval rules and the kill switch | Every morning the day's posts, and the archive post once the day's archive appears, are on the board and on Telegram for approval; approval is recorded but nothing is published yet. |
| 4 | Publish | The five publishers, retries and no double posting, missed posts, the daily database backup, click tracking in both sites | Approved posts go out on time on every platform; failures alert, nothing is posted twice. Telegram first, then Facebook, Instagram, then the browser publishers. Click tracking in both sites (EXT-03) measures free posts and paid teasers. |
| 5 | Release | A release tag, `CHANGELOG.md`, the program installed on the admin's machine from README (PM-03) | A tagged release started at logon on the admin's machine (ADR-009); CHANGELOG and docs up to date. `BACKUP_DIR` off the machine moved to ENV-07 (ADR-085). |
| 6 | Later | Stories, weekly report, educational posts; approval that can be turned off (APR-15); replies to comments and messages (ENG-01 to ENG-06) | Started only when the supervisor asks; no gate. |

## Estimate

Made on 2026-11-26, after the architecture phase; ARC-03 added the same day (phase 1 from under 1 day to 1 day, the total unchanged). In working days: one working session a day.

| # | Phase | Work left | Estimate | Waits outside the estimate |
|---|---|---|---|---|
| 0 | Setup | PM-01 waits on the supervisor's reading only | done | |
| 1 | Architecture | ARC-03 (M), the engine and the tender idea kept apart | 1 day | the supervisor's approval |
| 2 | Site API | SRC-03 (S) | 1 to 2 days | the old site's branch deployed to the server, the new system's branches merged, its trial import run again with SRC-07's fix |
| 3 | Prepare and approve | 11 cards, 19 points | 5 to 10 days | the logo, the font, the approval bot (see below) |
| 4 | Publish | 9 cards, 15 points | 6 to 12 days | the Meta app and page token, the bot in the channel, one login each for LinkedIn and WhatsApp, the click tracking deployed on both sites |
| 5 | Release | PM-03 (M) | 1 to 3 days | a time on the admin's machine |
| | **Phases 1 to 5** | | **14 to 28 days** | |
| 6 | Later | 3 cards, 5 points; added 2026-12-10: APR-15 and ENG-01 to ENG-06, 7 cards, 13 points | 2 to 4 days; the added cards 4 to 7 days | the discussion group, the Meta permissions and any App Review |

Assumptions:

- **Size to time:** S = 1 point, M = 2, L = 4. Phases 0 to 2 so far: 17 points in 4 days, about 4 a day, with review and fixes. That work was mostly documents and two similar endpoints; the program's own work (rendering, the board, platforms) is slower, so the range runs from 4 points a day down to 2.
- **Phase 4 adds time per platform** for a real test post on a test channel or page and a fix after it; the browser publishers (PUB-04, PUB-05) are the least certain.
- **The supervisor reviews and tries each card the same day or the next.** A longer wait moves the dates, not the work.
- **Every card gets one Codex review batch and at most one small re-review.** Codex's weekly limit can push a review to its reset (see risks).
- **What the supervisor provides is ready when its phase starts** (table below). The time an outside party takes (Meta, the server deploy) is not inside the range.
- The cards and requirements are the ones on the board today; a new request gets its card and moves the estimate.

## What the supervisor provides

Never typed into a chat: secrets go straight into `.env` on the machine.

| Phase | What | For |
|---|---|---|
| 2 | Merge and deploy the old site's branch `SRC-01-social-tenders-api` on the server, with the API secret in its `.env`; push and merge the new system's branches; agree to running the new system's trial import again with SRC-07's fix (until then its copy still shows the old category merge) | SRC-03, and SRC-04 against real data |
| 3 | The logo as a transparent PNG; the font (Cairo or Tajawal) confirmed | CNT-03 |
| 3 | Confirm the tender types that are skipped: `استدراك` and `نتيجة` (confirmed 2026-11-26) | CNT-01 |
| 3 | An approval bot from @BotFather and the admin's chat ID | APR-02 |
| 4 | The bot added as an admin of the channel with posting rights; a private test channel | PUB-01 |
| 4 | A Meta app, full rights on the page, a long-lived page token, an Instagram business account linked to the page | PUB-02, PUB-03 |
| 4 | One login in the program's browser profile: the LinkedIn company page admin, then WhatsApp Web by QR code | PUB-04, PUB-05 |
| 4 | The click tracking change deployed on both sites | EXT-03 |
| 5 | The admin's machine: Node 22.18 or later, a release tag checked out, `.env` filled, a `BACKUP_DIR` off the machine (a cloud-synced folder or a drive kept apart from the PC) | PM-03 |
| 6 | The Telegram channel linked to a discussion group, with the bot an admin there | ENG-01 |
| 6 | The page token again with `pages_read_user_content`, `pages_manage_engagement`, `instagram_manage_comments`, `pages_messaging` and `instagram_manage_messages` (Meta may ask for App Review), from a user who can moderate the page (Meta's MODERATE task) | ENG-01, ENG-05 |

## Risks

| Risk | Impact | What we do about it |
|---|---|---|
| The new front end does not handle old `/s/{id}` links yet (its item FE-38) | Every link posted before the cutover answers 404 after it | Raise it on the cutover checklist; the contract check (SRC-03) also opens one `public_url` on the new system |
| Old archive links (`/archive/{slug}`) differ from the new site's (`/archive/{year}/{month}/{day}`) | Posted archive links break at the cutover | A redirect in the new system (SRC-06), on the cutover checklist next to FE-38 |
| LinkedIn or WhatsApp restricts the account for automated posting | The page or channel loses reach or is blocked | Post only after approval, one a day to start, human-like pauses; no retry, stop on the first failure and alert (ADR-016). LinkedIn's rules forbid it outright: move LinkedIn to its official Community Management API once granted (ADR-041, PUB-09) |
| LinkedIn restricts the account for automated comment replies (ENG-04) | The company page's publishing stops too (the same browser profile) | A small daily cap and pauses; a security check or restriction stops all LinkedIn work and alerts (ADR-076); to the API with PUB-09 |
| Meta asks for App Review for the comment and message permissions | Facebook and Instagram replies start late | Telegram replies first (ENG-01 to ENG-03 work without Meta); the supervisor asks for the permissions when ENG-01 starts |
| An AI reply gives a wrong number or a made-up answer | A wrong fact under the company's post | Numbers, dates and links only from the API, checked before it goes; `REPLY_APPROVAL` on by default; the admin can delete a reply (ADR-074, ADR-075) |
| Fewer free tenders a day than the posting count | Empty slots | Post fewer, never reach back past 48 hours (CNT-06); paid teasers widen the pool (CNT-07) |
| A paid teaser leaks what subscribers pay for | Lost subscription value | The site API never sends the hidden fields of a paid tender; tests in both sites and in the program (ADR-007) |
| A site page or Meta permission changes | A publisher fails | API publishers retry only when nothing was published, then mark failed and alert; browser publishers alert with a screenshot (ADR-016); nothing is posted twice (PUB-06) |
| The Meta app, page token or Instagram link takes longer than planned | Facebook and Instagram start late | Telegram first; the supervisor starts the Meta setup during phase 3; LinkedIn and WhatsApp do not depend on it |
| An unpublished Facebook photo's URL does not live long enough for Instagram | Instagram cannot fetch the image | Checked first in PUB-03 against Meta's documentation; the fallback is an upload endpoint in both sites, the alternative ADR-006 left |
| The old site's API is not deployed on the server when phase 3 starts | The 07:00 fetch cannot run against real data | Phase 3 builds against the local old site and recorded API answers; the deploy is listed above as the supervisor's |
| The admin's machine is off or logged off at a post's time | Posts go out late or not at all | Not published more than an hour late; back to the board for a new time (PUB-07); alerts on Telegram |
| The admin's machine or disk is lost | The posting history and external IDs are lost, tenders could be posted again | Daily copy to a `BACKUP_DIR` off the machine, checked once from there at the release (PM-03), and a restore that records posts made after the copy (ADR-014, ENV-04). A `BACKUP_DIR` on the PC's own disk would not cover this |
| Codex's weekly review limit runs out | A review waits up to a week | Small batches, usage checked before each, a batch can be set to run at the reset (`run-review.sh --at`) |
| GitHub Free does not enforce the rule for `main` | A merge without green checks or approval | Kept by hand: merge button squash only, checks green and the card's `[approved]` line before any merge (ADR-013) |
