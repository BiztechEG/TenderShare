# ADR-064: The designs are compared by the week's tender posts and their clicks that week, Telegram's digest clicks apart

- Status: accepted
- Date: 2026-12-05
- Cards: CNT-18

## Context

ADR-060 compares the three designs by the clicks on their posts' links, ADR-061 adds the AI's whole image as a look of
its own, and EXT-06 gives the week's clicks as rows per tender, platform and access, by the day of the click (ADR-063).
Two choices were left:

- **Which clicks a week's numbers hold.** A click is dated by when it was made, a post by when it went out: a post of
  Saturday night gets most of its clicks the next week, and a week's clicks include older posts'.
- **Telegram's 09:00 digest** (PUB-01) lists the day's first free tenders with the same `s=telegram` link as their own
  posts, so a Telegram click on such a tender cannot be told to come from the post's image or the digest's text.

The supervisor chose on 2026-12-05 the simple week and leaving the digest's clicks out.

## Decision

- **The week's posts and their clicks that week:** per look, the tender posts (free and paid) with a target published in
  the report's week, each once, and the people's clicks of the same week on their tenders; with the clicks per post, so
  a look with fewer posts is not judged by its total. A post's clicks on an older week or after the week are not
  counted; the designs take the days and hours in turn (ADR-060), so each loses about the same.
- **A post's look is its image's:** the AI's whole image (`rendered_images.image_mode` `full`, ADR-061), else the design
  recorded for the file (`post_designs`); another image (the admin's own, APR-08, or one made before CNT-15) is a line of
  its own, not a design.
- **Only the platforms the post went out on that week:** a click from a platform the post was not published on is not
  its image's.
- **Telegram's digest apart:** a Telegram click on a tender that was also in a digest published that week counts for no
  look; the report gives their number on one line.
- The lines show only when the site answered the clicks and a post of the week has a design or the whole AI image.

## Consequences

- The numbers are per week; the supervisor reads a few weeks together before fixing a design with `POST_DESIGN`.
- Telegram counts in the comparison only for the tenders not in the digest (paid teasers, and free posts past the
  digest's size).
- The current image of the post is taken: a post's image changed after it went out on one platform (rare) counts as its
  new image.
