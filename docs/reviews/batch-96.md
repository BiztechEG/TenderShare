# مراجعة: الدفعة 96

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV96-01 | متوسطة | [src/engine/comments/calls.ts](/I:/Biztech/Projects/TenderShare-ENG-03/src/engine/comments/calls.ts:18)، [test/hides.test.ts](/I:/Biztech/Projects/TenderShare-ENG-03/test/hides.test.ts) | أي خطأ Telegram فيه عبارة `not found` بيتسجل كأن الرسالة نفسها اتحذفت، حتى لو الخطأ بيقول إن الـchat مش موجود. ده ممكن يخلي تعليق ما اتحذفش يتسجل `gone` من غير تنبيه للـadmin. الاختبار بيغطي «message to delete not found» بس، مش الحالات التانية. | الكود: `err.error_code === 400 && /not found/i.test(err.description)`؛ والـADR بيحدد الحالة بأنها `"message to delete not found"`. | طابق وصف خطأ حذف الرسالة المقصود بدقة، وأضف اختبار لخطأ `chat not found` يتأكد إنه `failed` والـadmin يتبلغ. |
| RV96-02 | متوسطة | [src/engine/comments/hides.ts](/I:/Biztech/Projects/TenderShare-ENG-03/src/engine/comments/hides.ts:64) | حدّ الـ20 بيتطبق قبل تخطي المنصات اللي switch بتاعها مقفول أو إعداداتها ناقصة. لو أقدم 20 تعليق على منصة متوقفة، الاستعلام هيرجع نفسهم كل مرة؛ بالتالي تعليقات المنصات التانية هتفضل مستنية ومش هتوصل للإخفاء. | الاستعلام بينتهي بـ`ORDER BY c.id LIMIT ?`؛ وبعدها الكود بيتخطى المنصة بـ`if (skip.has(c.platform) || !posts.platformSwitches()[c.platform].on) continue;` أو يكمل عند غياب الإعدادات. | خلّي الاستعلام يختار تعليقات المنصات المتاحة حاليًا، أو كمّل جلب دفعات لحد ما تلاقي 20 تعليق قابل للتنفيذ أو تخلص الصفوف. أضف اختبار يثبت إن تعليقات منصة شغالة ما تتعطلش وراء 20 تعليق لمنصة متوقفة. |

## ما يبدو سليمًا

- Facebook بيستخدم `is_hidden=true` وInstagram بيستخدم `hide=true`، والطلبين رايحين كـ`POST`.
- التعليق غير المصنّف أو المصنّف `question` أو `thanks` أو `other` ما بيتسجلش للإخفاء.
- `comment_hides` بيسجل صفًا فريدًا لكل تعليق، والاختبارات بتغطي منع تكرار الإخفاء بعد إعادة الفحص وإعادة التشغيل.
- حالات الانتظار والرفض وفقدان الرد والمحاولات الثلاث، ومفاتيح الإيقاف، لها تغطية اختبارات.
- نقل تصنيف فشل Graph إلى `calls.ts` ظاهر متوافق مع استخدامه في الردود، وحدود الاستيراد المحلي داخل `src/engine/` محفوظة.