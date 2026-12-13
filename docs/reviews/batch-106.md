# مراجعة: الدفعة 106

المراجعة قراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests. مفيش bug مؤكد في التغيير، لكن فيه فجوة اختبار واحدة:

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV106-01 | منخفضة | `test/whatsapp.test.ts:154` و`:612`؛ `docs/adr/090-whatsapp-message-box-by-its-pane.md:25` | الاختبارات بتثبت استبعاد صندوق خارج الـ pane، لكن مش بتثبت رفض textbox داخلها اسمه مختلف، زي search box أو composer غيّر WhatsApp اسمه. الـ fake بيفرض بداية الاسم الصحيحة دايمًا؛ فإزالة شرط الاسم والإبقاء على أي textbox داخل `#main` مش هتتكشف بالاختبارات الحالية. دي فجوة في تغطية قاعدة ADR-090 ومعيار FIX-21، حسب `docs/testing.md` §2. | الـ fake بيبني الاسم بـ `"Type a message to " + composerName`؛ واختبار الرفض بيستخدم `{ notAdmin: true, strayComposer: true }`. الـ ADR بيشترط: “If WhatsApp renames the box itself, the publisher stops before anything is typed”. | خلّي الـ fake يقبل accessible name كامل، وأضف حالة فيها textbox داخل `#main` باسم غير مطابق، مع وجود Attach؛ وتأكد من `NothingPublished` وscreenshot وعدم الكتابة أو الإرسال. |

## ما يبدو سليمًا

- الـ lookup محصور في `#main` وبيشترط بداية الاسم `Type a message to `؛ الاسم القديم بعد rename مبقاش يمنع النشر.
- فتح القناة بالاسم المطابق والتحقق من زرار `Channel info <name>` لسه موجودين قبل فحص الصندوق.
- غياب الصندوق بيوقف المحاولة بـ `NothingPublished` مع screenshot ورسالة بتوضح الاحتمالات.
- اختبار الـ rename واختبار الصندوق خارج الـ pane بيغطّوا جوهر الإصلاح.
- ADR-090 وفهرس القرارات ووصف الـ architecture متوافقين مع التغيير؛ تأكيد التسليم والـ kill switch ما اتغيروش.