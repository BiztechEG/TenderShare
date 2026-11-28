# ADR-036: Post links carry the platform as `?s=<platform>`

- Status: accepted
- Date: 2026-11-28
- Cards: EXT-03

## Context

EXT-03 asks the sites to record which platform a click on `/s/{id}` came from, in both systems (ADR-003). ADR-003 already says `/s/{id}` must accept the platform. Before the sites can record anything, the posts must carry the platform in their links. Today every caption uses the API's `public_url` as it is, and the feed platforms share one caption.

The supervisor chose, on 2026-11-28, to build EXT-03 with small reviews. Claude splits it into three review batches on one branch (one card, one branch, `docs/process.md` §6): TenderShare's links first, then the old site, then the new one. The links can go first because both sites ignore a query parameter they do not know.

## Decision

- **Link format:** every tender link a post carries is the API's `public_url` with `s=<platform>` added (`trackedUrl`). The value is the platform's name: `telegram`, `facebook`, `instagram`, `linkedin` or `whatsapp`. A query the URL already has is kept, and an old `s` is replaced.
- **Where it applies:**
  - each platform's caption of a tender post, free or paid teaser, built per platform;
  - the 09:00 Telegram digest, whose links carry `s=telegram`.
- **Where it does not apply:** the archive post's link stays as the API gives it. It points to an archive page, not to `/s/{id}`, and EXT-03 is about tender clicks.
- **Unchanged:** nothing else in a caption changes. Numbers and dates still come only from the API (ADR-003).
- **Later:** how the sites record a click, and how they tell free posts from paid teasers and visitors from link-preview bots, is decided with the old site's part of EXT-03.

## Consequences

- Facebook, Instagram, LinkedIn and WhatsApp now get different captions: the same text with a different link.
- Until both sites record the parameter, it has no effect, and links work as before.
- Posts already approved keep their old links; only new posts, and posts regenerated or swapped, get the new ones.
