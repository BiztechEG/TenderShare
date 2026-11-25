# ADR-012: CI on GitHub Actions, on Windows, running delivery.checks

- Status: accepted
- Date: 2026-11-25
- Cards: ENV-02

## Context

ADR-004 put the repository on GitHub and left CI to ENV-02. The checks already live in `.project/config.json` → `delivery.checks` and run locally through `node tools/checks/run-checks.mjs`. The program runs only on the admin's Windows machine (ADR-002), and `src/config.ts` checks Windows paths. A Linux runner costs half the minutes on a private repository but would test other path rules.

## Decision

- `.github/workflows/checks.yml` runs `npm ci` and `node tools/checks/run-checks.mjs` on every pull request to `main` and every push to it, so CI and the local run are the same list.
- It runs on `windows-latest` with Node 22, the version line in `package.json` → `engines`.
- The job is named `checks`; branch protection on `main` requires it.

## Consequences

- A new check is added once, to `delivery.checks`; CI picks it up with no workflow change.
- Windows minutes count double against the private repository's free allowance; a run takes a few minutes.
- Browser tests (Playwright, later cards) will need their browsers installed in this workflow.
