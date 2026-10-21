import { setTimeout as sleep } from 'node:timers/promises';

import { isFailure, UnexpectedDefect } from '@arki/failure';
import { mailer, MailRejected, MailUncertain } from '@arki/mail';
import { initQueue } from '@arki/queue/runtime-local';
import { backoff } from '@arki/resilience';

import type { DeliverInput } from '../protocol';
import { deliverInput, PartnerRefused } from '../protocol';
import { documentMail, providerTransport } from './mail';
import { createReporter } from './reporter';
import { createWebhookStep } from './webhook';

/** How long a `slowJob` holds its claim: time to kill or stop the worker mid-run. */
export const SLOW_JOB_MS = 4_000;

/** A claim not settled within this many seconds means its worker is dead (pg-boss `expireInSeconds`). */
export const CLAIM_EXPIRES_S = 6;

// #region job-retry
/**
 * Retries of the whole job. A recovered claim counts as one. A thrown
 * handler reaches the backoff as `UnexpectedDefect`, so it is named here:
 * without `.while(UnexpectedDefect)` the queue would not retry it (lib-gaps #3).
 */
export const jobRetry = backoff.constant(1_000).upTo(2).while(UnexpectedDefect);
// #endregion job-retry

const q = initQueue.context<Record<string, never>>().create();

async function run(input: DeliverInput, attempt: number, willRetry: boolean) {
  const reporter = createReporter(input.dispatchId);
  const has = (flag: DeliverInput['chaos'][number]) => input.chaos.includes(flag);
  await reporter.report({ kind: 'attempt.started', attempt, pid: process.pid });
  try {
    // A slow step that holds the claim. It ignores stop requests on purpose,
    // so a graceful stop waits for it (journey 4) and a kill cuts it (journey 3).
    if (has('slowJob')) await sleep(SLOW_JOB_MS);

    const mail = mailer({
      transport: providerTransport(has('mailRejected') ? 'reject' : has('mailUncertain') ? 'uncertain' : undefined),
      from: 'Faultline <dispatch@faultline.local>',
    });
    // The dispatch id is the idempotency key: a re-run after a crash does not mail twice.
    const sent = await mail.send(
      documentMail,
      { title: input.title, body: input.body },
      { to: input.recipient, idempotencyKey: `dispatch:${input.dispatchId}` },
    );
    // Uncertain is shown as uncertain and never retried here: a retry could deliver it twice.
    if (MailUncertain.is(sent)) await reporter.report({ kind: 'mail.uncertain', detail: sent.data.detail });
    else if (MailRejected.is(sent)) {
      await reporter.report({
        kind: 'mail.rejected',
        retryable: sent.data.retryable,
        upstreamStatus: sent.data.upstreamStatus ?? null,
      });
    } else if (!isFailure(sent)) await reporter.report({ kind: 'mail.sent', messageId: sent.id });

    const webhook = createWebhookStep(reporter);
    const delivered = await webhook.send(input);
    if (!isFailure(delivered)) {
      await reporter.report({
        kind: 'webhook.delivered',
        messageId: delivered.inboxId,
        copy: 1,
        replayed: delivered.replayed,
      });
      // The duplicate: the same signed message again, as a sender that lost the first answer would.
      if (has('duplicateWebhook')) {
        const again = await webhook.send(input);
        if (!isFailure(again)) {
          await reporter.report({
            kind: 'webhook.delivered',
            messageId: again.inboxId,
            copy: 2,
            replayed: again.replayed,
          });
        }
      }
    }
    if (isFailure(delivered))
      await reporter.report({ kind: 'webhook.refused', code: delivered.code, status: delivered.status });

    const mailOk = !isFailure(sent);
    const outcome =
      !isFailure(delivered) && mailOk ? 'delivered' : !isFailure(delivered) || mailOk ? 'partial' : 'failed';
    await reporter.report({
      kind: 'attempt.finished',
      attempt,
      outcome,
      code: isFailure(delivered) ? delivered.code : isFailure(sent) ? sent.code : null,
      willRetry: false,
    });
    // A refused webhook is an expected outcome: the job fails with it, and is not retried.
    if (PartnerRefused.is(delivered)) return delivered;
    return { outcome };
  } catch (error) {
    await reporter.report({
      kind: 'attempt.finished',
      attempt,
      outcome: 'threw',
      code: 'failure.unexpected_defect',
      willRetry,
    });
    throw error;
  } finally {
    await reporter.flush();
  }
}

/** The one job the worker runs: send a document by mail and by webhook. */
export const deliverJob = q.job
  .name('documents.deliver')
  .input(deliverInput)
  .options({ runtimeLocalOptions: { expireInSeconds: CLAIM_EXPIRES_S }, retry: jobRetry })
  .handler(async (data, ctx) => {
    const attempt = ctx.job.attemptsMade + 1;
    return run(data, attempt, attempt <= jobRetry.maxRetries);
  });

export const deliveryJobs = q.registry({ deliverJob });
