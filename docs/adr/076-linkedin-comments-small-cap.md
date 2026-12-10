# ADR-076: LinkedIn comments through the browser, with a small cap

- Status: accepted
- Date: 2026-12-10
- Cards: ENG-04

## Context

ADR-074 chose the program's browser for LinkedIn comments until LinkedIn's API (PUB-09). Review batch 93 (RV93-01)
pointed out that LinkedIn's User Agreement forbids bots and automated access, and that a restriction on the admin's
account would stop the company page's publishing too, since it shares the browser profile (PUB-04, ADR-040). The same
risk was accepted for publishing (the plan's risks). The supervisor, 2026-12-10, kept the browser with a small cap, over
reading only and telling the admin, or waiting for the API.

## Decision

- ENG-04 stays through the browser, with a small daily cap on the LinkedIn replies and hides (a setting, 5 by default)
  and a human-like pause between actions; over the cap, the comment goes to the admin on Telegram with its suggested
  reply.
- A LinkedIn security check, sign-in page or restriction notice stops all LinkedIn work (comments and publishing) and
  alerts the admin once, with a screenshot; nothing is retried until the admin signs in again.
- It moves to the API with PUB-09.

## Consequences

- The account can still be restricted; the cap lowers the chance, and the stop keeps it from getting worse.
- A busy day leaves some LinkedIn comments to the admin.
