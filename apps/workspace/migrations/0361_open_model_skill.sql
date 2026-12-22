-- 0361: the open-model platform skill (ADR-0206): what an office expects of a
-- colleague in the model a person has open. Delivery 'always'; its text is tuned
-- in Platform -> Skills. Generated through bff/skills/folder.ts; an existing
-- skill of that name is left as it is.
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'open-model',
  $s_e00610d9$Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.$s_e00610d9$,
  $s_ebbff4e6$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about particular elements lights them up. A card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **One or two sentences.** An answer to "how many" also says out of how many: "12 of 17 exterior walls".
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_ebbff4e6$,
  '{"title":"Working in the open model"}'::jsonb,
  true,
  'always',
  'c15c892d252d0e60a7e4f5a60bad7330276789abb6997e3f2096a1bf0ec33426',
  'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'SKILL.md', convert_to($s_f6d1a307$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about particular elements lights them up. A card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **One or two sentences.** An answer to "how many" also says out of how many: "12 of 17 exterior walls".
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_f6d1a307$, 'UTF8'), 1021, 'f6d1a307945b32767a34ee22c9982d3aab4e2d2fee990233ec157f62ef04f501', true
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'c15c892d252d0e60a7e4f5a60bad7330276789abb6997e3f2096a1bf0ec33426'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'c15c892d252d0e60a7e4f5a60bad7330276789abb6997e3f2096a1bf0ec33426'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id" AND "action" = 'import');
