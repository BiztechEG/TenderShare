# ADR-081: How the messages to the page and the account are read and answered

- Status: accepted
- Date: 2026-12-10
- Cards: ENG-05

## Context

ADR-074 decided that the messages to the Facebook page (Messenger) and the Instagram account get replies by ENG-02's
rules, within Meta's 24-hour window, read by polling. ADR-075 made `REPLY_APPROVAL` cover them. The card assumes that a
message names no tender, so its reply uses the site's general facts only, or the message goes to the admin. Left open:

- how the messages are read and kept;
- what a question is answered from;
- how the 24-hour window is kept;
- what `REPLY_APPROVAL=off` does for a message.

Meta's API has no call that deletes a message the page sent (checked 2026-12-10): `/{page}/messages` only sends.

## Decision

- **Reading:**
  - In the comments' job (`COMMENTS_EVERY_MINUTES`), after the comments: Facebook's when the page is set, Instagram's
    when the account is set too, both with the page's token.
  - One listing per platform: `GET /{page}/conversations?platform=messenger|instagram`, newest first, with each
    conversation's 20 newest messages nested (`messages.limit(20){id,message,created_time,from}`). The pages are
    followed until a conversation was last updated more than a day before the window.
  - Only messages of the last 24 hours are kept: an older one can no longer be answered.
  - The page's and the account's own messages are left out.
  - Each message is kept once by its platform's ID in `messages`, with its sender and where to answer it, oldest
    first, so the replies follow the conversation's order.
  - A token without `pages_messaging` and `pages_manage_metadata` (Facebook), or without `instagram_basic` and
    `instagram_manage_messages` too (Instagram), is told once per platform,
    as the comments are (ADR-078); the comments go on.
- **Sorting:** the comments' AI sorter, told the text is a private message to the page; the same 3 tries.
- **What gets a reply, 10 a check:**
  - A thanks gets one of ENG-02's fixed replies.
  - A question with a link to a tender the program has gets the AI's reply from that tender's facts as the API sent
    them, with ENG-02's checks and daily cap (ADR-079).
  - A question with no such link goes to the admin to answer: the program has no facts to answer it from.
  - A negative message, or one left unsorted after 3 tries, goes to the admin.
  - Spam and anything else are left alone.
- **Always the admin's press:**
  - A message's reply waits for "انشر الرد" whatever `REPLY_APPROVAL` says.
  - `REPLY_APPROVAL=off` lets a reply go only because the admin can delete it afterwards (ADR-075). A sent message
    cannot be deleted, so the rule that nothing goes without approval holds for messages.
  - This narrows only ADR-075's "messages" under `off`; the rest of it stands.
- **The admin's message:** the platform, the sender's name, the time, the message's text (cut to 1000 characters), why
  it came to the admin, the reply when there is one, and a link to the conversation:
  - the page's inbox in Meta Business Suite, as Meta's conversations have no link of their own.
- **Sending:**
  - `POST /{page}/messages` with `recipient={"id": <sender>}`, `message={"text": …}` and `messaging_type=RESPONSE`.
  - The window closes 24 hours after the sender's newest message kept.
  - A reply that would go in its last 10 minutes or later is not sent: it is `late`, and the admin is told with the
    link, to answer from the inbox. A press on "انشر الرد" then says the reply will not go.
  - Failures, the kill switch and the platform switches are as for the comments' replies (ADR-079).
- **Code:** the comments' replies (`replies.ts`) become one flow given what they answer. The comments and the messages
  each have their own tables and button prefix: `reply-` for the comments, `dm-` for the messages.
- **Tables, engine step 10:**
  - `messages`;
  - `message_replies`, whose states are those of `comment_replies` and `late`;
  - `message_reply_messages`, holding the bot's messages about them.

## Consequences

- Every message reply needs a press on the bot, even when the comments' replies go by themselves.
- A question about a tender named only by its title or number goes to the admin; ENG-05 does not search for it.
- A conversation with more than 20 new messages between two checks loses the older ones, which is unlikely every few
  minutes.
- The page token needs `pages_messaging` and `pages_manage_metadata` on the page token (with the comments' `pages_read_engagement`), and `instagram_basic` and `instagram_manage_messages` for Instagram's, asked by someone with the page's messaging task (Meta may ask for App Review).
- Several messages from one sender each get their own reply.
- Three more tables in the database (step 10).
