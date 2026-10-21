import { RPCHandler } from '@orpc/server/fetch';
import { createFileRoute } from '@tanstack/react-router';

import { appRouter, createRpcContext } from '@faultline/backend/api';
import { getVisitor, resolveVisitor } from '@faultline/backend/xray';

import { startedApp } from '~/server/app-runtime';

const handler = new RPCHandler(appRouter);

/**
 * Same-origin oRPC endpoint. The visitor comes from the OTel context the
 * server entry established; the cookie is the fallback for direct calls.
 */
async function handle(request: Request): Promise<Response> {
  const visitorId = getVisitor() ?? resolveVisitor(request.headers).visitorId;
  const context = createRpcContext(await startedApp(), { headers: request.headers, visitorId });
  const { matched, response } = await handler.handle(request, { prefix: '/api/orpc', context });
  return matched ? response : new Response('Not found', { status: 404 });
}

export const Route = createFileRoute('/api/orpc/$')({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
