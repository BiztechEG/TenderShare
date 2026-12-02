# ADR-050: The line asking to follow the other platforms

- Status: accepted
- Date: 2026-12-02
- Cards: CNT-11

## Context

The supervisor asked on 2026-12-01 (S11) that every caption ask the reader to follow the program's other platforms, with their public links, and on Instagram the account names, since a caption's links do not open there (CNT-11). The card left open how the line is written, where it goes in the caption and where its values come from. The supervisor approved the form below on a sample on 2026-12-02.

## Decision

- The line is "تابعنا كمان على: " followed by each other platform's Arabic name (`PLATFORM_NAMES`) and what it shows, in the order of `PLATFORMS`, joined by " | ", on one line. The platform the caption is posted on is never named.
- Outside Instagram it shows each platform's link. On Instagram it shows the account name, or the link without `https://` when no name is set.
- The values are settings: `FOLLOW_<PLATFORM>` (a whole http or https address, otherwise the program does not start) and `FOLLOW_NAME_<PLATFORM>`. A platform with nothing to show is left out; with none left there is no line.
- It goes after the WhatsApp line, so in a feed caption it comes before the hashtag line (the hashtags stay last) and it is the last line of Telegram's caption.
- It is in every kind of post: free tenders, paid teasers, the archive post (each platform its own line) and the 09:00 digest (Telegram's line).
- It is part of the caption, so the caption limits apply to it (FIX-01, ADR-044): a tender whose caption fits only without the line is passed over, and the digest drops tenders until it fits with it.

## Consequences

- Every caption grows by the line (about 150 characters with every platform set), so a few long tenders that fitted before are passed over on WhatsApp (1024) and Telegram (1024 with a photo).
- The line holds no number or date; its links are settings, not generated (ADR-003).
- A link is changed in `.env`, and takes effect at the next start for posts made after it; posts already made keep the line they were made with.
- A name with no link shows only on Instagram.
