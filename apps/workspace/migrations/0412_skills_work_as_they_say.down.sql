-- Reverse 0412.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "old", "new" FROM (VALUES
      ('making-files', $o0$it takes Markdown, .docx, .xlsx, .pptx, .pdf, .svg, .png and .dxf.$o0$, $n0$it takes .docx, .xlsx, .pptx, .pdf, .svg and .png.$n0$),
      ('detail-review', $o1${ layer: "Hinweise" }).bytes` to `/workspace/<new name>.dxf`.$o1$, $n1${ layer: "Hinweise" }).bytes` to `/workspace/out/` under a new name.$n1$),
      ('detail-returns', $o2$`inDxf(bytes, mine, taken).bytes` to `/workspace/<new name>.dxf`.$o2$, $n2$`inDxf(bytes, mine, taken).bytes` to `/workspace/out/` under a new name.$n2$),
      ('model-stamps', $o3$doorNumber: ({ index }) => `T-${String(index).padStart(2, "0")}`,$o3$, $n3$doorNumber: ({ index }) => `T-0${index}`,$n3$),
      ('office-look', $o4$Ask one question, before you search: "Do you
  have a file that looks the way you want?", in their language. In ARCHOS's own chat
  that is `ask_user` with `takes_file` and one option, "Start without one"; through the
  door, ask it in your reply.$o4$, $n4$One `ask_user` with one question, before you search: "Do you
  have a file that looks the way you want?", in their language, with `takes_file` and
  one option, "Start without one".$n4$),
      ('office-look', $o5$  last question (`ask_user` in ARCHOS's own chat, `ask-person` through the door), "Which one feels like you?",$o5$, $n5$  last `ask_user`, "Which one feels like you?",$n5$)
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
