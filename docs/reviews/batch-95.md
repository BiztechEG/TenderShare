# مراجعة: الدفعة 95

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV95-01 | متوسطة | [src/engine/comments/replies.ts](/I:/Biztech/Projects/TenderShare-ENG-02/src/engine/comments/replies.ts:291) | فحص `kill switch` ومفتاح المنصة بيحصل قبل `claim` ثم `client.send`. لو المفتاح اتقفل بعد الفحص وقبل طلب المنصة، الرد ممكن يتبعت رغم إن ADR-079 بيشترط إعادة قراءة المفتاحين قبل كل إرسال، و`graph.ts` عنده `goOn` لنفس نوع السباق في النشر. | `if (stopped || posts.killSwitch().on) return;` ثم `if (skip.has(r.platform) || !posts.platformSwitches()[r.platform].on) continue;` وبعدها `await client.send(...)` | أضف فحصًا أخيرًا متزامنًا للمفتاحين عند حد الإرسال، واختبر تغيير المفتاح بين الفحص وطلب المنصة. |
| RV95-02 | منخفضة | [test/replies.test.ts](/I:/Biztech/Projects/TenderShare-ENG-02/test/replies.test.ts:507) | اختبار حذف Meta يغطي Facebook فقط؛ مفيش اختبار يثبت إن حذف رد Instagram يستعمل `DELETE` على ID الرد بالطريقة المتوقعة. ده يسيب مسارًا مطلوبًا في ADR-079 بلا اختبار مباشر، رغم إن اختبارات الإرسال بتغطي Instagram. | الموجود: `"Facebook's reply is deleted by its ID..."`؛ واختبار الإرسال يذكر Instagram عند السطر 525، من غير اختبار حذف له. | أضف اختبار حذف Instagram يتحقق من الطلب، الـ ID، وتحديث حالة الرد. |

## ما يبدو سليمًا

- قيد `UNIQUE` على `comment_id` مع `INSERT OR IGNORE` يمنع إنشاء ردين للتعليق؛ والرد المتروك في `sending` يتحول إلى `unknown` بدل إعادة إرساله تلقائيًا.
- حسم الموافقة والتخطي والرد المكتوب من الأدمن مشروط بحالة الرد الحالية في قاعدة البيانات، فيحد من أثر ضغطات الأدمن المتزامنة.
- `checkReply` يفحص الروابط والأرقام والتواريخ والطول واللغة قبل حفظ رد الـ AI للنشر، وتعليمات الـ prompt تصف نص التعليق بوضوح على أنه مدخل غير موثوق.
- مسارات فشل الإرسال تفرّق بين `NotReached` و`Refused` والنتيجة المجهولة؛ واختبارات Telegram وMeta تغطي التصنيفات.
- `src/engine/comments/replies.ts` يستورد ملفات محلية من `src/engine/` فقط؛ ومسارات الحذف تستخدم `deleteMessage` في Telegram و`DELETE` في Meta.