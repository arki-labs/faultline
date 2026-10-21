import type { ChaosFlag } from '@faultline/backend/chaos';

/** What each chaos switch does, in the panel's words. */
export const CHAOS_LABELS = {
  slowJob: { label: 'Slow job (4 s)', hint: 'Holds the job long enough to kill or stop the worker mid-run.' },
  duplicateWebhook: { label: 'Deliver the webhook twice', hint: 'The same signed message goes out a second time.' },
  partnerBusy: {
    label: 'Partner busy',
    hint: 'A returned 503, twice. `while(PartnerBusy)` names it, so it is retried.',
  },
  partnerRefuses: { label: 'Partner refuses', hint: 'A returned 422. Not named in `while`: one try, no retry.' },
  workerThrows: { label: 'Job throws', hint: 'The step throws on two tries. A throw follows the backoff.' },
  webhookTimeout: { label: 'Webhook timeout', hint: 'The partner hangs on the first try, past the 1 s timeout.' },
  mailRejected: { label: 'Mail rejected', hint: 'The provider answers 422: surely not sent.' },
  mailUncertain: { label: 'Mail uncertain', hint: 'The provider takes the mail, but its answer is lost.' },
} as const satisfies Record<ChaosFlag, { label: string; hint: string }>;
