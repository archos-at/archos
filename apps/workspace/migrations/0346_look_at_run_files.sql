-- 0346: a platform skill tells an agent on the MCP door how to look at a file a
-- script-run returned. The pptx and document-design skills told it to look at
-- the deck on its draft path with `document-look` `contact_sheet: true`; through
-- the door a run has no conversation, so that answered "no working directory".
-- document-look now takes `run_file`, the `stagedFileId` script-run answers for
-- each file a look can draw, and renders a Word, Excel or PowerPoint file to PDF
-- as a draft's is (`document-get` `view: run-file`).
--
-- Written as 0345 wrote its edit: only the text below is replaced, in the one
-- file it was written in and in the skill's body, so an edit made in
-- Platform -> Skills around it is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('pptx', 'SKILL.md', $o0$2. **Contact sheet.** `document-look` with `contact_sheet: true`:$o0$, $n0$2. **Contact sheet.** `document-look` with `contact_sheet: true` on the deck (its
   draft path in ARCHOS's own chat; through the door, `run_file`: the
   `stagedFileId` script-run answered for the file):$n0$),
      ('document-design', 'SKILL.md', $o1$Look with `document-look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`):$o1$, $n1$Look with `document-look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`), or through the door with `run_file`, the `stagedFileId`
script-run answered for the file:$n1$)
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
