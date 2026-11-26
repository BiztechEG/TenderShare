# ADR-013: The rule for main is kept by hand; GitHub Free does not enforce it

- Status: accepted
- Date: 2026-11-25
- Cards: ENV-02

## Context

ADR-004 and ADR-012 planned branch protection on `main`: merge only through a pull request whose `checks` job passed, no force pushes, no deletion, squash only. The repository `BiztechEG/TenderShare` is private and its organization is on GitHub Free. When the supervisor created the ruleset, GitHub answered: "Your rulesets won't be enforced on this private repository until you upgrade this organization account to GitHub Team." Classic branch protection has the same limit for private repositories on that plan. Before this ADR the supervisor had chosen: enforce it if the plan allows, otherwise keep it as a rule.

## Decision

- The rule for `main` stays, kept by hand by Claude and the supervisor: every change reaches `main` through a pull request; the pull request is merged only when its `checks` job is green and the supervisor approved the card; squash merge only; no force push to `main`, no deletion of `main`.
- The repository's merge-button settings, which the plan does allow, carry the part GitHub can enforce: in Settings → General → Pull Requests only "Allow squash merging" is on.
- The ruleset created by the supervisor is kept. It starts being enforced with no further work if the organization moves to GitHub Team.
- This replaces only ADR-012's line "branch protection on `main` requires it"; the rest of ADR-012 stands.

## Consequences

- GitHub does not stop a direct push to `main` or a merge with a red `checks` job; skipping the rule is a process mistake, not something GitHub blocks. A direct push still triggers the `checks` workflow, so a red `main` shows in the Actions tab.
- Upgrading to GitHub Team (paid, per member) turns on the existing ruleset; that is the supervisor's call.
