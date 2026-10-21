# Lesson 1: a returned failure is an answer, a thrown error is a fault

Journeys: [J1](../journeys.md#j1-duplicate-webhook-is-processed-once) and
[J5](../journeys.md#j5-explain-an-incident-with-ai) send with **Partner busy**; try **Partner refuses** and
**Job throws** from the chaos panel.

`@arki/resilience` sorts every outcome of a call into three kinds: a value, a returned failure, and a throw.
It treats them differently on purpose (decisions A-22 and A-23).

- A **thrown** error is a fault. The backoff retries it. When the retries run out, it is thrown again,
  unchanged.
- A **returned** failure is an answer, such as "the partner refused". Repeating the call would only repeat the
  answer, so it is **not** retried. The only exception is a failure that `while(...)` names.

## 1. The rule, in one value

The webhook step names the two answers that may change on a later try. `PartnerRefused` is not named.

```ts from="backend/src/worker/webhook.ts#webhook-retry"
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
```

## 2. The step

The policy runs each try. Every retry and the give-up go to the journal, so the backoff timeline in the
console is the policy's own events. The reason says which kind it was: `thrown` or `returned`.

```ts from="backend/src/worker/webhook.ts#webhook-step"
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
```

What you see on the console:

| Chaos switch    | What the step gets         | Retried?                    | Backoff timeline                   |
| --------------- | -------------------------- | --------------------------- | ---------------------------------- |
| Partner busy    | `PartnerBusy`, returned    | yes, `while` names it       | two `RetryScheduled (returned: …)` |
| Webhook timeout | `RequestTimeout`, returned | yes, `while` names it       | one `RetryScheduled (returned: …)` |
| Job throws      | an `Error`, thrown         | yes, every throw is retried | two `RetryScheduled (thrown: …)`   |
| Partner refuses | `PartnerRefused`, returned | no                          | nothing; the webhook is `refused`  |

`backend/src/delivery.test.ts` checks each row against a real HTTP partner.

## 3. One level up: the job

The queue job has its own backoff, and the same rule. There is one surprise: `@arki/queue` turns a thrown
handler into the returned failure `UnexpectedDefect` before the backoff sees it. A backoff with no `while`
then does not retry a throw, unlike a resilience policy. So the job names it (lib-gaps #3).

```ts from="backend/src/worker/deliver.ts#job-retry"
/**
 * Retries of the whole job. A recovered claim counts as one. A thrown
 * handler reaches the backoff as `UnexpectedDefect`, so it is named here:
 * without `.while(UnexpectedDefect)` the queue would not retry it (lib-gaps #3).
 */
export const jobRetry = backoff.constant(1_000).upTo(2).while(UnexpectedDefect);
```

A worker that dies holds its claim until it expires. That recovery also counts as one of these retries
(journey 3).
