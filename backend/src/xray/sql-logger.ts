import { trace } from '@opentelemetry/api';

import type { Logger } from '@arki/db/orm';

const MAX_STATEMENT = 4000;

/**
 * Drizzle logger that records each query as a `db.query` event on the active
 * span. Parameters are counted, never sent: the rail shows the shape of the
 * query, not customer data.
 *
 * An event, not a span, because drizzle's `Logger` has no end callback
 * (lib-gaps #3). When `@arki/db` wraps queries in spans this file goes away.
 */
export const xraySqlLogger: Logger = {
  logQuery(query, params) {
    trace.getActiveSpan()?.addEvent('db.query', {
      'db.system': 'postgresql',
      'db.statement': query.length > MAX_STATEMENT ? `${query.slice(0, MAX_STATEMENT)}…` : query,
      'db.params.count': params.length,
      'arki.package': '@arki/db',
    });
  },
};
