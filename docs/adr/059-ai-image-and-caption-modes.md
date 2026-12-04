# ADR-059: The image's and the caption's modes are settings; AI-written text is checked by the admin's review

- Status: accepted
- Date: 2026-12-04
- Cards: CNT-16, CNT-17

## Context

The post's image already has an AI scene (CNT-09, ADR-023, ADR-026), with the sector library image as the fallback. The supervisor asked on 2026-12-04 (S18) whether the AI could make the whole image, the current system staying for when AI is off or unavailable, and then for the caption to be written by AI too.

Claude pointed out that image models still write Arabic letters and numbers badly, and that ADR-003 says numbers and dates come only from the API, never generated. The supervisor decided that both are settings, so a mode can be changed if it goes wrong, and that the admin's review of every post is the check.

## Decision

- **`IMAGE_MODE`:** `full` (the AI makes the whole image, its text included, from the post's API values), `scene` (the AI makes the scene and the template writes the text, as now), `template` (the template with a library image). The default is `scene` until the samples show otherwise.
- **`CAPTION_MODE`:** `ai` (an AI writes the caption from the post's API values and the approved style of ADR-058) or `template` (the current builders).
- **The program keeps** the link, the WhatsApp line, the follow line, the hashtags, each platform's length check and the alt text; the AI writes only the caption's body.
- **Fallback:** AI off (no key), failing, or over its daily cap gives the template, for the image and the caption alike; the board says which mode made each image and caption.
- **ADR-003:** in the `full` and `ai` modes a number or date may be written by the AI from the API's value. This is a narrow exception for these modes only: the admin checks it before approving, as nothing is published without approval (APR-03). In `scene` and `template` the rule stays as it is.

## Consequences

- An AI mode can put a wrong number or date before the admin; the board shows the mode so the admin knows to check, and switching the setting back to `scene` or `template` stops it.
- The caption's AI uses the same `OPENAI_API_KEY`; its model and cost are chosen in an ADR when CNT-17 starts.
- Each mode and each fallback has its own tests (CNT-16, CNT-17).
