# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-04 night to 2026-12-05: EXT-04 merged (#65, `c6961e8`) after batch 64. CNT-15 (batch 63, run twice) and CNT-16 (batch 65; paid full-mode sample; ADR-061: a whole AI image is a look of its own) rebased onto `main` and merged by the supervisor (#66 `076eebc`, #67 `f627db6`); their `[approved]` lines written in this hand-off. Branches and worktrees of EXT-04, CNT-15 and CNT-16 deleted, local and remote.
- **Branch / uncommitted:** this working tree is on `main` (`f627db6`): **the live program runs from it**, so card work goes in a worktree (`git worktree add ../TenderShare-<card> -b <card-branch>`), never by switching this folder's branch. Not committed: `docs/board/cards/11-cnt.md` (CNT-15, CNT-16 `[approved]`, status `done`), `docs/board/cards/14-ext.md` (EXT-02 restart note), `docs/history/2026-12.md` (old NEXT.md), as the `docs:` hand-off commit when the supervisor asks. `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): left until the work is finished (the supervisor). The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300, PID 12196) restarted 2026-12-05 13:41 from `f627db6` (EXT-02, EXT-04, CNT-15, CNT-16). `IMAGE_MODE` is not in `.env`, so `scene` (the default). Today's 10 approved targets keep their old images; designs A, B and C start with 2026-12-06's posts. No background job.
- **Waiting on the supervisor:**
  - EXT-02's live criterion: the first weekly report in the admin's chats on Sunday 2026-12-06 10:00; tick it on the card and mark it `done` once seen;
  - a look at 2026-12-06's posts on the board (first day of A, B, C and "🤖 مشهد AI");
  - `release-v1.1.0` and PM-03's install: when the work is finished.
- **Agreed 2026-12-04:** no scheduling inside the platforms for now (ADR-015 stands). After PM-03's install, count the posts expired as missed because the PC was off; if many, choose between an always-on machine and Facebook's own scheduling (a new ADR superseding ADR-015).
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex: 5-hour 100% left, weekly 46% left (resets Thu 02:29 PM).
- **Next step:** check the weekly report on Sunday 10:00 (EXT-02). Then the next card: CNT-17 (the caption's mode as a setting), then EXT-06, SRC-09 (both sites, old first), CNT-18, EXT-05.
- **Watch out:**
  - `gh` is not installed: PRs are opened and merged through the GitHub API with Git Credential Manager's token (never printed); merging and an `[approved]` line need the supervisor's explicit approval each time.
  - Restart the live program only when no target is due (`post_targets.planned_at` for `approved`/`publishing`): `Stop-Process` the `src\main.ts` node, `Start-ScheduledTask TenderShare`, check `/health`. Git Bash's `date` is not Cairo time: read the time from PowerShell.
  - Run `run-checks.mjs` and Vitest from PowerShell (Bash's `/i/` path breaks Vitest). Edit `.md` files as LF and `.ts` files as CRLF, with scripts.
