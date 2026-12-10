# ADR-074: Replies to comments and messages are written by AI from the tender's data

- Status: accepted
- Date: 2026-12-10
- Cards: ENG-01, ENG-02, ENG-03, ENG-04, ENG-05

## Context

The supervisor wants the program to answer the comments on its posts on every platform that allows it, and the
messages to the Facebook page and the Instagram account (S25). Decided by the supervisor, 2026-12-10: AI writes the
reply from the tender's data (over fixed replies or AI without limits); questions and thanks get a reply, negative
comments are hidden; LinkedIn through the program's browser now rather than waiting for its API (PUB-09). The WhatsApp
channel has no comments and takes no messages.

## Decision

- **Where:** Telegram (comments are messages in the channel's linked discussion group, the bot an admin there),
  Facebook and Instagram through the Graph API, LinkedIn through the program's browser; messages on Facebook (Messenger)
  and Instagram through the Graph API, within Meta's 24-hour window. All read by polling every few minutes: the program
  runs on the admin's PC and takes no webhooks.
- **What gets a reply:** a question and a thanks. A negative comment or spam is hidden (deleted where it cannot be
  hidden, on Telegram), its text kept, and the admin told. Anything else is left alone.
- **How:** AI writes the reply; every number, date and link in it comes from the API (ADR-003). It is checked before it
  goes; a reply that fails, or a comment the AI cannot place, goes to the admin on Telegram. A daily cap on AI replies.
- **Approval:** replies follow `APPROVAL` (ADR-073): with it on they wait for a press on the bot.

## Consequences

- New Meta permissions on the page token (`pages_read_user_content`, `pages_manage_engagement`,
  `instagram_manage_comments`, `pages_messaging`, `instagram_manage_messages`); Meta may ask for App Review.
- LinkedIn through the browser breaks when LinkedIn changes its page and shares the browser with the publishers;
  it moves to the API with PUB-09.
- Every reply costs an AI call; the cap and the polling interval are settings.
