-- 0375: two sentences of the skills were untrue for an agent at the MCP door.
-- `code-mode` sent it to print an answer to learn its fields, which
-- `describe-operation` states; `making-files` promised that a skill read this
-- turn is in the run, where only one the source names is.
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
    SELECT "skill", "old", "new" FROM (VALUES
      ('code-mode', $o0$Not sure of the shape? Return `Object.keys(answer)` and one row
  first, then write the job.$o0$, $n0$`describe-operation` shows the fields where it can; where it does
  not, return `Object.keys(answer)` and one row first.$n0$),
      ('making-files', $o1$- A skill you read this turn is in the run at `/workspace/skills/<name>/`,
  read-only,$o1$, $n1$- A skill you read this turn (through the door: one the source names by that
  path) is in the run at `/workspace/skills/<name>/`,
  read-only,$n1$)
    ) AS "edit" ("skill", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = 'SKILL.md'
        AND "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = edit."skill")
        AND strpos(convert_from("content", 'UTF8'), edit."old") > 0
      RETURNING "skill_id"
    )
    SELECT array_agg("skill_id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
    WITH "changed" AS (
      UPDATE "platform_skills"
      SET "body" = replace("body", edit."old", edit."new")
      WHERE "name" = edit."skill" AND strpos("body", edit."old") > 0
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
