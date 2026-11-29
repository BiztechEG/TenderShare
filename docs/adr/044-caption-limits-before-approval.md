# ADR-044: Each platform's caption limits in one table, checked before approval

- Status: accepted
- Date: 2026-11-29
- Cards: FIX-01

## Context

Review batch 33 (RV33-01) found that only the publishers checked a caption's length, at publish time. A caption over a platform's limit could be approved and then refused when its time came. EXT-03 adds up to 12 characters to each link (`?s=instagram`). Each publisher kept its own limit, and Facebook had none.

The limits, searched on 2026-11-29:
- **Telegram:** 1024 characters for a photo's caption and 4096 for a text message (Bot API).
- **Instagram:** 2200 characters and 30 hashtags (Graph API).
- **LinkedIn:** 3000, from its help on posting. The Posts API publishes no maximum.
- **WhatsApp:** 1024 for a photo's caption. This comes from guides and the Business Platform's limit; WhatsApp gives no figure for channels.
- **Facebook:** Meta's Graph API docs publish no maximum for a post's `message`. 63,206 is the figure guides repeat.

On 2026-11-29 the supervisor chose:
- a tender with a caption over a limit is passed over and logged, like one whose text does not fit the image (CNT-03);
- Facebook takes 63,206, recorded as not from Meta;
- the bot needs no check: it has no caption edit, and the refusal sits in the posts.

## Decision

- **One table:** `CAPTION_LIMITS` in `src/engine/caption-limits.ts`, one row per platform. `captionOver` says how a caption goes over its platform's limit, and `captionProblem` gives the admin's note with the length and the limit. A caption's length is JavaScript's count (UTF-16 units), so an emoji counts as two and the count is never under the platform's.
- **The publishers** refuse a caption over the table's limits before sending anything (`checkCaptionFits`, `NothingPublished`). A caption saved before this change can still be over a limit. Facebook now checks too.
- **The posts** refuse a caption over its platform's limits (`PostRefused`) when a post is made, when a caption is edited, when a platform is added, on new content (a swap), when a target is sent again for approval with a new time, and on approval. The note gives the length and the limit, on the board too. A post with no image is a Telegram text message, so it gets 4096. Approval checks every caption waiting for it and refuses the whole approval, so a caption saved before this change is never approved (RV40-01).
- **The day's posts and swaps** check a tender's captions for the post's platforms before its image is asked for or drawn. A swap checks only the platforms whose targets are open (`prepared`, `approved`), not one taken off (RV40-02). A tender with one over its limit is passed over for the day, or for that swap, with the log line `Tender <id> was passed over: its <platform> caption is <n> characters, over the limit of <limit>`.
- **The digest** (a Telegram text) drops tenders from its end until it fits in 4096 and logs how many it left out. With fewer than 3 left, no digest is made, and the log says why. A tender left out is not counted as posted.

## Consequences

- No post is offered for approval with a caption that a publisher would refuse.
- A tender with a very long title can be left out of a day where it would fit some platforms but not others. Today's titles must fit the post's image, so this is rare.
- Facebook's 63,206 is not Meta's figure. If Meta refuses a long caption, the publisher's answer still says so at publish time.
- A new platform adds its row to `CAPTION_LIMITS`, and both the publisher and the posts use it.
