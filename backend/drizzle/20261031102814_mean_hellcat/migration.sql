CREATE TABLE "faultline"."journal_limits" (
	"name" varchar(256) PRIMARY KEY,
	"paused" boolean DEFAULT false NOT NULL,
	"total" integer,
	"per_key" integer,
	"keys" jsonb DEFAULT '{}' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faultline"."workflow_waits" (
	"run_id" varchar(256),
	"node" varchar(256),
	"label" varchar(128),
	"entity_kind" varchar(64) NOT NULL,
	"entity_id" varchar(256) NOT NULL,
	"types" varchar(128)[] NOT NULL,
	"after_seq" bigint NOT NULL,
	CONSTRAINT "workflow_waits_pk" PRIMARY KEY("run_id","node","label")
);
--> statement-breakpoint
DROP INDEX "faultline"."workflow_runs_concurrency_unique";--> statement-breakpoint
ALTER TABLE "faultline"."journal_cursors" ADD COLUMN "position" text;--> statement-breakpoint
UPDATE "faultline"."journal_cursors" SET "position" = CASE WHEN "seq" = 0 THEN NULL ELSE "seq"::text END;--> statement-breakpoint
ALTER TABLE "faultline"."journal_job_archive" ADD COLUMN "stream" varchar(384);--> statement-breakpoint
ALTER TABLE "faultline"."journal_job_archive" ADD COLUMN "stream_position" integer;--> statement-breakpoint
ALTER TABLE "faultline"."journal_jobs" ADD COLUMN "stream" varchar(384);--> statement-breakpoint
ALTER TABLE "faultline"."journal_jobs" ADD COLUMN "stream_position" integer;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "scope" varchar(256);--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "metadata" jsonb DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "root_id" varchar(256);--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "field_changes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "transitions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "start_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "ttl_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "ttl_ms" bigint;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "batch_id" varchar(256);--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "replay_of" varchar(256);--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "max_attempts" integer;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "step_timeout_ms" integer;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "priority" integer;--> statement-breakpoint
ALTER TABLE "faultline"."workflow_runs" ADD COLUMN "limits" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "faultline"."journal_cursors" DROP COLUMN "seq";--> statement-breakpoint
CREATE INDEX "journal_job_archive_stream_idx" ON "faultline"."journal_job_archive" ("stream") WHERE "stream" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_jobs_stream_position_unique" ON "faultline"."journal_jobs" ("stream","stream_position") WHERE "stream" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "journal_jobs_effect_event_id_unique" ON "faultline"."journal_jobs" (("args"->>'id'),"effect") WHERE "kind" = 'effect';--> statement-breakpoint
CREATE INDEX "workflow_runs_concurrency_idx" ON "faultline"."workflow_runs" ("name","concurrency_key") WHERE "finished_at" is null;--> statement-breakpoint
CREATE INDEX "workflow_runs_scope_idx" ON "faultline"."workflow_runs" ("scope");--> statement-breakpoint
CREATE INDEX "workflow_runs_tags_idx" ON "faultline"."workflow_runs" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "workflow_runs_root_id_idx" ON "faultline"."workflow_runs" ("root_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_batch_id_idx" ON "faultline"."workflow_runs" ("batch_id");--> statement-breakpoint
CREATE INDEX "workflow_runs_limits_idx" ON "faultline"."workflow_runs" USING gin ("limits") WHERE "finished_at" is null;--> statement-breakpoint
CREATE INDEX "workflow_runs_queued_idx" ON "faultline"."workflow_runs" ("started_at","id") WHERE "state" = 'queued';--> statement-breakpoint
CREATE INDEX "workflow_waits_entity_idx" ON "faultline"."workflow_waits" ("entity_kind","entity_id");--> statement-breakpoint
ALTER TABLE "faultline"."workflow_waits" ADD CONSTRAINT "workflow_waits_run_id_workflow_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "faultline"."workflow_runs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "faultline"."journal_jobs" ADD CONSTRAINT "journal_jobs_stream_check" CHECK (("stream" is null) = ("stream_position" is null));--> statement-breakpoint
ALTER TABLE "faultline"."journal_jobs" DROP CONSTRAINT "journal_jobs_kind_check", ADD CONSTRAINT "journal_jobs_kind_check" CHECK (("kind" = 'effect' and "effect" is not null and "args" is not null and "job_name" is null and "dedupe_key" is null) or ("kind" = 'queue' and "job_name" is not null and "args" is not null and "event_seq" is null and "effect" is null) or ("kind" = 'forward' and "job_name" is not null and "args" is not null and "stream" is not null and "stream_position" is not null and "event_seq" is null and "effect" is null and "dedupe_key" is null));