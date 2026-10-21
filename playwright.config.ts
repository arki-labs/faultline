import { defineConfig, devices } from '@playwright/test';

/**
 * E2E for the journeys in docs/journeys.md. Each project runs against the
 * built app (`web/.output`) on its own port and its own PGlite folder:
 *
 *   fake-provider  J1 with the model stubbed at its HTTP boundary (scripts/fake-ollama.ts)
 *   no-provider    J3: Ollama unreachable, the studio shows the setup screen
 *   live-model     J1 against the real local Ollama; only with E2E_LIVE_LLM=1
 *
 * `bun run e2e` builds, clears `web/.local/e2e`, then runs this file.
 */
const FAKE_OLLAMA_PORT = 3478;
const PORTS = { fake: 3471, noProvider: 3472, live: 3473 } as const;
const live = process.env.E2E_LIVE_LLM === '1';

function app(port: number, name: string, env: Record<string, string>) {
  return {
    command: 'node .output/server/index.mjs',
    cwd: 'web',
    port,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { PORT: String(port), PGLITE_DATA_DIR: `.local/e2e/${name}`, LLM_PROVIDER: 'ollama', ...env },
  };
}

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 60_000,
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  webServer: [
    { command: `bun scripts/fake-ollama.ts ${FAKE_OLLAMA_PORT}`, port: FAKE_OLLAMA_PORT, reuseExistingServer: false },
    app(PORTS.fake, 'fake-provider', {
      LLM_MODEL: 'fake-fault:1b',
      OLLAMA_BASE_URL: `http://127.0.0.1:${FAKE_OLLAMA_PORT}`,
    }),
    // Port 9 (discard) has no listener: the provider probe fails fast.
    app(PORTS.noProvider, 'no-provider', { OLLAMA_BASE_URL: 'http://127.0.0.1:9' }),
    ...(live ? [app(PORTS.live, 'live-model', {})] : []),
  ],
  projects: [
    {
      name: 'fake-provider',
      testMatch: /j1-brief-to-storefront|j2-xray/,
      use: { baseURL: `http://127.0.0.1:${PORTS.fake}` },
    },
    { name: 'no-provider', testMatch: /j3-provider-missing/, use: { baseURL: `http://127.0.0.1:${PORTS.noProvider}` } },
    ...(live ? [{ name: 'live-model', testMatch: /j1-live/, use: { baseURL: `http://127.0.0.1:${PORTS.live}` } }] : []),
  ],
});
