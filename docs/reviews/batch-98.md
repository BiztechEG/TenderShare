# مراجعة: الدفعة 98

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV98-01 | متوسطة | [src/config.ts](/I:/Biztech/Projects/TenderShare-APR-15/src/config.ts:287)؛ ADR-082، قسم «Where it shows» | `APPROVAL=off` يمنع البرنامج من البدء لو Telegram bot أو `TELEGRAM_CHAT_IDS` ناقصين. ده يخالف ADR-082، اللي بيطلب تحذير وقت البدء مع استمرار النشر، وبيوضح إن الزر مش هيوصل للأدمن في الحالة دي. | الكود يضيف خطأ إعدادات: `APPROVAL=off needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_IDS`. القرار يقول: `warns when approval is off without the bot and TELEGRAM_CHAT_IDS: then no delete button reaches the admin`. | خليه تحذير وقت البدء بدل ما يوقف البرنامج، إلا لو فيه قرار أحدث يغيّر سلوك ADR-082. |

## ما يبدو سليمًا

- مسار الاعتماد الذاتي يفحص kill switch قبل اعتماد أي targets، و`due()`/`claim()` يظلان مسؤولين عن منع النشر وقت الإيقاف.
- إعادة `APPROVAL` إلى `on` ترجع targets التي اعتمدها البرنامج ولم تُرسل إلى `prepared`؛ اعتماد الأدمن يظل محفوظًا.
- الحذف يتحقق من ملكية رابط Telegram للقناة، وحالات الفشل تفضل قابلة للمحاولة؛ المحذوف يظل مسجلًا `published` مع `deleted_at`، وتعليقات الهدف المحذوف لا تُقرأ.
- استدعاءات Telegram `deleteMessage` وMeta `DELETE /{page_post_id}` و`DELETE /{IG_MEDIA_ID}` متوافقة مع توثيق APIs؛ حذف Instagram يتطلب `instagram_manage_contents` عبر Facebook Login. [Telegram Bot API](https://core.telegram.org/bots/api)، [Meta PagePost](https://developers.facebook.com/docs/graph-api/reference/pagepost)، [Meta IG Media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)
- اختبارات APR-15 تغطي الاعتماد والحذف الجزئي والفشل وإعادة المحاولة؛ لم أشغّل tests أو builds التزامًا بنطاق المراجعة.