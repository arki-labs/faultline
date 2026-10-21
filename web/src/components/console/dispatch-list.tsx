import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { Badge } from '@arki/ui/badge';

import { orpc } from '~/lib/orpc/client';

/** Your dispatches, newest first. Each row links to its incident page. */
export function DispatchList() {
  const list = useQuery(orpc.dispatch.list.queryOptions({ refetchInterval: 1000 }));
  const rows = list.data ?? [];
  return (
    <section aria-labelledby="dispatches-title" className="flex flex-col gap-3">
      <h2 id="dispatches-title" className="text-lg font-semibold">
        Dispatches
      </h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-3 py-2">Document</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Mail</th>
                <th className="px-3 py-2">Webhook</th>
                <th className="px-3 py-2">Attempts</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id} className="border-t border-border" data-dispatch={row.id}>
                  <td className="px-3 py-2">
                    <Link
                      to="/dispatches/$id"
                      params={{ id: row.id }}
                      className="font-medium underline-offset-2 hover:underline"
                    >
                      {row.title}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{row.id}</span>
                  </td>
                  <td className="px-3 py-2" data-field="status">
                    <Badge variant={row.status === 'delivered' ? 'default' : 'secondary'}>{row.status}</Badge>
                  </td>
                  <td className="px-3 py-2" data-field="mail">
                    {row.mailStatus}
                  </td>
                  <td className="px-3 py-2" data-field="webhook">
                    {row.webhookStatus}
                  </td>
                  <td className="px-3 py-2 font-mono" data-field="attempts">
                    {row.attempts}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
