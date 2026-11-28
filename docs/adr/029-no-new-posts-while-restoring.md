# ADR-029: No new posts while restoring, and what the restore page records

- Status: accepted
- Date: 2026-11-28
- Cards: ENV-06, CNT-08, CNT-10

## Context

ADR-028 stops publishing on a restored copy until the admin finishes the board's restore page. Review batch 26 (RV26-01, RV26-03) found three gaps in what the restore page settles:

- While the restore went on, the day's posts, the archive check and "swap" could still pick a tender, or make the day's archive, from what the copy knows. A tender posted after the copy is only known once the admin records it, so a post made meanwhile could repeat it after "done" (CNT-01).
- The page listed only the copy's approved and publishing targets. A target still waiting for approval in the copy may have been approved and published after it.
- The page recorded only tenders, so a day's archive posted after the copy would be made again.

Claude decided this while triaging batch 26, as the fix the review asked for, on 2026-11-28. It adds to ADR-028 without changing it.

## Decision

- **Nothing new while restoring:** the engine refuses to make a post or swap an item while the database is a restored copy. The day's posts and the archive check wait quietly. Once the restore is done, the day-posts job's next run (every 15 minutes) makes the day. The archive check's next run in its window makes the archive, unless the window has passed.
- **Every unsettled target is listed:** the restore page lists the copy's targets that are prepared, approved, publishing, failed or unknown. Any of them can be recorded as published with its link.
- **No duplicate records:** a new record is refused when a listed post of the copy is built on the same item for the same platform. The admin records that post from the list, or rejects it first.
- **"Not published" never undoes a platform ID:** "not published" is refused for a publishing target that already has a platform ID, which means it went out (ADR-016).
- **The idea says what a record is built on:** the idea gives the restore page its item kinds, each with how to read its IDs. For tenders, a whole number, with Arabic or Persian digits read as ASCII. For the archive, its day (YYYY-MM-DD). Anything else is refused.
- **A recorded archive counts:** a day's archive recorded on the page counts as done for the archive check.

## Consequences

- Restoring during the day delays that day's posts until "done". The posts that can no longer make their approval deadline are dropped as on any late start (CNT-10).
- An archive window that passes while restoring alerts that no archive post was made, as when the program is stopped.
- A new item kind in a future idea needs its own restore-page entry. Otherwise its posts cannot be recorded, only the copy's own.
