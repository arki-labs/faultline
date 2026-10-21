import { z } from 'zod';

import { and, desc, eq } from '@arki/db/orm';

import type { Database } from '../../db';
import { ACTORS } from '../../journal/journal';
import { journalEvents } from '../../journal/tables';
import { Dispatch, PartnerInbox, ProviderMail, Worker } from './schema';

const metaSchema = z.object({ actor: z.enum(ACTORS) });
const dataSchema = z.record(z.string(), z.unknown());

/** One row of `journal_events`, as the timeline shows it. */
export type TimelineEvent = {
  readonly seq: number;
  readonly kind: string;
  readonly entityId: string;
  readonly type: string;
  readonly version: number;
  readonly actor: (typeof ACTORS)[number];
  readonly data: Record<string, unknown>;
  readonly recordedAt: string;
};

function toTimelineEvent(row: typeof journalEvents.$inferSelect): TimelineEvent {
  return {
    seq: row.seq,
    kind: row.kind,
    entityId: row.entityId,
    type: row.type,
    version: row.version,
    actor: metaSchema.parse(row.meta).actor,
    data: dataSchema.parse(row.data),
    recordedAt: row.recordedAt.toISOString(),
  };
}

/** The newest events of every entity, newest first. */
export async function recentEvents(db: Database, limit: number): Promise<TimelineEvent[]> {
  const rows = await db.select().from(journalEvents).orderBy(desc(journalEvents.seq)).limit(limit);
  return rows.map(toTimelineEvent);
}

/** Every event of one dispatch, oldest first. */
export async function dispatchEvents(db: Database, dispatchId: string): Promise<TimelineEvent[]> {
  const rows = await db
    .select()
    .from(journalEvents)
    .where(and(eq(journalEvents.kind, 'dispatch'), eq(journalEvents.entityId, dispatchId)))
    .orderBy(journalEvents.seq);
  return rows.map(toTimelineEvent);
}

export async function findDispatch(db: Database, id: string) {
  const [row] = await db.select().from(Dispatch).where(eq(Dispatch.id, id));
  return row;
}

export function listDispatches(db: Database, limit = 20) {
  return db.select().from(Dispatch).orderBy(desc(Dispatch.createdAt)).limit(limit);
}

export async function workerRow(db: Database) {
  const [row] = await db.select().from(Worker).where(eq(Worker.id, 'worker'));
  return row ?? { id: 'worker', state: 'stopped' as const, pid: null, version: 0 };
}

export function partnerInbox(db: Database) {
  return db.select().from(PartnerInbox).orderBy(desc(PartnerInbox.receivedAt)).limit(20);
}

export function providerOutbox(db: Database) {
  return db.select().from(ProviderMail).orderBy(desc(ProviderMail.createdAt)).limit(20);
}
