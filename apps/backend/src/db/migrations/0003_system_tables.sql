CREATE TYPE "public"."data_source" AS ENUM('open_meteo', 'football_data', 'jolpica', 'openf1', 'telegram', 'web_push');--> statement-breakpoint
CREATE TABLE "api_cache" (
	"source" "data_source" NOT NULL,
	"cache_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"http_status" smallint NOT NULL,
	"etag" text,
	"fetched_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "api_cache_pkey" PRIMARY KEY("source","cache_key"),
	CONSTRAINT "api_cache_expiry_check" CHECK ("api_cache"."expires_at" >= "api_cache"."fetched_at")
);
--> statement-breakpoint
CREATE TABLE "backup_run" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"succeeded" boolean,
	"size_bytes" bigint,
	"message" text,
	CONSTRAINT "backup_run_finished_check" CHECK (("backup_run"."finished_at" IS NULL) = ("backup_run"."succeeded" IS NULL)),
	CONSTRAINT "backup_run_duration_check" CHECK ("backup_run"."finished_at" >= "backup_run"."started_at"),
	CONSTRAINT "backup_run_size_check" CHECK ("backup_run"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "data_source_status" (
	"source" "data_source" PRIMARY KEY NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"last_error" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "data_source_status_failures_check" CHECK ("data_source_status"."consecutive_failures" >= 0)
);
