# ADR-002: Node.js and TypeScript, running on the admin's Windows machine

- Status: accepted
- Date: 2026-11-23
- Cards: ARC-02, ENV-01

## Context

TenderShare is a background program: a daily job, image rendering, a small local web board, a Telegram bot and publishers, two of which drive a real browser (LinkedIn company page, WhatsApp channel). It does not run inside either site. The kit presets (`dotnet`, `laravel`, `nextjs`, `python`) did not fit: Next.js is more than a local board needs and does not host long-running jobs, and a second Laravel app would add PHP hosting for no gain.

The supervisor chose to run it on their own Windows machine, where the browser sessions for LinkedIn and WhatsApp stay logged in from the same machine and IP they use every day. The alternative, a VPS, runs around the clock but trips login checks for those sessions.

## Decision

- **Language and runtime:** Node.js LTS with TypeScript.
- **Where it runs:** the admin's Windows machine, started with Windows as a background service.
- **Storage:** SQLite, one file inside the program's data folder.
- **Images and browser publishing:** Playwright (HTML template → PNG; a saved browser profile for LinkedIn and WhatsApp).
- The full list lives in `CLAUDE.md` → Stack.

Left open, chosen in an ADR during ENV-01 before the skeleton is built: the web framework for the board, the Telegram bot library, the scheduler, the test runner, and how the Windows service is installed.

## Consequences

- Playwright serves two needs, rendering and browser publishing, so one browser dependency covers both.
- Publishing happens only while the machine is on. A post whose time passed while it was off is not published late (PUB-07).
- Instagram needs the image at a public URL, which a local machine does not provide (open question PUB-08).
- Nothing in the program is shared with the PHP sites; the only link between them is the API contract (ADR-003).
