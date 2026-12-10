CREATE TYPE "public"."backup_run_kind" AS ENUM('backup', 'restore_drill');--> statement-breakpoint
ALTER TABLE "backup_run" ADD COLUMN "kind" "backup_run_kind" DEFAULT 'backup' NOT NULL;