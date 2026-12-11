# ADR-087: A refused Instagram media_publish is never sent again; the account is looked at instead

- Status: accepted
- Date: 2026-12-11
- Cards: FIX-20
- Supersedes: ADR-086

## Context

ADR-086 (FIX-19) tried a refused `media_publish` again when the container's `status_code`, read right after the
refusal, was not `PUBLISHED`. On the evening of 2026-12-11 posts 50 (20:00) and 52 (the archive, 21:44) were refused
three times each with "Application request limit reached (subcode 2207051)", the container did not read `PUBLISHED`
yet, and each attempt still published the post: three copies each again. Subcode 2207051 is Instagram's own action
block on the account, and Meta publishes while answering it. The account's latest posts show the post within the
minute. The supervisor asked for the fix on 2026-12-11 and switched Instagram off on the board until it is in.

## Decision

- A refused `media_publish` (post or story) is never sent again by the program, whatever the refusal.
- After it, the publisher reads the account's latest posts (a story: its stories) after 5, 15, 30 and 60 seconds.
  The account's only post with the same caption (a story: its only story) since a minute before the attempt is the
  post: the target is published with its link. Two or more such leave it to the admin (RV102-01).
  A post or story this publisher made public itself is never one of them: a story of another post sent at the same
  time is not taken for the refused one (RV103-02).
- Not found by the last look: a plain error, so the target is `unknown`, the admin told with the refusal and the
  container's ID, to look at the account and mark it published or give it a new time from the board.
- The container's `status_code` is not read after the refusal.
- Meta's `error_subcode` stays in every Graph refusal's message (ADR-086). ADR-016 stands for every other step and
  platform.

## Consequences

- A post Meta publishes while refusing it goes out once.
- A post Meta really refused is not tried again by itself: the admin gives it a new time. A missed post is fixed from
  the board, a copy only by hand.
- A refused publish takes up to two minutes and four reads more; they publish nothing, and other targets go on meanwhile.
