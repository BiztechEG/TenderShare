# مراجعة: الدفعة 36

راجعت الـ diff المحفوظ والملفات نفسها قراءة فقط؛ Git رفض `git show` بسبب ownership. ماشغّلتش builds أو tests، وماعدّلتش ملفات أو فتحت `.env`. مظهرش bug مؤكد في التنفيذ؛ الملاحظتين دول عن تغطية الاختبارات واتساق المتطلبات.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV36-01 | منخفضة | `test/daily-limit.test.ts:80–86، 97–105` | مفيش اختبار لزيادة العدّ بسبب restore **بعد الموافقة وقبل claim**، رغم إن ADR-039 بيحدد الحالة دي صراحة. اختبار restore الحالي بيثبت رفض approval جديدة بس؛ اختبارات claim بتستخدم خفض الإعداد. دي فجوة تغطية وفق `docs/testing.md §2`، مش bug مثبت. | اختبار restore بيستدعي `posts.recordRestored(...)` وبعده `posts.approve(next, 1, 'board', 'admin')`. إعداد اختبارات claim هو `setup.make({ linkedin: 1 })`. ADR-039: “count changed after the approval … a post recorded on the restore page”. | أضف اختبار يوافق على target، ثم يسجل بوست مختلف لنفس المنصة واليوم أثناء restore، وبعد `finishRestore()` يتأكد إن claim يمنع النشر ويسجل `LIMIT_NOTE` وينبه مرة واحدة. |
| RV36-02 | منخفضة | `docs/requirements.md:65`؛ `docs/board/cards/13-pub.md:119` | الـ requirement والـ acceptance criterion لسه بيحددوا البداية بـ 1، بينما ADR-039 المعتمد غيّرها لـ 2. ده ممكن يضلل تنفيذ أو قبول الجزء التاني من PUB-04. | الاتنين بيقولوا: “the daily limit is a setting (1 to start)”؛ ADR-039: “By default LinkedIn 2 and WhatsApp 2”. | حدّث قيمة البداية لـ 2 مع الإشارة لـ ADR-039، ووضّح إنها شاملة archive. |

## ما يبدو سليمًا

- العدّ حسب المنصة ويوم `planned_at`، بالحالات المحددة، ومن غير استبعاد نوع بوست أو restore records.
- approval بتترفض بالكامل عند تجاوز الحد؛ وclaim بيحسب الحالات اللي وصلت للنشر فقط، فالموافقات اللاحقة مابتمنعش أول بوست.
- الـ target الموقوف بيبقى `expired` مع `LIMIT_NOTE`، ويستمر على الـ board لحد تغيير ميعاده أو «شيله».
- `onExpired` بيتنادى بعد الـ transaction، ومسار التحويل لـ `publishing` بيمر بفحص الحد.
- الإعدادات بتحسب posts وdigest وarchive، وتوصيلها للـ engine محافظ على ADR-017.