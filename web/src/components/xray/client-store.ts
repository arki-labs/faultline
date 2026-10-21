import type { XrayEnvelope, XraySpan } from '@faultline/backend/xray/types';

export type XrayTrace = {
  readonly traceId: string;
  /** The span without a parent, or the earliest one if the root is still open. */
  readonly root: XraySpan;
  /** All spans, parents before children, earliest first. */
  readonly spans: readonly XraySpan[];
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMs: number;
  readonly status: XraySpan['status'];
  /** Distinct packages, `@arki/*` first. */
  readonly packages: readonly string[];
  readonly kind: 'boot' | 'request';
  readonly queryCount: number;
};

export type XraySnapshot = {
  readonly traces: readonly XrayTrace[];
  readonly connected: boolean;
};

const MAX_TRACES = 80;
const EMPTY: XraySnapshot = { traces: [], connected: false };

function buildTrace(traceId: string, spans: readonly XraySpan[]): XrayTrace {
  const ordered = [...spans].sort((a, b) => a.startMs - b.startMs);
  const root = ordered.find(span => span.parentSpanId === undefined) ?? ordered[0];
  if (!root) throw new Error('A trace needs at least one span');
  const startMs = ordered[0]?.startMs ?? root.startMs;
  const endMs = Math.max(...ordered.map(span => span.endMs));
  const packages = [...new Set(ordered.flatMap(span => [span.pkg, ...span.events.map(event => event.pkg)]))].sort(
    (a, b) => Number(b.startsWith('@arki/')) - Number(a.startsWith('@arki/')) || a.localeCompare(b),
  );
  return {
    traceId,
    root,
    spans: ordered,
    startMs,
    endMs,
    durationMs: Math.max(0, endMs - startMs),
    status: ordered.some(span => span.status === 'error') ? 'error' : root.status,
    packages,
    kind: root.name.startsWith('dot.') ? 'boot' : 'request',
    queryCount: ordered.reduce((n, span) => n + span.events.filter(event => event.name === 'db.query').length, 0),
  };
}

/**
 * Browser-side mirror of the visitor's spans, grouped into traces. Built for
 * `useSyncExternalStore`: the snapshot object only changes when data does.
 */
export class XrayClientStore {
  private spansByTrace = new Map<string, Map<string, XraySpan>>();
  /** Built once per changed trace, not once per event for every trace. */
  private tracesById = new Map<string, XrayTrace>();
  private snapshot: XraySnapshot = EMPTY;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): XraySnapshot => this.snapshot;
  readonly getServerSnapshot = (): XraySnapshot => EMPTY;

  apply(envelope: XrayEnvelope): void {
    switch (envelope.type) {
      case 'snapshot':
        this.reset();
        for (const span of envelope.spans) this.add(span);
        break;
      case 'span':
        this.add(envelope.span);
        break;
      case 'clear':
        this.reset();
        break;
    }
    this.rebuild({ connected: true });
  }

  setConnected(connected: boolean): void {
    if (connected === this.snapshot.connected) return;
    this.rebuild({ connected });
  }

  private reset(): void {
    this.spansByTrace = new Map();
    this.tracesById = new Map();
  }

  private add(span: XraySpan): void {
    let spans = this.spansByTrace.get(span.traceId);
    if (!spans) {
      spans = new Map();
      this.spansByTrace.set(span.traceId, spans);
    }
    spans.set(span.spanId, span);
    this.tracesById.set(span.traceId, buildTrace(span.traceId, [...spans.values()]));
    this.evictOldest();
  }

  /** Keep at most `MAX_TRACES`, dropping the earliest-started ones — data and all. */
  private evictOldest(): void {
    while (this.tracesById.size > MAX_TRACES) {
      let victim: string | undefined;
      let earliest = Number.POSITIVE_INFINITY;
      for (const trace of this.tracesById.values()) {
        if (trace.startMs < earliest) {
          earliest = trace.startMs;
          victim = trace.traceId;
        }
      }
      if (victim === undefined) return;
      this.tracesById.delete(victim);
      this.spansByTrace.delete(victim);
    }
  }

  private rebuild(patch: Partial<XraySnapshot>): void {
    const traces = [...this.tracesById.values()].sort((a, b) => b.startMs - a.startMs);
    this.snapshot = { ...this.snapshot, ...patch, traces };
    for (const listener of this.listeners) listener();
  }
}
