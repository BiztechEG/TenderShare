# ADR-004: GitHub, squash merge, no coverage minimum

- Status: accepted
- Date: 2026-11-23
- Cards: ENV-02

## Context

At kickoff the supervisor chose how work is delivered. The site repositories (TenderEgypt, tender-js-next) already live on GitHub.

## Decision

- **Host:** GitHub, private repository, pull requests there.
- **Merge:** squash, one commit per card on `main`.
- **Coverage:** no minimum. What must be tested is `docs/testing.md` §2.

The settings live in `.project/config.json` → `delivery`; the checks in `docs/testing.md` §4.

## Consequences

- Left to ENV-02: create the repository, CI running `delivery.checks` on every pull request, and branch protection on `main`.
- A coverage floor can be added later by a new ADR.
