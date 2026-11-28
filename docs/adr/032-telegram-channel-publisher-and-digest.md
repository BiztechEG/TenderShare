# ADR-032: The Telegram channel publisher and the 09:00 digest

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-01, PUB-06, CNT-01, APR-03

## Context

PUB-01 is the first publisher. It sets how every publisher plugs into the engine, what is saved of a platform's answer, and what happens before PUB-06 adds retries. It also adds the 09:00 "مناقصات النهارده" message. The supervisor chose the digest's form and its tenders on 2026-11-28: a text message with the links and no image, made of the day's best free tenders (the single posts' tenders first, then the next best). ADR-016 already sets that a refusal is "nothing published" and a timeout or a lost answer is "unknown", never sent again by itself.

## Decision

- **One interface:** a publisher publishes one claimed target and returns its link; it throws `NothingPublished` when the platform's answer (or a check before the call) shows nothing went out. Any other error means it may have gone out.
- **The minute's run:** `PUBLISH_JOB` runs every minute, and at start when any publisher is set. It takes `posts.due()`, claims each target whose platform has a publisher (`publishing`, one transaction), sends it once and saves the answer at once (`settle`). A platform with no publisher leaves its targets `approved`; after an hour they are missed (ADR-030).
- **No retries until PUB-06:** `NothingPublished` makes the target `failed`, any other error makes it `unknown`; both keep the reason in `last_error` and tell the admin. Neither is sent again by itself.
- **The link is the external ID:** `https://t.me/<name>/<message>` for a public channel, `https://t.me/c/<id>/<message>` for a private one.
- **Telegram:** a post with an image goes out with `sendPhoto` and its Telegram caption; a post with no image (the digest) with `sendMessage`, with no link preview. A caption over 1024 characters with a photo, or 4096 for a text, and an image that cannot be read are refused before any call (nothing published). Telegram's error answer is "nothing published"; so is a connection that never reached it (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ENETUNREACH`, `EHOSTUNREACH`). The token is never in a message.
- **The channel:** `TELEGRAM_CHANNEL` in `.env`, the channel's `@name` or its ID (`-100…`); it needs `TELEGRAM_BOT_TOKEN`. The approval bot is the same bot, an admin of the channel with posting rights only. Without it nothing is published to Telegram, and the start log says so.
- **The digest:** a post of kind `digest`, Telegram only, at 09:00, with no image. It is made with the day's posts while its approval is open (until 08:30, APR-03), with `TELEGRAM_DIGEST_SIZE` tenders (3 to 5): the day's free single posts' tenders first, topped up with the next best free tenders by CNT-01's rules; none with fewer than 3. Each line has its number, type, sector, title and link; then the call to the site and the WhatsApp line. No date, no entity and no hashtags, so nothing in it is typed rather than taken from the API. Its tenders count as posted (CNT-01). It has no swap and no new image; a single post swapped later does not change it.

## Consequences

- PUB-02 to PUB-05 add a publisher each and nothing else in the engine.
- Until PUB-06, a target stuck in `publishing` after a crash stays there, and a failed or unknown target is only on the board and in the alert.
- The digest's tenders are taken out of later days' choices, even if the digest is rejected.
- The first post goes to a private test channel set in `TELEGRAM_CHANNEL`, then the setting is changed to the real channel.
