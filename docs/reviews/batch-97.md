# مراجعة: الدفعة 97

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV97-01 | عالية | `src/engine/comments/messages.ts:106` | طلب Messenger بيطلب حقل `link` من الـ Conversations API. الحقل مش موجود ضمن الحقول الموثقة للـ Conversation؛ Meta توثق `id` و`updated_time` و`messages` و`participants`. لو Meta رفضت الحقل كـ invalid، قراءة Messenger كلها هتفشل بدل ما الرسائل تتسجل. اختبار الـ API هنا mock، فمش بيثبت إن الحقل مقبول فعليًا. [توثيق Conversation](https://developers.facebook.com/docs/graph-api/reference/conversation) | `const fields = \`id,updated_time${platform === 'facebook' ? ',link' : ''},messages.limit(...)...\`;` | احذف `link` من الحقول المطلوبة، واستخدم رابط الـ inbox الاحتياطي أو ابنِ رابط المحادثة من بيانات موثقة من Meta. |
| RV97-02 | متوسطة | `docs/adr/081-reading-and-answering-messages.md:32`، `NEXT.md` تحت «Waiting on the supervisor» | تعليمات إعداد الـ token بتذكر `pages_messaging` و`instagram_manage_messages` فقط. توثيق Meta الحالي لـ Page Conversations يذكر كمان `pages_manage_metadata` و`pages_read_engagement` لـ Messenger، و`instagram_basic` و`pages_manage_metadata` لـ Instagram؛ وInstagram يتطلب Business موثّقًا. إعداد ناقص ممكن يخلي القراءة تفشل رغم إضافة الصلاحيات المذكورة في التعليمات. [توثيق Page Conversations](https://developers.facebook.com/docs/graph-api/reference/page/conversations/) | ADR: `A token without pages_messaging (Facebook) or instagram_manage_messages (Instagram) is told once per platform`؛ و`NEXT.md`: `a new page token with pages_read_user_content, pages_manage_engagement, instagram_manage_comments (and for ENG-05 pages_messaging, instagram_manage_messages)` | حدّث تعليمات إعداد التوكن لتشمل الصلاحيات الإضافية ومتطلب Business الموثّق حسب المنصة. |

## ما يبدو سليمًا

- الرسائل بتدخل `createReplyFlow` مع `approval: true`، فـ `REPLY_APPROVAL=off` مايبعتش رد الرسالة تلقائيًا.
- `message_replies.message_id` عليه `UNIQUE`، واختبارات الدفعة تغطي منع تكرار الرد.
- حدّ الإرسال `POST /{page}/messages` و`recipient` و`message` و`messaging_type=RESPONSE` مطابقين لمثال Meta، مع فحص نافذة الـ 24 ساعة قبل الإرسال. [توثيق Send API](https://developers.facebook.com/docs/messenger-platform/send-messages/)
- سؤال الرسالة مايتبعتش للـ AI إلا بعد مطابقة رابط مناقصة على نفس host والمسار الموجودين في سجل المناقصات.
- مسار الـ engine في الملفات المراجَعة بيستورد محليًا من داخل `src/engine/` فقط.