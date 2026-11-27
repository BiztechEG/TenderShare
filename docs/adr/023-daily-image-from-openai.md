# ADR-023: Each day's post image comes from OpenAI's image API, with the sector library as the fallback

- Status: accepted
- Date: 2026-11-27
- Cards: CNT-09, CNT-04, APR-01

## Context

CNT-04 gives each feed post an illustrative image from a fixed library of 3 to 5 images per main sector, which the supervisor makes once from the prompts in `assets/sectors/README.md`. On 2026-11-27 the supervisor asked for the image of each day's post to be made through an image API instead, and kept the library made by hand. Asked which service, the supervisor chose OpenAI's image API, the same family as the tool the approved design was made with (ChatGPT), whose terms allow commercial use.

## Decision

- Each tender chosen for the day gets its own image from OpenAI's image API. The prompt is built from the tender's title, category and sector, plus the library's fixed style. It never carries a number or a date (digits are taken out of the title) nor the entity field; the style asks for no text, logos or recognizable faces.
- The key, the model and a daily cap on images are settings; the key lives only in `.env`.
- When the API fails, times out, is not set or the day's cap is reached, the post takes a sector library image (CNT-04). A post never waits on the API.
- The image is approved with the rest of the post. Nothing is published without approval (ADR-003).

## Consequences

- A running cost per image, bounded by the daily cap.
- The library is still needed, as the fallback, so CNT-04 stays.
- A generated image can show something wrong or odd; the admin sees it on the board and can ask for another (APR-01's "regenerate the image") or reject the post.
- The program sends the tender's title, category and sector to OpenAI. These are public on the site already.
