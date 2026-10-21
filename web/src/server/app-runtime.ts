import { context, trace } from '@opentelemetry/api';

import { createAppRuntime } from '@arki/dot/runtime';
import { orThrow } from '@arki/failure';

import { app } from '@faultline/backend/app';
import { SYSTEM_VISITOR, withVisitor } from '@faultline/backend/xray';

/**
 * One started app per server process. In dev, a hot update disposes the old
 * app (which drains its worker) before the new one starts, so two workers
 * never share the queue folder. In production the app starts with the server.
 * The runtime also hooks SIGTERM: stopping the server drains the worker first.
 */
const runtime = createAppRuntime(app, { hot: import.meta.hot, eager: !import.meta.env.DEV });

/**
 * The started app. Its start runs as the `system` visitor with the triggering
 * request's span removed from context: boot is its own trace, and every
 * visitor may see it in the X-ray.
 */
export async function startedApp() {
  return orThrow(await withVisitor(SYSTEM_VISITOR, () => runtime.get(), trace.deleteSpan(context.active())));
}
