import { isFailure } from '@arki/failure';
import { errorMap, orThrowRpc } from '@arki/failure/orpc';
import { LOCK_RUN_FAILURES, LockHeld } from '@arki/lock';

import { publicProcedure } from '../../core/orpc';
import { workerRow } from '../dispatch/read';
import { ChaosDisabled, ChaosRateLimited } from './chaos-gate';
import { WorkerAlreadyRunning, WorkerBusy, WorkerDidNotStart, WorkerNotRunning } from './supervisor';

const gateErrors = [ChaosDisabled, ChaosRateLimited] as const;

export const workersRouter = {
  /** The worker as the journal last saw it, plus a live health check. */
  status: publicProcedure.handler(async ({ context }) => {
    const row = await workerRow(context.db);
    const health = await context.supervisor.health();
    return {
      state: row.state,
      pid: context.supervisor.pid ?? null,
      healthy: health !== undefined,
      controls: context.chaosGate.enabled,
    };
  }),

  start: publicProcedure
    .errors(errorMap(WorkerAlreadyRunning, WorkerDidNotStart, WorkerBusy, ...LOCK_RUN_FAILURES, ...gateErrors))
    .handler(async ({ context, errors }) => {
      const allowed = context.chaosGate.check(context.visitorId);
      if (isFailure(allowed)) return orThrowRpc(allowed, errors);
      const started = await context.supervisor.start();
      // A second click while a start or stop runs: the supervisor's lock said no.
      return orThrowRpc(LockHeld.is(started) ? WorkerBusy() : started, errors);
    }),

  /** SIGTERM: drain, then exit. */
  stop: publicProcedure
    .errors(errorMap(WorkerNotRunning, WorkerBusy, ...LOCK_RUN_FAILURES, ...gateErrors))
    .handler(async ({ context, errors }) => {
      const allowed = context.chaosGate.check(context.visitorId);
      if (isFailure(allowed)) return orThrowRpc(allowed, errors);
      const stopped = await context.supervisor.stop();
      return orThrowRpc(LockHeld.is(stopped) ? WorkerBusy() : stopped, errors);
    }),

  /** SIGKILL: no goodbye. */
  kill: publicProcedure.errors(errorMap(WorkerNotRunning, ...gateErrors)).handler(async ({ context, errors }) => {
    const allowed = context.chaosGate.check(context.visitorId);
    if (isFailure(allowed)) return orThrowRpc(allowed, errors);
    return orThrowRpc(await context.supervisor.kill(), errors);
  }),

  /** Live `dot doctor --json` for both processes: `app.diagnostics`. */
  doctor: publicProcedure.handler(async ({ context }) => {
    const health = await context.supervisor.health();
    return { web: context.doctor(), worker: health?.doctor ?? null };
  }),
};
