# ADR-053: Each post's own alt text, and the caption's first line and hashtags name the city

- Status: accepted
- Date: 2026-12-03
- Cards: CNT-14

## Context

Facebook shows the program's images with its own guessed alt text, "May be an image of text" (S14). The supervisor asked for an alt text on every published image and for the search improvements the posts can take; on 2026-12-03 they chose the posts' own wording only (the alt text, the caption's first line and its hashtags), not the site's link previews. Meta's current docs (checked 2026-12-03): a page photo takes `alt_text_custom` (`POST /{page-id}/photos`); an Instagram container takes `alt_text` for an image post only, not for a story or a reel (since 2025-03-24, all versions). Neither page states a length limit; third parties give 1,000 characters for Instagram. LinkedIn's image editor has an alternative text field; no limit is published (sources say anything from 120 to 4,086 characters). Telegram and WhatsApp take none.

## Decision

- **One alt text per post,** kept with it (`posts.alt_text`), written by the idea from the API's values only (ADR-003), the same for every platform. It describes the post, not the drawing, so it stays true for a new image and for the admin's own image (APR-08):
  - free tender: "<type> من <entity> ل<title>. قطاع <sector>، في <city>. متاحة لحد <date>. مناقصات مصر" (the entity as the caption writes it, CNT-05; the title as ADR-049);
  - paid teaser: the same without the entity, then "تفاصيلها للمشتركين" (public fields only, ADR-007);
  - archive post: "أرشيف مناقصات <date>: <count> مناقصة. أكتر القطاعات: <name> (<count>)، … . مناقصات مصر";
  - a part with no value is dropped; at most 400 characters, the title shortened with "…" when longer.
- **Where it goes:** Facebook's post photo and its story's photo (`alt_text_custom`); Instagram's post (`alt_text`), not its story; LinkedIn's image (the editor's alternative text field), at most once and never in the way: when the field cannot be found or filled, the post goes out without it and the failure is logged. A post without an alt text (made before this card, or the digest) is published as before.
- **When it changes:** a swap writes the new tender's; a new image (regenerate) and the admin's own image keep it. The board shows it on the post, read only.
- **The first line** of a tender's caption, free or paid, names the type, the sector and the city: "⚡ <type> | <sector> | <city>", and the "📍 <city>" line goes. **The hashtags** take the city after the sector: "#مناقصات_مصر #<sector> #مناقصات_<city> #مناقصات", the city's spaces as "_". The archive and digest captions do not change.

## Consequences

- One more column (`posts.alt_text`, schema step 5); old posts have none and publish as before.
- The teaser template in ADR-024 loses its `📍 {city}` line, the city now on its first line; the rest of ADR-024 stands, so it is not superseded.
- The caption gets one hashtag longer and one line shorter; FIX-01's limits check still runs on every caption.
- LinkedIn's field is found by its English name on the real page; the live test reads it before CNT-14 is done.
- An Instagram story keeps Instagram's own guess, as the API takes no alt text there.
