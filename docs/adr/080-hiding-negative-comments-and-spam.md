# ADR-080: How negative comments and spam are hidden

- Status: accepted
- Date: 2026-12-10
- Cards: ENG-03

## Context

ADR-074 decided that a comment sorted negative or spam is hidden: deleted on Telegram, which cannot hide one. Its text
is kept and the admin is told. ADR-075 decided that hiding waits for no approval and that ENG-06 undoes it. ENG-01 reads
and sorts the comments (ADR-078). Left open, as technical choices within those ADRs:

- when a comment is hidden and how each platform does it;
- how a comment is hidden once only;
- what the admin is told;
- what happens when a platform fails or refuses.

## Decision

- **Which comments:**
  - Sorted `negative` or `spam`, of any age the comments are read for (the posts of the last 7 days, ADR-078).
  - 20 a check, oldest first, right after the sort in the same check.
  - A comment left unsorted after 3 tries is not hidden: ENG-02 sends it to the admin (ADR-079).
- **How:**
  - Facebook: `POST /{comment}` with `is_hidden=true`. The author and their friends still see it; nobody else does.
  - Instagram: `POST /{comment}` with `hide=true`.
  - Telegram: the bot deletes the comment's message in the discussion group.
  - The text stays in `comments`; a hide is recorded in `comment_hides`, one row per comment.
- **What the admin is told:**
  - On success, the alert gives:
    - the sort and the platform;
    - the post and its link;
    - the author and the time;
    - the comment's text, cut to 1000 characters.
  - Facebook and Instagram can show the comment again on the platform; ENG-06 adds that to the board.
  - Telegram's alert says the message was deleted and cannot come back.
- **Failures:**
  - **Not reached** (no network, too many requests): the comment waits for the next check, and the platform is skipped
    for the rest of this one. It is logged once until things change.
  - **Refused** (Meta's 4xx, any Telegram error but 429, such as a bot that may not delete): `failed`, never tried
    again. The admin gets the comment and the reason, to hide or delete it by hand.
  - **Answer lost** (a timeout, a 5xx):
    - tried again at the next check, since hiding twice does no harm;
    - after 3 tries, `failed` and the admin is told.
  - **Gone on Telegram** ("message to delete not found"):
    - the first time, its author or a group admin deleted it, so it is `gone` with no alert;
    - after a lost answer, the earlier try most likely deleted it, so it counts as hidden and the admin is told.
- **Switches:**
  - The kill switch (APR-04) and the platform's switch hold the hides, as they hold the replies (ADR-079).
  - So does the program's stop: a check going on ends after the call it is in.
- **Rights:**
  - The bot needs the "Delete messages" right in the discussion group.
  - The page token needs `pages_manage_engagement` (Facebook) and `instagram_manage_comments` (Instagram), as for the
    replies.

## Consequences

- A comment sorted wrong is hidden with no press. The admin sees each one and can show it again on Facebook and
  Instagram. On Telegram the message is gone for good; its text stays in the program.
- Telegram lets a bot delete only messages less than 48 hours old. A comment kept after a long stop may be refused, and
  then the admin is told.
- The admin gets one alert per hidden comment. Spam in bulk means many alerts.
- One more table in the database (step 9).
