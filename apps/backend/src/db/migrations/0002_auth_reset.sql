ALTER TYPE "public"."auth_event_kind" ADD VALUE 'auth_reset';--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "setup_token_hash" "bytea";--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "setup_token_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_setup_token_check" CHECK (("app_settings"."setup_token_hash" IS NULL) = ("app_settings"."setup_token_expires_at" IS NULL));