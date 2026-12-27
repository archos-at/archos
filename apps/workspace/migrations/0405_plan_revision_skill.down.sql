-- Reverse 0405. An edit made to the skill in Platform -> Skills goes with them.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'plan-revision';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'plan-revision';
