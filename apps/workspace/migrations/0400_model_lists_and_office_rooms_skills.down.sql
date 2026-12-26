-- Reverse 0400. An edit made to the skills in Platform -> Skills goes with them.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'model-lists';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'model-lists';
--> statement-breakpoint
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'office-rooms';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'office-rooms';
