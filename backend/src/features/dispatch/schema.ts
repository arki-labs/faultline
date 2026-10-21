import { integer, jsonb, text, timestamp, varchar } from '@arki/db/pg';

import type { ChaosFlag } from '../../protocol';
import { schema } from '../_schema';

export const DISPATCH_STATUSES = [
  'queued',
  'not_queued',
  'running',
  'retrying',
  'delivered',
  'partial',
  'failed',
] as const;
export const MAIL_STATUSES = ['pending', 'sent', 'uncertain', 'rejected', 'lost'] as const;
export const WEBHOOK_STATUSES = ['pending', 'delivered', 'refused', 'failed'] as const;

/**
 * One document sent out: by mail to the recipient and by webhook to the
 * partner. Written only through journal commands (`./journal.ts`), so every
 * change is also an event in `journal_events`: that log is the timeline.
 */
export const Dispatch = schema.table('dispatches', {
  id: varchar('id', { length: 64 }).primaryKey(),
  /** The visitor who sent it. Every read is filtered by it: a visitor sees only their own dispatches. */
  visitorId: varchar('visitor_id', { length: 64 }).notNull(),
  title: text('title').notNull(),
  recipient: text('recipient').notNull(),
  body: text('body').notNull(),
  chaos: jsonb('chaos').$type<ChaosFlag[]>().notNull(),
  status: text('status', { enum: DISPATCH_STATUSES }).notNull(),
  mailStatus: text('mail_status', { enum: MAIL_STATUSES }).notNull(),
  webhookStatus: text('webhook_status', { enum: WEBHOOK_STATUSES }).notNull(),
  /** The latest attempt number the worker reported. */
  attempts: integer('attempts').notNull().default(0),
  /** The attempt that started and has not finished yet. A newer start while it is set means its claim expired. */
  openAttempt: integer('open_attempt'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  version: integer('version').notNull().default(0),
});

export const WORKER_STATES = ['starting', 'running', 'draining', 'killing', 'stopped', 'killed', 'crashed'] as const;

/** The worker child process, as the supervisor saw it. One row: `id = 'worker'`. */
export const Worker = schema.table('workers', {
  id: varchar('id', { length: 32 }).primaryKey(),
  state: text('state', { enum: WORKER_STATES }).notNull(),
  pid: integer('pid'),
  version: integer('version').notNull().default(0),
});

/** The partner's side: one row per webhook message it accepted. Keyed by the signed `webhook-id`. */
export const PartnerInbox = schema.table('partner_inbox', {
  id: varchar('id', { length: 128 }).primaryKey(),
  dispatchId: varchar('dispatch_id', { length: 64 }).notNull(),
  title: text('title').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  version: integer('version').notNull().default(0),
});

/**
 * The fake mail provider's outbox. Not journaled: it stands for a service
 * outside the app. It dedupes on the idempotency key, as Resend does.
 */
export const ProviderMail = schema.table('provider_mail', {
  id: varchar('id', { length: 64 }).primaryKey(),
  idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull().unique(),
  to: text('to').notNull(),
  subject: text('subject').notNull(),
  text: text('text').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
