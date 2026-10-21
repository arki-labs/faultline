import type { DotDiagnosticsSnapshot } from '@arki/dot';
import type { Failure } from '@arki/failure';

import type { App } from '../app';
import type { Database } from '../db';
import type { WorkerSupervisor } from '../features/workers/supervisor';

/** The started DOT app, as the web server's runtime hands it out (`web/src/server/app-runtime.ts`). */
export type StartedApp = Exclude<Awaited<ReturnType<App['start']>>, Failure>;

/**
 * Declared, not inferred from the app: procedures reference this type, and
 * the app references the procedures, so inferring it would be circular.
 */
export type RpcContext = {
  readonly db: Database;
  readonly supervisor: WorkerSupervisor;
  readonly reconcileNow: () => Promise<unknown>;
  /** `app.diagnostics`: what `dot doctor --json` prints, live. */
  readonly doctor: () => DotDiagnosticsSnapshot;
  readonly visitorId: string;
  readonly headers: Headers;
};

export type CreateRpcContextInput = Pick<RpcContext, 'headers' | 'visitorId'>;

/** Per-request oRPC context. Cheap: the app is started once, by the runtime. */
export function createRpcContext(started: StartedApp, input: CreateRpcContextInput): RpcContext {
  const { db, supervisor, scheduler } = started.services;
  return {
    db,
    supervisor,
    reconcileNow: () => scheduler.trigger('mail.reconcile-uncertain'),
    doctor: () => started.diagnostics,
    visitorId: input.visitorId,
    headers: input.headers,
  };
}
