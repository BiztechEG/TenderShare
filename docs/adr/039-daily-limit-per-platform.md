# ADR-039: A daily limit per platform counts every post; approving past it is refused, and one held back when its time comes waits for another day

- Status: accepted
- Date: 2026-11-29
- Cards: PUB-04, PUB-03, PUB-05

## Context

Overview §2 sets a daily limit per platform in the engine: the targets of a Cairo day that are approved or reached `publishing`, approving past it refused, and the count checked again before publishing (RV8-03). ADR-035 moved Instagram's engine limit to PUB-04. The requirement says LinkedIn starts at one post a day, but the archive post (ADR-025) also goes to LinkedIn and WhatsApp, so on most days they get two.

The supervisor chose, on 2026-11-29, to count every post, the archive included, and to start LinkedIn at 2. Claude chose the rest while building PUB-04.

## Decision

- **What counts:** a platform's targets planned that Cairo day (the date of their time) in `approved`, `publishing`, `published`, `failed` or `unknown`, every kind of post counted: tender posts, Telegram's digest, the archive post, and a post recorded on the restore page (it is `published`). `prepared`, `rejected` and `expired` targets do not count.
- **Settings:** `DAILY_LIMIT_<PLATFORM>`, 1 to 50. By default LinkedIn 2 and WhatsApp 2 (the day's post and the archive), Instagram 10 (its 3 posts and the archive, far under Meta's own limit, which PUB-03 asks before each post). Telegram and Facebook have none unless one is set. A limit the day's posts do not fit under (`POSTS_PER_DAY_<PLATFORM>`, the digest on Telegram, the archive post on `ARCHIVE_PLATFORMS`) stops the start with a message, so no approval is refused every day by the settings alone.
- **On approval:** when a target would pass its platform's limit that day, the whole approval of the post is refused, as for a platform recorded on the restore page. The message names the platform, its limit and the day, and says to take the platform off the post or give it a time on another day.
- **When its time comes:** `claim` counts again, only the targets of that platform and day that reached `publishing`. An approved one later that day waits its turn, so the day's first goes out. A target past the limit is not published. It becomes `expired` with the note `LIMIT_NOTE`, and the admin is alerted once. Like a missed post (ADR-031), it stays on the board, whatever day it closed, until it gets a new time (approved again) or is taken off with "شيله". This happens only when the count changed after the approval: a lower limit set in `.env`, or a post recorded on the restore page.
- `isMissed` becomes `waitsForNewTime`, true for a missed target and for one held back by the limit.

## Consequences

- The limit is a true ceiling on what the account posts in a day, so a change in the settings or a bug in the idea cannot post more than the admin allowed.
- Setting LinkedIn's or WhatsApp's limit to 1 needs that platform taken off `ARCHIVE_PLATFORMS` first.
- A failed or unknown target sent again with a new time goes back to `prepared` and leaves the count until it is approved again. So a day can hold a failed attempt and its new attempt, each counted while it is in a counted state.
- WhatsApp's limit is in place before PUB-05 builds its publisher.
