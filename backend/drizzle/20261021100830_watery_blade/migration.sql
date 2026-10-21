CREATE SCHEMA "faultline";
--> statement-breakpoint
CREATE TABLE "faultline"."dispatches" (
	"id" varchar(64) PRIMARY KEY,
	"visitor_id" varchar(64) NOT NULL,
	"title" text NOT NULL,
	"recipient" text NOT NULL,
	"body" text NOT NULL,
	"chaos" jsonb NOT NULL,
	"status" text NOT NULL,
	"mail_status" text NOT NULL,
	"webhook_status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"open_attempt" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."partner_inbox" (
	"id" varchar(128) PRIMARY KEY,
	"dispatch_id" varchar(64) NOT NULL,
	"title" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."provider_mail" (
	"id" varchar(64) PRIMARY KEY,
	"idempotency_key" varchar(128) NOT NULL UNIQUE,
	"to" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."workers" (
	"id" varchar(32) PRIMARY KEY,
	"state" text NOT NULL,
	"pid" integer,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_cursors" (
	"name" varchar(128) PRIMARY KEY,
	"seq" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_events" (
	"seq" bigserial PRIMARY KEY,
	"id" varchar NOT NULL UNIQUE,
	"kind" varchar(64) NOT NULL,
	"entity_id" varchar(256) NOT NULL,
	"version" integer NOT NULL,
	"type" varchar(128) NOT NULL,
	"data" jsonb NOT NULL,
	"meta" jsonb NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"command_id" varchar,
	"cause_seq" bigint,
	"correlation_id" varchar,
	"erased_at" timestamp with time zone,
	"schema_version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "journal_events_kind_entity_id_version_unique" UNIQUE("kind","entity_id","version")
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_job_archive" (
	"id" varchar PRIMARY KEY,
	"kind" varchar(8) NOT NULL,
	"event_seq" bigint,
	"effect" varchar(128),
	"job_name" varchar(128),
	"args" jsonb,
	"dedupe_key" varchar(256),
	"priority" integer NOT NULL,
	"enqueued_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	"last_error" text,
	"outcome" varchar(16) NOT NULL,
	"attempt_log" jsonb,
	"replay_of" text,
	"finished_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	"keep_until" timestamp with time zone,
	"exported_at" timestamp with time zone,
	"run_id" varchar(256)
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_job_attempts" (
	"id" varchar PRIMARY KEY,
	"job_id" varchar NOT NULL,
	"attempt" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"outcome" varchar(16),
	"error" text
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_job_operations" (
	"id" varchar PRIMARY KEY,
	"action" varchar(32) NOT NULL,
	"actor" varchar(256) NOT NULL,
	"reason" text,
	"execution_id" varchar(256),
	"job_ids" jsonb NOT NULL,
	"count" integer NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_jobs" (
	"id" varchar PRIMARY KEY,
	"kind" varchar(8) DEFAULT 'effect' NOT NULL,
	"event_seq" bigint,
	"effect" varchar(128),
	"job_name" varchar(128),
	"args" jsonb,
	"dedupe_key" varchar(256),
	"priority" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"enqueued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replay_of" text,
	"lease_until" timestamp with time zone,
	"lease_token" varchar,
	"last_error" text,
	"dead_at" timestamp with time zone,
	"run_id" varchar(256),
	CONSTRAINT "journal_jobs_event_seq_effect_unique" UNIQUE("event_seq","effect"),
	CONSTRAINT "journal_jobs_kind_check" CHECK (("kind" = 'effect' and "event_seq" is not null and "effect" is not null and "job_name" is null and "args" is null and "dedupe_key" is null) or ("kind" = 'queue' and "job_name" is not null and "args" is not null and "event_seq" is null and "effect" is null))
);
--> statement-breakpoint
CREATE TABLE "faultline"."journal_receipts" (
	"key" varchar(256) PRIMARY KEY,
	"command" varchar(128) NOT NULL,
	"input" jsonb NOT NULL,
	"result" jsonb,
	"command_id" varchar NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"owner" varchar(64),
	"expires_at" timestamp with time zone,
	"response" jsonb
);
--> statement-breakpoint
CREATE TABLE "faultline"."workflow_runs" (
	"id" varchar(256) PRIMARY KEY,
	"name" varchar(128) NOT NULL,
	"workflow_version" integer NOT NULL,
	"shape" jsonb NOT NULL,
	"shape_hash" varchar(64) NOT NULL,
	"input" jsonb NOT NULL,
	"state" varchar(16) NOT NULL,
	"node" varchar(256),
	"results" jsonb DEFAULT '{}' NOT NULL,
	"output" jsonb,
	"wake_at" timestamp with time zone,
	"deadline_at" timestamp with time zone,
	"waiting_for" varchar(128),
	"parent_id" varchar(256),
	"parent_path" varchar(256),
	"concurrency_key" varchar(256),
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"keep_until" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."workflow_signals" (
	"id" varchar PRIMARY KEY,
	"run_id" varchar(256) NOT NULL,
	"name" varchar(128) NOT NULL,
	"delivery_id" varchar(256) NOT NULL,
	"payload" jsonb,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consumed_at" timestamp with time zone,
	"consumed_by" varchar(256),
	CONSTRAINT "workflow_signals_run_name_delivery_unique" UNIQUE("run_id","name","delivery_id")
);
--> statement-breakpoint
CREATE TABLE "faultline"."workflow_steps" (
	"run_id" varchar(256),
	"path" varchar(256),
	"phase" varchar(4),
	"status" varchar(16) NOT NULL,
	"attempt" integer DEFAULT 0 NOT NULL,
	"key" varchar(512),
	"job_id" varchar,
	"result" jsonb,
	"error" text,
	"reason" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "workflow_steps_pk" PRIMARY KEY("run_id","path","phase")
);
--> statement-breakpoint
CREATE INDEX "journal_events_correlation_id_idx" ON "faultline"."journal_events" ("correlation_id");--> statement-breakpoint
CREATE INDEX "journal_job_archive_run_id_idx" ON "faultline"."journal_job_archive" ("run_id") WHERE "run_id" is not null;--> statement-breakpoint
CREATE INDEX "journal_job_archive_keep_until_idx" ON "faultline"."journal_job_archive" ("keep_until");--> statement-breakpoint
CREATE INDEX "journal_job_archive_unexported_idx" ON "faultline"."journal_job_archive" ("archived_at") WHERE "exported_at" is null;--> statement-breakpoint
CREATE INDEX "journal_job_archive_outcome_name_idx" ON "faultline"."journal_job_archive" ("outcome",coalesce("effect", "job_name"),"archived_at");--> statement-breakpoint
CREATE INDEX "journal_job_attempts_job_id_started_at_idx" ON "faultline"."journal_job_attempts" ("job_id","started_at");--> statement-breakpoint
CREATE INDEX "journal_job_operations_job_ids_idx" ON "faultline"."journal_job_operations" USING gin ("job_ids");--> statement-breakpoint
CREATE INDEX "journal_jobs_due_idx" ON "faultline"."journal_jobs" ("priority" DESC NULLS LAST,"available_at") WHERE "dead_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_jobs_queue_dedupe_unique" ON "faultline"."journal_jobs" ("job_name","dedupe_key") WHERE "dedupe_key" is not null;--> statement-breakpoint
CREATE INDEX "journal_jobs_run_id_idx" ON "faultline"."journal_jobs" ("run_id") WHERE "run_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_runs_concurrency_unique" ON "faultline"."workflow_runs" ("name","concurrency_key") WHERE "finished_at" is null;--> statement-breakpoint
CREATE INDEX "workflow_runs_state_name_idx" ON "faultline"."workflow_runs" ("state","name");--> statement-breakpoint
CREATE INDEX "workflow_runs_parent_id_idx" ON "faultline"."workflow_runs" ("parent_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_keep_until_idx" ON "faultline"."workflow_runs" ("keep_until");--> statement-breakpoint
ALTER TABLE "faultline"."journal_job_attempts" ADD CONSTRAINT "journal_job_attempts_job_id_journal_jobs_id_fkey" FOREIGN KEY ("job_id") REFERENCES "faultline"."journal_jobs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "faultline"."journal_jobs" ADD CONSTRAINT "journal_jobs_event_seq_journal_events_seq_fkey" FOREIGN KEY ("event_seq") REFERENCES "faultline"."journal_events"("seq");--> statement-breakpoint
ALTER TABLE "faultline"."workflow_signals" ADD CONSTRAINT "workflow_signals_run_id_workflow_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "faultline"."workflow_runs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_steps" ADD CONSTRAINT "workflow_steps_run_id_workflow_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "faultline"."workflow_runs"("id") ON DELETE CASCADE;