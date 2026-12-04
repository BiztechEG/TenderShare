# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-04 (night): EXT-02 merged by the supervisor as #64 (`f40bd96`). EXT-04 built (`9cde9e0`, status `review`); the supervisor approved its library texts. S18 recorded (`0e8669f`: CNT-15 to CNT-18, ADR-058 to ADR-060). CNT-15 built and committed (`c52e224`, status `review`): three designs in turn, less on the image, a call to comment; samples approved by the supervisor. SRC-09 recorded (the archive endpoint's `sector_count`, both sites). Live checks (post 17, the Facebook story's and LinkedIn's alt text) done by the supervisor: correct. The old site's FIX-02/FIX-03 pushed by the supervisor.
- **Branch / uncommitted:** this working tree is on `main`: **the live program runs from it**, so card work goes in a worktree (`git worktree add ../TenderShare-<card> <branch>`), never by switching this folder's branch. `EXT-04-educational-posts` (`9cde9e0`, on the old EXT-02 commit `41a6268`: rebase onto `main` with `git rebase --onto main 41a6268`) then `CNT-15-new-post-designs` (`0e8669f`, `c52e224`, on EXT-04). Not committed: `docs/reviews/batches/63.txt` (goes on the CNT-15 branch with the batch 63 triage). Worktree `../TenderShare-review` (detached at `c52e224`) runs review batch 63 at 01:00; copy `docs/reviews/batch-63.md` back, then `git worktree remove`. `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): left until the work is finished (the supervisor). The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300, PID 27132) started 2026-12-04 17:48 from `795bd1a`: **it does not have EXT-02 yet**. Restart it from `main` before Sunday 2026-12-06 10:00 for the first weekly report, at a time no post is due (`Stop-Process` the `src\main.ts` node, `Start-ScheduledTask TenderShare`, check `/health`).
- **Waiting on the supervisor:**
  - the restart above (Claude's attempt was refused by the permission check);
  - `EDUCATION_DAILY_COST` (empty: the lesson with the cost a day is left out) and `EDUCATION_URL` (default `https://tenderegypt.com`); then EXT-04's PR;
  - CNT-15's PR after batch 63's triage (stacked: EXT-04 first);
  - `release-v1.1.0` and PM-03's install: when the work is finished.
- **Agreed 2026-12-04:** no scheduling inside the platforms for now (ADR-015 stands). After PM-03's install, count the posts expired as missed because the PC was off (board: expired with the missed note); if many, choose between an always-on machine and Facebook's own scheduling (a new ADR superseding ADR-015).
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex: 5-hour 0% left (resets Sat 12:57 AM), weekly 60% (resets Thu 02:29 PM).
- **Next step:** triage batch 63 and fix; EXT-04: tick the library criterion, rebase on `main`, PR; then CNT-15's PR; the first weekly report on 2026-12-06 10:00 (EXT-02's live criterion). Then the next card: CNT-16.
- **Watch out:**
  - `gh` is not installed: PRs are opened and merged through the GitHub API with Git Credential Manager's token (never printed); merging and an `[approved]` line need the supervisor's explicit approval each time.
  - The program reads its templates from this folder when it renders: a branch without them breaks the next render.
  - Run `run-checks.mjs` and Vitest from PowerShell (Bash's `/i/` path breaks Vitest). Edit `.md` files as LF and `.ts` files as CRLF, with node scripts.
