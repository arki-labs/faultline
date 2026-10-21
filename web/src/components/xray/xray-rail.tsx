import { useState } from 'react';

import { Button } from '@arki/ui/button';
import { cn } from '@arki/ui/cn';

import type { XrayTrace } from './client-store';
import { formatClock, formatMs } from '~/lib/format';
import { PackageChip, Waterfall } from './waterfall';
import { useXray } from './xray-provider';

/**
 * The X-ray rail: one receipt per trace, newest first. A receipt is a page
 * request or an API call with everything it caused underneath; boot traces
 * show the DOT lifecycle.
 */
/**
 * Which receipt is open. `follow` keeps the newest request expanded as it
 * arrives — the differentiator should never start hidden. Clicking a receipt
 * pins it (or closes it); "Latest" returns to following.
 */
type Selection =
  { readonly mode: 'follow' } | { readonly mode: 'pinned'; readonly traceId: string } | { readonly mode: 'none' };

export function XrayRail() {
  const xray = useXray();
  const [selection, setSelection] = useState<Selection>({ mode: 'follow' });
  const requests = xray.traces.filter(trace => trace.kind === 'request');
  const boots = xray.traces.filter(trace => trace.kind === 'boot');
  const expandedId =
    selection.mode === 'follow' ? requests[0]?.traceId : selection.mode === 'pinned' ? selection.traceId : undefined;
  const toggle = (traceId: string) => {
    setSelection(expandedId === traceId ? { mode: 'none' } : { mode: 'pinned', traceId });
  };

  return (
    <aside
      aria-label="X-ray"
      className="flex max-h-dvh flex-col border-t border-border bg-card lg:sticky lg:top-0 lg:border-t-0 lg:border-l"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className={cn('size-2 rounded-full', xray.connected ? 'bg-emerald-500' : 'bg-muted-foreground/40')}
          />
          <h2 className="text-sm font-medium">X-ray</h2>
          <span className="text-xs text-muted-foreground">{xray.connected ? 'live' : 'reconnecting…'}</span>
        </div>
        <div className="flex items-center gap-1">
          {selection.mode !== 'follow' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelection({ mode: 'follow' });
              }}
            >
              Latest
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void xray.clear();
            }}
            disabled={requests.length === 0}
          >
            Clear
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              xray.setOpen(false);
            }}
            aria-label="Close X-ray"
          >
            ✕
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        {requests.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            Navigate anywhere. Each request shows up here with the spans and SQL behind it.
          </p>
        ) : (
          <ol className="flex flex-col">
            {requests.map(trace => (
              <Receipt
                key={trace.traceId}
                trace={trace}
                expanded={expandedId === trace.traceId}
                onToggle={() => {
                  toggle(trace.traceId);
                }}
              />
            ))}
          </ol>
        )}

        {boots.length > 0 && (
          <section className="border-t border-border">
            <h3 className="px-4 pt-4 pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Boot</h3>
            <ol className="flex flex-col">
              {boots.map(trace => (
                <Receipt
                  key={trace.traceId}
                  trace={trace}
                  expanded={expandedId === trace.traceId}
                  onToggle={() => {
                    toggle(trace.traceId);
                  }}
                />
              ))}
            </ol>
          </section>
        )}
      </div>
    </aside>
  );
}

type ReceiptProps = { trace: XrayTrace; expanded: boolean; onToggle: () => void };

function Receipt({ trace, expanded, onToggle }: ReceiptProps) {
  const title = describe(trace);
  return (
    <li className="border-b border-border/70">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={cn(
          'flex w-full flex-col gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/60',
          expanded && 'bg-muted/40',
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                trace.status === 'error' ? 'bg-destructive' : 'bg-emerald-500',
              )}
            />
            <span className="truncate font-mono text-xs">{title}</span>
          </span>
          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
            {formatMs(trace.durationMs)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {trace.packages.map(pkg => (
            <PackageChip key={pkg} pkg={pkg} />
          ))}
          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
            {trace.spans.length} span{trace.spans.length === 1 ? '' : 's'}
            {trace.queryCount > 0 && ` · ${trace.queryCount} quer${trace.queryCount === 1 ? 'y' : 'ies'}`}
            {' · '}
            {formatClock(trace.startMs)}
          </span>
        </div>
      </button>
      {expanded && (
        <div className="border-t border-border/70 bg-background/60 px-3 py-3">
          <Waterfall trace={trace} />
        </div>
      )}
    </li>
  );
}

function describe(trace: XrayTrace): string {
  const { root } = trace;
  if (root.name.startsWith('dot.app.')) return `DOT ${root.attributes['dot.app.phase'] ?? root.name.slice(8)}`;
  const query = root.attributes['url.query'];
  return typeof query === 'string' && query.length > 0 ? `${root.name}?${query}` : root.name;
}
