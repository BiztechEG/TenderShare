# ADR-027: The kill switch: two sources, kept over a restart, and posts held by it follow PUB-07

- Status: accepted
- Date: 2026-11-28
- Cards: APR-04, PUB-07, PUB-06

## Context

APR-04 asks for a switch on the board and a setting that stop all publishing at once. ADR-015 keeps every post on the admin's machine until its time, so the switch has nothing remote to cancel, and ADR-016 says a publisher checks the switch before each retry and puts the target back to `approved` when it is on.

Four details were still open:
- how the board switch and the setting combine;
- whether the board switch outlasts a restart;
- what happens to approved targets whose time passed while the switch was on;
- whether the Telegram bot gets a switch too.

On 2026-11-28 the supervisor chose that held targets follow PUB-07's rule and that the switch stays on the board and in `.env` only.

## Decision

- **Two sources, either one stops.** The setting `KILL_SWITCH` in `.env` (`off` by default, `on` to stop), and the board switch, kept in the engine's `settings_state` table under `kill_switch`.
  - The board switch is kept over a restart, so a stop is never lifted by the program starting again.
  - The board cannot lift a stop set in `.env`: it says so, and the admin changes `.env` and starts the program again. That is the stop to use when the database is being restored (ADR-014).
- **What stops.** While the switch is on:
  - `due()` gives no target and `claim()` moves none to `publishing`, so no publisher runs;
  - `beforeRetry()` puts a target back from `publishing` to `approved` and the retry is dropped (ADR-016);
  - a request already sent finishes and its answer is recorded.
- **What does not stop.** Approval, editing, the day's posts and the archive post go on as usual. Targets stay `approved`, and an archive post still ends at the end of its day.
- **Held targets follow PUB-07.** When the switch goes off, an approved target less than an hour past its time goes out at once. One more than an hour past is not published late: it goes back to the board for a new time, as when the machine was off. PUB-07 builds that rule once, for both cases. Until it does, no publisher exists (phase 3), so nothing can go out late.
- **Not in the bot.** The Telegram bot has no switch. If the admin needs one away from the machine, it is a new request.

## Consequences

- A stop holds through a restart and through a crash, and only a person lifts it.
- A short stop does not cost the day's posts; a long one asks the admin for new times rather than flooding the platforms late.
- PUB-07's card gains the kill switch case. Each publisher (PUB-02 to PUB-05) calls `beforeRetry()` before every retry, as PUB-06 says.
