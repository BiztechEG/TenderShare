# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-04: APR-10 built (`aa07474`, status `review`), fixed after the supervisor's `/code-review` (findings 1-4) and reviewed (batch 60, Codex: 2 accepted and fixed, triaged); FIX-10 created for the same two gaps in the older `setTime` and `setTimes`.
- **Branch / uncommitted:** `APR-10-one-new-time` (stacked on `CNT-14-alt-text`, not pushed; also holds `3bfd77d`, the 2026-12-03 hand-off). Not committed: the batch 60 fixes (`src/engine/posts/posts.ts`, `test/times-again.test.ts`), `docs/reviews/triage.md`, `batch-60.md`, `batches/60.txt`, the APR-10 `[fix]` line (`12-apr.md`) and FIX-10 (`03-fix.md`): one commit `APR-10: review batch 60 fixes` when the supervisor says. `CNT-14-alt-text`: 5 commits ahead of its remote, **not pushed** (FIX-09, CNT-14, batch 58/59 fixes, ADR-054; only EXT-01 reached `main` as #56). `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag): expect a conflict on `NEXT.md` and `docs/history/2026-12.md`; keep the newer. Old site `002-gcs-tender-sync`: FIX-02 and FIX-03 not pushed. The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300, `/health` ok) from this working tree, `DAILY_LIMIT_FACEBOOK=8`, started before the batch 58 and 59 fixes and APR-10; a restart now takes whatever this working tree's branch holds.
- **Waiting on the supervisor:**
  - "commit" for the batch 60 fixes; then push `CNT-14-alt-text` and PR it to `main` (squash), then push `APR-10-one-new-time` and PR it to `main` after (retarget, not into `CNT-14-alt-text`); approve APR-10;
  - whether to restart the program (after the merges, from `main`);
  - the go-ahead for the live tests on the public accounts: stories on Facebook and Instagram, alt text on Facebook and LinkedIn (LinkedIn's alt text names are guesses until then);
  - new times for the missed posts 15, 16 and 18 (APR-10's "غيّر الميعاد لكل المنصات" does it once the program runs it);
  - merging `release-v1.1.0` and its tag; PM-03's install on the admin's machine; pushing the old site's FIX-02/FIX-03.
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex: 5-hour 89% left (resets Fri 07:55 PM), weekly 90% (resets Thu 02:29 PM).
- **Next step:** commit the batch 60 fixes when asked, then the PRs above. After `CNT-14-alt-text` merges: remove the worktrees (`git worktree list`: `scratchpad/wt/ext01`, `wt/fix09`), delete `refs/wip/before-cnt14` and `refs/wip/after-cnt14`, and delete `EXT-01-stories`, `FIX-09-image-less-line` and `CNT-14-alt-text` local and remote once `git diff main <branch>` is empty. Then the next card: FIX-08, then FIX-10.
- **Watch out:**
  - Stacked PRs get squashed into their base branch, not `main`: open each PR against `main` (or retarget it after the one below merges).
  - The Telegram channel, the Facebook page, the Instagram account and the LinkedIn page are real and public: say so before approving any post or live test. `gh` is not installed: push and give the compare link.
  - Run `run-checks.mjs` and Vitest from PowerShell (Bash's `/i/` path breaks Vitest), with `$env:DAILY_LIMIT_FACEBOOK='8'`. Edit `.md` files as LF and `.ts` files as CRLF, with node scripts.
