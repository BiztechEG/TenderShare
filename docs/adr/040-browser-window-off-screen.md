# ADR-040: The browser publishers use a real Chromium window kept off the screen

- Status: accepted
- Date: 2026-11-29
- Cards: PUB-04, PUB-05

## Context

PUB-04 and PUB-05 publish through Playwright with the program's saved browser profile (`<DATA_DIR>/browser-profile/`, ADR-002, ADR-009), on the admin's PC while the admin works. There were three choices:

- a headless browser: the simplest, but easy for a site to tell from a person's, which can bring a new login or a restricted account;
- a visible window: the admin sees it post, but it opens over their work every day;
- a real window placed off the screen.

The supervisor chose the window off the screen, on 2026-11-29.

## Decision

- The LinkedIn and WhatsApp publishers start Chromium with the saved profile in a normal window (not headless), placed outside the visible screen, so the admin does not see it while it posts.
- The one-time login by hand (LinkedIn, then WhatsApp's QR code) opens the same profile in a visible window.

## Consequences

- To LinkedIn and WhatsApp the program looks like a person's browser on the admin's usual machine and IP (ADR-002).
- A window off the screen still needs the admin's session to be logged on, as the program already does (ADR-009).
- The exact steps on the page, the pauses, and how a failure is caught come with the LinkedIn publisher (PUB-04).
