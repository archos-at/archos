-- 0431: two skills left out part of the open model without a word.
-- plan-revision read only the first page of a long answer, so walls of a large story were missing and showed as removed.
-- build-up-catalogue asked shells for the surface of a wall. Archicad calls it `referenceSurface`, so shells had no area.
-- Only a skill as 0404 and 0428 left it is edited, one a person changed is left whole.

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
    ('build-up-catalogue', '52d2d68fa9724b0cf0fc2b9e6943c1462ad6b2a5dd7e832146e3ce89d932ee0e'),
    ('plan-revision', '865723243f88211eb70446ec90fe8504091227ce455115669fb16c77258029f2')
  );

  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('build-up-catalogue', 'scripts/model.js', $o1$Roof: "topSurface", Shell: "referenceSideSurface" };$o1$, $n1$Roof: "topSurface", Shell: "referenceSurface" };$n1$),
      ('build-up-catalogue', 'scripts/sample.js', $o2$const COMPOSITES = [$o2$, $n2$const SURFACE = { Wall: "referenceSideSurface", Slab: "topSurface", Roof: "topSurface", Shell: "referenceSurface" };
const COMPOSITES = [$n2$),
      ('build-up-catalogue', 'scripts/sample.js', $o3${ [type === "Wall" ? "referenceSideSurface" : "topSurface"]: area }$o3$, $n3${ [SURFACE[type]]: area }$n3$),
      ('plan-revision', 'scripts/read-model.js', $o4$  const call = async (name, args) => (await read({ view: "call", name, arguments: args })).answer;
$o4$, $n4$  const call = async (name, args) => (await read({ view: "call", name, arguments: args })).answer;
  const answersFor = async (guids, name, list) => {
    const input = { view: "call", name, arguments: { elements: ids(guids) } };
    const found = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      found.push(...page.answer[list]);
      if (!page.nextPageToken) break;
    }
    if (found.length !== guids.length) throw new Error(`${name} answered for ${found.length} of ${guids.length} elements. A plan without the others would show changes that are none.`);
    return found;
  };
$n4$),
      ('plan-revision', 'scripts/read-model.js', $o5$    const { detailsOfElements } = await call("elements_get_details_of_elements", { elements: ids(guids) });
    detailsOfElements.forEach($o5$, $n5$    (await answersFor(guids, "elements_get_details_of_elements", "detailsOfElements")).forEach($n5$),
      ('plan-revision', 'scripts/read-model.js', $o6$    const input = { view: "call", name: "elements_get3_d_geometry_of_elements", arguments: { elements: ids(part.map(({ guid }) => guid)) } };
    const solids = [];
    for (let page = await read(input); ; page = await read({ ...input, pageToken: page.nextPageToken })) {
      solids.push(...page.answer.geometries3D);
      if (!page.nextPageToken) break;
    }
    if (solids.length !== part.length) throw new Error(`Archicad gave the solids of ${solids.length} of ${part.length} elements. A plan without the others would show changes that are none.`);
$o6$, $n6$    const solids = await answersFor(part.map(({ guid }) => guid), "elements_get3_d_geometry_of_elements", "geometries3D");
$n6$),
      ('plan-revision', 'scripts/read-model.js', $o7$(await call("elements_get_quantities_of_elements", { elements: ids(zones.map(({ guid }) => guid)) })).quantitiesOfElements$o7$, $n7$await answersFor(zones.map(({ guid }) => guid), "elements_get_quantities_of_elements", "quantitiesOfElements")$n7$)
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
