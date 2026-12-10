-- Default routing of every notification type to every channel (features/notifications.md "Default routing").
INSERT INTO "notification_preference" ("type", "channel", "enabled") VALUES
	('morning_brief', 'web_push', true),
	('morning_brief', 'telegram', true),
	('deadline_reminder', 'web_push', true),
	('deadline_reminder', 'telegram', true),
	('football_kickoff', 'web_push', true),
	('football_kickoff', 'telegram', false),
	('football_result', 'web_push', false),
	('football_result', 'telegram', true),
	('f1_session_start', 'web_push', true),
	('f1_session_start', 'telegram', false),
	('f1_result', 'web_push', false),
	('f1_result', 'telegram', true),
	('budget_limit', 'web_push', true),
	('budget_limit', 'telegram', true),
	('system', 'web_push', false),
	('system', 'telegram', true);
--> statement-breakpoint
-- Default lead times of sports reminders (DATA-MODEL.md "event_reminder_rule").
INSERT INTO "event_reminder_rule" ("sport", "f1_session_type", "minutes_before") VALUES
	('football', NULL, 60),
	('f1', 'qualifying', 30),
	('f1', 'sprint_qualifying', 30),
	('f1', 'sprint', 30),
	('f1', 'race', 30),
	('f1', 'race', 120);
