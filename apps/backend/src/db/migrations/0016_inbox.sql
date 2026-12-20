CREATE TYPE "public"."capture_source" AS ENUM('app', 'telegram');--> statement-breakpoint
CREATE TYPE "public"."inbox_status" AS ENUM('open', 'archived', 'converted');--> statement-breakpoint
CREATE TABLE "inbox_item" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"body" text NOT NULL,
	"url" text,
	"source" "capture_source" NOT NULL,
	"status" "inbox_status" DEFAULT 'open' NOT NULL,
	"converted_deadline_id" uuid,
	"triaged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_item_body_check" CHECK (char_length("inbox_item"."body") BETWEEN 1 AND 4000),
	CONSTRAINT "inbox_item_url_check" CHECK ("inbox_item"."url" ~ '^https?://'),
	CONSTRAINT "inbox_item_triaged_at_check" CHECK (("inbox_item"."status" = 'open') = ("inbox_item"."triaged_at" IS NULL)),
	CONSTRAINT "inbox_item_converted_check" CHECK ("inbox_item"."converted_deadline_id" IS NULL OR "inbox_item"."status" = 'converted')
);
--> statement-breakpoint
ALTER TABLE "inbox_item" ADD CONSTRAINT "inbox_item_converted_deadline_id_deadline_id_fk" FOREIGN KEY ("converted_deadline_id") REFERENCES "public"."deadline"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inbox_item_open_created_at_idx" ON "inbox_item" USING btree ("created_at") WHERE "inbox_item"."status" = 'open';--> statement-breakpoint
CREATE INDEX "inbox_item_converted_deadline_id_idx" ON "inbox_item" USING btree ("converted_deadline_id");