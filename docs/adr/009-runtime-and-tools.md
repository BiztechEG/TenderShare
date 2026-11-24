# ADR-009: Started at logon by Task Scheduler; grammY, Vitest, croner and better-sqlite3

- Status: accepted
- Date: 2026-11-24
- Cards: ENV-01, APR-02, PUB-04, PUB-05, PUB-07

## Context

ADR-002 left open, for ENV-01: how the program is started on Windows, the Telegram library, the scheduler and the test runner. The board's web framework is decided separately.

A Windows service runs in its own session, apart from the logged-in user. The LinkedIn and WhatsApp publishers drive a browser with the admin's saved sessions, and WhatsApp may need its QR code scanned on screen; both work poorly from a service.

## Decision

- **Start:** a Task Scheduler task runs the program hidden when the admin logs in, under the admin's account, and restarts it if it stops. This is how ADR-002's "background service" is met.
- **Telegram:** grammY.
- **Tests:** Vitest.
- **Scheduling:** croner for the fixed daily jobs (07:00 fetch, 09:00 Telegram message, the archive checks). Post times live in SQLite, and a one-minute tick publishes what is due, so a restart loses nothing and PUB-07 can see what was missed.
- **SQLite access:** better-sqlite3.

## Consequences

- Nothing runs until the admin logs in after a restart; the missed-post rule (PUB-07) covers that time.
- The browser publishers use the admin's desktop session, so a QR code or a login check can be handled on screen.
- Install and removal of the task are scripted and described in `README.md` (ENV-01).
