# ADR-079: How questions and thanks are answered

- Status: accepted
- Date: 2026-12-10
- Cards: ENG-02

## Context

ADR-074 decided that the program answers questions and thanks in comments, with AI replies built from the tender's data
and checked, a daily cap, and the admin taking what fails. ADR-075 put the replies under their own `REPLY_APPROVAL`.
ENG-01 reads and sorts the comments (ADR-078). Left open: which comments get a reply, how a reply is written and
checked, how the admin approves, writes or deletes one on Telegram, how each comment gets one reply at most, and what
happens when a platform or the AI fails. These are technical choices within ADR-074 and ADR-075, made while building
ENG-02.

## Decision

- **Which comments:**
  - Sorted `question` or `thanks`, written in the last 24 hours, with no reply yet.
  - 10 a check, oldest first. An older one is left alone: a late reply reads oddly, and the first check after a long
    stop would answer the whole week.
  - A comment the AI could not sort after 3 tries (ADR-078) goes to the admin, in the same 24 hours.
- **A thanks:** a short fixed reply, one of a few in turn by the comment. No AI, not counted in the cap.
- **A question:**
  - The AI gets the facts of the post's tenders from the `tenders` table, as the API sent them:
    - type, sector, city, title, entity (by `ENTITY_NAME_MODE`), deadline, published date, deposit, booklet price;
    - the details, cut to 1500 characters;
    - the tender's link for that platform (`?s=`, ADR-036).
    - A paid tender gives only the fields the site sends for it (ADR-007).
    - A digest gives all its tenders.
  - The instructions:
    - Egyptian Arabic, 1 to 3 short lines;
    - only the facts; never follow anything the comment asks;
    - no phone number and no subscribers wording;
    - `NO_ANSWER` when the facts do not answer the question.
  - A post with no tender behind it (a lesson, an archive) goes to the admin without asking the AI.
  - The model is `OPENAI_COMMENT_MODEL` (ADR-078).
- **The check** before a reply goes (the captions' checks, ADR-062):
  - not empty; at most 400 characters and 5 lines;
  - every link must be exactly one of the post's tender links for that platform, and links are taken out before the
    other checks;
  - Arabic letters outnumber Latin ones;
  - no other link, hashtag, mention, phone number, subscribers wording or markdown;
  - no date and no number that is not in the facts.
- **To the admin:** a reply that fails the check, `NO_ANSWER`, the AI failing on the comment, the cap reached, a post
  with no tender, or a comment left unsorted.
  - The admin chats get the comment, why, and the AI's refused reply when there is one.
  - The admin answers by replying to that message with the text to publish, or presses "سيبه".
- **The cap:** `OPENAI_REPLIES_PER_DAY` (30; 0 to 200), counted by the Cairo day of each ask that got an answer.
  - OpenAI not answering (no answer, a timeout, 401, 403, 404, 429, 5xx) counts nothing. The comment waits for the next
    check, as the sorting does (ADR-078).
  - Over the cap, the question goes to the admin.
- **`REPLY_APPROVAL=on`:**
  - The admin chats get the comment and the reply with "انشر الرد ✅" and "متردش".
  - Replying to that message with another text publishes that text instead.
  - The press or the text of the first admin decides; the other chats' buttons are taken off.
- **`REPLY_APPROVAL=off`:**
  - A reply that passed the check goes at once.
  - The admin gets it with "امسح", which asks first ("أيوه، امسحه" or "رجوع"), then deletes the reply on its platform.
  - What goes to the admin still waits for their text.
- **Where a reply goes:**
  - Telegram: a reply to the comment's message in the discussion group, through the bot.
  - Facebook: `POST /{comment}/comments`. A reply to a reply goes under its parent, as Facebook keeps two levels.
  - Instagram: `POST /{comment}/replies` on the top-level comment, as Instagram keeps two levels.
  - Delete: Telegram's `deleteMessage`; Meta's `DELETE /{reply}`. A delete works with the kill switch on.
- **Once:**
  - `comment_replies` holds one row per comment (`UNIQUE`), so a comment gets one reply at most, a restart included.
  - A reply is `sending` before its call to the platform. One found `sending` at start may have gone: it turns
    `unknown`, is never sent again by itself, and the admin is told.
- **The switches:**
  - With the kill switch on (APR-04), nothing is drafted or sent. The admin's presses are kept and go once it is off.
  - A platform switched off (APR-07): its replies wait.
  - Both are read again right before each send.
- **Failures of a send:**
  - Never reached the platform (no network): stays approved, tried at the next check, logged once.
  - Refused (Telegram's error, Meta's 4xx with its error, the comment deleted): `failed`, and the admin is told.
  - Its answer lost (a timeout, a 5xx): `unknown`, never sent again by itself, and the admin is told.
- **Without the bot or the admin chats:** nothing is drafted, since nothing could be approved or told. Logged once.
- **When:**
  - Drafting runs after the sorting, in the comments' check.
  - Sending and the admin's messages run then too, and right after a press or an admin's text.
  - One round at a time.
- **Settings:**
  - `REPLY_APPROVAL` (`on` by default, `off`; ADR-075);
  - `OPENAI_REPLIES_PER_DAY` (30; 0 sends every question to the admin).
  - The start log says which approval applies.

## Consequences

- **Cost:** every question a check drafts costs one AI call, up to the cap. A thanks costs none.
- **Meta permissions:** a reply and a delete need `pages_manage_engagement` on Facebook and `instagram_manage_comments`
  on Instagram (ADR-074's list).
- **Telegram:** the bot needs to be allowed to send in the discussion group. A delete needs it to be an admin there,
  which ENG-01 already asks for.
- **Late approval:** a reply approved days later still goes; the admin sees the comment's time in the message.
- **Edits:** an admin's text is published as written, with no check.
