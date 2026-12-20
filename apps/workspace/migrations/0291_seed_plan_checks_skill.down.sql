-- Reverse 0291. Lossy: the skill, its files and its audit go; an edit made to it
-- in Platform -> Skills goes with them.

DELETE FROM "platform_skill_audit"
WHERE "actor" = 'migration'
  AND "skill_name" = 'plan-checks';
--> statement-breakpoint
DELETE FROM "platform_skills"
WHERE "created_by" = 'migration'
  AND "name" = 'plan-checks';
