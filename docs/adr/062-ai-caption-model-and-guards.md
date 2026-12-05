# ADR-062: The AI caption: its model, what it writes, and the checks that send it back to the template

- Status: accepted
- Date: 2026-12-05
- Cards: CNT-17

## Context

ADR-059 made the caption's mode a setting (`CAPTION_MODE`: `ai` or `template`) and left the text model and its cost to be chosen when CNT-17 starts. It also allowed, for the `ai` mode only, a number or date written by the AI, checked by the admin before approving.

OpenAI's price list on 2026-12-05 (per million tokens, standard tier): `gpt-6-luna` $0.10 in and $0.50 out, `gpt-6.1-terra` $1 and $5, `gpt-6.2-sol` $2 and $10. One caption is about 1,500 tokens in and 400 out, so ten posts a day cost at most about $3 a month with `gpt-6.1-terra`.

The supervisor chose on 2026-12-05: `gpt-6.1-terra`; tender posts only; a number the AI writes that is not in the tender's values sends the caption back to the template; the default mode stays `template` until the samples are seen.

## Decision

- **Model:** `OPENAI_CAPTION_MODEL`, `gpt-6.1-terra` by default, through OpenAI's Responses API (`POST /v1/responses`) with the same `OPENAI_API_KEY`. At most `OPENAI_CAPTIONS_PER_DAY` (30 by default) asks a Cairo day; a failure leaves the API alone for 10 minutes, as the images do (ADR-026).
- **Default:** `CAPTION_MODE=template`; the supervisor sets `ai` in `.env` after the samples.
- **Scope:** the tender posts only, free and the paid teaser. The archive post, the educational post and the Telegram digest keep their templates.
- **What the AI writes:** only the caption's opening lines, from the tender's API values (type, sector, city, title, the entity only with `ENTITY_NAME_MODE=real`, the deadline as the template writes it), in the approved style of ADR-058. A paid teaser's is asked from the fields the site sends for it only (ADR-007). The program adds the call to comment, the call to the site, the link, the WhatsApp line, the follow line and the hashtags exactly as the template does, and checks each platform's length; the alt text stays the program's (CNT-14).
- **One ask per tender:** its text is saved by the tender and reused by every platform, a retry of the day and a new image; a swap's new tender gets its own.
- **Checks; any failing gives the template caption:** the deadline written exactly as given; every number in the text found in the values sent; no link, hashtag, mention, phone number or subscriber wording (ADR-058); at most 6 lines and 500 characters; and every platform's caption within its limit.
- **The board and the bot** say which made the caption: an AI caption is marked to be read before approving; the template in place of the AI says why (off, the day's cap, failed, or which check it failed).

## Consequences

- With the number check, ADR-003 holds in practice for the caption: an AI caption carries only the API's numbers, though in its own words; the admin still reads it.
- A model OpenAI retires, or one that does not answer the Responses API, fails every ask: the posts take the template caption with "failed" on the board until `OPENAI_CAPTION_MODEL` is changed.
- The archive and educational posts can be added later as a new decision.
