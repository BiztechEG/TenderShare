# Decisions (ADR)

One file per decision. Format: [../conventions.md](../conventions.md) §4. New decision: `/devflow:decision`, or copy [000-template.md](000-template.md).

| ADR | Title | Status | Date |
|---|---|---|---|
| [ADR-001](001-record-decisions.md) | Record decisions as ADRs | accepted | 2026-11-23 |
| [ADR-002](002-node-typescript-stack.md) | Node.js and TypeScript, running on the admin's Windows machine | accepted | 2026-11-23 |
| [ADR-003](003-standalone-program-one-site-api.md) | A standalone program fed by one API contract in both site systems | accepted | 2026-11-23 |
| [ADR-004](004-delivery-github-squash.md) | GitHub, squash merge, no coverage minimum | accepted | 2026-11-23 |
| [ADR-005](005-entity-name-setting.md) | The entity name in posts is a setting, real name by default | accepted | 2026-11-24 |
| [ADR-006](006-instagram-image-via-unpublished-facebook-photo.md) | Instagram takes its image from an unpublished Facebook photo | accepted | 2026-11-24 |
| [ADR-007](007-paid-teaser-fields-hidden-by-the-site.md) | Paid-tender teaser posts, with the hidden fields removed by the site itself | accepted | 2026-11-24 |
| [ADR-008](008-daily-archive-post-and-second-endpoint.md) | A daily archive post, fed by a second read-only endpoint | accepted | 2026-11-24 |
| [ADR-009](009-runtime-and-tools.md) | Started at logon by Task Scheduler; grammY, Vitest, croner and better-sqlite3 | accepted | 2026-11-24 |
| [ADR-010](010-local-board-fastify-htmx.md) | The approval board is a local Fastify app with server-rendered HTML and htmx | accepted | 2026-11-24 |
| [ADR-011](011-new-site-category-sectors.md) | One copier category under computers on the new site; two known sector differences | accepted | 2026-11-24 |
| [ADR-012](012-ci-github-actions-windows.md) | CI on GitHub Actions, on Windows, running delivery.checks | accepted | 2026-11-25 |
| [ADR-013](013-main-rule-not-enforced-on-free-plan.md) | The rule for main is kept by hand; GitHub Free does not enforce it | accepted | 2026-11-25 |
| [ADR-014](014-daily-database-backup.md) | A daily copy of the database to a folder set in the settings | accepted | 2026-11-26 |
| [ADR-015](015-facebook-published-at-its-time-by-the-program.md) | Facebook posts are published at their time by the program, not scheduled inside Facebook | accepted | 2026-11-26 |
| [ADR-016](016-retry-policy-per-publisher.md) | Retries per publisher; an unknown result is never retried by itself | accepted | 2026-11-26 |
| [ADR-017](017-engine-and-tender-idea-apart.md) | The core engine and the tender idea kept apart in one repository | accepted | 2026-11-26 |
| [ADR-018](018-caption-with-no-type-says-operation.md) | A caption with no tender type says "عملية" | accepted | 2026-11-26 |
| [ADR-019](019-npm-install-scripts-off.md) | npm install scripts are off | accepted | 2026-11-26 |
| [ADR-020](020-malformed-tender-left-out.md) | A malformed tender is left out; the whole answer is refused only for its shape or a leak | accepted | 2026-11-27 |
| [ADR-021](021-old-tender-page-asks-visitor-to-log-in.md) | The old site's tender page asks a visitor to log in, and the contract check accepts it | accepted | 2026-11-27 |
| [ADR-022](022-feed-orange-from-logo.md) | The feed design's orange is the logo's | accepted | 2026-11-27 |
| [ADR-023](023-daily-image-from-openai.md) | Each day's post image comes from OpenAI's image API, with the sector library as the fallback | accepted | 2026-11-27 |
| [ADR-024](024-paid-teaser-place-fallback-caption.md) | Every third post is a paid teaser, each kind fills in for the other, and the teaser caption speaks of an opportunity | accepted | 2026-11-27 |
| [ADR-025](025-archive-post-platforms-and-caption.md) | The archive post goes to every platform, with a list caption | accepted | 2026-11-27 |
| [ADR-026](026-openai-image-model-quality-and-fallback.md) | The post image uses gpt-image-2 at medium quality; a failure pauses the API and the board names the fallback | accepted | 2026-11-28 |
| [ADR-027](027-kill-switch-sources-and-held-posts.md) | The kill switch: the board and `KILL_SWITCH` in `.env`, either stops, kept over a restart; posts it held follow PUB-07 | accepted | 2026-11-28 |
| [ADR-028](028-backup-folder-default-and-restored-copy.md) | Copies go to `<DATA_DIR>/backups` when `BACKUP_DIR` is not set (with a warning); each copy marks itself, and a restored copy stops publishing until the restore page is done (ENV-06) | accepted | 2026-11-28 |
| [ADR-029](029-no-new-posts-while-restoring.md) | No post is made or swapped while restoring; the restore page lists every unsettled target and records the idea's item kinds (tenders, the archive day) | accepted | 2026-11-28 |
| [ADR-030](030-missed-posts-expire-with-a-reason.md) | A post approved and more than an hour past its time becomes `expired` with the reason `missed` and a note on the board; `due`, `claim` and `expire` all check it; archive posts are exempt (PUB-07) | accepted | 2026-11-28 |
| [ADR-031](031-missed-posts-stay-on-the-board.md) | A missed post stays on the board until the admin gives it a new time or takes it off ("شيله", the post's reject) (PUB-07, RV28-01) | accepted | 2026-11-28 |
| [ADR-032](032-telegram-channel-publisher-and-digest.md) | One publisher interface and a minute's run; no retries until PUB-06 (refused: `failed`, maybe sent: `unknown`); the link is the external ID; `TELEGRAM_CHANNEL`; the 09:00 digest is a text message of the day's best free tenders (PUB-01) | accepted | 2026-11-28 |
| [ADR-033](033-retries-in-the-publishing-run.md) | Retries run in the engine's publishing run (1 and 5 minutes, `posts.retry` checks the kill switch); a run never blocks the next; the stop cuts off waiting retries; a target found `publishing` at start is `unknown`; the board settles failed and unknown targets (PUB-06) | accepted | 2026-11-28 |
| [ADR-034](034-facebook-page-publisher.md) | Facebook: one multipart upload to `/{page-id}/photos` (`published=true`, the token in the body), the link from `post_id`; a 4xx with Meta's error is nothing published, a 5xx or a timeout is unknown; `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_TOKEN`, `FACEBOOK_GRAPH_VERSION` (v26.0) (PUB-02) | accepted | 2026-11-28 |
| [ADR-035](035-instagram-publisher.md) | Instagram in four steps with the page token: Meta's limit asked first, an unpublished page photo's URL, a container waited until ready, then `media_publish`; nothing public before the last step, so earlier failures are nothing published; the photo URL's lifetime does not matter (ADR-006 stands); the engine's daily limit moves to PUB-04 (PUB-03) | accepted | 2026-11-28 |
| [ADR-036](036-platform-in-post-links.md) | Every tender link in a post is `public_url` with `?s=<platform>` (each platform's caption, and `s=telegram` in the digest); the archive link stays as it is; EXT-03 is reviewed in three small batches on one branch (EXT-03) | accepted | 2026-11-28 |
| [ADR-037](037-click-recording-in-the-sites.md) | `/s/{id}` with a known `s` records a row in `social_clicks` (tender, platform, free or paid from the tender, a bot mark from the User-Agent, no personal data) and forwards with `utm_source=<platform>&utm_medium=social`; a failed record never stops the forward; the same in both systems (EXT-03) | accepted | 2026-11-28 |
| [ADR-038](038-click-recording-in-the-new-system.md) | In the new system the backend records the click in `api/legacy/resolve` (`type=short` with `s`, the visitor's User-Agent from `X-Visitor-User-Agent` with `X-Frontend-Key`) and answers `data.query`; the website (change request FE-40) passes `s` on, never caches the call and answers a `302` with the utm query (EXT-03) | accepted | 2026-11-29 |
| [ADR-039](039-daily-limit-per-platform.md) | A daily limit per platform (`DAILY_LIMIT_<PLATFORM>`: LinkedIn and WhatsApp 2, Instagram 10, none for Telegram and Facebook) counts every post of the Cairo day that is approved or reached publishing, the archive and restore records too; approving past it is refused; one held back when its time comes waits on the board for a new time like a missed post; a limit the day's posts do not fit under stops the start (PUB-04) | accepted | 2026-11-29 |
| [ADR-040](040-browser-window-off-screen.md) | The LinkedIn and WhatsApp publishers use a real Chromium window with the saved profile, kept off the screen; the one-time login opens it visible (PUB-04, PUB-05) | accepted | 2026-11-29 |
| [ADR-041](041-linkedin-browser-now-api-later.md) | LinkedIn forbids browser automation that posts; PUB-04 builds the browser publisher with its safeguards now, the supervisor asks for the Community Management API (`w_organization_social`) in parallel, and PUB-09 swaps in an API publisher behind the same interface once it is granted (PUB-04, PUB-09) | accepted | 2026-11-29 |
| [ADR-042](042-linkedin-publisher-steps.md) | The LinkedIn publisher drives the page admin composer by English role names kept in one table, one browser work at a time; a failure before Post is `failed`, after it `unknown`, each with a screenshot saved on the target and named in the alert (PUB-04, PUB-05) | accepted | 2026-11-29 |
| [ADR-043](043-whatsapp-publisher-steps.md) | The WhatsApp publisher drives WhatsApp Web by English role names in one table: the channel by its exact name (`WHATSAPP_CHANNEL`), the image then the caption line by line with Shift+Enter, Send after the kill switch; an update is `published` only once it shows as delivered, and WhatsApp Web's address stands in for its link (PUB-05) | accepted | 2026-11-29 |
