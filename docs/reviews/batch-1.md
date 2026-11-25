# مراجعة: الدفعة 1

راجعت الـ diff وملفات `ENV-01-skeleton` مباشرة، من غير checkout أو تعديل ملفات أو تشغيل builds أو tests. أرقام السطور تخص الـ branch.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV1-01 | متوسطة | `scripts/task-remove.ps1:11–17` | فيه race أثناء الإزالة: الـ repeating trigger بيفضل مفعّل لحد آخر خطوة. لو اشتغل بعد حصر عمليات Node أو قتلها، ممكن يبدأ process جديد يفضل شغال بعد إزالة الـ task. | `Stop-ScheduledTask -TaskName $TaskName` وبعد تنظيف العمليات: `Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false` | عطّل الـ task الأول، وبعدها وقّفه ونضّف عملياته وأزله. ضيف تحقق من الإزالة وقت اقتراب الـ repeating trigger. |
| RV1-02 | متوسطة | `src/config.ts:61`؛ `.gitignore:6`؛ `test/config.test.ts:34–35` | تغيير `DATA_DIR` لفولدر جوه المشروع زي `other` مقبول، لكن الفولدر ده مش ignored. ده يسمح بدخول بيانات التشغيل، ولاحقًا browser profiles، في Git رغم القيد الصريح في `CLAUDE.md`. | `DATA_DIR: 'other'` مقبول في الـ test؛ الإعداد يستخدم `path.resolve(rootDir, value('DATA_DIR') ?? 'data')`؛ والـ ignore هو `data/` بس. | اسمح بمسار داخل `data/` أو خارج الـ repository، أو ارفض المسار الداخلي غير المحمي. ضيف test للحالة دي ووضّح القيد في `.env.example`. |
| RV1-03 | متوسطة | `src/config.ts:38–39` | فحص `SITE_API_URL` بيتأكد من بداية النص بس. قيم زي `http://host:abc` أو `http://[broken` بتعدّي رغم إنها URLs غير صالحة، فالإعداد الغلط مش بيتكشف وقت التحميل وهيكسر استخدام الـ API بعدين. | `!/^https?:\/\/[^/\s]+/.test(siteApiUrl)` | استخدم `new URL()` داخل `try/catch` مع فحص البروتوكول. ضيف tests للـ host والـ port غير الصالحين؛ الـ test الحالي بيرفض بس قيمة بدون scheme. |
| RV1-04 | متوسطة | `src/main.ts:20–28`؛ `scripts/task-install.ps1:15–16` | لو الإعدادات ناقصة أثناء التشغيل المخفي، رسالة الخطأ بتروح للـ console بس، قبل إنشاء الـ logger. الـ task هيفضل يعيد المحاولة من غير تشخيص محفوظ يقدر المستخدم يراجعه. | `console.error(err.message); process.exit(1);` قبل `const log = createLogger(config.dataDir);`، والتشغيل بـ `--headless`. | وفّر مكان ثابت لتسجيل أخطاء startup أو capture لـ stderr، واذكره في README. غطّي التشغيل بإعداد ناقص والتحقق من حفظ السبب. |
| RV1-05 | متوسطة | `README.md:26`؛ `scripts/task-remove.ps1:12` | تعليمات التشغيل اليدوي بتقول توقّف الـ task بس، مع إن الكود نفسه موثّق إن ده بيسيب Node شغال؛ بالتالي `npm start` هيفشل بسبب الـ port. وكمان الـ repeating trigger مش بيتلغى بمجرد الإيقاف. | README: `Stop the task before running npm start by hand`؛ السكريبت: `Stopping the task ends conhost but not the node process it started`. | وجّه المستخدم صراحةً لتشغيل `task-remove.ps1` قبل التشغيل اليدوي، أو وفّر خطوات تعطيل وتنظيف كاملة، وبعدها خطوات إعادة التفعيل. |
| RV1-06 | متوسطة | `README.md:9–13`؛ `docs/process.md` §7 | خطوات تجهيز جهاز جديد بتثبّت الـ default branch مباشرة، من غير اختيار release tag، وده مخالف لقاعدة التثبيت المعتمدة وممكن يسلّم نسخة غير معتمدة. | `git clone <repository URL> TenderShare` ثم `npm install`؛ والـ process بيقول: `The tag is what is installed; never install from an untagged working tree.` | ضيف خطوة اختيار tag معتمد قبل التثبيت، وميّز إعداد جهاز التشغيل عن checkout التطوير. |

## ما يبدو سليمًا

- الـ board بيستخدم `127.0.0.1` صراحةً في `listen`، مطابق لـ ADR-010.
- سكريبت التثبيت فيه logon trigger وtrigger كل 5 دقايق، مع `IgnoreNew` وبدون execution time limit.
- التشغيل بيستخدم `conhost --headless` تحت حساب المستخدم بـ `Interactive` و`Limited`.
- إعدادات TypeScript مناسبة للتشغيل المباشر: `noEmit` و`erasableSyntaxOnly` وstrict checks.
- `delivery.checks` مطابق لـ `docs/testing.md` §4، وفيه tests للإعدادات الأساسية و`/health` و`ENTITY_NAME_MODE`.