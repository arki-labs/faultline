/**
 * The Faultline worker: a separate process the web server spawns, and the
 * chaos panel kills. Run on its own with `bun run worker`.
 *
 * - SIGKILL ends it at once. Its job claim stays in the queue folder until
 *   it expires; the next worker runs the job again (journey 3).
 * - SIGTERM drains it: `hookSignals` stops the app, the HTTP server stops
 *   taking jobs, pg-boss waits for the job in flight, then it exits (journey 4).
 */
import { defineApp, hookSignals } from '@arki/dot';
import { defineFeature, entrypointOnly } from '@arki/dot/feature';
import { log } from '@arki/dot/log';
import { isFailure } from '@arki/failure';
import { routes } from '@arki/http';
import { endpoints, http } from '@arki/http/dot';
import { asyncContext, fromEnv, stdout } from '@arki/log/node';

import { env, requireSecrets } from '../env';
import { WORKER_APP_NAME } from '../info';
import { enqueueDelivery, workerHealth } from '../protocol';
import { deliveryQueue } from './queue-plugin';

const startedAt = new Date().toISOString();

/** Filled in once the app has started: the health route reports its live diagnostics. */
const doctor: { read: () => unknown } = { read: () => null };

/** The worker's HTTP surface: the web server enqueues deliveries and reads health here. */
const controlCore = defineFeature('control').needs({
  deliveryQueue: entrypointOnly(deliveryQueue.provides.deliveryQueue),
});

const control = controlCore.entrypoints(
  endpoints(
    controlCore,
    ({ deliveryQueue: queue }) =>
      routes()
        .bind(enqueueDelivery, ({ body }) => queue.enqueue(body))
        .bind(workerHealth, () => ({ pid: process.pid, startedAt, doctor: doctor.read() })),
    { contracts: [enqueueDelivery, workerHealth] },
  ),
);

export const workerApp = defineApp(WORKER_APP_NAME, { version: env.APP_VERSION, hookTimeoutMs: 20_000 })
  .infra(
    log(() => ({
      ...fromEnv(),
      context: asyncContext(),
      channels: { stdout: stdout() },
      default: { level: 'info', channels: ['stdout'] },
    })),
    deliveryQueue,
  )
  .features([control])
  .entrypoints(http({ port: env.WORKER_PORT, hostname: '127.0.0.1' }));

if (import.meta.main) {
  requireSecrets();
  const app = await workerApp.start();
  if (isFailure(app)) {
    process.stderr.write(`faultline worker did not start: ${app.code} ${app.message}\n`);
    process.exit(1);
  }
  doctor.read = () => app.diagnostics;
  hookSignals(app, { timeoutMs: 15_000 });
}

// A worker whose web server died must not keep the queue folder locked: when
// the parent process goes away (we get re-parented), drain and exit.
if (import.meta.main && process.env.FAULTLINE_SUPERVISED === '1') {
  const parent = process.ppid;
  setInterval(() => {
    if (process.ppid !== parent) process.kill(process.pid, 'SIGTERM');
  }, 1_000).unref();
}
