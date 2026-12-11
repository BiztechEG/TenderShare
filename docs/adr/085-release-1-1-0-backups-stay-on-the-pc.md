# ADR-085: Release 1.1.0 covers everything since 1.0.0, installed on this PC with its backups kept on it

- Status: accepted
- Date: 2026-12-11
- Cards: PM-03, ENV-07, FIX-18

## Context

PM-03 asks for a release tag, the program installed on the admin's machine from README as written with `BACKUP_DIR`
off the machine, and, after a logon, the first copy opened from that other place passing `PRAGMA integrity_check`.
Version 1.0.0 was released on 2026-12-01; since then about fifty cards were merged (FIX-07 to FIX-17, CNT-11 to
CNT-20, APR-08 to APR-15, EXT-01 to EXT-07, SRC-09, SRC-10, PUB-10, ENG-01 to ENG-06). An old branch `release-v1.1.0`
held a 1.1.0 section with APR-08 only, 82 commits behind `main`. The program already runs live on the PC where it is
developed, from `I:\Biztech\Projects\TenderShare`, with `BACKUP_DIR` unset (copies in `data\backups`, ADR-028's start
warning each time). PM-03's last criterion, the contract check showing the same sector names on both systems
(CNT-12, ADR-048), waits on the new site's deploy. The supervisor decided on 2026-12-11.

## Decision

- **One release, 1.1.0,** with every card merged since 1.0.0 in its `CHANGELOG.md` section. The branch
  `release-v1.1.0` is dropped, and its section is written again from the cards.
- **The admin's machine is this PC.** The program there is updated to the tag with README's update steps, then the
  logon and backup checks run on it.
- **`BACKUP_DIR` stays as it is** for this release: the copies stay in `data\backups` on the same PC, and the start
  keeps warning about it (ADR-028). Moving them off the machine, with the copy opened from the other place passing
  `PRAGMA integrity_check`, becomes its own card, ENV-07.
- **The sector names check moves out of PM-03** to FIX-18, run once the new site is deployed, so the release does not
  wait on another system's deploy.

## Consequences

- Until ENV-07 is done, a disk that fails or a lost PC takes the database and its 14 copies with it; posts, their
  states and the publish log would be lost, and the start warning says so every time.
- PM-03 can be done with the release, the install and the logon check on this PC; the copy's integrity is checked in
  `data\backups` only.
- The development and the live program share one PC: an update is a pull of `main` at the tag in the live folder,
  never a card branch, and card work stays in worktrees.
