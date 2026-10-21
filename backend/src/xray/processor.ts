import type { Context } from '@opentelemetry/api';
import type { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace-base';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';

import type { XrayStore } from './store';
import type { XrayAttributes, XrayAttributeValue, XrayEvent, XraySpan } from './types';
import { attributePackage, packageVersion } from './packages';
import { getVisitor } from './visitor';

const VISITOR_ATTRIBUTE = 'xray.visitor';

/** Attribute keys (and query parameter names) whose values never reach the browser. */
const SENSITIVE = /(password|secret|token|authorization|cookie|api[-_.]?key|credential|session)/i;
/** Attributes that hold a URL or a query string; their parameters are redacted one by one. */
const QUERY_KEYS = new Set(['url.query', 'url.full', 'http.url', 'http.target']);
const MAX_STRING = 2000;

const KIND_NAMES = {
  [SpanKind.SERVER]: 'server',
  [SpanKind.CLIENT]: 'client',
  [SpanKind.INTERNAL]: 'internal',
  [SpanKind.PRODUCER]: 'producer',
  [SpanKind.CONSUMER]: 'consumer',
} as const satisfies Record<SpanKind, XraySpan['kind']>;

function hrToMs(hr: readonly [number, number]): number {
  return hr[0] * 1e3 + hr[1] / 1e6;
}

function clip(value: string): string {
  return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
}

/** Replace the value of every sensitive-looking parameter in a query string or URL. */
export function redactQuery(value: string): string {
  const mark = value.indexOf('?');
  const head = mark === -1 ? '' : value.slice(0, mark + 1);
  const query = mark === -1 ? value : value.slice(mark + 1);
  if (query === '') return value;
  const params = new URLSearchParams(query);
  for (const key of [...params.keys()]) if (SENSITIVE.test(key)) params.set(key, '[redacted]');
  return `${head}${params.toString()}`;
}

function sanitize(attributes: Readonly<Record<string, unknown>>): XrayAttributes {
  const out: Record<string, XrayAttributeValue> = {};
  for (const [key, raw] of Object.entries(attributes)) {
    if (key === VISITOR_ATTRIBUTE || SENSITIVE.test(key)) continue;
    if (typeof raw === 'string') out[key] = clip(QUERY_KEYS.has(key) ? redactQuery(raw) : raw);
    else if (typeof raw === 'number' || typeof raw === 'boolean') out[key] = raw;
    else if (Array.isArray(raw)) out[key] = clip(raw.map(String).join(', '));
  }
  return out;
}

export type XrayProcessorOptions = {
  /**
   * Send raw error messages and stack traces to the browser. Development only:
   * elsewhere they can leak paths, SQL and internals to any visitor.
   */
  readonly exposeErrors: boolean;
};

// #region hide-errors
/**
 * Outside development, an exception event keeps its type and loses its
 * message and stack, and an error status shows the failure code the app set
 * (`failure.code`), or `unexpected_error`, instead of the raw message.
 */
function hideErrorDetails(event: { name: string; attributes: XrayAttributes }): XrayAttributes {
  if (event.name !== 'exception') return event.attributes;
  const { 'exception.stacktrace': _stack, 'exception.message': _message, ...rest } = event.attributes;
  const type = rest['exception.type'];
  return { ...rest, 'exception.message': typeof type === 'string' ? type : 'Error' };
}

function statusMessageFor(span: ReadableSpan, attributes: XrayAttributes, exposeErrors: boolean): string | undefined {
  if (!span.status.message) return undefined;
  if (exposeErrors) return clip(span.status.message);
  const code = attributes['failure.code'];
  return typeof code === 'string' ? code : 'unexpected_error';
}
// #endregion hide-errors

export function toXraySpan(span: ReadableSpan, { exposeErrors }: XrayProcessorOptions): XraySpan {
  const ctx = span.spanContext();
  const attributes = sanitize(span.attributes);
  const scope = span.instrumentationScope.name;
  const pkg = attributePackage(attributes, scope, span.name);
  const version = packageVersion(pkg);
  const startMs = hrToMs(span.startTime);
  const endMs = hrToMs(span.endTime);

  const events: XrayEvent[] = span.events.map(event => {
    const sanitized = sanitize(event.attributes ?? {});
    const eventAttributes = exposeErrors ? sanitized : hideErrorDetails({ name: event.name, attributes: sanitized });
    return {
      name: event.name,
      timeMs: hrToMs(event.time),
      attributes: eventAttributes,
      pkg: attributePackage(eventAttributes, scope, event.name),
    };
  });

  const statusMessage = statusMessageFor(span, attributes, exposeErrors);
  const status: XraySpan['status'] =
    span.status.code === SpanStatusCode.ERROR ? 'error' : span.status.code === SpanStatusCode.OK ? 'ok' : 'unset';

  return {
    traceId: ctx.traceId,
    spanId: ctx.spanId,
    ...(span.parentSpanContext ? { parentSpanId: span.parentSpanContext.spanId } : {}),
    name: span.name,
    kind: KIND_NAMES[span.kind],
    startMs,
    endMs,
    durationMs: Math.max(0, endMs - startMs),
    status,
    ...(statusMessage ? { statusMessage } : {}),
    pkg,
    ...(version ? { pkgVersion: version } : {}),
    scope,
    attributes,
    events,
  };
}

/**
 * Stamps every span with the visitor from the OTel context when it starts and
 * publishes it to the visitor's bucket when it ends. No batching: the rail is
 * meant to feel live.
 *
 * A span with no visitor is dropped, never shared. Visibility is an explicit
 * decision made where work starts (`withVisitor`), including for boot, which
 * runs as `SYSTEM_VISITOR` so every visitor sees it.
 */
export class XraySpanProcessor implements SpanProcessor {
  constructor(
    private readonly store: XrayStore,
    private readonly options: XrayProcessorOptions,
  ) {}

  onStart(span: Span, parentContext: Context): void {
    const visitor = getVisitor(parentContext);
    if (visitor) span.setAttribute(VISITOR_ATTRIBUTE, visitor);
  }

  onEnd(span: ReadableSpan): void {
    const visitor = span.attributes[VISITOR_ATTRIBUTE];
    if (typeof visitor !== 'string') return;
    this.store.publish(toXraySpan(span, this.options), visitor);
  }

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}
