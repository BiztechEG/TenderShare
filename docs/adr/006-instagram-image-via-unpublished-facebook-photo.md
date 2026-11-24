# ADR-006: Instagram takes its image from an unpublished Facebook photo

- Status: accepted
- Date: 2026-11-24
- Cards: PUB-08, PUB-03

## Context

Instagram's publishing API accepts an image only at a public URL. TenderShare runs on the admin's machine (ADR-002), which serves nothing to the internet. The other option was an upload endpoint in both site systems, which would be a second change to each site (ADR-003).

## Decision

Before publishing to Instagram, the program uploads the image to the Facebook page as an unpublished photo, reads the photo's image URL from the Graph API, and gives that URL to Instagram's media container.

## Consequences

- No change to either site.
- Instagram depends on the Facebook page token and its permissions; when Facebook fails, Instagram fails too, and both alert (PUB-06).
- The unpublished photos stay in the page's media; they are not shown on the page. Whether Meta keeps that URL usable long enough is checked in PUB-03 against Meta's current documentation; if it is not, this ADR is superseded.
