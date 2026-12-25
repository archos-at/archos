-- Reverse 0357.
DELETE FROM "platform_skills" WHERE "name" = 'code-mode';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'making-files'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'execute');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'execute', "updated_at" = now() WHERE "name" = 'making-files';
--> statement-breakpoint
DELETE FROM "curated_skill_activations" "old"
  USING "curated_skill_activations" "new"
  WHERE "old"."skill_name" = 'making-files'
    AND "new"."skill_name" = 'execute'
    AND "new"."organization_id" = "old"."organization_id";
--> statement-breakpoint
UPDATE "curated_skill_activations" SET "skill_name" = 'execute' WHERE "skill_name" = 'making-files';
--> statement-breakpoint
UPDATE "skills" SET "name" = 'execute'
  WHERE "origin" = 'platform-clone' AND "name" = 'making-files' AND "cloned_from" = 'making-files'
    AND NOT EXISTS (
      SELECT 1 FROM "skills" "other"
      WHERE "other"."organization_id" = "skills"."organization_id"
        AND "other"."scope" = "skills"."scope"
        AND "other"."project_id" IS NOT DISTINCT FROM "skills"."project_id"
        AND "other"."owner_user_id" IS NOT DISTINCT FROM "skills"."owner_user_id"
        AND "other"."name" = 'execute'
    );
--> statement-breakpoint
UPDATE "skills" SET "cloned_from" = 'execute' WHERE "origin" = 'platform-clone' AND "cloned_from" = 'making-files';
--> statement-breakpoint
UPDATE "platform_skills" SET "description" = $n$Computing a figure or making a file? Runs that work first time.$n$, "metadata" = "metadata" || '{"title":"Computing and files"}'::jsonb
  WHERE "name" = 'execute' AND "description" = $o$Making a Word, Excel, PowerPoint or PDF file, or a chart? Runs that work first time.$o$;
--> statement-breakpoint
DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('execute', 'SKILL.md', $o0$name: making-files
$o0$, $n0$name: execute
$n0$),
      ('execute', 'SKILL.md', $o1$description: Making a Word, Excel, PowerPoint or PDF file, or a chart? Runs that work first time.$o1$, $n1$description: Computing a figure or making a file? Runs that work first time.$n1$),
      ('execute', 'SKILL.md', $o2$title: Making files$o2$, $n2$title: Computing and files$n2$),
      ('execute', 'SKILL.md', $o3$# Making files with script-run

Use `script-run` for every file the office will open, and for the figures in it.
Work over many calls without a file is the skill `code-mode`.$o3$, $n3$# Running code with script-run

Use `script-run` for every figure that has to be computed and for every file the
office will open.$n3$),
      ('execute', 'SKILL.md', $o4$the operations its source calls, and computes on that.$o4$, $n4$the operations it lists in `operations`, and computes on that.$n4$),
      ('execute', 'SKILL.md', $o5$the operations of the door, called from a run | `code-mode` |$o5$, $n5$the operations named in `operations`, called from a run | the `script-run` description |$n5$),
      ('docx', 'SKILL.md', $o6$Read the `making-files` skill first$o6$, $n6$Read the `execute` skill first$n6$),
      ('xlsx', 'SKILL.md', $o7$Read the `making-files` skill first$o7$, $n7$Read the `execute` skill first$n7$),
      ('pptx', 'SKILL.md', $o8$Read the `making-files` skill first$o8$, $n8$Read the `execute` skill first$n8$),
      ('pdf', 'SKILL.md', $o9$Read the `making-files` skill first$o9$, $n9$Read the `execute` skill first$n9$),
      ('pdf', 'SKILL.md', $o10$as the `making-files` skill says$o10$, $n10$as the `execute` skill says$n10$),
      ('execute', 'NOTICE', $o11$The file skills (making-files, document-design$o11$, $n11$The file skills (execute, document-design$n11$),
      ('document-design', 'NOTICE', $o12$The file skills (making-files, document-design$o12$, $n12$The file skills (execute, document-design$n12$),
      ('docx', 'NOTICE', $o13$The file skills (making-files, document-design$o13$, $n13$The file skills (execute, document-design$n13$),
      ('xlsx', 'NOTICE', $o14$The file skills (making-files, document-design$o14$, $n14$The file skills (execute, document-design$n14$),
      ('pptx', 'NOTICE', $o15$The file skills (making-files, document-design$o15$, $n15$The file skills (execute, document-design$n15$),
      ('pdf', 'NOTICE', $o16$The file skills (making-files, document-design$o16$, $n16$The file skills (execute, document-design$n16$)
    ) AS "edit" ("skill", "path", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = edit."path"
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    IF edit."path" = 'SKILL.md' THEN
      WITH "changed" AS (
        UPDATE "platform_skills"
        SET "body" = replace("body", edit."old", edit."new")
        WHERE "name" = edit."skill" AND strpos("body", edit."old") > 0
        RETURNING "id"
      )
      SELECT array_agg("id") INTO found FROM "changed";
      edited := edited || coalesce(found, '{}');
    END IF;
  END LOOP;

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = ANY(edited);

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = "platform_skills"."id"
  )
  WHERE "id" = ANY(edited);

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = ANY(edited);
END
$$;
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("task_definitions"."plan", '{skill}', jsonb_build_object(
      'name', "platform_skills"."name",
      'description', "platform_skills"."description",
      'body', "platform_skills"."body",
      'metadata', "platform_skills"."metadata",
      'origin', 'platform'
    )),
    "updated_at" = now()
FROM "platform_skills"
WHERE "platform_skills"."name" = 'execute'
  AND coalesce("task_definitions"."plan" #>> '{skill,origin}', 'platform') = 'platform'
  AND "task_definitions"."plan" #>> '{skill,name}' = 'making-files';
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("plan", '{prompt}', to_jsonb(regexp_replace("plan" ->> 'prompt', '(^|[[:space:]])/making-files(?![[:alnum:]_/-])', '\1/execute', 'g')))
WHERE ("plan" ->> 'prompt') ~ '(^|[[:space:]])/making-files(?![[:alnum:]_/-])';
