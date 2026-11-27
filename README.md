# TenderShare

برنامج مستقل بيشتغل على جهاز الأدمن: كل يوم بيجيب المناقصات المجانية الجديدة من موقع مناقصات مصر عن طريق API واحد بنفس الشكل في النظام القديم والجديد، ويختار منها، ويكتب الكابشن بالقالب المعتمد، ويعمل التصميمات، ويحطها على بورد للموافقة. بعد موافقة الأدمن (من البورد أو من بوت تليجرام) بينشر في المواعيد المحددة على تليجرام وفيسبوك وإنستجرام بالـ API الرسمي، وعلى صفحة الشركة في لينكدإن وقناة واتساب بمتصفح أوتوماتيك. مفيش حاجة بتتنشر من غير موافقة.

## Run it

Needs Windows, Git and **Node.js 22.18 or later** (an LTS release; the program runs its TypeScript directly).

1. Get the code and install. On the admin's machine install a release tag, never a branch (`docs/process.md` §7); for development, skip the `checkout`:
   ```
   git clone <repository URL> TenderShare
   cd TenderShare
   git checkout v<version>
   npm install
   ```
2. Copy `.env.example` to `.env` and fill it in. `SITE_API_URL` is the site the program reads (the old system today), `SOCIAL_API_SECRET` is the key the site's `.env` holds ([docs/specs/api-contract.md](docs/specs/api-contract.md)). `.env` and the `data/` folder never go to Git.
   For the Telegram approval bot (APR-02): make a bot with BotFather, put its token in `TELEGRAM_BOT_TOKEN`, start the program, send the bot `/start` and read your chat ID in the log (`ignored an update from chat …`), then put it in `TELEGRAM_CHAT_IDS` and start again. Without a token the bot is off and alerts go to the log only.
3. Check and test:
   ```
   npm run typecheck
   npm test
   ```
4. Run it in a terminal: `npm start`. It prints `TenderShare <version> started` and the approval board opens at **http://127.0.0.1:4300** and `/health` answers (`BOARD_PORT` changes the port). The board opens only on this machine. `Ctrl+C` stops it. Logs are in `data/logs/`, including the reason when the settings in `.env` are wrong and it does not start.
5. Start it with Windows, hidden, as the logged-in admin (ADR-009):
   ```
   powershell -ExecutionPolicy Bypass -File scripts\task-install.ps1 -StartNow
   ```
   It starts at logon and, if it stops, again within 5 minutes. To stop and remove it: `powershell -ExecutionPolicy Bypass -File scripts\task-remove.ps1`. Stopping the task alone is not enough: it leaves node running and the 5-minute repeat starts it again. So before running `npm start` by hand, run `task-remove.ps1`, and afterwards `task-install.ps1` again.

Before a pull request: `node tools/checks/run-checks.mjs` runs every check (`--list` shows them; `docs/testing.md` §4).

## Where things are

| Path | What |
|---|---|
| `NEXT.md` | Where work stopped and what comes next |
| `docs/` | Requirements, plan, decisions (ADR), architecture, board, reviews ([docs/README.md](docs/README.md)) |
| `src/` | The program (`main.ts` starts it) |
| `test/` | Vitest tests, named with requirement IDs |
| `scripts/` | Windows logon task install and removal |
| `tools/board/` | Board generator: `node tools/board/build-board.mjs`, then open `docs/board/board.html` |
| `tools/review/` | Independent review batches |
| `CHANGELOG.md` | What changed in each release |

## How we work

See [docs/process.md](docs/process.md).
