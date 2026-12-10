import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Db, openDatabase, runSchemaSteps } from '../src/engine/db/database.ts';
import { ENGINE_SCHEMA } from '../src/engine/db/steps.ts';
import type { Logger } from '../src/engine/logger.ts';
import {
  CAPTION_INSTRUCTIONS,
  captionInput,
  OPENING_CHECK_NOTES,
  checkOpening,
  createAiCaptions,
  OPENING_MAX_CHARS,
  openAiText,
  type OpenAiTextOptions,
  programCaptions,
  type TextApi,
  TextApiError,
} from '../src/tenders/content/ai-captions.ts';
import { GENERIC_ENTITY, HiddenFieldsError, openingLines } from '../src/tenders/content/caption.ts';
import { TENDERS_SCHEMA } from '../src/tenders/db/steps.ts';
import { paidTender, tender } from './fixtures/tenders.ts';

const KEY = 'sk-proj-TESTKEY1234567890abcdef';
/** The fixture's deadline (2026-12-15) as the template writes it */
const DEADLINE = 'الثلاثاء 15 ديسمبر 2026';
const T = tender({ id: 7, title: 'توريد 500 طن أسمنت', city: 'أسيوط', entity: 'الهيئة العامة للأبنية', deposit: { amount: 12345, currency: 'جنيه' }, document_price: { amount: 678, currency: 'جنيه' } });
const GOOD = `🏗️ فرصة في أسيوط\nالهيئة العامة للأبنية محتاجة توريد 500 طن أسمنت\n📅 آخر ميعاد: ${DEADLINE}`;

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

/** A fake OpenAI: answers with `answer()`, and keeps each request */
function fakeOpenAi(answer: () => Response | Promise<Response>) {
  const requests: { url: string; init: RequestInit }[] = [];
  const fetchFn = async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return answer();
  };
  return { requests, fetchFn };
}
const textAnswer = (text: string, status = 'completed') =>
  new Response(JSON.stringify({ status, output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text }] }] }), { status: 200 });

describe('CNT-17 the OpenAI text API (ADR-062)', () => {
  it('CNT-17: asks the Responses API with the model, the instructions and the input, the key only in the Authorization header', async () => {
    const { requests, fetchFn } = fakeOpenAi(() => textAnswer(`  ${GOOD}\n`));
    const api = openAiText({ apiKey: KEY, model: 'gpt-6.1-terra', fetchFn });
    expect(await api.write('the instructions', 'the input')).toBe(GOOD);
    const { url, init } = requests[0]!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body as string)).toEqual({ model: 'gpt-6.1-terra', instructions: 'the instructions', input: 'the input', max_output_tokens: 2000 });
  });

  it('CNT-17: refuses an error, an unfinished answer, one with no text and one that is not JSON; never repeating the key', async () => {
    const cases: [() => Response, RegExp][] = [
      [() => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}` } }), { status: 401 }), /OpenAI answered 401: Incorrect API key provided: \[the key\]/],
      [() => new Response(JSON.stringify({ error: { message: 'The model `gpt-9` does not exist' } }), { status: 404 }), /OpenAI answered 404: The model/],
      [() => textAnswer('half a capt', 'incomplete'), /OpenAI's answer is incomplete, not completed/],
      [() => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'reasoning' }] }), { status: 200 }), /OpenAI answered with no text/],
      [() => textAnswer('   '), /OpenAI answered with no text/],
      [() => new Response('<html>busy</html>', { status: 502 }), /OpenAI answered 502 with no JSON/],
      // RV66-10: JSON of the wrong shape is a failed ask, not an error that stops the day.
      [() => new Response(JSON.stringify({ status: 'completed', output: {} }), { status: 200 }), /OpenAI answered with no text/],
      [() => new Response(JSON.stringify({ status: 'completed', output: [null, 5, { type: 'message', content: 'x' }] }), { status: 200 }), /OpenAI answered with no text/],
      [() => new Response(JSON.stringify([1, 2]), { status: 200 }), /OpenAI answered with no text/],
    ];
    for (const [answer, message] of cases) {
      const api = openAiText({ apiKey: KEY, model: 'm', fetchFn: fakeOpenAi(answer).fetchFn });
      const error = (await api.write('i', 'x').catch((err: unknown) => err)) as Error;
      expect(error).toBeInstanceOf(TextApiError);
      expect(error.message).toMatch(message);
      expect(error.message).not.toContain('TESTKEY');
    }
  });

  it('CNT-17: gives up after its time limit, and on no answer', async () => {
    const slow = openAiText({
      apiKey: KEY,
      model: 'm',
      timeoutMs: 20,
      fetchFn: (_url, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
    });
    const late = (await slow.write('i', 'x').catch((err: unknown) => err)) as TextApiError;
    expect(late.message).toBe('OpenAI gave no answer within 0.02 seconds');
    expect(late.timedOut).toBe(true);
    const down = openAiText({ apiKey: KEY, model: 'm', fetchFn: async () => Promise.reject(new Error(`refused for ${KEY}`)) });
    expect(((await down.write('i', 'x').catch((err: unknown) => err)) as Error).message).toBe('OpenAI gave no answer: refused for [the key]');
  });

  it('ENG-01: says when OpenAI could not be asked now, apart from a failure about the text sent (ADR-078)', async () => {
    const failed = async (answer: () => Response | Promise<Response>) =>
      (await openAiText({ apiKey: KEY, model: 'm', fetchFn: async () => answer() }).write('i', 'x').catch((err: unknown) => err)) as TextApiError;
    const error = (status: number) => () => new Response(JSON.stringify({ error: { message: 'no' } }), { status });
    for (const status of [401, 403, 404, 429, 500, 503]) expect([status, (await failed(error(status))).unavailable]).toEqual([status, true]);
    expect((await failed(() => new Response('<html>busy</html>', { status: 502 }))).unavailable).toBe(true);
    expect((await failed(() => Promise.reject(new Error('ECONNRESET')))).unavailable).toBe(true);
    expect(new TextApiError('OpenAI gave no answer within 60 seconds', true).unavailable).toBe(true);
    // The text sent was refused, or the answer was no text: the comment's own.
    expect(await failed(error(400))).toMatchObject({ status: 400, unavailable: false });
    expect(await failed(() => textAnswer('   '))).toMatchObject({ status: 200, unavailable: false });
    expect(await failed(() => textAnswer('half', 'incomplete'))).toMatchObject({ status: 200, unavailable: false });
  });
});

describe('CNT-17 what the AI is asked (ADR-062)', () => {
  it("CNT-17: gives the tender's values as its caption shows them, and its template opening as the style's example", () => {
    const input = captionInput(T, 'real');
    for (const fact of ['- النوع: مناقصة عامة', '- القطاع: قطاع تجريبي', '- المحافظة: أسيوط', '- العنوان: توريد 500 طن أسمنت', '- الجهة: الهيئة العامة للأبنية', `- آخر موعد: ${DEADLINE}`]) {
      expect(input).toContain(fact);
    }
    expect(input.endsWith(openingLines(T, 'real').join('\n'))).toBe(true);
    // The deposit, the booklet's price and the details are never sent: the caption does not show them (ADR-058).
    for (const hidden of ['12345', '12,345', '678', 'نص تجريبي']) expect(input).not.toContain(hidden);
    expect(CAPTION_INSTRUCTIONS).toContain('Never mention subscribers');
  });

  it("CNT-17: sends the generic entity with ENTITY_NAME_MODE=generic, a paid teaser's fields only, and leaves out what has no value", () => {
    expect(captionInput(T, 'generic')).toContain(`- الجهة: ${GENERIC_ENTITY}`);
    expect(captionInput(T, 'generic')).not.toContain('الهيئة العامة للأبنية');
    const paid = captionInput(paidTender({ id: 8, title: 'توريد أجهزة', city: null }), 'real');
    expect(paid).not.toContain('- الجهة');
    expect(paid).not.toContain('- المحافظة');
    expect(paid).toContain('Its other details are on the site');
    expect(() => captionInput(paidTender({ id: 9, entity: 'سرية' }), 'real')).toThrow(HiddenFieldsError);
  });
});

describe('CNT-17 the checks on the AI opening (ADR-062)', () => {
  const problem = (text: string, t = T) => {
    const checked = checkOpening(text, t, 'real');
    return 'problem' in checked ? checked.problem : null;
  };
  const failed = (text: string, t = T) => {
    const checked = checkOpening(text, t, 'real');
    return 'check' in checked ? checked.check : null;
  };

  it('CNT-17: takes an opening with the deadline as given and only the numbers of the values, as trimmed lines', () => {
    expect(checkOpening(`\n ${GOOD.replace('\n', '\n\n')} \n`, T, 'real')).toEqual({ lines: GOOD.split('\n') });
  });

  it('CNT-17: refuses a deadline not written as given, and a number not in the values (ADR-003)', () => {
    expect(problem(GOOD.replace(DEADLINE, 'الثلاثاء 16 ديسمبر 2026'))).toBe(`it does not write the deadline as given (${DEADLINE})`);
    expect(problem(GOOD.replace(DEADLINE, '15/12/2026'))).toMatch(/deadline/);
    expect(problem(`${GOOD}\nالتأمين 12,345 جنيه`)).toBe("it has a number that is not in the tender's values (12345)");
    expect(problem(`${GOOD}\nرقم 98765`)).toBe("it has a number that is not in the tender's values (98765)");
    // Arabic-Indic digits are read as the numbers they are: ٥٠٠ is the title's 500, ٧٠٠ is not.
    expect(problem(GOOD.replace('500', '٥٠٠'))).toBeNull();
    expect(problem(GOOD.replace('500', '٧٠٠'))).toBe("it has a number that is not in the tender's values (700)");
  });

  it('CNT-17: refuses a link, a hashtag, a mention, subscriber wording and markdown; a title that says "مشترك" itself is no problem', () => {
    expect(problem(`${GOOD}\nwww.tenderegypt.com`)).toBe('it has a link, a hashtag or a mention');
    expect(problem(`${GOOD}\nhttps://x.test`)).toBe('it has a link, a hashtag or a mention');
    expect(problem(`${GOOD} #مناقصات`)).toBe('it has a link, a hashtag or a mention');
    expect(problem(`${GOOD}\n@tenderegypt`)).toBe('it has a link, a hashtag or a mention');
    expect(problem(`${GOOD}\nالتفاصيل للمشتركين`)).toBe('it speaks of subscribers');
    expect(problem(`${GOOD}\nاشترك دلوقتي`)).toBe('it speaks of subscribers');
    expect(problem(`**${GOOD}**`)).toBe('it is written in markdown');
    expect(problem(`${GOOD}\n- بند`)).toBe('it is written in markdown');
    const joint = tender({ id: 3, title: 'مشروع مشترك لتطوير ميناء' });
    expect(problem(`مشروع مشترك لتطوير ميناء.\n📅 ${DEADLINE}`, joint)).toBeNull();
    expect(problem(`مشروع مشترك.\nللمشتركين بس\n📅 ${DEADLINE}`, joint)).toBe('it speaks of subscribers');
  });

  it('CNT-17: refuses an empty opening, over 6 lines, or over 500 characters', () => {
    expect(problem(' \n ')).toBe('it is empty');
    expect(problem(`${GOOD}\nا\nب\nج\nد`)).toBe('it has 7 lines, over 6');
    const long = `${'ا'.repeat(OPENING_MAX_CHARS - DEADLINE.length)}\n${DEADLINE}`;
    expect(problem(long)).toBe(`it has ${OPENING_MAX_CHARS + 1} characters, over 500`);
    expect(problem(long.slice(1))).toBeNull();
  });

  it('RV66-02: compares whole numbers, so allowed digits joined by a point or a comma are refused', () => {
    // The facts have 500 and 15: neither 500.15 nor 500,15 nor ٥٠٠٫١٥ is one of them.
    expect(problem(GOOD.replace('500', '500.15'))).toBe("it has a number that is not in the tender's values (500.15)");
    expect(problem(GOOD.replace('500', '500,15'))).toBe("it has a number that is not in the tender's values (500,15)");
    expect(problem(GOOD.replace('500', '٥٠٠٫١٥'))).toBe("it has a number that is not in the tender's values (500.15)");
    // A point that ends a sentence is no fraction.
    expect(problem(GOOD.replace('أسمنت', 'أسمنت 500.'))).toBeNull();
    const decimal = tender({ id: 4, title: 'توريد 1.5 طن', deadline: '2026-12-15' });
    expect(problem(`توريد 1.5 طن\n📅 ${DEADLINE}`, decimal)).toBeNull();
  });

  it('RV66-03: refuses another date beside the deadline: a month or a weekday no value has, or a date in digits', () => {
    expect(problem(`آخر ميعاد 15 يناير 2026 بدل ${DEADLINE}`)).toBe('it has a date that is not the deadline (يناير, 15 يناير 2026)');
    expect(problem(`${GOOD}\nوالفتح يوم الخميس`)).toBe('it has a date that is not the deadline (الخميس)');
    expect(problem(`${GOOD}\nوالفتح 15/12`)).toBe('it has a date that is not the deadline (15/12)');
    expect(failed(`${GOOD}\nوالفتح 15-12-2026`)).toBe('date');
    // The deadline's own words, and a date the title itself has, are no problem; "ممارسة" is not the month مارس.
    expect(problem(`${GOOD}\nيعني يوم الثلاثاء في ديسمبر`)).toBeNull();
    const numbered = tender({ id: 5, type: 'ممارسة عامة', title: 'مناقصة رقم 15/2026 لتوريد أسمنت', deadline: '2026-12-15' });
    expect(problem(`ممارسة عامة: مناقصة رقم 15/2026\n📅 ${DEADLINE}`, numbered)).toBeNull();
    expect(problem(`ممارسة عامة\n📅 ${DEADLINE}\nوالفتح 3 مارس`, numbered)).toBe('it has a date that is not the deadline (مارس, 3 مارس)');
  });

  it('RV67-03: refuses a day of a month no value has as written, though its number and its month are each in the values', () => {
    const october = tender({ id: 8, title: 'توريد 500 طن أسمنت', city: '6 أكتوبر', deadline: '2026-12-15' });
    const good = `🏗️ فرصة في 6 أكتوبر\nتوريد 500 طن أسمنت\n📅 آخر ميعاد: ${DEADLINE}`;
    expect(problem(good, october)).toBeNull();
    expect(problem(`${good}\nيعني ١٥ ديسمبر`, october)).toBeNull();
    expect(problem(`آخر موعد 6 ديسمبر 2026 بدل ${DEADLINE}\n6 أكتوبر`, october)).toBe('it has a date that is not the deadline (6 ديسمبر 2026)');
    expect(failed(`${good}\nالثلاثاء 6 ديسمبر`, october)).toBe('date');
    expect(failed(`${good}\n15 ديسمبر 2025`, october)).toBe('date');
  });

  it('RV66-04: refuses a bare domain of any kind, not only .com', () => {
    for (const link of ['t.me/tenderegypt', 'tenderegypt.org', 'bit.ly/x1', 'Example.NET']) {
      expect(problem(`${GOOD}\n${link}`)).toBe('it has a link, a hashtag or a mention');
    }
  });

  it('RV67-04: a domain-like word the values have, like ASP.NET in the title, is no link; one they do not have still is', () => {
    const asp = tender({ id: 9, title: 'تطوير تطبيقات ASP.NET', deadline: '2026-12-15' });
    expect(problem(`تطوير تطبيقات ASP.NET\n📅 ${DEADLINE}`, asp)).toBeNull();
    expect(problem(`تطوير تطبيقات asp.net\n📅 ${DEADLINE}`, asp)).toBeNull();
    expect(problem(`تطوير تطبيقات ASP.NET على tenderegypt.org\n📅 ${DEADLINE}`, asp)).toBe('it has a link, a hashtag or a mention');
    expect(problem(`تطوير تطبيقات https://ASP.NET\n📅 ${DEADLINE}`, asp)).toBe('it has a link, a hashtag or a mention');
  });

  it('RV67-05: a number is compared by its value: 1500, 1,500 and ١٬٥٠٠ are one number; 15,00 is no 1500', () => {
    const tons = tender({ id: 10, title: 'توريد 1500 طن أسمنت', deadline: '2026-12-15' });
    for (const n of ['1500', '1,500', '١٬٥٠٠', '١٥٠٠']) expect(problem(`توريد ${n} طن أسمنت\n📅 ${DEADLINE}`, tons), n).toBeNull();
    const grouped = tender({ id: 11, title: 'توريد 1,500 طن أسمنت', deadline: '2026-12-15' });
    expect(problem(`توريد 1500 طن أسمنت\n📅 ${DEADLINE}`, grouped)).toBeNull();
    expect(problem(`توريد 15,00 طن أسمنت\n📅 ${DEADLINE}`, tons)).toBe("it has a number that is not in the tender's values (15,00)");
  });

  it("RV66-05: refuses a phone number even when the tender's title has it, and a call to phone", () => {
    const withPhone = tender({ id: 6, title: 'توريد أسمنت للاستفسار 01211117218', deadline: '2026-12-15' });
    expect(problem(`للاستفسار 01211117218\n📅 ${DEADLINE}`, withPhone)).toBe('it has a phone number or a call to phone');
    expect(problem(`${GOOD}\nكلمنا على ٠١٢ ١١١١ ٧٢١٨`)).toBe('it has a phone number or a call to phone');
    expect(problem(`${GOOD}\nاتصل بينا`)).toBe('it has a phone number or a call to phone');
    expect(problem(`${GOOD}\nابعتلنا واتساب`)).toBe('it has a phone number or a call to phone');
    // A title about phones is no call to phone.
    const phones = tender({ id: 7, title: 'توريد أجهزة هاتف', deadline: '2026-12-15' });
    expect(problem(`توريد أجهزة هاتف\n📅 ${DEADLINE}`, phones)).toBeNull();
  });

  it('RV66-06: reads subscriber wording through hamzas and diacritics', () => {
    for (const words of ['إشترك دلوقتي', 'أشترك', 'اشْتَرِكْ معانا', 'لِلْمُشْتَرِكِين', 'بالإشتراك', 'مشـــتركين']) {
      expect(problem(`${GOOD}\n${words}`), words).toBe('it speaks of subscribers');
    }
  });

  it('RV66-13: names the check that failed, for the board', () => {
    expect(failed(' ')).toBe('empty');
    expect(failed(GOOD.replace(DEADLINE, 'قريب'))).toBe('deadline');
    expect(failed(`${GOOD}\n#x`)).toBe('link');
    expect(failed(`${GOOD}\nللمشتركين`)).toBe('subscribers');
    expect(failed(`${GOOD}\nالتأمين 12345`)).toBe('number');
    expect(failed(GOOD)).toBeNull();
    expect(Object.keys(OPENING_CHECK_NOTES).sort()).toEqual(['chars', 'date', 'deadline', 'empty', 'lines', 'link', 'markdown', 'number', 'phone', 'subscribers']);
  });
});

function setup(options: { api?: TextApi | null; perDay?: number } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'tendershare-captions-'));
  cleanup.push(() => rmSync(dataDir, { recursive: true, force: true }));
  const db: Db = openDatabase(dataDir);
  cleanup.push(() => db.close());
  runSchemaSteps(db, [ENGINE_SCHEMA, TENDERS_SCHEMA]);
  let clock = new Date('2026-11-28T07:05:00+02:00');
  const logged: string[] = [];
  const log: Logger = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const asked: string[] = [];
  let answer: (input: string) => string = () => GOOD;
  const api: TextApi = {
    write: async (_instructions, input) => {
      asked.push(input);
      return answer(input);
    },
  };
  const captions = createAiCaptions({ db, log, api: options.api === undefined ? api : options.api, model: 'gpt-6.1-terra', perDay: options.perDay ?? 30, entityNameMode: 'real', now: () => clock });
  return {
    db,
    captions,
    asked,
    logged,
    answer: (next: (input: string) => string) => {
      answer = next;
    },
    at: (iso: string) => {
      clock = new Date(iso);
    },
    rows: () => db.prepare('SELECT tender_id, day, asked, opening, fallback, reason, model FROM caption_openings ORDER BY id').all(),
  };
}
const fits = () => null;

describe('CNT-17 each tender caption opening from the AI (ADR-062)', () => {
  it('CNT-17: asks once per tender, records the opening with its model, and gives it again without asking', async () => {
    const { captions, asked, rows } = setup();
    expect(await captions.write(T, fits)).toEqual({ lines: GOOD.split('\n') });
    expect(await captions.write(T, fits)).toEqual({ lines: GOOD.split('\n') });
    expect(asked).toEqual([captionInput(T, 'real')]);
    expect(rows()).toEqual([{ tender_id: 7, day: '2026-11-28', asked: 1, opening: JSON.stringify(GOOD.split('\n')), fallback: null, reason: null, model: 'gpt-6.1-terra' }]);
    expect(captions.of(7)).toEqual({ lines: GOOD.split('\n') });
    expect(captions.of(8)).toBeNull();
  });

  it('CNT-17: with no key, never asks: the template, "off"', async () => {
    const { captions, rows } = setup({ api: null });
    expect(await captions.write(T, fits)).toEqual({ fallback: 'off', why: null });
    expect(rows()).toMatchObject([{ asked: 0, fallback: 'off', model: null }]);
  });

  it("CNT-17: over the day's cap, the template; the next Cairo day asks again", async () => {
    const { captions, asked, logged, at } = setup({ perDay: 1 });
    await captions.write(T, fits);
    expect(await captions.write(tender({ id: 8 }), fits)).toEqual({ fallback: 'cap', why: null });
    expect(await captions.write(tender({ id: 9 }), fits)).toEqual({ fallback: 'cap', why: null });
    expect(logged.filter((m) => m.includes('OPENAI_CAPTIONS_PER_DAY'))).toHaveLength(1);
    // A caption left to the template for the cap is asked again once there is room.
    at('2026-11-29T07:05:00+02:00');
    expect(await captions.write(tender({ id: 8, title: 'توريد', deadline: '2026-12-15' }), fits)).toMatchObject({ fallback: 'rejected' });
    expect(asked).toHaveLength(2);
  });

  it('CNT-17 RV66-07: a failure gives the template and leaves the API alone for 10 minutes; a failed ask counts in the cap and is never asked again', async () => {
    let calls = 0;
    const failing: TextApi = {
      write: async () => {
        calls += 1;
        throw new TextApiError('OpenAI gave no answer within 60 seconds', true);
      },
    };
    const { captions, logged, at, rows, db } = setup({ api: failing, perDay: 2 });
    expect(await captions.write(T, fits)).toEqual({ fallback: 'failed', why: 'OpenAI gave no answer within 60 seconds' });
    expect(logged.at(-1)).toMatch(/^No AI caption for tender 7; the text API is left alone for 10 minutes/);
    expect(await captions.write(tender({ id: 8 }), fits)).toEqual({ fallback: 'failed', why: 'the text API is left alone after a failure' });
    expect(rows()).toMatchObject([{ asked: 1 }, { asked: 0 }]);
    at('2026-11-28T07:16:00+02:00');
    // A timed-out ask may have been billed: the tender keeps the template, unasked (one ask per tender).
    expect(await captions.write(T, fits)).toEqual({ fallback: 'failed', why: 'OpenAI gave no answer within 60 seconds' });
    expect(calls).toBe(1);
    // Tender 8 was only left to the template in the pause: it is asked now. Two asks today: the cap of 2 is reached.
    await captions.write(tender({ id: 8 }), fits);
    expect(calls).toBe(2);
    expect(await captions.write(tender({ id: 9 }), fits)).toEqual({ fallback: 'cap', why: null });
    expect(db.prepare('SELECT COUNT(*) AS n FROM caption_openings WHERE asked = 1').get()).toEqual({ n: 2 });
  });

  it('RV66-08: an ask is recorded before it is sent, so one cut off by a stop counts in the cap and is never sent again', async () => {
    const { db, captions, asked, rows } = setup({ perDay: 1 });
    // The program stops while OpenAI writes: its row is already there, as a failed ask.
    const stopping: TextApi = {
      write: async () => {
        expect(rows()).toMatchObject([{ tender_id: 7, asked: 1, fallback: 'failed', opening: null }]);
        throw new Error('the program stopped');
      },
    };
    const cut = createAiCaptions({ db, log: { info() {}, warn() {}, error() {} }, api: stopping, model: 'gpt-6.1-terra', perDay: 1, entityNameMode: 'real', now: () => new Date('2026-11-28T07:05:00+02:00') });
    await expect(cut.write(T, fits)).rejects.toThrow('the program stopped');
    // After the restart: tender 7 is not asked again, and the day's one ask is spent.
    expect(await captions.write(T, fits)).toEqual({ fallback: 'failed', why: 'no answer was saved: the program stopped while asking' });
    expect(await captions.write(tender({ id: 8 }), fits)).toEqual({ fallback: 'cap', why: null });
    expect(asked).toHaveLength(0);
  });

  it('RV66-01: an opening written for other facts is not used: a new deadline, a tender turned paid, or another ENTITY_NAME_MODE gives the template, unasked', async () => {
    const { db, captions, asked } = setup();
    await captions.write(T, fits);
    expect(await captions.write({ ...T, deadline: '2026-12-20' }, fits)).toEqual({ fallback: 'changed', why: null });
    expect(captions.of(7)).toEqual({ fallback: 'changed', why: null });
    // The same facts again: its lines are back.
    expect(await captions.write(T, fits)).toEqual({ lines: GOOD.split('\n') });
    const paid = paidTender({ id: 7, title: T.title, city: T.city, deadline: T.deadline });
    expect(await captions.write(paid, fits)).toEqual({ fallback: 'changed', why: null });
    const generic = createAiCaptions({ db, log: { info() {}, warn() {}, error() {} }, api: { write: async () => GOOD }, model: 'm', perDay: 30, entityNameMode: 'generic', now: () => new Date('2026-11-28T08:00:00+02:00') });
    expect(await generic.write(T, fits)).toEqual({ fallback: 'changed', why: null });
    expect(asked).toHaveLength(1);
  });

  it('RV66-09: with the key taken out (or a cap of 0) after a restart, a stored opening is not used: the template, "off"; with the key back, the same lines', async () => {
    const { db, captions, asked } = setup();
    await captions.write(T, fits);
    const off = createAiCaptions({ db, log: { info() {}, warn() {}, error() {} }, api: null, model: '', perDay: 0, entityNameMode: 'real' });
    expect(await off.write(T, fits)).toEqual({ fallback: 'off', why: null });
    expect(off.of(7)).toEqual({ fallback: 'off', why: null });
    expect(await captions.write(T, fits)).toEqual({ lines: GOOD.split('\n') });
    expect(asked).toHaveLength(1);
  });

  it("RV67-06: the program makes its captions reader in either mode, so the AI's lines are still known; it asks the API only with ai and a key", async () => {
    const { db, captions } = setup();
    await captions.write(T, fits);
    const made: string[] = [];
    const api = (options: OpenAiTextOptions): TextApi => {
      made.push(options.model);
      return { write: async () => GOOD };
    };
    const log: Logger = { info() {}, warn() {}, error() {} };
    const settings = { apiKey: KEY, model: 'gpt-6.1-terra', perDay: 30 };
    const template = programCaptions({ captionMode: 'template', captions: settings, entityNameMode: 'real' }, db, log, api);
    expect(template.written(7)).toEqual(GOOD.split('\n'));
    expect(await template.write(tender({ id: 12, deadline: '2026-12-15' }), fits)).toEqual({ fallback: 'off', why: null });
    expect(programCaptions({ captionMode: 'ai', captions: null, entityNameMode: 'real' }, db, log, api).written(7)).toEqual(GOOD.split('\n'));
    expect(made).toEqual([]);
    programCaptions({ captionMode: 'ai', captions: settings, entityNameMode: 'real' }, db, log, api);
    expect(made).toEqual(['gpt-6.1-terra']);
  });

  it('RV66-13: a refused opening keeps the check it failed', async () => {
    const { captions, answer } = setup();
    answer(() => `${GOOD}\nwww.x.com`);
    expect(await captions.write(T, fits)).toEqual({ fallback: 'rejected', why: 'it has a link, a hashtag or a mention', check: 'link' });
    expect(captions.of(7)).toEqual({ fallback: 'rejected', why: 'it has a link, a hashtag or a mention', check: 'link' });
  });

  it('CNT-17: an opening refused by a check gives the template and is never asked again (paid once)', async () => {
    const { captions, asked, answer, logged } = setup();
    answer(() => `${GOOD}\nالتأمين 12345 جنيه`);
    expect(await captions.write(T, fits)).toEqual({ fallback: 'rejected', why: "it has a number that is not in the tender's values (12345)", check: 'number' });
    expect(logged.at(-1)).toBe("The AI caption of tender 7 is refused, so the post takes the template's: it has a number that is not in the tender's values (12345)");
    answer(() => GOOD);
    expect(await captions.write(T, fits)).toMatchObject({ fallback: 'rejected' });
    expect(asked).toHaveLength(1);
  });

  it("CNT-17: an opening whose captions are over a platform's limit gives the template; one kept is checked again for a swap's platforms", async () => {
    const { captions, asked } = setup();
    expect(await captions.write(T, () => 'its whatsapp caption is 1100 characters, over the limit of 1024')).toEqual({
      fallback: 'long',
      why: 'its whatsapp caption is 1100 characters, over the limit of 1024',
    });
    const other = tender({ id: 9, title: 'توريد 500 طن أسمنت', city: 'أسيوط', entity: 'الهيئة العامة للأبنية' });
    await captions.write(other, fits);
    expect(await captions.write(other, () => 'its telegram caption is over')).toEqual({ fallback: 'long', why: 'its telegram caption is over' });
    expect(captions.of(9)).toEqual({ fallback: 'long', why: 'its telegram caption is over' });
    expect(asked).toHaveLength(2);
  });
});
