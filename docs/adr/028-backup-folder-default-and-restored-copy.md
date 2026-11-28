# ADR-028: The backup folder's default, and a copy that knows it is one

- Status: accepted
- Date: 2026-11-28
- Cards: ENV-04, ENV-06, APR-04

## Context

ADR-014 set a daily copy of the database into the folder `BACKUP_DIR` and a restore in five steps, the second of which is turning the kill switch on in `.env` (ADR-027) by hand. Starting ENV-04, three things were open: what the program does when `BACKUP_DIR` is not set, whether publishing should depend on the admin remembering that step, and whether the board's restore page belongs in the same card. The supervisor decided all three on 2026-11-28. This adds to ADR-014 and ADR-027 without changing what they decided.

## Decision

- **`BACKUP_DIR` not set:** the copies go to `<DATA_DIR>/backups`, so there is a copy from the first day, and every start logs a warning that the copies are on the same PC as the database and `BACKUP_DIR` should name a OneDrive folder or another drive. The same warning is logged when `BACKUP_DIR` is set inside `DATA_DIR`.
- **A copy knows it is one:** each copy has, in its own `settings_state`, the time it was made (`backup_copy`) and that day as its last copy (`last_backup`), written into the copy only, never into the running database. So a program started on a restored copy knows it, and does not make a second copy that same day over the one it came from.
- **Publishing stops by itself on a restored copy:** while the database holds `backup_copy`, the kill switch is on (a third reason beside the setting and the board's switch), and the board shows the copy's time. It is lifted only when the admin, on the restore page, says every post since the copy is recorded; that deletes `backup_copy`. Turning `KILL_SWITCH=on` in `.env` stays in the README's steps as a second guard.
- **Two cards:** ENV-04 makes the copies (with the mark above) and writes the restore steps in the README. ENV-06, a new card before PUB-01, adds the restore page, the automatic stop and the board's notice, and the restore drill. Nothing is published before PUB-01, so until then no post can be missing from a copy.

## Consequences

- With the default, a disk that fails takes the copies with it; the start warning says so every time until `BACKUP_DIR` points elsewhere.
- A copy taken by hand outside the program (a file copy of `tendershare.db`) has no mark, so it does not stop publishing by itself; the README says to restore only the program's copies.
- `posts.killSwitch()` gains a reason, `restored`, in ENV-06; the board and the start log name it.
