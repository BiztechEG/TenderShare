# ADR-026: The post image uses gpt-image-2 at medium quality; a failure pauses the API and the board names the fallback

- Status: accepted
- Date: 2026-11-28
- Cards: CNT-09

## Context

ADR-023 makes each day's post image with OpenAI's image API, with the sector library as the fallback, and leaves the model, the quality and the details of the fallback to the card. The quality sets the cost: at 1536×1024, `gpt-image-2` costs about $0.005 (low), $0.04 (medium) and $0.17 (high) an image (third-party price guides, November 2026). The supervisor chose the model and the quality on 2026-11-28.

## Decision

- Settings: `OPENAI_IMAGE_MODEL` (default `gpt-image-2`), `OPENAI_IMAGE_QUALITY` (`low`, `medium`, `high` or `auto`; default `medium`), and `OPENAI_IMAGES_PER_DAY` (default 10; 0 turns the API off). The key is `OPENAI_API_KEY`, only in `.env`; without it the API is off.
- Each image is landscape 1536×1024, asked as JPEG. It is saved under `<DATA_DIR>/images/<day>/generated/`.
- The daily cap counts the images made on a Cairo day: the day's posts, swaps and "new image" alike.
- The program asks for an image only for a tender whose post fits its text, so no image is spent on a post that is not made.
- One request waits at most 2 minutes. A failure (no answer, an error, a refusal, an answer with no image) pauses the API for 10 minutes: the posts made meanwhile take library images, so the day's posts never wait on one failure after another.
- A post whose image came from the library says so on the board and in the bot, with the reason: the API is off, the day's cap is reached, or the API failed.
- "New image" asks the API again; when it cannot, it takes another library image, as before.

## Consequences

- At most about $0.40 a day with the defaults.
- The admin sees from each post whether its image is generated, and why not.
- Changing the model or the quality is a setting, not a code change.
