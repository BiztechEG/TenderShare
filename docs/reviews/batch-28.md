# مراجعة: الدفعة 28

المراجعة قراءة فقط للـdiff والملفات المرتبطة؛ من غير تعديل ملفات أو تشغيل builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV28-01 | متوسطة | `src/engine/posts/posts.ts:318` و`:422` | تحويل الـmissed targets إلى `expired` بيخلّي البوست يختفي من البورد في اليوم التالي لو كل targets بتاعته انتهت. مثلًا، kill switch يفضل شغال يومين: البوست ينتهي في اليوم الأول، ولما الأدمن يرجع مش هيلاقيه عشان يحدد ميعاد جديد، رغم طلب PUB-07. | التحويل: `SET state = 'expired'`. العرض مشروط بحدث expiry من النهارده: `e.action = 'expired' AND e.at >= ?`. | خلّي الـmissed targets اللي مستنية إعادة جدولة تفضل ظاهرة لحد إجراء صريح من الأدمن، مع test يعبر منتصف الليل ويعيد فتح البرنامج. |
| RV28-02 | متوسطة | `test/missed.test.ts:110`؛ `test/restore.test.ts:34` و`:190` | قاعدتان صريحتان في ADR-030 من غير test مباشر: انتهاء الـmissed target والتنبيه **والـkill switch لسه شغال**؛ وتجميده أثناء restore ثم انتهاءه والتنبيه مرة واحدة بعد `finishRestore`. الاختبارات الحالية لا تثبت السلوكين. | اختبار التأخير بيعمل `posts.setKillSwitch(false)` قبل `posts.expire()`. وfixture الـrestore اتغيّر إلى `at: '2026-11-27T11:30'`، مع تعليق `half an hour before the restore, so not missed`. اختبار التجميد الحالي بيتحقق من `state).toBe('prepared')`. | أضف test للـexpiry والتنبيه قبل فك الـswitch، وtest لـapproved target متأخر أكتر من ساعة أثناء restore وبعد إنهائه، شامل منع `due` و`claim` وعدم تكرار التنبيه؛ حسب `docs/testing.md` §2. |
| RV28-03 | منخفضة | `src/engine/posts/posts.ts:668` و`:699` | مسح `MISSED_NOTE` محصور في `setTime`، لكن `setPlatforms` يقدر يرجّع target من `expired` إلى `prepared` بميعاد جديد من منصة تانية، ويسيب الملاحظة القديمة. مثال: المنصتين missed؛ تغيّر ميعاد Telegram، وبعدها تعيد اختيار Facebook. Facebook يرجع بميعاد جديد لكن `last_error` لسه بيقول إنه missed، وحتى تغيير ميعاده بعد كده مش بيمسحه لأنه بقى `prepared`. | المسح مشروط بـ`CASE state WHEN 'expired' THEN NULL ELSE last_error END`؛ بينما إعادة المنصة تستخدم `SET state = 'prepared', planned_at = ?` من غير مسح `last_error`. | امسح ملاحظة الـmissed عند إعادة المنصة بميعاد جديد، وأضف test للمسار ده. |

## ما يبدو سليمًا

- `due` و`claim` بيرفضوا التأخير أكتر من ساعة، والمقارنة `>` بتسمح بساعة بالضبط.
- الـlate approval بيتمنع عند deadline، والـrevision الجديد بيلغي الموافقة القديمة.
- مسار `setTime` المباشر بيرجع الـtarget إلى `prepared` وبيمسح الملاحظة.
- الـarchive مستثنى من قاعدة الساعة، وفضل خاضع لنهاية يومه.
- الـimports في ملف الـengine المعدّل كلها داخل `src/engine`، ومتوافقة مع ADR-017.