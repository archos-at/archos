-- Reverse 0361. An edit made to the skill in Platform -> Skills goes with it.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'open-model';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'open-model';
