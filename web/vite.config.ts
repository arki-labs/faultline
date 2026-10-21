import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { defineConfig } from 'vite';

/**
 * Nothing here is specific to `link` mode: `scripts/arki-deps.ts` makes the
 * linked `@arki/*` packages share this repo's React and OTel API, so Vite's
 * default SSR externalization is correct in both modes.
 */
export default defineConfig({
  server: { port: 3500, strictPort: true },
  plugins: [
    tailwindcss(),
    nitro({
      // Nitro bundles dependencies into _libs chunks unless told to trace them.
      // PGlite ships wasm + data files next to its JS, so it must stay a real
      // package on disk: trace it into .output/server/node_modules instead.
      traceDeps: ['@electric-sql/pglite*'],
    }),
    tanstackStart({
      srcDirectory: 'src',
      client: { entry: './entry-client.tsx' },
      server: { entry: './entry-server.ts' },
      router: { routesDirectory: 'routes', generatedRouteTree: 'routeTree.gen.ts' },
    }),
    viteReact(),
  ],
  resolve: { tsconfigPaths: true },
  ssr: {
    // PGlite ships wasm + data files next to its JS; bundling it into the
    // server loses them. It stays external and is loaded from node_modules at
    // runtime (the production image keeps node_modules, as the arki apps do).
    external: ['@electric-sql/pglite'],
  },
  build: { rolldownOptions: { external: ['bun'] } },
});
