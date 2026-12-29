-- Reverse 0418. An edit made to the skill in Platform -> Skills goes with it.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'office-server-files';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'office-server-files';
