import { createFileRoute } from '@tanstack/react-router';

import { DispatchList } from '~/components/console/dispatch-list';
import { DoctorPanel } from '~/components/console/doctor-panel';
import { OutsidePanel } from '~/components/console/outside-panel';
import { SendForm } from '~/components/console/send-form';
import { BackoffTimeline, JournalTimeline } from '~/components/console/timeline';
import { WorkerPanel } from '~/components/console/worker-panel';
import { site } from '~/config';

export const Route = createFileRoute('/')({ component: ConsolePage });

/** The console: send, break, watch. */
function ConsolePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{site.name}</h1>
        <p className="text-muted-foreground">{site.tagline}</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <SendForm />
        <WorkerPanel />
      </div>
      <DispatchList />
      <div className="grid gap-6 lg:grid-cols-2">
        <JournalTimeline />
        <BackoffTimeline />
      </div>
      <OutsidePanel />
      <DoctorPanel />
    </div>
  );
}
