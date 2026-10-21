import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // The delivery test serves the hooks engine on 3576; the AI test serves a fake Ollama on 3579.
    env: {
      NODE_ENV: 'test',
      WORKER_AUTOSTART: 'false',
      WEB_ORIGIN: 'http://127.0.0.1:3576',
      // No worker listens here: a send in a test is recorded, then "not queued".
      WORKER_PORT: '3574',
      LLM_PROVIDER: 'ollama',
      LLM_MODEL: 'fake-fault:1b',
      OLLAMA_BASE_URL: 'http://127.0.0.1:3579',
    },
  },
});
