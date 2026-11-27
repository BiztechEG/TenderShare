# مراجعة: الدفعة 17

راجعت `git diff HEAD` والملفات الجديدة قراءة فقط. ماعدّلتش ملفات، وماشغّلتش builds أو tests أو installs، ومافتحتش الصور أو الملفات المستبعدة.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV17-01 | عالية | `src/tenders/render/sector-images.ts:68,83,89`؛ `src/main.ts:71` | خطأ في مكتبة الصور ممكن يوقف البرنامج كله عند الـ startup بدل التحذير. مثال محدد: وجود ملف اسمه `water` مكان مجلد القطاع؛ بيتسجل كمشكلة، لكن بعدها `readdirSync` بيتنفذ عليه وبيعمل throw. أخطاء صلاحية القراءة أو اختفاء ملف أثناء الفحص برضه مش متعالجة. | `existsSync(folder) ? readdirSync(folder).sort() : []`؛ `const stat = statSync(file)`؛ واستدعاء `readImageLibrary(LIBRARY_DIR)` في `main` خارج أي `try/catch`. | تحقق إن المسار directory، وحوّل أخطاء قراءة المجلدات والملفات إلى `problems` مع استبعاد الملف المتأثر. أضف tests للملف مكان المجلد وفشل القراءة، وتأكد إن البرنامج يكمل مع warning. |
| RV17-02 | متوسطة | `src/tenders/render/sector-images.ts:38–40,88–95`؛ `test/sector-images.test.ts:21–23,82–85` | الفحص بيقبل ملفات تالفة أو مبتورة طالما أول bytes مطابقة، فممكن `images:check` يقول المكتبة كاملة رغم إن الصور مش قابلة للعرض. الـ tests نفسها بتعتبر headers من 12 bytes صور سليمة، فمش بتكشف مخالفة شرط استبعاد الصورة غير الصالحة. | `const head = Buffer.alloc(12)`؛ `return check(head) ? null`؛ وفي test القبول: `expect(problems).toEqual([])` مع fixtures عبارة عن headers فقط. | تحقق من قابلية فك الصورة بـ image decoder، واستخدم صور synthetic صغيرة وصالحة في tests. أضف حالات header صحيح مع محتوى مبتور أو تالف، وتأكد من الاستبعاد وذكر اسم الملف. |
| RV17-03 | منخفضة | `docs/board/cards/11-cnt.md:90`؛ `test/sector-images.test.ts`؛ `test/program.test.ts:134–160` | معيار تحذير الـ startup متعلم عليه مكتمل، لكن مفيش test بيغطيه ولا خطوات manual في البطاقة لتجربة مكتبة ناقصة ومراجعة الـ log؛ ده ناقص حسب `docs/testing.md` §2. اختبارات المكتبة بتفحص `problems`، واختبارات `main` بتغطي فشل الـ database والـ log folder فقط. | المعيار: `"the start logs a warning while the library is not complete"`؛ وتعليمات الاختبار: `"Every acceptance criterion is covered by an automated test or by a manual step"`. | أضف test لمكتبة ناقصة يثبت ظهور warning واستمرار التشغيل، وللمكتبة الكاملة يثبت عدم ظهور التحذير؛ أو وثّق خطوات manual واضحة للمعيار. |

## ما يبدو سليمًا

- الـ39 قطاع مطابقين لـ `SECTORS` وموزعين مرة واحدة على 13 مجموعة، ومعاهم `general` للقطاع المجهول أو الغائب.
- الـ rotation المتتابع بيختار غير المستخدم أولًا ثم الأقدم حسب `MAX(id)`؛ تساوي التوقيت مش بيكسر الترتيب، وكل اختيار بيتسجل.
- غياب صور القطاع بيرجع لصور `general`، وغياب الاتنين بيرجع `null` من غير تسجيل استخدام.
- `image_usage` مضافة كـ schema step 3 مستقلة؛ اختبار الترقية الموجود بيغطي إضافتها على database قديمة، وعدم تكرار الترقية، والحفاظ على البيانات.
- حدود ADR-017 محفوظة في التغييرات؛ المكتبة والـ schema تابعين لـ `tenders`، واستمرار المكتبة كـ fallback متوافق مع ADR-023.