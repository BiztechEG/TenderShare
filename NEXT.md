# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-05: CNT-17 (the caption's mode as a setting: AI or the templates) finished, reviewed in batches 66 and 67 (19 findings, all accepted and fixed; batch 67 on the second Codex account) and merged by the supervisor (#68, `d14bcdf`). The 2026-12-05 hand-off commit `7e04120` was never pushed; its content went into the squash and local `main` was reset to `origin/main`. CNT-17's branch and worktree deleted, local and remote. Removing the worktree with `Remove-Item -Recurse` followed its `node_modules` junction and wiped most of the live `node_modules`; restored with `npm ci` (program stopped) before the restart.
- **Branch / uncommitted:** this working tree is on `main` (`d14bcdf`), clean: **the live program runs from it**, so card work goes in a worktree (`git worktree add ../TenderShare-<card> -b <card-branch>`), never by switching this folder's branch. `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): left until the work is finished (the supervisor). The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300, PID 25852) restarted 2026-12-05 16:41 from `d14bcdf` (CNT-17; schema step 12 added `caption_openings`); `/health` ok. `CAPTION_MODE` is not in `.env`, so `template` (the default); the AI captions need `CAPTION_MODE=ai` with `OPENAI_API_KEY` and another restart. No background job.
- **Waiting on the supervisor:**
  - whether to turn on `CAPTION_MODE=ai` (then restart when no target is due);
  - EXT-02 (`review`): its live criterion is the first weekly report in the admin's chats on Sunday 2026-12-06 10:00; tick it on the card and mark it `done` once seen;
  - a look at 2026-12-06's posts on the board (first day of designs A, B, C and "🤖 مشهد AI");
  - `release-v1.1.0` and PM-03's install: when the work is finished. After the install, count the posts expired as missed because the PC was off (agreed 2026-12-04, ADR-015 stands for now).
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex at 16:36: personal account 5-hour 0% left (resets Sat 07:05 PM), weekly 30% left (Thu 02:29 PM); work account (`CODEX_HOME=%USERPROFILE%.codex-work`) 5-hour 78% left, weekly 96% left. `tools/review/usage.mjs` reads only `~/.codex` and ignores `CODEX_HOME`, so it cannot see the work account: the fix belongs in project-starter, then `/devflow:update` (`chore:`).
- **Next step:** check the weekly report on Sunday 10:00 (EXT-02). Next card: EXT-06 (clicks through the API, both sites, old first), then SRC-09, CNT-18, EXT-05.
- **Watch out:**
  - `gh` is not installed: PRs go through the GitHub API with Git Credential Manager's token (never printed); in Git Bash set `MSYS_NO_PATHCONV=1`, or `/repos/...` turns into a Windows path. Merging and an `[approved]` line need the supervisor's explicit approval each time.
  - A card worktree's `node_modules` is a junction to the live folder's: remove it first with `cmd /c rmdir <worktree>
ode_modules`, then `git worktree remove`; never `Remove-Item -Recurse` the worktree folder.
  - Restart the live program only when no target is due (`post_targets.planned_at` for `approved`/`publishing`): `Stop-Process` the `srcmain.ts` node, `Start-ScheduledTask TenderShare`, check `/health`; read the time from PowerShell. Run `run-checks.mjs` and Vitest from PowerShell.
