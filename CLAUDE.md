# CLAUDE.md: TenderShare

برنامج مستقل بيشتغل على جهاز الأدمن: كل يوم بيجيب المناقصات المجانية الجديدة من موقع مناقصات مصر عن طريق API واحد بنفس الشكل في النظام القديم والجديد، ويختار منها، ويكتب الكابشن بالقالب المعتمد، ويعمل التصميمات، ويحطها على بورد للموافقة. بعد موافقة الأدمن (من البورد أو من بوت تليجرام) بينشر في المواعيد المحددة على تليجرام وفيسبوك وإنستجرام بالـ API الرسمي، وعلى صفحة الشركة في لينكدإن وقناة واتساب بمتصفح أوتوماتيك. مفيش حاجة بتتنشر من غير موافقة، إلا لو `APPROVAL=off`: ساعتها البرنامج بيوافق لوحده والأدمن بيوصله كل بوست بزرار يمسحه.

## Current phase and hard rules

- The current phase, what is allowed in it and what comes next are in `NEXT.md` (session start) and `docs/plan.md` (phases and gates).
- **Commit only when the supervisor asks.** Commit messages are in English and start with the card ID (`ORD-01: …`; several cards: all their IDs; board or `NEXT.md` upkeep alone: `docs:`; kit tools update (`/devflow:update`): `chore:`).
- **No work outside the board.** A new request is recorded in `docs/requirements.md` with an ID first, then gets its card (`/devflow:request`). Work found while doing a card becomes its own card (`/devflow:card`), not a hidden extra.
- **Decisions are recorded the moment they are made** as an ADR in `docs/adr/` (`/devflow:decision`). Never rewrite an accepted ADR: supersede it with a new one.
- **Independent review:** finished work goes to the reviewer set in `.project/config.json` (`/devflow:review`). The reviewer only reads; Claude triages the findings in `docs/reviews/triage.md` and applies the accepted fixes.
- **Effort follows the task:** invoke `devflow:deep` first for a hard task (design, a hidden bug, security, migration, a large refactor) and `devflow:quick` first for a small one (a wording edit, a rename, a short question).

## Roles

- The **supervisor** (the user) directs, decides, reviews and approves; talks to the client.
- **Claude** implements everything: analysis, design, code, tests, docs and board updates. With every card: what changed, where, and how to test it.

## Communication

<!-- lang:ar-eg -->
- **Every message to the supervisor is in Arabic (Egyptian, plain), with English technical terms. No exceptions:** progress updates, questions and especially the end-of-task summary (what changed, where, how to test).
- Only file contents, code and commit messages are in English.
- Review reports (`docs/reviews/batch-N.md`) and the board page are in Arabic too (`replyLanguage: ar-eg` in `.project/config.json`).
- Pending decisions are asked as option questions (AskUserQuestion) in Arabic, with a recommended option first.
- Explain every change for someone who can read code but did not write it: what, where, and how to test it.
<!-- /lang -->

## Workflow

The full process is in `docs/process.md`. In short:

1. **Start of session:** read `NEXT.md`, then run `node tools/board/build-board.mjs` for the next card.
2. **Start a card:** set `status: in-progress`, add `[start]` to its log, create the branch `<card-id>-slug`.
3. **While working:** log `[issue]` or `[note]` when it happens; record decisions as ADRs at once.
4. **Finish a card:** tests as `docs/testing.md` says, `node tools/checks/run-checks.mjs` passes, docs updated, `[done]` log line (what was done, files, how to test), `status: review`, both in the card's commit, end-of-task summary (`/devflow:summary`).
5. **Pull request and review:** `/devflow:pr open <ID>`, then `/devflow:review` on its diff; triage; fix; `/devflow:pr merge <ID>` after the supervisor approves.
6. **End of session:** `/devflow:handoff` rewrites `NEXT.md`.
7. **Release:** `/devflow:release` adds the `CHANGELOG.md` section and the tag.

## Source of truth: `docs/`

| File | Purpose |
|---|---|
| `NEXT.md` | Where we stopped and what comes next. Short; rewritten each session |
| `docs/process.md` | How work flows, statuses, definition of ready and done, pull requests |
| `docs/testing.md` | What is tested, with which tools, and the checks before a pull request and a merge |
| `docs/requirements.md` | All requirements with stable IDs (`ORD-01`) |
| `docs/plan.md` | Phases, deliverables, gates |
| `docs/adr/` | One file per decision (`ADR-001`) |
| `docs/architecture/` | Architecture notes |
| `docs/board/cards/` | The board (`node tools/board/build-board.mjs`) |
| `docs/reviews/` | Review batches and their triage |

Format of every file: `docs/conventions.md`.

## Stack

- Node.js LTS with TypeScript (ADR-002)
- Runs on the admin's Windows machine as a background service (ADR-002)
- SQLite for posts, their states and the publish log
- Playwright: HTML template → PNG, and the browser publishers (LinkedIn company page, WhatsApp channel)
- Site data only through `GET /api/social/tenders` ([docs/specs/api-contract.md](docs/specs/api-contract.md), ADR-003)
- Board: Fastify, server-rendered HTML and htmx, on localhost only (ADR-010)
- Telegram: grammY; tests: Vitest; scheduling: croner plus post times in SQLite (better-sqlite3); started at logon by Task Scheduler (ADR-009)

## Non-negotiable constraints

- **Nothing is published without the admin's approval** (ADR-003, APR-03), unless `APPROVAL` is `off` (posts) or `REPLY_APPROVAL` is `off` (replies to comments and messages): then they go out by themselves and the admin gets each with a delete button (ADR-073, ADR-075, APR-15, ENG-02).
- **Numbers and dates come only from the API**, never typed or generated (ADR-003).
- **No connection to a site database.** Site data only through the API contract (ADR-003).
- **Every site change is made in both systems:** the old one (`I:\wamp64\www\Laravel6`) first, then the same way in the new one (`F:\Biztech\Projects\Tender\TenderEgypt`); both answers stay identical (ADR-003).
- Secrets (tokens, keys, browser profiles) live in `.env` and the ignored data folder, never in Git or in a chat.
- All times are `Africa/Cairo`.

## Code conventions

- The engine (`src/engine/`) imports no local file outside its folder: not the tender idea (`src/tenders/`), not `src/config.ts` or `src/log.ts`; `main` hands it the settings and a logger. A test checks it (ADR-017).
- Keep it simple: no extra layers, patterns or packages without a reason recorded in an ADR.
- Comment only non-obvious logic.
- TypeScript runs directly on Node (type stripping, Node >= 22.18); `tsc` only checks. Use erasable syntax only (no `enum`, no `namespace`, no constructor parameter properties) and import local files with their `.ts` extension.
- `strict` and the unused-code checks are on in `tsconfig.json`; a type error fails the checks.
- Settings come from `.env` through `src/config.ts`; a new setting goes there, in `.env.example` and in its test.
- Times are Cairo time: `src/main.ts` sets `TZ` before anything else.
- Tests as `docs/testing.md` says: every rule of a requirement, with the requirement ID in the test name or attribute; every bug gets a failing test first.
- Never commit secrets or client data. Client files and backups live outside the repo or in ignored folders.

## Commands

- Install: `npm install` (install scripts are off in `.npmrc`, ADR-019), then `npx playwright install chromium`; settings: copy `.env.example` to `.env`
- Run: `npm start` (board on `http://127.0.0.1:4300`, `/health` answers)
- Type check: `npm run typecheck`; tests: `npm test` (`npm run test:watch` while working)
- Start at logon: `powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow`; remove: `scripts\task-remove.ps1`
- Restart after a `.env` change (FIX-15): `powershell -ExecutionPolicy Bypass -File scripts\task-restart.ps1`; it says the program runs only when `/health` answers from a new process. Ending the task in Task Scheduler leaves the program running with the old settings
- Contract check between the two systems (SRC-03): `npm run contract:check -- --since YYYY-MM-DD --date YYYY-MM-DD` (`CHECK_*` settings in `.env`)
- Log the program's browser in to LinkedIn or WhatsApp once, with the program stopped (PUB-04, PUB-05, ADR-040): `npm run browser:login -- linkedin` (or `whatsapp`)
- Feed image samples: `npm run feed:samples` (PNGs in `data/samples/`)
- Sector image library (CNT-04): `npm run images:check` lists what `assets/sectors/` still lacks
- Board: `node tools/board/build-board.mjs` (prints the next card; `--check` validates only)
- Checks before a pull request and a merge: `node tools/checks/run-checks.mjs` (`--list` shows them; they live in `.project/config.json` → `delivery.checks`)
- Review batch: `/devflow:review` (runs `bash tools/review/run-review.sh <n…>`; Codex usage: `node tools/review/usage.mjs`)
