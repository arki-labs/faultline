import type { FailureReason } from '@arki/resilience';
import { isFailure } from '@arki/failure';
import { RequestTimeout } from '@arki/http';
import { createClient } from '@arki/http/client';
import { standardWebhooks } from '@arki/http/webhooks';
import { backoff, createRetryPolicy } from '@arki/resilience';

import type { DeliverInput, EndpointFault, PartnerEvent } from '../protocol';
import type { Reporter } from './reporter';
import { env } from '../env';
import { CHAOS_HEADER, PartnerBusy, partnerWebhookRoute } from '../protocol';

/** How long one webhook try may take. A slower answer is a `RequestTimeout`. */
export const WEBHOOK_TIMEOUT_MS = 1_000;

// #region webhook-retry
/**
 * When the webhook step tries again (A-22, A-23):
 *
 * - A thrown error is retried. A backoff retries every throw, `while` or not.
 * - A returned failure is an answer. It is retried only because `while`
 *   names it: `PartnerBusy` (503) and `RequestTimeout` (408) may work later.
 * - `PartnerRefused` (422) is not named. It comes back after one try, as a
 *   value, and nothing is thrown.
 */
export const webhookRetry = backoff.exponential({ base: 300, max: 2_000 }).upTo(3).while(PartnerBusy, RequestTimeout);
// #endregion webhook-retry

const describe = (reason: FailureReason) =>
  'error' in reason
    ? {
        reason: reason.error instanceof Error ? reason.error.message : String(reason.error),
        reasonKind: 'thrown' as const,
      }
    : {
        reason: isFailure(reason.value) ? reason.value.code : 'unexpected value',
        reasonKind: 'returned' as const,
      };

/** Which fault the fake partner should act out on try `tryIndex` (0 is the first try). */
function partnerFault(input: DeliverInput, tryIndex: number): EndpointFault | undefined {
  if (input.chaos.includes('partnerRefuses')) return 'refuse';
  if (input.chaos.includes('partnerBusy') && tryIndex < 2) return 'busy';
  if (input.chaos.includes('webhookTimeout') && tryIndex === 0) return 'hang';
  return undefined;
}

/**
 * Post the `document.dispatched` webhook, signed with Standard Webhooks.
 * The message id is the dispatch's, so every retry, every duplicate and every
 * re-run after a worker crash carries the same `webhook-id`: the partner
 * dedupes on it.
 */
export function createWebhookStep(reporter: Reporter) {
  const scheme = standardWebhooks({ secrets: [env.PARTNER_WEBHOOK_SECRET] });
  const post = createClient(partnerWebhookRoute, { baseUrl: env.WEB_ORIGIN, timeoutMs: WEBHOOK_TIMEOUT_MS });

  async function postOnce(input: DeliverInput, tryIndex: number, signal: AbortSignal) {
    // Injected bug: the first two tries throw before anything is sent.
    if (input.chaos.includes('workerThrows') && tryIndex < 2) {
      throw new Error(`injected fault: the payload serializer crashed (try ${tryIndex + 1})`);
    }
    const body: PartnerEvent = { type: 'document.dispatched', dispatchId: input.dispatchId, title: input.title };
    const signed = await scheme.sign(JSON.stringify(body), { id: `msg_${input.dispatchId}` });
    if (isFailure(signed)) return signed;
    const fault = partnerFault(input, tryIndex);
    return post(
      { headers: fault ? { [CHAOS_HEADER]: fault } : {}, body },
      { signal, headers: Object.fromEntries(signed) },
    );
  }

  // #region webhook-step
  /** One webhook send under `webhookRetry`. Every retry and the give-up go to the journal. */
  async function send(input: DeliverInput) {
    const policy = createRetryPolicy({ backoff: webhookRetry });
    const onRetry = policy.onRetry(event => {
      void reporter.report({ kind: 'webhook.retry', retry: event.attempt, delayMs: event.delay, ...describe(event) });
    });
    const onGiveUp = policy.onGiveUp(reason => {
      void reporter.report({ kind: 'webhook.gave_up', ...describe(reason) });
    });
    try {
      // A thrown error escapes after the last retry; a returned failure comes back as the result.
      return await policy.execute(({ attempt, signal }) => postOnce(input, attempt, signal));
    } finally {
      onRetry.dispose();
      onGiveUp.dispose();
    }
  }
  // #endregion webhook-step

  return { send, postOnce };
}
