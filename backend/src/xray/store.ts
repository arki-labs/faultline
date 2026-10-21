import type { XrayEnvelope, XraySpan } from './types';
import { SYSTEM_VISITOR } from './types';

type Listener = (envelope: XrayEnvelope) => void;

type Bucket = {
  spans: XraySpan[];
  readonly listeners: Set<Listener>;
  /** Last publish or subscribe; idle buckets are the first to go. */
  lastActiveMs: number;
};

export type XrayStoreOptions = {
  /** Spans kept per visitor. */
  readonly capacity?: number;
  /** Visitors kept in memory; beyond it, the longest-idle visitor without a listener is evicted. */
  readonly maxVisitors?: number;
};

/**
 * In-memory, per-visitor ring buffer of finished spans plus live fan-out.
 *
 * A visitor sees their own spans and the `system` bucket (boot, background
 * work). Nothing is shared between visitors. Memory is bounded twice: per
 * visitor by `capacity`, and overall by `maxVisitors` (idle visitors are
 * evicted oldest first; a visitor with an open stream is never evicted).
 * Phase 2 moves this behind the sandbox abstraction; the interface stays.
 */
export class XrayStore {
  private readonly buckets = new Map<string, Bucket>();
  private readonly capacity: number;
  private readonly maxVisitors: number;

  constructor({ capacity = 600, maxVisitors = 200 }: XrayStoreOptions = {}) {
    this.capacity = capacity;
    this.maxVisitors = maxVisitors;
  }

  publish(span: XraySpan, visitorId: string): void {
    const bucket = this.bucket(visitorId);
    bucket.spans.push(span);
    if (bucket.spans.length > this.capacity) {
      bucket.spans = bucket.spans.slice(bucket.spans.length - this.capacity);
    }
    const envelope: XrayEnvelope = { type: 'span', span };
    for (const listener of bucket.listeners) listener(envelope);
    if (visitorId === SYSTEM_VISITOR) {
      for (const [id, other] of this.buckets) {
        if (id === SYSTEM_VISITOR) continue;
        for (const listener of other.listeners) listener(envelope);
      }
    }
  }

  /** Everything a visitor may see, oldest first. */
  snapshot(visitorId: string): XraySpan[] {
    const own = this.buckets.get(visitorId)?.spans ?? [];
    const system = visitorId === SYSTEM_VISITOR ? [] : (this.buckets.get(SYSTEM_VISITOR)?.spans ?? []);
    return [...system, ...own].sort((a, b) => a.startMs - b.startMs);
  }

  subscribe(visitorId: string, listener: Listener): () => void {
    const bucket = this.bucket(visitorId);
    bucket.listeners.add(listener);
    return () => {
      bucket.listeners.delete(listener);
      bucket.lastActiveMs = Date.now();
      if (bucket.listeners.size === 0 && bucket.spans.length === 0) this.buckets.delete(visitorId);
    };
  }

  /** Forget a visitor's spans (not the system bucket) and tell their listeners. */
  clear(visitorId: string): void {
    const bucket = this.buckets.get(visitorId);
    if (!bucket) return;
    bucket.spans = [];
    for (const listener of bucket.listeners) listener({ type: 'clear' });
  }

  /** Visitors currently held, for tests and the (Phase 4) architecture map. */
  get size(): number {
    return this.buckets.size;
  }

  private bucket(visitorId: string): Bucket {
    let bucket = this.buckets.get(visitorId);
    if (!bucket) {
      bucket = { spans: [], listeners: new Set(), lastActiveMs: Date.now() };
      this.buckets.set(visitorId, bucket);
      this.evictIdle(visitorId);
    }
    bucket.lastActiveMs = Date.now();
    return bucket;
  }

  private evictIdle(keep: string): void {
    while (this.buckets.size > this.maxVisitors) {
      let victim: string | undefined;
      let oldest = Number.POSITIVE_INFINITY;
      for (const [id, bucket] of this.buckets) {
        if (id === SYSTEM_VISITOR || id === keep || bucket.listeners.size > 0) continue;
        if (bucket.lastActiveMs < oldest) {
          oldest = bucket.lastActiveMs;
          victim = id;
        }
      }
      if (victim === undefined) return;
      this.buckets.delete(victim);
    }
  }
}

const STORE_KEY = Symbol.for('faultline.xray.store');
type StoreGlobal = typeof globalThis & { [STORE_KEY]?: XrayStore };

/**
 * One store per process, even when Vite re-evaluates this module in dev. The
 * tracer provider holds a reference to the store it was created with, so the
 * SSE route must resolve the same instance.
 */
export function getXrayStore(): XrayStore {
  const g = globalThis as StoreGlobal;
  const existing = g[STORE_KEY];
  if (existing) return existing;
  const store = new XrayStore();
  g[STORE_KEY] = store;
  return store;
}
