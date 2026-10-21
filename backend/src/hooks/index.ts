import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { eq } from '@arki/db/orm';
import { isFailure } from '@arki/failure';
import { buildEngine, routes } from '@arki/http';
import { standardWebhooks, verifyWebhook } from '@arki/http/webhooks';
import { CommandNotFound } from '@arki/journal';
import { getLogger } from '@arki/log';

import type { Database } from '../db';
import { env } from '../env';
import { journal, receivePartnerEvent, recordReport } from '../features/dispatch/journal';
import { ProviderMail } from '../features/dispatch/schema';
import { withReplayProbe } from '../journal/replay-probe';
import {
  DispatchUnknown,
  PartnerBusy,
  PartnerRefused,
  partnerWebhookRoute,
  providerLookupRoute,
  ProviderRefused,
  providerSendRoute,
  WORKER_SECRET_HEADER,
  workerReportRoute,
  WorkerUnauthorized,
} from '../protocol';

const log = getLogger('faultline:hooks');

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Constant-time compare. Hashing first gives both sides the same length. */
export function sameSecret(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

/** How long a "hung" fake endpoint keeps the caller waiting. Longer than any caller's timeout. */
const HANG_MS = 6_000;

/**
 * The plain-HTTP side of the web server, served by `@arki/http` under
 * `/api/hooks/*` (see `web/src/routes/api/hooks.$.ts`):
 *
 * - `worker/report`: the worker's reports become journal events.
 * - `partner/webhooks`: the partner's endpoint. Verifies the Standard
 *   Webhooks signature, then records the event once per `webhook-id`.
 * - `provider/mail`: a fake mail provider, so `@arki/mail` has a real HTTP
 *   service to talk to (and to time out on). Like a real one it needs a key:
 *   the worker secret. Visitors see the outbox only through `dispatch.outside`,
 *   scoped to their own dispatches.
 *
 * The partner endpoint and the mail provider stand for systems outside the
 * app. They live in this process only so the demo runs with one command.
 */
export function hooksEngine(db: Database) {
  const scheme = standardWebhooks({ secrets: [env.PARTNER_WEBHOOK_SECRET] });

  const worker = routes().bind(workerReportRoute, async ({ headers, body }) => {
    if (!sameSecret(headers[WORKER_SECRET_HEADER] ?? '', env.WORKER_SECRET)) return WorkerUnauthorized();
    const { value, replayed } = await withReplayProbe(() =>
      journal.run(
        db,
        recordReport,
        { dispatchId: body.dispatchId, report: body.report },
        { actor: 'worker' },
        // A report the worker re-sends (its first answer was lost) is recorded once.
        { idempotencyKey: `report:${body.reportId}` },
      ),
    );
    if (CommandNotFound.is(value)) return DispatchUnknown({ dispatchId: body.dispatchId });
    if (isFailure(value)) {
      log.warn('worker report not recorded: {code}', { code: value.code, dispatchId: body.dispatchId });
      return { recorded: false };
    }
    return { recorded: !replayed };
  });

  // #region receiver
  const partner = routes()
    .derive('webhook', verifyWebhook({ scheme }))
    .bind(partnerWebhookRoute, async ({ headers, body }, { webhook, signal }) => {
      const fault = headers['x-faultline-chaos'];
      if (fault === 'hang') await sleep(HANG_MS, undefined, { signal });
      if (fault === 'busy') return PartnerBusy();
      if (fault === 'refuse') return PartnerRefused();
      // The signed webhook-id is the idempotency key: a second delivery of the
      // same message is answered from the receipt and changes nothing.
      const { value, replayed } = await withReplayProbe(() =>
        journal.run(
          db,
          receivePartnerEvent,
          { webhookId: webhook.id, dispatchId: body.dispatchId, title: body.title },
          { actor: 'partner' },
          { idempotencyKey: `partner:${webhook.id}` },
        ),
      );
      if (isFailure(value)) throw new Error(`partner inbox refused ${webhook.id}: ${value.code}`);
      return { inboxId: value.inboxId, replayed };
    });
  // #endregion receiver

  const provider = routes()
    .bind(providerSendRoute, async ({ headers, body }, { signal }) => {
      if (!sameSecret(headers[WORKER_SECRET_HEADER] ?? '', env.WORKER_SECRET)) return WorkerUnauthorized();
      const fault = headers['x-faultline-chaos'];
      if (fault === 'reject') return ProviderRefused();
      const key = headers['idempotency-key'];
      const [inserted] = await db
        .insert(ProviderMail)
        .values({ id: `msg_${randomUUID().replaceAll('-', '').slice(0, 16)}`, idempotencyKey: key, ...body })
        .onConflictDoNothing({ target: ProviderMail.idempotencyKey })
        .returning({ id: ProviderMail.id });
      const stored =
        inserted ??
        (await db.select({ id: ProviderMail.id }).from(ProviderMail).where(eq(ProviderMail.idempotencyKey, key)))[0];
      if (!stored) throw new Error(`provider lost message ${key}`);
      // "Uncertain": the provider has the mail, but its answer never arrives in time.
      if (fault === 'uncertain') await sleep(HANG_MS, undefined, { signal });
      return { id: stored.id, deduped: inserted === undefined };
    })
    .bind(providerLookupRoute, async ({ params, headers }) => {
      if (!sameSecret(headers[WORKER_SECRET_HEADER] ?? '', env.WORKER_SECRET)) return WorkerUnauthorized();
      const [row] = await db
        .select({ id: ProviderMail.id })
        .from(ProviderMail)
        .where(eq(ProviderMail.idempotencyKey, params.key));
      return { found: row !== undefined, id: row?.id ?? null };
    });

  return buildEngine([worker, partner, provider]);
}
