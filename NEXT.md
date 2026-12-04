# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-03: APR-10 recorded (S15); FIX-09 and CNT-14 built (ADR-053); EXT-01, FIX-09 and CNT-14 reviewed (batches 58 and 59, all triaged; ADR-054: the bot sends no published links); the supervisor merged PRs #56, #57 and #58 and the three cards are `done`.
- **Branch / uncommitted:** `CNT-14-alt-text`, clean, 5 commits ahead of `origin/CNT-14-alt-text` and **not pushed**. The stacked PRs were squashed into their bases: only EXT-01 reached `main` (#56); FIX-09 (#57) went into `EXT-01-stories` and CNT-14 (#58) into `FIX-09-image-less-line`. `CNT-14-alt-text` holds FIX-09, CNT-14, both batches' fixes, ADR-054 and the approvals, with `main` merged in (`-s ours`: main's tree equals `e98625f`, already in the branch). `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): expect a conflict on `NEXT.md` and `docs/history/2026-12.md`; keep the newer versions. Old site `002-gcs-tender-sync`: FIX-02 and FIX-03 not pushed. The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300) from this working tree, `DAILY_LIMIT_FACEBOOK=8`; started before the batch 58 and 59 fixes, so it runs without them until restarted.
- **Waiting on the supervisor:**
  - push `CNT-14-alt-text`, then a PR to `main` (squash) to land FIX-09, CNT-14 and the review fixes; whether to restart the program now;
  - the go-ahead for the live tests on the public accounts: stories on Facebook and Instagram, alt text on Facebook and LinkedIn (LinkedIn's alt text button and field names are guesses until then);
  - new times for the missed posts 15, 16 and 18;
  - merging `release-v1.1.0` and its tag; PM-03's install on the admin's machine; pushing the old site's FIX-02/FIX-03.
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex: 5-hour 49% left (resets Thu 07:29 PM), weekly 92% (resets Thu 02:29 PM).
- **Next step:** once the PR from `CNT-14-alt-text` is merged: remove the worktrees (`git worktree list`: `scratchpad/wt/ext01` and `wt/fix09`, their changes are committed on `CNT-14-alt-text`), delete `refs/wip/before-cnt14` and `refs/wip/after-cnt14`, and delete `EXT-01-stories`, `FIX-09-image-less-line` and `CNT-14-alt-text` local and remote after checking `git diff main <branch>` is empty. Then the next card: APR-10, then FIX-08.
- **Watch out:**
  - Stacked PRs get squashed into their base branch, not `main`: open each PR against `main` (or retarget it after the one below merges).
  - The Telegram channel, the Facebook page, the Instagram account and the LinkedIn page are real and public: say so before approving any post or live test. `gh` is not installed: push and give the compare link.
  - Run `run-checks.mjs` and Vitest from PowerShell (Bash's `/i/` path breaks Vitest), with `$env:DAILY_LIMIT_FACEBOOK='8'`. Edit `.md` files as LF and `.ts` files as CRLF, with node scripts.
