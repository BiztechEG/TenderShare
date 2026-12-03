# ADR-052: How a story follows its post in the engine, and the daily limits count it

- Status: accepted
- Date: 2026-12-02
- Cards: EXT-01

## Context

ADR-051 makes a story a target of its own, a minute after its post on Instagram and Facebook, approved with it. Building it left some rules open: when a story's approval closes, what a new time or a change of platforms does to it, how the admin takes stories away, and how the daily limits (ADR-039) count it. ADR-051's Consequences also says the daily limits are for LinkedIn and WhatsApp only, but `DAILY_LIMIT_INSTAGRAM` is set too (10 by default), and Instagram's own limit counts stories.

## Decision

- **Approval closes together:** a story's approval deadline is its post's, counted from a minute before the story's time, so a late approval never approves the story without its post.
- **A kind that does not wait for its time** (the archive post, ADR-008): its story is due with its post as soon as both are approved, so the two may go out in the same minute; the minute after is only the time shown.
- **Time:** a post's new time on a platform moves its story there to a minute after it; a story that expired or failed is sent again with it (back to `prepared`), an unknown one is not, since it may have gone out. "One time for all" moves every open story with its post. A story that failed alone is given its own time on the board.
- **Platforms:** taking a platform off takes its story with it. Adding Instagram or Facebook adds its story while the post has a story image, unless a story there may already have gone out.
- **Taking stories away:** the admin's "شيل الستوري" rejects the post's stories still waiting, approved, missed, failed or unknown, and clears the post's story image, so a platform added later gets no story. It is a change like any other: a new revision, approved again. A story publishing or published stays.
- **Content:** a new image or a swap makes the story image again; the admin's own image becomes the story image too. Content cannot change once a story went out (or may have), as for a post.
- **The record:** the board, the bot and the history page name a story "ستوري <platform>" and show it beside its post. A story sent again alone (its own time) leaves its post's approval standing on the history page: the post shows as waiting while the story waits, and taking the stories off is the post's own record, not a rejection of it.
- **Daily limits count stories:** a platform's limit counts its stories with its posts. An approval counts every target of the post on that platform, so a post and its story need two places that day. The settings check counts each Instagram or Facebook post twice: Instagram's default, three posts and the archive with their stories, is 8 of its 10.

## Consequences

- With `DAILY_LIMIT_INSTAGRAM` below 8 (and the default three posts and the archive), the program refuses to start and says why; a limit set for Facebook needs room for the stories too.
- ADR-051's note that the daily limits are only for LinkedIn and WhatsApp is wrong; this ADR corrects it.
- The approval refusal on a full day names "بوست وستوري" on Instagram and Facebook.
