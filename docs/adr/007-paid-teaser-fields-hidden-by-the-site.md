# ADR-007: Paid-tender teaser posts, with the hidden fields removed by the site itself

- Status: accepted
- Date: 2026-11-24
- Cards: CNT-07, SRC-01, SRC-02, CNT-01, EXT-03

## Context

The goal of posting is reach and more paid subscribers. A free tender post gives the whole tender away; a paid tender post can show that the opportunity exists and send the reader to subscribe. Free tenders suitable for posting are about 15 a working day and 2 to 7 on a weekend day (CNT-06); all tenders are about 50 to 650 a day, so paid ones also give more sectors and higher deposits to choose from.

The supervisor proposed mixing paid teasers with free posts, showing only the title, the governorate and the dates, never the entity. If the program received the hidden fields and only left them out of the post, one bug could leak them.

The old site's lists already show visitors the title, the dates, the deposit and the booklet price of a paid tender, but not the entity; the new site's public API hides the entity from guests (its item ق26).

## Decision

- Each day some posts are teasers of paid tenders. The share is a setting; it starts at 1 paid post out of every 3 per platform.
- The site API returns paid tenders only when asked (`access=paid`), and returns for them only the public fields: `id`, `title`, `type`, `category`, `sector`, `city`, `published_on`, `deadline`, `public_url`, with `access: "paid"`. `entity`, `deposit`, `document_price` and `details` are always `null` for them. This is done in both site systems, the old one first ([../specs/api-contract.md](../specs/api-contract.md)).
- The site orders paid tenders by deposit, highest first, without sending the value.
- A teaser has its own caption ending with a call to subscribe and its own design with a "للمشتركين" lock badge; the cards show the city and deadline, and a locked card in place of the deposit.
- The page a reader lands on stays as the sites have it until the cutover: the old site sends a visitor of a paid tender to its general upgrade page.
- Click tracking (EXT-03) moves to the publishing phase, so the teasers can be measured from the start.

## Consequences

- The program cannot leak the entity, deposit or booklet of a paid tender, because it never receives them.
- The free-only selection rule "highest deposit first" applies to free posts; paid posts take the site's order.
- Showing the deposit in teasers later (the old site already shows it in lists) would be a new ADR superseding this one and a contract change in both systems.
- A title that contains the entity's name shows it; the admin can edit or reject such a post on the board.
