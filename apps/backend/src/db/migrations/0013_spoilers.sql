CREATE TABLE "event_watch" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"watched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spoiler_setting" (
	"sport" "sport" PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_watch" ADD CONSTRAINT "event_watch_event_id_sport_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."sport_event"("id") ON DELETE cascade ON UPDATE no action;