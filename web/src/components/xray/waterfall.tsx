import { useState } from 'react';

import { cn } from '@arki/ui/cn';
import type { XrayEvent, XraySpan } from '@faultline/backend/xray/types';

import type { XrayTrace } from './client-store';
import { formatMs } from '~/lib/format';

type Row = { span: XraySpan; depth: number };

/** Depth-first order so children sit under their parent. */
function toRows(trace: XrayTrace): Row[] {
  const children = new Map<string | undefined, XraySpan[]>();
  for (const span of trace.spans) {
    const list = children.get(span.parentSpanId) ?? [];
    list.push(span);
    children.set(span.parentSpanId, list);
  }
  const known = new Set(trace.spans.map(span => span.spanId));
  const rows: Row[] = [];
  const visit = (span: XraySpan, depth: number) => {
    rows.push({ span, depth });
    for (const child of children.get(span.spanId) ?? []) visit(child, depth + 1);
  };
  // Roots: no parent, or a parent we never received (e.g. a client-side span).
  for (const span of trace.spans) {
    if (span.parentSpanId === undefined || !known.has(span.parentSpanId)) visit(span, 0);
  }
  return rows;
}

const PACKAGE_TONES: Record<string, string> = {
  '@arki/dot': 'bg-primary',
  '@arki/db': 'bg-emerald-600',
  '@arki/ai': 'bg-amber-500',
  '@orpc/server': 'bg-sky-600',
  '@tanstack/react-start': 'bg-stone-500',
};

const toneFor = (pkg: string) =>
  PACKAGE_TONES[pkg] ?? (pkg.startsWith('@arki/') ? 'bg-primary/70' : 'bg-muted-foreground/60');

export function Waterfall({ trace }: { trace: XrayTrace }) {
  const rows = toRows(trace);
  const total = Math.max(trace.durationMs, 1);

  return (
    <ol className="flex flex-col gap-px font-mono text-[11px]">
      {rows.map(({ span, depth }) => {
        const left = ((span.startMs - trace.startMs) / total) * 100;
        const width = Math.max((span.durationMs / total) * 100, 0.6);
        return (
          <li key={span.spanId} className="flex flex-col">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_52px] items-center gap-2 py-1">
              <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: depth * 12 }}>
                <span className={cn('size-1.5 shrink-0 rounded-full', toneFor(span.pkg))} aria-hidden />
                <span className="truncate" title={span.name}>
                  {span.name}
                </span>
                <PackageChip pkg={span.pkg} version={span.pkgVersion} />
              </div>
              <div className="relative h-3 rounded-sm xray-grid">
                <span
                  className={cn(
                    'absolute inset-y-0 rounded-sm',
                    toneFor(span.pkg),
                    span.status === 'error' && 'bg-destructive',
                  )}
                  style={{ left: `${left}%`, width: `${width}%` }}
                />
              </div>
              <span className="text-right text-muted-foreground tabular-nums">{formatMs(span.durationMs)}</span>
            </div>
            {span.events.length > 0 && (
              <ul className="mb-1 flex flex-col gap-1" style={{ paddingLeft: depth * 12 + 14 }}>
                {span.events.map((event, index) => (
                  <EventRow key={`${span.spanId}-${index}`} event={event} />
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function EventRow({ event }: { event: XrayEvent }) {
  const [expanded, setExpanded] = useState(false);
  const statement = event.attributes['db.statement'];
  if (event.name === 'db.query' && typeof statement === 'string') {
    return (
      <li>
        <button
          type="button"
          onClick={() => {
            setExpanded(value => !value);
          }}
          className="flex w-full items-center gap-1.5 rounded-sm px-1 py-0.5 text-left hover:bg-muted"
          aria-expanded={expanded}
        >
          <span className="size-1.5 shrink-0 rounded-full bg-emerald-600" aria-hidden />
          <span className="truncate text-muted-foreground">{expanded ? statement : summarizeSql(statement)}</span>
          <PackageChip pkg={event.pkg} />
        </button>
        {expanded && (
          <pre className="mt-1 ml-3 overflow-x-auto rounded-md bg-muted p-2 whitespace-pre-wrap text-muted-foreground">
            {statement}
            {typeof event.attributes['db.params.count'] === 'number' && event.attributes['db.params.count'] > 0 && (
              <span className="block pt-1 text-[10px] opacity-70">
                {event.attributes['db.params.count']} bound parameter(s), values withheld
              </span>
            )}
          </pre>
        )}
      </li>
    );
  }
  if (event.name === 'ai.call') return <AiCallRow event={event} />;
  return (
    <li className="flex items-center gap-1.5 px-1 py-0.5 text-muted-foreground">
      <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden />
      <span className="truncate">{event.name}</span>
      <PackageChip pkg={event.pkg} />
    </li>
  );
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });

/** One model call: provider, model, token counts and cost (0 for a local model). */
function AiCallRow({ event }: { event: XrayEvent }) {
  const { attributes } = event;
  const cost = attributes['ai.cost.usd'];
  return (
    <li className="flex flex-wrap items-center gap-1.5 px-1 py-0.5 text-muted-foreground" data-xray-event="ai.call">
      <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
      <span className="text-foreground">
        ai.call {String(attributes['gen_ai.system'])}/{String(attributes['gen_ai.request.model'])}
      </span>
      <span>
        {String(attributes['ai.usage.input'])} in · {String(attributes['ai.usage.output'])} out tokens
      </span>
      <span>
        {typeof cost === 'number' ? usd.format(cost) : '?'}
        {attributes['ai.cost.basis'] === 'local' ? ' (local)' : ''}
      </span>
      <PackageChip pkg={event.pkg} />
    </li>
  );
}

function summarizeSql(statement: string): string {
  const compact = statement.replaceAll(/\s+/g, ' ').trim();
  const match =
    /^(select|insert into|update|delete from|create|alter|drop|begin|commit)\s+(?:.*?\bfrom\s+)?("?[\w.]+"?(?:\."?\w+"?)?)/i.exec(
      compact,
    );
  if (!match) return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
  return `${match[1]?.toUpperCase() ?? ''} ${match[2] ?? ''}`;
}

export function PackageChip({
  pkg,
  version,
  className,
}: {
  pkg: string;
  version?: string | undefined;
  className?: string | undefined;
}) {
  const arki = pkg.startsWith('@arki/');
  return (
    <span
      className={cn(
        'shrink-0 rounded-sm border px-1 py-px text-[10px] leading-none',
        arki ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border text-muted-foreground',
        className,
      )}
      title={version ? `${pkg}@${version}` : pkg}
    >
      {pkg.replace(/^@arki\//, 'arki/')}
      {version && <span className="opacity-60">@{version}</span>}
    </span>
  );
}
