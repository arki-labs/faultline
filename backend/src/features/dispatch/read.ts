import { z } from 'zod';

import { and, desc, eq, inArray, or } from '@arki/db/orm';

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

const ownDispatchIds = (db: Database, visitorId: string) =>
  db.select({ id: Dispatch.id }).from(Dispatch).where(eq(Dispatch.visitorId, visitorId));

/** The newest events a visitor may see, newest first: their dispatches' events and the shared worker's. */
export async function recentEvents(db: Database, visitorId: string, limit: number): Promise<TimelineEvent[]> {
  const rows = await db
    .select()
    .from(journalEvents)
    .where(
      or(
        eq(journalEvents.kind, 'worker'),
        and(eq(journalEvents.kind, 'dispatch'), inArray(journalEvents.entityId, ownDispatchIds(db, visitorId))),
      ),
    )
    .orderBy(desc(journalEvents.seq))
    .limit(limit);
  return rows.map(toTimelineEvent);
}

/** Every event of one dispatch, oldest first. Check the dispatch is the caller's first (`findDispatch`). */
export async function dispatchEvents(db: Database, dispatchId: string): Promise<TimelineEvent[]> {
  const rows = await db
    .select()
    .from(journalEvents)
    .where(and(eq(journalEvents.kind, 'dispatch'), eq(journalEvents.entityId, dispatchId)))
    .orderBy(journalEvents.seq);
  return rows.map(toTimelineEvent);
}

/** One dispatch, only when `visitorId` sent it. */
export async function findDispatch(db: Database, id: string, visitorId: string) {
  const [row] = await db
    .select()
    .from(Dispatch)
    .where(and(eq(Dispatch.id, id), eq(Dispatch.visitorId, visitorId)));
  return row;
}

export function listDispatches(db: Database, visitorId: string, limit = 20) {
  return db
    .select()
    .from(Dispatch)
    .where(eq(Dispatch.visitorId, visitorId))
    .orderBy(desc(Dispatch.createdAt))
    .limit(limit);
}

export async function workerRow(db: Database) {
  const [row] = await db.select().from(Worker).where(eq(Worker.id, 'worker'));
  return row ?? { id: 'worker', state: 'stopped' as const, pid: null, version: 0 };
}

/** What the partner received for this visitor's dispatches. */
export function partnerInbox(db: Database, visitorId: string) {
  return db
    .select()
    .from(PartnerInbox)
    .where(inArray(PartnerInbox.dispatchId, ownDispatchIds(db, visitorId)))
    .orderBy(desc(PartnerInbox.receivedAt))
    .limit(20);
}

/** What the mail provider took for this visitor's dispatches (keyed `dispatch:<id>`). */
export async function providerOutbox(db: Database, visitorId: string) {
  const ids = await ownDispatchIds(db, visitorId);
  if (ids.length === 0) return [];
  return db
    .select()
    .from(ProviderMail)
    .where(
      inArray(
        ProviderMail.idempotencyKey,
        ids.map(({ id }) => `dispatch:${id}`),
      ),
    )
    .orderBy(desc(ProviderMail.createdAt))
    .limit(20);
}
