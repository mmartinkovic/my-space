ALTER TABLE "team" ALTER COLUMN "tla" SET DATA TYPE varchar(3);--> statement-breakpoint
ALTER TABLE "football_match" ADD COLUMN "home_penalties" smallint;--> statement-breakpoint
ALTER TABLE "football_match" ADD COLUMN "away_penalties" smallint;--> statement-breakpoint
ALTER TABLE "sport_event" ADD COLUMN "is_start_time_known" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "football_match" ADD CONSTRAINT "football_match_penalties_check" CHECK (("football_match"."home_penalties" IS NULL) = ("football_match"."away_penalties" IS NULL) AND "football_match"."home_penalties" >= 0 AND "football_match"."away_penalties" >= 0);--> statement-breakpoint
ALTER TABLE "football_match" ADD CONSTRAINT "football_match_penalties_duration_check" CHECK ("football_match"."home_penalties" IS NULL OR "football_match"."score_duration" IS NOT DISTINCT FROM 'PENALTY_SHOOTOUT');