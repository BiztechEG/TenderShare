# ADR-098: A post whose approval passed can be given a new time or removed; an archive post even after its day

- Status: accepted
- Date: 2026-12-23
- Cards: APR-19

## Context

ADR-008 drops an archive post not approved by the end of its day, and its end bounds every time it can be given. The
archive post of 2026-12-22 (post 105) was not approved that day: on the board it stayed under "محتاج تدخلك" with no
time it could take and no "شيله", since removal is offered only beside a missed, held back, failed or unknown target.
The supervisor asked (2026-12-23, S31) that the admin choose: give it a time on another day, or remove it. The
archive's caption and image say "<count> فرصة جديدة النهارده", wrong on a later day; the supervisor chose that the
program says the day's date there instead.

## Decision

- **Removed:** a post with a platform whose approval passed shows "شيله" on the board, as a missed one does. It rejects
  what has not gone out.
- **A new time for an archive post:** one whose approval passed can be given any time from now on, its own day past or
  not, for all its platforms (APR-10) or one. Its end (`ends_at`) moves to the end of the new time's day. It waits for
  approval again, as any new time does (APR-03, ADR-016). Not approved by that end, it closes again, and can be given
  another time.
- **The wording:** an archive post going out on a day after its archive's date says `يوم <the date>` instead of
  `النهارده`, in its caption and its image (feed and story). It is rebuilt when the new time is saved, before the admin
  approves. Its numbers and date are still the archive endpoint's (ADR-003).
- **Other kinds** keep their end (a tender's or a teaser's deadline): only the archive post goes past its own day.
- This changes ADR-008's "not carried over" for an archive post the admin gives a new time. The rest of ADR-008 and
  ADR-088 stand: an archive post nobody gives a time to still closes at the end of its day.

## Consequences

- A day's archive missed by the admin can still go out the next day or later, saying its date.
- A post whose approval passed no longer stays on the board for ever: it is given a time or removed.
- The engine must have the archive's caption and image rebuilt when its new time falls after its date. The engine
  knows nothing of the tenders (ADR-017), so the idea gives it a way to rebuild them.
