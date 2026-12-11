# ADR-084: The comments page on the board, deleting a reply and showing a hidden comment

- Status: accepted
- Date: 2026-12-11
- Cards: ENG-06

## Context

ENG-01 to ENG-05 read, sort, answer and hide comments and messages, and tell the admin on Telegram. ENG-06 asks for one
place on the board to see them by day and by post, and to undo what the program did: delete a reply and show a hidden
comment again, where the platform allows (ADR-075 left the undoing of a hide to this card).

## Decision

- **The page:** `/comments` on the board ("التعليقات", in the header after the history), read only but for its two
  buttons. One Cairo day at a time (today by default, a date field, and links to the nearest day before and after with
  a comment or a message). The day's comments come grouped by post, the newest post first, each with the post's name and
  its links on each platform; under each comment: the platform, its author, its time, its sort, its text, then what came
  of it: the reply (its state, who wrote it, its text, sent by itself or approved, deleted and by whom) or the hide. The
  day's messages come after, each with its conversation's link. Counts by sort head the day.
- **Links:** the post's link on its platform (where the comment is) and the message's conversation link. A comment has
  no link of its own in the program: Facebook, Instagram and LinkedIn give none that opens on the comment, and
  Telegram's needs the channel post's number, which is in the post's link already. Only `http(s)` links are shown.
- **Deleting a reply:** a comment's reply that went out (`sent`) has "امسح الرد", which asks first, then deletes it on
  its platform as the bot's "امسح" does (ENG-02): through the same replies' round queue, so it never runs in the middle
  of a send. Telegram, Facebook and Instagram delete it; LinkedIn's counts against its day (ADR-083) and is refused over
  it. Recorded as `deleted` with `deleted_by` `"board"`; the bot's delete button, if any, comes off at the same time. A
  message's reply has no button: Meta cannot delete a sent message (ADR-081).
- **Showing a hidden comment:** a comment the program hid on Facebook or Instagram has "ظهّره تاني", which asks first,
  then unhides it (`is_hidden=false`, `hide=false`). Recorded on its hide as `shown_at` and `shown_by` `"board"`
  (engine step 12); the state stays `hidden`, so it is never hidden again by itself. Telegram's and LinkedIn's were
  deleted, as they cannot hide: no button, and the page says the text is kept here only. The hide alert names the page.
- **Failures:** a platform not reached, a refusal or a lost answer is shown on the page as the reason, and nothing is
  recorded; the admin can press again (deleting or showing twice does no harm). Both work with the kill switch on and
  a platform switched off: they publish nothing new.
- **Safety:** the page is the board's (ADR-010): this machine only, its actions only through htmx with no foreign
  origin.

## Consequences

- The admin sees in one page what the program did with the comments and messages, and undoes it without the platform.
- A reply deleted from the board while its round is sending others waits for that round to end, so the page may take a
  few seconds (longer on LinkedIn, whose browser is shared with publishing).
