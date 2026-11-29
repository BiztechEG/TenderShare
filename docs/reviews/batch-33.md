# مراجعة: الدفعة 33

راجعت الـ diff المحدد، وهو commit واحد. من غير تعديل ملفات أو تشغيل builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV33-01 | متوسطة | `src/tenders/content/caption.ts:144`، `src/tenders/day-posts.ts:124` | إضافة tracking ممكن تخلي caption كان صالح يتجاوز حد المنصة. مثلًا Telegram caption بطول 1020 يبقى 1031 بعد `?s=telegram`؛ النشر هيفشل. الـ digest بيزيد 11 حرف لكل مناقصة، ومفيش تحقق أثناء تكوينه أو boundary tests للتغيير. | `trackedUrl(t.public_url, 'telegram')`؛ والـ publisher بيرفض عند `caption.length > TELEGRAM_CAPTION_LIMIT` أو `caption.length > TELEGRAM_TEXT_LIMIT`. | افحص الطول النهائي قبل تجهيز البوست للموافقة، وتعامل بوضوح مع التجاوز من غير قص بيانات الـ API أو الرابط. أضف tests عند حدود المنصات بعد إضافة tracking. |
| RV33-02 | متوسطة | `docs/adr/036-platform-in-post-links.md:27`؛ `src/tenders/day-posts.ts:354` | الـ ADR بيقول إن البوستات القديمة بعد `regenerate` هتاخد الروابط الجديدة، لكن التنفيذ بيغيّر الصورة بس؛ الـ captions القديمة هتفضل من غير `s`. | الـ ADR: “posts regenerated or swapped, get the new ones”؛ التنفيذ: `return { image };` | خلّي `regenerate` يضيف platform للروابط مع الحفاظ على باقي الـ caption، وأضف test لبوست قديم روابطه من غير tracking. |

## ما يبدو سليمًا

- البوستات الجديدة وعمليات `swap` بتكوّن caption برابط خاص بكل منصة، للمجاني والـ paid teaser.
- كل روابط الـ digest بتاخد `s=telegram`، ورابط الأرشيف ثابت.
- `trackedUrl` بيحافظ على query parameters الموجودة وبيستبدل قيمة `s` القديمة، وفيه tests للحالتين.
- باقي نص الـ captions والأرقام والتواريخ مفيهوش تغيير في الـ diff.
- البحث عن `public_url` في `src/tenders` مبيّن مسارات الروابط المتوقعة؛ الاستثناء المؤكد هو `regenerate` المذكور فوق.