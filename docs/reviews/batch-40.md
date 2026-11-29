# مراجعة: الدفعة 40

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV40-01 | متوسطة | `src/engine/posts/posts.ts:851`، `:903`، `:433` | رجوع target للـ approval مش محمي بفحص الـ caption. بوست قديم بكابشن زائد ممكن يرجع من `failed` أو `expired` عن طريق `setTime` ويتوافق عليه، وبعدها الـ publisher يرفضه. وكمان `replaceContent` يسمح بتغيير كابشن target مش مفتوح، ثم `setTime` يرجّعه من غير فحص. ده يخلّي مشكلة FIX-01 موجودة في المسار ده. | `state = 'prepared'` في `setTime`؛ وفحص المحتوى مقصور على `if (OPEN.includes(t.state)) checkCaption(...)`؛ و`approveTx` يبدأ بـ `post.targets.filter((t) => t.state === 'prepared')` من غير فحص caption. | افحص الكابشن والصورة الحالية قبل إعادة target إلى `prepared`، وأضف فحصًا في `approveTx` لحماية البوستات القديمة. أضف regression tests للمسارين. |
| RV40-02 | متوسطة | `src/tenders/day-posts.ts:403` | الـ swap بيطبّق حدود منصات اتشالت من البوست. مثلًا، بعد إزالة Telegram والإبقاء على Facebook، tender بكابشن Telegram أطول من 1024 بيتساب رغم إنه مناسب لـ Facebook؛ وممكن الـ swap يرجع «مفيش بديل» رغم وجود بديل صالح. | `nextRendered(..., post.targets.map((t) => t.platform), ...)` بيضم كل الحالات؛ وفي `src/engine/posts/posts.ts:877` إزالة المنصة بتحوّلها إلى `state = 'rejected'` من غير حذف الـ target. | مرّر للـ caption check منصات الـ targets المفتوحة اللي هتستقبل المحتوى فعلًا. أضف test لإزالة منصة حدها أقل ثم عمل swap. |
| RV40-03 | منخفضة | `test/day-posts.test.ts:848`؛ `docs/testing.md` §2 | مفيش test لحالة تقصير الـ digest لحد ما يبقى أقل من 3، فيتلغي مع استمرار حفظ باقي بوستات اليوم. دي قاعدة صريحة في ADR-044، والـ test الحالي بيختبر التقصير من 5 إلى 4 بس؛ اختبار العدد القليل الموجود بيبدأ أصلًا بمناقصتين. | الاختبار الحالي يتوقع `['101', '102', '103', '104']`؛ والاختبار القديم يستخدم `FIVE.slice(0, 2)`؛ والـ ADR يقول: `With fewer than 3 left, no digest is made.` | أضف test يبدأ بثلاث مناقصات أو أكتر، لكن أول ثلاث captions يتجاوزوا 4096 مجتمعين؛ ويتأكد إن الـ digest اتلغى وباقي اليوم اتحفظ، وعناصر الـ digest المستبعدة ما اتحسبتش منشورة بسببه. |

## ما يبدو سليمًا

- `CAPTION_LIMITS` موحّد، والـ tests بتغطي الحدود نفسها وواحد زيادة، وحد Instagram للـ hashtags.
- الـ publishers الخمسة بيفحصوا الكابشن قبل الإرسال؛ وTelegram بيختار حد الصورة أو الـ text صح.
- `create` و`setCaption` وإضافة منصة بيفحصوا الحد، و`replaceContent` بيستخدم الصورة الجديدة في الفحص.
- تجهيز اليوم بيتجاوز المناقصة الطويلة قبل طلب الصورة، والـ digest بيتقصّر قبل transaction حفظ اليوم.
- المراجعة كانت قراءة فقط؛ ما اتشغّلتش builds أو tests، وما اتعدّلش أي ملف.