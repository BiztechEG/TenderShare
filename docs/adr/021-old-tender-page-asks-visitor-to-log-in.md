# ADR-021: The old site's tender page asks a visitor to log in, and the contract check accepts it

- Status: accepted
- Date: 2026-11-27
- Cards: SRC-03

## Context

SRC-03's real run (2026-11-27, both systems served locally on the same data) opened the old site's tender link `/s/{id}`: it redirects to the tender's page `/tenders/{slug}/{id}/{cat}`, which redirects a visitor who is not logged in to `/login`, because the route sits in the `auth` group of the old site's `routes/web.php`. So whoever clicks a post's link without being logged in lands on the login page. The check counted this as a difference ("not a page of tender …"). Options: accept it as the site's behaviour; ask the site to show a free tender to visitors (a new request in both systems); or keep it as a known difference that fails every run. The supervisor chose to accept it on 2026-11-27.

## Decision

The contract check follows each redirect itself. A tender link passes when it ends at the tender's page with the title in its `<title>` or an `<h1>`, or when it passes through that tender's own page (a later address than the link asked, with the tender's id as a path part) and then ends at `/login` on the same site with an HTML page. A link sent straight to `/login`, to another site's login, or round more than 10 redirects still fails. The report says which tender page asked for the login.

## Consequences

- The check passes against the old site as it is; the site is not changed for TenderShare.
- Post links send visitors who are not logged in to the login page. Captions and designs should not promise that the link shows the tender's details without an account.
- If the new site's front end (FE-38) shows a tender page to visitors, the check passes it through the first rule; it needs no change.
