# ADR-034: The Facebook page publisher uploads a published photo with a page token; Graph API v26.0

- Status: accepted
- Date: 2026-11-28
- Cards: PUB-02, PUB-03

## Context

ADR-015 says Facebook is published by the program at the post's time to `/{page-id}/photos` as a published photo, with nothing scheduled inside Facebook. ADR-033 puts the retries, the kill switch check and the stop in the engine's run, so PUB-02 only has to send once and say when nothing went out. PUB-02 still has to choose the Graph API version, how the image and the token are sent, and which of Meta's answers mean nothing was published. Claude chose this while building PUB-02 (2026-11-28), from Meta's documentation as of that day:

- the Graph API changelog: v26.0 is the latest Graph API version (2026-07-29); each version is supported about two years;
- the Marketing API changelog: v27.0 (2026-11-04), not yet a Graph API version;
- the Page Photos reference: `POST /{page-id}/photos`, the image as the `source` file or a `url`, `published` true by default;
- the Pages API posts guide: a page access token from a person who can do the CREATE_CONTENT task, with `pages_manage_posts`, `pages_read_engagement` and `pages_show_list`.

The card's "scheduling window" no longer applies: since ADR-015 nothing is scheduled inside Facebook.

## Decision

- **Settings:**
  - `FACEBOOK_PAGE_ID` (digits) and `FACEBOOK_PAGE_TOKEN` (a long-lived page token), both or neither;
  - `FACEBOOK_GRAPH_VERSION`, `v26.0` by default, changed only when Meta retires it;
  - no setting is ever repeated in an error, since a token pasted in the ID's place would be.
- **The request:** one multipart `POST https://graph.facebook.com/<version>/<page-id>/photos` with:
  - `source`: the post's image file;
  - `message`: the Facebook caption;
  - `published=true`;
  - `access_token`, in the body and never in the address, since an address can end up in a log.

  An upload, not a `url`: the images live on the admin's PC, with no public address (ADR-006).
- **The link:** `https://www.facebook.com/<post_id>` from Meta's answer, or the photo's `id` when there is no `post_id`. It is the target's external ID (ADR-032).
- **Meta's answers (ADR-016):**
  - **Nothing published (`NothingPublished`)**, so the engine retries it:
    - a 4xx answer carrying Meta's `error`;
    - a connection that never reached Meta (the codes are shared with Telegram in `notSentCode`);
    - a post with no image, or an image that cannot be read.
  - **An expired or revoked token** (codes 102 and 190) is refused too, and its alert says to make a new token for `FACEBOOK_PAGE_TOKEN`.
  - **Unknown** (it may have gone out):
    - a 5xx;
    - another error without Meta's `error`;
    - a success without an ID;
    - no answer within 120 seconds, or an answer lost on the way.
  - The token is cut out of every message.
- **Wiring:** the program publishes to Facebook only when both settings are set. Without them a Facebook target waits approved and is missed an hour after its time (PUB-07), as Telegram's does without `TELEGRAM_CHANNEL`.

## Consequences

- The admin makes the Meta app and the long-lived page token once (README). A page token made from a long-lived user token does not expire, but it stops working if the person's password or role changes. The alert then says so.
- PUB-03 (Instagram) uses the same page token and version for its unpublished Facebook photo (ADR-006).
- When Meta retires v26.0 (about two years after July 2026), the version setting is raised after checking the changelog. No code change is needed unless the photos endpoint changes.
- A 5xx makes the target `unknown`. The admin looks at the page and settles it on the board ("لقيته: اتنشر" or "ابعته تاني"), rather than risking a second post.
