# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-01: APR-07 (a switch per platform, ADR-047, review batches 48 to 51) merged (#44); phase 4's live test passed on all five platforms (PM-03 log); the Facebook test post deleted, the Instagram one deleted by the supervisor.
- **Branch / uncommitted:** `main`; uncommitted: the PM-03 `[note]` in `docs/board/cards/00-pm.md`. `PM-03-first-release`, one commit (`3e5d685`) on top of an older `main`, not pushed (it waits for the release). Site repos: committed, not pushed (old site `002-gcs-tender-sync`: `f125563` FIX-02, `ee8aa77` FIX-03; `TenderEgypt` `main`: `8f341ab8` FIX-02). The supervisor's own uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300) on `main`, `.env` back to normal. Board switches: Telegram, Facebook, LinkedIn and WhatsApp on; Instagram off. Post 9 (paid, 20:00 Telegram and Facebook) waits for approval.
- **Waiting on the supervisor:**
  - approving the cards in `review` as `done`: PM-01, ENV-04, ENV-06, FIX-01, FIX-02, FIX-03, FIX-05, FIX-06, CNT-03, CNT-04, CNT-07 to CNT-10, APR-01 to APR-07, PUB-01 to PUB-07, EXT-03;
  - PM-03: the version at `/devflow:release` (`package.json` says 0.1.0), then the tag and the install on the admin's machine (the admin fills `.env`, `BACKUP_DIR` off the PC);
  - pushing and deploying the site commits (FIX-02 changes the old site's live behaviour);
  - whether to switch Instagram on before tomorrow's posts are made, and whether to keep the test posts still out (Telegram `/3` and `/4`, the archive on Facebook, LinkedIn post 5, WhatsApp post 8);
  - the website repo's FE plan copy (`tender-js-next-final`, `docs/backend/`) lacks FE-41.
- **Waiting on others:** FIX-04 on the website developer shipping FE-40; PUB-09 on LinkedIn granting its API. Codex: 5-hour 83% left (resets Tue 07:21 PM), weekly 22% (resets Sat 11:26 PM).
- **Next step:** once the cards are approved, PM-03: `/devflow:release` (version, CHANGELOG section, tag), push the branch, then the install on the admin's machine from README. Phase 6 (EXT-01, EXT-02, EXT-04) starts only when the supervisor asks.
- **Watch out:**
  - The Telegram channel, the Facebook page, the Instagram account and the LinkedIn page are real and public: say so before approving any post.
  - A post made while a platform is switched off never gains it; testing that platform the same day means making the day again (backup, reject, remove the `prepared_days` row, restart).
  - PowerShell variables ignore case (`$H` is `$h`); run `run-checks.mjs` and Vitest from PowerShell, not Git Bash.
