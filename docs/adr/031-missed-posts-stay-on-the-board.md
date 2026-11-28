# ADR-031: A missed post stays on the board until the admin gives it a new time or takes it off

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-07, APR-01, APR-03

## Context

ADR-030 makes a missed target `expired` with a note. The board shows an expired target only on the day it expired (APR-03, RV18-04). When the PC is off, a missed target closes at start, so the admin sees it that day. But with the kill switch on for two days, it closes on the first day and is gone from the board on the second, so the admin cannot find it to give it a new time, which PUB-07 asks for (review batch 28, RV28-01). The supervisor chose to keep it on the board until the admin acts (2026-11-28). This adds to ADR-030; it does not replace it.

## Decision

- A missed target (`expired` with the missed note, `isMissed`) is listed on the board whatever day it closed, until the admin gives it a new time (it goes back to `prepared`, ADR-030) or takes it off.
- Its card in the "فشل" column has a "شيله" button. It is the post's reject: it rejects the post's open targets and its missed ones, and clears the note. A target expired for its approval or its post's end still shows only on the day it expired, with no such button.

## Consequences

- Missed posts the admin leaves alone pile up on the board until they are given a time or taken off.
- Taking off a card that also has open targets on another platform rejects those too, as the reject button always did; its question says so.
