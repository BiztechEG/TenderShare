import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Lesson, LESSON_BADGES, LESSON_CTAS } from '../content/lessons.ts';
import { brandSlots, escapeHtml, fillTemplate, WHATSAPP_NUMBER } from './feed.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const LESSON_TEMPLATE = path.join(ROOT, 'templates', 'lesson.html');
/** The educational post's story, its design laid out tall (EXT-01, EXT-04) */
export const LESSON_STORY_TEMPLATE = path.join(ROOT, 'templates', 'story-lesson.html');

/** The lesson template filled, ready to render with the feed's renderer (EXT-04); `url` gives the footer its site */
export function lessonHtml(lesson: Lesson, url: string): string {
  return lessonTemplateHtml(LESSON_TEMPLATE, lesson, url);
}

/** The lesson's story with the same texts as its post (EXT-01, EXT-04), ready to render at STORY_SIZE */
export function lessonStoryHtml(lesson: Lesson, url: string): string {
  return lessonTemplateHtml(LESSON_STORY_TEMPLATE, lesson, url);
}

function lessonTemplateHtml(template: string, lesson: Lesson, url: string): string {
  const points = lesson.points.map((p, i) => `<div class="point"><span class="n">${i + 1}</span><span class="t">${escapeHtml(p)}</span></div>`).join('');
  // The call without its pointing emoji, which says "the link below" in a caption only.
  const cta = LESSON_CTAS[lesson.topic].replace(/\s*👇$/u, '');
  return fillTemplate(template, { ...brandSlots(), points }, { badge: LESSON_BADGES[lesson.topic], title: lesson.title, cta, site: new URL(url).host, whatsapp: WHATSAPP_NUMBER });
}
