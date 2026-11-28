# مراجعة: الدفعة 27

المراجعة بالقراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV27-01 | عالية | `src/engine/posts/posts.ts:88,498,517,554`؛ `src/program.ts:107-116` | إصلاح RV26-01 لسه ناقص: الـ expiry بيشتغل قبل فتح البورد وكل دقيقة أثناء restore. بوست كان `prepared` في النسخة واتنشر بعدها ممكن يتحوّل لـ `expired` وقت الاسترجاع، فيختفي من القائمة ويتمنع تسجيله بـ `recordPublished`. تسجيله كـ record جديد يسيب الـ target الأصلي موجود، وممكن يرجع `prepared` بتغيير ميعاده ويتنشر تاني بعد done. | الحالات المحددة هي `['prepared', 'approved', 'publishing', 'failed', 'unknown']`؛ بداية البرنامج بتنادي `expire();`؛ وإعادة الجدولة فيها `WHEN 'expired' THEN 'prepared'`. | حافظ على targets المطلوب تسويتها طول restore، أو امنع انتهاءها تلقائيًا لحد التسوية. امنع كمان إحياء target له record منشور لنفس item والمنصة. أضف test يبدأ بنسخة فيها `prepared` ويسترجعها بعد deadline. |
| RV27-02 | عالية | `src/engine/posts/posts.ts:669`؛ `src/engine/posts/actions.ts:45-47`؛ `src/tenders/day-posts.ts:321-340` | منع الـ swap بيحصل بعد اختيار المناقصة وعمل الصورة. لو swap بدأ أثناء restore، واختار item، وبعدها الأدمن سجّل نفس item كمنشور وضغط done أثناء انتظار الصورة، الـ swap هيكمل بنجاح ويحط الـ item المنشور في بوست قابل للنشر. ده بيعدّي حماية RV26-01 وCNT-01. الـ test الجديد بينادي `replaceContent` مباشرة، فمش بيغطي المسار ده. | `const content = await actions.swap(current(id, revision));` بيسبق `posts.replaceContent(...)`؛ والحماية المتأخرة هي `if (content.items !== undefined) noNewWhileRestoring();`. | ارفض الـ swap قبل استدعاء الـ idea، وافحص الحماية داخل الـ queue قبل الاختيار. أضف test يوقف الـ renderer مؤقتًا ويتداخل مع تسجيل item وdone، ويتأكد إن البوست ماخدش item منشور. |
| RV27-03 | متوسطة | `src/tenders/restore-items.ts:13`؛ `src/tenders/site/contract.ts:266-267`؛ `test/restore.test.ts:181` | إصلاح RV26-04 بيرفض IDs صحيحة يقبلها عقد الـ API: الـ parser حاطط حد أقصى 10 أرقام من غير قاعدة مقابلة في العقد أو ADR-029. مثلًا `12345678901` عدد صحيح موجب قابل للتمثيل بدقة، لكنه مش قابل للتسجيل في restore؛ وبالتالي ممكن يتختار تاني بعد done. الـ test الحالي بيثبّت الرفض ده. | الـ parser: `/^[1-9]\d{0,9}$/`؛ العقد: `Number.isInteger(value) && (value as number) > 0`؛ والـ test بيحط `'12345678901'` ضمن `bad`. | وحّد نطاق IDs بين عقد الـ API والـ restore parser، مع الحفاظ على normalization للأرقام العربية والفارسية. أضف test لقبول ID صحيح أطول من 10 أرقام وتسجيله واستبعاده من الاختيار. |

## ما يبدو سليمًا

- RV26-02 مقفول في المسار المُراجع: `recordNotPublished` بيرفض target له platform ID، والزر بيتخفى، وفيه tests للاتنين.
- RV26-03 متغطّي: تسجيل `archive_day` متوصل بالبورد، والـ archive check بيعتبر اليوم المسجّل done.
- RV26-05 متغطّي بـ fault injection عند كتابة event، مع فحص rollback للصفوف وحالة الـ targets.
- تجهيز اليوم والـ archive check بينتظروا أثناء restore، وفيه tests لاستكمالهم بعد done.
- الـ imports المتغيّرة داخل `src/engine` ملتزمة بحدود ADR-017.