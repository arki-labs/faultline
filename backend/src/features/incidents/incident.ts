import { z } from 'zod';

import { isFailure } from '@arki/failure';

import type { TimelineEvent } from '../dispatch/read';
import { AiGenerationFailed } from '../../ai/failures';
import { generateStructured } from '../../ai/generate';
import { aiSettings } from '../../ai/settings';

/** What "Explain this incident" shows. Words only: the model never picks a recovery. */
export const incidentExplanation = z.object({
  summary: z.string().min(1).max(800),
  likelyCause: z.string().min(1).max(500),
  whatTheCodeDid: z.array(z.string().min(1).max(300)).min(1).max(8),
});
export type IncidentExplanation = z.infer<typeof incidentExplanation>;

/** A drafted timeline: each entry must cite a real journal event by its `seq`. */
export const draftedTimeline = z.object({
  entries: z
    .array(z.object({ seq: z.int(), title: z.string().min(1).max(120), detail: z.string().max(400) }))
    .min(1)
    .max(30),
});
export type DraftedTimeline = z.infer<typeof draftedTimeline>;

const SYSTEM = [
  'You explain delivery incidents in a document-dispatch service to an engineer.',
  'You get the journal events of one dispatch, oldest first. Each line is: #seq type actor data.',
  'Say only what the events show. Do not suggest a fix: the code has already decided what to retry.',
  'Answer with JSON only, in the requested shape.',
].join('\n');

export function eventLines(events: readonly TimelineEvent[]): string {
  return events.map(e => `#${e.seq} ${e.type} ${e.actor} ${JSON.stringify(e.data)}`).join('\n');
}

/** Frontend action: explain one dispatch's incident, from its journal. */
export function explainIncident(events: readonly TimelineEvent[], signal?: AbortSignal) {
  return generateStructured({
    step: 'incident.explain',
    system: SYSTEM,
    prompt: `Explain what happened to this dispatch.\n\n${eventLines(events)}`,
    schema: incidentExplanation,
    ...(signal ? { signal } : {}),
  });
}

// #region draft-timeline
/**
 * Backend step: draft a readable timeline from the journal. The schema checks
 * the shape; this code checks the facts. An entry that cites a `seq` the
 * journal does not have is dropped, and a draft with no real entry left is a
 * returned `AiGenerationFailed`, never shown.
 */
export async function draftIncidentTimeline(events: readonly TimelineEvent[], signal?: AbortSignal) {
  const draft = await generateStructured({
    step: 'incident.timeline',
    system: SYSTEM,
    prompt: `Draft a short timeline of this dispatch, one entry per important event. Cite each event by its seq.\n\n${eventLines(events)}`,
    schema: draftedTimeline,
    ...(signal ? { signal } : {}),
  });
  if (isFailure(draft)) return draft;
  const known = new Set(events.map(e => e.seq));
  const entries = draft.entries.filter(entry => known.has(entry.seq));
  if (entries.length === 0) {
    return AiGenerationFailed({ ...aiSettings(), reason: 'the draft cited no event from the journal' });
  }
  return { entries };
}
// #endregion draft-timeline
