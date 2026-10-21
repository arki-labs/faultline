import { z } from '@arki/contracts';
import { defineEnv } from '@arki/env/core';

import { AI_PROVIDERS } from './ai/providers';

/** `true`/`false`/`1`/`0` from the environment. */
const flag = z
  .enum(['true', 'false', '1', '0'])
  .default('true')
  .transform(value => value === 'true' || value === '1');

/**
 * Environment of both processes: the web server and the worker it spawns.
 * Validation is lazy: nothing is read until a field is accessed.
 *
 * Relative paths resolve against the process cwd. The supervisor starts the
 * worker in the web server's cwd, so both agree on `.local/…`.
 */
export const env = defineEnv({
  name: '@faultline/backend',
  server: {
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    APP_VERSION: z.string().min(1).default('0.0.0'),
    /** The web server's PGlite folder: documents, dispatches, the journal. */
    PGLITE_DATA_DIR: z.string().min(1).default('./.local/db'),
    /** The worker's PGlite folder: the `@arki/queue` runtime-local lane (pg-boss). */
    QUEUE_DATA_DIR: z.string().min(1).default('./.local/queue'),
    /** Where `@arki/lock` keeps the "one worker per queue folder" lock. */
    LOCK_DIR: z.string().min(1).default('./.local/locks'),
    /** Port of the worker's control API (enqueue, health). */
    WORKER_PORT: z.coerce.number().int().positive().default(3510),
    /** The worker's entry file, resolved from the cwd. */
    WORKER_ENTRY: z.string().min(1).default('../backend/src/worker/main.ts'),
    /** Start the worker with the web server. */
    WORKER_AUTOSTART: flag,
    /** Shared between the web server and its worker: the worker sends it with each report. */
    WORKER_SECRET: z.string().min(16).default('faultline-local-worker-secret'),
    /** Where the worker finds the web server (reports, the partner endpoint, the mail provider). */
    WEB_ORIGIN: z.url().default('http://127.0.0.1:3500'),
    /** Standard Webhooks secret the worker signs with and the partner endpoint verifies. */
    PARTNER_WEBHOOK_SECRET: z.string().min(1).default('whsec_ZmF1bHRsaW5lLWRlbW8tc2VjcmV0LTMyLWJ5dGVzISE='),
    /** Which model provider the incident tools call. Local first: `openai` only when set. */
    LLM_PROVIDER: z.enum(AI_PROVIDERS).default('ollama'),
    /** Model id; defaults per provider (see `ai/providers.ts`). */
    LLM_MODEL: z.string().min(1).optional(),
    OLLAMA_BASE_URL: z.url().default('http://127.0.0.1:11434'),
    OPENAI_API_KEY: z.string().min(1).optional(),
  },
  options: {
    skipValidation: process.env.npm_lifecycle_event === 'lint',
  },
});
