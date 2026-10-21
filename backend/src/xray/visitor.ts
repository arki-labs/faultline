import type { Context } from '@opentelemetry/api';
import { context, createContextKey } from '@opentelemetry/api';

/** Cookie that identifies an anonymous visitor across requests. */
export const VISITOR_COOKIE = 'fl_visitor';
/** Header the SSR process uses when it calls its own `/api/orpc` (no cookie jar on the server). */
export const VISITOR_HEADER = 'x-fl-visitor';

const VISITOR_KEY = createContextKey('faultline.xray.visitor');
const VISITOR_ID = /^v_[0-9a-f]{32}$/;

export function createVisitorId(): string {
  return `v_${crypto.randomUUID().replaceAll('-', '')}`;
}

export function isVisitorId(value: string | null | undefined): value is string {
  return typeof value === 'string' && VISITOR_ID.test(value);
}

function readCookie(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key !== name) continue;
    try {
      return decodeURIComponent(rest.join('='));
    } catch {
      // Malformed percent-encoding (`fl_visitor=%`): treat as no cookie.
      return undefined;
    }
  }
  return undefined;
}

/**
 * Resolve the visitor for a request: internal header first (SSR → oRPC hop),
 * then the cookie, otherwise mint a new id. `isNew` tells the caller to set
 * the cookie on the response.
 */
export function resolveVisitor(headers: Headers): { visitorId: string; isNew: boolean } {
  const fromHeader = headers.get(VISITOR_HEADER);
  if (isVisitorId(fromHeader)) return { visitorId: fromHeader, isNew: false };
  const fromCookie = readCookie(headers.get('cookie'), VISITOR_COOKIE);
  if (isVisitorId(fromCookie)) return { visitorId: fromCookie, isNew: false };
  return { visitorId: createVisitorId(), isNew: true };
}

export function visitorCookie(visitorId: string, options: { secure: boolean }): string {
  const maxAge = 60 * 60 * 24 * 30;
  return [
    `${VISITOR_COOKIE}=${visitorId}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
    options.secure ? 'Secure' : undefined,
  ]
    .filter(Boolean)
    .join('; ');
}

/** Run `fn` with the visitor id in the active OTel context; spans started inside inherit it. */
export function withVisitor<T>(visitorId: string, fn: () => T, parent: Context = context.active()): T {
  return context.with(parent.setValue(VISITOR_KEY, visitorId), fn);
}

export function getVisitor(ctx: Context = context.active()): string | undefined {
  const value = ctx.getValue(VISITOR_KEY);
  return typeof value === 'string' ? value : undefined;
}
