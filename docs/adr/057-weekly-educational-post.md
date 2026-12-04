# ADR-057: One educational post a week from a fixed library, with the subscription's benefits and a cost a day from a setting

- Status: accepted
- Date: 2026-12-04
- Cards: EXT-04

## Context

EXT-04 asks for educational posts from a fixed content library that go through the same board and approval. The supervisor decided on 2026-12-04 (S17):

- Claude drafts the library and the supervisor approves its texts before it goes live.
- One post a week, on a day and at a time set in the settings (for example Tuesday 12:00); the library cycles.
- Telegram, Facebook and Instagram only, as a setting. LinkedIn's and WhatsApp's daily limits stay as ADR-039 set them.
- A new design in the site's brand, with its story (EXT-01); the samples go to the supervisor before the publishing part is used.
- The library also says what the subscription gives and how it saves the customer time and money.
- A number may be a cost a day ("بأقل من X جنيه في اليوم"), never the subscription's price.

ADR-003 says numbers and dates come only from the API. That rule is about tenders and site data; a library text approved by the supervisor is neither, and the cost a day is a figure the supervisor chooses, not one Claude makes up.

## Decision

- **Library:** `src/tenders/content/lessons.ts`, a fixed list in a fixed order. Each lesson has a stable ID, a topic (`tip`: a tip on taking part in tenders; `subscription`: one benefit of the subscription), a short title, one sentence for the caption and three points. It is a draft until the supervisor approves its texts.
- **Only real benefits:** a subscription lesson names only what both site systems give (full tender details with the entity, the booklet and attachments when available; sector alerts by WhatsApp, Telegram or email by package; filters by sector and specialty; the tenders collected daily from newspapers and official sources; control of the messages received). Nothing a registered visitor already sees on the new site (the booklet's price, the deposit) is claimed as a subscriber's benefit, and nothing only one system has (saved searches, awards, an app, the archive after expiry).
- **The cost a day:** `EDUCATION_DAILY_COST` (a whole number of pounds, 1 to 1000), written where a lesson has `{dailyCost}`. The price is never shown. While the setting is empty, a lesson that needs it is left out of the cycle. This is a narrow exception to ADR-003 for library texts the supervisor approved; tender numbers and dates still come only from the API.
- **When:** on `EDUCATION_DAY` (default Tuesday), from 07:00, the next lesson becomes one post with its story, due at `EDUCATION_TIME` (default 12:00, at least 08:00) and closing for approval 30 minutes before it, as the day's posts do. The check runs on the hour. A week gets one post at most (`lesson_weeks`).
- **Platforms:** `EDUCATION_PLATFORMS` (default `telegram,facebook,instagram`; `none` turns the posts off), less any platform switched off on the board (ADR-046). The settings check counts the educational post in each of its platforms' daily limits, twice on a platform with stories (ADR-052).
- **Order:** after the lesson the last educational post shows now (a swap counted), from the first again after the last. A weekday whose approval closed with no post made (the program was off, or every platform switched off) is recorded as missed, and the next week takes the same lesson.
- **Caption:** 💡 or ⭐ with the title, the sentence, the three points as ✅ lines, the call (to follow the new tenders, or to see the packages), `EDUCATION_URL` (default `https://tenderegypt.com`), the WhatsApp line and the follow line (CNT-11); the feed's has hashtags, Telegram's none. Alt text: the title and the points, ending with "مناقصات مصر" (ADR-053).
- **Board and bot:** the same approval as every post. "Swap" gives the next lesson of the library; "a new design" is refused, as a lesson has one design.

## Consequences

- No site change, and no tender data in the post; the post lives with the tender idea (`src/tenders/`), the engine only stores and publishes it (ADR-017).
- Changing a lesson's text means a code change and the supervisor's approval; a lesson's ID never changes once posted, as the order finds the last lesson by it.
- On its weekday, Instagram's default daily limit (10) is reached exactly by its three posts, the archive and the educational post, each with its story; more posts a day there need a larger limit, and the settings check says so.
