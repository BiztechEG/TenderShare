# ADR-048: Sector names corrected at the source; former names still known

- Status: accepted
- Date: 2026-12-01
- Cards: CNT-12

## Context

A review of the first day's real posts (S12) found misspelled sector names in the image, the caption and the archive post: "اجهزة حاساب و برمجيات", "وسائل النقل و انتقال", "شبكات المياة و الصرف" and others, with `و` written apart from the next word. They come from the site's database through the API, which the program shows as sent (ADR-003). Two options were offered: a table of display names inside the program, or the names corrected in the site's database. The supervisor chose, on 2026-12-01, to correct them in the database themselves, and did so the same day.

Every table keyed by sector held the former names: the caption's "who is it for" line and hashtag (CNT-02), the image groups (CNT-04) and the contract check's ADR-011 moves. With the names changed and the tables not, posts would silently lose their sector line, hashtag and sector images.

## Decision

- The program does not rewrite names: it shows what the API sends. The names are corrected at the source, in both systems, the same way in each (ADR-003).
- The program's tables are keyed by the corrected names, read from the live database (read-only) after the supervisor's change: 39 sectors, slugs unchanged.
- The former names stay known (`FORMER_NAMES` in `src/tenders/content/sector-names.ts`): a tender fetched before the change, or sent by a system not corrected yet, finds its sector through `sectorKey`. Spelling differences that do not change a name are ignored when matching: hamza forms and seats, ة and ه, ى and ي, a spaced `و`, extra spaces.
- `npm run contract:check` reports, as a difference, any sector in either system's answer that the program knows under neither name.

## Consequences

- No gap for tenders already fetched with the former names, nor for the new system until its names match.
- A sector the site adds or renames later fails the contract check until the program's tables learn it.
- `FORMER_NAMES` can be removed once no tender with a former name is left in the program's database and both systems carry the corrected names.
