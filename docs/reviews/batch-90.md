# مراجعة: الدفعة 90

| # | الخطورة | المكان | الملاحظة | الدليل | الاقتراح |
|---|---|---|---|---|---|
| RV90-01 | متوسطة | `src/tenders/clicks.ts:55-57` | `clicksByPost` بيضيف منصة الـtarget المنشور من غير ما يفرّق بين `feed` و`story`. لو الـstory اتنشرت والـfeed ما اتنشرش، clicks على رابط الـfeed ممكن تتحسب للبوست والمنصة دي، وده يضلّل مقارنة الـlooks. الـweekly report نفسه بيفصل الـstories عن الـfeeds. | `entry.platforms.add(target.platform);`؛ وفي `src/tenders/weekly-report.ts:96-99`: `const feeds = here.filter((p) => p.target.format === 'feed');` | استبعد `story` targets عند تحديد منصات الـtender post، مع إضافة test لحالة story منشورة والـfeed غير منشور. |

## ما يبدو سليمًا

- النطاق بيتحدد بحد أقصى 92 يوم، والتواريخ غير الصالحة بتتساب مع ملاحظة.
- عند فشل الموقع، الصفحة بتعرض رسالة من غير أرقام، والتفاصيل بتتسجل في الـlog.
- النصوص القادمة من الـAPI أو قاعدة البيانات اللي بتظهر في HTML بتعدّي على `esc`.
- ما ظهرش استيراد من `src/tenders` أو `config.ts` أو `log.ts` داخل `src/engine`.
- مراجعة الـdiff المطلوبة ما تمتّش: `git` رفض الوصول بسبب `dubious ownership`، فالمراجعة اعتمدت على الملفات الحالية فقط.