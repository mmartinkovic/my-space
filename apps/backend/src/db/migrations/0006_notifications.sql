CREATE TYPE "public"."channel" AS ENUM('web_push', 'telegram');--> statement-breakpoint
CREATE TYPE "public"."delivery_status" AS ENUM('sent', 'failed');--> statement-breakpoint
CREATE TYPE "public"."f1_session_type" AS ENUM('fp1', 'fp2', 'fp3', 'sprint_qualifying', 'sprint', 'qualifying', 'race');--> statement-breakpoint
CREATE TYPE "public"."notification_status" AS ENUM('pending', 'sending', 'sent', 'failed', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('morning_brief', 'deadline_reminder', 'football_kickoff', 'football_result', 'f1_session_start', 'f1_result', 'budget_limit', 'system');--> statement-breakpoint
CREATE TYPE "public"."sport" AS ENUM('football', 'f1');--> statement-breakpoint
CREATE TABLE "event_reminder_rule" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sport" "sport" NOT NULL,
	"f1_session_type" "f1_session_type",
	"minutes_before" smallint NOT NULL,
	CONSTRAINT "event_reminder_rule_unique" UNIQUE NULLS NOT DISTINCT("sport","f1_session_type","minutes_before"),
	CONSTRAINT "event_reminder_rule_session_type_check" CHECK (("event_reminder_rule"."sport" = 'f1') = ("event_reminder_rule"."f1_session_type" IS NOT NULL)),
	CONSTRAINT "event_reminder_rule_minutes_check" CHECK ("event_reminder_rule"."minutes_before" BETWEEN 5 AND 1440)
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"type" "notification_type" NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" "notification_status" DEFAULT 'pending' NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone,
	"params" jsonb NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "notification_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "notification_expires_at_check" CHECK ("notification"."expires_at" IS NULL OR "notification"."expires_at" > "notification"."created_at"),
	CONSTRAINT "notification_params_check" CHECK (jsonb_typeof("notification"."params") = 'object'),
	CONSTRAINT "notification_attempts_check" CHECK ("notification"."attempts" BETWEEN 0 AND 10),
	CONSTRAINT "notification_sent_at_check" CHECK (("notification"."status" = 'sent') = ("notification"."sent_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "notification_delivery" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"notification_id" uuid NOT NULL,
	"channel" "channel" NOT NULL,
	"status" "delivery_status" NOT NULL,
	"provider_message_id" text,
	"error" text,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_delivery_channel_unique" UNIQUE("notification_id","channel"),
	CONSTRAINT "notification_delivery_error_check" CHECK (("notification_delivery"."status" = 'failed') = ("notification_delivery"."error" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "notification_preference" (
	"type" "notification_type" NOT NULL,
	"channel" "channel" NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "notification_preference_pkey" PRIMARY KEY("type","channel")
);
--> statement-breakpoint
ALTER TABLE "notification_delivery" ADD CONSTRAINT "notification_delivery_notification_id_notification_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notification"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_pending_scheduled_for_idx" ON "notification" USING btree ("scheduled_for") WHERE "notification"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "notification_created_at_idx" ON "notification" USING btree ("created_at" DESC NULLS LAST);