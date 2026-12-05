# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-05: CNT-17 (the caption's mode as a setting: AI or the templates) finished, reviewed in batches 66 and 67 (19 findings, all accepted and fixed; batch 67 on the second Codex account) and merged by the supervisor (#68, `d14bcdf`). The 2026-12-05 hand-off commit `7e04120` was never pushed; its content went into the squash and local `main` was reset to `origin/main`. CNT-17's branch and worktree deleted, local and remote.
- **Branch / uncommitted:** this working tree is on `main` (`d14bcdf`), clean: **the live program runs from it**, so card work goes in a worktree (`git worktree add ../TenderShare-<card> -b <card-branch>`), never by switching this folder's branch. `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): left until the work is finished (the supervisor). The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300, PID 12196) still runs the code of `f627db6` (started 2026-12-05 13:41): CNT-17 takes effect only after a restart (schema step 12 adds `caption_openings`), when no target is due. `CAPTION_MODE` is not in `.env`, so `template` (the default); the AI captions need `CAPTION_MODE=ai` with `OPENAI_API_KEY`. No background job.
- **Waiting on the supervisor:**
  - the restart for CNT-17, and whether to turn on `CAPTION_MODE=ai`;
  - EXT-02 (`review`): its live criterion is the first weekly report in the admin's chats on Sunday 2026-12-06 10:00; tick it on the card and mark it `done` once seen;
  - a look at 2026-12-06's posts on the board (first day of designs A, B, C and "🤖 مشهد AI");
  - `release-v1.1.0` and PM-03's install: when the work is finished. After the install, count the posts expired as missed because the PC was off (agreed 2026-12-04, ADR-015 stands for now).
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex at 16:36: personal account 5-hour 0% left (resets Sat 07:05 PM), weekly 30% left (Thu 02:29 PM); work account (`CODEX_HOME=%USERPROFILE%.codex-work`) 5-hour 78% left, weekly 96% left.
- **Next step:** restart the live program for CNT-17 when no target is due, then check the weekly report on Sunday 10:00 (EXT-02). Next card: EXT-06 (clicks through the API, both sites, old first), then SRC-09, CNT-18, EXT-05.
- **Watch out:**
  - `gh` is not installed: PRs go through the GitHub API with Git Credential Manager's token (never printed); in Git Bash set `MSYS_NO_PATHCONV=1`, or `/repos/...` turns into a Windows path. Merging and an `[approved]` line need the supervisor's explicit approval each time.
  - `tools/review/usage.mjs` reads only `~/.codex` and ignores `CODEX_HOME`, so it cannot see the work account; the fix belongs in project-starter, then `/devflow:update` (`chore:`).
  - Restart the live program only when no target is due (`post_targets.planned_at` for `approved`/`publishing`): `Stop-Process` the `srcmain.ts` node, `Start-ScheduledTask TenderShare`, check `/health`; read the time from PowerShell. Run `run-checks.mjs` and Vitest from PowerShell.
