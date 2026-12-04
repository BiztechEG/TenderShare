# ADR-060: The three design directions are kept and taken in turn, and compared by their clicks

- Status: accepted
- Date: 2026-12-04
- Cards: CNT-15, CNT-18, EXT-06

## Context

For CNT-15 (ADR-058) Claude made three design directions as samples (`data/samples/directions/`): A, the photo leads (a full photo with a dark shade, the hook in white); B, the deadline leads (light, a large calendar tile); C, the opportunity ticket (a photo above a white ticket with the hook, the city and the deadline on its stub). The supervisor on 2026-12-04 asked whether all three could be kept, taken in turn or set by a setting, as a change may feel fresh to followers but its effect is unknown.

Claude advised that a fixed look helps followers recognise the brand, that the three share the logo, colours and font so a change is not confusing, that each direction multiplies the templates and their tests, and recommended two directions in a test of a few weeks before fixing the winner. The supervisor chose all three in turn, measured by the clicks on the posts' short links (EXT-06), and the WhatsApp number in the caption only.

## Decision

- **Three directions**, each with every template (tender post and story, the archive and its story, the educational post and its story); a paid teaser looks as a free tender does (ADR-058).
- **`POST_DESIGN`:** `rotate` (the default: the directions in turn, post by post, so each gets a share of every platform and hour) or `A`, `B`, `C` to fix one.
- **Each post records its design**; the board shows it. A swap or a new design keeps the post's direction.
- **Compared by clicks:** EXT-06 counts the clicks per tender too, and the weekly report gives the clicks per design with each design's number of posts (CNT-18). The supervisor fixes a design with the setting when the numbers say so.
- **The WhatsApp number** leaves the image and stays in the caption (CNT-02).

## Consequences

- Three times the templates and their render tests; a change to the brand (a colour, the logo) is made in each.
- A few weeks of posts are needed before the clicks of three designs differ by more than chance.
- No site change for the comparison beyond EXT-06's count per tender, which the sites already record by the short link.
