import { spawn } from 'node:child_process';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ChildProcess } from 'node:child_process';
import { z } from 'zod';

import { plugin, service } from '@arki/dot/plugin';
import { defineFailure, isFailure } from '@arki/failure';
import { createClient } from '@arki/http/client';
import { createLocks } from '@arki/lock';
import { memoryStore } from '@arki/lock/memory';
import { getLogger } from '@arki/log';

import type { Database } from '../../db';
import type { DeliverInput } from '../../protocol';
import { chaosControlsEnabled, env, requireSecrets } from '../../env';
import { enqueueDelivery, workerHealth } from '../../protocol';
import { journal, recordWorker } from '../dispatch/journal';
import { createChaosGate } from './chaos-gate';

const log = getLogger('faultline:supervisor');

/** How long a new worker may take to answer its health check (PGlite opens slowly on a busy laptop). */
const READY_TIMEOUT_MS = 45_000;

export const WorkerAlreadyRunning = defineFailure('worker.already_running', {
  status: 409,
  data: z.object({ pid: z.int() }),
  message: 'The worker is already running (pid {pid})',
});

export const WorkerNotRunning = defineFailure('worker.not_running', {
  status: 409,
  message: 'The worker is not running.',
  remediation: 'Start it from the chaos panel.',
});

export const WorkerBusy = defineFailure('worker.busy', {
  status: 409,
  message: 'The worker is starting or stopping. Wait a moment.',
});

export const WorkerDidNotStart = defineFailure('worker.did_not_start', {
  status: 503,
  data: z.object({ detail: z.string() }),
  message: 'The worker did not start: {detail}',
});

/**
 * Owns the worker child process: spawn, health, SIGKILL, SIGTERM. Every
 * change is a journal event on the `worker` entity, so the timeline shows
 * the kill next to the job it interrupted.
 *
 * Start and stop are guarded by an `@arki/lock` mutex: a second click while
 * one runs is told "busy" instead of spawning a second worker.
 */
export class WorkerSupervisor {
  private child: ChildProcess | undefined;
  private readonly locks = createLocks({ store: memoryStore(), namespace: 'faultline-supervisor' });
  private readonly baseUrl = `http://127.0.0.1:${String(env.WORKER_PORT)}`;
  private readonly enqueueCall = createClient(enqueueDelivery, { baseUrl: this.baseUrl, timeoutMs: 5_000 });
  private readonly healthCall = createClient(workerHealth, { baseUrl: this.baseUrl, timeoutMs: 2_000 });

  constructor(private readonly db: Database) {}

  get pid(): number | undefined {
    return this.child?.pid;
  }

  private record(input: z.input<typeof recordWorker.input>) {
    return journal.run(this.db, recordWorker, input, { actor: 'supervisor' });
  }

  start() {
    return this.locks.mutex('lifecycle').tryRun(async () => {
      if (this.child?.pid !== undefined) return WorkerAlreadyRunning({ pid: this.child.pid });
      const entry = path.resolve(env.WORKER_ENTRY);
      const child = spawn('bun', [entry], {
        cwd: process.cwd(),
        env: { ...process.env, FAULTLINE_SUPERVISED: '1' },
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      const pid = child.pid;
      if (pid === undefined) return WorkerDidNotStart({ detail: `could not spawn bun ${entry}` });
      this.child = child;
      await this.record({ event: 'spawned', pid });
      child.once('exit', (code, signal) => {
        if (this.child === child) this.child = undefined;
        void this.record({ event: 'exited', pid, code, signal });
      });
      const deadline = Date.now() + READY_TIMEOUT_MS;
      while (Date.now() < deadline && this.child === child) {
        const health = await this.healthCall();
        if (!isFailure(health) && health.pid === pid) {
          await this.record({ event: 'ready', pid });
          log.info('worker {pid} is ready', { pid });
          return { pid };
        }
        await sleep(250);
      }
      return WorkerDidNotStart({ detail: this.child === child ? 'no health answer in time' : 'it exited' });
    });
  }

  /** SIGKILL: the worker dies mid-job, its claim stays behind. */
  async kill() {
    const child = this.child;
    if (child?.pid === undefined) return WorkerNotRunning();
    await this.record({ event: 'signalled', pid: child.pid, signal: 'SIGKILL' });
    child.kill('SIGKILL');
    return { pid: child.pid };
  }

  /** SIGTERM: the worker drains (finishes the job in flight) and exits. Resolves when it has exited. */
  stop() {
    return this.locks.mutex('lifecycle').tryRun(async () => {
      const child = this.child;
      if (child?.pid === undefined) return WorkerNotRunning();
      const exited = new Promise<void>(resolve =>
        child.once('exit', () => {
          resolve();
        }),
      );
      await this.record({ event: 'signalled', pid: child.pid, signal: 'SIGTERM' });
      child.kill('SIGTERM');
      await exited;
      return { pid: child.pid };
    });
  }

  enqueue(input: DeliverInput) {
    return this.enqueueCall({ body: input });
  }

  async health() {
    if (this.child === undefined) return undefined;
    const health = await this.healthCall();
    return isFailure(health) ? undefined : health;
  }
}

/**
 * The supervisor as a DOT plugin: `boot` checks the secrets, `start` spawns the worker (unless
 * `WORKER_AUTOSTART=false`), `stop` drains it. On a Vite hot update the old
 * app stops first, so two workers never share the queue folder.
 */
export const workerSupervisor = plugin({
  name: 'worker-supervisor',
  needs: { db: service<Database>() },
  provides: {
    supervisor: ({ db }) => new WorkerSupervisor(db),
    chaosGate: () => createChaosGate({ enabled: chaosControlsEnabled(), windowMs: env.CHAOS_CONTROL_WINDOW_MS }),
  },
  // A production server with a missing or public default secret refuses to boot.
  boot: () => {
    requireSecrets();
    return undefined;
  },
  start: async ({ supervisor }) => {
    if (!env.WORKER_AUTOSTART) return;
    const started = await supervisor.start();
    if (isFailure(started)) log.warn('worker did not start: {code}', { code: started.code });
  },
  stop: async ({ supervisor }) => {
    if (supervisor.pid !== undefined) await supervisor.stop();
  },
});
