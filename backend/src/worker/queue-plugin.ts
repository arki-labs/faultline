import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';

import { infra } from '@arki/dot/unit';
import { isFailure } from '@arki/failure';
import { createLocks, LockHeld } from '@arki/lock';
import { fileStore } from '@arki/lock/file';
import { getLogger } from '@arki/log';
import { createRuntimeLocalQueueInstance } from '@arki/queue/runtime-local';

import type { DeliverInput } from '../protocol';
import { env } from '../env';
import { WorkerQueueRefused } from '../protocol';
import { deliverJob, deliveryJobs } from './deliver';

const log = getLogger('faultline:worker:queue');

/** A dead worker's lock is free again after this long. */
export const LOCK_STALE_MS = 4_000;

/**
 * The worker's queue: the `@arki/queue` runtime-local lane (pg-boss on
 * PGlite) in its own folder, so jobs survive the process.
 *
 * PGlite allows one process per folder. A second worker on the same folder
 * would corrupt it, so the folder is guarded by an `@arki/lock` file lock.
 * The lock's heartbeat stops when the worker is killed; after `LOCK_STALE_MS`
 * the next worker takes it over.
 */
export class DeliveryQueue {
  private pglite: PGlite | undefined;
  private guard: { release(): Promise<unknown> } | undefined;
  private queue: ReturnType<typeof createRuntimeLocalQueueInstance<Record<string, never>>> | undefined;

  /** Takes the folder lock, then opens the queue. A failure means this worker must not boot. */
  async open() {
    const dataDir = path.resolve(env.QUEUE_DATA_DIR);
    const lockDir = path.resolve(env.LOCK_DIR);
    mkdirSync(path.dirname(dataDir), { recursive: true });
    mkdirSync(lockDir, { recursive: true });
    const locks = createLocks({ store: fileStore(lockDir, { stale: LOCK_STALE_MS }), namespace: 'faultline' });
    const guard = await locks.mutex('queue-folder').acquire({ wait: LOCK_STALE_MS * 4 });
    if (LockHeld.is(guard)) log.error('another worker holds {dataDir}; stop it first', { dataDir });
    if (isFailure(guard)) return guard;
    this.guard = guard;
    log.info('queue folder lock taken: {dataDir}', { dataDir });
    this.pglite = await PGlite.create(dataDir);
    this.queue = createRuntimeLocalQueueInstance({
      pglite: this.pglite,
      createContext: () => ({}),
      // Look for dead claims every second (the default is every 60 seconds).
      superviseIntervalSeconds: 1,
      maintenanceIntervalSeconds: 1,
      monitorIntervalSeconds: 1,
    });
    await this.queue.register(deliveryJobs);
    return undefined;
  }

  async start(): Promise<void> {
    await this.queue?.start();
  }

  /** Graceful: pg-boss waits for the jobs in flight before it stops. */
  async stop(): Promise<void> {
    await this.queue?.stop();
  }

  async close(): Promise<void> {
    await this.pglite?.close();
    await this.guard?.release();
  }

  async enqueue(input: DeliverInput) {
    const jobId = await deliverJob.trigger(input);
    if (isFailure(jobId)) return WorkerQueueRefused({ code: jobId.code });
    return { jobId };
  }
}

export const deliveryQueue = infra({
  name: 'delivery-queue',
  provides: { deliveryQueue: () => new DeliveryQueue() },
  boot: ({ deliveryQueue }) => deliveryQueue.open(),
  start: async ({ deliveryQueue }) => {
    await deliveryQueue.start();
    return undefined;
  },
  stop: async ({ deliveryQueue }) => {
    await deliveryQueue.stop();
    return undefined;
  },
  dispose: async ({ deliveryQueue }) => {
    await deliveryQueue.close();
    return undefined;
  },
});
