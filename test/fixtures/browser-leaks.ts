import type { BrowserContext, Request } from 'playwright';

/**
 * Records in `leaked` the addresses of a context's requests that its fake did not answer: those reach the real site,
 * and a slow network then fails the test (FIX-24). `answered` holds the requests the fake's route took. A request
 * to another host, or one after a redirect, is never routed: it is caught when it starts, answered or not (RV117-01);
 * any other when it ends without the fake.
 */
export function watchLeaks(context: BrowserContext, site: string, answered: WeakSet<Request>, leaked: string[]): void {
  const told = new WeakSet<Request>();
  const leak = (request: Request) => {
    if (told.has(request) || !/^https?:/i.test(request.url())) return;
    told.add(request);
    leaked.push(request.url());
  };
  context.on('request', (request) => {
    if (!request.url().startsWith(`${site}/`) || request.redirectedFrom() !== null) leak(request);
  });
  const ended = (request: Request) => {
    if (!answered.has(request)) leak(request);
  };
  context.on('response', (response) => ended(response.request()));
  context.on('requestfailed', ended);
}
