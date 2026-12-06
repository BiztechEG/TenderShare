# مراجعة: الدفعة 77

راجعت الـ diff عند `8368d71` والملفات المرتبطة بيه قراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests، ومن غير فتح `.env`.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV77-01 | عالية | `scripts/task-restart.ps1:48–60`؛ `scripts/common.ps1:33` | ممكن الـ restart يسيب البرنامج متوقف والـ task معطّلة. بعد الإيقاف، مسار `DATA_DIR` غير صالح أو فشل قراءة الـ log بيرمي exception قبل `Enable-ScheduledTask`، ومفيش معالجة بتوضح إن التشغيل التلقائي اتعطّل أو بتحاول ترجّعه. | الإيقاف عند `$stopped = @(Stop-TenderShare -TaskName $TaskName)`، وبعده `$logFile = Get-TenderShareLogFile` و`Get-Content`، ثم `Enable-ScheduledTask`. تكوين المسار بيستخدم `[IO.Path]::GetFullPath(...)`. | افحص مسار الـ log قبل الإيقاف، وخلي قراءة التشخيصات غير معطِّلة. احمِ مرحلة التعطيل بمعالجة أخطاء تعيد تفعيل الـ task وتوضح حالة البرنامج الفعلية. |
| RV77-02 | عالية | `scripts/common.ps1:53–55`؛ `scripts/task-remove.ps1:17–19` | تغيير سلوك `task-remove`: لو قتل الـ node فشل، مثلًا بسبب `Access denied`، السكربت بيخفي الخطأ وبيكمل إزالة الـ task ويعلن إن البرنامج اتوقف، رغم إنه ممكن يفضل شغال وينشر. قبل التغيير كان خطأ `Stop-Process` بيوقف الإزالة. | `Stop-Process ... -ErrorAction SilentlyContinue` و`Wait-Process ... -ErrorAction SilentlyContinue`، ثم إضافة الـ PID إلى `$stopped` بلا تحقق؛ والإزالة تطبع `"Stopped and removed '$TaskName'."`. | فرّق بين process انتهت بالفعل وفشل صلاحيات أو timeout. تأكد إن الـ process خرجت قبل تسجيلها كمتوقفة، وامنع إعلان نجاح الإزالة لو لسه موجودة. |
| RV77-03 | متوسطة | `scripts/common.ps1:39–42` | مطابقة الـ process بتبحث عن المسار في أي حتة في command line، مش كـ entrypoint كامل. بالتالي node بتشغّل أداة تانية وواخدة مسار `src\main.ts` كـ argument، أو ملف اسمه `main.ts.other.ts`، ممكن تتقتل بالغلط. المشكلة موجودة في المنطق المنقول وبقت مستخدمة في الـ restart كمان. | `CommandLine.IndexOf($main, [StringComparison]::OrdinalIgnoreCase) -ge 0` | طابق argument التشغيل نفسه وحدوده بعد التعامل مع quoting، مش substring في command line كلها. أضف حالات لأداة بتستقبل المسار وملف بيبدأ بنفس الاسم. |
| RV77-04 | متوسطة | `scripts/common.ps1:25`؛ `scripts/task-restart.ps1:43–45`؛ `src/config.ts:133–135` | الـ restart بيرفض قيم `BOARD_PORT` البرنامج بيقبلها بالفعل، زي `4300.0` أو `004300`، وبيقول غلط إن البرنامج هيرفضها. الاختلاف القديم في تحذير الـ installer بقى دلوقتي مانع لإعادة التشغيل. | السكربت يشترط `'^\\d{4,5}$'`، بينما البرنامج يستخدم `Number(portText)` ثم `Number.isInteger(boardPort)` وحدود الـ port. | وحّد تفسير القيمة مع `src/config.ts`، واختبر القيم المقبولة والمرفوضة بنفس الحالات. |
| RV77-05 | متوسطة | `test/task-scripts.test.ts:14–38`؛ `docs/testing.md §2` | مفيش regression test لسلوك العطل الأساسي. لو اتشالت خطوة قتل الـ node من `common.ps1`، أو اتشال شرط استبعاد الـ PID القديم من restart، الاختبارات الحالية تفضل ناجحة. التجربة اليدوية المسجلة مفيدة، لكنها مش بتحمي من رجوع العطل. | الاختبارات بتتحقق من parsing ووجود النص `Stop-TenderShare -TaskName \$TaskName` وتجميع قراءة الـ port؛ سياسة الاختبار بتقول: “Every bug gets a test that fails before the fix and passes after it”. | أضف اختبار سلوكي بعمليات وهمية أو mocks: إيقاف الـ task يسيب الـ node القديمة، و`/health` بتاعتها يفضل ناجح؛ النجاح لازم يتطلب خروجها وظهور listener جديدة. |

## ما يبدو سليمًا

- المسار الطبيعي بيجمع بين مطابقة listener، واستبعاد الـ PIDs القديمة، ونجاح `/health`.
- وجود الـ task وصلاحية الـ port بيتفحصوا قبل الإيقاف.
- خطوة الإيقاف مشتركة فعلًا بين restart وremove.
- الـ PID القديم بيتحوّل صراحةً إلى `[int]` عند التخزين والاستبعاد.
- تجربة جهاز الأدمن لسه متعلّمة كمعيار غير مكتمل في الكارت.