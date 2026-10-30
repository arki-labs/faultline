# Lesson 2: a duplicate webhook is processed once

Journey: [J1 Duplicate webhook is processed once](../journeys.md#j1-duplicate-webhook-is-processed-once).

A sender delivers a webhook at least once. It sends again after a timeout, after a crash, or by mistake. The
**Deliver the webhook twice** switch makes the worker send the same signed message a second time. The partner
must act on it once.

There is no "seen events" table. The signed `webhook-id` is the idempotency key of a `@arki/journal` command.

## 1. The receiver

`verifyWebhook` (`@arki/http/webhooks`, Standard Webhooks) checks the signature before the handler runs. The
`webhook-id` comes from signed bytes only, so a forged resend cannot pick a new key.

```ts from="backend/src/hooks/index.ts#receiver"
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
```

## 2. The command

The first run writes the inbox row and stores its result in `journal_receipts`, in the same transaction. A
second run with the same key returns that stored result and does not call the handler.

```ts from="backend/src/features/dispatch/journal.ts#partner-inbox"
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
```

The result must survive JSON, because the replay returns the stored form. A result that held a `Date` broke
the first run (lib-gaps #2), so the demo's idempotent commands return plain data.

## 3. How the demo shows it

The answer of a replay looks the same as the first answer. To show the difference, the handler marks a probe
in async context (`backend/src/journal/replay-probe.ts`). No mark means the journal answered from the
receipt. The console then shows:

- the dispatch journal: `WebhookDelivered` twice, the second "answered from the receipt: processed once";
- the partner inbox: one entry;
- the X-ray: two `journal.receivePartnerEvent` spans, the second with `journal.replayed: true`.

The worker also signs every retry, duplicate and post-crash re-run with the same message id
(`msg_<dispatch id>`), so a worker killed after the partner answered (journey 3) is deduped the same way.
