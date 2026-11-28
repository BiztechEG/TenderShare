# مراجعة: الدفعة 31

راجعت الـ diff للـ commit الواحد وملفات السياق والـ ADRs المرتبطة. المراجعة قراءة فقط؛ ما اتعدّلش أي ملف وما اتشغّلتش builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV31-01 | عالية | `src/engine/publish/facebook.ts:50–55` | خطأ قراءة الـ response body ممكن يتحسب «الطلب ما وصلش»، رغم إن الـ headers وصلت بالفعل. لو `response.text()` فشل بكود زي `EHOSTUNREACH`، الكود بيرمي `NothingPublished` والـ engine يعيد النشر؛ مع إن البوست ممكن يكون اتنشر. ده يخالف ADR-016. | `text = await response.text();` داخل نفس الـ `try`، وبعده في الـ `catch`: `if (code) throw new NothingPublished(...)` | افصل أخطاء قراءة الـ body عن أخطاء بدء الاتصال؛ أي فشل بعد استلام response يبقى `unknown`. أضف test يستقبل response ثم تفشل قراءة الـ body، ويتأكد إن مفيش retry. |
| RV31-02 | عالية | `src/config.ts:176`؛ `src/main.ts:38` | لو الـ token اتلصق بالغلط في `FACEBOOK_GRAPH_VERSION`، رسالة الإعدادات بتكرره كامل، و`main` بيكتبه في الـ log. الحماية الموجودة للـ Page ID مش مطبقة على الـ version، بعكس ADR-034. | رسالة التحقق بتحتوي على `got "${graphVersion}"`، و`main` بينفّذ `fallbackLog().error(err.message)` | احذف قيمة الإعداد من رسالة الخطأ. أضف test يحط token وهمي في الـ version ويتأكد إنه مش موجود في رسالة `ConfigError`. |
| RV31-03 | عالية | `README.md:20،25` | تعليمات التشغيل بتطلب إبقاء التطبيق في development mode، وبتكتفي باختبار النشر من حساب الأدمن. ده ممكن ينجّح الاختبار بينما الجمهور مش شايف البوست؛ توثيق Meta بيقيّد ظهور الـ Feed stories لغير أصحاب أدوار التطبيق في الوضع ده. [توثيق Meta](https://developers.facebook.com/docs/apps/managing-development-cycle) | `Keep it in development mode: only its admins use it.`؛ واختبار القبول: `check it is on the page` | وضّح الانتقال إلى Live mode ومتطلباته قبل التشغيل الفعلي، وأضف خطوة اختبار ظهور البوست بحساب عادي مالوش role في التطبيق. |
| RV31-04 | متوسطة | `src/engine/publish/facebook.ts:29،64،76` | رد Meta بيتقصّ قبل إخفاء الـ token. لو الـ token عابر حدّ الـ 200 حرف، جزء منه هيفضل في رسالة الخطأ ويتخزن ويتبعت في التنبيه؛ لأن `hide` بيستبدل التطابق الكامل فقط. الـ tests الحالية مش بتغطي الحالة دي. | `text.split(token).join('<token>')` مع `hide(... ${text.slice(0, 200)})` | اعمل redaction للرد الكامل قبل القصّ. أضف test للـ token عند حدّ القصّ، وتأكد إن ولا جزء منه وصل للخطأ أو الـ log أو التنبيه. |

## ما يبدو سليمًا

- الـ multipart request بيستخدم `source` و`message` و`published=true`، والـ token في الـ body، بما يتفق مع [Page Photos API](https://developers.facebook.com/docs/graph-api/reference/page/photos/).
- مسارات 5xx والـ timeout والنجاح من غير ID بتطلع `unknown`؛ وفيه test لتجنب إعادة النشر بعد 5xx.
- الـ wiring بيستخدم دورة النشر المشتركة، والـ imports المحلية الجديدة جوه الـ engine ملتزمة بـ ADR-017.
- استخراج page token من long-lived user token صحيح من حيث عدم وجود تاريخ انتهاء ثابت، مع بقاء احتمالات إلغائه. [توثيق Meta](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
- اختبار الصفحة الحقيقي لسه معلَّم عليه إنه منتظر، وخطواته موجودة؛ مش متقدّم باعتباره اختبار اتنفّذ ونجح.