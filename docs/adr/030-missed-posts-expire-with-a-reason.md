# ADR-030: A missed post expires with its reason, and the one-hour rule is checked in `due`, `claim` and `expire`

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-07, PUB-01, APR-03, APR-04

## Context

PUB-07: an approved post more than one hour past its time, because the PC was off or the kill switch held it (ADR-027), must not go out late; it goes back to the board for a new time, the admin is told, and the new time is a new revision approved again. The card leaves open how "back to the board" is stored and where the rule is checked. The target states are fixed by a CHECK constraint (`prepared`, `approved`, `rejected`, `expired`, `publishing`, `published`, `failed`, `unknown`), and `setTime` already brings an `expired` target back to `prepared` with a new revision (APR-03). Claude chose the design below while building the card (2026-11-28), within what the card and ADR-027 set.

## Decision

- **Missed** is an approved target of a kind that waits for its time (`waitsForTime`) whose time is more than 60 minutes past (`MISSED_AFTER_MINUTES`). At exactly 60 minutes it still goes out. An archive post (`waitsForTime: false`) is not affected: it goes out once approved, until the end of its day (ADR-008).
- **No new state.** A missed target becomes `expired`, its approval cleared, with `last_error` set to a note for the board (`MISSED_NOTE`) and an `expired` event whose detail holds `reason: 'missed'` and `closedAt` (its time plus one hour). The `Expired` value given to `onExpired` carries a `reason` (`approval`, `ended`, `missed`) so the alert says why. A new time (`setTime`) brings it back to `prepared` as a new revision and clears the note; it is approved again before its new deadline.
- **Checked in three places.** `expire()` (at start, before the board and the bot take any action, and every minute) closes missed targets and tells the admin once. `due()` and `claim()` also refuse a missed target, so nothing publishes it in the minute before `expire()` runs.
- **Kill switch:** `expire()` runs every minute whether the switch is on or not, so a target held past one hour is closed and told while the switch is still on; one held less than that goes out when it goes off. While a restored copy waits for its restore page, `expire()` closes nothing (ADR-029), but `due()` and `claim()` still refuse a missed target.

## Consequences

- The board shows a missed target in its expired column with the note beside it and the usual "change the time" form; no board change was needed.
- The admin may be told about a target held by the kill switch before the switch is turned off, as soon as it passes one hour.
- The publishers (PUB-01 to PUB-05) get only what `claim()` gives, so none of them handles lateness itself.
- Changing the hour is one constant; a setting would need its own decision.
