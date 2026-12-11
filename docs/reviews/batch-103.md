# مراجعة: الدفعة 103

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV103-01 | متوسطة | [src/engine/publish/instagram.ts](/I:/Biztech/Projects/TenderShare-FIX-20/src/engine/publish/instagram.ts:101)، [src/engine/publish/publisher.ts](/I:/Biztech/Projects/TenderShare-FIX-20/src/engine/publish/publisher.ts:350) | `afterRefusal` بينتظر بـ`setTimeout` خارج آلية الإيقاف في `publisher.stop()`. لو البرنامج اتوقف أثناء الانتظار، `stop()` هيفضل مستني لحد ما تخلص كل الـlooks والـfetches؛ ده ممكن يوصل لـ110 ثانية انتظار، بعكس سلوك إيقاف الانتظار الموثق. | `"await new Promise((resolve) => setTimeout(resolve, wait))"`؛ و`stop()` بيقطع فقط `waits` المسجلة عند الناشر. | اربط انتظار الـlooks بإشارة إيقاف قابلة للإلغاء، واختبر إن `stop()` ينهيها بسرعة من غير ما يبدأ `media_publish` تاني. |
| RV103-02 | متوسطة | [src/engine/publish/instagram.ts](/I:/Biztech/Projects/TenderShare-FIX-20/src/engine/publish/instagram.ts:105)، [test/instagram.test.ts](/I:/Biztech/Projects/TenderShare-FIX-20/test/instagram.test.ts:245) | اختيار الـstory بيعتمد على وجود story واحدة فقط في الحساب من وقت المحاولة، من غير مطابقة للـimage أو أي علامة تخص الـtarget. لو story تانية اتنشرت بالتوازي خلال نفس الفترة، ممكن اللينك الغلط يتسجل كأنه نتيجة المحاولة المرفوضة. اختبار الـstory الحالي بيغطي نتيجة منفردة بس. | `"story: its only story"`؛ والفلترة في الكود بتشترط `timestamp` فقط للـstory. | أضف مطابقة تميّز الـstory المقصودة لو Meta بتوفر بيانات مناسبة؛ وإلا خَلّي وجود story حديثة من غير تطابق إضافي يؤدي إلى `unknown`. أضف اختبارًا فيه story أخرى متزامنة. |

## ما يبدو سليمًا

- رفض `media_publish` ما بيرجعش كـ`NothingPublished`، فمسار إعادة المحاولة المعتاد مش هيعيد إرسال الطلب.
- عدم العثور على منشور بيؤدي إلى خطأ عادي؛ ومسار الناشر بيحفظ النتيجة كـ`unknown` ويبلّغ المسؤول.
- الاختبارات بتغطي رفض Meta، تأخر ظهور المنشور، عدم العثور عليه، تعدد المرشحين، ووجود container ID في التنبيه.
- رسالة الرفض بتمر عبر `graph.refused`، اللي بيخفي الـtoken قبل تكوين الرسالة.