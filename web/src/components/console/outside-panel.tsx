import { useMutation, useQuery } from '@tanstack/react-query';

import { Button } from '@arki/ui/button';

import { orpc } from '~/lib/orpc/client';
import { Panel } from './timeline';

/** What the outside world got: the partner's inbox and the mail provider's outbox. */
export function OutsidePanel() {
  const outside = useQuery(orpc.dispatch.outside.queryOptions({ refetchInterval: 1000 }));
  const reconcile = useMutation(orpc.dispatch.reconcile.mutationOptions());
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel id="inbox-title" title="Partner inbox">
        <ul aria-label="Partner inbox" className="flex flex-col gap-1 text-sm">
          {(outside.data?.inbox ?? []).map(row => (
            <li key={row.id} className="font-mono text-xs">
              {row.id} · {row.title}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel id="outbox-title" title="Mail provider outbox">
        <ul aria-label="Mail provider outbox" className="flex flex-col gap-1 text-sm">
          {(outside.data?.mail ?? []).map(row => (
            <li key={row.id} className="font-mono text-xs">
              {row.id} · {row.subject}
            </li>
          ))}
        </ul>
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={reconcile.isPending}
            onClick={() => {
              reconcile.mutate({});
            }}
          >
            Reconcile uncertain mail now
          </Button>
        </div>
      </Panel>
    </div>
  );
}
