# ADR-094: A LinkedIn read's 3 hours count from when it opens its pages, and a day first asked at its last check reads then

- Status: accepted
- Date: 2026-12-21
- Cards: ENG-09

## Context

Review batch 112 of ENG-09 found two gaps in ADR-093. The minute of the last read was kept when the read was taken,
before its turn at the browser: a read held behind a post being published from 10:00 to 10:10 let the next read open
at 13:05, less than 3 hours after its pages. And a day first asked at its last check before 22:00 (a program started
at 21:55) planned no read at all, as the last time a check reaches was that same minute.

## Decision

- **The last read** is the minute its turn at the browser comes and it opens its pages (`last` in `linkedin reads`,
  written again at that moment). The minute it was taken still stops a second read meanwhile.
- **The last check:** a day's times may go up to 22:00 less one check, or up to this check when it is already past
  that, before 22:00. A day first asked at its last check before 22:00 reads at that check; at 22:00 it picks none.
- The rest of ADR-093 stays.

## Consequences

- A read that waited for the browser moves the next one by as long as it waited.
- A program started late in the day still reads once before 22:00, when its reads per day are not 0.
