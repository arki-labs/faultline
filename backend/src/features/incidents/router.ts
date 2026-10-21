import { z } from 'zod';

import { isFailure } from '@arki/failure';
import { errorMap, orThrowRpc } from '@arki/failure/orpc';

import { AiGenerationFailed, AiProviderMissing } from '../../ai/failures';
import { probeProvider } from '../../ai/probe';
import { publicProcedure } from '../../core/orpc';
import { dispatchEvents, findDispatch } from '../dispatch/read';
import { DispatchNotFound } from '../dispatch/router';
import { draftIncidentTimeline, explainIncident } from './incident';

const aiErrors = errorMap(AiProviderMissing, AiGenerationFailed, DispatchNotFound);
const byDispatch = z.object({ dispatchId: z.string().min(1) });

export const incidentsRouter = {
  /** Is a model provider ready? The incident tools show a setup screen when not. Never fails. */
  provider: publicProcedure.handler(async () => {
    const result = await probeProvider();
    if (isFailure(result)) return { ready: false as const, ...result.data };
    return { ready: true as const, ...result };
  }),

  /** "Explain this incident": runs on the server, so the browser never calls a provider. */
  explain: publicProcedure
    .errors(aiErrors)
    .input(byDispatch)
    .handler(async ({ context, input, errors, signal }) => {
      const own = await findDispatch(context.db, input.dispatchId, context.visitorId);
      if (!own) return orThrowRpc(DispatchNotFound({ id: input.dispatchId }), errors);
      const events = await dispatchEvents(context.db, own.id);
      return orThrowRpc(await explainIncident(events, signal), errors);
    }),

  /** Draft a timeline from the journal; entries that cite unknown events are dropped. */
  draftTimeline: publicProcedure
    .errors(aiErrors)
    .input(byDispatch)
    .handler(async ({ context, input, errors, signal }) => {
      const own = await findDispatch(context.db, input.dispatchId, context.visitorId);
      if (!own) return orThrowRpc(DispatchNotFound({ id: input.dispatchId }), errors);
      const events = await dispatchEvents(context.db, own.id);
      return orThrowRpc(await draftIncidentTimeline(events, signal), errors);
    }),
};
