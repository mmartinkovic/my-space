-- Football competitions in scope (DATA-SOURCES.md §2); ids from the football-data.org lookup tables.
INSERT INTO "competition" ("sport", "provider", "external_id", "code", "name", "followed") VALUES
	('football', 'football_data', '2021', 'PL', 'Premier League', true),
	('football', 'football_data', '2014', 'PD', 'Primera Division', true),
	('football', 'football_data', '2001', 'CL', 'UEFA Champions League', true);
