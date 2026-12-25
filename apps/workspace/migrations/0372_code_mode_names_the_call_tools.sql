-- 0372: stored skills name what a client really holds (ADR-0233). The MCP door
-- no longer lists `call-operation`: it lists `read-operation`, `change-operation`
-- and `delete-operation`, and a script that only reads runs in `script-read`.
-- ARCHOS's own chat keeps one tool, so a skill both read names the operation and
-- not the tool.
--
-- Written as 0345 wrote its edit: only the text below is replaced, in the file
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
      ('code-mode', $o0$Write the whole job as one `script-run` before the first
single call.$o0$, $n0$Write the whole job as one script before the first
single call: `script-read` when it only reads, else `script-run`.$n0$),
      ('code-mode', $o1$its argument is what
  `call-operation` takes as `input`.$o1$, $n1$its argument is the
  operation's `input`.$n1$),
      ('reading-drawings', $o2$An operation runs through `call-operation`, in ARCHOS's own chat as at the door.$o2$, $n2$Operations are named here by what they are called, in ARCHOS's own chat as at the door.$n2$),
      ('making-files', $o3$`document-version-change` `act: submit` through `call-operation`, which$o3$, $n3$`document-version-change` `act: submit`, which$n3$)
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
