import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Badge } from '@arki/ui/badge';
import { Button } from '@arki/ui/button';

import { orpc } from '~/lib/orpc/client';

/** The worker child process: its state, and the three ways to end or begin it. */
export function WorkerPanel() {
  const queryClient = useQueryClient();
  const status = useQuery(orpc.workers.status.queryOptions({ refetchInterval: 1000 }));
  const done = (verb: string) => ({
    onSuccess: () => {
      toast.success(verb);
      void queryClient.invalidateQueries();
    },
    onError: (error: Error) => {
      toast.error(error.message);
    },
  });
  const kill = useMutation(orpc.workers.kill.mutationOptions(done('Worker killed (SIGKILL)')));
  const stop = useMutation(orpc.workers.stop.mutationOptions(done('Worker drained and stopped (SIGTERM)')));
  const start = useMutation(orpc.workers.start.mutationOptions(done('Worker started')));
  const controls = status.data?.controls ?? true;
  const busy = !controls || kill.isPending || stop.isPending || start.isPending;
  const state = status.data?.state ?? 'unknown';

  return (
    <section aria-labelledby="worker-title" className="flex flex-col gap-4 rounded-lg border border-border p-5">
      <div className="flex items-center justify-between">
        <h2 id="worker-title" className="text-lg font-semibold">
          Worker
        </h2>
        <Badge variant={state === 'running' ? 'default' : 'secondary'} data-testid="worker-state">
          {state}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">
        A separate process on the <code>@arki/queue</code> runtime-local lane. pid{' '}
        <span className="font-mono" data-testid="worker-pid">
          {status.data?.pid ?? '—'}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() => {
            kill.mutate({});
          }}
        >
          Kill worker
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            stop.mutate({});
          }}
        >
          {stop.isPending ? 'Draining…' : 'Stop worker'}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            start.mutate({});
          }}
        >
          {start.isPending ? 'Starting…' : 'Start worker'}
        </Button>
      </div>
      {!controls && (
        <p className="text-sm" role="note">
          Worker controls are off on this public deployment: one worker serves every visitor. Run it on your laptop to
          kill and stop it.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Kill is SIGKILL: the job&apos;s claim stays behind until it expires (6 s), then the next worker runs it again.
        Stop is SIGTERM: the worker finishes the job in flight, then exits.
      </p>
    </section>
  );
}
