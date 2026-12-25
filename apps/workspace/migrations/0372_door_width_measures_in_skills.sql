-- 0372: the model-measuring skill told an agent to measure with `clearWidth`, which
-- ifc-measure refuses now that a door's two widths are told apart: `openingWidth`
-- and `passageWidth`.
--
-- Written as 0345 wrote its edit: only the text below is replaced, so an edit
-- made in Platform -> Skills around it is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('ifc-spatial-reasoning', 'SKILL.md', $o0$- `clearWidth` is the structural opening, not the finished clear passage
  width, which is 15 to 25 % smaller.$o0$, $n0$- A door has two widths: `openingWidth` is the structural opening,
  `passageWidth` the clear passage, which is 15 to 25 % smaller. Where the
  passage is undecidable, the opening is only an upper bound.$n0$),
      ('ifc-spatial-reasoning', 'references/chains.md', $o1$`measure: "clearWidth"`$o1$, $n1$`measure: "passageWidth"`$n1$),
      ('ifc-spatial-reasoning', 'references/pitfalls.md', $o2$- **`clearWidth` is the structural clear opening**, projected onto the opening
  plane. A door's clear passage width is measured between the finished frame
  rebates and is 15 to 25 % smaller, so an escape door that is too narrow looks
  wide enough. Put the operator's `caveat` in the answer and call the number
  the structural opening; the provision decides which of the two it requires.
  Without an opening$o2$, $n2$- **`openingWidth` is the structural clear opening**, projected onto the opening
  plane. A door's clear passage width is `passageWidth`: a published
  `ClearWidth`, else the door's overall width less its lining. It is 15 to 25 %
  smaller than the opening, so an escape door that is too narrow looks wide
  enough in the wrong one. Where the passage is undecidable the answer carries
  an upper bound: below the limit the door fails, above it nothing is proven.
  Put the `caveat` in the answer; the provision decides which width it requires.
  Without an opening$n2$)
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
