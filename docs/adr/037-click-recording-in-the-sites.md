# ADR-037: The sites record a post's click in `social_clicks` and forward with `utm_source`

- Status: accepted
- Date: 2026-11-28
- Cards: EXT-03

## Context

ADR-036 put the platform in every tender link a post carries (`/s/{id}?s=<platform>`). It left to the sites' part of
EXT-03 how a click is recorded, how link-preview bots are told from visitors, and how free posts are told from paid
teasers. Today the old site's `/s/{id}` (`HomeController::short`) only forwards to the tender's page; the daily emails
use the same link without `s`. Every site change is made in both systems the same way (ADR-003).

The supervisor decided on 2026-11-28: a table and `utm_source`; preview bots recorded with a bot mark, not left out;
free or paid taken from the tender itself.

## Decision

- **When:** a request to `/s/{id}` whose `s` is one of `telegram`, `facebook`, `instagram`, `linkedin`, `whatsapp`, for
  a tender that exists, is recorded. Any other `s`, or none (the daily emails, old links), forwards as before: no row,
  no `utm_source`.
- **The table `social_clicks`**, the same in both systems:
  - `tender_id`, `platform` (one of the five);
  - `access`: `free` or `paid`, from the tender's own free flag at the click, by the rule the API uses (`free = 1` is
    free in the old system);
  - `is_bot`: true when the User-Agent is empty or names a link-preview bot or a crawler (facebookexternalhit,
    Facebot, meta-externalagent, TelegramBot, WhatsApp, LinkedInBot, Twitterbot, Slackbot, Discordbot, or the words
    bot, crawler, spider, preview);
  - `user_agent`: the first 255 characters, kept so the bot rule can be checked again later;
  - `clicked_at`: Cairo time.
  - Nothing that names a person: no IP, no cookie, no user ID.
- **Forward:** to the tender's page as today, with `utm_source=<platform>&utm_medium=social` added, bots included (a
  preview needs the page).
- **A failure to record never stops the forward:** it is logged and the visitor still reaches the tender.
- **Reading the numbers** (a report or a page) is not part of EXT-03.
- **Order:** the old system first, then the new one the same way (ADR-003), each in its own small review batch
  (ADR-036).

## Consequences

- Each system needs a migration on its server before its code goes live; the supervisor deploys both.
- Clicks are counted per system: after the cutover only the new one records.
- A bot that hides its name counts as a visitor; `user_agent` lets the rule be tightened later without losing rows.
- The table grows by one row a click, small at this volume; no clean-up job is planned.
