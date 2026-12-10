# ADR-075: Replies have their own approval setting, apart from the posts'

- Status: accepted
- Date: 2026-12-10
- Cards: APR-15, ENG-02, ENG-04, ENG-05, ENG-06

## Context

ADR-073 made one setting, `APPROVAL`, turn approval off for the posts and the ENG replies together, and ADR-074 had the
replies follow it. The supervisor wants the two apart, so the posts can go out by themselves while the replies still
wait for a press, or the other way round. Decided by the supervisor, 2026-12-10.

## Decision

- **`REPLY_APPROVAL` in `.env`**, `on` by default, for the replies to comments and messages (ENG-02, ENG-04, ENG-05).
  With `on`, a reply waits for a press on the bot; with `off`, it goes at once and the admin gets it on Telegram with a
  delete button that asks first.
- **`APPROVAL` is for the posts only** (APR-15); the rest of ADR-073 stands.
- Hiding a negative comment or spam (ENG-03) waits for neither: it is undone from the board (ENG-06).
- The kill switch (APR-04) stops the replies too.
- This replaces only ADR-073's "and the replies" and ADR-074's "replies follow `APPROVAL`"; both stay accepted
  otherwise.

## Consequences

- Two settings to explain in the README and the start log instead of one.
- Replies can stay under the admin's eye while the posts are trusted, which suits replies being new and written freely
  by AI.
