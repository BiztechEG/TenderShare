# ADR-092: LinkedIn's comments are read once or twice a Cairo day, at random times

- Status: accepted
- Date: 2026-12-21
- Cards: ENG-09, ENG-04

## Context

ADR-083 reads the comments on the LinkedIn page's posts in the program's browser at each comments' check: a post under
a day old at most every hour, an older one every 6 hours, and all of them once after every start. With a post a day,
that opens about 50 post pages a day at a steady rhythm. On 2026-12-21 LinkedIn sent the account a warning, and the
supervisor asked to stop that and read once or twice a day, at times that are not fixed (S30).

## Decision

- **How often:** `LINKEDIN_COMMENT_READS_PER_DAY` (1 by default, 0 to 2) reads a Cairo day; 0 reads none, and the
  rest of ENG-04 (replies and deletes the admin asks for) stays.
- **When:** the day's times are picked at random the first time they are asked for that day (a comments' check with
  LinkedIn on, a LinkedIn post with a feed link in the last 7 days, and the browser not shown from the board), from
  then or 10:00, whichever is later, up to 22:00 Cairo, 3 hours apart at least; fewer when the day has no room left
  for them. They are kept in `settings_state` (`linkedin reads`: the day, the times and how many are taken), so a
  start neither reads again nor picks new times that day.
- **A read:** at the first check after a time, before 22:00. All the times that came are taken at once, before the
  pages open: times missed while the program was off make one read, and a read that fails (a page that does not
  load, a block) waits for the next time, not the next check. A time not read by 22:00 is dropped. Each read opens the
  LinkedIn feed posts of the last 7 days, newest first, 10 at most, with ADR-083's pause before each page.
- **Unchanged from ADR-083:** what a read keeps and leaves out, acting as the page, replies, hiding as deleting, the
  daily cap of `LINKEDIN_ACTIONS_PER_DAY`, and the stop on a sign-in page, a security check or a restriction. Only
  ADR-083's reading pace (hourly, 6-hourly, all after a start) is replaced.

## Consequences

- About 7 post pages a day for the comments instead of about 50, at times that change every day.
- A question in a LinkedIn comment is answered up to a day later (half a day with 2 reads).
- The publisher still opens LinkedIn once for each post; PUB-09 (the API) would replace the browser for both.
