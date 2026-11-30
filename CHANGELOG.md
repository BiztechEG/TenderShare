# Changelog

All notable changes to TenderShare. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow [Semantic Versioning](https://semver.org/). Each version is a Git tag (`vX.Y.Z`); entries name their card IDs.

## [Unreleased]

The first release (PM-03). Every setting it reads is in `.env.example`.

### Added
- The program runs on the admin's Windows machine, started hidden at logon by the Task Scheduler and again within 5 minutes if it stops, with its approval board on `http://127.0.0.1:4300` and `/health` (ENV-01, ENV-05).
- The day's tenders are fetched at 07:00 from the site's `GET /api/social/tenders`, the same in the old and the new system; a malformed tender is left out, not the whole answer (SRC-01, SRC-02, SRC-04, SRC-08).
- The day's posts are made after the fetch: free tenders never posted before, with paid-tender teasers in between, captions from the approved template, and images drawn from an HTML design with a sector library picture or one made by OpenAI's image API (CNT-01, CNT-02, CNT-03, CNT-04, CNT-07, CNT-09, CNT-10).
- The daily archive post, once the day's archive appears on the site's `GET /api/social/archive` (SRC-05, SRC-06, CNT-08).
- Approval on the board and through the Telegram bot; nothing is published without it, approval closes 30 minutes before a post's time, and a kill switch stops all publishing (APR-01, APR-02, APR-03, APR-04).
- Publishing at the set times to the Telegram channel, the Facebook page and the Instagram account through their official APIs, and to the LinkedIn company page and the WhatsApp channel through the program's own browser (PUB-01, PUB-02, PUB-03, PUB-04, PUB-05).
- Retries and alerts for a failed post, never a post sent twice, and posts missed while the machine was off (PUB-06, PUB-07).
- Each platform's caption limits checked before a post is offered for approval (FIX-01).
- A daily copy of the database to `BACKUP_DIR`, and a restore page; a restored copy publishes nothing until the admin has recorded what went out since it was made (ENV-04, ENV-06).
- Click tracking: each post's link goes through the site's `/s/{id}?s=<platform>`, which records the click (EXT-03).
- The contract check between the two systems: `npm run contract:check` (SRC-03).

### Sites
These changes are in the sites' own repositories, not in TenderShare:
- The old system (`Laravel6`) and the new one (`TenderEgypt`) serve the two endpoints above, and the new system's import keeps the old sectors (SRC-01, SRC-02, SRC-05, SRC-06, SRC-07).
- Click tracking on both, recorded in `social_clicks`; the new system's website still has to pass the click on (EXT-03, FIX-04).
- The old site lets LinkedIn's preview bot through, so a LinkedIn post's link has a preview (FIX-02, ADR-045).
