import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import { ORPCError, os } from '@orpc/server';

import { getLogger } from '@arki/log';

import type { RpcContext } from './context';
import { env } from '../env';

const log = getLogger('arki:faultline:orpc');
const tracer = trace.getTracer('@faultline/backend');

const o = os.$context<RpcContext>();

/**
 * One span per procedure call. It is the parent of every SQL event and (later)
 * every job, email and AI call the procedure causes, so the X-ray rail can
 * show a click as one tree.
 */
const tracingMiddleware = o.middleware(({ next, path }) => {
  const procedure = path.join('.');
  return tracer.startActiveSpan(
    `rpc.${procedure}`,
    {
      kind: SpanKind.INTERNAL,
      attributes: {
        'rpc.system': 'orpc',
        'rpc.method': procedure,
        'rpc.feature': path[0] ?? 'unknown',
        'arki.package': '@orpc/server',
      },
    },
    async span => {
      try {
        const result = await next();
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (error) {
        // A declared oRPC error is an expected outcome: its code is safe to show in the X-ray.
        if (error instanceof ORPCError) span.setAttribute('failure.code', String(error.code));
        span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
        if (error instanceof Error) span.recordException(error);
        throw error;
      } finally {
        span.end();
      }
    },
  );
});

/** Known errors pass through; anything else becomes a generic 500 without leaking internals. */
const errorMiddleware = o.middleware(async ({ next, path }) => {
  try {
    return await next();
  } catch (error) {
    if (error instanceof ORPCError) throw error;
    log.error('Unhandled error in oRPC procedure', {
      procedure: path.join('.'),
      error: error instanceof Error ? error.message : String(error),
    });
    throw new ORPCError('INTERNAL_SERVER_ERROR', {
      message: 'Something went wrong on our side.',
      cause: env.NODE_ENV === 'development' ? error : undefined,
    });
  }
});

export const publicProcedure = o.use(tracingMiddleware).use(errorMiddleware);
