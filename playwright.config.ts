import { defineConfig, devices } from '@playwright/test';

/**
 * E2E for the journeys in docs/journeys.md. Each project runs against the
 * built app (`web/.output`) on its own ports and its own `.local` folders.
 * Ports 3571–3579 are reserved for this run.
 *
 *   chaos        J1–J5 with the model stubbed at its HTTP boundary (scripts/fake-ollama.ts);
 *                the server spawns its own worker on 3572
 *   no-provider  J5's failure case: Ollama unreachable, the setup screen shows
 *   live-model   J5 against the real local Ollama; only with E2E_LIVE_LLM=1
 *
 * `bun run e2e` builds, clears `web/.local/e2e`, then runs this file.
 */
const FAKE_OLLAMA_PORT = 3578;
const PORTS = { chaos: 3571, chaosWorker: 3572, noProvider: 3573, live: 3574, liveWorker: 3575 } as const;
const live = process.env.E2E_LIVE_LLM === '1';

function app(port: number, name: string, env: Record<string, string>) {
  return {
    command: 'node .output/server/index.mjs',
    cwd: 'web',
    port,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: String(port),
      WEB_ORIGIN: `http://127.0.0.1:${String(port)}`,
      PGLITE_DATA_DIR: `.local/e2e/${name}/db`,
      QUEUE_DATA_DIR: `.local/e2e/${name}/queue`,
      LOCK_DIR: `.local/e2e/${name}/locks`,
      // The built server runs as production: it refuses the public dev secrets, and keeps
      // worker controls off unless asked. These secrets exist only for this run.
      WORKER_SECRET: 'faultline-e2e-worker-secret',
      PARTNER_WEBHOOK_SECRET: 'whsec_ZmF1bHRsaW5lLWUyZS1vbmx5LXNlY3JldC0zMi1ieXQ=',
      FAULTLINE_CHAOS: 'true',
      // The rate limit has its own unit test; journeys click kill and start back to back.
      CHAOS_CONTROL_WINDOW_MS: '0',
      LLM_PROVIDER: 'ollama',
      ...env,
    },
  };
}

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 120_000,
  expect: { timeout: 30_000 },
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  webServer: [
    {
      command: `bun scripts/fake-ollama.ts ${String(FAKE_OLLAMA_PORT)}`,
      port: FAKE_OLLAMA_PORT,
      reuseExistingServer: false,
    },
    app(PORTS.chaos, 'chaos', {
      WORKER_PORT: String(PORTS.chaosWorker),
      LLM_MODEL: 'fake-fault:1b',
      OLLAMA_BASE_URL: `http://127.0.0.1:${String(FAKE_OLLAMA_PORT)}`,
    }),
    // Port 9 (discard) has no listener: the provider probe fails fast. No worker needed.
    app(PORTS.noProvider, 'no-provider', { WORKER_AUTOSTART: 'false', OLLAMA_BASE_URL: 'http://127.0.0.1:9' }),
    ...(live ? [app(PORTS.live, 'live-model', { WORKER_PORT: String(PORTS.liveWorker) })] : []),
  ],
  projects: [
    {
      name: 'chaos',
      testMatch: /j[1-5]-(duplicate|uncertain|worker|shutdown|explain)/,
      use: { baseURL: `http://127.0.0.1:${String(PORTS.chaos)}` },
    },
    {
      name: 'no-provider',
      testMatch: /j5-provider-missing/,
      use: { baseURL: `http://127.0.0.1:${String(PORTS.noProvider)}` },
    },
    ...(live
      ? [{ name: 'live-model', testMatch: /j5-live/, use: { baseURL: `http://127.0.0.1:${String(PORTS.live)}` } }]
      : []),
  ],
});
