# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-09: APR-12 (a Telegram reminder 30 minutes before a post's time listing the posts still waiting for approval, through APR-11's kept alerts; review batch 83, 4 fixed, 1 rejected) merged as `6e80b4b` (#82). Earlier the same day: FIX-15, FIX-13, FIX-14, APR-13 (#79), CNT-20 (#80), APR-11 (#81).
- **Branch / uncommitted:** `main` at the hand-off commit after `6e80b4b`, equal to `origin/main`; clean. This working tree is the live program's: card work goes in a worktree. No card worktree open; the empty folders `I:\Biztech\Projects\TenderShare-APR-13` and `TenderShare-APR-12` are held by Windows (delete them after a reboot). `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): left until the work is finished (the supervisor). Old site `I:\wamp64\www\Laravel6` branch `002-gcs-tender-sync` up to `069bfd5`: deployed 2026-12-06. New site `TenderEgypt` `main`: EXT-06 `28b7523e`, SRC-09 `1ef540bc`, EXT-05 `4adbdf32` and `778aa335` pushed, not deployed. The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300) since 2026-12-09 13:58, with APR-13 and CNT-20 but **not APR-11 or APR-12** yet; `/health` ok. No background job; the local MySQL is stopped.
- **Waiting on the supervisor:**
  - restart the program for APR-11 and APR-12: `powershell -ExecutionPolicy Bypass -File scripts\task-restart.ps1`;
  - `FOLLOW_NAME_LINKEDIN` is empty: Instagram's follow line shows LinkedIn without a name until it is set in `.env`, then a restart;
  - deploy the new site's EXT-06, SRC-09 and EXT-05; then `npm run contract:check -- --since YYYY-MM-DD --date YYYY-MM-DD` with `CHECK_LEGACY_URL=https://tenderegypt.com` (and `CHECK_LEGACY_SITE_URL`, `CHECK_LEGACY_SECRET` from `SOCIAL_API_SECRET`, set in the shell, not in `.env`) and `CHECK_NEW_URL` on the new site. Until FE-42 is done the new site's `/s/a/<date>` answers 404 (a known difference);
  - the WhatsApp channel "Test Chanel" (0 followers) is the intended one, not announced yet: on its rename, `WHATSAPP_CHANNEL` in `.env` takes the new name exactly (and the Linktree page its link), then a restart, or WhatsApp posts fail with "channel not found";
  - `BACKUP_DIR` in `.env` (a OneDrive folder or another drive): the database copies are on the same PC until then (the startup WARN);
  - the new site's CI (`laravel.yml`) fails at `composer install` (lock file) on every `main` push since 2026-11-27 at least: the site's owner to fix;
  - CNT-18's look lines first show in the weekly report on 2026-12-13 10:00;
  - `release-v1.1.0` and PM-03's install: when the work is finished; after the install, count the posts expired as missed because the PC was off (ADR-015 stands for now).
- **Waiting on others:** FIX-04 on the website developer (FE-40, FE-42); PUB-09 on LinkedIn's API. Codex: work account `~/.codex-work` weekly 38% left (resets Mon 10:03 PM); personal account 5-hour 86% left (no weekly figure shown). `run-review.sh` picks the account with room by itself.
- **Next step:** after the restart, check on the board that new posts end with "تابعنا على كل منصاتنا: https://linktr.ee/tenderegypt" (names on Instagram), and that a post still waiting 30 minutes before its time brings "⚠️ البوستات دي ميعادها …" on Telegram. Then card PUB-10 (it needs an ADR replacing part of ADR-016).
- **Watch out:**
  - `gh` is not installed: PRs go through the GitHub API with Git Credential Manager's token (never printed); merge with `PUT /pulls/N/merge` (squash) after the PR's CI is green. Merging and an `[approved]` line need the supervisor's explicit approval each time. A card worktree's `node_modules` is a junction to the live folder's: `cmd /c rmdir` it first, never `Remove-Item -Recurse`.
  - CI runs in UTC: a test that shows a Cairo time must build its stamp from a local time (`new Date('2026-01-01T10:00').toISOString()`), never a `Z` stamp. The full local `npm test` can crash workers under memory pressure: `npx vitest run --maxWorkers=2` then.
  - Restarting the program: only `scripts\task-restart.ps1`, run from PowerShell (Git Bash eats the backslash). `Stop-ScheduledTask` leaves the node running on port 4300.
