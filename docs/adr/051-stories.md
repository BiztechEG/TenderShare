# ADR-051: Stories on Instagram and Facebook, with the post's approval

- Status: accepted
- Date: 2026-12-02
- Cards: EXT-01

## Context

EXT-01 asks for a 1080×1920 version of each design and for stories where the platform's API allows it. The official APIs allow a story only on an Instagram business account (`media_type=STORIES`, the same container steps as a post, no stickers, so no link) and on a Facebook page (`/{page-id}/photo_stories` with the ID of an unpublished photo). A Telegram bot cannot post a channel story, the LinkedIn page has no stories and a WhatsApp channel has no status. The supervisor chose on 2026-12-02: Instagram and Facebook; a story for every post with an image; the story goes with its post under the same approval; its design is the post's design laid out tall.

## Decision

- **Where:** Instagram and Facebook only. A story has no caption and no link; its image shows the site's address and the WhatsApp number, as the post's does.
- **Which posts:** every post with an image: free tenders, paid teasers and the archive post. The digest has no image and no story.
- **A story is a target of its own:** `post_targets` gets `format` (`feed`, the default, or `story`), one target per post, platform and format. A post on Instagram or Facebook gets a story target with each of those platforms, at the feed target's time plus one minute. It is approved with the post (an approval is for the post's revision, all its open targets), and follows the same rules as any target: the approval's deadline, the post's end, the kill switch and the platform's switch, the retries, `unknown` when it may have gone out, and the admin's alerts. It has its own state and link on the board, in the bot and in the history.
- **Time and platforms:** a new time moves a post's story targets with their feed targets (plus one minute); adding Instagram or Facebook to a post adds its story, and taking the platform away takes its story too. The admin can take a post's stories away on the board, which is a change like any other (a new revision, approved again).
- **The image:** a post keeps a second image, `story_image`, empty for a post without a story. The idea renders it from `templates/story.html` with the same values as the post's image, from the API only (ADR-003); a new image and a swap make both again. The admin's own image (APR-08) is the story's image too: the platforms fit an image of another shape into a story themselves.
- **Publishing:** Instagram's story goes through the same steps as its post (the limit check, the image as an unpublished page photo, a `STORIES` container, `media_publish`); Facebook's story uploads the story image as an unpublished photo and publishes it with `photo_stories`. The story's link is what the platform gives back, else its ID, as for a post (ADR-035).

## Consequences

- Instagram's 24-hour limit takes the stories too: with three posts and the archive a day that is eight of its 50.
- A story disappears from the platform after 24 hours; the program's history keeps its record and link.
- Every place that took one target per platform now tells the post from its story: the board, the bot, the history, the restore page and the daily counts (the daily limits are for LinkedIn and WhatsApp, which have no stories).
- The page token needs no new permission for Instagram; Facebook's `photo_stories` is checked in the live test before the card is done.
