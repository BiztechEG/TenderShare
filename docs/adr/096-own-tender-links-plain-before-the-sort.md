# ADR-096: The site's own tender links become one neutral word before the AI sorts a comment

- Status: accepted
- Date: 2026-12-21
- Cards: ENG-07

## Context

The sorter's instructions say "a link or a number to contact someone else" is spam (ADR-078). On 2026-12-17 two
messages asking "هل التقديم متاح ؟" with a link to a tender page of the company's own site were sorted spam, so no
reply was drafted and the admin was not told; two others with a link were sorted question. A rule in the prompt alone
does not hold.

## Decision

- Before the AI reads a comment or a message, each link to a tender page of the site (the `/s/<id>` pattern of the
  message replies, any tender) becomes `[a tender page of this site]` (`OWN_TENDER_LINK`), and the instructions say
  it is never spam by itself. The rest of the text, other links included, is given as it was.
- The site is the host of the newest tender's `public_url`, as the API gives it (ADR-003); with no tender yet nothing
  is replaced.
- The engine's `aiSorter` takes the idea's `plain` function; the program gets the sorter as a function of the
  database, so the comments and the messages share one sorter.

## Consequences

- A question about a tender, with its link, is sorted by what it asks; a link to any other place can still make it
  spam.
- The message replies still find the tender from the original text: only the sorter's input changes.
