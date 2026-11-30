# ADR-046: A switch per platform on the board stops publishing to it and leaves it out of new posts

- Status: accepted
- Date: 2026-11-30
- Cards: APR-07

## Context

The supervisor decided this on 2026-11-30, before the first real test posts of phase 4. All five publishers were set up in `.env`, some with real accounts, and the board had one switch for everything: the kill switch (APR-04, ADR-027). A test on one platform was kept safe only by which targets were waiting for approval. The supervisor asked for a switch per platform to control where the program publishes, and chose the options below.

## Decision

- **Where:** a switch for each of the five platforms on the board, in the status bar beside "وقّف كل النشر". The switches are kept in the database (`settings_state`), so they stay the same across restarts. Each starts on. A platform with no publisher set up shows that instead of a switch. They are not in the Telegram bot for now.
- **Off stops publishing:** nothing is sent to that platform. `due` and `claim` skip its targets, as the kill switch does for all of them. Its approved targets wait. When it is turned on again, a target more than an hour past its time is missed and goes back to the board for a new time, the same rule as for the kill switch (ADR-027, ADR-030).
- **Off leaves it out of new posts:** the day's posts, the archive post and the digest are made without that platform while it is off. A post made while it was off does not get the platform back when it is turned on: the admin adds it by hand.
- **Targets already made stay:** a waiting or approved target of a platform turned off stays on its post and can still be approved. It waits until the platform is on again.
- **The kill switch wins:** with the kill switch on, nothing goes out, whatever the platform switches say.
- **The log:** every change is logged with the platform and the new state.

## Consequences

- The engine keeps the platform switches beside the kill switch. The idea asks the engine which platforms are on before it makes posts, so the engine still imports nothing from the idea (ADR-017).
- An admin can test one platform with the others off, and can take a platform out of use (for example LinkedIn, if its page is restricted, ADR-041) without editing `.env` or restarting.
- A daily limit (ADR-039) counts only the targets that are made, so a platform turned off adds nothing to it.
