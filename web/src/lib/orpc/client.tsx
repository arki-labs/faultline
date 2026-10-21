import type { RouterClient } from '@orpc/server';
import { context, propagation } from '@opentelemetry/api';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';

import type { AppRouter } from '@faultline/backend/api';
import { getVisitor, VISITOR_HEADER } from '@faultline/backend/xray/visitor';

import { navigationTraceparent } from '../navigation-trace';

/**
 * Where `/api/orpc` lives. The browser uses its own origin. During SSR the hop
 * goes to this same process, and the origin is never taken from the incoming
 * request: `Host` is client-controlled and the hop forwards the visitor's
 * cookies, so trusting it would let a request point the server at any address.
 * `SELF_ORIGIN` overrides the loopback default for unusual deployments.
 */
const origin = createIsomorphicFn()
  .server((): string => {
    const configured = process.env.SELF_ORIGIN;
    if (configured) return configured;
    const port = process.env.PORT ?? (import.meta.env.DEV ? '3500' : '3000');
    return `http://127.0.0.1:${port}`;
  })
  .client((): string => window.location.origin);

/**
 * Headers for the `/api/orpc` hop. On the server we forward the visitor and
 * the W3C trace context so the procedure joins the page request's trace. In
 * the browser the visitor cookie travels on its own; we add the current page
 * view's `traceparent` so the RPCs of one navigation form one receipt.
 */
const requestHeaders = createIsomorphicFn()
  .server((): Record<string, string> => {
    const headers: Record<string, string> = {};
    propagation.inject(context.active(), headers);
    const visitor = getVisitor();
    if (visitor) headers[VISITOR_HEADER] = visitor;
    const cookie = getRequest().headers.get('cookie');
    if (cookie) headers.cookie = cookie;
    return headers;
  })
  .client((): Record<string, string> => ({ traceparent: navigationTraceparent() }));

const link = new RPCLink({
  url: () => `${origin()}/api/orpc`,
  headers: () => requestHeaders(),
});

export const client: RouterClient<AppRouter> = createORPCClient(link);

/** TanStack Query bindings: `orpc.catalog.list.queryOptions({ input })`. */
export const orpc = createTanstackQueryUtils(client);
