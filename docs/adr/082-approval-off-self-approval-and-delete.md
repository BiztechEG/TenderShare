# ADR-082: How the program approves by itself, tells the admin and deletes a post with approval off

- Status: accepted
- Date: 2026-12-11
- Cards: APR-15

## Context

ADR-073 lets `APPROVAL=off` publish posts without the admin's press, and the admin gets each post once out with a
delete button; ADR-077 keeps a full AI image waiting. How the program approves, what it records, how the admin is told
and what a delete does on each platform were left to the card.

## Decision

- **The program's own approval:** every minute, after expiry and at start, each post with a target waiting is approved
  as the admin's press would, with source and `approved_by` `scheduler`. The approval rules still apply (a caption over
  its limit, a daily limit): a post they refuse, one the idea `holds` (a full AI image, ADR-077), or one the hook cannot
  read waits for the admin, and its reason is recorded as a `held` event once per revision and reason. It is tried
  again each minute, so a daily limit freed later lets it go. Nothing while the kill switch is on.
- **AI captions:** a caption the AI wrote goes out on its checks only (ADR-062): the admin's reading that ADR-059 asked
  for no longer holds the post, and its note stays on the board and in the bot as a warning. An opening that failed a
  check is already the template's, so nothing else waits for it.
- **Approval back on:** at start, every target the program approved by itself and not sent yet is `prepared` again
  (an `approval taken back` event), before anything is published. What the admin approved stays.
- **The bot:** a post the program approved is offered with reject and swap but no approve button ("اتوافق عليه لوحده،
  وهيتنشر في ميعاده لو مارفضتوش"); a held one keeps the approve button with the reason. When a post moves between the
  two at the same revision, the old message's buttons come off first, then the new one is sent; the revision's
  `bot_messages` row then holds the new message.
- **The admin's message once out:** one message per post and chat (`published_messages`), sent with the bot's job and
  edited as more of its platforms go out, with each one's link or state, and a "امسحه" button that asks first.
  `pending` is a count, so an edit asked during a send is not lost. A refused send is logged once per chat until one
  works.
- **The delete:** what of the post was not published yet is rejected; each published target is deleted by its
  platform's publisher, and kept `published` with its link and `deleted_at` (a `deleted` event). Where a platform
  cannot, the message gives the link to delete by hand:
  - Telegram: `deleteMessage` on the channel, only for a link of this channel's own message; Telegram allows it for 48
    hours. "Not found" counts as deleted.
  - Facebook: `DELETE /{page-post-id}` for a page post; a story is deleted by hand.
  - Instagram: `DELETE /{media-id}`, the ID from the `?media=` link or found by its permalink among the account's latest
    50 posts or stories. It needs the token's `instagram_manage_contents` permission; a refusal says so.
  - LinkedIn and WhatsApp (browser publishers): by hand.
  A failed delete keeps the button, to try again. A delete runs while the kill switch is on: it publishes nothing.
- **What reads a deleted post:** the comments are not read on a deleted target; the board and the history say
  "اتمسح", with no link on its platform.
- **Where it shows:** the board shows a held reason and the "اتوافق عليه لوحده" mark only with approval off; the
  history always names the program's approval, a hold, a take-back and a delete. The start log says which approval
  runs. `APPROVAL=off` without `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_IDS` is refused at start, as no delete button
  would reach the admin; a program started without the bot anyway (a test, a caller that skips the settings) warns so
  (RV98-01).
- Tables at engine step 11: `post_targets.deleted_at`, `bot_messages.self_approved`, `published_messages`.

## Consequences

- The admin must keep the bot and a chat set up when approval is off; the program says so at start but still publishes.
- A post deleted on Telegram after 48 hours, or on LinkedIn and WhatsApp, waits for the admin to delete it by hand.
- The Instagram token needs `instagram_manage_contents` for the delete button to work there.
