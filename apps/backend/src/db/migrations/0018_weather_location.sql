CREATE TABLE "weather_location" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"latitude" numeric(8, 5) NOT NULL,
	"longitude" numeric(8, 5) NOT NULL,
	"sort_order" smallint NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"show_in_brief" boolean DEFAULT false NOT NULL,
	CONSTRAINT "weather_location_name_unique" UNIQUE("name"),
	CONSTRAINT "weather_location_sort_order_unique" UNIQUE("sort_order"),
	CONSTRAINT "weather_location_latitude_check" CHECK ("weather_location"."latitude" BETWEEN -90 AND 90),
	CONSTRAINT "weather_location_longitude_check" CHECK ("weather_location"."longitude" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "weather_location_is_primary_unique" ON "weather_location" USING btree ("is_primary") WHERE "weather_location"."is_primary";