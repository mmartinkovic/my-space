CREATE TABLE "telegram_update" (
	"update_id" bigint PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "telegram_update_id_check" CHECK ("telegram_update"."update_id" > 0)
);
