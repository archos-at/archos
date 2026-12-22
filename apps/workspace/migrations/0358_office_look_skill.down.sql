-- Reverse 0358. Lossy: the skill, its file and its audit go; an edit made to it in
-- Platform -> Skills goes with them. A task that attached it keeps its own snapshot.

DELETE FROM "platform_skill_audit"
WHERE "actor" = 'migration'
  AND "skill_name" = 'office-look';
--> statement-breakpoint
DELETE FROM "platform_skills"
WHERE "created_by" = 'migration'
  AND "name" = 'office-look';
