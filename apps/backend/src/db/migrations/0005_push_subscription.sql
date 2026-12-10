CREATE TABLE "push_subscription" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent" text,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_success_at" timestamp with time zone,
	"consecutive_failures" smallint DEFAULT 0 NOT NULL,
	CONSTRAINT "push_subscription_endpoint_unique" UNIQUE("endpoint"),
	CONSTRAINT "push_subscription_endpoint_check" CHECK ("push_subscription"."endpoint" LIKE 'https://%'),
	CONSTRAINT "push_subscription_p256dh_check" CHECK ("push_subscription"."p256dh" ~ '^[A-Za-z0-9_-]{87}$'),
	CONSTRAINT "push_subscription_auth_check" CHECK ("push_subscription"."auth" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "push_subscription_label_check" CHECK (char_length("push_subscription"."label") BETWEEN 1 AND 64),
	CONSTRAINT "push_subscription_failures_check" CHECK ("push_subscription"."consecutive_failures" >= 0)
);
