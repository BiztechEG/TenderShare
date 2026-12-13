# ADR-091: The board shows the program's browser on the screen, through the same queue

- Status: accepted
- Date: 2026-12-13
- Cards: PUB-11, PUB-04, PUB-05

## Context

The program's browser profile (LinkedIn company page, WhatsApp channel) opens off the screen (ADR-040), one work at a
time (ADR-042, ADR-083). Logging it in is `npm run browser:login -- linkedin|whatsapp`, run with the program stopped,
because one profile can be open in one place only. On 2026-12-13 the WhatsApp posts failed (FIX-21), and the supervisor
had no way to see the channel as the program sees it, or to log in, without code (S27). Three choices:

- a screenshot on demand: no window, but nothing can be clicked, so no QR code scan or login;
- a second profile for the admin: it would not be the program's session, which is what fails;
- the program's own profile, opened on the screen by the program, between its other browser works.

The supervisor asked for the best way, with no hurry (S27).

## Decision

- The board has a page, "متصفح البرنامج" (`/browser`), with a button per browser platform set up (WhatsApp Web; the
  LinkedIn company page's admin page), shown even when the platform's switch is off.
- A button asks the program's browser to show its profile in a normal window on the screen, on that platform's page.
  It is a work in the same queue as the publishers and the LinkedIn comments: it waits for a work in progress, and the
  works asked while it is open wait for it. One window at a time.
- The window closes when the admin closes it, from the page's close button, or after 15 minutes, whichever comes
  first; then the next work in the queue goes on. While it waits its turn, the board can drop it.
- The page shows the window's state (closed, waiting, open until HH:MM) and updates itself while it is not closed; it
  says why the last window closed or could not open. Telegram, Facebook and Instagram go through their APIs and have
  no browser, which the page says.
- The QR code, LinkedIn login and LinkedIn block alerts point to this page first. `npm run browser:login` stays, for
  when the program is stopped.
- This extends ADR-040 (the window is off the screen while the program works in it); the rest of ADR-040 stands.

## Consequences

- The admin sees exactly what the program sees, and logs it in, without stopping it or typing a command.
- A post or a comments read due while the window is open waits, at most 15 minutes and the time to close: within the
  hour a post may be late (PUB-07). A post due just before its time runs out may still miss it.
- While the window is asked for or open, a LinkedIn or WhatsApp target that falls due is not claimed: it stays
  `approved` and the next run after the close sends it, so a restart meanwhile never leaves it `unknown` (RV107-01).
  LinkedIn's comments are not read and its replies and hides wait for a later check, instead of queueing behind it.
- A window cancelled while it opens is closed at once, and never overwrites a window asked again since (RV107-02).
- What the admin does in the window (a click, a message) is theirs: the program does not watch or log it.
