/**
 * Faults the chaos panel can arm for the next document. They are copied into
 * the job input, so a recovered job replays the same faults. Every fault is
 * injected by demo code (the worker or the fake endpoints), never by a package.
 *
 * No imports: the browser bundle reads this list for the checkboxes.
 */
export const CHAOS_FLAGS = [
  'slowJob',
  'duplicateWebhook',
  'partnerBusy',
  'partnerRefuses',
  'workerThrows',
  'webhookTimeout',
  'mailRejected',
  'mailUncertain',
] as const;
export type ChaosFlag = (typeof CHAOS_FLAGS)[number];
