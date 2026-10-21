import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';

import { NotFound, RouteError } from './components/route-error';
import { beginNavigationTrace } from './lib/navigation-trace';
import { createQueryClient } from './lib/orpc/query-client';
import { routeTree } from './routeTree.gen';

export function createRouter() {
  const queryClient = createQueryClient();
  const router = createTanStackRouter({
    routeTree,
    context: { queryClient },
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultViewTransition: { types: ['nav'] },
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: NotFound,
  });
  // Provides the QueryClient to the tree and streams dehydrated queries from
  // the server to the client, so loaders' data is never fetched twice.
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}

let clientRouter: ReturnType<typeof createRouter> | undefined;

/** One router per browser tab; a fresh one per server request. */
export function getRouter() {
  if (typeof document === 'undefined') return createRouter();
  if (!clientRouter) {
    clientRouter = createRouter();
    // Each client-side navigation starts a new trace, so the RPCs a page view
    // triggers form one receipt in the X-ray rail (see lib/navigation-trace).
    clientRouter.subscribe('onBeforeNavigate', () => {
      beginNavigationTrace();
    });
  }
  return clientRouter;
}

declare module '@tanstack/react-router' {
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- module augmentation needs an interface
  interface Register {
    router: ReturnType<typeof createRouter>;
  }
}
