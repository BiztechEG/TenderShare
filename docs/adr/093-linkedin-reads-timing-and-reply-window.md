# ADR-093: LinkedIn's reads keep 3 hours from the last one, and its comments get a reply up to 24 hours from their read

- Status: accepted
- Date: 2026-12-21
- Cards: ENG-09, ENG-04

## Context

Review batch 111 of ENG-09 (ADR-092) found that the 3 hours held only for the times picked, not for the reads made:
the program back at 12:55 read the missed 10:00 time and then 13:00 again. A time picked at 21:59 came after the
last check before 22:00, so no check could read it, and a read waiting for the browser behind a post being published
could open pages after 22:00. And with one read a day at a random time, a LinkedIn comment can first be seen up to
about 36 hours after it was written. ADR-079 replies only to comments of the last 24 hours, so such a question got no
reply and never reached the admin. The supervisor chose to count LinkedIn's 24 hours from the read.

## Decision

- **The times:** each is picked where a comments' check still comes before 22:00 (`COMMENTS_EVERY_MINUTES` before
  it). Two are 3 hours and one check apart, so a read made a check late is still 3 hours from the next.
- **The reads:** a read is never less than 3 hours after the day's last read. A time that comes sooner waits until
  then, before 22:00. The minute of the last read is kept with the times (`last` in `linkedin reads`). A read whose turn
  at the browser comes at 22:00 or later opens no page and is dropped. A read that started before 22:00 finishes its
  10 posts at most.
- **The replies:** a LinkedIn comment may get a reply up to 24 hours after the program read it (`kept_at`), not after
  it was written. Telegram, Facebook and Instagram comments, and the messages, still count from when they were
  written (ADR-079, ADR-081).
- The rest of ADR-092 and ADR-079 stays.

## Consequences

- A question in a LinkedIn comment gets its reply, or reaches the admin, even when it is read a day and a half after
  it was written. That reply can come that late.
- A time picked after a missed one can move to later in the day, and is dropped if that is past 22:00.
