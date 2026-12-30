-- 0424: the platform skill on reading a building model claims no budget of rounds.
-- A turn is bounded by its tool calls and its input tokens, and each round says how
-- much is left; calls sent together each count, they only take less time.
-- Written as 0399 wrote its edit, so a text a person changed in Platform -> Skills is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('ifc-spatial-reasoning', 'SKILL.md', $o1$they leave out: the round budget, one call$o1$, $n1$they leave out: what to ask together, one call$n1$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o2$## The budget is rounds

After a fixed number of rounds the agent stops calling tools and answers from
what it has. A round is everything sent at once and costs one, however many
calls it holds, hits or not. Loading this skill was a round.

- Ask broadly in one round: `survey`, `element_profile` and `briefing` side by
  side cost what one of them costs.
$o2$, $n2$## Ask together

Calls sent at once run side by side, so several take about as long as one.

- Ask broadly at once: send `survey`, `element_profile` and `briefing` side by
  side.
$n2$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o3$- If the budget does not reach the measurement, say in the answer which
  measurement is missing$o3$, $n3$- If a measurement did not run, say in the answer which
  measurement is missing$n3$),
      ('ifc-spatial-reasoning', 'references/chains.md', $o4$for `angle_deg` and `swivel_deg`.
   Fetching it costs a round.$o4$, $n4$for `angle_deg` and `swivel_deg`.$n4$)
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
