import type { ExportsEveryJournalTable } from '@arki/journal/pg';
import { journalTables } from '@arki/journal/pg';

import type * as thisModule from './tables';
import { schema } from '../features/_schema';

/**
 * The `@arki/journal` tables, in the app's Postgres schema. drizzle-kit
 * migrates only top-level exports, so each table is exported on its own.
 */
export const journalTableSet = journalTables(schema);

export const journalEvents = journalTableSet.events;
export const journalJobs = journalTableSet.jobs;
export const journalJobAttempts = journalTableSet.jobAttempts;
export const journalJobArchive = journalTableSet.jobArchive;
export const journalJobOperations = journalTableSet.jobOperations;
export const journalReceipts = journalTableSet.receipts;
export const journalCursors = journalTableSet.cursors;
export const journalWorkflowRuns = journalTableSet.workflowRuns;
export const journalWorkflowSteps = journalTableSet.workflowSteps;
export const journalWorkflowSignals = journalTableSet.workflowSignals;
export const journalWorkflowWaits = journalTableSet.workflowWaits;
export const journalLimits = journalTableSet.limits;

/** Stops compiling, and names the table, when a journal upgrade adds one this module does not export. */
export type JournalTablesCheck = ExportsEveryJournalTable<typeof thisModule>;
