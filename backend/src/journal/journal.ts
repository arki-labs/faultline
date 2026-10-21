import { z } from 'zod';

import { initJournal } from '@arki/journal';

import type { Database, Transaction } from '../db';
import { journalTableSet } from './tables';

/** Who wrote an event. Every event records it in `meta`. */
export const ACTORS = ['web', 'worker', 'partner', 'supervisor', 'schedule'] as const;

/**
 * The app's journal root: events, entities and commands are declared on `j`.
 * Typed with the app's own database and transaction, so `tx` in a command is
 * the Drizzle transaction the rest of the app uses.
 */
export const j = initJournal
  .tx<Transaction>()
  .db<Database>()
  .create({ tables: journalTableSet, meta: z.object({ actor: z.enum(ACTORS) }) });
