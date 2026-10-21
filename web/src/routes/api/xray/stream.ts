import { createFileRoute } from '@tanstack/react-router';

import type { XrayEnvelope } from '@faultline/backend/xray';
import { getXrayStore, resolveVisitor } from '@faultline/backend/xray';

const HEARTBEAT_MS = 15_000;
/**
 * Chunks a consumer may leave unread before we drop the connection. A client
 * that stops draining would otherwise grow the queue without limit; after a
 * drop, `EventSource` reconnects and starts from a fresh snapshot.
 */
const MAX_QUEUED_CHUNKS = 256;

/**
 * Server-sent events feed for the X-ray rail: a snapshot of what the visitor
 * may see, then every finished span as it happens.
 */
export const Route = createFileRoute('/api/xray/stream')({
  server: {
    handlers: {
      GET: ({ request }) => {
        if (request.signal.aborted) return new Response(null, { status: 204 });

        const { visitorId } = resolveVisitor(request.headers);
        const store = getXrayStore();
        const encoder = new TextEncoder();
        let closed = false;
        let unsubscribe: () => void = () => undefined;
        let heartbeat: ReturnType<typeof setInterval> | undefined;

        const stop = () => {
          closed = true;
          unsubscribe();
          if (heartbeat) clearInterval(heartbeat);
        };

        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const close = () => {
              if (closed) return;
              stop();
              controller.close();
            };
            const write = (chunk: string) => {
              if (closed) return;
              const room = controller.desiredSize;
              if (room !== null && room < -MAX_QUEUED_CHUNKS) {
                close();
                return;
              }
              controller.enqueue(encoder.encode(chunk));
            };
            const send = (envelope: XrayEnvelope) => {
              write(`data: ${JSON.stringify(envelope)}\n\n`);
            };

            send({ type: 'snapshot', spans: store.snapshot(visitorId) });
            unsubscribe = store.subscribe(visitorId, send);
            heartbeat = setInterval(() => {
              write(': ping\n\n');
            }, HEARTBEAT_MS);
            request.signal.addEventListener('abort', close, { once: true });
          },
          cancel: stop,
        });

        return new Response(stream, {
          headers: {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            connection: 'keep-alive',
            'x-accel-buffering': 'no',
          },
        });
      },
    },
  },
});
