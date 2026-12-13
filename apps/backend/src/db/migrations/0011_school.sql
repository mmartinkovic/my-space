CREATE TYPE "public"."deadline_priority" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."deadline_status" AS ENUM('open', 'done');--> statement-breakpoint
CREATE TYPE "public"."subject_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TABLE "deadline" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"title" text NOT NULL,
	"subject_id" uuid,
	"due_at" timestamp with time zone NOT NULL,
	"priority" "deadline_priority" DEFAULT 'medium' NOT NULL,
	"status" "deadline_status" DEFAULT 'open' NOT NULL,
	"completed_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"reminder_offsets_days" smallint[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deadline_title_check" CHECK (char_length("deadline"."title") BETWEEN 1 AND 200),
	CONSTRAINT "deadline_completed_at_check" CHECK (("deadline"."status" = 'done') = ("deadline"."completed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "subject" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"color" char(7) NOT NULL,
	"status" "subject_status" DEFAULT 'active' NOT NULL,
	CONSTRAINT "subject_code_unique" UNIQUE("code"),
	CONSTRAINT "subject_color_check" CHECK ("subject"."color" ~ '^#[0-9a-f]{6}$')
);
--> statement-breakpoint
ALTER TABLE "notification" DROP CONSTRAINT "notification_reference_check";--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "deadline_id" uuid;--> statement-breakpoint
ALTER TABLE "deadline" ADD CONSTRAINT "deadline_subject_id_subject_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subject"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deadline_status_due_at_idx" ON "deadline" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "deadline_subject_id_idx" ON "deadline" USING btree ("subject_id");--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_deadline_id_deadline_id_fk" FOREIGN KEY ("deadline_id") REFERENCES "public"."deadline"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_deadline_id_idx" ON "notification" USING btree ("deadline_id");--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_deadline_check" CHECK ("notification"."type" <> 'deadline_reminder' OR "notification"."deadline_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_reference_check" CHECK (num_nonnulls("notification"."sport_event_id", "notification"."deadline_id") <= 1);