# مراجعة: الدفعة 4

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV4-01 | متوسطة | `docs/board/cards/02-env.md:52`؛ `docs/testing.md:16` | خطوات اختبار ENV-02 بتغطي نجاح CI بس. مفيش خطوة للتحقق من إعدادات squash-only أو تطبيق شرط المراجعة والموافقة يدويًا، رغم تعليم معيار حماية `main` كمكتمل. نجاح PR #1 لوحده مش بيختبر المعيار ده. | الكارت: “the `checks` job runs and must be green”. سياسة الاختبار: “Every acceptance criterion is covered by an automated test or by a manual step”. | إضافة خطوات يدوية للتحقق إن squash هو خيار الدمج الوحيد، ومراجعة موافقة المشرف ونجاح checks على آخر نسخة قبل الدمج. وإضافة حالة check فاشل للتأكد إن الـ job بيطلع أحمر، من غير دمجها. |

## ما يبدو سليمًا

- CI بيستدعي `run-checks.mjs`، اللي بيقرأ قائمة `delivery.checks` بالترتيب وبيخرج بـ `1` عند أول فشل؛ مفيش تجاهل للفشل في الـ workflow.
- الـ workflow الحالي بيستخدم `pull_request` و`contents: read`، ومفيهوش تمرير secrets أو منح write permissions. [مرجع GitHub للصلاحيات](https://github.blog/changelog/2021-04-20-github-actions-control-permissions-for-github_token/).
- `npm ci` موجود، و`package-lock.json` متتبّع في `main`. مفيش مسار drive بحروف صغيرة مفروض في الـ workflow؛ لكن توافق محتويات الـ lock والتشغيل الفعلي ماتحققوش، التزامًا بنطاق المراجعة.
- ADR-013 و`docs/testing.md` متفقين على إن حماية `main` يدوية، مع الحفاظ على squash ونجاح checks؛ وحدود GitHub Free المذكورة متوافقة مع [توثيق GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets).
- اتقرت الـ diffs المطلوبة وADR-013 الجديد. مفيش ملفات اتعدّلت، ولا builds أو tests أو installs اتشغّلت، ولا ملفات أسرار اتفتحت.