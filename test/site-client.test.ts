import { describe, expect, it } from 'vitest';
import { type FetchFn, getArchive, getTenders } from '../src/tenders/site/client.ts';
import { ContractError } from '../src/tenders/site/contract.ts';

const SECRET = 'test-secret-value';

/** A site that answers every request with this response */
const site = (response: () => Response): FetchFn => async () => response();
const request = (fetchFn: FetchFn) => ({ baseUrl: 'http://site.test', secret: SECRET, timeoutMs: 5_000, fetchFn });
const tenders = (fetchFn: FetchFn) => getTenders({ ...request(fetchFn), access: 'free', since: '2026-11-29', today: '2026-11-30', limit: 50 });
const archive = (fetchFn: FetchFn) => getArchive({ ...request(fetchFn), date: '2026-11-30' });

/** The page WAMP gave on 2026-11-30: xdebug's warnings in an HTML table, before anything else */
const XDEBUG_PAGE = `<br />
<font size='1'><table class='xdebug-error xe-deprecated' dir='ltr' border='1' cellspacing='0' cellpadding='1'>
<tr><th align='left' bgcolor='#f57900' colspan="5"><span style='background-color: #cc0000; color: #fce94f; font-size: x-large;'>( ! )</span>  Deprecated: Return type of Illuminate\Config\Repository::offsetExists($key) should either be compatible with ArrayAccess::offsetExists(mixed $offset): bool in I:\wamp64_last\www\Laravel6\vendor\laravel\framework\src\Illuminate\Config\Repository.php on line <i>141</i></th></tr>
${'<tr><td bgcolor="#eeeeec">0.2075</td><td>include( I:\wamp64_last\www\Laravel6\vendor\composer\ClassLoader.php )</td></tr>\n'.repeat(40)}</table></font>`;

const html = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } });

async function refusal(ask: Promise<unknown>): Promise<ContractError> {
  const err = await ask.catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ContractError);
  return err as ContractError;
}

describe('FIX-05 an answer that is not JSON says what came instead', () => {
  it('SRC-04: the tenders answer names the status, the content type and the text, without the tags', async () => {
    const err = await refusal(tenders(site(() => html(XDEBUG_PAGE))));
    expect(err.message).toMatch(/^The site's answer breaks the contract: the answer is not JSON \(200, text\/html; charset=UTF-8\): "\( ! \) Deprecated: Return type of Illuminate\Config\Repository::offsetExists/);
    expect(err.message).not.toMatch(/<|bgcolor|\s{2}/);
  });

  it('CNT-08: the archive answer says the same', async () => {
    const err = await refusal(archive(site(() => html(XDEBUG_PAGE))));
    expect(err.message).toContain('the answer is not JSON (200, text/html; charset=UTF-8): "( ! ) Deprecated:');
  });

  it('cuts a long answer to about 200 characters', async () => {
    const err = await refusal(tenders(site(() => html(XDEBUG_PAGE))));
    const shown = /"(.*)"$/.exec(err.message)?.[1] ?? '';
    expect(shown.length).toBeGreaterThan(150);
    expect(shown.length).toBeLessThanOrEqual(201);
    expect(shown.endsWith('…')).toBe(true);
  });

  it('leaves out what a script or a style holds', async () => {
    const err = await refusal(tenders(site(() => html('<html><head><style>body { color: red }</style><script>var x = 1;</script></head><body>Server error page</body></html>'))));
    expect(err.message).toMatch(/: "Server error page"$/);
  });

  it('RV43-03: leaves it out too when the closing tag has a space, or the answer stops before it', async () => {
    const spaced = await refusal(tenders(site(() => html('<script>hidden()</script ><style >p{}</style\n>Server error page'))));
    expect(spaced.message).toMatch(/: "Server error page"$/);
    for (const tag of ['script', 'style']) {
      const cut = await refusal(tenders(site(() => html(`Server error page<${tag}>never closed`))));
      expect(cut.message).toMatch(/: "Server error page"$/);
    }
  });

  it('never shows the secret, even when the answer repeats it', async () => {
    const err = await refusal(tenders(site(() => html(`Bad request with Bearer ${SECRET} here`))));
    expect(err.message).not.toContain(SECRET);
    expect(err.message).toContain('"Bad request with Bearer [the secret] here"');
  });

  it('RV43-01: never shows the secret when the content type repeats it', async () => {
    const answer = () => new Response('oops', { status: 200, headers: { 'content-type': `text/html; detail=${SECRET}` } });
    const err = await refusal(tenders(site(answer)));
    expect(err.message).not.toContain(SECRET);
    expect(err.message).toContain('(200, text/html; detail=[the secret]): "oops"');
  });

  it('RV43-02: never shows a link the answer repeats, with its query', async () => {
    const page = '<p>Request: http://site.test/api/social/archive?date=2026-11-30&x=1</p><p>failed</p>';
    const err = await refusal(archive(site(() => html(page))));
    expect(err.message).not.toMatch(/site\.test|date=|\/api\//);
    expect(err.message).toMatch(/: "Request: \[a link\] failed"$/);
  });

  it('says so for an empty answer and for one with no content type', async () => {
    const err = await refusal(tenders(site(() => new Response('', { status: 200 }))));
    expect(err.message).toMatch(/the answer is not JSON \(200, text\/plain;charset=UTF-8\): empty$/);
    // A body of bytes carries no content type
    const err2 = await refusal(tenders(site(() => new Response(new TextEncoder().encode('oops'), { status: 200 }))));
    expect(err2.message).toContain('the answer is not JSON (200, no content type): "oops"');
  });
});
