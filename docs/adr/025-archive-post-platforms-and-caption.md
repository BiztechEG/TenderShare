# ADR-025: The archive post goes to every platform, with a list caption

- Status: accepted
- Date: 2026-11-27
- Cards: CNT-08

## Context

ADR-008 adds a daily post announcing that the day's tender archive is ready, published as soon as the admin approves it. It left open which platforms the post goes to and the wording of its caption. The supervisor chose on 2026-11-27.

## Decision

- The setting `ARCHIVE_PLATFORMS` names the platforms the archive post goes to; by default every platform (Telegram, Facebook, Instagram, LinkedIn and WhatsApp). The archive page is open to visitors and lists all the day's tenders, so it suits LinkedIn and WhatsApp too.
- The caption, every number and the date from the archive endpoint:
  - `📚 أرشيف مناقصات النهارده جاهز`
  - `📅 {date}` (the long date, as in the tender caption)
  - `🔢 {tender_count} مناقصة`
  - `أكتر القطاعات:` then one line `• {name}: {count}` for each of the top 3 sectors; left out with its lines when the answer has no sector
  - `شوف كل مناقصات اليوم على موقعنا 👇`
  - the archive link, the WhatsApp line, and the hashtags `#مناقصات_مصر #أرشيف_المناقصات #مناقصات` (left out on Telegram, as in the tender caption)

## Consequences

- LinkedIn and WhatsApp get a second post on the days the archive is posted.
- Changing the platforms is a setting; changing the wording is a new ADR superseding this one.
