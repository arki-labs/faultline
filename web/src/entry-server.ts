// The X-ray tracer provider must exist before anything can boot the DOT app.
import '@faultline/backend/xray/register';

import { propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import handler from '@tanstack/react-start/server-entry';

import { resolveVisitor, SYSTEM_VISITOR, visitorCookie, withVisitor } from '@faultline/backend/xray';

const tracer = trace.getTracer('@faultline/web');

/** Requests that are not part of the story the rail tells. */
const QUIET_PATHS = [
  /^\/api\/xray\//,
  /^\/_build\//,
  /^\/@/,
  /^\/node_modules\//,
  /^\/assets\//,
  /^\/favicon/,
  /\.(?:js|mjs|css|map|png|jpe?g|svg|ico|woff2?|ttf|webmanifest)$/,
];

const isQuiet = (pathname: string) => QUIET_PATHS.some(pattern => pattern.test(pathname));

/**
 * Every page or API request becomes one SERVER span with the visitor in
 * context. The SSR → `/api/orpc` hop carries `traceparent`, so a navigation
 * and the procedures it triggered show up as a single receipt.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (isQuiet(url.pathname)) return handler.fetch(request);

    // Worker reports, partner webhooks and provider calls belong to no visitor:
    // they are background work, shown to everyone as `system`.
    const background = url.pathname.startsWith('/api/hooks/');
    const { visitorId, isNew } = background
      ? { visitorId: SYSTEM_VISITOR, isNew: false }
      : resolveVisitor(request.headers);
    const parent = propagation.extract(ROOT_CONTEXT, Object.fromEntries(request.headers));

    const response = await withVisitor(
      visitorId,
      () =>
        tracer.startActiveSpan(
          `${request.method} ${url.pathname}`,
          {
            kind: SpanKind.SERVER,
            attributes: {
              'http.request.method': request.method,
              'url.path': url.pathname,
              'url.query': url.search.slice(1),
              'arki.package': '@tanstack/react-start',
            },
          },
          async span => {
            try {
              const result = await handler.fetch(request);
              span.setAttribute('http.response.status_code', result.status);
              span.setStatus({ code: result.status >= 500 ? SpanStatusCode.ERROR : SpanStatusCode.OK });
              return result;
            } catch (error) {
              span.setStatus({
                code: SpanStatusCode.ERROR,
                message: error instanceof Error ? error.message : String(error),
              });
              if (error instanceof Error) span.recordException(error);
              throw error;
            } finally {
              span.end();
            }
          },
        ),
      parent,
    );

    if (!isNew) return response;
    const withCookie = new Response(response.body, response);
    withCookie.headers.append('set-cookie', visitorCookie(visitorId, { secure: url.protocol === 'https:' }));
    return withCookie;
  },
};
