import type { Platform } from '../../engine/platforms.ts';
import { ALT_TEXT_END, type Caption, captionFor, WHATSAPP_LINE } from './caption.ts';

/**
 * The educational posts' fixed library (EXT-04, ADR-057): tips on taking part in tenders, and the subscription's real
 * benefits. A draft until the supervisor approves its texts. Nothing in it is a tender's number or date, and no text
 * names the subscription's price: `{dailyCost}` is EDUCATION_DAILY_COST, a lesson that has it is left out while the
 * setting is empty. The benefits named are only those both site systems have (the old and the new one).
 *
 * Posted one a week, in this order, from the first again after the last; a lesson's ID never changes once posted, as
 * the history finds its posts by it.
 */
export interface Lesson {
  /** Stable, lowercase words joined by "-" */
  id: string;
  /** A tip on tenders, or a benefit of the subscription; each has its own badge, opening and call */
  topic: 'tip' | 'subscription';
  /** The image's headline and the caption's first line: short */
  title: string;
  /** One sentence under the title in the caption */
  intro: string;
  /** Three short points: the image's cards and the caption's ✅ lines */
  points: readonly [string, string, string];
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'reading-the-booklet',
    topic: 'tip',
    title: 'إزاي تقرا كراسة الشروط صح',
    intro: 'كراسة الشروط هي اللي بتقولك المناقصة دي تنفعك ولا لأ، فاقراها كويس قبل ما تبدأ تجهّز.',
    points: ['ابدأ بآخر موعد ومكان تقديم العطاءات', 'اتأكد إن نشاطك وأوراقك مطابقين للشروط', 'اكتب أسئلتك واسأل الجهة قبل ما تقدّم'],
  },
  {
    id: 'full-details',
    topic: 'subscription',
    title: 'تفاصيل المناقصة كاملة قدامك',
    // No "مشترك" wording (ADR-058, RV63-06).
    intro: 'لما تشوف المناقصة كلها مش جزء منها، تقرر بسرعة تدخل ولا لأ.',
    points: ['اسم الجهة صاحبة المناقصة', 'التفاصيل كاملة زي ما اتنشرت', 'كراسة الشروط والمرفقات لما تكون متاحة'],
  },
  {
    id: 'technical-and-financial',
    topic: 'tip',
    title: 'المظروف الفني والمظروف المالي',
    intro: 'أغلب المناقصات بتتقدم في مظروفين منفصلين، ولكل واحد فيهم دوره.',
    points: ['الفني: خبرتك وإمكانياتك ومطابقتك للمواصفات', 'المالي: أسعارك وبس', 'المالي بيتفتح للي عدّوا الفحص الفني'],
  },
  {
    id: 'alerts',
    topic: 'subscription',
    title: 'المناقصات بتوصلك لحد عندك',
    intro: 'بدل ما تدوّر كل يوم، الجديد في قطاعك بيوصلك أول بأول.',
    points: ['تنبيهات بالمناقصات الجديدة في قطاعك', 'على الواتساب أو التليجرام أو الإيميل حسب باقتك', 'مفيش فرصة في مجالك تفوتك'],
  },
  {
    id: 'the-deposit',
    topic: 'tip',
    title: 'التأمين الابتدائي: إيه هو؟',
    intro: 'مبلغ بيتقدم مع العطاء ضمان لجدية المتقدم، ومن غيره العطاء ممكن يترفض.',
    points: ['قيمته وطريقة تقديمه مكتوبين في الكراسة', 'جهّزه بدري عشان ميأخرش عطاءك', 'بيرجعلك لو المناقصة مرسيتش عليك'],
  },
  {
    id: 'no-more-newspapers',
    topic: 'subscription',
    title: 'وفّر وقت التدوير في الجرايد',
    intro: 'فريقنا بيجمع المناقصات من الجرايد والمصادر الرسمية كل يوم، وانت بتلاقيها جاهزة.',
    points: ['مش محتاج تشتري جرايد كل يوم', 'المناقصات متصنفة حسب القطاع', 'وقتك يروح في تجهيز العطاء مش في التدوير'],
  },
  {
    id: 'papers-ready',
    topic: 'tip',
    title: 'أوراق خليها جاهزة دايمًا',
    intro: 'أوراق شركتك لو جاهزة، تقدر تلحق أي مناقصة مناسبة من غير ما تتأخر.',
    points: ['السجل التجاري والبطاقة الضريبية سارية', 'سابقة أعمالك في ملف واحد', 'والمطلوب بالظبط مكتوب في كراسة كل مناقصة'],
  },
  {
    id: 'daily-cost',
    topic: 'subscription',
    title: 'بأقل من {dailyCost} جنيه في اليوم',
    intro: 'تتابع كل فرص قطاعك من غير ما تدفع في جرايد ولا تضيّع ساعات في التدوير.',
    points: ['كل المناقصات بتفاصيلها كاملة', 'تنبيهات بالجديد في قطاعك', 'فرصة واحدة تكسبها تغطي اشتراكك'],
  },
  {
    id: 'choosing-a-tender',
    topic: 'tip',
    title: 'إزاي تختار المناقصة المناسبة ليك',
    intro: 'مش كل مناقصة في مجالك تنفعك، والاختيار الصح بيوفّر عليك مجهود ومصاريف.',
    points: ['قطاعها قريب من شغلك وخبرتك', 'تقدر تنفّذها في مدتها ومكانها', 'التأمين والمصاريف في حدود إمكانياتك'],
  },
  {
    id: 'filters',
    topic: 'subscription',
    title: 'شوف اللي يهمك بس',
    intro: 'فلترة المناقصات بتوفّر عليك تقليب في مناقصات مش في مجالك.',
    points: ['فلترة حسب القطاع والتخصص', 'تحكّم في الرسايل اللي توصلك', 'كل يوم تبدأ من الفرص اللي تخصك'],
  },
  {
    id: 'the-deadline',
    topic: 'tip',
    title: 'متفوّتش آخر ميعاد',
    intro: 'عطاء ممتاز بعد الميعاد مش بيتقبل، فخلّي المواعيد قدام عينك.',
    points: ['سجّل آخر موعد للتقديم أول ما تقرر تدخل', 'جهّز عطاءك بدري ومتسيبهوش لآخر يوم', 'تابع أي تعديل أو مد للميعاد'],
  },
  {
    id: 'ask-before-you-bid',
    topic: 'tip',
    title: 'اسأل قبل ما تقدّم',
    intro: 'أي نقطة مش واضحة في الكراسة اسأل فيها الجهة، والإجابة ممكن تفرق في عطاءك كله.',
    points: ['اكتب أسئلتك بوضوح ومن الكراسة نفسها', 'التزم بميعاد الاستفسارات لو محدد', 'احتفظ بالردود مع أوراق العطاء'],
  },
];

/** Where `dailyCost` goes in a lesson's texts */
export const DAILY_COST_SLOT = '{dailyCost}';

/** The lessons that can be posted: one that says the cost a day only while EDUCATION_DAILY_COST is set */
export function usableLessons(dailyCost: number | null, library: readonly Lesson[] = LESSONS): Lesson[] {
  return library.filter((l) => dailyCost !== null || !texts(l).some((t) => t.includes(DAILY_COST_SLOT)));
}

/** The lesson after `lastId` in the library, from the first after the last; the first when none was posted or it is gone */
export function nextLesson(lastId: string | null, dailyCost: number | null, skip: ReadonlySet<string> = new Set(), library: readonly Lesson[] = LESSONS): Lesson | null {
  const usable = usableLessons(dailyCost, library);
  const at = lastId === null ? -1 : library.findIndex((l) => l.id === lastId);
  // From the library's place of the last lesson, so one left out (its cost unset) does not restart the order.
  const ordered = [...usable.filter((l) => library.indexOf(l) > at), ...usable.filter((l) => library.indexOf(l) <= at)];
  return ordered.find((l) => !skip.has(l.id)) ?? null;
}

/** A lesson with its cost a day written in */
export function filledLesson(lesson: Lesson, dailyCost: number | null): Lesson {
  const fill = (text: string) => (dailyCost === null ? text : text.replaceAll(DAILY_COST_SLOT, String(dailyCost)));
  const [a, b, c] = lesson.points;
  return { ...lesson, title: fill(lesson.title), intro: fill(lesson.intro), points: [fill(a), fill(b), fill(c)] };
}

/** The image's badge for each topic */
export const LESSON_BADGES = { tip: 'نصيحة', subscription: 'ليه تشترك؟' } as const;
const OPENINGS = { tip: '💡', subscription: '⭐' } as const;
export const LESSON_CTAS = { tip: 'تابع المناقصات الجديدة كل يوم على موقعنا 👇', subscription: 'اعرف الباقات واشترك من موقعنا 👇' } as const;
const HASHTAGS = { tip: '#نصائح_المناقصات', subscription: '#اشتراك_مناقصات_مصر' } as const;
/** The call to comment on the platforms that take comments (CNT-15, ADR-058, RV63-05), one for each topic */
export const LESSON_QUESTIONS = {
  tip: 'إيه أكتر حاجة بتحتار فيها وانت بتقدّم على مناقصة؟ قولنا في كومنت 👇',
  subscription: 'إيه أهم حاجة بتدور عليها في المناقصة قبل ما تقرر تدخلها؟ قولنا في كومنت 👇',
} as const;

/**
 * A lesson's caption (EXT-04, ADR-057): its title, its sentence, its three points, its call with the link, the
 * WhatsApp line and the platform's follow line (CNT-11); the feed's ends with the hashtags, Telegram's has none. The
 * question asking for a comment goes after the points on Facebook, Instagram and LinkedIn only (CNT-15, ADR-058).
 */
export function buildLessonCaption(lesson: Lesson, url: string, follow: string | null = null): Caption {
  const before = [`${OPENINGS[lesson.topic]} ${lesson.title}`, lesson.intro, ...lesson.points.map((p) => `✅ ${p}`)];
  const after = [LESSON_CTAS[lesson.topic], url, WHATSAPP_LINE, ...(follow ? [follow] : [])];
  const hashtags = `#مناقصات_مصر ${HASHTAGS[lesson.topic]} #مناقصات`;
  return {
    feed: [...before, LESSON_QUESTIONS[lesson.topic], ...after, hashtags].join('\n'),
    whatsapp: [...before, ...after, hashtags].join('\n'),
    telegram: [...before, ...after].join('\n'),
  };
}

/** Each platform's caption of a lesson (Telegram's without hashtags) */
export function lessonCaptions(lesson: Lesson, url: string, platforms: readonly Platform[], follow: (p: Platform) => string | null): Partial<Record<Platform, string>> {
  return Object.fromEntries(
    platforms.map((p) => {
      const caption = buildLessonCaption(lesson, url, follow(p));
      return [p, captionFor(caption, p)];
    }),
  );
}

/** A lesson's alt text (CNT-14, ADR-053): its title and its points; well within 400 characters, as the library's texts are short */
export function buildLessonAltText(lesson: Lesson): string {
  return `${lesson.title}: ${lesson.points.join('، ')}. ${ALT_TEXT_END}`;
}

function texts(lesson: Lesson): string[] {
  return [lesson.title, lesson.intro, ...lesson.points];
}
