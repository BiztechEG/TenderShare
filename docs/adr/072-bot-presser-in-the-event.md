# ADR-072: A press on the bot records the person's Telegram name in its event

- Status: accepted
- Date: 2026-12-10
- Cards: APR-14

## Context

The approval messages go to every chat in `TELEGRAM_CHAT_IDS` (APR-02), and any of them can approve, reject or swap.
The event of a press says only `bot`, so with more than one admin the history cannot say who pressed (S24). The
supervisor chose the name Telegram gives the person over a name set for each chat in `.env`.

## Decision

- **Who pressed goes in the event's `detail` as `who`:** `{ chat, name, username }`, taken from the press: the chat's
  ID, the first and last name joined, the @username without `@`. Spaces are collapsed and each text is cut to 64
  characters; a missing one is `null`. No new column: `approved_by` stays the source (`bot`).
- **Only presses on the bot carry it:** approve, reject and swap. The board, the scheduler, the idea and a restore record
  no person.
- **The history shows it beside the source:** "من تليجرام (أحمد علي، @ahmed_x)", the chat's ID when the press had no name
  ("من تليجرام (chat 222)"), escaped like every other text. An event recorded before APR-14 says "من تليجرام" alone.

## Consequences

- The name is as it was at the press: a later rename on Telegram does not change old records; the chat ID is the key
  that stays.
- Nothing to set up: a new admin chat shows its person's name on its first press.
- Only the history shows the name; the bot's answers and alerts are unchanged.
