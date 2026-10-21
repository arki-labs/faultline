/**
 * Wire types shared by the backend span pipeline and the web X-ray rail.
 * Everything here is JSON-safe and already redacted.
 */

export type XrayAttributeValue = string | number | boolean;
export type XrayAttributes = Readonly<Record<string, XrayAttributeValue>>;

export type XrayEvent = {
  readonly name: string;
  /** Epoch milliseconds. */
  readonly timeMs: number;
  readonly attributes: XrayAttributes;
  /** Package the event is attributed to, e.g. `@arki/db` for `db.query`. */
  readonly pkg: string;
};

export type XraySpanStatus = 'ok' | 'error' | 'unset';

export type XraySpan = {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: 'server' | 'client' | 'internal' | 'producer' | 'consumer';
  /** Epoch milliseconds. */
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMs: number;
  readonly status: XraySpanStatus;
  readonly statusMessage?: string;
  /** Package the span is attributed to, e.g. `@arki/dot`. */
  readonly pkg: string;
  readonly pkgVersion?: string;
  /** OTel instrumentation scope name. */
  readonly scope: string;
  readonly attributes: XrayAttributes;
  readonly events: readonly XrayEvent[];
};

/** Visitor bucket for spans that no request owns (boot, background work). */
export const SYSTEM_VISITOR = 'system';

export type XrayEnvelope =
  | { readonly type: 'snapshot'; readonly spans: readonly XraySpan[] }
  | { readonly type: 'span'; readonly span: XraySpan }
  | { readonly type: 'clear' };
