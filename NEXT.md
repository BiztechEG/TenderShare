# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-11-30: FIX-01, FIX-02 (ADR-045), FIX-03 and FIX-05 merged; PM-03 prepared (README's install tried on a fresh clone, CHANGELOG Unreleased drafted); APR-05 and APR-06 recorded (S9); APR-05 (the approval board redesigned, review batch 44 fixed) committed on its branch.
- **Branch / uncommitted:** `APR-05-board-redesign`, committed and pushed, its pull request to open. `PM-03-first-release`, one commit (`3e5d685`) on top of an older `main`, not pushed (it waits for the release). Site repos: committed, not pushed (old site `002-gcs-tender-sync`: `f125563` FIX-02, `ee8aa77` FIX-03; `TenderEgypt` `main`: `8f341ab8` FIX-02). The supervisor's own uncommitted files in `TenderEgypt` (`docs/backend-review.md`, the API pdf, `docs/vodafone-sms-api.md`) are theirs: never touch.
- **Running:** nothing.
- **Waiting on the supervisor:**
  - the APR-05 pull request (merge after approval);
  - approving the cards in `review` as `done`: PM-01, ENV-04, ENV-06, CNT-03, CNT-04, CNT-07 to CNT-10, APR-01 to APR-05, PUB-01 to PUB-07, EXT-03, FIX-01, FIX-02, FIX-03, FIX-05 (phase 4's gate: a real test post on each platform, README's steps);
  - PM-03 (`decision`): the version at `/devflow:release` (`package.json` says 0.1.0), then the tag and the install on the admin's machine (the admin fills `.env`, `BACKUP_DIR` off the PC);
  - pushing and deploying the site commits (FIX-02 changes the old site's live behaviour);
  - the running program on this machine read the old 2024 copy WAMP serves at `http://localhost/Laravel6/public` (no API, HTML answer): the supervisor points `SITE_API_URL` to the live site with its key in `.env` and restarts it (2026-11-30);
  - the website repo's FE plan copy (`tender-js-next-final`, `docs/backend/`) lacks FE-41.
- **Waiting on others:** FIX-04 on the website developer shipping FE-40; PUB-09 on LinkedIn granting its API. Codex: 5-hour 79% left (resets Mon 09:10 PM), weekly 44% (resets Sat 11:26 PM).
- **Next step:** APR-06 (the history page, mockup approved; linked from the board's header and from "اتنشر النهارده"), then FIX-06 (a test writes into the real log). Once the cards are approved, PM-03: `/devflow:release` (version, CHANGELOG section, tag), push the branch, then the install on the admin's machine from README. Phase 6 (EXT-01, EXT-02, EXT-04) starts only when the supervisor asks.
- **Watch out:**
  - Old-site tests: `DB_HOST=127.0.0.1`, `DB_USERNAME=root`, `DB_PASSWORD='(empty)'` (PowerShell drops an empty variable and the `.env`'s TEadmin password is used); never TEadmin.
  - Run `run-checks.mjs` and Vitest from PowerShell: under Git Bash Vitest fails with a runner error.
  - The supervisor's TenderShare runs from this repo (`node src/main.ts`, port 4300), so a restart loads whatever branch is checked out: a trial run uses another port and its own folder.
