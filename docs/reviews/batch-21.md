# مراجعة: الدفعة 21

المراجعة قراءة فقط للـ diff والملفات المرتبطة؛ من غير تعديل ملفات أو تشغيل builds أو tests أو installs.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV21-01 | متوسطة | `src/tenders/site/daily-fetch.ts:68,140,146`؛ `src/tenders/day-posts.ts:61–62` | فشل أو رفض paid fetch بيسيب `site_rank` القديم صالح للاختيار. لو fetch امبارح نجح ولسه فيه paid tenders داخل النافذة وماتنشرتش، تجهيز النهارده ممكن يستخدمها بدل free fallback، رغم إن رسالة الخطأ والـ architecture بيقولوا العكس. | تصفير الرتب موجود داخل مسار التخزين الناجح فقط: `if (fetch.access === 'paid') unrank.run();`؛ الفشل بيرجع `finish({ outcome: 'failed', reason, tries })`؛ والاختيار بيكتفي بـ `site_rank IS NOT NULL`. | اربط صلاحية paid candidates بنتيجة دورة الجلب الحالية، وعطّلها عند الفشل أو الرفض. أضف regression test يبدأ بـ paid fetch ناجح، وبعده fetch فاشل أو مرفوض، ويتحقق من free fallback فعلًا؛ الاختبار الحالي بيبدأ بقاعدة فاضية. |
| RV21-02 | متوسطة | `src/tenders/day-posts.ts:57,139,191`؛ `src/main.ts:98–107` | الـ retry job ممكن يجهّز اليوم أثناء انتظار paid fetch. مثلًا تشغيل الساعة 07:14: free ينجح وpaid يتأخر، ثم job الساعة 07:15 يثبت اليوم باستخدام قائمة paid قديمة أو fallback. نجاح paid بعد كده مش بيصحّح البوستات لأن اليوم اتعلّم prepared. الـ restart بين الجلبين كمان بيتخطى paid fetch. | شرط الجاهزية هو `access = 'free' AND outcome = 'ok'` فقط؛ الـ job مستقل: `run: prepareDay`؛ وبعد التجهيز: `markPrepared.run(day, now().toISOString(), ready.length)`. و`dueAtStart()` في `daily-fetch.ts:165` بيفحص نجاح free فقط. | سجّل حالة اكتمال دورة الجلب: free نجح وpaid انتهى بنجاح أو fallback، أو teasers مقفولة. خلي retry/start يحترموا الحالة ويستكملوا paid لو التشغيل اتقطع. اختبر deferred paid response مع retry متزامن، وrestart بين الجلبين. |
| RV21-03 | متوسطة | `src/tenders/day-posts.ts:76–83,155–163`؛ `src/tenders/content/select.ts:83` | خلط القطاعات بيتحسب لكل نوع لوحده، فممكن اليوم يطلع free من قطاع أ، ثم free من ب، ثم paid من ب، رغم وجود paid من ج. ده بيكرر قطاع وبوستين متتاليين رغم وجود بديل، عكس معيار CNT-01 اللي CNT-07 بيطبّقه. | الاختيار بيتنادى منفصل لكل `access`، والعدادات منفصلة: `const taken: Record<Access, number> = { free: 0, paid: 0 };`؛ وكل خلط بيبدأ من جديد: `const used = new Map<string, number>();`. معيار CNT-01: `"no two posts of the same sector on one day when another is available"`. | شارك عدادات القطاعات وآخر قطاع بين اختيارات اليوم كلها، مع الحفاظ على ترتيب الموقع بين المرشحين المتساويين في أولوية التنويع. أضف اختبار فيه قطاعات مشتركة بين free وpaid؛ الاختبارات الحالية بتراجع التنويع داخل paid فقط. |

## ما يبدو سليمًا

- الـ contract بيرفض paid response فيه حقول مخفية، والـ caption والـ image عندهم حماية إضافية بـ `HiddenFieldsError`.
- الـ fetch الناجح بيحدّث ترتيب paid وبيشيل رتبة العناصر اللي اختفت، داخل transaction واحدة.
- موضع teaser بيتحسب قبل إسقاط المواعيد المقفولة، و`PAID_EVERY=0` بيمنع paid fallback.
- الـ swap بيحافظ على نوع البوست، وبيستبعد العناصر الموجودة في بوستات والعناصر المحجوزة لـ swaps.
- الحسابات اليومية والـ scheduler بيستخدموا Cairo time، والـ board بيعرض علامة paid من نوع البوست.