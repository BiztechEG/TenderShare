# مراجعة: الدفعة 8

راجعت `git diff HEAD` والملفين الجديدين والسياق المطلوب. المراجعة قراءة فقط؛ من غير تعديل ملفات أو تشغيل builds أو tests.

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV8-01 | متوسطة | `test/boundary.test.ts:10` و`:37` | الـ regex مش بيكشف كل imports الخارجة. مثلًا `await import(/* reason */ '../../config.ts')` صحيح، لكن التعليق يمنع مطابقته. وكمان `const p = '../../config.ts'; await import(p)` بيمر من الفحص. بالتالي ضمان ARC-03 إن أي import خارج الـ engine يفشل مش متحقق. | `"dynamic import() with a string specifier"`، والاختبار بيقول `"in every import form"`؛ المطابقة بتسمح بمسافات فقط بين `(` والـ quote. | استخدم TypeScript AST لفحص imports وre-exports. ارفض dynamic imports اللي مش ممكن تحديد وجهتها، وضيف حالات للتعليقات وtemplate literals والمتغيرات ضمن اختبارات الفاحص. |
| RV8-02 | متوسطة | `test/boundary.test.ts:16` | أي `file:` URL بيتعامل كأنه package مسموح، رغم إنه import لملف محلي. مثلًا `import('file:///I:/Biztech/Projects/TenderShare/src/config.ts')` مش بيبدأ بنقطة ومش absolute filesystem path، فبيتخطى الفحص تمامًا. | `if (!spec.startsWith('.') && !path.isAbsolute(spec)) continue;` | ميّز `file:` URLs وحوّلها لمسار قبل فحص الحدود، أو امنعها صراحةً. ضيف حالة اختبار لاستيراد ملف خارج الـ engine باستخدام URL. |
| RV8-03 | متوسطة | `docs/architecture/overview.md:102`، §2 hand-off | عدّادات حدود النشر اليومية اتحطت كلها في `tender_state`، مع إن حدود LinkedIn وWhatsApp وInstagram مسؤولية publishers عامة. الـ hand-off ما بيديهمش طريقة يقرأوا أو يحجزوا الحصة دي. تنفيذ التصميم حرفيًا إما هيحتاج معرفة بجداول المناقصات داخل الـ engine، أو هيكتفي بحدود الاختيار ويتجاوز حد النشر مع إعادة الجدولة أو retries اليدوية. | `"tender_state"` يحتوي `"the daily limits used"`؛ بطاقة PUB-04 تشترط `"the daily limit is a setting"`، وPUB-03 تشترط `"The daily posting limit is respected"`. | افصل حصص اختيار المحتوى عند الفكرة عن حدود التنفيذ لكل platform داخل الـ engine. وضّح تسجيل الاستهلاك وحجزه مع محاولات النشر، والتعامل مع `unknown` وrestore. |
| RV8-04 | متوسطة | `docs/architecture/overview.md:59` و`:62` و`:89` و`:126` | deadline الأرشيف مرتبط بيوم الأرشيف الأصلي، لكن الـ hand-off لا يحدد تاريخ انتهاء ثابت للمنشور ولا مدخلات عامة تحسبه. اليوم موجود فقط داخل item من نوع `archive_day`. ده يسيب التنفيذ بين تفسير tender-specific ID داخل الـ engine، أو حساب نهاية اليوم من الوقت المعدّل، وساعتها إعادة الجدولة ممكن تمد صلاحية أرشيف قديم خلاف ADR-008 وADR-016. | `"The engine applies the rule to every new time too"`؛ الـ ready post يحتوي `"the platform and time of each target"`؛ وإعادة الإرسال مسموحة `"only until the end of its day"`. | مرّر من الفكرة قيمة عامة ثابتة زي `expiresAt` واحفظها مع المنشور، منفصلة عن `plannedTime`. تعديل الموعد وإعادة الإرسال ما يمدّوش صلاحيتها. ضيف حالة قبول لأرشيف بيتعاد تحديد موعده لليوم التالي. |

## ما يبدو سليمًا

- نقل `server.ts` مطابق للأصل بنسبة 100% حسب Git، والـ imports في `main` واختبار البورد اتحدثت.
- توزيع site client وselection وcaptions وimages عند فكرة المناقصات مناسب، والـ engine الحالي لا يستوردها.
- قواعد approval لكل revision، والـ kill switch، والتعامل مع `unknown` محفوظة في التصميم.
- jobs الفكرة وتنبيهاتها ليهم hand-off واضح للـ scheduler والـ bot.
- `post_items` بيمثل المناقصة والـ digest ويوم الأرشيف، وفصل schema steps لكل جزء موثق.