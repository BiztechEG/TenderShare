# ADR-068: Approval closes 1 minute before a post's time

- Status: accepted
- Date: 2026-12-09
- Cards: APR-13, APR-03, APR-10, APR-12

## Context

APR-03 (S1, S2) closes approval of a post that waits for its time 30 minutes before it: a later approval is refused,
the target expires and the admin is alerted. A new time must leave those 30 minutes too. In the first live days
(2026-12-07 to 2026-12-09) the 09:00 digest and the 10:00 post passed their approval most days; the admin gave them a
new time, which could not be sooner than half an hour away. Nothing in the program needs the 30 minutes: it publishes
at the time itself (ADR-015), the publishing run and the expiry run every minute, and an approval and a publish never
race (one transaction claims a target, ADR-016).
The supervisor decided (S22): approval until a minute before the time, and a new time as soon as possible.

## Decision

- The tender, paid teaser, digest and educational post close for approval **1 minute** before their time
  (`APPROVAL_CLOSES_BEFORE_MINUTES = 1`); a story closes with its feed post (ADR-052). The archive post is unchanged:
  it goes out as soon as it is approved, until the end of its day (ADR-008).
- A new time is taken when its approval would still be open: with the time in whole minutes, the first one is two
  minutes after the current minute (at 10:13, 10:15; a story alone, a minute later). The engine gives it (`firstTime`, by
  the checks of the save the form makes, counting only the stories that save moves), and the board's time picker,
  which offers the quarter hours, offers that minute too and picks it when the post's own time is before it.
- Everything else in APR-03 stands: nothing is published without approval (ADR-003), the refusal is in the same
  transaction as the approval, an approval is for one revision, and an expired target alerts the admin.
- This replaces only APR-03's 30 minutes; the engine's rule per kind (`closesBefore`, ADR-017) stays as it is.

## Consequences

- A post can be approved almost to its time, and a post that passed its approval can go out a couple of minutes later.
- The admin has less warning: a post not approved is noticed at its time. APR-12's reminder, 30 minutes before the time,
  makes up for it.
- An approval given in the last seconds before the closing minute may land after it and be refused; the board's
  countdown shows the closing time.
