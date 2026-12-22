-- 0361: the open-model platform skill (ADR-0206): what an office expects of a
-- colleague in the model a person has open. Delivery 'always'; its text is tuned
-- in Platform -> Skills. Generated through bff/skills/folder.ts; an existing
-- skill of that name is left as it is.
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'open-model',
  $s_e00610d9$Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.$s_e00610d9$,
  $s_d2c5239a$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about particular elements lights them up. A card brings its own picture.
- **One wish, one card.** The card is the question. Ask only when a name in the request is not in the model.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **One or two sentences.** When you count, count the whole as well: "12 of 17 exterior walls". The card itself says that nothing is applied yet.
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_d2c5239a$,
  '{"title":"Working in the open model"}'::jsonb,
  true,
  'always',
  'c102c5a6d9827ba5244902b383269d5f216ba12d13843fda9568ecf5a22405a5',
  'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'SKILL.md', convert_to($s_3f2aadae$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about particular elements lights them up. A card brings its own picture.
- **One wish, one card.** The card is the question. Ask only when a name in the request is not in the model.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **One or two sentences.** When you count, count the whole as well: "12 of 17 exterior walls". The card itself says that nothing is applied yet.
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_3f2aadae$, 'UTF8'), 913, '3f2aadae4cba4f575a6308d020a6c2206134f4cdf69fb19fd35de9632deb09ee', true
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'c102c5a6d9827ba5244902b383269d5f216ba12d13843fda9568ecf5a22405a5'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'c102c5a6d9827ba5244902b383269d5f216ba12d13843fda9568ecf5a22405a5'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id" AND "action" = 'import');
