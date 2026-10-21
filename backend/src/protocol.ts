import { z } from 'zod';

import { defineFailure } from '@arki/failure';
import { optional, route } from '@arki/http';
import { WEBHOOK_FAILURES } from '@arki/http/webhooks';

import type { ChaosFlag } from './chaos';
import { CHAOS_FLAGS } from './chaos';

/**
 * What the web server, its worker and the fake outside world (partner
 * endpoint, mail provider) say to each other. Plain contracts and schemas:
 * this file imports nothing server-only, so the web app can import it.
 */

// ---------------------------------------------------------------------------
// Chaos
// ---------------------------------------------------------------------------

export const chaosFlagSchema = z.enum(CHAOS_FLAGS);
export { CHAOS_FLAGS };
export type { ChaosFlag };

/** What a fake endpoint is told to do, in the `x-faultline-chaos` header. */
export const CHAOS_HEADER = 'x-faultline-chaos';
export const ENDPOINT_FAULTS = ['busy', 'refuse', 'hang', 'reject', 'uncertain'] as const;
export const endpointFaultSchema = z.enum(ENDPOINT_FAULTS);
export type EndpointFault = z.infer<typeof endpointFaultSchema>;

// ---------------------------------------------------------------------------
// The delivery job
// ---------------------------------------------------------------------------

export const deliverInput = z.object({
  dispatchId: z.string().min(1),
  title: z.string().min(1).max(120),
  recipient: z.email(),
  body: z.string().max(4000),
  chaos: z.array(chaosFlagSchema),
});
export type DeliverInput = z.infer<typeof deliverInput>;

// ---------------------------------------------------------------------------
// Worker control API (web -> worker), served by the worker's `@arki/http` plugin
// ---------------------------------------------------------------------------

/** The worker's queue refused the job (it is stopping, or pg-boss is not started). */
export const WorkerQueueRefused = defineFailure('worker.queue_refused', {
  status: 503,
  data: z.object({ code: z.string() }),
  message: 'The worker did not accept the job ({code})',
  remediation: 'Start the worker from the chaos panel, then send again.',
});

export const enqueueDelivery = route.post('/jobs/deliver', {
  id: 'worker.jobs.deliver',
  body: deliverInput,
  output: z.object({ jobId: z.string() }),
  failures: [WorkerQueueRefused],
});

export const workerHealth = route.get('/health', {
  id: 'worker.health',
  output: z.object({ pid: z.number().int(), startedAt: z.string(), doctor: z.unknown() }),
});

// ---------------------------------------------------------------------------
// Worker reports (worker -> web). Each report becomes journal events.
// ---------------------------------------------------------------------------

export const RETRY_REASON_KINDS = ['thrown', 'returned'] as const;
export const ATTEMPT_OUTCOMES = ['delivered', 'partial', 'failed', 'threw'] as const;

export const reportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('attempt.started'), attempt: z.int().positive(), pid: z.int() }),
  z.object({ kind: z.literal('mail.sent'), messageId: z.string().nullable() }),
  z.object({ kind: z.literal('mail.uncertain'), detail: z.string() }),
  z.object({ kind: z.literal('mail.rejected'), retryable: z.boolean(), upstreamStatus: z.int().nullable() }),
  z.object({
    kind: z.literal('webhook.retry'),
    retry: z.int().positive(),
    delayMs: z.number().nonnegative(),
    reason: z.string(),
    reasonKind: z.enum(RETRY_REASON_KINDS),
  }),
  z.object({ kind: z.literal('webhook.gave_up'), reason: z.string(), reasonKind: z.enum(RETRY_REASON_KINDS) }),
  z.object({
    kind: z.literal('webhook.delivered'),
    messageId: z.string(),
    copy: z.int().positive(),
    replayed: z.boolean(),
  }),
  z.object({ kind: z.literal('webhook.refused'), code: z.string(), status: z.int() }),
  z.object({
    kind: z.literal('attempt.finished'),
    attempt: z.int().positive(),
    outcome: z.enum(ATTEMPT_OUTCOMES),
    code: z.string().nullable(),
    willRetry: z.boolean(),
  }),
]);
export type WorkerReport = z.infer<typeof reportSchema>;

export const WORKER_SECRET_HEADER = 'x-faultline-worker';

/** The report did not carry the shared worker secret. */
export const WorkerUnauthorized = defineFailure('worker.unauthorized', {
  status: 401,
  message: 'This endpoint only takes reports from the Faultline worker.',
});

/** A report for a dispatch the journal has never seen. */
export const DispatchUnknown = defineFailure('dispatch.unknown', {
  status: 404,
  data: z.object({ dispatchId: z.string() }),
  message: 'No dispatch {dispatchId}',
});

export const workerReportRoute = route.post('/api/hooks/worker/report', {
  id: 'hooks.worker.report',
  headers: { [WORKER_SECRET_HEADER]: optional(z.string()) },
  body: z.object({ reportId: z.uuid(), dispatchId: z.string().min(1), report: reportSchema }),
  output: z.object({ recorded: z.boolean() }),
  failures: [WorkerUnauthorized, DispatchUnknown],
});

// ---------------------------------------------------------------------------
// The partner's webhook endpoint (signed with Standard Webhooks)
// ---------------------------------------------------------------------------

export const partnerEventSchema = z.object({
  type: z.literal('document.dispatched'),
  dispatchId: z.string().min(1),
  title: z.string(),
});
export type PartnerEvent = z.infer<typeof partnerEventSchema>;

/** The partner is overloaded right now. Expected, and worth another try: `backoff(...).while(PartnerBusy)`. */
export const PartnerBusy = defineFailure('partner.busy', {
  status: 503,
  message: 'The partner is busy. Try again shortly.',
});

/** The partner looked at the event and said no. Expected, and never worth repeating. */
export const PartnerRefused = defineFailure('partner.refused', {
  status: 422,
  message: 'The partner refused the event.',
});

export const partnerWebhookRoute = route.post('/api/hooks/partner/webhooks', {
  id: 'hooks.partner.webhooks',
  headers: { [CHAOS_HEADER]: optional(endpointFaultSchema) },
  body: partnerEventSchema,
  output: z.object({ inboxId: z.string(), replayed: z.boolean() }),
  failures: [...WEBHOOK_FAILURES, PartnerBusy, PartnerRefused],
});

// ---------------------------------------------------------------------------
// The fake mail provider. It stands for a service with an API key: only the
// worker (and the server's own reconcile step) may call it, with the shared
// worker secret. A visitor can neither read nor write its outbox.
// ---------------------------------------------------------------------------

/** The provider refused the mail (a 422). `@arki/mail` maps it to `MailRejected`. */
export const ProviderRefused = defineFailure('provider.refused', {
  status: 422,
  message: 'The mail provider refused the message.',
});

export const providerSendRoute = route.post('/api/hooks/provider/mail', {
  id: 'hooks.provider.send',
  headers: {
    [WORKER_SECRET_HEADER]: optional(z.string()),
    'idempotency-key': z.string().min(1),
    [CHAOS_HEADER]: optional(endpointFaultSchema),
  },
  body: z.object({ from: z.string(), to: z.string(), subject: z.string(), text: z.string() }),
  output: z.object({ id: z.string(), deduped: z.boolean() }),
  failures: [ProviderRefused, WorkerUnauthorized],
});

export const providerLookupRoute = route.get('/api/hooks/provider/mail/:key', {
  id: 'hooks.provider.lookup',
  params: { key: z.string().min(1) },
  headers: { [WORKER_SECRET_HEADER]: optional(z.string()) },
  output: z.object({ found: z.boolean(), id: z.string().nullable() }),
  failures: [WorkerUnauthorized],
});
