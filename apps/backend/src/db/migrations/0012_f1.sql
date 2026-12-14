CREATE TABLE "f1_circuit" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"jolpica_circuit_id" text NOT NULL,
	"name" text NOT NULL,
	"locality" text NOT NULL,
	"country" text NOT NULL,
	"latitude" numeric(8, 5) NOT NULL,
	"longitude" numeric(8, 5) NOT NULL,
	"length_km" numeric(5, 3),
	"wiki_url" text NOT NULL,
	CONSTRAINT "f1_circuit_jolpica_circuit_id_unique" UNIQUE("jolpica_circuit_id"),
	CONSTRAINT "f1_circuit_latitude_check" CHECK ("f1_circuit"."latitude" BETWEEN -90 AND 90),
	CONSTRAINT "f1_circuit_longitude_check" CHECK ("f1_circuit"."longitude" BETWEEN -180 AND 180),
	CONSTRAINT "f1_circuit_length_km_check" CHECK ("f1_circuit"."length_km" > 0)
);
--> statement-breakpoint
CREATE TABLE "f1_constructor" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"jolpica_constructor_id" text NOT NULL,
	"name" text NOT NULL,
	"nationality" text NOT NULL,
	CONSTRAINT "f1_constructor_jolpica_constructor_id_unique" UNIQUE("jolpica_constructor_id")
);
--> statement-breakpoint
CREATE TABLE "f1_driver" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"jolpica_driver_id" text NOT NULL,
	"code" char(3),
	"permanent_number" smallint,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"nationality" text NOT NULL,
	CONSTRAINT "f1_driver_jolpica_driver_id_unique" UNIQUE("jolpica_driver_id")
);
--> statement-breakpoint
CREATE TABLE "f1_session" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"weekend_id" uuid NOT NULL,
	"session_type" "f1_session_type" NOT NULL,
	"openf1_session_key" integer,
	CONSTRAINT "f1_session_weekend_id_session_type_unique" UNIQUE("weekend_id","session_type")
);
--> statement-breakpoint
CREATE TABLE "f1_session_result" (
	"session_event_id" uuid NOT NULL,
	"driver_id" uuid NOT NULL,
	"constructor_id" uuid NOT NULL,
	"position" smallint,
	"grid" smallint,
	"points" numeric(4, 1) NOT NULL,
	"status" text NOT NULL,
	"laps" smallint,
	"time_text" text,
	"q1" text,
	"q2" text,
	"q3" text,
	CONSTRAINT "f1_session_result_pkey" PRIMARY KEY("session_event_id","driver_id"),
	CONSTRAINT "f1_session_result_position_check" CHECK ("f1_session_result"."position" > 0),
	CONSTRAINT "f1_session_result_points_check" CHECK ("f1_session_result"."points" >= 0)
);
--> statement-breakpoint
CREATE TABLE "f1_weekend" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"season" smallint NOT NULL,
	"round" smallint NOT NULL,
	"name" text NOT NULL,
	"circuit_id" uuid NOT NULL,
	"is_sprint" boolean NOT NULL,
	CONSTRAINT "f1_weekend_season_round_unique" UNIQUE("season","round")
);
--> statement-breakpoint
ALTER TABLE "f1_session" ADD CONSTRAINT "f1_session_event_id_sport_event_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."sport_event"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "f1_session" ADD CONSTRAINT "f1_session_weekend_id_f1_weekend_id_fk" FOREIGN KEY ("weekend_id") REFERENCES "public"."f1_weekend"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "f1_session_result" ADD CONSTRAINT "f1_session_result_session_event_id_f1_session_event_id_fk" FOREIGN KEY ("session_event_id") REFERENCES "public"."f1_session"("event_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "f1_session_result" ADD CONSTRAINT "f1_session_result_driver_id_f1_driver_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."f1_driver"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "f1_session_result" ADD CONSTRAINT "f1_session_result_constructor_id_f1_constructor_id_fk" FOREIGN KEY ("constructor_id") REFERENCES "public"."f1_constructor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "f1_weekend" ADD CONSTRAINT "f1_weekend_circuit_id_f1_circuit_id_fk" FOREIGN KEY ("circuit_id") REFERENCES "public"."f1_circuit"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "f1_session_result_position_unique" ON "f1_session_result" USING btree ("session_event_id","position") WHERE "f1_session_result"."position" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "f1_session_result_driver_id_idx" ON "f1_session_result" USING btree ("driver_id");--> statement-breakpoint
CREATE INDEX "f1_session_result_constructor_id_idx" ON "f1_session_result" USING btree ("constructor_id");--> statement-breakpoint
CREATE INDEX "f1_weekend_circuit_id_idx" ON "f1_weekend" USING btree ("circuit_id");