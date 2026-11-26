# ADR-016: Retries per publisher; an unknown result is never retried by itself

- Status: accepted
- Date: 2026-11-26
- Cards: ARC-01, PUB-06, PUB-04, PUB-05

## Context

PUB-06 said every publisher retries twice, then marks the post failed. PUB-04 and PUB-05 say a browser publisher that fails marks the post failed with a screenshot and does not try again without the admin. Review batch 5 (RV5-06) found the conflict, and RV5-01 found that checking the external ID alone does not stop a double post: when the platform published but its answer was lost, or the program stopped before saving the ID, a retry posts again. The supervisor chose that browser publishers do not retry.

## Decision

- **API publishers (Telegram, Facebook, Instagram):** up to two retries with a wait, and only when the platform's answer shows nothing was published (a refused connection, or an error answer from the platform). After the retries the target is `failed` and the admin is alerted.
- **Browser publishers (LinkedIn, WhatsApp):** no retry. The first failure marks the target `failed`, takes a screenshot and alerts the admin. It is tried again only when the admin asks.
- **Unknown result:** a timeout, a lost answer, or a target found in `publishing` when the program starts, means the platform may have published. The target becomes `unknown`; it is never retried by itself. The admin checks the platform and marks it published (with its link) or sends it again.
- **Sending again:** a failed or unknown target's time and approval deadline have passed, so the admin gives it a new time; that is a new revision, approved again before its new deadline (as for PUB-07). An archive post is approved again and published at once, only until the end of its day (ADR-008).
- **One attempt at a time:** a target moves to `publishing` in one database transaction that checks it is still `approved`, has no external ID and the kill switch is off; only the run that made that move calls the platform. The external ID is saved as soon as the platform answers.
- **Kill switch between attempts:** before each retry the publisher checks the kill switch again. If it is on, the retry is dropped and the target goes back to `approved`, since nothing was published. A request already sent cannot be called back; its answer is recorded as usual.

## Consequences

- A post can be missed, but it is not published twice by the program's own retries.
- The admin may have to resolve `unknown` targets by hand; the board lists them and the alert says which.
- PUB-06's requirement and card change to match; PUB-04 and PUB-05 stay as written.
