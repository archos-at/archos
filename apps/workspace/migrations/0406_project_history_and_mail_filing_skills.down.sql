-- Reverse 0406. An edit made to the skills in Platform -> Skills goes with them.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'project-history';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'project-history';
--> statement-breakpoint
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'mail-filing';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'mail-filing';
