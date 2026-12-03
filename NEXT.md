# Next

> Rewritten at the end of every session (`/devflow:handoff`). Keep it to one screen; history lives in card logs, Git and `CHANGELOG.md`.

- **Last session:** 2026-12-02/03: EXT-01 Stories built: designs committed (`de14742`, ADR-051), then the engine, publishers, board, bot and history (ADR-052); card in `review`. Found FIX-08 (ENV-05's main test reads the repo's `.env`). CNT-14 recorded earlier.
- **Branch / uncommitted:** `EXT-01-stories` (from `main` at `4f1d312`, one commit `de14742`); uncommitted: all of EXT-01's engine part (src, tests, `test/stories.test.ts`, ADR-052, overview, `.env.example`, cards 03-fix and 14-ext, `docs/history/2026-12.md`). `release-v1.1.0` (`f2d9f8f`, pushed, not merged, no tag yet) holds the v1.1.0 release and its own `NEXT.md` and `docs/history/2026-12.md`: expect a conflict on both when merging; keep this branch's versions. Old site `002-gcs-tender-sync`: `f125563` FIX-02 and `ee8aa77` FIX-03 not pushed. The supervisor's uncommitted files in `TenderEgypt` are theirs: never touch.
- **Running:** the supervisor's TenderShare (Task Scheduler `TenderShare`, port 4300) from the repo's working tree. **On its next restart it refuses to start** with EXT-01's code unless `.env` has `DAILY_LIMIT_FACEBOOK` ≥ 8 (now 4).
- **Waiting on the supervisor:**
  - raise `DAILY_LIMIT_FACEBOOK` to 8 or more in `.env` (until then `npm test` fails ENV-05 and the program will not start);
  - say "commit" for EXT-01, then the PR and review batch;
  - the go-ahead for EXT-01's live test on the real Facebook page and Instagram account (stories are public);
  - merging `release-v1.1.0` and its tag; PM-03's install on the admin's machine; pushing the old site's FIX-02/FIX-03; CNT-14's SEO assumption.
- **Waiting on others:** FIX-04 on the website developer (FE-40); PUB-09 on LinkedIn's API. Codex: 5-hour 77% left (resets Thu 01:25 AM), weekly 87% (resets Wed 02:51 PM).
- **Next step:** on "commit": commit EXT-01 (`EXT-01: …`), `/devflow:pr open EXT-01`, `/devflow:review`, triage. Then the next card: CNT-14, then FIX-08 (one line: `runMain(dir, linkedRoot())` in `test/program.test.ts`).
- **Watch out:**
  - The Telegram channel, the Facebook page, the Instagram account and the LinkedIn page are real and public: say so before approving any post or live test.
  - `gh` is not installed: push, give the supervisor the compare link; they open and squash-merge on GitHub.
  - Run `run-checks.mjs` and Vitest from PowerShell; to prove the code without touching `.env`, set `$env:DAILY_LIMIT_FACEBOOK='8'` first. Big appends: Write to the scratchpad, then `fs.appendFileSync` with node (Bash heredocs break on Arabic).
