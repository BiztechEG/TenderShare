# ADR-073: Approval before publishing can be turned off by a setting

- Status: accepted
- Date: 2026-12-10
- Cards: APR-15, APR-03, ENG-02

## Context

ADR-003 made the admin's approval a condition of every publication (APR-03), and ADR-059 let AI write captions and
images because the admin reads them before they go. The supervisor says approval was meant only until the program is
stable: afterwards posts, and the replies to comments and messages (ENG), go out by themselves and the admin fixes a
problem afterwards (S25). Decided by the supervisor, 2026-12-10, choosing a setting over removing approval now or after
the release.

## Decision

- **`APPROVAL` in `.env`**, `on` by default. With `on`, ADR-003's approval rule and APR-03 stand as they are.
- **With `off`:** a prepared post is approved by the program itself and published at its time; the same for the ENG
  replies. The board and the bot still allow an edit, a swap or a rejection before the time.
- **The admin's after-check:** each post is sent to the admin on Telegram as it is published, with its links and a
  delete button that asks first and then deletes it on every platform that allows it; where one does not, it says so
  with the link.
- **Only the approval line changes:** ADR-003's other rules stand (numbers and dates only from the API, no site
  database). With `off`, AI text goes out on its automatic checks only, so ADR-059's reliance on the admin's review no
  longer holds; a post failing a check still waits for approval.
- The kill switch (APR-04) stops everything in both modes.

## Consequences

- A wrong post can be public until the admin sees the copy and deletes it; a platform that cannot delete by API leaves
  it to the admin by hand.
- The checks on AI text carry more weight when approval is off: a new check is worth more than before.
- Turning approval back on is one setting and a restart (FIX-15's restart script).
