import { dispatchRouter } from './features/dispatch/router';
import { incidentsRouter } from './features/incidents/router';
import { workersRouter } from './features/workers/router';

/**
 * The oRPC router the web app mounts at `/api/orpc`. Plain oRPC routers (not
 * contract-first Dot features), so the router is composed here by hand.
 */
export const appRouter = { dispatch: dispatchRouter, workers: workersRouter, incidents: incidentsRouter };
export type AppRouter = typeof appRouter;

export { createRpcContext } from './core/context';
export type { CreateRpcContextInput, RpcContext, RunningApp, StartedApp } from './core/context';
