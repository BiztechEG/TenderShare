# ADR-056: The weekly report goes out with posts first; clicks come later through the sites' API

- Status: accepted
- Date: 2026-12-04
- Cards: EXT-02, EXT-06

## Context

EXT-02 asks for a report to the admin on Telegram every Sunday at 10:00: posts and clicks per platform and sector. The posts and their tenders are in TenderShare's own database: a published target has its `published` event, and a tender post's sector is in the tender as the API sent it (`tenders.record`). The clicks are not: EXT-03 records them in each site's `social_clicks` table (ADR-037, ADR-038), no API answers them, and TenderShare may not read a site's database (ADR-003). Getting them means a new endpoint in both systems, the old one first, with its own reviews and live checks.

The supervisor chose on 2026-12-04 to send the report with the posts now and to move the clicks to a card of their own, EXT-06, rather than build the endpoint in both sites inside EXT-02.

## Decision

- **When:** every Sunday at 10:00 Cairo time, to the admin's Telegram chats (`TELEGRAM_CHAT_IDS`), as a plain message, not an alert; with the bot off it goes to the log. The program checks on the hour: a Sunday's report not sent by 10:00 (the program was off, or no chat took it) goes at the next check that week. Each week is sent once (`weekly_reports`). The week the program first starts in is recorded as skipped, not sent: the week before it was not the program's, so its first report is the next Sunday's.
- **Which week:** the seven days before the report's Sunday, Sunday 00:00 to Saturday 23:59, by when each post went out (its `published` or `marked published` event).
- **Per platform:** the posts that went out there, a post and its story counted apart, and the feed posts split by kind (free tender, paid teaser, digest, archive).
- **Per sector:** the tender posts (free and paid) that went out on at least one platform, by the sector in the tender's record; a post counted once whatever its platforms. A tender with no sector is counted as "من غير قطاع".
- **Clicks:** the report says they are not counted yet. EXT-06 adds them through `GET /api/social/clicks` in both sites; TenderShare never reads `social_clicks` itself.
- A week with nothing published still gets its report, saying so.

## Consequences

- The report needs no site change and no new setting; it lives with the tender idea (`src/tenders/`), and the engine only answers which targets went out between two times (ADR-017).
- Until EXT-06, the clicks EXT-03 records are read only in the sites' databases.
- A post published before its tender's record was kept (none today) would count under "من غير قطاع".
