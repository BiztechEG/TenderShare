# ADR-061: A whole AI image is a look of its own, not design A, B or C

- Status: accepted
- Date: 2026-12-05
- Cards: CNT-16, CNT-18

## Context

With `IMAGE_MODE=full` (ADR-059) the image API makes the whole post, its text included, from one prompt that names no design: every full image has the same layout (the scene above, the text on navy below). The program still gave each post its place's design (ADR-060), recorded it in `post_designs` and showed "🎨 تصميم A" on the board, so CNT-18's comparison of the designs by their clicks would have counted images that do not show the design. Review batch 65 found it (RV65-01).

The options were to record no design for a full image and compare it as a fourth look, or to describe each design in the prompt so the AI copies it. The supervisor chose the first on 2026-12-05: it is simple, costs nothing more, and the AI's copy of a design could not be relied on.

## Decision

- A post whose image is the AI's whole image records no design: no row in `post_designs`, and the board and the bot show only "⚠️ الصورة كلها AI…", never "🎨 تصميم …".
- The post still keeps its place's design for its fallback: when the whole image is not made or does not load, the post shows that design with a library image, and records it.
- A new whole image of the same post records none either; a swap or a new image that falls back to the template takes the post's design, or the next one if it never had one.
- CNT-18 compares the full images as a look of their own beside A, B and C, from `rendered_images.image_mode`.

## Consequences

- The clicks per design count only posts that showed the design.
- Over a week with `IMAGE_MODE=full`, the designs appear only on the fallback posts, so their numbers are small; the full look's number answers whether the AI's image is worth it.
- Describing the designs in the prompt stays possible later, as a new decision, if the full look is kept and one layout proves too plain.
