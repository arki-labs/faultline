import { z } from 'zod';

import { defineFailure } from '@arki/failure';

export const ChaosDisabled = defineFailure('chaos.disabled', {
  status: 403,
  message: 'Worker controls are off on this deployment: one worker serves every visitor.',
  remediation: 'Run the demo on your laptop (`bun dev`), or set FAULTLINE_CHAOS=true.',
});

export const ChaosRateLimited = defineFailure('chaos.rate_limited', {
  status: 429,
  data: z.object({ retryInMs: z.int() }),
  message: 'One worker control per visitor every few seconds. Try again in {retryInMs} ms.',
});

export type ChaosGateOptions = {
  readonly enabled: boolean;
  /** Per visitor: at most one control in this window. */
  readonly windowMs: number;
  /** Visitors remembered; the oldest are forgotten first. */
  readonly maxVisitors?: number;
  readonly now?: () => number;
};

/**
 * Who may kill, stop or start the shared worker. Off: nobody (a public
 * deployment). On: every visitor, at most once per `windowMs`.
 */
export function createChaosGate({ enabled, windowMs, maxVisitors = 10_000, now = Date.now }: ChaosGateOptions) {
  const last = new Map<string, number>();
  return {
    enabled,
    check(visitorId: string) {
      if (!enabled) return ChaosDisabled();
      const at = now();
      const previous = last.get(visitorId);
      if (previous !== undefined && at - previous < windowMs) {
        return ChaosRateLimited({ retryInMs: windowMs - (at - previous) });
      }
      last.delete(visitorId);
      last.set(visitorId, at);
      if (last.size > maxVisitors) {
        const oldest = last.keys().next();
        if (!oldest.done) last.delete(oldest.value);
      }
      return { allowed: true as const };
    },
  };
}

export type ChaosGate = ReturnType<typeof createChaosGate>;
