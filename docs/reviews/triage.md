# Review triage

> The reviewer only reads; its output is kept as written in `batch-N.md`. Claude checks every finding against the files, then marks it **accepted and fixed**, **supervisor decision**, **client question** or **rejected** with the reason.

## Batches

| Batch | Scope | Reviewer | Status |
|---|---|---|---|
| 1 | ENV-01 (branch `ENV-01-skeleton`) | Codex | triaged: 6 accepted and fixed |
| 2 | SRC-01, SRC-05, ENV-03 (old site worktree `I:\wamp64\www\Laravel6-social`, cards, contract) | Codex | triaged: 6 accepted and fixed |
| 3 | SRC-02, SRC-06, SRC-07 (new site worktree, branches `SRC-06-social-archive-api` and `SRC-07-import-category-sectors`; ADR-011, cards, contract) | Codex | triaged: 5 accepted and fixed |
| 4 | ENV-02 (pull request #1, already merged, and branch `ENV-02-main-rule`; ADR-012, ADR-013) | Codex | triaged: 1 accepted and fixed |
| 5 | ARC-01 (branch `ARC-01-overview`, uncommitted; overview, ADR-014, ENV-04) | Codex | triaged: 13 accepted and fixed, 2 supervisor decisions (ADR-015, ADR-016) |
| 6 | ARC-01 re-review of the batch 5 fixes (branch `ARC-01-overview`, uncommitted) | Codex | triaged: 5 accepted and fixed |
| 7 | PM-02 (branch `PM-02-plan`, uncommitted; plan, phases, PM-03) | Codex | triaged: 5 accepted and fixed |
| 8 | ARC-03 and ADR-017 (branch `ARC-03-engine-boundary`, uncommitted; overview §2 and §3, boundary test) | Codex | triaged: 4 accepted and fixed |
| 9 | CNT-01 (branch `CNT-01-selection`, uncommitted; selection, its settings and tests) | Codex | triaged: 3 accepted and fixed |
| 10 | CNT-02 and CNT-05 (branch `CNT-02-caption`, uncommitted; caption, sector map and tests) | Codex | triaged: 2 accepted and fixed, 1 supervisor decision (ADR-018) |
| 11 | ENV-05 (branch `ENV-05-database-scheduler`, uncommitted; database, schema steps, scheduler, start and stop) | Codex | triaged: 7 accepted and fixed |
| 12 | SRC-04 (branch `SRC-04-daily-fetch`, uncommitted; contract check, site client, daily fetch, its tables and tests) | Codex | triaged: 11 accepted and fixed |
| 13 | SRC-08 and ADR-020 (branch `SRC-08-skip-bad-tender`, uncommitted; a malformed tender left out, the left_out column) | Codex | triaged: 5 accepted and fixed |
| 14 | CNT-03 (branch `CNT-03-feed-design`, uncommitted; the feed template, the renderer, its tests and the CI step) | Codex | triaged: 6 accepted and fixed, 1 partly accepted |
| 15 | SRC-03 (branch `SRC-03-contract-check`, uncommitted; `npm run contract:check`, the archive reader, its settings and tests) | Codex | triaged: 8 accepted and fixed |
| 16 | APR-01 (branch `APR-01-approval-board`, uncommitted; the posts component, the board, schema step 2; CNT-09, CNT-10 and ADR-023 docs) | Codex | triaged: 6 accepted and fixed |
| 17 | CNT-04 (branch `CNT-04-sector-images`, uncommitted; the sector image library, its check, rotation and schema step 3) | Codex | triaged: 2 accepted and fixed, 1 partly accepted |
| 18 | APR-03 (branch `APR-03-approval-rules`, uncommitted; approval deadlines per post kind, expiry, `due` and `claim`) | Codex | triaged: 4 accepted and fixed |
| 19 | APR-02 (commit `332f6ac` on branch `APR-02-telegram-bot`; the Telegram approval bot, the shared admin actions, engine schema step 3) | Codex | triaged: 5 accepted and fixed, 1 partly accepted |
| 20 | CNT-10 (commit `761ab4b` on branch `CNT-10-day-posts`; the day posts after the fetch, swap and new image, `POST_TIMES_<PLATFORM>`, tenders schema step 4) | Codex | triaged: 6 accepted and fixed, 1 partly accepted |
| 21 | CNT-07 (commit `719c2b0` on branch `CNT-07-paid-teasers`; paid-tender teasers: the paid fetch and `site_rank`, teaser places and fallback, teaser caption and design, `PAID_EVERY`, tenders schema step 5) | Codex | triaged: 3 accepted and fixed |
| 22 | CNT-08 (commit `14d193f` on branch `CNT-08-archive-post`; the daily archive post: the 30-minute check, the archive design and caption, `ARCHIVE_*`, tenders schema step 6) | review agent (`devflow:reviewer`; Codex's 5-hour limit was used up) | triaged: 5 accepted and fixed, 1 accepted (fixed by RV22-01) |
| 23 | CNT-09 (commit `2896bab` on branch `CNT-09-ai-post-image`; each post's image from OpenAI: the prompt, the client, the daily cap and pause, the fallback note, `OPENAI_*`, tenders schema step 7) | review agent (`devflow:reviewer`; Codex's 5-hour limit was used up) | triaged: 5 accepted and fixed, 1 partly accepted, 1 rejected |
| 24 | APR-04 (commit `763c4c1` on branch `APR-04-kill-switch`; the kill switch: `KILL_SWITCH`, the board's switch in `settings_state`, `due`/`claim`/`beforeRetry`, the red bar, ADR-027) | review agent (`devflow:reviewer`; Codex's 5-hour limit was used up) | triaged: 7 accepted and fixed, 1 partly accepted, 1 rejected |
| 25 | ENV-04 (commit `43cabad` on branch `ENV-04-daily-backup`; the daily copy: `src/engine/db/backup.ts`, the hourly job, `BACKUP_DIR` and `BACKUP_KEEP`, the README's restore steps, ADR-028) | Codex | triaged: 6 accepted and fixed |
| 26 | ENV-06 (commit `d4142eb` on branch `ENV-06-restore-page`; the restore page, the automatic stop on a restored copy, the start warning, the README's restore steps) | Codex | triaged: 5 accepted and fixed |
| 27 | Re-review of the batch 26 fixes (commit `40680f0` on branch `ENV-06-restore-page`, diff against `d4142eb`; ADR-029) | Codex | triaged: 3 accepted and fixed |
| 28 | PUB-07 (commit `e0cf7d7` on branch `PUB-07-missed-posts`; ADR-030) | Codex | triaged: 2 accepted and fixed, 1 supervisor decision (accepted and fixed, ADR-031) |
| 29 | PUB-01 (commit `be1abd3` on branch `PUB-01-telegram-channel`; ADR-032) | Codex | triaged: 5 accepted and fixed |
| 30 | PUB-06 (commit `d74baa5` on branch `PUB-06-retries`; ADR-033) | Codex | triaged: 7 accepted and fixed |
| 31 | PUB-02 (commit `40041eb` on branch `PUB-02-facebook-page`; ADR-034) | Codex | triaged: 4 accepted and fixed |
| 32 | PUB-03 (commit `3f4d275` on branch `PUB-03-instagram`; ADR-035) | Codex | triaged: 4 accepted and fixed |
| 33 | EXT-03 part 1 of 3, post links (commit `2859cf5` on branch `EXT-03-click-tracking`; ADR-036) | Codex | triaged: 1 supervisor decision (card FIX-01), 1 accepted and fixed |
| 34 | EXT-03 part 2 of 3, the old site records a click (old site commit `05eed0f`; ADR-037) | Codex | triaged: 2 accepted and fixed |
| 35 | EXT-03 part 3 of 3, the new system records a click (new site working tree, not committed; ADR-038) | Codex | triaged: no findings |
| 36 | PUB-04 part 1 of 2, the engine's daily limit (commit `3b89deb` on branch `PUB-04-linkedin-page`; ADR-039) | Codex | triaged: 2 accepted and fixed |
| 37 | PUB-04 part 2 of 2, the LinkedIn publisher (working tree on branch `PUB-04-linkedin-page`, not committed; ADR-042) | Codex | triaged: 4 accepted and fixed |
| 38 | PUB-05, the WhatsApp channel publisher (working tree on branch `PUB-05-whatsapp-channel`, not committed; ADR-043) | Codex | triaged: 5 accepted and fixed |
| 39 | Re-review of the batch 38 fixes (PUB-05, and PUB-04's click; working tree on branch `PUB-05-whatsapp-channel`) | Codex | triaged: 2 accepted and fixed |
| 40 | FIX-01, caption limits checked before approval (working tree on branch `FIX-01-caption-limits`, not committed; ADR-044) | Codex | triaged: 3 accepted and fixed |
| 41 | FIX-02, LinkedIn's preview bot let through (working trees of TenderShare on branch `FIX-02-linkedin-preview-bot`, the old site and the new system, not committed; ADR-045) | Codex | triaged: 1 accepted and fixed |
| 42 | FIX-03, the SRC-01 paid-order test of the old site (TenderShare branch `FIX-03-src01-deposit-test` and the old site's test file, not committed) | Codex | triaged: no findings |
| 43 | FIX-05, a site answer that is not JSON says what came instead (working tree on branch `FIX-05-not-json-details`, not committed) | Codex | triaged: 4 accepted and fixed |
| 44 | APR-05, the approval board redesigned (working tree on branch `APR-05-board-redesign`, not committed) | Codex | triaged: 5 accepted and fixed |
| 45 | APR-06, the history page (commit `8492200` on branch `APR-06-history-page`) | Codex | triaged: 4 accepted and fixed, 1 accepted in part |
| 46 | APR-06, the batch 45 fixes (working tree on branch `APR-06-history-page`, not committed) | Codex | no findings |
| 47 | FIX-06, a program test wrote into the real log (working tree on branch `FIX-06-fallback-log-test`, not committed) | Codex | triaged: 1 accepted and fixed |
| 48 | APR-07, a switch per platform (working tree on branch `APR-07-platform-switches`, not committed) | Codex | triaged: 4 accepted and fixed |
| 49 | APR-07, the batch 48 fixes (working tree on branch `APR-07-platform-switches`, not committed) | Codex | triaged: 1 accepted and fixed |
| 50 | APR-07, a fresh full review of the final state (working tree on branch `APR-07-platform-switches`, not committed) | agents (devflow:reviewer) | triaged: 2 supervisor decisions (ADR-047), 4 accepted and fixed (1 in part) |
| 51 | APR-07, the batch 50 fixes (working tree on branch `APR-07-platform-switches`, not committed) | agents (devflow:reviewer) | triaged: 1 accepted and fixed, 1 accepted in part, 1 rejected |
| 52 | FIX-07 and the docs commit (branch `FIX-07-board-as-approved`, commits `7e8482a` and `cfe1dc6`) | agents (devflow:reviewer; Codex's weekly limit at 7%) | triaged: 4 accepted and fixed, 2 accepted in part |
| 53 | CNT-12 and ADR-048 (branch `CNT-12-corrected-sector-names`, commit `0b0af59`) | agents (devflow:reviewer) | triaged: 5 accepted and fixed (1 as a written limit) |
| 54 | APR-09 (branch `APR-09-desktop-icon`, commit `2609ef9`) | agents (devflow:reviewer) | triaged: 6 accepted and fixed |
| 55 | CNT-13 and ADR-049 (branch `CNT-13-opening-sentence`, commit `a72a2c6`) | Codex (default model) | triaged: 2 accepted and fixed |
| 56 | CNT-11 and ADR-050 (branch `CNT-11-follow-line`, commit `d509f5e`) | Codex (default model) | triaged: 2 accepted and fixed, 1 rejected |
| 57 | APR-08 (branch `APR-08-own-image`, commit `d2494fa`) | Codex (default model) | triaged: 4 accepted and fixed |
| 58 | EXT-01, ADR-051 and ADR-052 (branch `EXT-01-stories`, commits `de14742` and `f073568`) | Codex (default model) | triaged: 3 accepted and fixed, 1 supervisor decision (ADR-054) |
| 59 | FIX-09, CNT-14 and ADR-053 (branches `FIX-09-image-less-line` and `CNT-14-alt-text`, commits `96601f3` and `27354bd`) | Codex (default model) | triaged: 2 accepted and fixed |
| 60 | APR-10 (branch `APR-10-one-new-time`, commit `aa07474`) | Codex (default model) | triaged: 2 accepted and fixed (FIX-10 for the same gaps in older code) |
| 61 | FIX-08 and FIX-10 (branches `FIX-08-test-env` and `FIX-10-own-time-approval`, commits `0d4775b` and `6b4877a`) | Codex (default model) | triaged: no findings |
| 62 | FIX-11 (branch `FIX-11-whatsapp-reload`, commit `50cb6a8`) | Codex (default model) | triaged: 1 accepted and fixed |
| 63 | CNT-15 and SRC-09's split (branch `CNT-15-new-post-designs`, commit `c52e224`) | Codex (default model), run twice | triaged: 7 accepted and fixed, 1 accepted in part |
| 64 | EXT-04 (branch `EXT-04-educational-posts`, PR #65) | Codex (default model) | triaged: 5 accepted and fixed |
| 65 | CNT-16 (branch `CNT-16-image-mode`, commit `d84ba48`) | Codex (default model) | triaged: 4 accepted and fixed (RV65-01 by the supervisor's decision, ADR-061) |
| 66 | CNT-17 (branch `CNT-17-caption-mode`, PR #68, commit `79280cd`) | Codex (default model), on the second account (`CODEX_HOME=~/.codex-work`: the first one's 5-hour limit was used up) | triaged: 13 accepted and fixed |
| 67 | CNT-17, re-review of batch 66's fixes (`git diff 79280cd 636210a`) | Codex (default model), on the second account (`CODEX_HOME=~/.codex-work`) | triaged: 6 accepted and fixed |
| 68 | EXT-06 (branch `EXT-06-clicks-api`, PR #69, commit `6ba4c7f`; old site `00c7a1e`, new site `28b7523e`) | Codex (default model), on the second account (`CODEX_HOME=~/.codex-work`: the first one's 5-hour limit was used up) | triaged: 1 accepted and fixed |
| 69 | SRC-09 (branch `SRC-09-archive-sector-count`, PR #70, commit `e398272`; old site `b957099`, new site `1ef540bc`) | Codex (default model), on the first account (default `CODEX_HOME`) | triaged: 3 accepted and fixed |
| 70 | CNT-18 (branch `CNT-18-design-clicks`, PR #71, commit `38ade47`) | Codex (default model), on the first account (default `CODEX_HOME`) | triaged: 2 accepted and fixed |
| 71 | EXT-05 (branch `EXT-05-archive-short-link`, PR #72, commit `c0671df`; old site `0372045`, new site `4adbdf32`) | Codex (default model), on the second account (`~/.codex-work`; the first had 2% left) | triaged: 2 accepted and fixed, 1 accepted in part |
| 72 | FIX-12 (branch `FIX-12-main-test-timeout`, PR #73, commit `4734968`) | Codex (default model), on the second account (`~/.codex-work`; the first had 15% of its week left) | triaged: 1 accepted and fixed |
| 73 | SRC-10 (branch `SRC-10-fetch-retry`, PR #74, commit `e4025a8`) | Codex (default model), on the second account (`~/.codex-work`; the first had no week left) | triaged: 1 accepted and fixed |
| 74 | CNT-19 (branch `CNT-19-design-b-balance`, PR #75, commit `6eb07c9`) | Codex (default model), on the second account (`~/.codex-work`; the first had no week left) | triaged: no findings |
| 75 | FIX-13 (branch `FIX-13-whatsapp-confirm`, PR #76, commit `de7109d`) | Codex (default model), on the second account (`~/.codex-work`; the first had no week left) | triaged: 3 accepted and fixed |
| 76 | FIX-14 (branch `FIX-14-linkedin-alt-text`, PR #77, commit `a15fd32`) | Codex (default model), on the second account (`~/.codex-work`; the first had no week left) | triaged: 1 accepted and fixed |
| 77 | FIX-15 (branch `FIX-15-task-restart`, PR #78, commit `8368d71`) | Codex (default model), on the second account (`~/.codex-work`; the first had no week left) | triaged: 5 accepted and fixed |
| 78 | APR-13 (branch `APR-13-approval-a-minute-before`, PR #79, commit `6c0f401`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 5 accepted and fixed |
| 79 | APR-13 re-review of the batch 78 fixes (PR #79, commit `c87adcd`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 2 accepted and fixed |
| 80 | CNT-20 (PR #80, commit `b0f152f`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 1 accepted and fixed |
| 81 | APR-11 (PR #81, commit `167645b`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 5 accepted and fixed |
| 82 | APR-11 re-review of the batch 81 fixes (PR #81, commit `f7fe7b3`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 4 accepted and fixed |
| 83 | APR-12 (PR #82, commit `bce6579`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 4 accepted and fixed, 1 rejected |
| 84 | PUB-10 (PR #83, commit `0ebeebd`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 3 accepted and fixed (RV84-01 in part) |
| 85 | FIX-16 (PR #84, commit `34378ba`) | Codex (default model), on the second account (`~/.codex-work`) | triaged: 1 accepted and fixed |
| 86 | Review fixes merged without a second review: FIX-13, FIX-14, FIX-15, APR-13, CNT-20, APR-11, APR-12, PUB-10, FIX-16 (`tools/review/logs/batch-86-unreviewed.diff`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`; the second had 17% left) | no findings |
| 87 | Review fixes merged without a second review: CNT-13, CNT-15, CNT-16, CNT-17 (after batch 67), CNT-18 (`tools/review/logs/batch-87-unreviewed.diff`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`; the second had 17% left) | triaged: 1 rejected |
| 88 | Review fixes merged without a second review: PUB-02, APR-10, FIX-08, FIX-11, FIX-12, SRC-10 (`tools/review/logs/batch-88-unreviewed.diff`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`; the second had 17% left) | no findings |
| 89 | FIX-17 (PR #85, commit `a192caa`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`; the second had 17% left) | no findings |
| 90 | EXT-07 (PR #86, commit `6f28fda`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`) | triaged: 1 accepted and fixed |
| 91 | APR-14 (PR #87, commit `ef3ea5d`) | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`) | triaged: no findings |
| 92 | Plan: APR-15, ENG-01 to ENG-06, ADR-073 to ADR-075 (commits `9f499cf`, `c0ad02b`) | Codex (`gpt-6-luna`, `~/.codex`) | no review: Git refused the repository (`dubious ownership`); run again as batch 93 |
| 93 | The same as batch 92, the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 5 accepted and fixed, 2 supervisor decisions (ADR-076, ADR-077) |
| 94 | ENG-01 (PR #88, commit `75043ab`), the diff given in a file | Codex (`gpt-6-luna`, one-off: the first account `~/.codex` has no `gpt-6-astra`) | triaged: 1 accepted and fixed |
| 95 | ENG-02 (PR #89, commit `55c8f4f`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed, 1 rejected (its test added) |
| 96 | ENG-03 (PR #90, commit `d495d52`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 2 accepted and fixed |
| 97 | ENG-05 (PR #91, commit `33d9c11`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 2 accepted and fixed |
| 98 | APR-15 (PR #92, commit `91c2ea1`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed |
| 99 | ENG-04 (PR #93, commit `1fa3481`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 2 accepted and fixed (1 code, 1 docs) |
| 100 | ENG-06 (PR #94, commit `ac04af1`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed |
| 101 | PM-03 release 1.1.0 (PR #95, commit `5b2c77b`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: no findings |
| 102 | FIX-19 refused media_publish checks the container (PR #96, commit `a9188f6`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed |
| 103 | FIX-20 a refused Instagram media_publish is never sent again (PR #97, commit `1c9ebda`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed, 1 rejected |
| 104 | CNT-21 the archive asked for every hour, that day and the next (PR #98, commit `ed20412`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 rejected (ADR wording made explicit) |
| 105 | ENV-08 Meta App Review texts (PR #100, commit `b9e1cfd`), the diff given in a file | Codex (`gpt-6-luna`, `~/.codex`) | triaged: 1 accepted and fixed, 1 supervisor decision (ADR-089, card ENV-09) |
| 106 | FIX-21 WhatsApp message box by its pane (PR #103, commit `ed99c6e`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 1 accepted and fixed |
| 107 | PUB-11 program's browser opened from the board (PR #104, commit `260dfd6`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 2 accepted and fixed |
| 108 | APR-16 the history shows a failure's screenshot (PR #105, commit `7418c7b`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 2 accepted and fixed, 1 rejected |
| 109 | FIX-22 a refused Instagram post found by its caption whatever its line breaks (PR #106, commit `2eba095`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 1 accepted and fixed |
| 110 | FIX-23 a LinkedIn post page shown as to a visitor read as a logout (PR #107, commit `73ba1a7`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 1 accepted and fixed |
| 111 | ENG-09 LinkedIn comments read once or twice a Cairo day at random times (PR #108, commit `1c2cc0d`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 4 accepted and fixed, 1 supervisor decision (ADR-093) and fixed, 1 rejected |
| 112 | ENG-09 re-review of the batch 111 fixes (PR #108, `1c2cc0d..c384712`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 3 accepted and fixed (ADR-094) |
| 113 | APR-17 one alert per post, not one per platform (PR #109, commit `b12a733`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 2 accepted and fixed |
| 114 | APR-18 a reminder for an archive post still waiting (PR #110, commit `eee933d`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: no findings |
| 115 | ENG-07 a tender link of the company's own site is not spam (PR #111, commit `0e2580a`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 3 accepted and fixed |
| 116 | ENG-08 a message reply shows when its window ends, with a reminder before (PR #112, commit `4e47032`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 4 accepted and fixed |
| 117 | FIX-24 the LinkedIn checkpoint test kept from the real site (PR #113, commit `24349ac`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: 2 accepted and fixed |
| 118 | FIX-25 the start log named LinkedIn among the comments read every few minutes (PR #114, commit `a5f0c9c`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work`) | triaged: no findings |
| 119 | APR-19 a post whose approval passed takes a new time, even after its day, or is removed (PR #115, commit `5cab738`), the diff given in a file | Codex (`gpt-6-astra`, `~/.codex-work2`) | blocked: the account had no sandbox settings, so every read was refused; no findings, run again as 120 |
| 120 | APR-19, the same scope as 119 | Codex (`gpt-6-astra`, `~/.codex-work2`) | triaged: 4 accepted and fixed, 1 rejected |

<!-- One section per batch:

## Batch 1: <scope>

| Finding | Verdict | What was done |
|---|---|---|
| RV1-01 | accepted and fixed | … (file, commit) |

-->

## Batch 1: ENV-01

Fixes on branch `ENV-01-skeleton` (not committed yet). `npm run typecheck` and `npm test` (10 tests) pass.

| Finding | Verdict | What was done |
|---|---|---|
| RV1-01 | accepted and fixed | `scripts/task-remove.ps1` runs `Disable-ScheduledTask` before stopping the task and its node process, so the 5-minute repeat cannot start a new copy during removal |
| RV1-02 | accepted and fixed | `src/config.ts`: a `DATA_DIR` inside the project must be `data/` or below it (the only ignored folder); outside the project is allowed. Tests in `test/config.test.ts` |
| RV1-03 | accepted and fixed | `src/config.ts` parses `SITE_API_URL` with `new URL()` (http or https, a host). Tests for `http://host:abc`, `http://[broken`, `ftp://…`, `https://` |
| RV1-04 | accepted and fixed | `src/main.ts` writes a settings error at startup to `data/logs/` as well; README says so. Tried by starting without `.env`: the reason is in the log file |
| RV1-05 | accepted and fixed | README: stopping the task leaves node running and the repeat restarts it, so run `task-remove.ps1` before `npm start` by hand and `task-install.ps1` after. Also found: the script paths in README and the ENV-01 card held a tab where a backslash and `t` were meant; fixed |
| RV1-06 | accepted and fixed | README step 1: the admin's machine checks out a release tag (`docs/process.md` §7); development skips that step |

## Batch 2: SRC-01, SRC-05, ENV-03

Code fixes in the old site worktree `I:\wamp64\www\Laravel6-social` (branch `SRC-01-social-tenders-api`, not committed yet); card and contract fixes on branch `SRC-05-old-site-archive`. `php artisan test --filter='Social(Archive|Tenders)ApiTest'`: 21 pass.

| Finding | Verdict | What was done |
|---|---|---|
| RV2-01 | accepted and fixed | `routes/api.php`: `throttle:30,1,social`, a counter of its own. Test `test_src01_allows_30_requests_a_minute_counted_apart_from_the_rest_of_the_api` (30 other API requests, then 30 social pass, the 31st is `429`, the next minute passes); it fails without the prefix |
| RV2-02 | accepted and fixed | `SocialArchiveController`: one grouped query; the total is the sum of every sector's count (a tender without a sector included), so no sector exceeds it; names that differ only in spaces merged; ties by name in code point order. Contract updated. Two tests added. A test of a change between two queries no longer applies: there is one query |
| RV2-03 | accepted and fixed | A bug in my card update: SRC-02's criteria back to `[ ]` |
| RV2-04 | accepted and fixed | SRC-03's criterion and the contract's check section allow `meta.generated_at` (format checked only) and the archive's `public_url` (opened instead) to differ |
| RV2-05 | accepted and fixed | `up()` and `down()` tried with and without `user_cases` on the local `tenderegypt_testing` (all four paths work; database left as migrated); written on the ENV-03 card. No automated test: MySQL commits the test transaction on every schema change and this PHP has no SQLite; the fresh-database path runs on every `RefreshDatabase` test |
| RV2-06 | accepted and fixed | Paid is `free = 0` only, as in the contract. `tenders.free` is `tinyint(1) NOT NULL` in the data copy (359,759 zeros, 40,285 ones, no NULL) |

## Batch 3: SRC-02, SRC-06, SRC-07

Code fixes in the new site, not committed yet: API on branch `SRC-06-social-archive-api` (worktree `F:\Biztech\Projects\Tender\TenderEgypt-social`), import on branch `SRC-07-import-category-sectors` (temporary worktree `F:\Biztech\Projects\Tender\TenderEgypt-src07`). Card and contract fixes on branch `SRC-07-import-sectors`. `tests/Feature/Api`: 399 pass; `LegacyImportTest` with `LegacyLinkResolveTest`: 58 pass; `openapi_spec_validator` OK.

| Finding | Verdict | What was done |
|---|---|---|
| RV3-01 | accepted and fixed | Confirmed by a test that failed with `Duplicate entry`: a name missing from the target and present twice on the old site was added twice. `checkCategories()` adds each trimmed name once; `categorySectors()` then gives it the listed sector. The real data is not affected (its seed has the copier category) |
| RV3-02 | accepted and fixed | Confirmed: `limit=201` in the query with `{"limit":1}` in a JSON body answered `200`. Both controllers validate `$request->query()` with `Validator::make`, as the old site does; tests send a conflicting body |
| RV3-03 | accepted and fixed | ADR-011 stays as decided; SRC-03's criteria and the contract now state the allowances as checkable rules: the exact tender field pairs, and for the archive only dates up to 2026-10-16 (the last day an affected tender was added), with `tender_count` equal, other sectors equal where both list them, the two sectors moving one way only, and a sector listed on one side no higher than the other side's fifth |
| RV3-04 | accepted and fixed | `401`, `404` and `422` bodies are the old site's (no `success`; `422` is `{message: "invalid query", errors}` from the controller, not the global handler). `TenderEGApi.openapi.yaml` says so. Tests assert the bodies |
| RV3-05 | accepted and fixed | SRC-06's criterion reworded to what is done: the resolver answers the day's path (tested); the visitor's 301 is FE-38, not built, a cutover blocker on the new site's runbook, whose own check opens an old `/archive/{slug}` link |

## Batch 4: ENV-02

Fixes on branch `ENV-02-main-rule`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV4-01 | accepted and fixed | A green pull request alone does not test the `main` criterion. The card's test now has manual steps: the merge button offers only "Squash and merge"; a throwaway pull request with a failing test turns `checks` red and is closed unmerged; before a merge, `checks` is green on the last commit and the card has its `[approved]` line |

## Batch 5: ARC-01

Fixes on branch `ARC-01-overview`, not committed yet. Two findings went to the supervisor on 2026-11-26 and became ADR-015 and ADR-016.

| Finding | Verdict | What was done |
|---|---|---|
| RV5-01 | accepted and fixed | ADR-016 and overview §2 and §3: a target moves to `publishing` in one transaction (approved, no external ID, kill switch off), only that run calls the platform, the ID is saved at once; a timeout, lost answer or a target found in `publishing` at start becomes `unknown` and is never retried by itself. PUB-06 criteria and tests listed |
| RV5-02 | supervisor decision | The supervisor chose that Facebook is published at its time by the program, not scheduled inside Facebook (ADR-015), so the kill switch and un-approving stop it. PUB-02 requirement and card, APR-04 card updated |
| RV5-03 | accepted and fixed | ADR-014 restore and overview §4: `task-remove.ps1` (disables the task, stops node) and a check that no `node` is left before the copy is put in place; ENV-04's manual test waits past the 5-minute repeat |
| RV5-04 | accepted and fixed | Restore turns the kill switch setting on before the start; the admin checks the targets the copy shows as `approved` or `publishing` on each platform before turning it off; the board shows the copy's time |
| RV5-05 | accepted and fixed | Overview §3: the archive post is published at once when approved and its deadline is the end of its day (ADR-008); the 30-minute deadline applies to scheduled kinds only |
| RV5-06 | supervisor decision | The supervisor chose that browser publishers do not retry (ADR-016); API publishers retry twice only when nothing was published. PUB-06 requirement and card updated; PUB-04 and PUB-05 unchanged |
| RV5-07 | accepted and fixed | Overview §2: an approval is for one revision; an edit, regenerate or swap puts approved targets back to `prepared`; bot buttons carry the revision and older ones are refused. `post_targets` keeps the approved revision. APR-03 criteria |
| RV5-08 | accepted and fixed | Approving checks the deadline in the same transaction; at start, expiry and missed checks run before the board and bot take actions. APR-03 criteria |
| RV5-09 | accepted and fixed | Overview §3: `missed` alerts and goes back to `prepared` when the admin sets a new time (a new revision, approved again). PUB-07 criteria with the one-hour edge |
| RV5-10 | accepted and fixed | ADR-014: at start and every hour, a copy when none has succeeded that Cairo day; a failed copy tried again the next hour; the loss bound holds while copies succeed. ENV-04 criteria and tests |
| RV5-11 | accepted and fixed | Overview and ADR-014 write every path as `<DATA_DIR>/…`; ENV-04 tests a non-default `DATA_DIR` |
| RV5-12 | accepted and fixed | Overview §3: post kind `digest` and table `post_tenders` (3 to 5 tenders); selection prepares it, and it goes through the same approval. PUB-01 criterion |
| RV5-13 | accepted and fixed | Overview §2: the captions component builds each link, `public_url` plus the platform once EXT-03 is live in both sites |
| RV5-14 | accepted and fixed | Overview §2: a missing line is dropped except a free tender's `null` entity, which gives the generic wording (ADR-005, already a CNT-02 criterion) |
| RV5-15 | accepted and fixed | Overview §1: data only from the two endpoints; the contract check's opening of a `public_url` and an archive link on each system is the one other request (SRC-03) |

## Batch 6: ARC-01, re-review of the batch 5 fixes

Fixes on branch `ARC-01-overview`, not committed yet. ADR-014 and ADR-016 are edited in place: neither has been committed.

| Finding | Verdict | What was done |
|---|---|---|
| RV6-01 | accepted and fixed | ADR-014 restore step 5 and overview §4: before the kill switch goes off, the admin records every post made on each platform since the copy's time on the board's restore page (link and tenders); it is saved as published, so its tenders count as posted and its target is never sent again. ENV-04 criterion and test; ENV-04 depends on APR-01 |
| RV6-02 | accepted and fixed | Overview §2: once a target is `publishing` or `published`, the post's tenders, caption and image are fixed; only an unpublished target gets a new time; every attempt records its revision in `events`. The planned time moved from `posts` to `post_targets`. APR-03 criteria and tests (edit during publishing, swap after one platform published) |
| RV6-03 | accepted and fixed | ADR-016 and overview §2: the kill switch is checked again before every retry; a waiting retry is dropped and the target goes back to `approved`; a request already sent finishes and its answer is recorded. APR-04 criterion and test |
| RV6-04 | accepted and fixed | ADR-016 and overview §3: sending a failed or unknown target again needs a new time (a new revision) and a new approval; an archive post only until the end of its day. PUB-06 criterion and tests |
| RV6-05 | accepted and fixed | APR-03 card: the 30-minute deadline is for `free`, `paid` and `digest`; an archive post is published when approved until the end of its day (ADR-008); tests before and after the end of the day |

## Batch 7: PM-02

Fixes on branch `PM-02-plan`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV7-01 | accepted and fixed | A `BACKUP_DIR` on the PC's own disk does not cover a lost machine. The plan's input and risk, and PM-03's criteria, now need it off the machine (a cloud-synced folder or a drive kept apart), with one copy opened from there and passing `PRAGMA integrity_check` |
| RV7-02 | accepted and fixed | PM-03 now depends on every phase 4 card (PUB-02 to PUB-07, ENV-04, EXT-03; PUB-01 through them), so the release cannot start before phase 4's gate |
| RV7-03 | accepted and fixed | The new system's trial copy still has the old category merge (SRC-07's log). SRC-03 gains a first criterion: the trial import run again with SRC-07's fix, with the supervisor's agreement, and checked; the plan lists it as a wait and as the supervisor's input for phase 2 |
| RV7-04 | accepted and fixed | Phase 3's gate (plan and `_phases.md`) covers the archive post when the archive appears, with approval recorded and nothing published. CNT-08 says an approved archive post is due at once and is published by the phase 4 publishers; PUB-01 gains the criterion |
| RV7-05 | accepted and fixed | The skipped tender types (CNT-01's assumption) are a phase 3 input in the plan, confirmed before CNT-01 starts; CNT-01's criterion says so |

## Batch 8: ARC-03

Fixes on branch `ARC-03-engine-boundary`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV8-01 | accepted and fixed | The regex missed `import(/* … */ '…')` and `import(p)`. `test/boundary.test.ts` now walks the syntax tree from rolldown's TypeScript parser (already installed as the bundler vite needs for vitest; TypeScript 7 has no stable JS API, so no package was added). It checks imports, re-exports, `import()`, `import type`, `typeof import()`, `import = require()` and `require()`, and refuses an `import()` or `require()` whose target is not a plain string. Tests for comments, templates and variables; a probe file with a commented `import()` made it fail |
| RV8-02 | accepted and fixed | A `file:` URL is turned into its path before the check; a test imports `src/config.ts` by URL |
| RV8-03 | accepted and fixed | The per-platform daily limits (PUB-03 to PUB-05) are the engine's: overview §2 has the rule (the day's targets `approved` or that reached `publishing`, with restore records; approving past it refused, checked again before publishing). `tender_state` dropped; ADR-017 and PUB-03, PUB-04 say so |
| RV8-04 | accepted and fixed | A ready post carries a fixed end (`posts`), for tenders the end of the archive day. The deadline is the earlier of the kind's closing time and the end; a new time past it is refused. ADR-017 updated; APR-03's tests gain an archive post moved to the next day |

## Batch 9: CNT-01

Fixes on branch `CNT-01-selection`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV9-01 | accepted and fixed | With sectors A, B, B, A in rank order the posts came out A, B, B. When a sector has to repeat, `mixSectors` now takes one other than the sector just picked if it can, so a sector never comes twice in a row while another is left (A, B, A). A test with that example fails on the old rule and passes now |
| RV9-02 | accepted and fixed | Tests for deposits in two currencies (compared by amount), a deposit of 0 above none, and a full tie broken by the higher ID whatever the input order |
| RV9-03 | accepted and fixed | Tests for a platform count of 10 with a digest of 3, and every count 0 (no single post, the digest still filled) |

## Batch 10: CNT-02, CNT-05

Fixes on branch `CNT-02-caption`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV10-01 | accepted and fixed | `Intl.NumberFormat` with `maximumFractionDigits: 2` rounded `123.456` to `123.46`. Amounts are now written from the API's number as it is, with thousands commas only. A test with `123.456`, `0.001`, `1,000.125` and `1,250,000.5` fails on the old format |
| RV10-02 | supervisor decision | With no type the sentence says "طارحة عملية لـ…", a word the template does not have; dropping it gives "طارحة لـ…", which does not read. The supervisor kept "عملية" on 2026-11-26: ADR-018 |
| RV10-03 | accepted and fixed | The number test only checked that each number was among the allowed values, and Arabic-Indic digits became `NaN`. It now compares every number of the caption, as text in order, with what the API fields put in each line, so a dropped, added, changed or swapped number fails. New cases with Arabic-Indic digits in the title, type and city |

## Batch 11: ENV-05

Fixes on branch `ENV-05-database-scheduler`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV11-01 | accepted and fixed | `scheduler.stop()` now refuses new runs and waits for the runs already going; the program's stop closes the board and the database only after it. Tests: a job held open delays stop, writes to the database, then the database closes; with fake timers nothing runs after stop |
| RV11-02 | accepted and fixed | `main` makes the logger in a `try`: a `DATA_DIR` that cannot hold the log folder logs the reason to `data/` of the program and exits 1. Test runs `node src/main.ts` with `DATA_DIR` pointing to a file |
| RV11-03 | accepted and fixed | A job's failure is logged as the Error's message or the thrown value as text (`null`, a string, `undefined`). While fixing it, a job that threw at once could stay marked as running forever (its entry was removed before it was set); the entry is now removed after it is set. Test: `null` and `undefined` rejected, a string thrown at once, each logged and the next run going ahead |
| RV11-04 | accepted and fixed | The start moved from `main` to `startProgram` in `src/program.ts`, so it can be tested: a corrupt file, an unknown step and a taken board port each throw `StartError`, the board never answers and the database file is closed; a normal start answers `/health` and stop closes both. Two tests run `node src/main.ts` and check exit 1 with the reason in the log |
| RV11-05 | accepted and fixed | Tests where a new engine step waits next to an unknown or renamed step of the idea: the refusal comes first and the new step's table is not made |
| RV11-06 | accepted and fixed | Test where the step's SQL works but its record is refused (a trigger the step itself makes): the table and the trigger are undone too |
| RV11-07 | accepted and fixed | Fake-timer tests: a job runs at 07:00 Cairo and again the next day after failing; its time is skipped while a run by hand is going and while its own last run is going; nothing runs after stop |

## Batch 12: SRC-04

Fixes on branch `SRC-04-daily-fetch`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV12-01 | accepted and fixed | Every reason the daily fetch writes (log, alert, `tender_fetches.reason`) has the secret replaced by "[the secret]" first. The contract check quotes a value from the answer only when it is 18 characters or shorter, otherwise only its length, so even part of a long secret is never repeated. Tests: errors that carry the secret, and an answer with the secret as `access`; neither alert, log nor database holds it |
| RV12-02 | accepted and fixed | The status decides before the body is read, and a refused answer's body is cancelled: a 401 or 404 whose body never comes stays not tried again. Test with a real localhost server that sends a 401 and never the body |
| RV12-03 | accepted and fixed | The Cairo day, `since` and the contract's "today" are taken again on each try; the fetch is recorded under the day of its last try. Test: a try at 23:59 fails, the next at 00:04 asks for the new `since`, accepts a tender of the new day and is recorded under it |
| RV12-04 | accepted and fixed | `public_url` must be http(s) with a path ending in `/s/{id}` of the same tender and no query or fragment; the host stays each system's own. Tests: another id, another path, `/s/17` and `/xs/7` for 7, a query |
| RV12-05 | accepted and fixed | `meta.generated_at` is read as a time and must give back the same Cairo day, hour and minute it states: an impossible day or hour, a negative offset and the other season's offset are refused |
| RV12-06 | accepted and fixed | The top of the answer must have exactly `data` and `meta`, and `meta` exactly `system` and `generated_at` |
| RV12-07 | accepted and fixed | The one-line fields (`title`, `type`, `category`, `sector`, `entity`, `city`) refuse repeated spaces, tabs and line breaks; `details` refuses HTML tags and entities but keeps its line breaks and a plain "<" |
| RV12-08 | accepted and fixed | A currency is any one-line mark ("ج.م", "$", "€"); it no longer needs a letter |
| RV12-09 | accepted and fixed | The `limit` asked for reaches the check: more tenders are refused. A free answer must be newest first (equal days allowed); a paid one is not checked, since its order comes from a deposit the site does not send |
| RV12-10 | accepted and fixed | Tests with the program's own wait: `stop()` ends the real five-minute wait at once. A test pins 3 tries, 5 minutes and 30 seconds. A real localhost server whose body stops coming: the time limit counts it as no answer and tries again, and `stop()` ends the reading |
| RV12-11 | accepted and fixed | A 429 on the first try is followed by a successful second; the paid test covers all four hidden fields through the exported `PAID_HIDDEN` |

## Batch 13: SRC-08

Fixes on branch `SRC-08-skip-bad-tender`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV13-01 | accepted and fixed | The daily fetch also scrubs the secret as JSON writes it (a quote or backslash escaped), since a short key or value from the answer is quoted as JSON. Test: the secret `a"bc` as an extra key of a left-out tender; neither form is in the alert, the log or `reason` |
| RV13-02 | accepted and fixed | A paid tender missing a hidden field is left out for the missing key, not taken as a leak: only a hidden field present and filled refuses the answer. Test for each of the four fields, with a good teaser kept |
| RV13-03 | accepted and fixed | The alert and `tender_fetches.reason` name every tender left out, as ADR-020 says; the cap of 20 is gone (the Telegram bot, APR-02, splits a long message). Test with 25 left out |
| RV13-04 | accepted and fixed | Tests where the tender that is listed twice, out of order or over the limit is also left out for its own problem: the whole answer is still refused, and the daily fetch stores nothing |
| RV13-05 | accepted and fixed | Test that opens a database made with tenders step 1 and holding a tender and today's successful fetch: step 2 runs once, the rows stay, `left_out` is null and today still counts as fetched |

## Batch 14: CNT-03

Fixes on branch `CNT-03-feed-design`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV14-01 | accepted and fixed | The template is filled in one pass over its own text, so braces in an API value (a city "مدينة {{title}}") are shown as they are and never read as a slot. Test with known and unknown slot names in the city and the entity |
| RV14-02 | accepted and fixed | The CSS line clamp and ellipsis are gone: the title, the sub-line and the type badge drop whole words from the end with " …", so a number or a date is shown whole or not at all. Test: a title with numbers past the second line, measured in the page; the shown title is the original's first words |
| RV14-03 | accepted and fixed | A word longer than the line wraps inside itself (`overflow-wrap: anywhere`), so it counts as lines instead of running out of sight; a title that still cannot fit two lines, even one word, stops the post with `RenderError` instead of showing it cut. Test with a 400-letter word |
| RV14-04 | accepted and fixed | After a card's value shrinks and wraps, the page checks it fits its card and that the post is not taller than its page; otherwise `RenderError`. Test: a 15-digit amount with a fraction and a long city, shown whole |
| RV14-05 | accepted and fixed | The currency goes through the caption's `text()`: "غير محدد" is left out and the amount stays. Test |
| RV14-06 | accepted and fixed | The number test compares every number shown, in order, with the list expected from the fixture, for the deposit and for the booklet price with fractions and another date |
| RV14-07 | partly accepted | Added: the title's lines counted apart from `fitPost()` from the text's own boxes, and a test that a failed render rejects and the renderer still renders the next post. Not added: a test that pages are closed on failure; `page.close()` sits in `finally` and proving it would need the renderer to expose its browser only for the test |

## Batch 15: SRC-03

Fixes on branch `SRC-03-contract-check`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV15-01 | accepted and fixed | Both systems' secrets, plain and as JSON writes them, are replaced by "[the secret]" in each answer before it is compared or shortened, and in every line of the report, errors and their causes included. Tests: a long key echoed in a tender's `details`, a key in an error and in its cause; neither the key nor its start is printed |
| RV15-02 | accepted and fixed | A tender link passes only when the last address after redirects has the tender's id as a path part (the old site's short link sends a missing tender back home) and the title is in the page's `<title>` or an `<h1>`; an archive link only when it is not sent to another path. Tests: sent home, an error page naming the tender in a list, an archive sent to a login page |
| RV15-03 | accepted and fixed | New settings `CHECK_LEGACY_SITE_URL` and `CHECK_NEW_SITE_URL`: each system's links are opened on its own site, the path kept, since both send the same production address for a tender. When both links still open the same address the check lists it as not checked and does not pass |
| RV15-04 | accepted and fixed | When the other list has five sectors, every sector missing from it, books and computers included, is held to its fifth; the two moves are allowed beyond that only against a list of fewer than five. The card says so |
| RV15-05 | accepted and fixed | The archive reader refuses a sector listed twice, next to itself or apart |
| RV15-06 | accepted and fixed | A check that could not open a tender link (no tender sent by both, or the same address for both) lists it under "Not checked" and exits 1: passing means everything was checked |
| RV15-07 | accepted and fixed | The command checks a day as the contract does (`isDay` in `src/tenders/dates.ts`): 2026-02-30, 2025-02-29 and 2026-11-31 stop it with exit 2 before any request |
| RV15-08 | accepted and fixed | Every faked request must be a GET; the archive reader's rules each have a case (fraction and zero counts, a name with two spaces, a sector twice, a negative total, a wrong `meta`); the command itself is run against a local server: its defaults (two days back, yesterday), exit 0, 1 and 2, only GET requests |

## Batch 16: APR-01

Fixes on branch `APR-01-approval-board`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV16-01 | accepted and fixed | Every answer of the board carries `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` (and `nosniff`), so no other site's page can show it in a frame and have the admin click in it. Test on `/` and `/health` |
| RV16-02 | accepted and fixed | A card in "published" or "failed" shows each of its platforms' captions read only, under "الكابشن"; editing stays for waiting and approved targets. Test: one platform published and one failed, both captions shown escaped, no edit form |
| RV16-03 | accepted and fixed | An unexpected error in an action is written to the log (the board takes `main`'s logger) and the admin sees "حصل خطأ مش متوقع والبوست متغيّرش" instead of a silent 500; the page also says so when a request gets no board back (program stopped, or refused). Tests: a regenerate that throws, the page's error line and handlers |
| RV16-04 | accepted and fixed | A time must name a real day and minute: 2026-02-30, 2026-04-31, 2025-02-29, month 13, day 0, 24:00 and :60 are refused; 2028-02-29 is taken. The same item twice in a post is refused too. Tests |
| RV16-05 | accepted and fixed | Tests that make the events insert fail part way (a trigger): an approval, a swap after its items were rewritten, and a new post each leave the post, its items, targets, revision and events as they were |
| RV16-06 | accepted and fixed | Test that opens a database made with engine step 1 and holding a setting: step 2 runs once, the setting stays, the four tables are there, and the next start runs nothing |

## Batch 17: CNT-04

Fixes on branch `CNT-04-sector-images`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV17-01 | accepted and fixed | Reading the library never throws: a file in place of the library or of a sector's folder, a folder or file that cannot be read, are each named in the problems and left out, so the start only warns. Tests: a file named `water` in place of its folder, a file in place of the library |
| RV17-02 | partly accepted | Each image is read whole and checked from start to end: a JPEG must end with its end marker, a PNG with its IEND chunk, a WebP's size must match the file; a copy cut short is left out and named. The test fixtures are now whole files by those rules, with cut JPEG, PNG and WebP cases. Not done: decoding the pixels, which needs an image library (a new package needs an ADR); every image is seen by the admin on the board before a post is approved, and the 60 images in the project pass |
| RV17-03 | accepted and fixed | The start's warning comes from `libraryWarning()`, which `main` logs; tests: an incomplete library gives the warning, a complete one none. The project's own library is now tested as complete |

## Batch 18: APR-03

Fixes on branch `APR-03-approval-rules`, not committed yet. Codex could not run `git diff HEAD` (Git ownership) and read the current files instead; the findings are all in APR-03 code.

| Finding | Verdict | What was done |
|---|---|---|
| RV18-01 | accepted and fixed | Deadlines, ends and due times are compared as moments, not local text: the deadline is the target's moment minus its minutes, and the clock is read as a moment, so the hour Cairo repeats when its clock goes back (2026-10-29 23:00-23:59) no longer closes approval an hour early or leaves a passed deadline open. A local time in the repeated hour means its first occurrence (how the runtime reads it). A minute the clock skips going forward (2026-04-24 00:00-00:59) is refused as a time or an end. Tests in Cairo time, also under the UTC run: the skipped minute, a time just after the change, a time in the repeated hour read in the second hour (approve, expire, due, claim) |
| RV18-02 | accepted and fixed | `create` refuses a post's end that is not a real "YYYY-MM-DDTHH:MM" minute (seconds, text, 2026-02-30, a space). Test |
| RV18-03 | accepted and fixed | Posts take an `onExpired` callback, called once after the transaction is saved, by `expire` and by a late `approve` alike; the program sends each alert from it, and an alert that throws is logged without undoing the approval. Tests: a late approval before the tick is told once and the tick adds nothing; through the program, one alert per late approval and a failing alert logged |
| RV18-04 | accepted and fixed | The board shows an expired target the day its `expired` event was written (Cairo day), not by its planned day, so a post from yesterday expired at today's start stays on the board to be given a new time. Tests: that case, and a target expiring on the next day's tick shows that day only |

## Batch 19: APR-02

Fixes on branch `APR-02-telegram-bot`, not committed yet. For about a minute of the run (21:22) the working tree held the uncommitted CNT-10 work while it was committed on its own branch; none of the findings is about that work, and each was checked against the APR-02 code. Every fix has a test that fails on `332f6ac` and passes now (`test/approval-bot.test.ts`, "APR-02 review batch 19").

| Finding | Verdict | What was done |
|---|---|---|
| RV19-01 | accepted and fixed | grammY's `stop()` does not wait for the presses being handled (its own docs say so; its polling loop does). The bot keeps the promise of `bot.start()` and `stop()` waits for it, then for the sync still going; after the stop no sync is queued, so nothing touches the database once the program closes it. Test: a swap held while the bot stops, the stop ends only after it, and `offer()` after it sends nothing |
| RV19-02 | accepted and fixed | Taking buttons off counts as done only on success, or Telegram's 400 (the message is gone or has no buttons) and 403 (the chat blocked the bot). Any other refusal (429, 5xx) leaves the message open, is logged once, and is tried again at the next round, without stopping the round. Test: 429 kept and closed the next minute, 400 closed |
| RV19-03 | partly accepted | A photo that went out whose message then failed is not sent again with the message (kept in memory per post, revision and chat until the message is recorded). Not taken: a message Telegram accepted but whose answer was lost is sent again, since the bot cannot know it arrived and a post that never reaches the admin is worse than one sent twice; the copy's buttons carry the same revision, and once the post changes or is approved, a press on them is refused by the revision and target checks (RV19-05). Test: the photo once, the message on the second round |
| RV19-04 | accepted and fixed | The image is read before the send; a file that cannot be read (a folder, no permission) is logged once and the post goes without its photo, with the board note, so it no longer stops the round for the posts after it. A missing file stays as before. Test: an unreadable image, then a second post, both sent |
| RV19-05 | accepted and fixed | "Reject" and "back" change buttons only on an open message of this revision whose post still has a target waiting, and wait their turn with the sync so they never undo a sync that just took the buttons off; otherwise the admin is told the post is no longer waiting and the buttons are taken off. Test: a late "back" after the board approved the post |
| RV19-06 | accepted and fixed | A failure of grammY's last `getUpdates` on stopping is logged as a warning, and the stop goes on: the presses and the sync are waited for and the program closes the board and the database. Test: that call failing, the stop ends with the warning |

## Batch 20: CNT-10

Fixes on branch `CNT-10-day-posts`, not committed yet. Tenders schema step 4 gains the table `rendered_images`; the step has not run on any real database yet (CNT-10 is not merged), so it is changed rather than followed by a step 5. Each fix of RV20-01 to RV20-06 has a test that fails on `761ab4b` and passes now (`test/day-posts.test.ts`, "CNT-10 review batch 20").

| Finding | Verdict | What was done |
|---|---|---|
| RV20-01 | accepted and fixed | Prepare, swap and new image run one at a time, and a tender a swap has given is kept out of the candidates until it is in its post, since the engine saves the swap after the idea answers. Not kept across a restart: a swap the engine then refused (an old revision) leaves its tender out until the next start. Test: two swaps of two posts at once give two tenders |
| RV20-02 | accepted and fixed | The targets are checked against the clock again just before the day's transaction: a time whose approval closed while the images were made is dropped, a post left with none is not made, and the others are saved. `main` also runs the job `day-posts` every 15 minutes from 07:00 to 21:45, which does nothing once the day is done, so another failure (the browser) is tried again the same day; the failure is logged each time and alerted once a day. Test: the clock passing 09:30 during the first render keeps the 14:30 and 20:00 posts |
| RV20-03 | accepted and fixed | Each post image is saved in `rendered_images` with the tender record it was drawn from and the library image it shows. New image draws from that record, the one the captions came from, never the record of a later fetch; describe uses it too. Test: the stored record changed after the day was made, the new image still shows the old deposit |
| RV20-04 | accepted and fixed | `chooseSectorImage` leaves out the image the post shows (from `rendered_images`) while the sector has another, so a sector with three images, all in today's posts, still gives another one. Test: that case gives `general/2.jpg` |
| RV20-05 | partly accepted | Choosing an image no longer records its use (`chooseSectorImage`, `recordImageUse`; `pickSectorImage` does both, as before); the use and the `rendered_images` row are written once the PNG is made, so a failed render leaves the turn as it was, and the image shown is read from `rendered_images`, not the last use. Not taken: a use is written when the image is made, before the day's transaction or the engine saving a regenerate; if that save then fails (rare: an old revision), the image counts as used once more, which only shifts the turn and never shows a wrong image. Test: a failed regenerate records nothing, the next one takes the image never used |
| RV20-06 | accepted and fixed | A tender whose post cannot show its text is left out and the day's list is made again without it; since the mix is greedy, the posts already made stay first, and the next slot takes the best tender of a sector used least. Test: A1, B1 (cannot show), A2, B2 gives A1, B2, A2 |
| RV20-07 | accepted and fixed | Tests added: a restart (a new connection and no memory) makes nothing again; a post refused after the first was made saves none and leaves the day to do; each platform's own count and times; a time in the hour Cairo repeats (2026-10-29 23:30); the HTML sent to the renderer holds the stored tender's deposit, deadline and title |

## Batch 21: CNT-07

Fixes on branch `CNT-07-paid-teasers`, not committed yet. Each has a test that fails on `719c2b0` and passes now ("CNT-07 review batch 21" in `test/daily-fetch.test.ts`, `test/day-posts.test.ts` and `test/select.test.ts`).

| Finding | Verdict | What was done |
|---|---|---|
| RV21-01 | accepted and fixed | A paid fetch that fails, is refused or is stopped takes away every paid tender's `site_rank`, as the alert says: the day's teaser places take free tenders, never a paid tender of an older answer the site may no longer list. Test: a paid fetch that succeeds, then one the next day that fails or is refused, leaves no rank |
| RV21-02 | accepted and fixed | `fetchDone` (`src/tenders/site/daily-fetch.ts`): the day's fetch is done when the free one succeeded and, with teasers on, the paid one ended (`ok`, `failed` or `refused`, not `stopped`). The day's posts wait for it, so the 15-minute job never prepares the day while the paid fetch runs, and `dueAtStart` fetches again after a stop between the two. Tests: no paid fetch yet or a stopped one makes nothing, a failed or refused one makes the day, teasers off waits for none; a stop between the two leaves the day to fetch at start |
| RV21-03 | accepted and fixed | The day's posts share one mix of sectors: `selectTenders` takes `after`, the posts already chosen in order, whose sectors count as picked; the day posts give it the posts made so far, of either kind, and take the first candidate of the post's kind. Within one kind this picks as before (the greedy mix continued). Tests: free A and B, paid B then C in the site's order, gives the teaser C; the selection with `after` |

## Batch 22: CNT-08

Reviewed by the review agent, as the supervisor asked, while Codex's 5-hour limit was used up. Fixes on branch `CNT-08-archive-post`, not committed yet; their tests are in `test/archive-post.test.ts` and `test/config.test.ts`.

| Finding | Verdict | What was done |
|---|---|---|
| RV22-01 | accepted and fixed | A check after `ARCHIVE_UNTIL` on a day with no `archives` row (the program was stopped or asleep at the last check, or that check did not finish) writes `missing` and tells the admin once; the job runs every 30 minutes all day and the start checks too, so the next one after the window does it. Tests: "tells the admin once when the window passed with the day undecided", and the window test now expects `missing` at 15:01 with no request |
| RV22-02 | accepted (fixed by RV22-01) | A last check skipped because an earlier one was still running leaves the day undecided; the first check after the window now decides it and tells the admin. No extra time limit around the render: Playwright's own launch and page limits already bound it |
| RV22-03 | accepted and fixed | `templates/archive.html`: a sector name still too wide after the words are dropped (one long word) is cut letter by letter with "…", so one name never costs the day's post. Test: "fits a sector name of one word too long to cut at a word" (a 120-letter word renders) |
| RV22-04 | accepted and fixed | The image of a post that could not be saved is deleted, so a retry takes `archive.png` again and leaves no file no post shows. Tests: a refused `posts.create` saves neither the post nor the day row, keeps no image, and the next check posts; the long-name render test is named for what it proves (a PNG means the renderer found every name fitted) |
| RV22-05 | accepted and fixed | The last check's "no archive" reason says, if this happens every day, to check that the site serves `/api/social/archive` and `SITE_API_URL`. Test: "points at the endpoint and SITE_API_URL" |
| RV22-06 | accepted and fixed | `ARCHIVE_MIN_TENDERS` runs from 1 to 10000 (`src/config.ts`, `.env.example`), so a day with no tenders is never posted. Test: 0 is refused |

## Batch 23: CNT-09

Reviewed by the review agent, as the supervisor chose, while Codex's 5-hour limit was used up. Fixes on branch `CNT-09-ai-post-image`, not committed yet; their tests are in `test/day-posts.test.ts` and `test/generated-images.test.ts`.

| Finding | Verdict | What was done |
|---|---|---|
| RV23-01 | accepted and fixed | `src/tenders/day-posts.ts` keeps, by tender, a generated image whose post was not saved (the day's posts failed after it, or the post image could not be made from it); the tender's next post image uses it rather than ask the API again, and it is dropped once its post is saved, swapped in or regenerated. Kept in memory: the database alone cannot tell an image no post took from one a later "new image" replaced, which must not come back. A stop in between loses it, and the image is paid for again then. Test: "pays for no image twice when the day's posts fail after their images were made" |
| RV23-02 | accepted and fixed | "New image" opens the browser before it asks the API, so a browser that cannot start costs no image; a render that fails after the image keeps it for the next ask (RV23-01). With no API to ask, the library image is chosen first and no browser is opened when there is none to give. Test: "pays for no image twice when new image fails after it was made" |
| RV23-03 | accepted and fixed | The `off` note now reads "OpenAI مقفول (مفيش مفتاح أو الحد اليومي صفر)", true for both ways the API is off. A cap of 0 turning it off was already tested in `test/config.test.ts` |
| RV23-04 | partly accepted and fixed | A request that timed out now counts in the day's cap (a `generated_images` row with no file), as OpenAI may still have made and billed the image; `ImageApiError.timedOut` marks it. An error answer (a refusal, a bad key, a busy server) does not count: OpenAI bills no image for it, and every ask comes from the day's posts or an admin's button, with the 10-minute pause after each failure. A file that cannot be saved after a good answer stays uncounted: a full disk stops the program in other ways first. Test: "counts a request that timed out in the cap … but not a refused one" |
| RV23-05 | rejected | "New image" is the admin asking for another image: a library image, with the board's note on why, is what the card says it gives when the API cannot (CNT-09 criterion 3), and the admin can ask again once the API is back. With nothing to give, the engine's "مفيش صورة تانية للبوست" is the answer every idea gives; a reason there needs the engine's `regenerate` to return one, for little gain. The cap case is now tested (RV23-07) |
| RV23-06 | accepted and fixed | The prompt no longer quotes the Arabic: it says the title, category and sector are given in Arabic for their meaning only and none of their words are to be written in the image. Test: "never quotes the Arabic". Whether real images come out without text is checked on the first live day |
| RV23-07 | accepted and fixed | Tests added: a failure after images were made (prepare and "new image"), "new image" once the cap is reached (a library image, no API call, the board's note), a restart keeping the day's count, and a timeout counted in the cap. A cap of 0 was tested already (config) |

## Batch 24: APR-04

Reviewed by the review agent, as the supervisor chose, while Codex's 5-hour limit was used up. No finding lets a target reach a publisher while the switch is on. Fixes on branch `APR-04-kill-switch`, not committed yet; their tests are in `test/kill-switch.test.ts`.

| Finding | Verdict | What was done |
|---|---|---|
| RV24-01 | accepted and fixed | PUB-07 (the one-hour rule for late targets) now depends on APR-03 instead of PUB-01, and PUB-01 depends on PUB-07, so no publisher ever runs before the rule: a target the switch held for hours cannot go out late. The rule lives in the engine (`due`, `claim`, start), so it needs no publisher. ADR-027 is not rewritten; its "no publisher exists (phase 3)" stays true because of this order |
| RV24-02 | partly accepted and fixed | `beforeRetry` moves a target back to `approved` only when it has no platform ID; one with an ID stays `publishing`, the answer is still false, and PUB-06 settles it. The same check in `claim` is already PUB-06's criterion ("approved, no external ID, kill switch off"); nothing sets `external_id` before PUB-06, so `claim` is left to it. Test: "stops a target that already has a platform ID but leaves it publishing" |
| RV24-03 | rejected | `attempts` counts claims that really happened: the claim before the dropped retry did send a first attempt. The retry limit of PUB-06 is per run ("retry twice with a wait"), not read from `attempts`, so a held target loses no retry |
| RV24-04 | accepted and fixed | PUB-06 has a criterion: every publisher, PUB-01 to PUB-05, calls `beforeRetry` before each retry, with a test per publisher. ADR-027's "PUB-02 to PUB-05" is corrected on the card, not in the accepted ADR |
| RV24-05 | accepted and fixed | The confirm text says approved posts less than an hour late go out at once and those more than an hour late go back to the board for a new time |
| RV24-06 | accepted and fixed | PUB-04 and PUB-05 have a criterion: right before the step that publishes, the browser publisher asks `beforeRetry`; with the switch on, nothing is sent and the target is back to `approved`. The name stays; its comment and `docs/architecture/overview.md` say it is also asked there |
| RV24-07 | accepted and fixed | `.env.example` says a change there takes effect only at restart, and the board's switch stops at once. A blank value is `off` like every other setting's default; a wrong one already fails the start |
| RV24-08 | accepted and fixed | Tests: with the switch on, `beforeRetry` on an `approved`, `published` or `unknown` target answers false, moves nothing and records no event |
| RV24-09 | accepted and fixed | `setKillSwitch` writes nothing when the board's switch already is what was asked, so "since HH:MM" stays the time it was turned on. Tests: "keeps the time it was turned on", and turning off a switch never on writes nothing. The page has no auto refresh, as every board page; every press answers with the current bar |

## Batch 25: ENV-04

Fixes on branch `ENV-04-daily-backup`, not committed yet; their tests are in `test/backup.test.ts` and `test/config.test.ts`.

| Finding | Verdict | What was done |
|---|---|---|
| RV25-01 | accepted and fixed | `isInside` in `src/config.ts` takes only `..` itself or `..` followed by a separator as the parent, so a folder named `..backups` (or a `DATA_DIR` named `..data`) inside the project is refused like any other folder outside `data/`. Test: "refuses a folder in the project outside data/" with both names, and `../tendershare-backups` still allowed |
| RV25-02 | accepted and fixed | README step 1: a program started by hand is stopped with `Ctrl+C`; the check lists every `node` whose command line has `main.ts` (`npm start` shows as `node src/main.ts`, with no project name) and asks `/health`, which must not answer; both again after 5 minutes |
| RV25-03 | accepted and fixed | Pruning counts and deletes only the program's copies: a copy's name and the `backup_copy` mark inside, read with a read-only connection; a file that is not a database, has no mark, or cannot be read is left alone. Test: "never deletes a file named like a copy that is not the program's" |
| RV25-04 | accepted and fixed | Every check deletes the `.part` files of the program's copy names (one check runs at a time, so none is being written then). Test: "deletes the part a stopped copy left on an earlier day" |
| RV25-05 | accepted and fixed | Pruning runs at every check, also once today's copy exists, and never throws: a file it cannot delete is returned in `notDeleted`, logged as a warning that it is tried again within the hour, and the copy is not reported as failed. Test: "tries again at the next check an old copy it could not delete" (an open connection locks the old copy on Windows, where the checks run) |
| RV25-06 | accepted and fixed | README step 5 names targets the copy shows as `approved` or `publishing`, as ADR-014 does: one not on the platform did not go out and is rejected or given a new time |

## Batch 26: ENV-06

Fixes on branch `ENV-06-restore-page`, not committed yet; the rules they add are ADR-029.

| Finding | Verdict | What was done |
|---|---|---|
| RV26-01 | accepted and fixed | Three parts. The engine refuses to make a post or swap an item while the database is a restored copy; the day's posts and the archive check wait quietly and run after "done" (the day-posts job every 15 minutes, the archive check in its window). The restore page lists every target the copy shows not settled (`prepared`, `approved`, `publishing`, `failed`, `unknown`), and each can be recorded as published. A new record is refused when a listed post has the same item on the same platform. Tests in `test/restore.test.ts` ("lists a copy's post still waiting for approval…", "makes no post and swaps no item while restoring…"), `test/day-posts.test.ts` and `test/archive-post.test.ts` |
| RV26-02 | accepted and fixed | `recordNotPublished` refuses a publishing target with a platform ID ("it went out: record it as published"), and the page shows "ماتنشرش" only for one with no ID. Tests: "keeps a publishing target the platform answered with an ID…" and "offers \"not published\" only…" |
| RV26-03 | accepted and fixed | The idea gives the restore page its item kinds (`src/tenders/restore-items.ts`): tenders and the archive day. A recorded archive day counts as done for the archive check, so the day's archive is not made again. Tests: the board test records an archive day; "takes a day's archive recorded on the restore page as done…" |
| RV26-04 | accepted and fixed | Each item kind reads its IDs: a tender is a whole number above 0, with Arabic and Persian digits read as ASCII; an archive day is a real YYYY-MM-DD date. Anything else is refused, naming the text. Tests: "reads a tender ID or an archive day…" and the board refusals |
| RV26-05 | accepted and fixed | A trigger that refuses every event makes `recordRestored`, `recordPublished` and `recordNotPublished` fail after their first writes; the counts of posts, items, targets and events and both targets' states are unchanged. Test: "leaves nothing behind when a record fails part way" |

## Batch 27: ENV-06, re-review of batch 26

Fixes on branch `ENV-06-restore-page`, not committed yet; tests in `test/restore.test.ts` ("ENV-06 review batch 27").

| Finding | Verdict | What was done |
|---|---|---|
| RV27-01 | accepted and fixed | `expire()` closes nothing while the database is a restored copy, so a copy's target past its approval stays prepared and listed until the admin settles it; the first run after "done" closes it. And approval is refused for an item a post recorded on the restore page already put on that platform, so a copy's target expired in the copy, revived with a new time after the restore, cannot repeat it. Tests: "closes nothing by itself while restoring…" and "never approves again an item recorded as published on that platform…" |
| RV27-02 | accepted and fixed | The swap asks `posts.noNewWhileRestoring()` before calling the idea, so no pick starts on a copy (and after "done" nothing can be recorded, so no record can land during a pick). `replaceContent` also refuses new items recorded on one of the post's open platforms. Test: "refuses a swap on a copy before the idea picks…" |
| RV27-03 | accepted and fixed | `tenderId` takes any whole number above 0 that is a safe integer, as the API contract's `Number.isInteger(value) && value > 0` does for the numbers it can carry; the 10-digit limit is gone. Test: `12345678901` is read, `9007199254740993` is refused |

## Batch 28: PUB-07

Fixes on branch `PUB-07-missed-posts`, not committed yet; tests in `test/missed.test.ts` ("PUB-07 review batch 28" and the kill switch block) and `test/restore.test.ts` ("ENV-06 review batch 27").

| Finding | Verdict | What was done |
|---|---|---|
| RV28-01 | supervisor decision: accepted and fixed (ADR-031) | Checked: `list()` shows an expired target only on the day it expired, so a target the kill switch held and closed on one day was gone the next. The supervisor chose to keep it: a missed target (`isMissed`: expired with the missed note) is listed whatever day it closed, until it gets a new time or is taken off; its card in "فشل" has a "شيله" button, the post's reject, which now takes missed targets too and clears the note. Tests: "a missed post stays on the board the days after…" and "a post expired for its approval still shows only the day it expired…" |
| RV28-02 | accepted and fixed | Two rules of ADR-030 had no test of their own. Added: a target held past the hour is closed and the admin told while the switch is still on; and on a restored copy, a target past the hour stays approved while restoring, is refused by `due` and `claim` after "done" before the minute job, then closed once. The restore fixture's comment now says when its post is missed |
| RV28-03 | accepted and fixed | Checked: `setPlatforms` put an expired platform back as `prepared` with a new time but kept its `last_error`. It now clears it. Test: "a missed platform put back on the post with a new time loses the missed note" (fails without the fix) |

## Batch 29: PUB-01

Fixes on branch `PUB-01-telegram-channel`, not committed yet; tests in `test/publish.test.ts` and `test/config.test.ts` (the RV29 tests fail without the fixes).

| Finding | Verdict | What was done |
|---|---|---|
| RV29-01 | accepted and fixed | Checked: a `settle` that throws (the database busy past its 5 seconds) left the target `publishing` with the answer lost and only the scheduler's log line. The run now keeps the answer in memory, tells the admin what the platform answered (with the link) and that it was not saved, and saves it again at each next run; the target is never sent again for it. After a restart such a target is found in `publishing` (PUB-06). Test: "keeps an answer the database could not take…" |
| RV29-02 | accepted and fixed | Checked: `settle` logged the event at the post's current revision, so a new time on another platform while Telegram answered tied `published` to a revision never sent. It now uses the target's `approved_revision` (kept while `publishing`). Test: "logs the answer at the revision that was sent…" |
| RV29-03 | accepted and fixed | Checked: the `TELEGRAM_CHANNEL` error echoed the value, and `main` logs it, so a token pasted there would reach the log. The error now gives only the value's length. Test: the token set as the channel is not in the error |
| RV29-04 | accepted and fixed | Checked: approval closes 30 minutes before the time (APR-03), so "a few minutes ahead" cannot be approved. README and the card's how-to-test now say a time more than 30 minutes ahead |
| RV29-05 | accepted and fixed | The 4096-character text limit had no test. Added: 4096 is sent, 4097 is refused as nothing published with no call |

## Batch 30: PUB-06

Fixes on branch `PUB-06-retries`, not committed yet; tests in `test/retries.test.ts` ("PUB-06 review batch 30", and the board test's stale revision) and `test/program.test.ts` ("PUB-06 review batch 30 in the program"). All but RV30-07's fail without the fixes.

| Finding | Verdict | What was done |
|---|---|---|
| RV30-01 | accepted and fixed | Checked: `interrupted()` ran before the board listened, so a second program on the same database (a manual `npm start` beside the logon task) turned the first one's live send `unknown` before failing on the port, and the first one's answer could then not be saved. It now runs right after the board listens: the port is taken, so a second program stops before it touches a target. A lock for two programs on different ports is not added: the port is the one the board and the task use. Test: "a second program on the same database stops at its port…" |
| RV30-02 | accepted and fixed | Checked: a retry did not check the post's end or the missed hour. `posts.retry` now answers `late` for either, and the run marks the target `failed` with its last reason and an alert saying its time ran out. Tests: past the hour, and an archive post past the end of its day |
| RV30-03 | accepted and fixed | Checked: `stop()` waited for every job before cutting off the retries, so a slow job (the day's posts) let a waiting retry run out and send. The scheduler and the publishing now stop at once. Test: "the stop cuts off a waiting retry at once, even while another job is still running" |
| RV30-04 | accepted and fixed | Checked: a retry dropped after another platform's new time (a new revision) went back to `approved` at the old revision, which `due` never takes and the board cannot approve again. It now goes back to `prepared` (approval cleared) when the revisions differ, with that in its event |
| RV30-05 | accepted and fixed | Checked: a database error in `retry` or `dropRetry` ended the send with a log line and left the target `publishing`. It is now saved `failed` with the last reason (nothing went out), through the same save that keeps an answer the database could not take (RV29-01), and the admin is told the next attempt was not made. Tests for both paths |
| RV30-06 | accepted and fixed | `posts.dropRetry` is now one transaction. Test: an event that cannot be saved leaves the target `publishing` |
| RV30-07 | accepted and fixed | Tests added: on a restored copy, targets left `publishing` (with and without a link) are left for the restore page; `/published` with a stale revision is refused and changes nothing |

## Batch 31: PUB-02

Fixes on branch `PUB-02-facebook-page`, not committed yet. The tests are in `test/facebook.test.ts` ("PUB-02 review batch 31") and in `test/config.test.ts` (the Graph API version test). Each fails without its fix.

| Finding | Verdict | What was done |
|---|---|---|
| RV31-01 | accepted and fixed | Checked: `response.text()` ran in the same `try` as the request. A body cut off with a never-sent code (`EHOSTUNREACH`, say) was therefore `NothingPublished` and retried, after Meta had already answered. Reading the body now has its own `try`, and any failure there may have gone out (unknown). Test: a 200 and a 400 whose body is cut off are unknown, and the target is sent once |
| RV31-02 | accepted and fixed | Checked: the error for `FACEBOOK_GRAPH_VERSION` repeated its value, and `main` logs the settings errors. It now gives only the length. Test: a token pasted there is not in the error |
| RV31-03 | accepted and fixed | The README kept the app in development mode, where Meta shows the app's posts only to people with a role on it. It now says to set a privacy policy URL and switch the app to Live. The test post is also checked logged out, from a private window. The same gap was in the steps given to the supervisor in the chat; they were told |
| RV31-04 | accepted and fixed | Checked: Meta's answer was cut to 200 characters before the token was hidden, so a token across the cut left a part of itself in the message. The whole answer is now hidden as soon as it is read, before anything is cut. Test: a token across the cut, on a 200 and a 500 |

## Batch 32: PUB-03

Fixes on branch `PUB-03-instagram`, not committed yet. The tests are in `test/instagram.test.ts` ("PUB-03 review batch 32"). Each fails without its fix.

| Finding | Verdict | What was done |
|---|---|---|
| RV32-01 | accepted and fixed | Checked: the kill switch was checked only when the target was claimed, and the Instagram steps then take up to about 17 seconds before `media_publish`. A switch turned on in that time did not stop the post (APR-04). ADR-027's check right before the publishing step now has its way in: the engine gives every publisher `StillGo` (`posts.beforeRetry`). Instagram asks it right before `media_publish`; when it says no, the target is back to `approved` and the publisher throws `KillSwitchOn`, which the engine neither alerts nor counts as a failure. A database error in the check is `NothingPublished`. PUB-04 and PUB-05 use the same way in. Tests: the switch turned on during the status wait stops the post, which goes out once the switch is off; a failing check sends nothing |
| RV32-02 | accepted and fixed | Checked: the token was hidden only in the raw text. Meta's error message is parsed from JSON, so a token written with escapes (`\u0045`) came back whole. The parsed message is now hidden again. Test: an escaped token in the error |
| RV32-03 | accepted and fixed | The README asked for `instagram_business_account` with the page token; Meta's Page reference asks for a user token. It now uses the long-lived user token from step 3 |
| RV32-04 | accepted and fixed | The README now adds `ads_read` and `ads_management` when the admin's role on the page comes through a Business Manager, as Meta's content publishing guide says. ADR-035 is accepted and is not rewritten; the README holds the steps |

## Batch 33: EXT-03 part 1 (post links)

A small batch: the TenderShare part of EXT-03 only. Fixes on branch `EXT-03-click-tracking`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV33-01 | supervisor decision | True, but older than EXT-03: no caption is checked against a platform's limit before approval, only by the publishers at publish time (Telegram 1024 with a photo, 4096 as text; Instagram 2200), where it is refused with nothing sent and an alert. EXT-03 adds up to 12 characters a link. The risk is small, since the title must fit the post's image. The supervisor chose, on 2026-11-28, a card of its own: FIX-01 checks the length when posts are made, on a swap and on a caption edit. No change here |
| RV33-02 | accepted and fixed | The code is right and the ADR's line is wrong: a new image keeps the post's captions on purpose, since the admin may have edited them (`test/day-posts.test.ts` already checks that the captions stay). So only new and swapped posts get the new links. ADR-036 is accepted and not rewritten; the correction is on the EXT-03 card (as with RV24-04) |

## Batch 34: EXT-03 part 2 (the old site)

The code is in the old site (`I:\wamp64\www\Laravel6`, branch `002-gcs-tender-sync`). Fixes there, not committed yet. The
tests are in its `tests/Feature/SocialClicksTest.php`. Each fails without its fix.

| Finding | Verdict | What was done |
|---|---|---|
| RV34-01 | accepted and fixed | True: `Log::warning` in the `catch` could throw too (a full disk, a file it cannot write), and the visitor would get an error, not the tender. The log call has its own guard now. Test: the insert and the log both fail, and the click still reaches the tender with its `utm_source` |
| RV34-02 | accepted and fixed | True: no User-Agent depended on `crawler`, `spider` or `preview` alone. Added `ExampleCrawler/1.0`, `Example-SPIDER 2.0` and `LinkPreview/3.1` (mixed case) to the bot test; it fails with those words taken out of the rule |

## Batch 35: EXT-03 part 3 (the new system)

The code is in the new site (`F:\Biztech\Projects\Tender\TenderEgypt`, `main`), reviewed as its working tree before
any commit there. No findings. One limit of the review: Git refused to read the old site's history for the reviewer
(`dubious ownership`), so it compared the rules with the old site's current `HomeController.php`, which already holds
the batch 34 fixes. That is the version the new site must match, so the comparison holds.

| Finding | Verdict | What was done |
|---|---|---|
| (none) | no findings | Nothing to fix |

## Batch 36: PUB-04 part 1 (the daily limit)

No bug found; both findings are about a missing test and a stale line. Fixes on branch `PUB-04-linkedin-page`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV36-01 | accepted and fixed | True: the claim tests lowered the setting, and the restore test only refused a new approval. Added "holds back one approved before a post recorded on the restore page filled the day": approved with a limit of 1, then a LinkedIn post of that day recorded on the restore page; at its time `claim` holds it back with `LIMIT_NOTE` and the admin is told once. It fails with the claim's check taken out |
| RV36-02 | accepted and fixed | True: `docs/requirements.md` (PUB-04) and the card's criterion still said 1 to start. Both now say 2, the day's post and the archive post, naming ADR-039 |

## Batch 37: PUB-04 part 2 (the LinkedIn publisher)

All four are true. Each fix has a test that failed before it. Fixes on branch `PUB-04-linkedin-page`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV37-01 | accepted and fixed | True: after the kill switch said go, the Post click could wait up to 30 seconds for the button and then land after the switch went on. Post is now checked ready right before the kill switch, with no pause between, and the click waits at most `POST_CLICK_MS` (1 second). A click Playwright gave up on (`TimeoutError`) never landed, so it is `NothingPublished`. Any other click error stays `MayHavePublished`. Test: the stand-in page covers Post for 2.5 seconds once the caption is in, and nothing is posted. It fails with the old 30-second wait |
| RV37-02 | accepted and fixed | True: the link was the page's first `/feed/update/urn:li:` link, which an older post could be. It is now the link named "View post" (`LINKEDIN_UI.viewPost`) with that address. Test: an older post's link above everything, and the notice's link is the one given back |
| RV37-03 | accepted and fixed | True: `newPage()` ran outside the steps before Post, so a failure there became `unknown`. It is now `NothingPublished`. Test: a context with no page whose `newPage` rejects |
| RV37-04 | accepted and fixed | True: when the answer could not be saved, that alert left out the screenshot. Both alerts now end with the same line (`pictureOf`). Test: `settle` throws, and the one alert names the screenshot |

## Batch 38: PUB-05 (the WhatsApp channel publisher)

All five are true. Each fix has a test that failed before it, or a test checked by breaking the fix. Fixes on branch `PUB-05-whatsapp-channel`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV38-01 | accepted and fixed | True: the update was the n-th one that started like the caption, so an older one that loaded meanwhile could be taken for it. While checking this, Claude found that the match by the first line could never work on real captions. They start with an emoji, which WhatsApp shows as an image, so the publisher would have waited on every real post and called it `unknown`. Now the update is the channel's newest one (`#main [data-id]`), with an id it did not have before Send, that reads like the caption without emoji and spaces. The publisher waits for that update's delivered icon. Tests: the stand-in shows emoji as images and adds the update a moment after the preview closes; an older delivered update with the same caption loads above it, and the post stays `unknown`. Breaking either rule fails a test. Checked read only on the real channel: the test update is found by its id and caption, and is delivered |
| RV38-02 | accepted and fixed | True for WhatsApp and LinkedIn alike: the click after the kill switch could still wait up to a second for the button. The shared `publishClick` (`browser.ts`) first waits until the button can be clicked at once (a Playwright `trial` click), then asks the kill switch, then clicks. Test for each: Send or Post is covered for 1.5 seconds, and the kill switch is asked only after the cover went. It fails with the old order |
| RV38-03 | accepted and fixed | True: Playwright's click timeout also counts its wait after the click landed. After the kill switch said go, any click error is now `MayHavePublished`. A button that is not clickable shows up in the trial before the kill switch, which sent nothing. Test: the stand-in's Send handler runs for 1.5 seconds, the click times out after landing, and the post is `unknown`. It fails with the old `TimeoutError` rule |
| RV38-04 | accepted and fixed | True: the message box was looked for once, right after the header. It is now waited for up to `waits.step`, and only then is the account not an admin. Test: the box shows half a second after the header |
| RV38-05 | accepted and fixed | True: the readback, the photo check and a kill switch that cannot be read had no test. Added three tests: each publishes nothing, leaves a screenshot and sends nothing |

## Batch 39: re-review of the batch 38 fixes

Both are true. Each fix has a test that failed before it. Fixes on branch `PUB-05-whatsapp-channel`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV39-01 | accepted and fixed | True for both publishers: the trial click does not keep the button ready, so the real click could still wait up to a second after the kill switch. After the kill switch nothing waits now. `publishClick` reads the button's point during the trial. Then, right after the switch, it checks that the button is the top element at that point and not disabled (`elementFromPoint`, one evaluate) and clicks there with the mouse. A button covered or disabled at that moment is not clicked, and the post is `NothingPublished`. An error from the mouse click is `MayHavePublished`. Tests (`test/browser.test.ts`): after the kill switch only the mouse click is done, never a Playwright click that could wait; a covered button gets no click; a failing mouse click is `unknown`. They fail with the old click. Checked read only on the real WhatsApp Send and LinkedIn Post: both pass the check, and both were discarded unsent. The batch 38 RV38-03 test now shows a slow Send handler waited out and the update confirmed |
| RV39-02 | accepted and fixed | True: the updates seen before Send were read before the image and the caption. An update with the same caption that arrived meanwhile could be taken for the new one. They are now read again once Send is ready, right before the kill switch (`ready` in `publishClick`). Test: a delivered update with the same caption arrives while the caption is typed, the new one stays pending, and the post is `unknown`. It fails without the second read |

## Batch 40: FIX-01, caption limits checked before approval

All three are true. Each fix has a test that failed before it. Fixes on branch `FIX-01-caption-limits`, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV40-01 | accepted and fixed | True: a target sent again with `setTime` (from `failed`, `expired` or `unknown`) went back to `prepared` with no caption check. A swap checks only the open targets, so it can give a failed one a long caption. Approval did not check either, so a caption saved before FIX-01 could be approved. Now `setTime` checks the caption of a target it sends again, and approval checks every caption waiting for it and refuses the whole approval, as for the daily limit. Tests (`test/caption-limits.test.ts`): approval refused with an over-limit caption saved before; a failed target given a long caption by a swap is not sent again |
| RV40-02 | accepted and fixed | True: the swap checked every target's platform, including one taken off (`rejected`), so a tender that fits the platforms left was passed over. It now checks the open targets only (`prepared`, `approved`). A target that is not open is checked when it is sent again (RV40-01). Test: Telegram taken off, then a swap takes a tender whose Telegram caption is over 1024 |
| RV40-03 | accepted and fixed | True: no test covered a digest cut below 3 tenders. Added one: 3 tenders whose digest is over 4096 give no digest, and the day's posts are saved. The log now says why there is no digest (`No 09:00 digest: 3 tenders' caption is over Telegram's limit of 4096`), not that a tender was left out of a digest that was not made |

## Batch 41: FIX-02, LinkedIn's preview bot let through

True. The fix is tests only, and it was checked against a wrong check. Fixes in the old site's working tree and the new system's FE-41 plan, not committed yet.

| Finding | Verdict | What was done |
|---|---|---|
| RV41-01 | accepted and fixed | True: the refusal cases were refused by `Java/` and `python-requests`, both listed before `Apache-HttpClient`, so a check that stopped at the allowed Apache-HttpClient would still pass them. Added to `BlockAutomatedClientsTest`: `Apache-HttpClient/4.5.13` alone, and LinkedIn's agent with `python-requests` (listed before), `okhttp/4.12.0` (listed after) and `PostmanRuntime/7.39.0` (listed last). With the check changed to stop when `allowed()` matches, the after and last cases fail; with the real check, all 42 guard and click tests pass. FE-41's unit tests in `docs/plans/port-from-laravel6-fe-changes-2.md` list the same cases and say the check goes on through the list |

## Batch 42: FIX-03, the SRC-01 paid-order test of the old site

No findings. The reviewer confirmed the test still needs the tender with no deposit last, that the paid answer sends no deposit, and that it matches the new system's SRC-02 test. Nothing to fix.

## Batch 43: FIX-05, a site answer that is not JSON says what came instead

All four true. Fixed in the working tree, not committed yet; `node tools/checks/run-checks.mjs` passes.

| Finding | Verdict | What was done |
|---|---|---|
| RV43-01 | accepted and fixed | True: only the answer's text hid the secret; the content type went in as it came. `notJson()` in `src/tenders/site/client.ts` now hides the secret in both, as `[the secret]` like the callers do. Test: a content type that repeats the secret (`test/site-client.test.ts`) |
| RV43-02 | accepted and fixed | True: the card says the URL's query is not logged, and an error page that repeats the request kept it. Any `scheme://…` in the shown text becomes `[a link]`. Test: an archive error page that repeats its URL |
| RV43-03 | accepted and fixed | True: `</script >` and a script or style the answer cuts short kept their content. The pattern now ends at a closing tag with spaces or at the end of the answer. Tests: both cases for script and style |
| RV43-04 | accepted and fixed | True: the tests read only `err.message`, and the daily fetch's test accepted the old message. `test/daily-fetch.test.ts` now checks the details, without the secret or the query, in the alert and the fetch record (the program writes every alert to its log, `src/program.ts`); `test/archive-post.test.ts` checks them in the alert and the log |

## Batch 44: APR-05, the approval board redesigned

All five true. Fixed in the working tree, not committed yet; `node tools/checks/run-checks.mjs` passes.

| Finding | Verdict | What was done |
|---|---|---|
| RV44-01 | accepted and fixed | True: the old board offered a new image and another item on an approved post too. "عدّل أو ارفض" of an approved post has both again (`approvedItem` in `src/engine/board/page.ts`). Test: an approved post regenerated from the board goes back to waiting |
| RV44-02 | accepted and fixed | True: a post due at 23:50 and published at 00:10 left the board on success. `list()` and the new `publishedToday()` in `src/engine/posts/posts.ts` go by the `published` or `marked published` event of today; a post recorded on the restore page went out earlier, so it is not counted. Tests: the midnight case and the restore case (`test/posts.test.ts`); the board tests record a real publish event (`publishedAt` in `test/fixtures/posts.ts`) |
| RV44-03 | accepted and fixed | True: an approved post up to an hour late still goes out (PUB-07), and the bar skipped it. "البوست الجاي" now starts an hour back, and a late one says "متأخر وبيتنشر دلوقتي", or "متأخر لحد ما النشر يرجع" while the kill switch is on. Test: a post five minutes late, with and without the switch, and gone after an hour |
| RV44-04 | accepted and fixed | True: the time left was fixed when the page was made. The closing line carries its moment (`data-closes`), and a script counts down every 30 seconds and marks the post under an hour, touching only that line and the post's frame, so a form being filled stays. It uses the server's own `duration`. Test: the markup, the script, and its `duration` run from the page; checked in Chromium with a fake clock: "فاضل ساعة ودقيقة" became "فاضل 58 دقيقة" and urgent with no reload, no page error |
| RV44-05 | accepted and fixed | True: a failed paid fetch after a good free one showed as success. `lastFetchNote` now says "N مجانية، والمدفوع فشل/اترفض/اتوقف" as a problem, its reason on hover. Test in `test/daily-fetch.test.ts` |

## Batch 45: APR-06, the history page

The run warned that the working tree changed: the supervisor asked for the commit while it ran, so `8492200` moved HEAD; `git diff --stat HEAD` was empty, no file was edited, and the report reads the committed code. Fixes in the working tree, not committed yet; `node tools/checks/run-checks.mjs` passes.

| Finding | Verdict | What was done |
|---|---|---|
| RV45-01 | accepted and fixed | True: a failed target given a new time goes back to `prepared` with a `time changed` event, and the summary kept the old approval. `decision()` in `src/engine/board/history.ts` now says "مستني الموافقة" while any target waits, and a target sent again or a platform added clears the approval before it, so a new approval that closes says "ماحدش وافق". Test: approve, fail, new time, then the approval closes |
| RV45-02 | accepted and fixed | True: a swap replaces `post_items`, so the tender swapped out was not found. `history()` also matches the items an `item swapped` event records in `from` (`json_each`, every value bound). Test: the search finds the post by the tender before and after the swap, by kind and by any kind |
| RV45-03 | accepted in part | True that a retry's reason was only in the log: `posts.retry()` and `dropRetry()` now take why the attempt before failed and keep it in the `retrying` or `retry dropped` event (the publisher passes it), and the record says "محاولة رقم 2 على تليجرام (اللي قبلها فشلت: …)". The line for the first attempt's start stays hidden: its outcome (published, failed or unknown) comes in the same minute, and an attempt cut by a stop is recorded `unknown` at start. Tests: the record line (`test/history.test.ts`), the events with their error (`test/retries.test.ts`) |
| RV45-04 | accepted and fixed | True: under 900px every row was a block, the closed records too. `#history tr[hidden] { display: none; }` comes after that rule. Test: the rule's order; checked in Chromium at 760px: closed, opened, closed again |
| RV45-05 | accepted and fixed | True, a missing test only: `javascript:` links are not made links, and a link with `&` and quotes is escaped inside `href`, on the platform and in the record (`test/history.test.ts`) |

## Batch 46: APR-06, the batch 45 fixes

A re-review of only the batch 45 fixes (RV45-01 to 05). Codex found nothing to change and read each fix as sound. Nothing to triage.

## Batch 47: FIX-06, a program test wrote into the real log

| Finding | Verdict | What was done |
|---|---|---|
| RV47-01 | accepted and fixed | True: to show the repository's log was untouched, the test read every real log file, which is runtime data (docs/testing.md §3) and ties the test to its state. The check is gone: main's fallback is the `data/logs` of the root it runs from, and the test proves the reason lands in the temporary root's, so nothing in the repository's `data/` is written or read. Test: `npx vitest run test/program.test.ts -t ENV-05` |

## Batch 48: APR-07, a switch per platform

| Finding | Verdict | What was done |
|---|---|---|
| RV48-01 | accepted and fixed | True: `publishClick` asked the switches, then awaited the page's hit test, then clicked; a switch turned off during that wait was not seen. The hit test now comes first, then the switches, then the mouse click with nothing awaited in between; the messages say "before the click". Tests: the order `trial, hit test, kill switch, mouse click`, a switch turned off during the hit test clicks nothing (`test/browser.test.ts`), and a browser publisher in a publishing run leaves the target `approved` with a `platform off` event (`test/platform-switches.test.ts`) |
| RV48-02 | accepted and fixed | True: the day posts read the switches once, before the images were made. They are read again before saving: a platform switched off meanwhile is taken out of the targets and captions, a post left with no platform is not made, and no digest is made if Telegram was switched off. The log names it with the platforms left out, not as a time that passed. Test: platforms switched off during the render (`test/day-posts.test.ts`, RV48-02) |
| RV48-03 | accepted and fixed | True: every archive platform switched off during the fetch or the render reached `posts.create` with no target, was refused and counted as a failure, and at the last check of the window decided the day as `missing`. Now `save` returns nothing then, the image is removed, and the check answers `off` with the day undecided. Test: switched off during the render at the last check, then posted once a platform is on (`test/archive-post.test.ts`) |
| RV48-04 | accepted and fixed | True, missing tests only: a publishing run with fake publishers sends nothing to a platform switched off and sends it once on; a retry waiting is dropped with `platform off` and nobody is told (`test/platform-switches.test.ts`); the day has fewer posts when the platforms with the most are off, and the paid teaser keeps its place with LinkedIn and WhatsApp off (`test/day-posts.test.ts`) |

## Batch 49: APR-07, the batch 48 fixes

A re-review of only the batch 48 fixes (RV48-01 to 04). Codex read RV48-01 to 03 as sound.

| Finding | Verdict | What was done |
|---|---|---|
| RV49-01 | accepted and fixed | True, a missing test only: the retry test switched the platform off inside the first attempt, before the wait, so it would pass even if the check moved before the wait. A new test lets the first attempt fail with the platform on, switches it off while the 200 ms wait runs, and shows no second attempt, the target `approved`, a `platform off` event and no alert (`test/platform-switches.test.ts`, RV49-01). The code already checks after the wait (`posts.retry`) |

## Batch 50: APR-07, a fresh full review of the final state

The supervisor asked for another review; with 30% of Codex's weekly limit left, the supervisor chose the kit's read-only review agent.

| Finding | Verdict | What was done |
|---|---|---|
| RV50-01 | supervisor decision, then fixed | True: Instagram uploads its image as an unpublished photo of the Facebook page before it asks any switch, so it still reaches Facebook when Facebook is off. The supervisor chose Instagram goes out as usual: the upload publishes nothing on Facebook (ADR-047). Test: Instagram published with Facebook off, and nothing sent with Instagram off (`test/instagram.test.ts`, APR-07) |
| RV50-02 | supervisor decision, then fixed | True: with every platform off when the day was made, it was marked done with no posts, and turning one on later made nothing. The supervisor chose that the day waits (ADR-047): it is not made nor marked while no platform of the day is on, checked before the images and again before saving, and the job's next run makes it for the times still open; said once a day. Tests: all off, then Telegram on at 12:00 makes the 14:30 and 20:00 posts; all off during the render (`test/day-posts.test.ts`) |
| RV50-03 | accepted and fixed | True: the alert for an approved target missed by more than an hour named only a stopped machine or the kill switch. It now also says "or the platform was switched off on the board" (`src/program.ts` `expiredText`, and its tests) |
| RV50-04 | accepted in part | True that a second click from a page not refreshed logged a change that did not happen: it is logged only when the switch changes. Not done: a row in `events` for the history page. The card and ADR-046 ask for the log, and the history page shows posts, not settings. Test: `test/platform-switches.test.ts` |
| RV50-05 | accepted and fixed | True: with every archive platform off, each check answered `off` without a word. It now logs once a day that the archive post waits. Test: two checks, one log line (`test/archive-post.test.ts`) |
| RV50-06 | accepted and fixed | True, a missing test: `startProgram` turns its publishers into the board's `setUp`. A program test with only a Telegram publisher shows Telegram's switch and "مش متظبطة" for the other four (`test/program.test.ts`, APR-07) |

## Batch 51: APR-07, the batch 50 fixes

A re-review of only the batch 50 fixes and ADR-047, by the kit's read-only review agent.

| Finding | Verdict | What was done |
|---|---|---|
| RV51-01 | accepted and fixed | True: with every archive platform still off after `ARCHIVE_UNTIL`, the check kept answering `off` (its line saying a later check would make it), and a platform turned on after the window gave up with the wrong reason and an alert. Now, past the window and still off, the day is decided `missing` with the reason "every archive platform was switched off on the board until HH:MM", logged, with no alert: the admin chose it. Test: `test/archive-post.test.ts` (RV51-01) |
| RV51-02 | rejected | A platform with no publisher still getting targets is not a switch matter: the day's posts follow `POSTS_PER_DAY_<PLATFORM>`, as before APR-07, and a platform not used is set to 0 there. On the admin's machine all five publishers are set up, so every platform has its switch on the board |
| RV51-03 | accepted in part | True: the digest-only branch of `anyOn` had no test. Added: with `POSTS_PER_DAY_TELEGRAM` 0 and the digest on, the day waits while Telegram is off and makes the digest once it is on (`test/day-posts.test.ts`, RV51-03). Not added: a second day's log line, a plain day comparison (`offDay !== day`) |

## Batch 52: FIX-07, the board as its approved mockup

Codex's weekly limit was at 7%, so the supervisor chose the kit's read-only review agent for batches 52 to 54.

| Finding | Verdict | What was done |
|---|---|---|
| RV52-01 | accepted and fixed | True: the history page's image window left out the caption of a rejected platform, so a rejected post opened with no caption on the page where it is read again. `image()` takes `allCaptions`; the history page shows the captions of all the post's platforms, the board still only those not rejected (`src/engine/board/page.ts`, `history.ts`). Test: `test/history.test.ts` (RV52-01) |
| RV52-02 | accepted in part | The 14-day cap is meant: the day's posts are for today and the next days, and a post with no end is the archive or the digest of one day. Written in the FIX-07 criterion. Not done: hiding times past the post's end on its last day; one time list serves every day, and the board refuses such a time when sent, in Arabic, as it refuses any time past the end |
| RV52-03 | accepted and fixed | In part wrong: APR-03 in `docs/requirements.md` does say 30 minutes. But the closing time differs by kind (the archive post closes at the day's end, ADR-017), so the line says each post's approval closes at the time shown on it, as each post shows it. The criterion now says that |
| RV52-04 | accepted and fixed | True that the log did not say the eye check happened. It did, during the live redesign, at 1440 and 1024 wide with screenshots shown to the supervisor, who said the board fits; a `[note]` says so |
| RV52-05 | accepted in part | Added: a platform's own time from a day and a time, and a full time (`at`) taking precedence (`test/board.test.ts`, RV52-05), and the history page's image link and captions (RV52-01's test). Not added: a browser test of closing the window; it is the browser's own `<dialog>` (Esc) and two lines of script, checked by eye |
| RV52-06 | accepted and fixed | The example was not wrong in its words: the entity is "مكتب الخبير المثمن أحمد عزت علي" (from the post the supervisor quoted), misspelt "على" in the card. The CNT-13 criterion now spells it "علي", names the entity and the title, and writes "لـ<title>" as the requirement does, the ل joined to the title |

## Batch 53: CNT-12, the corrected sector names

| Finding | Verdict | What was done |
|---|---|---|
| RV53-01 | accepted and fixed | True, a missing test. The two ADR-011 moves are allowed under the former names, and with one system corrected and the other not (both ways); another field different or the pair the other way round is still refused; the archive's moves hold under the former names (`test/contract-check.test.ts`, RV53-01) |
| RV53-02 | accepted and fixed | True, a missing test: two tenders of one sector, one under its former name, count as one sector in the day's mix and do not come one after the other while another sector is left (`test/select.test.ts`, RV53-02). It fails with the old `normalize` alone |
| RV53-03 | accepted and fixed | True, a missing test: an unknown sector in the archive answer is one difference for each system, as `archive <date>` (`test/contract-check.test.ts`, RV53-03) |
| RV53-04 | accepted and fixed (as a written limit) | True: a new sector differing from a known one only by hamza, ة/ه, ى/ي or a spaced و would be taken for it. No two of the 39 sectors differ so (a test checks no loose spelling stands for two sectors), and the loose match is what lets either system's spelling through during the change. The limit is written beside `looseName`; ADR-048 stays as accepted |
| RV53-05 | accepted and fixed | True: `docs/specs/api-contract.md` named the two moves only by the former names. A line now says they are accepted under either name, with one system corrected and the other not (CNT-12, ADR-048). ADR-011 and the SRC cards stay as written: they record the names of their time |

## Batch 54: APR-09, the desktop icon

| Finding | Verdict | What was done |
|---|---|---|
| RV54-01 | accepted and fixed | True: the install read only `BOARD_PORT=<digits>`, so a quoted value, `export` or a comment left the icon on 4300 with no word. It now reads the line as Node does (quotes, `export`, a trailing comment) and warns about a value the program would refuse (`scripts/task-install.ps1`). Tried on sample `.env` files in the scratchpad: 4400, `"4401"`, `export BOARD_PORT='4402' # mine`, spaces, none |
| RV54-02 | accepted and fixed | True: a very long number made `[int]` throw after the task was registered. The value must be 4 or 5 digits from 1024 to 65535, as `src/config.ts` asks; anything else is a warning and the icon stays on 4300. Tried with `99999999999`, `80` and `abc` |
| RV54-03 | accepted and fixed | True: Node's `.env` loading keeps a variable set in Windows. The install takes `$env:BOARD_PORT` first, then `.env`. Tried with both set |
| RV54-04 | accepted and fixed | True: README now says the icon takes the port when the install runs, so after changing `BOARD_PORT` run the install again |
| RV54-05 | accepted and fixed | True: a `\t` turned into a tab broke `scripts\task-install.ps1` and `task-remove.ps1` in the APR-09 card, in `CLAUDE.md`'s commands and in a PM-03 criterion; all fixed |
| RV54-06 | accepted and fixed | True: the card had no steps the supervisor can repeat. A `[fix]` line on APR-09 gives them (install, the icon, another port, a refused port, remove), and a `[note]` records that the supervisor confirmed the icon works |

## Batch 55: CNT-13, the opening sentence without "طارحة"

| Finding | Verdict | What was done |
|---|---|---|
| RV55-01 | accepted and fixed | True: `text()` trims only white space, so a direction mark (RLM, LRM, ALM, embeddings, isolates, BOM) before the title hid a leading "عملية" or "ال" and could bring back "عملية … لعملية". `forTitle` drops those marks before the first word (`src/tenders/content/caption.ts`); tests for an RLM before "عملية" and LRM+ALM before "ال" |
| RV55-02 | accepted and fixed | True: the range `ء-ي` left out Arabic letters such as "ٱ" (U+0671), which took "لـ" against ADR-049. The test is now any letter of the Arabic script (`\p{Script=Arabic}` and `\p{L}`); Arabic-Indic digits still take "لـ"; tests for "ٱستبدال" and "٢٥" |

## Batch 56: CNT-11, the line asking to follow the other platforms

| Finding | Verdict | What was done |
|---|---|---|
| RV56-01 | rejected | Editing a caption on the board is the admin's own choice before approving it (APR-01): the template's other fixed lines (the call, the WhatsApp line, the hashtags) are not kept on an edit either, and the admin approves what is published. Enforcing the line would make the engine check the tender idea's template, against ADR-017 |
| RV56-02 | accepted and fixed | True: `new URL` mends "https:facebook.com/…", so it passed the check and would be shown as written. `isHttpUrl` (`src/config.ts`) now also needs "http://" or "https://" written out and no space, for every address setting; Instagram's fallback drops the scheme in any case. Tests for "https:host" and a space in the link |
| RV56-03 | accepted and fixed | True: no test showed the line itself shrinking the digest or stopping the archive post. Tests: a digest that fits 4096 only without Telegram's line leaves its last tender off (`test/day-posts.test.ts`); an archive caption over Telegram's 1024 only with the line is not posted and the day is not marked done (`test/archive-post.test.ts`) |

## Batch 57: APR-08, the admin's own image for a post

| Finding | Verdict | What was done |
|---|---|---|
| RV57-01 | accepted and fixed | True: a PNG's signature and IHDR alone, or a JPEG's frame with no scan, passed as an image. `checkImage` (`src/engine/image.ts`) now checks the whole file before it is kept: a PNG's chunks each match their CRC from IHDR to IEND and its image data inflates to the size its header says (bounded, so a small file cannot unpack to a large one); a JPEG's segments each fit in the file, its frame and scan have the length their components need, and the end marker follows the scan. Decoding the pixels themselves would need a package (an ADR); the publishers' own checks stay the last word. The test fixtures are now whole images; tests for a header alone, a file cut short, a changed chunk, data of the wrong size and a JPEG frame of a wrong length. Checked on 400 real PNG and JPEG files on this machine: all taken |
| RV57-02 | accepted and fixed | True: the write was outside the cleanup. `writeFileSync` is now inside the `try` whose `catch` removes the file and throws the error on; a test (`test/own-image-write.test.ts`) fills the disk halfway through the write and finds no file left and the post as it was |
| RV57-03 | accepted and fixed | True: the board read only the first megabyte. `imageFileInfo` reads the whole file when a JPEG's frame is not in its first megabyte (up to 16 MB); tests for the size and for the warning still shown after a reload |
| RV57-04 | accepted and fixed | The path was already safe (`replaceContent` refuses a post that has started and the file is removed), but no test went through it. Test: one platform approved and the other `publishing`, `published` or `unknown`; the upload is refused, the image, revision, approvals and events stay, and no file is left |

## Batch 58: EXT-01, stories in the engine, publishers, board, bot and history

| Finding | Verdict | What was done |
|---|---|---|
| RV58-01 | accepted and fixed | True: a story that expired with its post could be given its own time and approved alone, against ADR-052 ("a late approval never approves the story without its post"). `setTime` (`src/engine/posts/posts.ts`) now refuses to send a story again alone while its post on that platform expired or failed: the post is given its time first and takes the story with it. An unknown story beside a post given its time is still sent again alone, as ADR-052 says. The board shows no time form for such a story, only "بتتبعت مع البوست لما تديله ميعاد". Tests in `test/stories.test.ts` (expired and failed) and `test/board.test.ts` |
| RV58-02 | accepted and fixed | True: the check right before the step that makes a post public asked only the kill switch and the platform's switch, so an upload that ran past the post's end or its missed hour still went out. `beforeRetry` now answers `late` then; the publishers throw `TooLate` (a NothingPublished) before `photo_stories`, Instagram's `media_publish` and the browser publishers' last click, and the target fails with no retry and an alert. This covers posts as well as stories. Tests in `test/facebook.test.ts`: the missed hour and the post's end each passing during the story's upload |
| RV58-03 | accepted and fixed | True: "شيل الستوري" showed only when a post of the same platform was in "محتاج تدخلك" with the story, so a failed story beside a Telegram post still waiting for its time had only "شيله", which rejects Telegram too. The button now shows while the post has any post not yet out or rejected, wherever it is on the board. Test: Facebook and Instagram published, Facebook's story failed, Telegram approved for later: the button shows, and taking the story off leaves Telegram waiting for approval again (ADR-052) |
| RV58-04 | supervisor decision | True that the bot shows a story's name and time only while it waits for approval, and its failure or unknown answer in the alerts, but no "published" message with its link; the bot sends that for no post at all, only the board and the history page show links. Either the bot sends each target's link when it goes out (a new message for every post and story), or the card's criterion and ADR-051's "in the bot" are corrected by a new ADR. The supervisor chose to keep the bot as it is (2026-12-03): ADR-054 supersedes ADR-051's "in the bot" part and the criterion is corrected |

## Batch 59: FIX-09 and CNT-14, the image-less line and each post's alt text

| Finding | Verdict | What was done |
|---|---|---|
| RV59-01 | accepted and fixed | True: the panel was left only when its field was visible, so a panel that opened with a field of another name stayed over Next and the whole post failed, against ADR-053. `addAltText` (`src/engine/publish/linkedin.ts`) now notes that the alt text's button was clicked and then presses Cancel (or Back) whatever the field is named; when Cancel cannot be pressed either, Next fails as before and the post is `NothingPublished` with its screenshot. Test: a panel whose field is "Describe this image" (`test/linkedin.test.ts`, failed before the fix): the post goes out and the error is logged. LinkedIn's names for the button, the field and Cancel are still guesses until the live check |
| RV59-02 | accepted and fixed | True: the 400 limit cut the finished text, which could take off "مناقصات مصر" or part of the date. `buildAltText` (`src/tenders/content/caption.ts`) now shortens its parts in turn with "…", the title, the entity (back to the generic name when too little is left), the sector, the city, then the type, and never the deadline, the paid line or the site's name; `buildArchiveAltText` leaves its last sectors out until it fits, never the day or the count. Tests (`test/caption.test.ts`, both failed before the fix): a long entity, a long sector and city, every part long, a paid teaser, archive sectors too long for three or for one |

## Batch 60: APR-10, one new time for every platform whose time passed

| Finding | Verdict | What was done |
|---|---|---|
| RV60-01 | accepted and fixed | True: a story moved with its post is held at the post's end (`storyTime`), and its approval closes a minute before its post's (`deadline` adds the story's minute), but `setTimesAgain` checked a story's time only when it moved without its post. At 23:28:30, a new time of 23:59 for a post ending 23:59 was taken, and its stories could never be approved in time. `setTimesAgain` (`src/engine/posts/posts.ts`) now checks every story it moves. Test (`test/times-again.test.ts`, failed before the fix): the time is refused with the story's closing time (23:28), and the targets, the revision and the record stay as they were. The same gap in the older `setTime` and `setTimes` is card FIX-10 |
| RV60-02 | accepted and fixed | True: a failed target sent again went back to `prepared` with its old approval fields (`newRevision` clears them only for `approved` targets). Not a way around approval (`claim` checks the state and the revision), but the record was wrong. `setTimesAgain` now clears `approved_revision`, `approved_by` and `approved_at` on every target it sends again. Test (same file, failed before the fix): a failed feed and two failed stories keep no approval. The same in `setTime` is card FIX-10 |

## Batch 61: FIX-08 and FIX-10

No findings. The reviewer confirmed that FIX-08's `runMain` reads neither the repository's `.env` nor a shell setting and still checks the exit, stderr and the log line, and that FIX-10 checks a moved story's time before any change and after the no-op return, and clears the approval only on targets sent again. One limit: Git refused to read FIX-08's commit for the reviewer (`dubious ownership`: the reviewer runs as another user than the worktree's owner), so FIX-08 was read from the batch's diff and the surrounding code. Nothing to fix.

| Finding | Verdict | What was done |
|---|---|---|
| (none) | no findings | Nothing to fix |

## Batch 62: FIX-11, WhatsApp Web stuck on its loading page

| Finding | Verdict | What was done |
|---|---|---|
| RV62-01 | accepted and fixed | True: `createBrowser` wrote the opening time before the `try` whose `finally` closes the browser, so a log line that could not be written (the program's logger uses `appendFileSync`, a full disk throws) left the browser open with its profile held, and the error was not `NothingPublished`, so the target would go `unknown` though nothing had started. The line is now written inside that `try`, and its failure is ignored: it changes nothing in the post (`src/engine/publish/browser.ts`). Test (`test/whatsapp.test.ts`, "RV62-01", failed before the fix): with a logger that throws, the work still runs and the browser is closed once. The WhatsApp publisher's own log lines are inside its `try` before Send, so a failure there is already `NothingPublished` with a screenshot |

## Batch 63: CNT-15, the three post designs

| Finding | Verdict | What was done |
|---|---|---|
| RV63-01 | accepted and fixed | True: a tender image's design was recorded as a turn when it was rendered, before the day's posts were saved, so a refused post, platforms switched off during the render or a failed save moved the turn with no post. The render now records the image's design with no turn; the turn row is written in the transaction that creates the posts, with the new `post_id` column (`post_designs`, step 10, not released yet), so a day refused records none (`src/tenders/day-posts.ts`, `src/tenders/render/designs.ts`, `src/tenders/db/steps.ts`). Test "RV63-01" in `test/day-posts.test.ts`: the second create throws, no turn rows; the retry gives A, B, C with their posts |
| RV63-02 | accepted and fixed | True: the design was found by the image file only, so the admin's own image lost it and a swap after it took the next design and a new turn. `ofPost` falls back to the post's last recorded design; tender and lesson swaps use it and record the new image with the post (`designs.ts`, `day-posts.ts`, `lesson-post.ts`). The board still names no design on the admin's own image. Tests "RV63-02" in `test/designs.test.ts` and `test/day-posts.test.ts` (upload, restart, swap: design B, three turns) |
| RV63-03 | accepted and fixed | True: with three posts a day the turn gave A, B, C at the same hours every day, so LinkedIn's and WhatsApp's one post always took A. `ofSlot(day, slot)`: a day's tender posts take the designs by their place in the day from a first that moves on by one each day (the day number), so each platform and hour has every design over three days, as ADR-060 meant; a slot whose time passed keeps its place's design. Archive and lesson posts keep their family's turn. No new ADR: ADR-060's rule is kept, only its mechanism changed. Tests "RV63-03" in both files, across a month's and a year's end |
| RV63-04 | accepted and fixed | True: `overflow-wrap: anywhere` let a long word or number break between lines. Removed from `.hook` and `.v.wrap`; `fit.js` refuses a hook still wider than its box after shrinking. An archive's sector chip is `v cut`: after shrinking and wrapping it is cut letter by letter with "…", so one long name never costs the day's post (RV22-03). Test "RV63-04" in `test/feed.test.ts` (every design, feed and story): no word of the hook or the values spans two line tops, by the characters' positions; it failed before the fix |
| RV63-05 | accepted and fixed | True: the educational caption had no call to comment. `LESSON_QUESTIONS`: one question per topic, on Facebook, Instagram and LinkedIn only, not on Telegram or WhatsApp, as the tender and archive captions (`src/tenders/content/lessons.ts`). New wording for the supervisor to see |
| RV63-06 | accepted and fixed | True: the "full-details" lesson's intro said "المشترك". New intro: "لما تشوف المناقصة كلها مش جزء منها، تقرر بسرعة تدخل ولا لأ."; a test checks every lesson's caption and image in every design for "مشترك" (`test/lesson-post.test.ts`). New wording for the supervisor to see |

The batch ran twice at 01:00 by mistake, once from the live folder and once from the review worktree, on the same scope. The table above triages the worktree's report (`batch-63.md`); the live folder's (`batch-63-second.md`) found RV63-01, -02, -03, -05 and -06 again in other words, and two findings of its own:

| Finding | Verdict | What was done |
|---|---|---|
| RV63-04 (second report) | accepted and fixed | True: the site's address is no fitted text and no zone of its own, so an address too long for its line left the post sideways (design A) without a problem. `fit.js` now refuses a post whose `.site` leaves its zone (`spilling`, part of `crowded`); a check of every zone's width was tried and dropped, as design C's ticket notches leave it on purpose. Test in `test/feed.test.ts` ("too long for its line", every design, feed and story); it failed before the fix. The address is the site's host, so in practice it fits or never does |
| RV63-07 | accepted in part | The archive's short link is EXT-05's, as CNT-15's criterion says ("EXT-05 for the archive"): it needs a short archive link in both sites (old first, ADR-003), so it is not CNT-15's code. But EXT-05's note "this card comes with CNT-15" read as if it were done with it: a new note on EXT-05 says it is its own card, still to do, in the queue after CNT-15 |

## Batch 64: EXT-04, the weekly educational post

| Finding | Verdict | What was done |
|---|---|---|
| RV64-01 | accepted and fixed | True: the restore page had no item for a lesson (ADR-029 asks one for each new item kind), so an educational post published after a backup copy could not be recorded, and the week's post or the next lesson came from the copy. `RESTORE_ITEMS` has "بوست تعليمي", read by `lessonId` (the lesson's place in the library, Arabic digits too, or its ID); a recorded lesson post counts as its week's, and the next lesson follows the latest of the made and the recorded ones. Tests in `test/restore.test.ts` and `test/lesson-post.test.ts` (RV64-01); they failed before the fix |
| RV64-02 | accepted and fixed | True: `lesson_weeks` was checked by day, so a week whose post went out on Tuesday got a second one on Thursday after `EDUCATION_DAY` changed, against ADR-057's "a week gets one post at most". The check is now by the Cairo week, Sunday to Saturday as the weekly report's, recorded posts counted. Test: the job made again with another weekday on the same database (RV64-02) |
| RV64-03 | accepted and fixed | True: a weekday the program was stopped all day had no row, so the week was never recorded missed, as ADR-057 says. Each check, unless the program runs from a copy, records missed every weekday before today since the latest row with no row or recorded post in its week; nothing before the first row. Tests: the next day, and three weeks after a longer stop (RV64-03) |
| RV64-04 | accepted and fixed | True: ADR-057 names Telegram, Facebook and Instagram only, so LinkedIn's and WhatsApp's limits stay as ADR-039 set them, but the setting took any platform whose limit fit. `EDUCATION_PLATFORMS` now refuses any other platform, whatever the limits; the old test that read LinkedIn's limit with it is replaced. Test in `test/config.test.ts` (RV64-04) |
| RV64-05 | accepted and fixed | True: `EDUCATION_PLATFORMS=,,,` read as an empty list, so the posts stopped silently as with `none`. A value that names no platform and is not `none` is now a settings problem. Test (RV64-05) |

## Batch 65: CNT-16, the post image's mode

| Finding | Verdict | What was done |
|---|---|---|
| RV65-01 | accepted and fixed (supervisor decision) | True: the full prompt names no design, so every full image has one layout, yet the post recorded its place's design and the board showed "🎨 تصميم A", which would skew CNT-18. The supervisor chose to keep the full image a look of its own (ADR-061): no `post_designs` row and no design on the board for it; its fallback still takes the post's design. Tests: the full test's board line, and a new test over the day's posts and a new image (RV65-01) |
| RV65-02 | accepted and fixed | True: an image that passed the API's byte check but does not load made `fitPost` refuse the frame, and the tender was passed over (or the new image failed) instead of falling back, against ADR-059. `render` now takes the template with a library image and `failed` when the full frame cannot be shown, drops the broken image so the next ask makes a new one, and logs why. Tests: the day's posts and two new images with a frame that does not load, and the real renderer refusing a JPEG's start and end with nothing whole between (RV65-02) |
| RV65-03 | accepted and fixed | True: step 11 left older images null, so they had no note. Step 11 (not yet on main) now also sets `scene` where a generated image is shown and `template` otherwise. Test: a database at step 10 with three older images, upgraded (RV65-03) |
| RV65-04 | accepted and fixed | True, and the paid sample showed worse: `object-fit: cover` cut the AI's site address, and a long title's deadline, as the AI did not keep the eighth from the edges the prompt asks. `full.html` now shows the image whole on navy at the post's full height, in the story within its safe area (250 from the top, 300 from the bottom, as the designs keep), the logo on the image's top-right corner. Test: Chromium measures the image (2:3, top to bottom of the area, centred) and the logo in both sizes (RV65-04); the two samples rendered again in `data/samples/full/*-v2*.png` |

## Batch 66: CNT-17, the caption's mode

| Finding | Verdict | What was done |
|---|---|---|
| RV66-01 | accepted and fixed | True: a stored opening was reused with only its length checked, so a tender whose deadline changed, that turned paid, or a restart with another `ENTITY_NAME_MODE` could show old facts or the entity. Each ask now keeps its input (`caption_openings.input`, step 12 is not yet on main); lines asked with another input give the template with a new fallback, `changed` ("بيانات المناقصة اتغيرت بعد ما الـ AI كتب كابشنها"), unasked, and come back if the facts do. Test: a new deadline, a tender turned paid and the generic mode (RV66-01) |
| RV66-02 | accepted and fixed | True: digit runs were compared, so 500.15 passed with 500 and 15 in the facts. Numbers are now read whole, with their decimal point and thousands commas (Arabic marks as Western ones). Test: 500.15, 500,15, Arabic-Indic, a sentence's full stop, a fact's own 1.5 (RV66-02) |
| RV66-03 | accepted and fixed | True: the deadline's presence was enough, beside a contradicting date. A month or weekday name (with the Egyptian spellings) that no value has, or a date in digits (15/12, 15-12-2026) that no value has, is now refused as "another date"; "ممارسة" is not the month. Test (RV66-03) |
| RV66-04 | accepted and fixed | True: only `.com`, `www.`, `wa.me` and a scheme were caught. Any bare domain (`t.me/x`, `.org`, `bit.ly`) is now refused. Test (RV66-04) |
| RV66-05 | accepted and fixed | True: a phone was caught only as a number the facts lack. An Egyptian mobile number (spaced or in Arabic digits) is now refused even when the title has it, and so is a call to phone (تليفون, موبايل, هاتف, واتس…, اتصل…, كلمنا) unless a value says it. Test (RV66-05) |
| RV66-06 | accepted and fixed | True: إشترك and diacritics passed. The text and the facts are read without diacritics or tatweel and with a plain alef before the check. Test: six spellings (RV66-06) |
| RV66-07 | accepted and fixed | True: a failed or timed-out ask was asked again after the pause, against "one ask per tender" (ADR-062), and a timeout may be billed. Any ask is now final; a tender only left to the template during the pause or the cap, never asked, is asked later. The test that asserted the re-ask now asserts the opposite (RV66-07) |
| RV66-08 | accepted and fixed | True: the ask's row was written after the answer. It is now recorded before the request (a failed ask, "no answer was saved: the program stopped while asking") and filled in with the outcome, so a stop mid-ask still counts in the cap and is never sent again. Test (RV66-08) |
| RV66-09 | accepted and fixed | True: a stored opening was returned before the off check. With no key or a cap of 0 the outcome is now the template, `off`, before anything else; the stored lines come back with the key. Test (RV66-09) |
| RV66-10 | accepted and fixed | True: `output: {}` threw a TypeError that stopped the day. `output` and `content` are now read only when they are lists of objects; anything else is "no text", a `TextApiError`. Test: three malformed answers (RV66-10) |
| RV66-11 | accepted and fixed | True: the ask came inside `nextRendered`, before the day's re-check of open times and switched-on platforms. The asks now come after all the images, for each post's times still open and platforms still on (none left: no ask), and in a swap for its open platforms. Test: the platforms switched off while the images are made (RV66-11) |
| RV66-12 | accepted and fixed | True: main made no captions reader with `CAPTION_MODE=template`, so an AI post's mark disappeared. main now always makes it (with no API outside `ai`), and the AI mark follows the lines the AI wrote for the tender (`written`), whatever the mode or the last row; the template's reasons are shown only with `ai`. Test: a restart in template mode (RV66-12) |
| RV66-13 | accepted and fixed | True: every refusal showed one note. `checkOpening` now names the check (`OPENING_CHECK_NOTES`), kept in `caption_openings.failed_check`, and the board and the bot add it: "كابشن الـ AI ماعداش الفحص (فيه رابط أو هاشتاج أو منشن)". Tests: the check names, a refused row, and the board's note for a number and a link (RV66-13) |

## Batch 67: CNT-17, re-review of batch 66's fixes

| Finding | Verdict | What was done |
|---|---|---|
| RV67-01 | accepted and fixed | True: a swap checked the AI lines only on the platforms switched on, while the engine checks every open feed target when it saves, so lines over a switched-off platform's limit refused the whole swap. A swap now checks them on every platform the post holds open (the ask still needs one on). Test: WhatsApp switched off, lines over its limit only: the swap takes the template, `long` (RV67-01) |
| RV67-02 | accepted and fixed | True: the switches and the open times were read once before the asks, each of which may take a minute. Each post's platforms are now read again, switches and times, just before its ask. Test: platforms switched off, and the clock passing 14:00, while 101 is asked: 102 is not asked (RV67-02) |
| RV67-03 | accepted and fixed | True: a day and a month each in the values (the city "6 أكتوبر", the deadline's ديسمبر) passed as "6 ديسمبر". Each day of a month written whole (with its weekday and year when written) must now be one a value has as written. Test (RV67-03) |
| RV67-04 | accepted and fixed | True: the domain check refused a value's own word, like ASP.NET in a title. A bare domain a value has (case aside) is the value's word; any other is still a link, and a scheme, www, # or @ always are. Test (RV67-04) |
| RV67-05 | accepted and fixed | True: 1500 and 1,500 were compared as text. A number grouped in thousands (1,500, ١٬٥٠٠) is read without its commas; 15,00 or 500,15 stay numbers of their own. Test (RV67-05) |
| RV67-06 | accepted and fixed | True: the test restarted with the same reader object, so it would pass if main stopped making one in `template`. main's wiring is now `programCaptions` (ai-captions.ts), tested in both modes, and the restart test makes its reader with it on the new connection (RV67-06, RV66-12) |

## Batch 68: EXT-06, the clicks through the API in both sites

| Finding | Verdict | What was done |
|---|---|---|
| RV68-01 | accepted and fixed | True: `readClicksAnswer` checked each row's sector alone, so an answer giving one tender two sectors (or a sector and `null`) passed, split its clicks over two sectors in the report, and `contract:check` kept only the last legacy sector of that tender. Both sites group by the tender's current sector, so this would be a broken answer. The reader now refuses a row whose sector differs from the tender's row before it (the order keeps a tender's rows together), so the comparison sees one sector per tender; the good-answer fixture gave one tender two sectors and is fixed, and the contract says it. Tests: a tender with two sectors, and with a sector and none, are refused (RV68-01) |

## Batch 69: SRC-09, the day's sector count from the archive endpoint in both sites

| Finding | Verdict | What was done |
|---|---|---|
| RV69-01 | accepted and fixed | True: any gap of one sector was allowed up to 2026-10-16, even when both systems listed office supplies and computers, so neither could have vanished or appeared. A gap is now allowed only when the lists allow ADR-011's moves: one fewer when the new system no longer lists office supplies (and the legacy one may have it and the new one computers), one more when the legacy one does not list computers (and the new one may have it); a list shorter than five is every sector. Tests: both directions allowed, the same lists refused, a short legacy list without office supplies refused (RV69-01) |
| RV69-02 | accepted and fixed | True: the reader checked the listed sectors' sum and `sector_count` against `tender_count` apart, so 21 sectors with the five listed taking all 50 tenders passed. It now refuses `sum + (sector_count − listed) > tender_count` (each sector not listed has a tender); this replaces the weaker `sector_count > tender_count` check, which it covers. Tests: 0 tenders left, one sector too many, and the exact edge read (RV69-02) |
| RV69-03 | accepted and fixed | True: with every name left out of the alt text for length, the count of the day's sectors went with them. The alt text now says "في 21 قطاع" (قطاع واحد، قطاعين، 3–10 قطاعات) in their place. Test: names too long for 1, 2, 7 and 21 sectors (RV69-03) |

## Batch 70: CNT-18, the designs compared by their clicks in the weekly report

| Finding | Verdict | What was done |
|---|---|---|
| RV70-01 | accepted and fixed | True: a Telegram click on a digest tender was dropped before the digest line when the tender's own post did not go out on Telegram, while ADR-064 gives every such click on one line. The Telegram clicks of a compared post's tender that was in the week's digest now go on the digest line whatever the post's platforms; the platform rule applies to the looks only. Test: a Facebook post whose tender was in the digest (RV70-01), failing before the fix |
| RV70-02 | accepted and fixed | True: no test had a week whose only look is the whole AI image, and 5 / 2 needs no rounding. Test: three full images with 5 clicks show "1.7 للبوست" (RV70-02) |

## Batch 71: EXT-05, a short, tracked link for the archive post

| Finding | Verdict | What was done |
|---|---|---|
| RV71-01 | accepted in part and fixed | True: `contract:check` passed a short link `/s/a/<date>` answered with a page at that same address, and took `/ar/archive/2026` as a day's slug. Now the short link must send on to a day's archive page, and a lone number after `archive` is not a slug. Test: a legacy short link answered in place and a new one sent to `/ar/archive/2026` are both differences (RV71-01), failing before the fix. Rejected part: checking the old page's day from its content; the old slug carries no reliable date, and which archive a day sends to (the lowest id) is covered by the old site's own tests |
| RV71-02 | accepted and fixed | True: the old site took `/s/a/2026-13-01` as a day without an archive and sent it to the list, where the new one answers 404. The old `shortArchive` now answers 404 for a date no calendar has (`checkdate`), before any query. Test in the old site: `2026-13-01`, `2026-02-30`, `2027-02-29`, `2026-11-00` give 404 and record no click (failing before the fix) |
| RV71-03 | accepted and fixed | True: no test ran the migration on a table already holding tender clicks. Both sites now have `SocialClicksArchiveMigrationTest`: with a tender click and an archive click, `down()` drops only the archive row and the column, keeps the tender row as it was, `tender_id` and `access` NOT NULL and the `tender_id` index; `up()` brings the column back nullable with the row unchanged; a second `up()` changes nothing |

## Batch 72: FIX-12, the tests that start main no longer time out under load

| Finding | Verdict | What was done |
|---|---|---|
| RV72-01 | accepted and fixed | True: the "FIX-12" test checked only `exited()`'s message, so removing the describe's limit or lowering `MAIN_LIMIT_MS` passed every test. New test "the limits stay in order" (FIX-12, RV72-01): `MAIN_LIMIT_MS` above the slowest start measured under load (17 s) and the test's own `task.timeout` above `MAIN_LIMIT_MS`. It fails with the describe's limit removed (5000 not above 30000) and with `MAIN_LIMIT_MS` at 15 s. Not added: a slow child under load, which would cost the suite its run time to prove the same order |

## Batch 73: SRC-10, the daily fetch tried again after its 07:00 tries fail

| Finding | Verdict | What was done |
|---|---|---|
| RV73-01 | accepted and fixed | True: whether today's fetch had failed lived only in memory, and the recovery alert only in `retry()`. A restart after a 07:00 failure whose start-up fetch worked told nothing, and one that failed again told the failure a second time. Now `fetchFree` reads today's last free row in `tender_fetches` for both `run()` and `retry()`: after a failure, a failure for no answer is only logged and the fetch that works tells the recovery once. Three tests with a second instance on the same database (a restart): it works, it fails again then a retry works, and a day with no failure tells nothing new; the first two fail without the fix |

## Batch 74: CNT-19, design B's tender post and story rebalanced

No findings. The reviewer checked the call to action's height (102 pixels) and the 34-pixel gap above it in the post and the story, the story's safe areas, the city still marked `.v` and hidden by `.no-city`, and that designs A and C and design B's archive and lesson are unchanged.

## Batch 75: FIX-13, WhatsApp confirms an update whose caption it shows as a list

| Finding | Verdict | What was done |
|---|---|---|
| RV75-01 | accepted and fixed | True: a caption with no letter or digit gave an empty start, which any new delivered update holds. Such a caption is now refused before the browser opens (`NothingPublished`); the real captions always have letters. Test: refused with the browser never opened. ADR-066 says it |
| RV75-02 | accepted and fixed | True: the `1. ` strip ran on the page's text too, so a list line that starts with a number (`• 2026. …`) lost it on the page only. The strip now runs on the caption only (`captionPlain`). Test: such a caption is confirmed (failed before). ADR-066 says it |
| RV75-03 | accepted and fixed | True: `sendFails` leaves the preview open, so the test never reached the check that the update showed. A new `noUpdate` closes the preview with no update; the test, with an earlier delivered update with the same caption, ends `MayHavePublished` with "الرسالة الجديدة ماظهرتش في القناة" |

## Batch 76: FIX-14, LinkedIn's image gets its alt text

| Finding | Verdict | What was done |
|---|---|---|
| RV76-01 | accepted and fixed | True: Back was looked for in the whole Editor dialog after the panel was seen, so a panel closed meanwhile by a late Add left only the editor's own Back, which drops the image. Read from the real page (2026-12-06): the panel's Back shares a header with the "Add alt text" heading and is the dialog's only Back while the panel is open. Back is now looked for in the heading's parent only; on the real page it finds that one Back, leaves the panel (Next shows again) and finds none once the panel is gone. Test: a late Add, with the panel's Back not clickable until after the panel closed, still posts with the image (failed before: Next gone) |

## Batch 77: FIX-15, a restart that really restarts the program

| Finding | Verdict | What was done |
|---|---|---|
| RV77-01 | accepted and fixed | True: the log path (`GetFullPath` on a bad `DATA_DIR`) and its reading ran between the stop and `Enable-ScheduledTask`, so a throw there left the program stopped and the task disabled. The log's place is now taken before the stop, and reading it never throws (no lines). The stop and the start each run in a `try`: a failed stop enables the task again and says whether the old program still runs; a failed start says the program is stopped and the task's state |
| RV77-02 | accepted and fixed | True: `Stop-Process` and `Wait-Process` were silent and every PID counted as stopped, so `task-remove.ps1` could say "Stopped and removed" with the program still running. `Stop-TenderShare` now checks each process is gone after the wait and throws with the reason (the stop's error, or no exit within 15 s); remove stops before unregistering, restart enables the task again and names the process still running. Test: with `Stop-Process` and `Wait-Process` doing nothing, remove fails without unregistering, restart fails without starting (both passed before) |
| RV77-03 | accepted and fixed | True: any command line holding the path matched, so `node -e … <root>\src\main.ts` or `main.ts.other.ts` would be stopped. A process now matches only when its first argument after node is exactly this folder's `src\main.ts`, as the task starts it. Test: such a node holding the port with /health ok is left running and the restart fails naming it (was stopped before) |
| RV77-04 | accepted and fixed | True: `src/config.ts` takes `Number(text)` as a whole number from 1024 to 65535, so `004300`, `4300.0` and `4.3e3` run, while the scripts refused them. `Get-TenderSharePort` now reads the value as a number the same way (decimal, exponent, sign, and JavaScript's 0x, 0o, 0b). Test: twelve values compared with the program's own rule (failed before on four) |
| RV77-05 | accepted and fixed | True: the tests only read the scripts' text. New tests run `task-restart.ps1` and `task-remove.ps1` on a fake program in a folder of its own, the task cmdlets replaced by functions, `Stop-ScheduledTask` leaving node running as the real one does: two restarts in a row each give a new process that answers /health and the old one is gone. With the node stop removed from `Stop-TenderShare` the restart fails (exit 1) instead of saying it runs, and the test fails |

## Batch 78: APR-13, approval until a minute before the post's time

| Finding | Verdict | What was done |
|---|---|---|
| RV78-01 | accepted and fixed | True: `firstTime` counted a feed time only, while a story alone closes two minutes before its own time, and a story held at the post's end closes two minutes before the end; the board offered and picked a time the save then refused. `firstTime(post, format)` now walks the minutes from now and takes the first that the save's own checks pass: the feed time and its story (a minute later or held at the end), or a story's own time. The board passes the target's format, and `story` for the "all platforms" form when only stories wait. Tests: a story alone at 10:13:40 gets 10:16 and 10:15 is refused; a post ending 10:15 with a story gets none and 10:15 is refused naming 10:13 |
| RV78-02 | accepted and fixed | True: in the hour Cairo repeats (2026-10-29 23:00-23:59), the text `23:15` is read back as the first 23:15, already past, so the time offered in the second hour was refused. The same walk reads each minute back as the checks do, so in the second hour the first is 00:00. Test: the first 23:13 gives 23:15, the second gives 2026-10-30 00:00, and that time is taken |
| RV78-03 | accepted and fixed | True, and older than the change: the minutes left were floored, so under a minute read "قفلت" while approval was open; with a 1-minute closing that is the whole last minute. `leftText(ms)` says "فاضل أقل من دقيقة" below a minute and "قفلت" only at the closing moment; the page's countdown runs the same function. Tests: the board at 09:58:30 for a 10:00 post, and the function's edges in the server and in the page's script |
| RV78-04 | accepted and fixed | True: the first time was added to the hours only when it was today, so at 23:59 tomorrow's 00:01 was missing. It is offered whatever its day; the day list already holds tomorrow. Test: at 23:59, 00:01 is offered and the post's own 10:00 stays picked |
| RV78-05 | accepted and fixed | True: the second request ran after every target was prepared again, so it was refused for having no passed time before the time was checked. The refused 10:14 now goes first, on the expired post, and the test checks the closing message, the revision and the states unchanged |

## Batch 79: APR-13, re-review of the batch 78 fixes

| Finding | Verdict | What was done |
|---|---|---|
| RV79-01 | accepted and fixed | True: `firstTime` held a feed time back for any story of the post, while the saves move only some: `setTime` the open, expired or failed story on its own platform, `setTimes` the open stories, `setTimesAgain` the stories of its plan. Near the post's end it gave none where the save took the time. `firstTime(post, save)` now takes which save the form makes (`TimeSave`: one target's time, every waiting platform's, or the passed ones') and counts only the stories that save moves; `setTime` and `firstTime` share `movingStory`. The board passes the form's save. Tests: stories taken off (a passed post and a waiting one ending 10:15 get 10:15, and it is taken), and Telegram with no story beside Facebook's story (10:15 for Telegram and taken, none for Facebook and refused) |
| RV79-02 | accepted and fixed | True: no board test caught the form's format being dropped. Two board tests at 10:13:40 with the posts out: one story failed (its own form picks 10:16, 10:15 is refused, 10:16 is taken), and two stories failed (every form picks 10:16, and "all platforms" takes it). Checked: with the board passing the feed's save instead, both fail |

## Batch 80: CNT-20, the follow line is one Linktree link

| Finding | Verdict | What was done |
|---|---|---|
| RV80-01 | accepted and fixed | True: `isHttpUrl` took `https:///linktr.ee/tenderegypt` (URL mends the empty host, but the caption shows the setting as written, and a platform may not make it a link). The check now wants a host character right after `//` (no `/`, `\`, `?` or `#`) and no backslash anywhere; it is shared by every address setting (`SITE_API_URL`, `EDUCATION_URL`, `FOLLOW_URL_*`, `FOLLOW_HUB`, `CHECK_*`), which all gain the same refusal. Test: the CNT-20 refusal test refuses `https:///…`, backslash forms, `https://?x` and `https://#x`, and still takes `http://…?utm=x#top`; it failed before the fix |

## Batch 81: APR-11, alerts kept until Telegram answers

| Finding | Verdict | What was done |
|---|---|---|
| RV81-01 | accepted and fixed | True: when Telegram surely refused an alert and writing `waiting` then failed, the row stayed `sending`. Rounds skipped it, and a restart turned it `unknown` although Telegram never had it. The bot now remembers those rows and writes `waiting` at the start of the next round, before it reads. If that write fails again, the round stops there, so a newer alert never goes ahead of it. Test "APR-11 RV81-01" uses a trigger that refuses the write once; it failed without the fix |
| RV81-02 | accepted and fixed | True, and it has happened here (a second copy of the program started while the old node still held port 4300; see NEXT.md). The start's expiry runs before `board.listen`, so its alerts could send, and the creation of the bot settled other rows' `sending`, in a program about to stop at its port. This is the same rule as RV30-01 for publishing. The bot now only keeps alerts until `openAlerts()`, which `src/program.ts` calls once the board listens; that call settles the rows a stop cut off. Claiming a row also needs `state = 'waiting'`: a row another round or program took is never sent twice (the chat's round stops there). Test "APR-11 RV81-02"; the program test now runs `ALERT_JOB` to send the start's expiry alert |
| RV81-03 | accepted and fixed | True: the single send for an alert that could not be kept ran outside the alert queue, so `stop()` did not wait for it. It now runs in turn. Test "APR-11 RV81-03" (a trigger refuses the insert, the send is held, and `stop()` waits for it) failed without the fix |
| RV81-04 | accepted and fixed | True: the alert failure was logged again whenever its text changed, and a 429's "retry after N" changes every minute. It is now logged once per chat until a send to that chat works. Test "APR-11 RV81-04" (retry after 30, 25, 12) failed without the fix |
| RV81-05 | accepted and fixed | True: the `ALERT_JOB` test only checked that the job had a time, and no test held a send while another round or `stop()` came. The program test now keeps a `waiting` alert, runs `ALERT_JOB`, and expects the late message on Telegram. New bot tests hold `sendMessage`: two rounds and an alert asked at once send each alert once and in order; `stop()` waits for an alert being sent and fails when the wait is removed |

## Batch 82: APR-11, re-review of the batch 81 fixes

Codex could not run Git in the worktree and read the files as they were, which matched `f7fe7b3`.

| Finding | Verdict | What was done |
|---|---|---|
| RV82-01 | accepted and fixed | True: a row whose `waiting` could not be written was written only at the next round, and a stop before that round left it `sending`, so the next start turned it `unknown`. `stop()` now writes those rows once the rounds are done. Test "APR-11 RV82-01" (the write fails, works again, stop, a second bot) failed without the fix |
| RV82-02 | accepted and fixed | True: the single send for an alert that could not be kept did not check whether sending was open, so a second program could send it before stopping at its port. Such alerts are now held in memory until `openAlerts()` sends them; a stop before that logs them as not sent. Test "APR-11 RV82-02" covers both cases |
| RV82-03 | accepted and fixed | True: one row that still could not be marked stopped the round for every chat. Unmarked rows now carry their chat, and only that chat waits. Test "APR-11 RV82-03" (a trigger refuses chat 111 only) failed without the fix |
| RV82-04 | accepted and fixed | True: no test failed when the `state = 'waiting'` claim or clearing the failure mark was removed. New tests: a row another program took mid-claim leaves the summary it was in whole (rolled back) while the other chat goes on; failure, then success, then failure logs twice; `openAlerts()` twice settles once, and after the stop it does nothing. Each fails when its line is removed |

## Batch 83: APR-12, a reminder before a post's time

| Finding | Verdict | What was done |
|---|---|---|
| RV83-01 | accepted and fixed | True: a story always counted under its feed's time, so a story given its own time (ADR-052, for example moved to 14:01 after the feed went out at 10:00) got no reminder for its new time. A story now counts under the feed's time only while it is at the time the feed gives it (`storyTime`); otherwise under its own. Test "APR-12 RV83-01" failed before the fix |
| RV83-02 | accepted and fixed | True: the reminder counted the closing as `time - closesBefore`, capped by the post's end, but a story's approval closes one more minute before its time (`posts.ts` `deadline`), so a story held at the post's end showed 09:59 for 09:58, and a late tick could list a story already closed. `posts.targetDeadline(post, target)` now gives the engine's own deadline per target; the reminder lists a target only while it is ahead and shows the earliest one of the group. Test "APR-12 RV83-02" |
| RV83-03 | accepted and fixed | True: `since` moved forward before the posts were read, so a failed read lost that window's reminders. The texts are now made first and `since` moves only after; a send that fails no longer stops the others (each is tried, the first error is thrown for the job's log). Tests "APR-12 RV83-03" (a read fails at 09:30, 09:31 sends) and "RV83-05" (one send throws, the next goes) |
| RV83-04 | rejected | It needs the machine's clock to go back across a reminder's moment and a restart in that window; the only harm is the same reminder twice, which names its time and asks nothing new. Keeping sent reminders would add a table and its upkeep for that case, with no reason recorded (CLAUDE.md: keep it simple). The clock is synced by Windows; a restart after it moves forward already sends nothing for the moments it missed |
| RV83-05 | accepted and fixed | True: the program test ran the job on an empty database and sent the alert by hand. New program test "APR-12 RV83-05": a post waiting for 10:00, the clock at 09:30 with `sendMessage` failing (ENOTFOUND), `REMINDER_JOB` keeps the reminder as a `waiting` alert; once the network is back `ALERT_JOB` sends it once (late form allowed) and the row is `sent`. `program.ts` takes a `now` for the reminders' clock |

## Batch 84: PUB-10, a browser publisher retries once when its page did not open

| Finding | Verdict | What was done |
|---|---|---|
| RV84-01 | accepted and fixed, in part | True for a page in another language: it opened, but its English names never show, so it was reloaded, called `PageDidNotOpen` and retried 5 minutes later, and the admin read "did not open" instead of the language note. When WhatsApp Web's first wait fails, its `html` `lang` is read first: another language fails at once as `NothingPublished` with the language note, no reload and no retry. Test "PUB-10: a page in another language ... (RV84-01)". Not changed: an English page whose names changed cannot be told apart from one still loading; it stays `PageDidNotOpen`, which costs at most one more attempt with nothing typed (nothing can go out), and the second failure tells the admin as before (ADR-067 allows a retry whenever nothing was typed) |
| RV84-02 | accepted and fixed | True: the paths where the retry was not made (the post's time ran out during the wait, or the database could not record the retry) saved the target `failed` without the `PageDidNotOpen` screenshot, and the alert did not name it. The screenshot is now read once from the error, kept on the target and named in the alert on every path. Tests "PUB-10: the post's time ran out ..." (now checks the screenshot) and "PUB-10: a retry the database cannot record keeps the page's screenshot ... (RV84-02)" |
| RV84-03 | accepted and fixed | True: the test checked the constant but ran with a 60 s wait. New test "PUB-10: the retry waits 5 minutes by default, not a moment less (RV84-03)": fake timers, no wait given, no second attempt at 299,999 ms, the second attempt at 300,000 ms; the stop has its own test |

## Batch 85: FIX-16, the PowerShell parse test has its own time limit

| Finding | Verdict | What was done |
|---|---|---|
| RV85-01 | accepted and fixed | True: the order test compared the constants only, so taking `PARSE_TEST_LIMIT_MS` off the parse test or `timeout` off the spawn left it green. Each parse test now checks its own `task.timeout` is above PowerShell's limit, and the spawn goes through `runLimited`, which the killed-child test uses too, so a missing spawn limit fails that test. Checked by removing both links: "FIX-15: every script parses" failed with "expected 5000 to be greater than 30000", and the killed-child test failed (it hung until its child was stopped, since `spawnSync` blocks Vitest's own limit; that is why the spawn's limit is the one that matters) |

Fixes in the working tree, not committed yet; `node tools/checks/run-checks.mjs` passes.

## Batches 86 to 88: review fixes merged without a second review

Scope, asked by the supervisor on 2026-12-09: for every card whose review is tied to a commit (batch 31 on), the changes between the reviewed commit (for CNT-17, batch 67's `636210a`; for APR-13 and APR-11, their re-review commits) and the card's merge on `main`, code and tests only, other cards' merges taken out. APR-10's fixes came from the reflog (`3bfd77d..1cd048d`), CNT-15's and CNT-16's from their PR heads on GitHub (`5b587f9..47b28f2`, `ea433a4..9bd7b43`). Not covered: batches before 31 and the working-tree batches (no commit to measure from), CNT-19 (nothing changed after its review), EXT-05, EXT-06 and SRC-09 (their reviewed commits are in the new site's repository).

| Finding | Verdict | What was done |
|---|---|---|
| Batch 86 | no findings | Nothing to do |
| RV87-01 | rejected | Step 10 (`post_designs`) got `post_id` in CNT-15's review fixes (`f48c350`), on the branch, before the merge (`076eebc`, 2026-12-05 13:15 Cairo). The live database applied step 10 at 13:32 the same day, from the merged code: its `post_designs` has `post_id` (16 rows, all with it). No other install exists (PM-03 not done), and only the branch's own test databases could have had step 10 without it. A step 13 would change nothing |
| Batch 88 | no findings | Nothing to do |

## Batch 89: FIX-17, Vitest's default test limit raised to 60 s

No findings. The reviewer could not run `git diff` (the worktree's `.git` is a file it could not follow) and read the
changed files as they are instead; the diff is small (`vitest.config.ts`, `test/test-limits.test.ts`, comments in
`test/task-scripts.test.ts`, `docs/testing.md`), so nothing was left unread. One effect the batch did not name, checked
here: with the 60 s default, the FIX-12 and RV85-01 guards (`task.timeout` above the spawn's 30 s) also pass when a
test's own limit is removed, since the default is above the spawn's limit too. The rule they guard, a test's limit
above its spawn's, still holds and is still checked; the comment in `test/task-scripts.test.ts` says so.

## Batch 90: EXT-07, the clicks report on the board

The reviewer could not run `git diff` (`dubious ownership` on the worktree) and read the changed files as they are; the
new files are whole, and the counting it checked (`src/tenders/clicks.ts`) is the code the diff moved there.

| Finding | Verdict | What was done |
|---|---|---|
| RV90-01 | accepted and fixed | Right: a story has no link (ADR-051), yet `clicksByPost` took a story target's platform as one the post's link went out on, so a post whose Instagram feed failed and whose story went out took that platform's clicks. Already so in the weekly report before EXT-07 moved the code. `clicksByPost` now skips story targets: a post counts its feed platforms only, and a post with only stories out is no tender post of the range. Test `EXT-07, RV90-01` in `test/clicks-page.test.ts` (failed first); the weekly report uses the same code |

## Batch 91: APR-14, who pressed on the Telegram bot

No findings. The reviewer could not run `git diff` (`dubious ownership` on the worktree) and read the changed files as
they are; the change is small and all in the files the batch named. The first run stopped before reviewing: the account
it picked (`~/.codex`) has no `gpt-6-astra`; run again on `gpt-6-luna`.

## Batch 93: the plan for APR-15 and ENG (comment and message replies)

Batch 92 reviewed nothing: Git refused the repository (`dubious ownership`), so batch 93 gave the diff in
`tools/review/logs/batch-93.diff`.

| Finding | Verdict | Notes |
|---|---|---|
| RV93-01 | supervisor decision | True: LinkedIn's User Agreement forbids automated access, and a restricted account would stop the company page's publishing too (the same browser profile). The supervisor kept the browser with a small cap (ADR-076): ENG-04 gains a daily cap (5), pauses, and a stop of all LinkedIn work on a security check; a row in the plan's risks |
| RV93-02 | supervisor decision | True: in `IMAGE_MODE=full` the AI writes the image's numbers and no check reads them, and ADR-059 relied on the admin's review. The supervisor chose that such a post still waits for approval with `APPROVAL=off` (ADR-077); a criterion on APR-15 and its requirement row |
| RV93-03 | accepted and fixed | True: ENG-06 lists messages and LinkedIn comments but did not depend on ENG-05 and ENG-04. Both added to its `depends` |
| RV93-04 | accepted and fixed | True: Graph API comments come filtered by default and in pages, and reading a page's comment IDs needs the MODERATE task. ENG-01 gains a criterion (`filter=stream`, every page of the cursor), and the needs on the card and in the plan name the MODERATE task |
| RV93-05 | accepted and fixed | True: the index row of ADR-074 still said replies follow `APPROVAL`. The rows of ADR-073 and ADR-074 now point to ADR-075 (and ADR-076, ADR-077), and ADR-075's row lists all its cards. The ADR files themselves are not rewritten |
| RV93-06 | accepted and fixed | True: phase 6's deliverables and estimate did not count APR-15 and ENG. The phase row, the estimate (7 cards, 13 points, 4 to 7 days) and three risks (LinkedIn, Meta's App Review, a wrong AI reply) added |
| RV93-07 | accepted and fixed | True: a channel comment is a reply in the thread of the post's automatic forward to the group. ENG-01 gains a criterion: only those threads are read, each tied to its channel post |

## Batch 94: ENG-01, reading and sorting the comments

| Finding | Verdict | Notes |
|---|---|---|
| RV94-01 | accepted and fixed | True: an Instagram comment's replies came with it a page (50) at most, and their own paging was not followed, so a comment with more replies lost the rest. `readInstagram` now reads the replies' next pages through `<comment>/replies` from their cursor, a warning past the limit; a test with three pages of replies (RV94-01) failed first |

## Batch 95: ENG-02, replying to questions and thanks

| Finding | Verdict | Notes |
|---|---|---|
| RV95-01 | rejected (its test added) | No window: in `sendApproved` nothing is awaited from the reads of the kill switch and the platform switch to the platform's call (`claim` is a synchronous SQLite write), so no board press or bot message can run in between; and both are read again for each reply, after the last one's send. `goOn` exists in publishing because uploads are awaited between the start and the step that makes the post public; a reply is one call. The test the finding asks for was added: the kill switch, then the platform switch, turned while a reply is sent hold the next ones of the same round (RV95-01); it fails when the per-reply read is taken out. A comment in the loop says why |
| RV95-02 | accepted and fixed | True: only Facebook's delete was tested. A test deletes an Instagram reply: one `DELETE /<reply ID>`, the token in the header and never in the address, the reply `deleted`, the admin told (RV95-02) |

## Batch 96: ENG-03, hiding negative comments and spam

| Finding | Verdict | Notes |
|---|---|---|
| RV96-01 | accepted and fixed | True: `telegramGone` took any 400 with "not found", so "chat not found" (the group gone or the bot out of it) made the comment `gone` with no alert. It now matches only "message to delete not found", as ADR-080 says; any other 400 is a refusal: `failed` and told. A failing test first: "chat not found" leaves the comment `failed` and the admin told (RV96-01). The replies' delete uses the same check and keeps its test |
| RV96-02 | accepted and fixed | True: the 20 were taken before the switches and settings were read, so 20 comments of a platform turned off, not set up or not reached came back each check and held the others. The check now reads the comments in pages after the last one seen and counts only the platforms' calls, up to 20; a held platform's comments are passed over. A failing test first: 20 on Facebook turned off and 20 on Instagram with no settings, then a Telegram one: it is deleted in the same check (RV96-02) |

## Batch 97: ENG-05, replying to Facebook and Instagram messages

| Finding | Verdict | Notes |
|---|---|---|
| RV97-01 | accepted and fixed | True: Meta's Conversation reference (v27.0, checked 2026-12-10) lists `id`, `is_owner`, `messages`, `participants` and `updated_time`, no `link`; asking for it may make Meta refuse the whole Messenger listing. The listing no longer asks for it, and every message's link is the page's Business Suite inbox. A failing test first: the Messenger listing's fields have no `link` and the kept link is the inbox (RV97-01). ADR-081, README and the overview say so |
| RV97-02 | accepted and fixed | True: the reference asks for `pages_messaging` and `pages_manage_metadata` (and `instagram_basic` with `instagram_manage_messages` for Instagram), by someone with the page's messaging task. ADR-081, README, `.env.example`, the overview and the card's Needs line now name them all; `NEXT.md` is rewritten at the hand-off. No code change: a refusal is told once whichever permission is missing |

## Batch 98: APR-15, approval can be turned off

| Finding | Verdict | Notes |
|---|---|---|
| RV98-01 | accepted and fixed | True that ADR-082 and the README said a warning while `src/config.ts` refuses the start. The refusal stays, as the safer rule: with approval off a post must reach the admin with its delete button, and `.env.example` already says off needs the bot. ADR-082 (written in this card, not merged yet) and the README now say the start is refused; the program's own warning stays for a caller that skips the settings. No code change; the refusal's test is `test/config.test.ts` "APR-15: APPROVAL=off needs the bot and a chat" |

## Batch 99: ENG-04, LinkedIn comments through the browser

| Finding | Verdict | Notes |
|---|---|---|
| RV99-01 | accepted and fixed | True: with no link to the member's profile on the post page, `memberPath` gave null and the read went on, so the admin's own comments from their account could be kept and answered. The read now stops with `NotSetUp` and the page's screenshot (told once, ADR-078), keeping nothing. ADR-083 says so. Test: `test/linkedin-comments.test.ts` "ENG-04 RV99-01 a page with no link to the admin member keeps nothing" |
| RV99-02 | accepted and fixed (docs) | True that the criterion's words cover a page that did not open, while a post page that does not load is `NotReached`: logged once, read again at the next check, no screenshot and no alert. That is meant: the comments are read every few minutes, and a network blip alerting each time is noise; Facebook's and Instagram's reads not reached are the same (ENG-01). A changed page (comments counted but none found, no post shown, another language, no member link) is the one told once with its screenshot. ADR-083 and the card's criterion now say it. No code change |
## Batch 100: ENG-06, Comments and replies on the board

| Finding | Verdict | Notes |
|---|---|---|
| RV100-01 | accepted and fixed | True: two presses of "ظهّره تاني" at once (two tabs, or a press while the first waits on Meta) both read `shown_at` as null before either recorded it, so Meta was asked twice and both said shown. Harmless on the platform (showing a shown comment again changes nothing) but against the rule that each action is done once. `show` now keeps the comments being shown in memory: a second press while one runs is refused with "التعليق ده بيتظهر دلوقتي: استنى نتيجته" and calls nothing; the mark is taken off after a failure too, so a retry works. One program runs at a time (ENV-05's single port), so memory is enough. Deleting a reply needs no such lock: it runs in the replies' queue, one at a time, and reads the reply's state there. Test: `test/hides.test.ts` "ENG-06: two presses at once show it once" |

## Batch 101: PM-03, Release 1.1.0

No findings: the reviewer checked the 1.1.0 section against the cards and ADRs, the update steps against README, ADR-085 against PM-03, ENV-07, FIX-18 and ADR-028, and the version bump. Nothing to fix.

## Batch 102: FIX-19, A refused Instagram media_publish checks the container

| Finding | Verdict | Notes |
|---|---|---|
| RV102-01 | accepted and fixed | True: the container does not name the post it made, so the newest post with the same caption (a story: any story since the attempt) could be another one, and APR-15's delete would then use the wrong link. The caption holds the post's own tracking link, so two feed matches mean copies of the same post, but a story has no caption. Now only one candidate is taken as the post; two or more leave the target `unknown` with "لقيت أكتر من بوست ممكن يكون هو", and the admin finds it. ADR-086, its index row and the overview say "only". Test: `test/instagram.test.ts` "RV102-01 two posts or stories that could be it since the attempt: unknown, no link guessed" |

## Batch 103: FIX-20, A refused Instagram media_publish is never sent again

| Finding | Verdict | Notes |
|---|---|---|
| RV103-01 | rejected | True that the looks wait on plain timers that `publisher.stop()` does not cut, so a stop during them waits up to about two minutes. But a look is part of a send going, and `stop()` is meant to wait for those (its own comment): cutting it would drop a link that may come at the next look. The container's status waits already work so. The program is stopped by killing its process (`scripts/task-restart.ps1`, `Stop-Process -Force`), and a target killed mid-send is found `publishing` at start and made `unknown` (`posts.interrupted`, PUB-06), the same outcome as a look cut short. No change |
| RV103-02 | accepted and fixed | True: a story has no caption, so a story of another post sent at the same time (sends run in parallel) could be the only story since the attempt and be taken for the refused one, giving it a wrong link and losing the alert. The publisher now keeps the media IDs it made public itself and leaves them out of the candidates. A story published by hand at the same moment is still possible but not the program's doing. ADR-087 says so. Test: `test/instagram.test.ts` "RV103-02 a story this publisher made public itself, for another post at the same time, is not taken for the refused one" |

## Batch 104: CNT-21, The archive is asked for every hour, and a day's archive may come the next day

| Finding | Verdict | Notes |
|---|---|---|
| RV104-01 | rejected | True that a day whose archive failed (a refusal, a broken answer, a post not made) and was then given up tells the admin twice. That is meant and unchanged from CNT-08 (its test "gives up at the last check" expected the same two alerts): the first says the day is tried again every hour, the second that the day has no archive post; folding the second into the first would leave the admin not knowing the day was given up. "Once for each archive day" is about the failure alert, which each check no longer repeats (test "CNT-21 tells of a refusal once for each archive day"). ADR-088 now says the give-up is its own alert. No code change |

## Batch 105: ENV-08, Meta App Review texts for the message replies

| Finding | Verdict | Notes |
|---|---|---|
| RV105-01 | accepted and fixed (docs) | True: `replyInput` (src/tenders/replies.ts) sends the linked tender's facts and tracked link with the message, and the texts said only "its text is sent". Both texts now say the message goes to OpenAI with the public data and link of the tender it links to, and nothing else about the person (not their name or ID); `sort` sends only the text. No code change |
| RV105-02 | supervisor decision: a privacy policy paragraph only (ADR-089) | True: the doc asks for a data deletion URL but none exists, and the program keeps `messages` (text, `sender_id`) with no limit and no way to delete one person's rows. The site's `/privacy-policy` gives a general deletion right only. The supervisor chose (2026-12-12) a paragraph in the privacy policy of both sites, its address the data deletion URL, a request done by hand within 30 days, no program change. New card ENV-09; ENV-08 is submitted after it is live; the doc says so |

## Batch 106: FIX-21, WhatsApp finds the message box in the channel's pane, not by the channel's name

| Finding | Verdict | Notes |
|---|---|---|
| RV106-01 | accepted and fixed (test) | True: the fake page always named its box "Type a message to …", so dropping the name rule and taking any textbox in `#main` would have passed. The fake now takes the box's whole name (`composerLabel`); a new test gives the box in the pane another name, with Attach there: NothingPublished, a screenshot, nothing sent. Checked by removing the name rule from the code for one run: the new test failed. No code change |

## Batch 107: PUB-11, the program's browser opened from the board

| Finding | Verdict | Notes |
|---|---|---|
| RV107-01 | accepted and fixed | True: `publisher.ts` claimed a LinkedIn or WhatsApp target (`publishing`) and only then waited in the browser's queue behind the window, up to its 15 minutes; a restart meanwhile turned it `unknown`, never sent by itself. A publisher now has `held()` (the LinkedIn and WhatsApp ones: the window is asked for or open, `browser.shown()`), and the run leaves a held publisher's due targets `approved`, unclaimed, for the run after the close. LinkedIn's comments read returns nothing and its replies and hides throw `NotReached` (tried at a later check) while the window is shown, instead of queueing behind it. Tests: the publishers' `held`, the run leaving the target approved then sending it once free, and the comments read not waiting. Left as it was: a LinkedIn page that did not open is retried 5 minutes later inside the same send (ADR-083), and that retry may still wait behind a window asked in those 5 minutes; narrow, and it is already claimed by then. |
| RV107-02 | accepted and fixed | True: a window cancelled while `open()` ran still opened and held the queue for its 15 minutes, and its success or failure overwrote a window asked again meanwhile. The turn now checks the cancel after `open()`: on success it closes the context at once, on failure it leaves the state alone. Tests with a gated open: cancel then ask again, with the first open succeeding and failing. |

## Batch 108: APR-16, the history shows a failure's screenshot

| Finding | Verdict | Notes |
|---|---|---|
| RV108-01 | accepted and fixed | True: the route checked the name only, and `readFile` followed a link planted in `screenshots` to a file outside it. Planting one needs write access to the data folder, so little was at stake, but the card says this folder only. The route now serves a real file only (`lstat().isFile()`). Test first: a file link named `link.png` answered 200 before, 404 now; a folder named `folder.png` too. |
| RV108-02 | rejected | The requirement is PNG files of this folder by name. Only the program writes there (Playwright's `page.screenshot`), and the answer is `image/png` with `nosniff`: a wrong file planted there shows as a broken picture and runs nothing, and who can plant it can already read it. Reading the content adds a rule with no case. The test compares the bytes served; decoding them is the browser's. Windows device names: `NUL.png` and `CON.png` are not found by their full path, and are now in the refused names' test. |
| RV108-03 | accepted and fixed | True: the test merged the links of the line and the record and sorted them, so two swapped pictures would pass. It now checks each platform's line and its record line apart, and a second test covers a later failure without a picture (the line links none, the record keeps the earlier one) and a send cut off by a restart. |

## Batch 109: FIX-22, a refused Instagram post found by its caption whatever its line breaks

| Finding | Verdict | Notes |
|---|---|---|
| RV109-01 | accepted and fixed | True: a post found after a refusal was not added to `mine`, so a second refused post within the look's window could take its link: a story (no caption check), or a feed post with the same caption. It was there since FIX-20, and FIX-22 makes the feed look succeed. The found post's ID now joins `mine` before its link is returned. Test first (`RV109-01`, a feed post with CRLF and a story, each refused twice on one publisher): it failed before, the second is `unknown` now. |

## Batch 110: FIX-23, a LinkedIn post page shown as to a visitor read as a logout

| Finding | Verdict | Notes |
|---|---|---|
| RV110-01 | accepted and fixed | True: `a[href*="/login"]` and `a[href*="/signup"]` matched anywhere on the page, so a logged-in post or comment linking to `example.com/login` and `/signup` would switch LinkedIn off. On the real logged-out post page (read again on 2026-12-21) both links are in `header > nav` and start with `https://www.linkedin.com/login` and `/signup`; the selectors now ask for that. Test first (`RV110-01`, a logged-in page with both kinds of links in its content): it failed before, `null` now; the visitor page still blocks, and `linkedInBlock` still reads the real public page as a logout in English and Arabic. |

## Batch 111: ENG-09, LinkedIn comments read once or twice a Cairo day at random times

| Finding | Verdict | Notes |
|---|---|---|
| RV111-01 | accepted and fixed | True: only the planned times were 3 hours apart; a missed 10:00 read at 12:55 was followed by 13:00. The minute of the day's last read is now kept (`last`), and a time that comes less than 3 hours after it waits, before 22:00 (ADR-093). Test first (`RV111-01`): the 13:05 time waited until 15:55. |
| RV111-02 | rejected | A Cairo day moved back by the machine's clock is set by hand, and the whole program counts its days by the same clock: the day's cap of `LINKEDIN_ACTIONS_PER_DAY` and the posts' times behave the same. Keeping a state per day only for the reads adds a rule for a case no one runs; the warning was about the steady hourly pace. |
| RV111-03 | accepted and fixed | True: the window was checked before the browser's queue. A read whose turn comes at 22:00 or later now opens no page (checked inside the turn); it is dropped as a time not read by 22:00. A read that started before 22:00 finishes its 10 posts at most, a few minutes, which ADR-093 says. Test first (`RV111-03`, the browser held by another work past 22:00): it read before, nothing now. |
| RV111-04 | accepted and fixed | True: a time picked at 21:59 came after the last check before 22:00. The reader now gets `checkEvery` (`COMMENTS_EVERY_MINUTES`) and picks up to 22:00 less one check, the next time 3 hours and a check after, so a read made a check late is still 3 hours from it. Test (`RV111-04`): random 0.999 picks 21:54 and the 21:55 check reads it. |
| RV111-05 | supervisor decision, fixed | True: with one read a day at a random time, a LinkedIn comment can be seen up to about 36 hours after it was written, and ADR-079's 24 hours from `created_at` gave such a question no reply and no message to the admin. The supervisor chose to count LinkedIn's 24 hours from the read (`kept_at`); the other platforms are unchanged (ADR-093). Test first (`RV111-05`): a LinkedIn and a Facebook comment written 30 hours ago and read now; only the LinkedIn one is drafted. |
| RV111-06 | accepted and fixed | True: no test read again the same day after a failed read, and the two-reads test merged missed times only. Added: a failed read, then checks and a restart open nothing until the next time, which reads; two reads made at their own times; a read taken late with the next waiting. |

## Batch 112: ENG-09, re-review of the batch 111 fixes

| Finding | Verdict | Notes |
|---|---|---|
| RV112-01 | accepted and fixed | True: `last` was the minute the read was taken, before its turn at the browser, so a read held from 10:00 to 10:10 let the next open at 13:05. The read now writes `last` again when its turn comes and it opens its pages (ADR-094). Test first (`RV112-01`, the browser held until 10:10): 13:05 read before, now nothing until 13:10. |
| RV112-02 | accepted and fixed | True: a day first asked at 21:55 with checks every 5 minutes planned no time, as the last one a check reaches was that minute. The plan now goes up to this check when it is past 22:00 less one check (ADR-094). Test first (`RV112-02`): the 21:55 check reads; at 22:00 none is picked. |
| RV112-03 | accepted and fixed | True: the RV111-05 test showed only that a comment written 30 hours ago and read now is answered. Added (`RV112-03`): one read 24 hours and a minute ago gets nothing and one read exactly 24 hours ago is answered; reading it again (`keepRead`) keeps its first `kept_at`, and it still gets nothing, after a restart too. It passed at once: the limit was already right. |

## Batch 113: APR-17, one alert per post, not one per platform

| Finding | Verdict | Notes |
|---|---|---|
| RV113-01 | accepted and fixed | True: the targets were grouped by their time alone and the alert named the first one's approval close, so a feed and a story at one time whose approvals closed a minute apart showed one close for both. When the closes of an approval alert differ, `oneAlert` now groups by the time and the close, and each part names its own (`الموافقة قفلت …`); one close for all keeps the old short text. Test first (`RV113-01`, Telegram closing 09:30 and Facebook 09:31, both at 10:00): one close before, each its own now. |
| RV113-02 | accepted and fixed | True: the test of one target alone compared `expiredTexts` with itself. It now holds the texts as they were before APR-17, written out (`RV113-02`): an approval, a story's approval closing before its time, the daily limit, a missed time and a post ended. |

## Batch 114: APR-18, a reminder for an archive post still waiting

No findings: the reviewer found the 30 minutes after `createdAt`, the check window, the start before and after the moment and the post's end as the card says.

## Batch 115: ENG-07, a tender link of the company's own site is not spam

| Finding | Verdict | Notes |
|---|---|---|
| RV115-01 | accepted and fixed | True: the path part `(?:[^\s?#]*\/)?` took any character but a space, so `example.test/s/501،https://other.test/s/9` was one match and the other place's link went with the site's. `TENDER_LINK` now takes the path as whole segments (letters, digits, `%~._-`), so a comma ends the link. Test first (`RV115-01`, an Arabic and a Latin comma): the other link was gone before, kept now. The same pattern finds the tenders of a message (ENG-05); its tests still pass. |
| RV115-02 | accepted and fixed | True: a match could start inside a longer host (`éexample.test/s/501`) or after a user name or another link's path. A match now starts only where no letter, digit, mark, `_.@:/-` comes before it; a Unicode host is compared after `URL` makes it punycode, which is not the site's. Test first (`RV115-02`: a Unicode and a punycode host, a subdomain of another host, a user name, a link inside another link's path): the first was turned before; all are kept now. |
| RV115-03 | accepted and fixed | True: no test went through `program.ts`, so dropping the sorter from the comments or the messages would pass. Added (`RV115-03`): the program with the bot, a Telegram group comment and a Messenger message; the sorter's maker is called once with the program's database and sorts both. Taking the sorter from the comments in `program.ts` makes it fail. The original text kept for the replies and the admin is already tested in `test/comments.test.ts` (ENG-07). |

## Batch 116: ENG-08, a message reply shows when its window ends, with a reminder before

| Finding | Verdict | Notes |
|---|---|---|
| RV116-01 | accepted and fixed | True: the late replies were marked before the round awaited the sends and Telegram, and `remindAll` had no upper bound, so a window that closed meanwhile got a reminder of a passed time. `remindAll` now asks `lapse` first: a closed window gets the late notice. Test first (`RV116-01`, the clock passing the end while another reply's message goes to Telegram): a reminder before, the late notice now. |
| RV116-02 | accepted and fixed | True in part: in the program the alert keeps its rows in the same database at once (`bot.alert`, APR-11), but the mark and the alert were two writes. They are now one transaction: an alert that cannot be kept leaves the reply unmarked. Test first (`RV116-02`, the first alert failing): marked and never reminded before; reminded at the next check now. |
| RV116-03 | accepted and fixed | True: an error of `sync()` that is not Telegram's refusal (no network) left the round before `remindAll`. The reminders now run after `sync()` whatever it ends with (`finally`); the error still ends the round, logged once. Test first (`RV116-03`, Telegram failing as the network for another reply's message): no reminder before, the reminder now. |
| RV116-04 | accepted and fixed | True: no test rebuilt the component on the same database or moved a window after its reminder. Added (`RV116-04`): reminded, stopped, started again on the same database, then the person writes again and the new reminder moment passes: no second reminder (ADR-097's consequence). It passed at once. |

## Batch 117: FIX-24, the LinkedIn checkpoint test kept from the real site

| Finding | Verdict | Notes |
|---|---|---|
| RV117-01 | accepted and fixed | True: the guard saw a request only when it ended (`response`, `requestfailed`), so one still waiting when the test ended was missed. The guard is now one file for both tests (`test/fixtures/browser-leaks.ts`): a request to another host or after a redirect, which Playwright never routes, is caught when it starts (`request`, `redirectedFrom()`); any other when it ends without the fake. Test first (`test/browser-leaks.test.ts`, `RV117-01`: a redirect to a local server that never answers, and an aborted request): the waiting one was missed before and is caught now; the aborted one is not counted. |
| RV117-02 | accepted and fixed | True: the fake check page had both the `/checkpoint/` address and the check's heading, so the ENG-04 test passed by either. Its heading is now neutral (`LinkedIn`): with the address check taken out of `linkedInBlock` the test fails; the heading alone stays tested in `test/linkedin.test.ts`. |

## Batch 118: FIX-25, the start log named LinkedIn among the comments read every few minutes

No findings: the reviewer found the three platforms read every few minutes (Instagram only with Facebook), LinkedIn's own line for 0, 1 and 2 reads, no empty list with LinkedIn alone, the `COMMENTS_EVERY_MINUTES` 0 case and the lines after it unchanged, and no engine import outside `src/engine`.

## Batch 119: APR-19, blocked

No review: `~/.codex-work2` had no `config.toml` yet, so its sandbox refused every read (`blocked by policy`) and the report has no findings. The account was given the same settings as the others (the model, the reasoning effort and `[windows] sandbox = "elevated"`) and the same scope was sent again as batch 120.

## Batch 120: APR-19, a post whose approval passed takes a new time, even after its day, or is removed

| Finding | Verdict | Notes |
|---|---|---|
| RV120-01 | accepted and fixed | True: the caption was reworded only by its whole count phrase, so an admin who changed "فرصة جديدة" kept "النهارده" on another day. `endMoved` now rewords the count phrase when the text has it, else the day word alone when the text says it exactly once; said twice, the text is left as it is, the image still drawn again. A text that says the new count already is left as it is, so an "النهارده" the admin wrote elsewhere stays when the post moves between two later days. Tests (`RV120-01`, and the text already said by name): the reworded count failed before; the second passed before and fails without the new check. |
| RV120-02 | rejected | No archive image made before CNT-15 says "النهارده": that template (`templates/archive.html` before CNT-15) showed the date, the count and "كل مناقصات اليوم على موقعنا", so it reads right on any day. The only archive post with nothing out in the live database is post 105, and its image has its design recorded (`post_designs`, design `a`), so it is drawn again. Drawing an image with no design record would also replace the admin's own image (APR-08), which the rule keeps. |
| RV120-03 | accepted and fixed | True: only a published target was tested. Added (`RV120-03`): Facebook `publishing` or `unknown`, on its feed or on its story, refuses another day for all again and for one platform, nothing changed; and on the board, a platform starting to go out while `endMoved` makes the new wording: the save is refused with the reason, the revision, the end, the captions and the alt text unchanged (the save checks the post again in its transaction). Both passed at once. |
| RV120-04 | accepted and fixed | True: rewording the alt text could pass `ALT_TEXT_MAX`, as the day by name is longer than "النهارده". The program's own alt text is now built again for the new day by `buildArchiveAltText`, which leaves out its last sectors to fit; an alt text the admin wrote is reworded as the captions are. Test (`RV120-04`, a sector name long enough for 400 characters on its own day): over 400 before, within it now, and the same as before once moved back. |
| RV120-05 | accepted and fixed | True: `docs/architecture/overview.md` still said the end never moves. The sentence now gives the ADR-099 exception (nothing publishing, published or unknown), the end of the latest waiting or approved day, and the `endMoved` wording in the same save; one with a platform out keeps its day. |
