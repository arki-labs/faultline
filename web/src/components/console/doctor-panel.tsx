import { useQuery } from '@tanstack/react-query';

import { orpc } from '~/lib/orpc/client';
import { Panel } from './timeline';

/** Live `dot doctor --json` for both processes: each app's `app.diagnostics`. */
export function DoctorPanel() {
  const doctor = useQuery(orpc.workers.doctor.queryOptions({ refetchInterval: 3000 }));
  const web = doctor.data?.web;
  return (
    <Panel id="doctor-title" title="dot doctor (live)">
      <p className="text-sm">
        Web app:{' '}
        <span className="font-mono" data-testid="doctor-web-state">
          {web?.app.state ?? '…'}
        </span>
        , {web?.issues.length ?? 0} issue(s). Worker:{' '}
        <span className="font-mono" data-testid="doctor-worker">
          {doctor.data?.worker ? 'answering' : 'not running'}
        </span>
        .
      </p>
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">Full JSON</summary>
        <pre className="max-h-96 overflow-auto rounded bg-muted p-3 text-xs">
          {JSON.stringify(doctor.data, null, 2)}
        </pre>
      </details>
    </Panel>
  );
}
