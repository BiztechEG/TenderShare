import { createServer, type Server, type Socket } from 'node:net';
import { type Browser, chromium, type Request } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchLeaks } from './fixtures/browser-leaks.ts';

// A local server that takes connections and never answers: the real site of this test, so nothing leaves the machine.
let browser: Browser;
let server: Server;
const sockets: Socket[] = [];
let site = '';
beforeAll(async () => {
  browser = await chromium.launch();
  server = createServer((socket) => void sockets.push(socket));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await browser?.close();
  for (const socket of sockets) socket.destroy();
  await new Promise((resolve) => server?.close(resolve));
});

describe('FIX-24 the browser fakes catch a request they did not answer', () => {
  it('FIX-24: a request after a redirect is caught when it starts, though it never gets an answer; an aborted one is not (RV117-01)', async () => {
    const context = await browser.newContext();
    const answered = new WeakSet<Request>();
    const leaked: string[] = [];
    await context.route(`${site}/**`, (route) => {
      answered.add(route.request());
      const { pathname } = new URL(route.request().url());
      if (pathname === '/aborted') return route.abort();
      if (pathname === '/start') return route.fulfill({ status: 302, headers: { location: `${site}/hang` } });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>ok</p>' });
    });
    watchLeaks(context, site, answered, leaked);
    const page = await context.newPage();
    await page.goto(`${site}/ok`);
    await page.goto(`${site}/aborted`).catch(() => {});
    expect(leaked).toEqual([]);

    // The request after the redirect is not routed: it reaches the server, which never answers.
    void page.goto(`${site}/start`).catch(() => {});
    for (let i = 0; i < 200 && sockets.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sockets.length).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(leaked).toEqual([`${site}/hang`]);
    await context.close();
  });
});
