# مراجعة: الدفعة 47

راجعت `git diff HEAD` على فرع `FIX-06-fallback-log-test`. المراجعة قراءة فقط؛ ما شغّلتش builds أو tests أو installs، وما فتحتش بيانات التشغيل أو ملفات الأسرار.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV47-01 | منخفضة | `test/program.test.ts:43–46,191` | الـ test بقى بيقرأ كل ملفات الـ log الحقيقية بالكامل. ده بيربط نجاحه بحالة بيانات التشغيل وصلاحيات قراءتها؛ ملف غير قابل للقراءة يخليه يفشل رغم سلامة العزل، وحجم الـ logs يزود استهلاك الذاكرة. كمان بيتعارض مع اعتماد الاختبارات على بيانات synthetic فقط في `docs/testing.md` §3. | `linesNaming(path.join(rootDir, 'data', 'logs'), file)`، وداخلها `readFileSync(path.join(logsDir, name), 'utf8')` لكل اسم راجع من `readdirSync`. | احذف قراءة الـ logs الحقيقية، واعتمد على إثبات وجود رسالة الخطأ في الـ temporary root. أي تحقق إضافي من عدم تغيير ملفات يبقى على fixtures مؤقتة مملوكة للاختبار. |

## ما يبدو سليمًا

- الـ assertion في سطر 190 بيثبت وجود سبب الخطأ في ملف داخل fallback `data/logs`، مش مجرد ظهوره في `stderr`.
- `main.ts` بيحسب الـ fallback من `import.meta.url`؛ استخدام العلمين بيحافظ على مسار الـ temporary root مع تحميل نفس ملفات الكود والـ dependencies المرتبطة. [توثيق Node](https://nodejs.org/api/cli.html#--preserve-symlinks).
- الـ cleanup بيستخدم `rmSync` على المجلد المؤقت؛ التعامل المعتاد مع الـ junctions والـ symlinks بيحذف الرابط، من غير اجتياز محتويات الهدف. [تنفيذ Node 22](https://raw.githubusercontent.com/nodejs/node/v22.18.0/lib/internal/fs/rimraf.js).
- مفيش تغيير في program code أو مكان fallback الحقيقي؛ الـ diff محصور في الاختبار والكارت.
- الـ CI المسجّل فعليًا هو Windows، وفق `.github/workflows/checks.yml:20` وADR-012؛ مفيش Linux job في الملف الحالي.