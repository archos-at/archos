-- Reverse 0409. An edit made to the skill in Platform -> Skills goes with it.
DELETE FROM "platform_skill_audit" WHERE "actor" = 'migration' AND "skill_name" = 'detail-model-match';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "created_by" = 'migration' AND "name" = 'detail-model-match';
