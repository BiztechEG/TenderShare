import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { HiddenFieldsError } from '../src/tenders/content/caption.ts';
import {
  createGeneratedImages,
  cutAtWord,
  FULL_HOOK_MAX,
  FULL_IMAGE_SIZE,
  fullImagePrompt,
  IMAGE_STYLE,
  type ImageApi,
  ImageApiError,
  imagePrompt,
  openAiImages,
  withoutNumbers,
} from '../src/tenders/render/generated-images.ts';
import { paidTender, tender } from './fixtures/tenders.ts';

const KEY = 'sk-proj-TESTKEY1234567890abcdef';
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

describe('CNT-09 the image prompt (ADR-023)', () => {
  it("is built from the tender's title, category and sector, then the library's fixed style", () => {
    const prompt = imagePrompt(tender({ id: 1, title: 'توريد مواسير مياه', category: 'مواسير ومحابس', sector: 'شبكات المياه والصرف' }));
    expect(prompt).toBe(
      `An illustrative photograph for a public tender in Egypt. What it is about is given in Arabic, for its meaning only; write none of these words in the image. Title: توريد مواسير مياه. Category: مواسير ومحابس. Sector: شبكات المياه والصرف. Show the work, the goods or the place the tender is about. ${IMAGE_STYLE}`,
    );
  });

  it('carries no number or date: digits, dates and amounts are taken out, Western and Arabic-Indic alike', () => {
    const prompt = imagePrompt(tender({ id: 1, title: 'توريد 500 طن أسمنت بقيمة 1,250,000 جنيه حتى 2026/12/15 للعملية رقم ٤٥٦ (٢٠٢٦)', category: 'فئة 7', sector: 'قطاع 2' }));
    expect(prompt.replace(IMAGE_STYLE, '')).not.toMatch(/[0-9٠-٩۰-۹]/u);
    expect(prompt).toContain('Title: توريد طن أسمنت بقيمة جنيه حتى للعملية رقم.');
    expect(withoutNumbers('بند 3.5 - 12:30 ، ١٢٣')).toBe('بند - ،');
  });

  it("never carries the entity, the deposit, the booklet's price or the details", () => {
    const t = tender({ id: 1, entity: 'هيئة سرية', details: 'تفاصيل خاصة', deposit: { amount: 9, currency: 'جنيه' } });
    const prompt = imagePrompt(t);
    for (const hidden of ['هيئة سرية', 'تفاصيل خاصة', 'جنيه']) expect(prompt).not.toContain(hidden);
    // A paid tender's teaser image is built the same way, from what the site sends for it.
    expect(imagePrompt(paidTender({ id: 2, title: 'توريد أجهزة' }))).toContain('Title: توريد أجهزة.');
  });

  it('never quotes the Arabic, and asks for none of it to be written in the image (RV23-06)', () => {
    const prompt = imagePrompt(tender({ id: 1, title: 'توريد مواسير مياه' }));
    expect(prompt).not.toMatch(/["“”«»]/u);
    expect(prompt).toContain('write none of these words in the image');
  });

  it('leaves out a part with no value, and an unknown one ("غير محدد")', () => {
    const prompt = imagePrompt(tender({ id: 1, title: 'صيانة مصاعد', category: null, sector: 'غير محدد' }));
    expect(prompt).not.toContain('Category:');
    expect(prompt).not.toContain('Sector:');
  });

  it('keeps the style word for word as the sector library\'s README gives it', () => {
    const readme = readFileSync(path.resolve(import.meta.dirname, '../assets/sectors/README.md'), 'utf8');
    expect(readme).toContain(`> ${IMAGE_STYLE}`);
  });
});

/** A fake OpenAI: answers with `status` and `body`, and keeps each request */
function fakeOpenAi(answer: () => Response | Promise<Response>) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchFn = async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return answer();
  };
  return { requests, fetchFn };
}
const imageAnswer = (image: Buffer = JPG) => new Response(JSON.stringify({ data: [{ b64_json: image.toString('base64') }] }), { status: 200 });

describe('CNT-16 the whole image prompt (ADR-059)', () => {
  const example = tender({
    id: 7,
    title: 'توريد 500 طن أسمنت',
    category: 'مواد بناء',
    sector: 'المقاولات',
    city: 'أسيوط',
    deadline: '2026-12-15',
    entity: 'الهيئة العامة للأبنية',
    public_url: 'https://www.tenderegypt.test/s/7',
  });

  it("CNT-16: asks for the post's text exactly as the design shows it, from the API's values, its numbers included", () => {
    const prompt = fullImagePrompt(example);
    expect(prompt).toContain('«توريد 500 طن أسمنت»');
    expect(prompt).toContain('«المحافظة: أسيوط»');
    expect(prompt).toContain('«آخر موعد: الثلاثاء 15 ديسمبر»');
    expect(prompt).toContain('«www.tenderegypt.test»');
    // The scene is described without the numbers, for its meaning only.
    expect(prompt).toContain('(in Arabic, for its meaning: توريد طن أسمنت، مواد بناء، المقاولات)');
    expect(prompt).toContain('Write no other word, letter or number.');
    expect(prompt).toContain('leave the top-right corner empty');
  });

  it("CNT-16: never carries the entity, the deposit, the booklet's price or the details; a city left out is not asked for", () => {
    const prompt = fullImagePrompt({ ...example, city: null, deposit: { amount: 12345, currency: 'جنيه' }, document_price: { amount: 678, currency: 'جنيه' }, details: 'تفاصيل سرية' });
    for (const hidden of ['الهيئة العامة للأبنية', '12,345', '12345', '678', 'تفاصيل سرية', 'المحافظة']) expect(prompt).not.toContain(hidden);
  });

  it('CNT-16: cuts a long title at a word, and refuses a paid teaser that came with a field only subscribers see', () => {
    const long = 'توريد وتركيب وتشغيل وصيانة محطة معالجة مياه الصرف الصحي بقرية الرياينة مركز أبو تيج محافظة أسيوط شاملة الأعمال المدنية';
    const hook = /«([^»]+)»/u.exec(fullImagePrompt({ ...example, title: long }).split('large and bold: ')[1]!)![1]!;
    expect(hook.length).toBeLessThanOrEqual(FULL_HOOK_MAX);
    expect(hook.endsWith('…')).toBe(true);
    expect(long.startsWith(hook.slice(0, -1))).toBe(true);
    expect(cutAtWord('قصير', 10)).toBe('قصير');
    expect(() => fullImagePrompt(paidTender({ id: 8, deposit: { amount: 1, currency: 'جنيه' } }))).toThrow(HiddenFieldsError);
  });
});

describe('CNT-09 the OpenAI image API', () => {
  it('asks for one landscape JPEG with the model and quality, the key only in the Authorization header', async () => {
    const { requests, fetchFn } = fakeOpenAi(() => imageAnswer());
    const api = openAiImages({ apiKey: KEY, model: 'gpt-image-2', quality: 'medium', fetchFn });
    expect(await api.generate('a prompt')).toEqual(JPG);
    expect(requests).toHaveLength(1);
    const { url, init } = requests[0]!;
    expect(url).toBe('https://api.openai.com/v1/images/generations');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body as string)).toEqual({ model: 'gpt-image-2', prompt: 'a prompt', size: '1536x1024', quality: 'medium', n: 1, output_format: 'jpeg' });
    expect(init.body as string).not.toContain(KEY);
  });

  it('CNT-16: asks for a portrait image when given its size', async () => {
    const { requests, fetchFn } = fakeOpenAi(() => imageAnswer());
    await openAiImages({ apiKey: KEY, model: 'gpt-image-2', quality: 'medium', fetchFn }).generate('a prompt', FULL_IMAGE_SIZE);
    expect(JSON.parse(requests[0]!.init.body as string)).toMatchObject({ size: '1024x1536' });
  });

  it('refuses an answer that is an error, has no image, or is not an image; never repeating the key', async () => {
    const cases: [() => Response, RegExp][] = [
      [() => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}. And sk-proj-abc***xyz` } }), { status: 401 }), /OpenAI answered 401: Incorrect API key provided: \[the key\]\. And \[the key\]/],
      [() => new Response(JSON.stringify({ error: { message: 'Your request was rejected by the safety system' } }), { status: 400 }), /OpenAI answered 400: Your request was rejected/],
      [() => new Response(JSON.stringify({ data: [] }), { status: 200 }), /OpenAI answered with no image/],
      [() => imageAnswer(Buffer.from('not an image')), /not a JPEG, PNG or WebP image/],
      [() => new Response('<html>busy</html>', { status: 502 }), /OpenAI answered 502 with no JSON/],
    ];
    for (const [answer, message] of cases) {
      const api = openAiImages({ apiKey: KEY, model: 'gpt-image-2', quality: 'medium', fetchFn: fakeOpenAi(answer).fetchFn });
      const error = (await api.generate('p').catch((err: unknown) => err)) as Error;
      expect(error).toBeInstanceOf(ImageApiError);
      expect(error.message).toMatch(message);
      expect(error.message).not.toContain(KEY);
      expect(error.message).not.toContain('TESTKEY');
    }
  });

  it('gives up on a request after its time limit, and on no answer', async () => {
    const slow = openAiImages({
      apiKey: KEY,
      model: 'gpt-image-2',
      quality: 'medium',
      timeoutMs: 20,
      fetchFn: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    const late = (await slow.generate('p').catch((err: unknown) => err)) as ImageApiError;
    expect(late.message).toBe('OpenAI gave no answer within 0.02 seconds');
    expect(late.timedOut).toBe(true);
    const down = openAiImages({ apiKey: KEY, model: 'gpt-image-2', quality: 'medium', fetchFn: async () => Promise.reject(new Error(`connect refused for ${KEY}`)) });
    const error = (await down.generate('p').catch((err: unknown) => err)) as Error;
    expect(error.message).toBe('OpenAI gave no answer: connect refused for [the key]');
    expect((error as ImageApiError).timedOut).toBe(false);
  });
});

function setup(options: { api?: ImageApi | null; perDay?: number } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-generated-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  let clock = new Date('2026-11-28T07:05:00+02:00');
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const images = createGeneratedImages({ db, dataDir, log, api: options.api === undefined ? { generate: async () => JPG } : options.api, perDay: options.perDay ?? 10, now: () => clock });
  return {
    db,
    dataDir,
    images,
    logged,
    at: (iso: string) => {
      clock = new Date(iso);
    },
  };
}

describe('CNT-09 the daily cap and the fallback (ADR-026)', () => {
  it("saves each image under the day's folder, a second one of the same tender in a new file", async () => {
    const { images, dataDir, db } = setup();
    expect(await images.make(tender({ id: 7 }), '2026-11-28')).toEqual({ file: path.join(dataDir, 'images', '2026-11-28', 'generated', '7.jpg') });
    expect(await images.make(tender({ id: 7 }), '2026-11-28')).toEqual({ file: path.join(dataDir, 'images', '2026-11-28', 'generated', '7-2.jpg') });
    expect(readFileSync(path.join(dataDir, 'images', '2026-11-28', 'generated', '7.jpg'))).toEqual(JPG);
    expect(db.prepare('SELECT day, tender_id FROM generated_images').all()).toEqual([
      { day: '2026-11-28', tender_id: 7 },
      { day: '2026-11-28', tender_id: 7 },
    ]);
  });

  it("CNT-16: makes a whole post's image from its own prompt, portrait, in a file of its own; it counts in the same cap", async () => {
    const asked: [string, string | undefined][] = [];
    const { images, dataDir, db } = setup({ api: { generate: async (prompt, size) => (asked.push([prompt, size]), JPG) }, perDay: 2 });
    const t = tender({ id: 7 });
    expect(await images.make(t, '2026-11-28', 'full')).toEqual({ file: path.join(dataDir, 'images', '2026-11-28', 'generated', '7-full.jpg') });
    expect(await images.make(t, '2026-11-28')).toEqual({ file: path.join(dataDir, 'images', '2026-11-28', 'generated', '7.jpg') });
    expect(asked).toEqual([[fullImagePrompt(t), FULL_IMAGE_SIZE], [imagePrompt(t), undefined]]);
    expect(await images.make(t, '2026-11-28', 'full')).toEqual({ fallback: 'cap' });
    expect(db.prepare('SELECT COUNT(*) AS n FROM generated_images').get()).toEqual({ n: 2 });
  });

  it('is off without a key', async () => {
    const { images } = setup({ api: null });
    expect(images.ready()).toBe(false);
    expect(await images.make(tender({ id: 1 }), '2026-11-28')).toEqual({ fallback: 'off' });
  });

  it('makes at most OPENAI_IMAGES_PER_DAY images a Cairo day, and starts again the next Cairo day', async () => {
    let calls = 0;
    const { images, at, logged } = setup({ api: { generate: async () => (calls++, JPG) }, perDay: 2 });
    await images.make(tender({ id: 1 }), '2026-11-28');
    await images.make(tender({ id: 2 }), '2026-11-28');
    expect(images.ready()).toBe(false);
    expect(await images.make(tender({ id: 3 }), '2026-11-28')).toEqual({ fallback: 'cap' });
    expect(await images.make(tender({ id: 4 }), '2026-11-28')).toEqual({ fallback: 'cap' });
    expect(calls).toBe(2);
    expect(logged.filter((m) => m.includes('OPENAI_IMAGES_PER_DAY'))).toHaveLength(1);
    // 23:30 UTC on the 28th is 01:30 on the 29th in Cairo: a new day.
    at('2026-11-28T23:30:00Z');
    expect(images.ready()).toBe(true);
    expect(await images.make(tender({ id: 5 }), '2026-11-29')).toHaveProperty('file');
  });

  it('leaves the API alone for 10 minutes after a failure, then asks again', async () => {
    let calls = 0;
    const api: ImageApi = {
      generate: async () => {
        calls++;
        if (calls === 1) throw new ImageApiError(`OpenAI answered 500`);
        return JPG;
      },
    };
    const { images, at, logged } = setup({ api });
    expect(await images.make(tender({ id: 1 }), '2026-11-28')).toEqual({ fallback: 'failed' });
    expect(images.ready()).toBe(false);
    at('2026-11-28T07:14:00+02:00');
    expect(await images.make(tender({ id: 2 }), '2026-11-28')).toEqual({ fallback: 'failed' });
    expect(calls).toBe(1);
    at('2026-11-28T07:15:00+02:00');
    expect(images.ready()).toBe(true);
    expect(await images.make(tender({ id: 3 }), '2026-11-28')).toHaveProperty('file');
    expect(logged[0]).toBe('No generated image for tender 1; the image API is left alone for 10 minutes and the post takes a library image: OpenAI answered 500');
  });

  it('counts a request that timed out in the cap, as OpenAI may have made and billed it, but not a refused one (RV23-04)', async () => {
    const answers = [new ImageApiError('OpenAI gave no answer within 120 seconds', true), new ImageApiError('OpenAI answered 400')];
    const api: ImageApi = {
      generate: async () => {
        const next = answers.shift();
        if (next) throw next;
        return JPG;
      },
    };
    const { images, at, db } = setup({ api, perDay: 2 });
    expect(await images.make(tender({ id: 1 }), '2026-11-28')).toEqual({ fallback: 'failed' });
    at('2026-11-28T07:20:00+02:00');
    expect(await images.make(tender({ id: 2 }), '2026-11-28')).toEqual({ fallback: 'failed' });
    expect(db.prepare('SELECT tender_id, file FROM generated_images').all()).toEqual([{ tender_id: 1, file: null }]);
    at('2026-11-28T07:40:00+02:00');
    expect(await images.make(tender({ id: 3 }), '2026-11-28')).toHaveProperty('file');
    expect(await images.make(tender({ id: 4 }), '2026-11-28')).toEqual({ fallback: 'cap' });
  });

  it('keeps the day\'s count when the program starts again: it is read from the database', async () => {
    let calls = 0;
    const first = setup({ api: { generate: async () => (calls++, JPG) }, perDay: 1 });
    await first.images.make(tender({ id: 1 }), '2026-11-28');
    const again = createGeneratedImages({ db: first.db, dataDir: first.dataDir, log: { info: () => {}, warn: () => {}, error: () => {} }, api: { generate: async () => (calls++, JPG) }, perDay: 1, now: () => new Date('2026-11-28T09:00:00+02:00') });
    expect(again.ready()).toBe(false);
    expect(await again.make(tender({ id: 2 }), '2026-11-28')).toEqual({ fallback: 'cap' });
    expect(calls).toBe(1);
  });

  it('never writes the key to the log, whatever the API answers', async () => {
    const api = openAiImages({
      apiKey: KEY,
      model: 'gpt-image-2',
      quality: 'medium',
      fetchFn: async () => new Response(JSON.stringify({ error: { message: `bad key ${KEY}` } }), { status: 401 }),
    });
    const { images, logged } = setup({ api });
    await images.make(tender({ id: 1 }), '2026-11-28');
    expect(logged).toHaveLength(1);
    expect(logged.join('\n')).not.toContain('TESTKEY');
  });
});
