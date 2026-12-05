// Renders sample posts and their stories (EXT-01) in each design (CNT-15) to data/samples/<design>/ so the designs can
// be looked at: `npm run feed:samples`.
// The tenders are made up for the look only; nothing here is published. Each takes the first image of its main
// sector from the library (CNT-04), or the placeholder while the library has none.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Archive } from '../site/contract.ts';
import type { Tender } from '../site/tender.ts';
import { filledLesson, LESSONS } from '../content/lessons.ts';
import { archiveHtml, archiveStoryHtml } from './archive.ts';
import { LIBRARY_DIR } from './check-images.ts';
import { DESIGNS } from './designs.ts';
import { createRenderer, feedHtml, STORY_SIZE, storyHtml } from './feed.ts';
import { lessonHtml, lessonStoryHtml } from './lesson.ts';
import { groupOf, readImageLibrary } from './sector-images.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, 'data', 'samples');
const egp = (amount: number) => ({ amount, currency: 'ج.م' });

const base: Tender = {
  id: 184233,
  title: 'توريد أجهزة كمبيوتر ومستلزماتها',
  details: '',
  type: 'مناقصة عامة',
  category: 'توريد أجهزة كمبيوتر',
  sector: 'أجهزة حاسب وبرمجيات',
  entity: 'الهيئة القومية للأنفاق',
  city: 'القاهرة',
  deposit: egp(50000),
  document_price: egp(500),
  published_on: '2026-11-26',
  deadline: '2026-12-10',
  public_url: 'https://tenderegypt.com/s/184233',
  access: 'free',
};

const samples: [string, Tender][] = [
  ['short-title', base],
  ['long-title', { ...base, id: 184240, title: 'توريد وتركيب وتشغيل وصيانة محطة معالجة مياه الصرف الصحي بقرية الرياينة مركز أبو تيج محافظة أسيوط شاملة الأعمال المدنية والكهروميكانيكية', type: 'ممارسة محدودة', sector: 'شبكات المياه والصرف', city: 'أسيوط', deposit: null, document_price: egp(1500) }],
  ['no-city-no-money', { ...base, id: 184251, title: 'أعمال نظافة وأمن مباني الإدارة التعليمية', type: 'مزايدة', sector: 'النظافة وشئون البيئة', city: null, deposit: null, document_price: null }],
  // A paid tender's teaser (CNT-07): the site sends no entity, deposit, booklet or details for it.
  ['paid-teaser', { ...base, id: 184262, title: 'توريد وتركيب مصاعد لمبنى إداري بالعاصمة الإدارية', sector: 'التشييد والبناء', city: 'القاهرة', details: null, entity: null, deposit: null, document_price: null, access: 'paid' }],
];

const archive: Archive = {
  date: '2026-11-26',
  tender_count: 214,
  sectors: [
    { name: 'التشييد والبناء', count: 48 },
    { name: 'أجهزة حاسب وبرمجيات', count: 31 },
    { name: 'شبكات المياه والصرف', count: 22 },
    { name: 'الأدوية والمستلزمات الطبية', count: 17 },
    { name: 'النظافة وشئون البيئة', count: 9 },
  ],
  sector_count: 18,
  public_url: 'https://tenderegypt.com/archive/2026-11-26',
};

const { library } = readImageLibrary(LIBRARY_DIR);
const imageOf = (tender: Tender) => {
  const first = library.get(groupOf(tender.sector))?.[0];
  return first ? path.join(LIBRARY_DIR, first) : null;
};

const renderer = await createRenderer();
try {
  for (const design of DESIGNS) {
    const out = path.join(OUT, design);
    mkdirSync(out, { recursive: true });
    for (const [name, tender] of samples) {
      const options = { image: imageOf(tender), design };
      const { png, titleLines } = await renderer.render(feedHtml(tender, options));
      const file = path.join(out, `feed-${name}.png`);
      writeFileSync(file, png);
      console.log(`${file} (title on ${titleLines} lines, image ${options.image ? path.relative(LIBRARY_DIR, options.image) : 'placeholder'})`);
      const story = await renderer.render(storyHtml(tender, options), STORY_SIZE);
      const storyFile = path.join(out, `story-${name}.png`);
      writeFileSync(storyFile, story.png);
      console.log(`${storyFile} (title on ${story.titleLines} lines)`);
    }
    for (const [name, html, size] of [
      ['archive', archiveHtml(archive, design), undefined],
      ['story-archive', archiveStoryHtml(archive, design), STORY_SIZE],
    ] as const) {
      const file = path.join(out, `${name}.png`);
      writeFileSync(file, (await renderer.render(html, size)).png);
      console.log(file);
    }
    // Every lesson of the educational library (EXT-04), its post and its story. The cost a day is a made-up 10, for
    // the look only: the real one is EDUCATION_DAILY_COST.
    for (const lesson of LESSONS.map((l) => filledLesson(l, 10))) {
      for (const [name, html, size] of [
        [`lesson-${lesson.id}`, lessonHtml(lesson, 'https://tenderegypt.com', design), undefined],
        [`story-lesson-${lesson.id}`, lessonStoryHtml(lesson, 'https://tenderegypt.com', design), STORY_SIZE],
      ] as const) {
        const file = path.join(out, `${name}.png`);
        const { png, titleLines } = await renderer.render(html, size);
        writeFileSync(file, png);
        console.log(`${file} (title on ${titleLines} lines)`);
      }
    }
  }
} finally {
  await renderer.close();
}
