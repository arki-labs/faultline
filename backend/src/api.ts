import { composeRouter } from '@arki/dot/feature';

import { features } from './features';

/** The oRPC router the web app mounts at `/api/orpc`. */
export const appRouter = composeRouter(features);
export type AppRouter = typeof appRouter;

export { createRpcContext } from './core/context';
export type { CreateRpcContextInput, RpcContext, RunningApp, StartedApp } from './core/context';
