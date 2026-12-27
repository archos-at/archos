-- Reverse 0278. Lossy: the seeded skills, their files and their audit go; the
-- dropped office decisions and the skills detached from task definitions do
-- not come back.

DELETE FROM "platform_skill_audit"
WHERE "actor" = 'migration'
  AND "skill_name" IN ('execute', 'office-design', 'office-word', 'office-excel', 'office-powerpoint', 'office-pdf', 'ifc-spatial-reasoning', 'excalidraw-sketch');
--> statement-breakpoint
DELETE FROM "platform_skills"
WHERE "created_by" = 'migration'
  AND "name" IN ('execute', 'office-design', 'office-word', 'office-excel', 'office-powerpoint', 'office-pdf', 'ifc-spatial-reasoning', 'excalidraw-sketch');
