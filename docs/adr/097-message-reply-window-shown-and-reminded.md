# ADR-097: A message's reply shows until when it can go, and is reminded once 2 hours before

- Status: accepted
- Date: 2026-12-21
- Cards: ENG-08

## Context

Meta lets the page answer a message only within 24 hours of the person's last message, and the program sends none in
its last 10 minutes (ADR-081). Replies 3 to 7 of the live program (three people, 2026-12-16 to 2026-12-18) were pressed
after that and were not sent: the admin's message gave no sign of the time left.

## Decision

- **Shown:** the bot's message of a reply the admin still decides (to approve, or to write) has the line
  `تقدر ترد لحد <time>`: Cairo time, 10 minutes before 24 hours from the person's newest message when the message was
  sent. A newer message from the person moves the real end later, never earlier, so the time shown is never too late.
- **Reminded:** a reply still `waiting` or `admin` 2 hours before that end (from the person's newest message at that
  moment) gets one alert to the admins (APR-11), with the person's name, the platform and the end. It is kept in
  `message_replies.reminded_at` (engine step 13), so it never comes twice, even after a restart.
- **None** for a reply decided (approved, written, left, sent), and none for a window that closed while the program was
  off: the late ones are marked first and get only ADR-081's late notice. A reminder moment missed while the program was
  off comes at the next check, while the window is open.
- The 2 hours are fixed in the code (`REMIND_BEFORE_MS`), not a setting. The comments' replies have no window and get
  neither.

## Consequences

- The admin sees each message's deadline and gets one warning before it passes.
- A reply reminded before the person wrote again is not reminded a second time for the moved window.
