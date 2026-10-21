import { randomUUID } from 'node:crypto';

import { isFailure } from '@arki/failure';
import { createClient } from '@arki/http/client';
import { getLogger } from '@arki/log';
import { backoff, createRetryPolicy } from '@arki/resilience';

import type { WorkerReport } from '../protocol';
import { env } from '../env';
import { WORKER_SECRET_HEADER, workerReportRoute } from '../protocol';

const log = getLogger('faultline:worker:report');

/**
 * The worker tells the web server what happened, one report at a time and in
 * order. Each report carries a fresh id, sent as its `idempotency-key`: the
 * HTTP client may then retry it (a POST without one is never retried), and
 * the web server records it once however often it arrives.
 */
export function createReporter(dispatchId: string) {
  const send = createClient(workerReportRoute, {
    baseUrl: env.WEB_ORIGIN,
    timeoutMs: 15_000,
    policy: createRetryPolicy({ backoff: backoff.exponential({ base: 200, max: 2_000 }).upTo(5) }),
  });
  let chain: Promise<void> = Promise.resolve();

  async function deliver(report: WorkerReport): Promise<void> {
    const reportId = randomUUID();
    const result = await send(
      { headers: { [WORKER_SECRET_HEADER]: env.WORKER_SECRET }, body: { reportId, dispatchId, report } },
      { headers: { 'idempotency-key': reportId } },
    );
    if (isFailure(result))
      log.warn('report {kind} for {dispatchId} lost: {code}', { kind: report.kind, dispatchId, code: result.code });
  }

  return {
    /** Queue a report behind the earlier ones. Resolves when it was sent (or given up on). */
    report(report: WorkerReport): Promise<void> {
      chain = chain.then(() => deliver(report));
      return chain;
    },
    /** Wait for every queued report. */
    flush(): Promise<void> {
      return chain;
    },
  };
}

export type Reporter = ReturnType<typeof createReporter>;
