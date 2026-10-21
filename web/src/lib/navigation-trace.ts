/**
 * One trace per page view in the browser.
 *
 * The server joins spans by W3C `traceparent`. During SSR the page request
 * provides it; after hydration nothing does, so each client-side navigation
 * mints a fresh trace id here and every RPC the page then makes (its loaders,
 * its hover prefetches) carries it. The result: one receipt per page view,
 * which is what the X-ray rail promises. The parent span id is synthetic — no
 * browser span is ever recorded — so the rail shows the server spans as roots.
 */
function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes);
  crypto.getRandomValues(buffer);
  return Array.from(buffer, byte => byte.toString(16).padStart(2, '0')).join('');
}

let traceId = randomHex(16);
let parentId = randomHex(8);

/** Start a new trace; called before every client-side navigation. */
export function beginNavigationTrace(): void {
  traceId = randomHex(16);
  parentId = randomHex(8);
}

/** The `traceparent` header value for the current page view (sampled). */
export function navigationTraceparent(): string {
  return `00-${traceId}-${parentId}-01`;
}
