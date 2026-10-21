import { randomUUID } from 'node:crypto';
import { z } from 'zod';

import { defineFailure, isFailure, orThrow } from '@arki/failure';
import { errorMap, orThrowRpc } from '@arki/failure/orpc';

import { publicProcedure } from '../../core/orpc';
import { chaosFlagSchema } from '../../protocol';
import { journal, markNotQueued, queueDispatch } from './journal';
import { dispatchEvents, findDispatch, listDispatches, partnerInbox, providerOutbox, recentEvents } from './read';

export const DispatchNotFound = defineFailure('dispatch.not_found', {
  status: 404,
  data: z.object({ id: z.string() }),
  message: 'No dispatch {id}',
});

export const sendInput = z.object({
  title: z.string().trim().min(1).max(120),
  recipient: z.email(),
  body: z.string().max(4000),
  chaos: z.array(chaosFlagSchema),
});

export const dispatchRouter = {
  /** Record the dispatch in the journal, then hand the job to the worker. */
  send: publicProcedure.input(sendInput).handler(async ({ context, input }) => {
    const id = `dsp_${randomUUID().replaceAll('-', '').slice(0, 20)}`;
    // A fresh id that already exists is a bug, not an outcome.
    orThrow(
      await journal.run(context.db, queueDispatch, { id, visitorId: context.visitorId, ...input }, { actor: 'web' }),
    );
    const job = await context.supervisor.enqueue({ dispatchId: id, ...input });
    if (isFailure(job)) {
      orThrow(await journal.run(context.db, markNotQueued, { id, reason: job.message }, { actor: 'web' }));
      return { id, queued: false as const, reason: job.message };
    }
    return { id, queued: true as const, jobId: job.jobId };
  }),

  /** Only the caller's dispatches. */
  list: publicProcedure.handler(({ context }) => listDispatches(context.db, context.visitorId)),

  /** One of the caller's dispatches and its whole journal history. Another visitor's is "not found". */
  get: publicProcedure
    .errors(errorMap(DispatchNotFound))
    .input(z.object({ id: z.string().min(1) }))
    .handler(async ({ context, input, errors }) => {
      const row = await findDispatch(context.db, input.id, context.visitorId);
      const found = row ?? DispatchNotFound({ id: input.id });
      const dispatch = orThrowRpc(found, errors);
      return { dispatch, events: await dispatchEvents(context.db, input.id) };
    }),

  /** The journal, as far as the caller may see it: their dispatches and the shared worker. */
  timeline: publicProcedure
    .input(z.object({ limit: z.int().min(1).max(500).default(120) }))
    .handler(({ context, input }) => recentEvents(context.db, context.visitorId, input.limit)),

  /** What the outside world received for the caller's dispatches. */
  outside: publicProcedure.handler(async ({ context }) => ({
    inbox: await partnerInbox(context.db, context.visitorId),
    mail: await providerOutbox(context.db, context.visitorId),
  })),

  /** Run the reconcile schedule now instead of waiting for its next tick. */
  reconcile: publicProcedure.handler(async ({ context }) => {
    await context.reconcileNow();
    return { ok: true as const };
  }),
};
