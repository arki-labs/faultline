import { db, dbMigrations } from '@arki/db/dot';
import { defineApp } from '@arki/dot';
import { log } from '@arki/dot/log';
import { asyncContext, fromEnv, stdout } from '@arki/log/node';

import type { relations } from './db';
import { dbOptions } from './db';
import { migrations } from './db-migrations.generated';
import { env } from './env';
import { reconcileSchedule } from './features/dispatch/reconcile';
import { workerSupervisor } from './features/workers/supervisor';
import { APP_NAME } from './info';

/**
 * The Faultline web server as a DOT composition.
 *
 * `log` first, then the database and its migrations, then the reconcile
 * schedule and the worker supervisor (both act on `start` and `stop`). The
 * oRPC procedures are plain routers, mounted by the web app (see `api.ts`).
 * The web server starts it through `createAppRuntime`, which also hooks
 * SIGTERM: stopping the server stops the worker first.
 */
export const app = defineApp(APP_NAME, { version: env.APP_VERSION, hookTimeoutMs: 30_000 }).infra(
  log(() => ({
    ...fromEnv(),
    context: asyncContext(),
    channels: { stdout: stdout() },
    default: { level: 'info', channels: ['stdout'] },
  })),
  db(dbOptions()),
  dbMigrations<typeof relations>({ migrations }),
  reconcileSchedule,
  workerSupervisor,
);

export type App = typeof app;
