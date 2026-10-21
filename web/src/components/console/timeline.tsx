import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';

import { orpc } from '~/lib/orpc/client';

type TimelineEvent = {
  readonly seq: number;
  readonly kind: string;
  readonly entityId: string;
  readonly type: string;
  readonly actor: string;
  readonly data: Record<string, unknown>;
  readonly recordedAt: string;
};

/** The event types the backoff timeline follows: attempts, claims and retries. */
const BACKOFF_TYPES = new Set([
  'AttemptStarted',
  'ClaimExpired',
  'RetryScheduled',
  'RetriesExhausted',
  'AttemptFinished',
]);

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour12: false });

/** One event as a line of text: the facts the journal holds, no interpretation. */
export function describeEvent(event: TimelineEvent): string {
  const d = event.data;
  const text = (key: string) => {
    const value = d[key];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  };
  switch (event.type) {
    case 'AttemptStarted':
      return `attempt ${text('attempt')} claimed by pid ${text('pid')}`;
    case 'ClaimExpired':
      return `attempt ${text('attempt')}'s claim expired: its worker died`;
    case 'RetryScheduled':
      return `retry ${text('retry')} in ${text('delayMs')} ms (${text('reasonKind')}: ${text('reason')})`;
    case 'RetriesExhausted':
      return `gave up (${text('reasonKind')}: ${text('reason')})`;
    case 'AttemptFinished':
      return `attempt ${text('attempt')} finished: ${text('outcome')}${text('code') ? ` (${text('code')})` : ''}`;
    case 'WebhookDelivered':
      return `webhook copy ${text('copy')} ${d.replayed === true ? 'answered from the receipt: processed once' : 'processed'}`;
    default:
      return Object.keys(d).length === 0 ? '' : JSON.stringify(d);
  }
}

function Panel({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-4">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function EventList({ events, label }: { events: readonly TimelineEvent[]; label: string }) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">No events yet.</p>;
  return (
    <ol aria-label={label} className="flex max-h-96 flex-col gap-1 overflow-y-auto font-mono text-xs">
      {events.map(event => (
        <li key={event.seq} data-journal-type={event.type} className="flex gap-2 border-b border-border/50 py-1">
          <span className="text-muted-foreground">#{event.seq}</span>
          <span className="text-muted-foreground">{time(event.recordedAt)}</span>
          <span className="font-semibold">{event.type}</span>
          <span className="text-muted-foreground">{event.actor}</span>
          <span className="min-w-0 break-words">{describeEvent(event)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Every journal event you may see, newest first: the `@arki/journal` log, read as it is. */
export function JournalTimeline() {
  const timeline = useQuery(orpc.dispatch.timeline.queryOptions({ input: { limit: 120 }, refetchInterval: 1000 }));
  return (
    <Panel id="journal-title" title="Journal timeline">
      <EventList events={timeline.data ?? []} label="Journal events" />
    </Panel>
  );
}

/** Attempts, claims and `@arki/resilience` retries, oldest first per dispatch. */
export function BackoffTimeline() {
  const timeline = useQuery(orpc.dispatch.timeline.queryOptions({ input: { limit: 120 }, refetchInterval: 1000 }));
  const events = (timeline.data ?? []).filter(event => BACKOFF_TYPES.has(event.type)).toReversed();
  return (
    <Panel id="backoff-title" title="Backoff timeline">
      <EventList events={events} label="Backoff events" />
    </Panel>
  );
}

export { Panel };
