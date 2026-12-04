# ADR-058: Every post says less: a hook, the city and the deadline on the image, a call to comment and a short link in the caption

- Status: accepted
- Date: 2026-12-04
- Cards: CNT-15, EXT-05

## Context

After the EXT-04 samples the supervisor asked on 2026-12-04 (S18) for every design to be redone: the tender post and its story, the paid teaser, the archive and the educational post. Their reasons:

- A post that gives every detail (entity, sector, city, deadline, deposit) lowers engagement: the viewer has nothing left to ask or click for.
- The "مشترك" / "للمشتركين" wording (ADR-024's paid teaser, the lock badge) is not wanted.
- The link stays in every post, short, rather than asking for a comment to get it. Claude had pointed out that Facebook demotes "comment to get it" posts, that every comment then needs a reply, and that WhatsApp channels have no comments.

The supervisor chose the content (a hook, the city and the deadline) and asked for two or three design directions first, to choose one.

## Decision

- **The image:** a short hook, the city and the deadline, with the brand. No entity, sector line, deposit, booklet price or lock. A paid teaser simply shows less; nothing says it is for subscribers.
- **The caption:** the hook, a few lines, a call to comment (a question the viewer can answer), and the link, always kept. The WhatsApp line, the follow line (CNT-11) and the hashtags stay as their ADRs set them.
- **Short links:** tender links are already short (`/s/<id>?s=<platform>`, EXT-03); the archive's link is made short with EXT-05, done with CNT-15.
- **No "مشترك" wording** on any image or caption. This supersedes ADR-024's subscriber wording; its place fallback stays. The EXT-04 lessons about the subscription may still invite to subscribe, to confirm with the samples.
- **Numbers and dates** on the image and in the caption still come only from the API (ADR-003); the hook is written by the program from the tender's own values.
- **Directions first:** two or three directions as samples (tender post and story, paid teaser, archive, educational post); the chosen one goes into every template.

## Consequences

- The templates, the caption builders, the alt text (CNT-14) and their tests change together in CNT-15.
- Comments are answered by the admin by hand for now; an automatic reply is a new request if wanted.
- A post sends more people to the site for the details, so the short link's click count (EXT-03, EXT-06) becomes the measure of a design.
