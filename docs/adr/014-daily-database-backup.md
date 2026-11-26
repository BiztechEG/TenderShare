# ADR-014: A daily copy of the database to a folder set in the settings

- Status: accepted
- Date: 2026-11-26
- Cards: ARC-01, ENV-04

## Context

Everything TenderShare keeps lives in `DATA_DIR` on the admin's PC (ADR-002; `data/` by default): the SQLite file with the posts, the publish log and the platforms' external IDs, and the browser profile logged in to LinkedIn and WhatsApp. If the file is lost, the program forgets which tenders it already posted and could post one again within its 48-hour window, and it loses the external IDs that stop double posts (CNT-01, PUB-06). The options were a daily automatic copy, a manual script only, or no backup. The supervisor chose the daily copy.

The program runs only while the admin is logged in (ADR-009), so a fixed daily time can be missed.

## Decision

- **When:** at start and then every hour, the program makes a copy if none has succeeded yet that Cairo day. The time of the last successful copy is kept in the database.
- **How:** SQLite's online backup (better-sqlite3 `backup()`), so the copy is consistent while the program runs, into the folder named by the setting `BACKUP_DIR` (for example a OneDrive folder or another drive). The file name carries the date.
- **Kept:** the last 14 copies (a setting); older copies are deleted from that folder only.
- **Failure:** a failed copy is logged and alerted on Telegram, and tried again at the next hourly check; it does not stop the program.
- **Not copied:** the browser profile. It holds live login sessions, a secret; if it is lost, the admin logs in again once.
- **Restore** (written in README):
  1. Run `scripts\task-remove.ps1`, which disables the task and stops the program, and check that no TenderShare `node` process is left, so the 5-minute repeat cannot start it during the restore.
  2. Turn the kill switch setting on in `.env` (APR-04).
  3. Put the copy in place of `<DATA_DIR>/tendershare.db` and delete any `-wal` or `-shm` file next to it.
  4. Run `scripts\task-install.ps1 -StartNow`.
  5. Before turning the kill switch off, the admin goes through every post on each platform since the copy's time (the board shows it while the program runs restored) and records each one on the board's restore page with its link and its tender or tenders. It is saved as published (source `restore`), so its tenders count as posted (CNT-01) and its target is never sent again. Targets the copy shows as `approved` or `publishing` that are not among them are rejected or given a new time.

## Consequences

- While copies succeed, at most the time since that day's copy is lost with the PC. A restored copy still knows every tender posted before it; tenders posted after it are unknown to the program, which is why publishing stays stopped until the admin has recorded them. With one copy a day that is at most a day of posts to go through.
- `BACKUP_DIR` must be outside the repository or under the ignored data folder, like `DATA_DIR` (ENV-01).
- A cloud-synced `BACKUP_DIR` sends the database (tender data and captions, no secrets) to that cloud account.
