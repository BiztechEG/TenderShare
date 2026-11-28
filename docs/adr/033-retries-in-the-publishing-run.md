# ADR-033: Retries run in the engine's publishing run; unknown and failed targets are settled on the board

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-06, PUB-01, PUB-02, PUB-03, PUB-04, PUB-05

## Context

ADR-016 sets the retry policy: API publishers retry twice with a wait, only when nothing was published; browser publishers do not retry; an unknown result is never retried by itself. ADR-027 says each publisher calls `posts.beforeRetry(targetId)` before every retry. ADR-032 made one publisher interface and a minute's run with no retries. PUB-06 has to decide where the retries live, how long the waits are, what happens to a retry waiting when the program stops, and how the admin settles a failed or unknown target. Claude chose this while building PUB-06 (2026-11-28); it adds to ADR-016, ADR-027 and ADR-032 and replaces none of them.

## Decision

- **One place for retries:** the engine's publishing run (`src/engine/publish/publisher.ts`) retries, not each publisher. A publisher only sends once and says whether nothing went out (`NothingPublished`). A browser publisher says `browser: true` and is never retried.
- **Waits:** 1 minute before the first retry and 5 before the second (`RETRY_WAITS_MS`). Before each retry, `posts.retry(targetId, attempt)` checks the kill switch, as `beforeRetry` does: if it is on, the target goes back to `approved` and the retry is dropped. Otherwise it counts the attempt (`attempts`) and logs a `retrying` event. A browser publisher still calls `beforeRetry` right before the step that publishes (PUB-04, PUB-05).
- **A run does not block the next one:** the minute's job starts the run and does not wait for it, so a retry waiting minutes never makes the scheduler skip the next minute. A target being sent stays `publishing`, so no other run sends it. All of a run's targets are sent at once.
- **Stop:** the program's stop cuts off the retries waiting (their targets back to `approved`: nothing was sent for them) and waits for the requests already sent. One cut off goes out at the next start if it is less than an hour late (PUB-07).
- **Found `publishing` at start** (the program stopped while sending): with its platform's link saved it is `published`; without one it is `unknown` with the reason "البرنامج وقف وهو بينشره", and the admin is told. This is skipped on a restored copy, where the restore page settles it (ENV-06).
- **A platform ID is final:** `due` and `claim` never take a target that has an external ID.
- **On the board:**
  - an `unknown` target has "لقيته: اتنشر" with its link (`markPublished`), and "ابعته تاني في الميعاد ده", which asks first because it may already be out;
  - a `failed` target has "ابعته تاني في الميعاد ده";
  - both have "شيله" (the post's reject).
  - Sending again goes through `setTime`: a new time is a new revision, back to `prepared`, approved again before its deadline. An archive post can only be sent again until the end of its day (ADR-008).

## Consequences

- PUB-02 and PUB-03 add only their publisher: they get the retries, the kill switch check and the stop for free, and one test in the engine covers them all. The PUB-06 criterion "a test per publisher" becomes this one engine test plus PUB-04's and PUB-05's own `beforeRetry` check.
- A target refused three times is `failed` about 6 minutes after its time, and the admin gets one alert, not three.
- An answer still lost after a restart (RV29-01) shows up as `unknown`, never as a second post.
