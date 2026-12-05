import { type Lesson, LESSON_BADGES } from '../content/lessons.ts';
import { type Design, templateFile } from './designs.ts';
import { brandSlots, escapeHtml, fillTemplate, pageClasses } from './feed.ts';

/** The line before the site on a lesson's image (CNT-15): a tip leads to the day's tenders, a benefit to the plans */
export const LESSON_LINKS: Record<Lesson['topic'], string> = {
  tip: 'تابع المناقصات الجديدة كل يوم على',
  subscription: 'اعرف الباقات على',
};

/** The design's lesson template filled, ready to render with the feed's renderer (EXT-04); `url` gives it its site */
export function lessonHtml(lesson: Lesson, url: string, design: Design): string {
  return lessonTemplateHtml(false, lesson, url, design);
}

/** The same design laid out tall for the lesson's story (EXT-01, EXT-04), ready to render at STORY_SIZE */
export function lessonStoryHtml(lesson: Lesson, url: string, design: Design): string {
  return lessonTemplateHtml(true, lesson, url, design);
}

function lessonTemplateHtml(story: boolean, lesson: Lesson, url: string, design: Design): string {
  const points = lesson.points.map((p, i) => `<div class="pt"><span class="n">${i + 1}</span><span>${escapeHtml(p)}</span></div>`).join('');
  const slots = { ...brandSlots(), classes: pageClasses(story), points };
  const values = { badge: LESSON_BADGES[lesson.topic], title: lesson.title, cta: LESSON_LINKS[lesson.topic], site: new URL(url).host };
  return fillTemplate(templateFile(design, 'lesson'), slots, values);
}
