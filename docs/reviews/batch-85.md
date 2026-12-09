# مراجعة: الدفعة 85

راجعت الـ diff عند commit `34378ba` والسياق المطلوب بالقراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests أو installs، ومن غير فتح ملفات أسرار أو بيانات عميل.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV85-01 | متوسطة | `test/task-scripts.test.ts:65–67` | اختبار ترتيب الـ timeouts ممكن ينجح مع رجوع المشكلة الأصلية: لو اتشال `PARSE_TEST_LIMIT_MS` من تسجيل اختبار الـ parse، هيرجع للـ default البالغ 5 ثواني، لكن اختبار الحماية هيفضل ناجح لأنه بيقارن constants بس. ونفس المشكلة لو اتشال `timeout` من الـ spawn. | `expect(PARSE_TEST_LIMIT_MS).toBeGreaterThan(POWERSHELL_LIMIT_MS);`؛ الربط الفعلي منفصل في سطر 47: `PARSE_TEST_LIMIT_MS`، وسطر 36: `timeout: POWERSHELL_LIMIT_MS`. | افحص الـ timeout الفعلي لاختبار الـ parse، زي استخدام `task.timeout` في FIX-12، وكمان تحقّق إن خيارات الـ spawn الفعلية فيها الحد المطلوب. لازم اختبار الحماية يفشل لو أي ربط منهم اتشال. |

## ما يبدو سليمًا

- الحدود المطبّقة حاليًا سليمة: PowerShell عند 30 ثانية، واختبار الـ parse عند 40 ثانية.
- الـ parse errors بتخرج عبر `Write-Output` وبتوصل للـ assertion من `stdout`؛ والاختبار الجديد بيستخدم script مكسور فعليًا.
- المسارات محاطة بـ single quotes، والـ apostrophe داخلها بيتعمل له escaping.
- `finished()` بيرفض أخطاء التشغيل والـ signals والـ exit status غير الصفر، وبيضمّن السبب و`stderr`.
- الـ temp folder الجديد بيتشال داخل `finally`، والـ diff ما غيّرش حدود الاختبارات القديمة التانية.