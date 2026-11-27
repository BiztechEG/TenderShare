# ADR-020: A malformed tender is left out; the whole answer is refused only for its shape or a leak

- Status: accepted
- Date: 2026-11-27
- Cards: SRC-08, SRC-04

## Context

SRC-04 refuses the site's whole answer when any part of it breaks the contract (docs/specs/api-contract.md). After review batch 12 the check is as strict as the contract: one tender with HTML in `details`, a double space in its title or a link that is not its `/s/{id}` stops every post of the day until the site is fixed. Asked whether the whole answer or only the bad tender should be refused, the supervisor left the choice to Claude on 2026-11-27 ("مش فارقة الانسب").

## Decision

- **One tender's problem leaves out only that tender.** A missing or extra key, a value of the wrong kind, a date out of range or a wrong link: the tender is not stored, the rest of the answer is, and the alert lists each tender left out and why. Nothing of a bad tender is cleaned up or guessed (ADR-003).
- **The answer is refused whole when its shape is wrong:** not JSON, wrong top-level or `meta` keys, more tenders than `limit`, not newest first, a tender listed twice. These mean the endpoint itself changed or broke, so no part of the answer is trusted.
- **The answer is refused whole on any sign of a leak:** a tender whose `access` is not the one asked, or a paid tender with a hidden field filled (ADR-007). A site that sends paid data where it should not may be sending more than the check sees.
- A fetch that left tenders out is still the day's successful fetch, with how many were left out in `tender_fetches`.

## Consequences

- One bad record no longer costs the day's posts; the admin still hears about it and the site can be fixed later.
- A change on the site that breaks every tender leaves all of them out: the day has no new posts, as before, and the alert says why.
- The contract check returns the tenders it kept and the problems of those it left out, instead of only throwing. Work: card SRC-08.
