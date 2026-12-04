# ADR-054: The bot names a story in its alerts, and its link stays on the board and the history

- Status: accepted
- Date: 2026-12-03
- Cards: EXT-01

## Context

ADR-051 says a story has its own state and link "on the board, in the bot and in the history", and EXT-01 has the criterion "The board, the bot and the history show a story apart from its post, with its own state and link". Review batch 58 (RV58-04) found the bot does not do that: it shows a story's name and time while the post waits for approval, and its failure or unknown answer in the alerts, but it sends no "published" message with a link, for a story or for any other post. Links are shown only on the board and the history page. The supervisor chose on 2026-12-03 to keep the bot as it is rather than add a message for every target that goes out. This supersedes only the "in the bot" part of ADR-051, which stays accepted for the rest (its text is not rewritten, as ADR-052 did for its note on the limits).

## Decision

- The bot sends no "published" message and no link, for a post or a story.
- The bot names a story apart from its post ("ستوري <platform>") wherever it already speaks of targets: the post's approval message, and the alerts for a failure or an unknown answer.
- A story's own state and link are shown on the board and on the history page.

## Consequences

- No new Telegram messages each day (up to two stories for every post with an image, on top of the posts).
- To open a story the admin goes to the board or the history page; the bot points there only when something went wrong.
- EXT-01's criterion is corrected to match. A "published" message with links, if wanted later, is a new request for every target, not only stories.
