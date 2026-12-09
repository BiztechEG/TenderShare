# مراجعة: الدفعة 87

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV87-01 | عالية | [src/tenders/db/steps.ts](/I:/Biztech/Projects/TenderShare/src/tenders/db/steps.ts:144)، [src/tenders/render/designs.ts](/I:/Biztech/Projects/TenderShare/src/tenders/render/designs.ts:49) | إضافة `post_id` اتعملت بتعديل schema step 10 الموجود، من غير migration step جديد. قواعد البيانات اللي طبّقت step 10 قبل التغيير مش هيبقى فيها العمود؛ تشغيل البرنامج هيصلّحش الـschema، والاستعلام الجديد عن `post_id` هيفشل، وكمان حفظ التصميم هيستخدم العمود ده. | step 10 ينشئ `post_designs` وبداخله `post_id INTEGER`؛ والكود الحالي ينفذ `SELECT design FROM post_designs WHERE post_id = ?`. | سيب step 10 كما اتطبق، وأضف step 13 بـ`ALTER TABLE post_designs ADD COLUMN post_id INTEGER` عشان قواعد البيانات الموجودة تتحدث. |

## ما يبدو سليمًا

- `lookLines` بيحسب نقرات Telegram الخاصة بتندر موجود في digest على سطر الـdigest، وبيستبعدها من مقارنة التصميم.
- إعدادات تصميم البوستات بتوزّع A/B/C حسب slot اليوم، والـwhole AI image بيتسجل كـlook مستقل.
- مراجعة الكود والاختبارات كانت قراءة فقط؛ ما شغّلتش builds أو tests.