-- Reverse 0404. An edit made to the skill in Platform -> Skills goes with them.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'build-up-catalogue';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'build-up-catalogue';
