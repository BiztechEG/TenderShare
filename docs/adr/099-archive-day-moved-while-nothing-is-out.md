# ADR-099: An archive post with nothing out can move to another day, and still goes out once approved

- Status: accepted
- Date: 2026-12-23
- Cards: APR-19

## Context

ADR-098 lets an archive post whose approval passed take a time after its own day. While designing APR-19 two things
were left open. ADR-008 makes the archive post due as soon as it is approved, so its time does not hold it back: a
time on a later day would only move the last day it can be approved. And an archive post still waiting on its own day
could not be moved to the next day ("بعد آخر البوست") while one whose approval passed could. The supervisor decided on
2026-12-23 (AskUserQuestion): the archive still goes out as soon as it is approved ("يتنشر أول ما توافق"), and any
archive post not out yet can take another day ("أي أرشيف لسه ماتنشرش"). This extends ADR-098; ADR-098 stands.

## Decision

- **Still due once approved (ADR-008):** an archive post goes out as soon as it is approved, whatever its time. Its
  time picks the day: the last day it can be approved.
- **Another day while nothing is out:** an archive post with no platform publishing, published or unknown can be given
  a time on any day from today, for one platform or for all, whether its approval passed or not, and moved again
  later. Its end (`ends_at`) becomes the end (23:59) of the latest day among its waiting or approved platforms' times
  after the save. A time whose day has ended is refused, as any closed time.
- **Something out keeps its day:** an archive post with a platform publishing, published or unknown keeps its end;
  its other platforms take times within its own day only, as before.
- **On the board until decided:** an archive post with nothing out and a platform whose approval passed stays under
  "محتاج تدخلك" until it is given a time or removed, not only on the day it closed. One with something out leaves the
  board the next day, as before.
- **The wording (ADR-098):** a post whose end falls on a day after its archive's date says `يوم <weekday> <day> <month>`
  (for example `يوم الثلاثاء 22 ديسمبر`) instead of `النهارده`. The program rebuilds the caption, the alt text and the
  image (feed and story) when a save moves the end across that line, in the same change as the new time, so nothing
  approved carries the old wording. Yesterday's archive made today (ADR-088) is made with that wording too.

## Consequences

- Post 105 (2026-12-22) can go out on 2026-12-23 or later, saying its date, or be removed.
- An archive post moved to a later day can go out before that day too, the moment it is approved: its time on the
  board is not when it goes out.
- A rebuilt image is a new file; the old one stays on disk, as a regenerated image's does.
- The board only gives these times; the Telegram bot gives none, as today.
