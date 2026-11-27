// Renders sample feed posts to data/samples/ so the design can be looked at: `npm run feed:samples`.
// The tenders are made up for the look only; nothing here is published. Each takes the first image of its main
// sector from the library (CNT-04), or the placeholder while the library has none.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Tender } from '../site/tender.ts';
import { LIBRARY_DIR } from './check-images.ts';
import { createRenderer, feedHtml } from './feed.ts';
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
  sector: 'اجهزة حاساب و برمجيات',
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
  ['long-title', { ...base, id: 184240, title: 'توريد وتركيب وتشغيل وصيانة محطة معالجة مياه الصرف الصحي بقرية الرياينة مركز أبو تيج محافظة أسيوط شاملة الأعمال المدنية والكهروميكانيكية', type: 'ممارسة محدودة', sector: 'شبكات المياة و الصرف', city: 'أسيوط', deposit: null, document_price: egp(1500) }],
  ['no-city-no-money', { ...base, id: 184251, title: 'أعمال نظافة وأمن مباني الإدارة التعليمية', type: 'مزايدة', sector: 'النظافة و شئون البيئة', city: null, deposit: null, document_price: null }],
  // A paid tender's teaser (CNT-07): the site sends no entity, deposit, booklet or details for it.
  ['paid-teaser', { ...base, id: 184262, title: 'توريد وتركيب مصاعد لمبنى إداري بالعاصمة الإدارية', sector: 'التشييد و البناء', city: 'القاهرة', details: null, entity: null, deposit: null, document_price: null, access: 'paid' }],
];

const { library } = readImageLibrary(LIBRARY_DIR);
const imageOf = (tender: Tender) => {
  const first = library.get(groupOf(tender.sector))?.[0];
  return first ? path.join(LIBRARY_DIR, first) : null;
};

mkdirSync(OUT, { recursive: true });
const renderer = await createRenderer();
try {
  for (const [name, tender] of samples) {
    const { png, titleLines } = await renderer.render(feedHtml(tender, { entityNameMode: 'real', image: imageOf(tender) }));
    const file = path.join(OUT, `feed-${name}.png`);
    writeFileSync(file, png);
    console.log(`${file} (title on ${titleLines} lines, image ${imageOf(tender) ? path.relative(LIBRARY_DIR, imageOf(tender)!) : 'placeholder'})`);
  }
} finally {
  await renderer.close();
}
