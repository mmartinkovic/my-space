CREATE TYPE "public"."big_match_reason" AS ENUM('favourite_team', 'round_headline');--> statement-breakpoint
CREATE TYPE "public"."event_kind" AS ENUM('football_match', 'f1_session');--> statement-breakpoint
CREATE TYPE "public"."event_status" AS ENUM('scheduled', 'live', 'finished', 'postponed', 'cancelled');--> statement-breakpoint
CREATE TABLE "competition" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"sport" "sport" NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"followed" boolean NOT NULL,
	CONSTRAINT "competition_code_unique" UNIQUE("code"),
	CONSTRAINT "competition_provider_external_id_unique" UNIQUE("provider","external_id")
);
--> statement-breakpoint
CREATE TABLE "football_match" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"home_team_id" uuid NOT NULL,
	"away_team_id" uuid NOT NULL,
	"season" smallint NOT NULL,
	"matchday" smallint,
	"stage" text NOT NULL,
	"home_score" smallint,
	"away_score" smallint,
	"score_duration" text,
	"is_big_match" boolean NOT NULL,
	"big_match_reason" "big_match_reason",
	CONSTRAINT "football_match_teams_check" CHECK ("football_match"."home_team_id" <> "football_match"."away_team_id"),
	CONSTRAINT "football_match_score_check" CHECK (("football_match"."home_score" IS NULL) = ("football_match"."away_score" IS NULL) AND "football_match"."home_score" >= 0 AND "football_match"."away_score" >= 0),
	CONSTRAINT "football_match_score_duration_check" CHECK ("football_match"."score_duration" IN ('REGULAR', 'EXTRA_TIME', 'PENALTY_SHOOTOUT')),
	CONSTRAINT "football_match_big_match_check" CHECK ("football_match"."is_big_match" = ("football_match"."big_match_reason" IS NOT NULL)),
	CONSTRAINT "football_match_headline_matchday_check" CHECK ("football_match"."big_match_reason" <> 'round_headline' OR "football_match"."matchday" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "sport_event" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"kind" "event_kind" NOT NULL,
	"sport" "sport" NOT NULL,
	"competition_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" "event_status" NOT NULL,
	"finished_at" timestamp with time zone,
	"is_followed" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sport_event_provider_external_id_unique" UNIQUE("provider","external_id"),
	CONSTRAINT "sport_event_kind_check" CHECK (("sport_event"."kind" = 'football_match') = ("sport_event"."sport" = 'football')),
	CONSTRAINT "sport_event_ends_at_check" CHECK ("sport_event"."ends_at" > "sport_event"."starts_at"),
	CONSTRAINT "sport_event_finished_at_check" CHECK (("sport_event"."status" = 'finished') = ("sport_event"."finished_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "team" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"short_name" text NOT NULL,
	"tla" char(3) NOT NULL,
	"is_favourite" boolean DEFAULT false NOT NULL,
	"is_top_listed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "team_provider_external_id_unique" UNIQUE("provider","external_id")
);
--> statement-breakpoint
ALTER TABLE "notification" ADD COLUMN "sport_event_id" uuid;--> statement-breakpoint
ALTER TABLE "football_match" ADD CONSTRAINT "football_match_event_id_sport_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."sport_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "football_match" ADD CONSTRAINT "football_match_home_team_id_team_id_fk" FOREIGN KEY ("home_team_id") REFERENCES "public"."team"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "football_match" ADD CONSTRAINT "football_match_away_team_id_team_id_fk" FOREIGN KEY ("away_team_id") REFERENCES "public"."team"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sport_event" ADD CONSTRAINT "sport_event_competition_id_competition_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competition"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "football_match_home_team_id_idx" ON "football_match" USING btree ("home_team_id");--> statement-breakpoint
CREATE INDEX "football_match_away_team_id_idx" ON "football_match" USING btree ("away_team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "football_match_round_headline_unique" ON "football_match" USING btree ("season","matchday") WHERE "football_match"."big_match_reason" = 'round_headline';--> statement-breakpoint
CREATE INDEX "sport_event_starts_at_idx" ON "sport_event" USING btree ("starts_at");--> statement-breakpoint
CREATE INDEX "sport_event_sport_starts_at_idx" ON "sport_event" USING btree ("sport","starts_at");--> statement-breakpoint
CREATE INDEX "sport_event_followed_starts_at_idx" ON "sport_event" USING btree ("starts_at") WHERE "sport_event"."is_followed";--> statement-breakpoint
CREATE INDEX "sport_event_competition_id_idx" ON "sport_event" USING btree ("competition_id");--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_sport_event_id_sport_event_id_fk" FOREIGN KEY ("sport_event_id") REFERENCES "public"."sport_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_sport_event_id_idx" ON "notification" USING btree ("sport_event_id");--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_reference_check" CHECK (num_nonnulls("notification"."sport_event_id") <= 1);--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_sport_event_check" CHECK ("notification"."type" NOT IN ('football_kickoff', 'football_result', 'f1_session_start', 'f1_result') OR "notification"."sport_event_id" IS NOT NULL);