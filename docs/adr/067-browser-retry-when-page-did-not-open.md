# ADR-067: A browser publisher retries once when its page did not open

- Status: accepted
- Date: 2026-12-09
- Cards: PUB-10, PUB-04, PUB-05, PUB-06

## Context

ADR-016 gives the browser publishers (LinkedIn, WhatsApp) no retry: the first failure marks the target `failed` and
alerts the admin, because a browser step that failed may have published already. On 2026-12-09 at 11:32 the archive
post failed on both with `page.goto: Timeout 30000ms exceeded` on the first page, as the network came back slowly
after being down since about 08:00. Nothing had been typed, so nothing could have gone out, and the admin had to give
the post a new time by hand. The supervisor chose to let that case try again (S21).

## Decision

- A browser publisher whose first page did not open (its load timed out or failed before anything was typed or clicked
  in it) tries once more, 5 minutes later, through the publishing run's retries (ADR-033). The kill switch, the
  platform's switch and the post's time are checked again before it, as for the API publishers' retries.
- Any failure after the page opened keeps ADR-016's rule: no retry, a screenshot and an alert; a result that may have
  published stays `unknown`.
- This replaces only ADR-016's "no retry" for browser publishers in that one case. The rest of ADR-016 stands.

## Consequences

- A short network drop at a post's time no longer costs the LinkedIn and WhatsApp post.
- A post is still never sent twice by the program's own retries: the retried case sent nothing.
- The publishers must tell that case apart from the others; a failure they cannot place is treated as after the page opened.
