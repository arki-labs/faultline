import { SpanStatusCode, trace } from '@opentelemetry/api';
import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { CommandConflict, CommandNotFound } from '@arki/journal';

import { j } from '../../journal/journal';
import { markHandlerRan, replayedInContext } from '../../journal/replay-probe';
import { chaosFlagSchema, reportSchema, RETRY_REASON_KINDS } from '../../protocol';
import { Dispatch, PartnerInbox, Worker } from './schema';

const tracer = trace.getTracer('@faultline/backend');

// ---------------------------------------------------------------------------
// Events. Event data is stored as JSON: no Dates, no transforms.
// ---------------------------------------------------------------------------

export const DispatchQueued = j.event(
  'DispatchQueued',
  z.object({
    visitorId: z.string(),
    title: z.string(),
    recipient: z.string(),
    body: z.string(),
    chaos: z.array(chaosFlagSchema),
  }),
);
export const DispatchNotQueued = j.event('DispatchNotQueued', z.object({ reason: z.string() }));
export const AttemptStarted = j.event('AttemptStarted', z.object({ attempt: z.int(), pid: z.int() }));
export const ClaimExpired = j.event('ClaimExpired', z.object({ attempt: z.int() }));
export const MailSent = j.event('MailSent', z.object({ messageId: z.string().nullable() }));
export const MailUncertain = j.event('MailUncertain', z.object({ detail: z.string() }));
export const MailRejected = j.event(
  'MailRejected',
  z.object({ retryable: z.boolean(), upstreamStatus: z.int().nullable() }),
);
export const MailReconciled = j.event(
  'MailReconciled',
  z.object({ found: z.boolean(), messageId: z.string().nullable() }),
);
export const RetryScheduled = j.event(
  'RetryScheduled',
  z.object({ retry: z.int(), delayMs: z.number(), reason: z.string(), reasonKind: z.enum(RETRY_REASON_KINDS) }),
);
export const RetriesExhausted = j.event(
  'RetriesExhausted',
  z.object({ reason: z.string(), reasonKind: z.enum(RETRY_REASON_KINDS) }),
);
export const WebhookDelivered = j.event(
  'WebhookDelivered',
  z.object({ messageId: z.string(), copy: z.int(), replayed: z.boolean() }),
);
export const WebhookRefused = j.event('WebhookRefused', z.object({ code: z.string(), status: z.int() }));
export const AttemptFinished = j.event(
  'AttemptFinished',
  z.object({
    attempt: z.int(),
    outcome: z.enum(['delivered', 'partial', 'failed', 'threw']),
    code: z.string().nullable(),
    willRetry: z.boolean(),
  }),
);

export const WorkerRegistered = j.event('WorkerRegistered', z.object({}));
export const WorkerSpawned = j.event('WorkerSpawned', z.object({ pid: z.int() }));
export const WorkerReady = j.event('WorkerReady', z.object({ pid: z.int() }));
export const WorkerSignalled = j.event(
  'WorkerSignalled',
  z.object({ pid: z.int(), signal: z.enum(['SIGKILL', 'SIGTERM']) }),
);
export const WorkerExited = j.event(
  'WorkerExited',
  z.object({ pid: z.int(), code: z.int().nullable(), signal: z.string().nullable() }),
);

export const PartnerEventReceived = j.event(
  'PartnerEventReceived',
  z.object({ dispatchId: z.string(), title: z.string() }),
);

// ---------------------------------------------------------------------------
// Entities: the row is the fold of its events.
// ---------------------------------------------------------------------------

export const dispatch = j
  .entity('dispatch', Dispatch)
  .create(DispatchQueued, e => ({
    visitorId: e.data.visitorId,
    title: e.data.title,
    recipient: e.data.recipient,
    body: e.data.body,
    chaos: e.data.chaos,
    status: 'queued',
    mailStatus: 'pending',
    webhookStatus: 'pending',
  }))
  .on(DispatchNotQueued, () => ({ status: 'not_queued' }))
  .on(AttemptStarted, (_row, e) => ({ status: 'running', attempts: e.data.attempt, openAttempt: e.data.attempt }))
  .on(ClaimExpired, () => ({ openAttempt: null }))
  .on(MailSent, () => ({ mailStatus: 'sent' }))
  .on(MailUncertain, () => ({ mailStatus: 'uncertain' }))
  .on(MailRejected, () => ({ mailStatus: 'rejected' }))
  .on(MailReconciled, (_row, e) => ({ mailStatus: e.data.found ? 'sent' : 'lost' }))
  .on(RetryScheduled, () => ({}))
  .on(RetriesExhausted, () => ({ webhookStatus: 'failed' }))
  .on(WebhookDelivered, () => ({ webhookStatus: 'delivered' }))
  .on(WebhookRefused, () => ({ webhookStatus: 'refused' }))
  .on(AttemptFinished, (_row, e) => ({
    openAttempt: null,
    status: e.data.outcome === 'threw' ? (e.data.willRetry ? 'retrying' : 'failed') : e.data.outcome,
  }));

export const worker = j
  .entity('worker', Worker)
  .create(WorkerRegistered, () => ({ state: 'stopped' }))
  .on(WorkerSpawned, (_row, e) => ({ state: 'starting', pid: e.data.pid }))
  .on(WorkerReady, (_row, e) => ({ state: 'running', pid: e.data.pid }))
  .on(WorkerSignalled, (_row, e) => ({ state: e.data.signal === 'SIGKILL' ? 'killing' : 'draining' }))
  .on(WorkerExited, (_row, e) => ({
    state:
      e.data.signal === 'SIGKILL' ? 'killed' : e.data.code === 0 || e.data.signal === 'SIGTERM' ? 'stopped' : 'crashed',
    pid: null,
  }));

export const partnerInbox = j.entity('partnerInbox', PartnerInbox).create(PartnerEventReceived, e => ({
  dispatchId: e.data.dispatchId,
  title: e.data.title,
}));

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export const queueDispatch = j.command(
  'queueDispatch',
  z.object({
    id: z.string().min(1),
    visitorId: z.string().min(1),
    title: z.string(),
    recipient: z.string(),
    body: z.string(),
    chaos: z.array(chaosFlagSchema),
  }),
  { writes: [DispatchQueued] },
  (input, { write }) => {
    markHandlerRan();
    return write(dispatch, input.id, row =>
      row
        ? CommandConflict({ detail: `Dispatch ${input.id} exists` })
        : [
            DispatchQueued({
              visitorId: input.visitorId,
              title: input.title,
              recipient: input.recipient,
              body: input.body,
              chaos: input.chaos,
            }),
          ],
    );
  },
);

export const markNotQueued = j.command(
  'markNotQueued',
  z.object({ id: z.string().min(1), reason: z.string() }),
  { writes: [DispatchNotQueued] },
  (input, { write }) => {
    markHandlerRan();
    return write(dispatch, input.id, row =>
      row ? [DispatchNotQueued({ reason: input.reason })] : CommandNotFound({ detail: `No dispatch ${input.id}` }),
    );
  },
);

/**
 * A worker report becomes events on its dispatch. The worker cannot say "my
 * claim expired": it was dead. So the journal works it out. When attempt N+1
 * starts while attempt N never finished, attempt N's claim expired, and the
 * queue gave the job to a new worker. Code decides that, from the log.
 */
export const recordReport = j.command(
  'recordReport',
  z.object({ dispatchId: z.string().min(1), report: reportSchema }),
  {
    writes: [
      AttemptStarted,
      ClaimExpired,
      MailSent,
      MailUncertain,
      MailRejected,
      RetryScheduled,
      RetriesExhausted,
      WebhookDelivered,
      WebhookRefused,
      AttemptFinished,
    ],
  },
  async (input, { write }) => {
    markHandlerRan();
    const { report } = input;
    const written = await write(dispatch, input.dispatchId, row => {
      if (!row) return CommandNotFound({ detail: `No dispatch ${input.dispatchId}` });
      switch (report.kind) {
        case 'attempt.started': {
          const started = AttemptStarted({ attempt: report.attempt, pid: report.pid });
          const abandoned = row.openAttempt !== null && row.openAttempt < report.attempt;
          return abandoned ? [ClaimExpired({ attempt: row.openAttempt ?? 0 }), started] : [started];
        }
        case 'mail.sent':
          return [MailSent({ messageId: report.messageId })];
        case 'mail.uncertain':
          return [MailUncertain({ detail: report.detail })];
        case 'mail.rejected':
          return [MailRejected({ retryable: report.retryable, upstreamStatus: report.upstreamStatus })];
        case 'webhook.retry':
          return [
            RetryScheduled({
              retry: report.retry,
              delayMs: report.delayMs,
              reason: report.reason,
              reasonKind: report.reasonKind,
            }),
          ];
        case 'webhook.gave_up':
          return [RetriesExhausted({ reason: report.reason, reasonKind: report.reasonKind })];
        case 'webhook.delivered':
          return [WebhookDelivered({ messageId: report.messageId, copy: report.copy, replayed: report.replayed })];
        case 'webhook.refused':
          return [WebhookRefused({ code: report.code, status: report.status })];
        case 'attempt.finished':
          return [
            AttemptFinished({
              attempt: report.attempt,
              outcome: report.outcome,
              code: report.code,
              willRetry: report.willRetry,
            }),
          ];
      }
    });
    // An idempotent command's result is stored as JSON in its receipt: plain data only.
    return isFailure(written) ? written : { version: written.row?.version ?? 0 };
  },
);

export const reconcileMail = j.command(
  'reconcileMail',
  z.object({ dispatchId: z.string().min(1), found: z.boolean(), messageId: z.string().nullable() }),
  { writes: [MailReconciled] },
  (input, { write }) => {
    markHandlerRan();
    return write(dispatch, input.dispatchId, row => {
      if (!row) return CommandNotFound({ detail: `No dispatch ${input.dispatchId}` });
      if (row.mailStatus !== 'uncertain') return [];
      return [MailReconciled({ found: input.found, messageId: input.messageId })];
    });
  },
);

export const WORKER_ID = 'worker';

export const recordWorker = j.command(
  'recordWorker',
  z.discriminatedUnion('event', [
    z.object({ event: z.literal('spawned'), pid: z.int() }),
    z.object({ event: z.literal('ready'), pid: z.int() }),
    z.object({ event: z.literal('signalled'), pid: z.int(), signal: z.enum(['SIGKILL', 'SIGTERM']) }),
    z.object({ event: z.literal('exited'), pid: z.int(), code: z.int().nullable(), signal: z.string().nullable() }),
  ]),
  { writes: [WorkerSpawned, WorkerReady, WorkerSignalled, WorkerExited, WorkerRegistered] },
  (input, { write }) => {
    markHandlerRan();
    return write(worker, WORKER_ID, row => {
      const next =
        input.event === 'spawned'
          ? WorkerSpawned({ pid: input.pid })
          : input.event === 'ready'
            ? WorkerReady({ pid: input.pid })
            : input.event === 'signalled'
              ? WorkerSignalled({ pid: input.pid, signal: input.signal })
              : WorkerExited({ pid: input.pid, code: input.code, signal: input.signal });
      return row ? [next] : [WorkerRegistered({}), next];
    });
  },
);

// #region partner-inbox
/**
 * The partner's side of a webhook. The receiver runs this with the signed
 * `webhook-id` as the idempotency key, so a second delivery of the same
 * message returns the first result and writes nothing: the receipt in
 * `journal_receipts` commits with the inbox row, in one transaction.
 */
export const receivePartnerEvent = j.command(
  'receivePartnerEvent',
  z.object({ webhookId: z.string().min(1), dispatchId: z.string(), title: z.string() }),
  { writes: [PartnerEventReceived] },
  async (input, { write, commandId }) => {
    markHandlerRan();
    await write(partnerInbox, input.webhookId, row =>
      row ? [] : [PartnerEventReceived({ dispatchId: input.dispatchId, title: input.title })],
    );
    return { inboxId: input.webhookId, firstCommandId: commandId };
  },
);
// #endregion partner-inbox

// ---------------------------------------------------------------------------
// The composed journal. No projections or effects: the worker is a separate
// process on `@arki/queue`, and the timeline reads `journal_events` directly.
// ---------------------------------------------------------------------------

export const journal = j.compose({});

/** Every command is a span in the X-ray, with its id and whether it was replayed from a receipt. */
journal.hooks.command.around(async (ctx, next) => {
  await tracer.startActiveSpan(
    `journal.${ctx.name}`,
    {
      attributes: {
        'arki.package': '@arki/journal',
        'journal.command_id': ctx.commandId,
        'journal.correlation_id': ctx.correlationId,
        'journal.idempotent': ctx.idempotencyKey !== null,
      },
    },
    async span => {
      try {
        await next();
        const replayed = replayedInContext();
        if (replayed !== undefined) span.setAttribute('journal.replayed', replayed);
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error) });
        throw error;
      } finally {
        span.end();
      }
    },
  );
});
