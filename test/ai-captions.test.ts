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
  checkOpening,
  createAiCaptions,
  OPENING_MAX_CHARS,
  openAiText,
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

  it('CNT-17: takes an opening with the deadline as given and only the numbers of the values, as trimmed lines', () => {
    expect(checkOpening(`\n ${GOOD.replace('\n', '\n\n')} \n`, T, 'real')).toEqual({ lines: GOOD.split('\n') });
  });

  it('CNT-17: refuses a deadline not written as given, and a number not in the values (ADR-003)', () => {
    expect(problem(GOOD.replace(DEADLINE, 'الثلاثاء 16 ديسمبر 2026'))).toBe(`it does not write the deadline as given (${DEADLINE})`);
    expect(problem(GOOD.replace(DEADLINE, '15/12/2026'))).toMatch(/deadline/);
    expect(problem(`${GOOD}\nالتأمين 12,345 جنيه`)).toBe("it has a number that is not in the tender's values (12, 345)");
    expect(problem(`${GOOD}\nكلمنا 01211117218`)).toBe("it has a number that is not in the tender's values (01211117218)");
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

  it('CNT-17: a failure gives the template and leaves the API alone for 10 minutes; a timed-out ask counts in the cap', async () => {
    const failing: TextApi = {
      write: async () => {
        throw new TextApiError('OpenAI gave no answer within 60 seconds', true);
      },
    };
    const { captions, logged, at, rows, db } = setup({ api: failing, perDay: 2 });
    expect(await captions.write(T, fits)).toEqual({ fallback: 'failed', why: 'OpenAI gave no answer within 60 seconds' });
    expect(logged.at(-1)).toMatch(/^No AI caption for tender 7; the text API is left alone for 10 minutes/);
    expect(await captions.write(tender({ id: 8 }), fits)).toEqual({ fallback: 'failed', why: 'the text API is left alone after a failure' });
    expect(rows()).toMatchObject([{ asked: 1 }, { asked: 0 }]);
    at('2026-11-28T07:16:00+02:00');
    await captions.write(T, fits);
    // Two asks today: the cap of 2 is reached.
    expect(await captions.write(tender({ id: 8 }), fits)).toEqual({ fallback: 'cap', why: null });
    expect(db.prepare('SELECT COUNT(*) AS n FROM caption_openings WHERE asked = 1').get()).toEqual({ n: 2 });
  });

  it('CNT-17: an opening refused by a check gives the template and is never asked again (paid once)', async () => {
    const { captions, asked, answer, logged } = setup();
    answer(() => `${GOOD}\nالتأمين 12345 جنيه`);
    expect(await captions.write(T, fits)).toEqual({ fallback: 'rejected', why: "it has a number that is not in the tender's values (12345)" });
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
