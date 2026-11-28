# ADR-035: The Instagram publisher works in four steps with the page token; Meta's limit is checked before each post; the engine's daily limit comes with PUB-04

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-03, PUB-04

## Context

ADR-006 says Instagram takes its image from an unpublished Facebook photo, and asks PUB-03 to check how long Meta keeps that photo's URL usable. ADR-034 set the Graph API version, the page token and how Meta's answers map to "nothing published" or "unknown". PUB-03's card also asks that Instagram's daily limit be "counted as in PUB-04": the engine's daily limit per platform (overview §2), which is not built yet.

Meta's documentation as of 2026-11-28 says:

- **Publishing:** with Facebook Login, an Instagram business account publishes through graph.facebook.com with a page token that has `instagram_basic`, `instagram_content_publish` and `pages_read_engagement`. It takes two calls: `POST /<IG_ID>/media` with a public JPEG `image_url` and the caption makes a container, and `POST /<IG_ID>/media_publish` with its `creation_id` publishes it. The container's `status_code` says when it is ready (`FINISHED`, `IN_PROGRESS`, `ERROR`, `EXPIRED`).
- **Limit:** the pages disagree, 50 or 100 posts in a moving 24 hours. `GET /<IG_ID>/content_publishing_limit` gives the live use (`quota_usage`) and the total (`config.quota_total`).
- **Captions:** at most 2,200 characters and 30 hashtags.
- **Photo URLs:** the docs give no lifetime for a photo's image URLs. They are signed CDN addresses that carry their own expiry.

The supervisor chose, on 2026-11-28, to check Meta's limit in PUB-03 and to build the engine's daily limit in PUB-04. Claude chose the rest while building PUB-03.

## Decision

- **Steps:** at the post's time the publisher:
  1. asks `content_publishing_limit`, and refuses when `quota_usage` has reached `quota_total`. An answer of another shape lets the post go on, and Meta still refuses at `media_publish`.
  2. uploads the image to the page as an unpublished photo (`published=false`, no caption), and reads its largest `images` URL;
  3. makes the container with that URL and the Instagram caption, and looks at its `status_code` at once, then after 2, 5 and 10 seconds, until it is `FINISHED`;
  4. calls `media_publish`, then reads the post's `permalink`.
- **What failed:** nothing is public before step 4, so any failure in steps 1 to 3 is `NothingPublished` and the engine retries it (ADR-033). This includes a 5xx, a timeout, `ERROR`, `EXPIRED`, and a container still not ready after the waits. At `media_publish` the rules of ADR-034 apply: Meta's 4xx refusal is `NothingPublished`; a 5xx, a timeout, a body cut off or a success without an ID is unknown.
- **The link:** the post's `permalink`. If it cannot be read once the post is out, the link is `https://www.instagram.com/?media=<media ID>`, so the target is still `published` and never sent again.
- **Photo URLs (ADR-006 checked):** the URL is read and given to Instagram within seconds. Instagram fetches the image when it makes the container, and step 3 waits for that fetch to finish before publishing. The URL's lifetime therefore does not matter, and ADR-006 stands.
- **Captions:** a caption over 2,200 characters or 30 hashtags is refused before anything is sent.
- **Shared code:** one Graph client (`src/engine/publish/graph.ts`) for Facebook and Instagram, holding the token rules of ADR-034. A GET carries the token in the `Authorization` header, never in the address. The photo upload (`uploadPhoto`) is shared.
- **Setting:** `INSTAGRAM_ACCOUNT_ID` (digits), with `FACEBOOK_PAGE_ID` and `FACEBOOK_PAGE_TOKEN`; its value is never repeated in an error.
- **Daily limit:** the engine's daily limit per platform (overview §2) is built in PUB-04, and Instagram gets its own setting there. PUB-03's criterion moves to PUB-04.

## Consequences

- The page token needs `instagram_basic` and `instagram_content_publish` too. The README's steps ask for them with the Facebook ones, so one token serves both.
- Each Instagram attempt leaves one unpublished photo in the page's media, as ADR-006 said; a retry leaves another.
- An Instagram send can take up to about 17 seconds longer while the container gets ready; the program's stop waits for it (ADR-033).
- Until PUB-04, the program's own posts per day (at most 10 a platform, plus the archive post) keep Instagram far under Meta's limit, and step 1 catches anything else.
