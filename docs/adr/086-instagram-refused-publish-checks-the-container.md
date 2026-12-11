# ADR-086: A refused Instagram media_publish is tried again only when its container was not published

- Status: superseded by ADR-087
- Date: 2026-12-11
- Cards: FIX-19

## Context

ADR-016 reads Meta's 4xx error with its error object as "refused, nothing was done", so the publisher tries the
target again after 60 s and 300 s. On 2026-12-11 post 49's Instagram `media_publish` answered
"(#4) Application request limit reached" three times, and each time the post went out: the account showed it three
times. The app's usage was low and the post's story and the comments reads worked in the same minutes. An Instagram
container's `status_code` turns to `PUBLISHED` once it is published, and the account's latest posts give the post's
link. The supervisor asked for the fix on 2026-12-11.

## Decision

- After a refused `media_publish`, the publisher reads the container's `status_code`:
  - `FINISHED`, `ERROR` or `EXPIRED`: the refusal stands (NothingPublished, tried again as before).
  - `PUBLISHED`: the target is published, with the link of the account's only post with the same caption (a story:
    its only story) since a minute before the attempt; two or more such leave it `unknown` (RV102-01).
  - Anything else (no answer, another status), or published with no such post found: a plain error, so the target is
    `unknown`, never sent again, and the admin is told to look at the account.
- Meta's `error_subcode`, when given, is added to every Graph refusal's message.
- ADR-016 stands for every other step and platform.

## Consequences

- A post Meta publishes while refusing it goes out once, saved with its link.
- One or two more reads follow a refused `media_publish`; they publish nothing.
- A refusal whose container cannot be read is left to the admin instead of tried again: a missed post is fixed from the
  board, a copy only by hand.
