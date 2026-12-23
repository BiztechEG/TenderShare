# مراجعة: الدفعة 117

المراجعة قراءة فقط؛ ماعدّلتش ملفات وماشغّلتش builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV117-01 | متوسطة | `test/linkedin-comments.test.ts:73`؛ `test/linkedin.test.ts:39` | الـ guard بيعتمد على وصول `response` أو `requestfailed`، ومش بيسجّل بداية الطلب. طلب خارجي يفضل معلّق لحد إغلاق الـ context ممكن يفلت لو الإغلاق حصل من غير وصول الحدثين للـ listener؛ وبالتالي نجاح الاختبار مش ضمان إن مفيش request خرج. | `context.on('response', (response) => check(response.request()));` و`context.on('requestfailed', check);`؛ والـ assertion بيقرأ بس `leaked.splice(0)`. | سجّل طلبات HTTP(S) من حدث `request`، وبعد انتهاء الـ routes وقفل الـ context قارنها بالطلبات اللي الـ fake تعامل معاها. أضف regression test بطلب معلّق، مع حالة `route.abort` للتأكد إنها ماتتحسبش leak. |
| RV117-02 | متوسطة | `test/linkedin-comments.test.ts:122`؛ `src/engine/publish/linkedin.ts:93` و`:97` | اختبار ENG-04 مبقاش يثبت إن عنوان `/checkpoint/` **لوحده** بيوقف LinkedIn. الـ fake الجديد بيجمع العنوان مع heading مطابق؛ لو فحص العنوان اتشال أو اتعطّل، الاختبار هيفضل ينجح عن طريق الـ heading. ده بيضعف تغطية قاعدة مستقلة في ADR-083. | الـ fake فيه `history.replaceState(null, '', '/checkpoint/challenge/test')` ومعاه `<h1>Let’s do a quick security check</h1>`؛ والكود عنده مساران مستقلان: `where.startsWith('/checkpoint/')` و`page.getByRole('heading', { name: BLOCK_HEADINGS.check })`. | خلّي حالة العنوان تستخدم body فاضي أو heading محايد، مع الاحتفاظ بفحص إطفاء المنصة والتنبيه. اختبار الـ heading الموجود في `test/linkedin.test.ts` يفضل يغطي المسار التاني. |

## ما يبدو سليمًا

- `history.replaceState` بيحافظ على عنوان الـ checkpoint من غير HTTP redirect أو navigation إضافي.
- الـ guard متوصل بالـ `BrowserContext`، فبيشمل popups التابعة لنفسه؛ [توثيق Playwright](https://playwright.dev/docs/api/class-browsercontext) بيأكد إنها بتشارك الـ context.
- `answered.add(route.request())` بيحصل قبل `route.abort('timedout')`، فحالة الفشل المقصودة دي مش بتتحسب leak.
- اختبار ENG-04 لسه بيتحقق من إطفاء LinkedIn، التنبيه، منع فتح متصفح تاني، وعدم تنفيذ delete.
- مالقيتش HTTP redirect مشابه في باقي browser fakes تحت `test/`؛ الـ `302` المتبقي في `contract-check.test.ts` هو `Response` mock، مش Playwright route.