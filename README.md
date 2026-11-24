# TenderShare

برنامج مستقل بيشتغل على جهاز الأدمن: كل يوم بيجيب المناقصات المجانية الجديدة من موقع مناقصات مصر عن طريق API واحد بنفس الشكل في النظام القديم والجديد، ويختار منها، ويكتب الكابشن بالقالب المعتمد، ويعمل التصميمات، ويحطها على بورد للموافقة. بعد موافقة الأدمن (من البورد أو من بوت تليجرام) بينشر في المواعيد المحددة على تليجرام وفيسبوك وإنستجرام بالـ API الرسمي، وعلى صفحة الشركة في لينكدإن وقناة واتساب بمتصفح أوتوماتيك. مفيش حاجة بتتنشر من غير موافقة.

## Run it

Needs Git and Node.js 18 or later (the board and the checks run on Node).

To be written with ENV-01.

Before a pull request: `node tools/checks/run-checks.mjs` runs every check (`--list` shows them; `docs/testing.md` §4).

## Where things are

| Path | What |
|---|---|
| `NEXT.md` | Where work stopped and what comes next |
| `docs/` | Requirements, plan, decisions (ADR), architecture, board, reviews ([docs/README.md](docs/README.md)) |
| `tools/board/` | Board generator: `node tools/board/build-board.mjs`, then open `docs/board/board.html` |
| `tools/review/` | Independent review batches |
| `CHANGELOG.md` | What changed in each release |

## How we work

See [docs/process.md](docs/process.md).
