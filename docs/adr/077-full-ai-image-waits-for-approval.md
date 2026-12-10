# ADR-077: With approval off, a post with a full AI image still waits for approval

- Status: accepted
- Date: 2026-12-10
- Cards: APR-15

## Context

ADR-073 lets `APPROVAL=off` publish posts on their automatic checks only, and with it ADR-059's reliance on the admin's
review no longer holds. Review batch 93 (RV93-02) pointed out that in `IMAGE_MODE=full` the AI writes the image's text
and numbers, which ADR-059 already says image models get wrong in Arabic, and that no automatic check reads them. The
supervisor, 2026-12-10, chose to keep approval for those posts, over falling back to `scene` or publishing them as they
are.

## Decision

- With `APPROVAL=off`, a post whose image was made in the `full` mode waits for the admin's approval as with `on`
  (APR-03); posts with a `scene` or `template` image (the text written by the template) go out by themselves.
- An AI-written caption (`CAPTION_MODE=ai`) goes out on its checks, as ADR-073 says.
- This narrows only ADR-073's "AI text goes out on its automatic checks only"; the rest of it stands.

## Consequences

- With `IMAGE_MODE=full`, turning approval off changes little: the admin still presses for each post. `scene` is the
  mode for a program that runs by itself.
