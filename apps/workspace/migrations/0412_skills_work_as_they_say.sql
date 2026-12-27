-- 0412: five skills told an agent something that fails when it does it.
-- `detail-review` and `detail-returns` wrote a DXF into a folder a run does not
-- have; `model-stamps` numbered the tenth door T-010; `making-files` left DXF and
-- Markdown out of what can be filed; `office-look` asked with a tool only the
-- product's own chat holds.
--
-- Written as 0411 wrote its edit: only the text below is replaced, in the file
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
      ('making-files', $o0$it takes .docx, .xlsx, .pptx, .pdf, .svg and .png.$o0$, $n0$it takes Markdown, .docx, .xlsx, .pptx, .pdf, .svg, .png and .dxf.$n0$),
      ('detail-review', $o1${ layer: "Hinweise" }).bytes` to `/workspace/out/` under a new name.$o1$, $n1${ layer: "Hinweise" }).bytes` to `/workspace/<new name>.dxf`.$n1$),
      ('detail-returns', $o2$`inDxf(bytes, mine, taken).bytes` to `/workspace/out/` under a new name.$o2$, $n2$`inDxf(bytes, mine, taken).bytes` to `/workspace/<new name>.dxf`.$n2$),
      ('model-stamps', $o3$doorNumber: ({ index }) => `T-0${index}`,$o3$, $n3$doorNumber: ({ index }) => `T-${String(index).padStart(2, "0")}`,$n3$),
      ('office-look', $o4$One `ask_user` with one question, before you search: "Do you
  have a file that looks the way you want?", in their language, with `takes_file` and
  one option, "Start without one".$o4$, $n4$Ask one question, before you search: "Do you
  have a file that looks the way you want?", in their language. In ARCHOS's own chat
  that is `ask_user` with `takes_file` and one option, "Start without one"; through the
  door, ask it in your reply.$n4$),
      ('office-look', $o5$  last `ask_user`, "Which one feels like you?",$o5$, $n5$  last question (`ask_user` in ARCHOS's own chat, `ask-person` through the door), "Which one feels like you?",$n5$)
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
