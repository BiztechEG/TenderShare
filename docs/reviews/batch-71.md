# مراجعة: الدفعة 71

المراجعة قراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests أو installs. قرأت الـ diff المرفق وكود الموقعين الحالي، لكن `git show` للـ commits المحددين اتمنع بسبب `dubious ownership`؛ بالتالي مطابقة ملفات الموقعين مع الـ commits نفسها غير مؤكدة.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV71-01 | متوسطة | `src/tenders/site/contract-check.ts:237–260` | `contract:check` ممكن ينجح من غير الوصول لأرشيف اليوم. لو `/s/a/<date>` رجع HTML بـ200 من غير redirect، بيتقبل فورًا حتى لو صفحة خطأ. وكمان `/ar/archive/2026` بيتقبل كأنه slug، رغم إنه مش صفحة اليوم في الموقع الجديد. ده ممكن يدي نجاح مضلل قبل الانتقال للموقع الجديد. | `if (end.pathname === asked) return done(null);` و`return rest.length === 1;`؛ اختبار EXT-05 في `test/contract-check.test.ts:574` بيختبر قائمة الأرشيف وlogin ويوم مختلف، لكن مش الحالتين دول. | للرابط القصير، اشترط redirect للوجهة المطلوبة. مرّر نوع الموقع للتحقق من مسار الجديد بتاريخ كامل، وتحقق من هوية اليوم في صفحة القديم. أضف اختبارات للحالتين. |
| RV71-02 | متوسطة | القديم: `routes/web.php:68` و`app/Http/Controllers/HomeController.php:595–607`؛ الجديد: `app/Http/Controllers/Api/V1/LegacyLinkController.php`، validation الخاص بـ`date` | القديم بيقبل تاريخ مستحيل زي `/s/a/2026-13-01`، وبيعامله كيوم مفيهوش أرشيف ويوجّه للقائمة بدل 404 المطلوبة في ADR-065. الجديد بيرفض نفس التاريخ في الـ resolver. اختبار القديم بيغطي الشكل الغلط فقط، فبيفوّت الاختلاف. | القديم: `where('date', '[0-9]{4}-[0-9]{2}-[0-9]{2}')` ثم `return redirect()->route('archive');`؛ الجديد: `'date' => ['exclude_unless:type,archive', 'required', 'date_format:Y-m-d']`. | تحقق من صحة التاريخ قبل استعلام القديم، وارجع 404 للتاريخ المستحيل. أضف حالات شهر 13، و30 فبراير، و29 فبراير في سنة غير كبيسة. |
| RV71-03 | متوسطة | الموقعان: `database/migrations/2026_12_05_120000_add_archive_date_to_social_clicks_table.php`؛ `docs/board/cards/14-ext.md:120` | مفيش تغطية ظاهرة لترقية جدول فيه clicks قديمة أو للـ rollback، رغم تعديل nullability وحذف archive rows في `down()`. الاختبارات المذكورة بتبدأ بقواعد جديدة، فمش بتثبت الحفاظ على بيانات المناقصات الموجودة؛ وده ناقص عن `docs/testing.md §2`. | الـ migration: `DB::table('social_clicks')->whereNull('tender_id')->delete();`؛ سجل التحقق: `fresh MySQL test databases`؛ اختبارات `SocialClicksTest` في الموقعين بتستخدم `use RefreshDatabase;` من غير سيناريو لترقية بيانات سابقة. | أضف اختبار migration ببيانات synthetic واقعية في الـ schema القديم: نفّذ `up()` وتحقق إن clicks القديمة محفوظة، أضف archive clicks، ثم `down()` وتحقق إن صفوف المناقصات وقيمها وفهارسها محفوظة. |

## ما يبدو سليمًا

- الـ captions بتضيف `s` المناسب لكل platform باستخدام `trackedUrl`، وفيه assertions مباشرة للرابط الناتج.
- استعلامات clicks بتفلتر حسب `clicked_at`، وبتفصل صفوف الأرشيف عن المناقصات في مسارات التسجيل الحالية.
- التقرير بيجمع archive clicks لوحدها، وبيضيف bots الأرشيف مرة واحدة لسطر bots.
- القارئ بيقبل غياب `archives` للتوافق القديم، بينما `contract:check` بيسجله كاختلاف.
- فشل تسجيل click متغطّي بمسار يحافظ على الـ redirect، وغياب الأرشيف أو platform معروفة ما بيسجلش click.