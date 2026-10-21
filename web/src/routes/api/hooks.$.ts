import { createFileRoute } from '@tanstack/react-router';

import type { RunningApp } from '@faultline/backend/api';
import { hooksEngine } from '@faultline/backend/hooks';

import { startedApp } from '~/server/app-runtime';

/** One `@arki/http` engine per started app (a hot update starts a new one). */
const engines = new WeakMap<RunningApp, ReturnType<typeof hooksEngine>>();

/**
 * Plain HTTP under `/api/hooks/*`, served by `@arki/http`: the worker's
 * reports, the partner's webhook endpoint and the fake mail provider.
 */
async function handle(request: Request): Promise<Response> {
  const started = await startedApp();
  let engine = engines.get(started);
  if (!engine) {
    engine = hooksEngine(started.services.db);
    engines.set(started, engine);
  }
  return engine.fetch(request);
}

export const Route = createFileRoute('/api/hooks/$')({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
