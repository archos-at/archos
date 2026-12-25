-- 0372: the code-mode skill names the tools the MCP door lists (ADR-0233).
-- `call-operation` is now `read-operation`, `change-operation` and
-- `delete-operation`, and a script that only reads runs in `script-read`.
--
-- Written as 0346 wrote its edit: only the text below is replaced, in the file
-- and in the skill's body, so an edit made in Platform -> Skills around it is
-- kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "old", "new" FROM (VALUES
      ($o0$Write the whole job as one `script-run` before the first
single call.$o0$, $n0$Write the whole job as one script before the first
single call: `script-read` when it only reads, else `script-run`.$n0$),
      ($o1$its argument is what
  `call-operation` takes as `input`.$o1$, $n1$its argument is what
  `read-operation`, `change-operation` or `delete-operation` takes as `input`.$n1$)
    ) AS "edit" ("old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = 'SKILL.md'
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'code-mode')
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    WITH "changed" AS (
      UPDATE "platform_skills"
      SET "body" = replace("body", edit."old", edit."new")
      WHERE "name" = 'code-mode' AND strpos("body", edit."old") > 0
      RETURNING "id"
    )
    SELECT array_agg("id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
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
