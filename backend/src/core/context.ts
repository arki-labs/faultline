import type { DotDiagnosticsSnapshot } from '@arki/dot';
import type { Failure } from '@arki/failure';

import type { App } from '../app';
import type { Database } from '../db';
import type { ChaosGate } from '../features/workers/chaos-gate';
import type { WorkerSupervisor } from '../features/workers/supervisor';

/** The started DOT app, as `app.start()` returns it. */
export type StartedApp = Exclude<Awaited<ReturnType<App['start']>>, Failure>;

/**
 * What the request context reads from a started app. Structural on purpose:
 * `createAppRuntime(app).get()` (the web server's way to start it) returns a
 * `DotApp` type that is not assignable to `StartedApp` (lib-gaps #6), and
 * both have these members.
 */
export type RunningApp = {
  readonly services: Pick<StartedApp['services'], 'db' | 'supervisor' | 'chaosGate' | 'scheduler'>;
  readonly diagnostics: DotDiagnosticsSnapshot;
};

/**
 * Declared, not inferred from the app: procedures reference this type, and
 * the app references the procedures, so inferring it would be circular.
 */
export type RpcContext = {
  readonly db: Database;
  readonly supervisor: WorkerSupervisor;
  /** Who may kill, stop or start the shared worker. */
  readonly chaosGate: ChaosGate;
  readonly reconcileNow: () => Promise<unknown>;
  /** `app.diagnostics`: what `dot doctor --json` prints, live. */
  readonly doctor: () => DotDiagnosticsSnapshot;
  readonly visitorId: string;
  readonly headers: Headers;
};

export type CreateRpcContextInput = Pick<RpcContext, 'headers' | 'visitorId'>;

/** Per-request oRPC context. Cheap: the app is started once, by the runtime. */
export function createRpcContext(started: RunningApp, input: CreateRpcContextInput): RpcContext {
  const { db, supervisor, chaosGate, scheduler } = started.services;
  return {
    db,
    supervisor,
    chaosGate,
    reconcileNow: () => scheduler.trigger('mail.reconcile-uncertain'),
    doctor: () => started.diagnostics,
    visitorId: input.visitorId,
    headers: input.headers,
  };
}
