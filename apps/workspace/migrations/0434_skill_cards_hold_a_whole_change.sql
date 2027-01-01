-- 0434: two skills split a change after 500 elements, though one card holds as many as a change takes. A set still holds 500.
-- Only a skill as 0428 and 0431 left it is edited, one a person changed is left whole.

DO $$
DECLARE
  seeded uuid[];
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  SELECT coalesce(array_agg("id"), '{}') INTO seeded
  FROM "platform_skills"
  WHERE ("name", "revision") IN (
    ('build-up-catalogue', '9546f6652ed8ce0bb69f1f64e0858a3d53b3e365d1c23501d2e3e2d4f03b4219'),
    ('detail-model-match', '00949fd368b53f918e3e93ee055b0551bb06479e97c8cb06edfbe80bbbbcb816')
  );

  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('build-up-catalogue', 'scripts/correction.js', $o1$const PER_CARD = 500;
$o1$, $n1$const PER_CARD = 2000;
const PER_SET = 500;
$n1$),
      ('build-up-catalogue', 'scripts/correction.js', $o2$"one card holds 500 elements: the rest comes with the next one"$o2$, $n2$`one card holds ${PER_CARD} elements: the rest comes with the next one`$n2$),
      ('build-up-catalogue', 'scripts/correction.js', $o3$    if (guids.length) sets.push({ property: NAME, value: name, guids });
$o3$, $n3$    for (let at = 0; at < guids.length; at += PER_SET) sets.push({ property: NAME, value: name, guids: guids.slice(at, at + PER_SET) });
$n3$),
      ('detail-model-match', 'scripts/adjust.js', $o4$const PER_CARD = 500;
$o4$, $n4$const PER_CARD = 2000;
const PER_SET = 500;
$n4$),
      ('detail-model-match', 'scripts/adjust.js', $o5$"one card holds 500 elements, the rest comes with the next one"$o5$, $n5$`one card holds ${PER_CARD} elements, the rest comes with the next one`$n5$),
      ('detail-model-match', 'scripts/adjust.js', $o6$sets: [{ property: COMPOSITE, value: name, guids: kept }] }, left };$o6$, $n6$sets: setsOf(kept, name) }, left };$n6$),
      ('detail-model-match', 'scripts/adjust.js', $o7$const keysOf = (parts)$o7$, $n7$const setsOf = (guids, value) => Array.from({ length: Math.ceil(guids.length / PER_SET) }, (_, index) => ({ property: COMPOSITE, value, guids: guids.slice(index * PER_SET, (index + 1) * PER_SET) }));
const keysOf = (parts)$n7$)
    ) AS "edit" ("skill", "path", "old", "new")
  LOOP
    WITH "changed" AS (
      UPDATE "platform_skill_files"
      SET "content" = convert_to(replace(convert_from("content", 'UTF8'), edit."old", edit."new"), 'UTF8')
      WHERE "is_text"
        AND "path" = edit."path"
        AND "skill_id" = ANY(seeded)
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
        WHERE "id" = ANY(seeded) AND "name" = edit."skill" AND strpos("body", edit."old") > 0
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
