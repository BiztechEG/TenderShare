# ADR-005: The entity name in posts is a setting, real name by default

- Status: accepted
- Date: 2026-11-24
- Cards: CNT-05, CNT-02

## Context

The original specification left it to the management whether a post names the issuing entity or says "جهة كبيرة". A real name makes the post clearer and more credible; hiding it sends the curious reader to the site.

## Decision

- A setting `ENTITY_NAME_MODE` with two values: `real` (default) writes the entity's name from the API; `generic` writes "جهة كبيرة".
- When the API's `entity` is `null`, the caption uses the generic wording whatever the setting.
- The admin can still edit the caption of any single post on the board.

## Consequences

- The choice can change without a new version of the program.
- Tests cover both values and the `null` case (CNT-02).
