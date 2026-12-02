# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-01: APR-07 merged (#44); phase 4's live test passed on all five platforms; the 29 cards in `review` approved as `done`; PM-03 released as `v1.0.0` (#46, tag pushed).
- **Branch / uncommitted:** `main` at `408e4c8` (`v1.0.0`); uncommitted: PM-03's `[progress]` line and this file. Site repos: committed, not pushed (old site `002-gcs-tender-sync`: `f125563` FIX-02, `ee8aa77` FIX-03; `TenderEgypt` `main`: `8f341ab8` FIX-02). The supervisor's own uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300) on this machine, from the repo's working tree; still reports 0.1.0 until its next restart. All five platform switches on.
- **Waiting on the supervisor:**
  - PM-03: the install of `v1.0.0` on the admin's machine from README (the admin fills `.env`, `BACKUP_DIR` off the PC, browser logins for LinkedIn and WhatsApp), then the checks after a logon (`/health` with no window, the first copy in `BACKUP_DIR` passes `PRAGMA integrity_check` from the other place);
  - pushing and deploying the site commits (FIX-02 gives LinkedIn links their preview);
  - whether to keep the test posts still out (Telegram `/3` and `/4`, the archive on Facebook, LinkedIn post 5, WhatsApp post 8);
  - the website repo's FE plan copy (`tender-js-next-final`, `docs/backend/`) lacks FE-41.
- **Waiting on others:** FIX-04 on the website developer shipping FE-40; PUB-09 on LinkedIn granting its API. Codex: 5-hour 83% left (resets Tue 07:21 PM), weekly 22% (resets Sat 11:26 PM).
- **Next step:** the install on the admin's machine (PM-03), then its `[done]` line. Phase 6 (EXT-01, EXT-02, EXT-04) starts only when the supervisor asks.
- **Watch out:**
  - The Telegram channel, the Facebook page, the Instagram account and the LinkedIn page are real and public: say so before approving any post.
  - A squash merge makes a new commit on `main`: a release tag goes on that commit after the merge, never on the branch.
  - PowerShell variables ignore case (`$H` is `$h`); run `run-checks.mjs` and Vitest from PowerShell, not Git Bash.
