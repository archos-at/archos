-- Reverse 0417. ORDER: roll the frontend back first; the newer build reads these tables.
--
-- LOSSY: every server has to be connected and its folders linked again, and documents filed
-- from a server no longer say where they came from. The documents stay.
DROP TABLE IF EXISTS "file_server_keeps";
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_kept_files";
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_call_files";
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_answers";
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_calls";
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_links";
--> statement-breakpoint
DROP FUNCTION IF EXISTS file_server_organization(text);
--> statement-breakpoint
DROP TABLE IF EXISTS "file_servers";
--> statement-breakpoint
DROP FUNCTION IF EXISTS file_server_code_organization(text);
--> statement-breakpoint
DROP TABLE IF EXISTS "file_server_codes";
