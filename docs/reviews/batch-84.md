# مراجعة: الدفعة 84

راجعت الـ diff عند `0ebeebd` والملفات المرتبطة بالقراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests أو installs.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV84-01 | متوسطة | `src/engine/publish/whatsapp.ts:99،118–126` | غياب الـ selectors الإنجليزية بيتصنف `PageDidNotOpen` حتى لو الصفحة فتحت فعلًا لكن اللغة أو شكل الصفحة اتغيّر. صفحة chats أو login بلغة تانية هتدخل reload ثم retry، بدل الفشل النهائي والتنبيه المناسب. ده أوسع من استثناء ADR-067، اللي بيطلب معاملة الحالة غير المؤكدة كفشل بعد فتح الصفحة. | `channels.or(page.getByText(WHATSAPP_UI.login)).first()` ثم `await loaded.waitFor({ timeout: waits.load })`؛ الـ catch بيرمي `new PageDidNotOpen(...)`، وفحص اللغة موجود بعده. | ما تعتبرش غياب selectors دليل كافي إن الصفحة مافتحتش. افصل تحميل الصفحة عن التعرف على واجهتها، وخلي الحالة غير المؤكدة `NothingPublished`. ضيف test بصفحة مفتوحة وأسماء أزرار متغيّرة أو مترجمة. |
| RV84-02 | متوسطة | `src/engine/publish/publisher.ts:207،219–228` | لو وقت البوست انتهى أثناء انتظار retry، أو تسجيل الـ retry فشل، الـ target بيتسجل `failed` من غير رابط الـ screenshot الموجودة في `PageDidNotOpen`، والتنبيه كمان بيفقدها. ده بيفقد دليل التشخيص المطلوب في ADR-042. | المسارين بيستخدموا `{ state: 'failed', error: why }`؛ استخراج `err.screenshot` بيحصل لاحقًا عند السطر 228، بعد خروج المسارين. | استخرج الـ screenshot قبل فرع الانتظار، ومرّرها للحفظ والتنبيه عند الفشل النهائي. ضيف assertions على screenshot الـ target والتنبيه في اختبارات انتهاء الوقت وفشل تسجيل retry. |
| RV84-03 | منخفضة | `test/retries.test.ts:132–140` | اختبار «5 minutes by default» ما بيختبرش مدة الـ default فعلًا؛ ممكن ينجح لو ربط الـ default أو مدة الانتظار الفعلية اتغيّروا غلط. ده سايب قاعدة الـ 5 دقائق من غير تحقق فعلي حسب `docs/testing.md` §2. | `expect(BROWSER_RETRY_WAIT_MS).toBe(300_000)`، لكن التشغيل بيستخدم `browserWait: 60_000`، وبعده `stop()` بعد 20 ms. | استخدم fake timers مع حذف override المدة؛ اتأكد إن مفيش محاولة تانية قبل 300,000 ms وإنها تبدأ عندها. خلّي اختبار stop منفصل. |

## ما يبدو سليمًا

- الـ browser retry محدود بمحاولة إضافية واحدة، ومسار API retries محافظ على سلوكه.
- `posts.retry` بيفحص الـ kill switch والـ platform switch وصلاحية وقت البوست قبل إعادة المحاولة.
- التوقف أثناء انتظار retry بيرجع الـ target إلى `approved`.
- إعادة تغليف `PageDidNotOpen` في الناشرين بتحافظ على نوعه وبتضيف الـ screenshot؛ و`MayHavePublished` بيفضل `unknown` من غير retry.
- الـ imports المحلية في ملفات الـ engine المتغيّرة كلها داخل `src/engine/`.