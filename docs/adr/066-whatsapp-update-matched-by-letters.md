# ADR-066: The WhatsApp publisher knows its update by the caption's letters and digits

- Status: accepted
- Date: 2026-12-06
- Cards: FIX-13

## Context

ADR-043 (step 7) takes an update as the one Send made when it is the channel's newest, has an id the channel did not have before Send, and its text holds the caption's first 60 characters "once emoji and spaces are left out". On 2026-12-06 post 24 (the archive post) went out on the WhatsApp channel, but was saved `unknown` ("الرسالة الجديدة ماظهرتش في القناة"); the supervisor confirmed it was there.

The real channel page, read the same day with the program's profile (nothing sent), showed why: WhatsApp shows the lines that start with "• " as a list (`<ul><li>`), and the bullets are not in the update's text. Post 24's first bullet is within the caption's first 60 characters; post 23's (2026-12-05) fell just after them, so it was confirmed. The update's id (`3EB0…`, one `#main [data-id]`) and its `wds-ic-delivered` icon were as ADR-043 says. WhatsApp also turns `- ` and `1. ` lines into lists and `*bold*` or `_italic_` marks into formatting, so other marks can vanish the same way.

Decided by Claude within FIX-13, as the fix of a bug; the supervisor approves it with the card's pull request.

## Decision

- The caption and the update's text are compared by their letters and digits only (`\p{L}`, `\p{N}`): no emoji, spaces, punctuation, bullets or formatting marks. The caption also loses a `1. ` at the start of a line (a numbered list's mark); the update's text does not, since a number the text itself holds stays there (RV75-02). The update's text must hold the caption's first 60 letters and digits.
- A WhatsApp caption with no letter or digit is refused before the browser opens, as nothing published: any new update would pass for it (RV75-01).
- This replaces only that text rule of ADR-043's step 7. The rest stands: the newest update, an id that is new since Send (RV38-01, RV39-02), and the wait for `wds-ic-delivered` before `published`.

## Consequences

- A caption with a list near its start (the archive post every day) is confirmed, so the admin no longer checks the channel by hand after it.
- The check reads 60 letters and digits instead of 60 characters with punctuation, a longer stretch of the caption; an older update is still never taken for the new one, since that rests on its id.
- A WhatsApp formatting rule that drops letters or digits (a keycap emoji such as 1️⃣ keeps its digit in the caption but shows as an image) would still give a false `unknown`; the WhatsApp captions have none today (the keycaps are in the Telegram digest only).
