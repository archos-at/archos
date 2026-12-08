-- Reverse 0308. ORDER: roll the frontend back first; its ARCHOS template
-- "Dateien abgleichen" attaches this skill. Lossy: the skill, its files and its
-- audit go; an edit made to it in Platform -> Skills goes with them. A task that
-- attached it keeps its own snapshot of the skill.

DELETE FROM "platform_skill_audit"
WHERE "actor" = 'migration'
  AND "skill_name" = 'listen-abgleich';
--> statement-breakpoint
DELETE FROM "platform_skills"
WHERE "created_by" = 'migration'
  AND "name" = 'listen-abgleich';
