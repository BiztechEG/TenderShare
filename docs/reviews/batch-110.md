# مراجعة: الدفعة 110

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV110-01 | متوسطة | `src/engine/publish/linkedin.ts:79،98–100` | فحص الـ logout بيطابق روابط في الصفحة كلها، مش الـ visitor header بس. لو بوست أو comment ظاهر في صفحة logged-in فيه رابطين زي `https://example.com/login` و`https://example.com/signup`، الفحص هيعتبرها logout ويوقف نشر وقراءة وردود LinkedIn لحد تدخل الأدمن. مفيش تحقق من الـ domain أو مكان الروابط. | الـ selectors هي `a[href*="/login"]` و`a[href*="/signup"]`، وبتتطبق بـ `page.locator(selector).filter({ visible: true }).count()`. وفي `src/engine/comments/linkedin.ts:214` النتيجة بتوصل مباشرة لـ `stopPlatform(posts, blocked, { log, alert })`. | احصر الفحص في الـ visitor header، واتحقق إن وجهة الرابطين هي مسارات تسجيل الدخول والتسجيل على LinkedIn. ضيف regression test لصفحة logged-in فيها الرابطين داخل المحتوى، وتفضل شغالة. |

## ما يبدو سليمًا

- الـ visitor page بتتكتشف حتى لو عنوانها فضل `/feed/update/`؛ والاختبارات بتغطي الإنجليزي والعربي في الـ publisher.
- الـ comments reader بيوقف LinkedIn وينبّه مرة واحدة، وبيمتنع عن فتح صفحات تانية بعد الوقف.
- معالجة `PlatformBlocked` في النشر بترجع الـ target إلى `approved`؛ وفيه اختبار قائم للسلوك ده.
- حالة الصفحة اللي مفيهاش بوست لسه ليها اختبار مستقل، والتغيير مش بيغيّر مسارها مباشرة.
- المراجعة كانت قراءة فقط؛ ما شغّلتش builds أو tests أو installs، وما عدّلتش أي ملفات.