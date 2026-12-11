# ADR-088: The archive is asked for every hour from ARCHIVE_FROM, that day and the next

- Status: accepted
- Date: 2026-12-11
- Cards: CNT-21

## Context

ADR-008 had the program ask for the day's archive every 30 minutes from 08:00 to 15:00 (`ARCHIVE_FROM`,
`ARCHIVE_UNTIL`), and give the day up after 15:00. On 2026-12-11 the archive came after 15:00 and no archive post was
made. The site publishes a day's archive late, sometimes the next day: Friday's often comes on Saturday, with
Saturday's. The supervisor asked (2026-12-11, CNT-21) to ask once an hour with no cutoff until the archive comes, the
same day or the next.

## Decision

- From `ARCHIVE_FROM` (08:00 by default) the program asks every hour, on the hour, to the end of the day, and at
  start. `ARCHIVE_UNTIL` is no longer read; one left in `.env` is named in the log at start, not refused.
- Each check asks for every day still waiting, the earliest first: yesterday's archive while it is undecided, then
  today's. A day is decided once it is posted, has too few tenders, or is given up, as before (ADR-008, ADR-025).
- Today is never given up. Yesterday is given up at the next day's last check (23:00), the admin told once, as
  `missing`; a day whose wait ended with no check after it (the program stopped) is given up at the next check.
- Yesterday's archive found today is posted with its own date and image folder; it is due at once like any archive
  post and is dropped at the end of the day it is made (today).
- A failure (a refusal, a broken answer, a post that could not be made) is told once for each archive day; each check
  tries again. Giving the day up is its own alert, as in ADR-008: a day that failed and was then given up tells the
  admin twice, first that it is tried again, then that it has no post (RV104-01).
- The rest of ADR-008 (the endpoint, the template, the minimum of tenders) and ADR-025 stand.

## Consequences

- An archive that comes in the afternoon, the evening or the next morning still gets its post.
- On Saturday two archive posts may come for approval: Friday's first, then Saturday's.
- The site is asked at most 2 times an hour while a day waits, about 32 calls a day at most, instead of 15.
- A day with no archive is told to the admin the next day at 23:00, not the same afternoon.
