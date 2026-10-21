import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';

import { Alert, AlertDescription, AlertTitle } from '@arki/ui/alert';
import { Badge } from '@arki/ui/badge';
import { Button } from '@arki/ui/button';

import { describeEvent } from '~/components/console/timeline';
import { ProviderSetup } from '~/components/incidents/provider-setup';
import { reviveAiFailure } from '~/lib/ai-failures';
import { orpc } from '~/lib/orpc/client';

export const Route = createFileRoute('/dispatches/$id')({ component: DispatchPage });

/** One dispatch: its journal, and the AI incident tools on top of it. */
function DispatchPage() {
  const { id } = Route.useParams();
  const detail = useQuery(orpc.dispatch.get.queryOptions({ input: { id }, refetchInterval: 1000 }));
  if (detail.isPending) return <p className="px-6 py-8 text-muted-foreground">Loading…</p>;
  if (detail.isError) return <p className="px-6 py-8">No such dispatch.</p>;
  const { dispatch, events } = detail.data;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-8">
      <Link to="/" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
        ← Console
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">{dispatch.title}</h1>
        <p className="font-mono text-xs text-muted-foreground">{dispatch.id}</p>
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge data-testid="dispatch-status">{dispatch.status}</Badge>
          <Badge variant="secondary">mail: {dispatch.mailStatus}</Badge>
          <Badge variant="secondary">webhook: {dispatch.webhookStatus}</Badge>
          <Badge variant="outline">attempts: {dispatch.attempts}</Badge>
        </div>
      </header>
      <section aria-labelledby="events-title" className="flex flex-col gap-2">
        <h2 id="events-title" className="text-lg font-semibold">
          Journal
        </h2>
        <ol aria-label="Dispatch events" className="flex flex-col gap-1 font-mono text-xs">
          {events.map(event => (
            <li key={event.seq} data-journal-type={event.type} className="flex gap-2 border-b border-border/50 py-1">
              <span className="text-muted-foreground">#{event.seq}</span>
              <span className="font-semibold">{event.type}</span>
              <span className="text-muted-foreground">{event.actor}</span>
              <span className="min-w-0 break-words">{describeEvent(event)}</span>
            </li>
          ))}
        </ol>
      </section>
      <IncidentTools dispatchId={dispatch.id} />
    </div>
  );
}

/** "Explain this incident" and "Draft a timeline": both run on the server through `@arki/ai`. */
function IncidentTools({ dispatchId }: { dispatchId: string }) {
  const provider = useQuery(orpc.incidents.provider.queryOptions());
  const explain = useMutation(orpc.incidents.explain.mutationOptions());
  const draft = useMutation(orpc.incidents.draftTimeline.mutationOptions());
  const failure = reviveAiFailure(explain.error ?? draft.error);

  if (provider.data && !provider.data.ready) {
    return (
      <ProviderSetup
        provider={provider.data.provider}
        model={provider.data.model}
        problem={provider.data.problem}
        checking={provider.isFetching}
        onCheckAgain={() => void provider.refetch()}
      />
    );
  }
  return (
    <section aria-labelledby="incident-title" className="flex flex-col gap-4 rounded-lg border border-border p-5">
      <h2 id="incident-title" className="text-lg font-semibold">
        Incident
      </h2>
      <p className="text-sm text-muted-foreground">
        The model reads this dispatch&apos;s journal and describes it. It never picks a recovery: the code already did.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={explain.isPending}
          onClick={() => {
            explain.mutate({ dispatchId });
          }}
        >
          {explain.isPending ? 'Explaining…' : 'Explain this incident'}
        </Button>
        <Button
          variant="outline"
          disabled={draft.isPending}
          onClick={() => {
            draft.mutate({ dispatchId });
          }}
        >
          {draft.isPending ? 'Drafting…' : 'Draft a timeline'}
        </Button>
      </div>
      {failure && (
        <Alert>
          <AlertTitle>The model did not help this time</AlertTitle>
          <AlertDescription>{failure.message}</AlertDescription>
        </Alert>
      )}
      {explain.data && (
        <article aria-label="Explanation" className="flex flex-col gap-2 text-sm">
          <p>{explain.data.summary}</p>
          <p>
            <span className="font-medium">Likely cause:</span> {explain.data.likelyCause}
          </p>
          <ul className="list-disc pl-5">
            {explain.data.whatTheCodeDid.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </article>
      )}
      {draft.data && (
        <ol aria-label="Drafted timeline" className="flex flex-col gap-1 text-sm">
          {draft.data.entries.map(entry => (
            <li key={entry.seq}>
              <span className="font-mono text-xs text-muted-foreground">#{entry.seq}</span>{' '}
              <span className="font-medium">{entry.title}</span> — {entry.detail}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
