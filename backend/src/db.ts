import { mkdirSync } from 'node:fs';
import path from 'node:path';

import type { DbServices, PgliteDbDotOptions } from '@arki/db/dot';
import { defineRelations } from '@arki/db/orm';

import { env } from './env';
import { Dispatch, PartnerInbox, ProviderMail, Worker } from './features/dispatch/schema';
import { xraySqlLogger } from './xray/sql-logger';

/** Drizzle relations for the app's own tables. The journal reads its tables with plain queries. */
export const relations = defineRelations({ Dispatch, Worker, PartnerInbox, ProviderMail }, () => ({}));

/** The database handle of the web process. */
export type Database = DbServices<typeof relations, 'pglite'>['db'];

/** A transaction on it: what journal commands receive as `tx`. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Options for the `@arki/db` DOT plugin. Tests get an in-memory instance;
 * everything else persists under `PGLITE_DATA_DIR` (`bun run reset` deletes it).
 * Every query is reported to the X-ray rail through the drizzle logger.
 */
export function dbOptions(): PgliteDbDotOptions<typeof relations> {
  if (env.NODE_ENV === 'test') return { driver: 'pglite', relations, logger: xraySqlLogger, memory: true };
  const dataDir = path.resolve(env.PGLITE_DATA_DIR);
  mkdirSync(path.dirname(dataDir), { recursive: true });
  return { driver: 'pglite', relations, logger: xraySqlLogger, dataDir };
}
