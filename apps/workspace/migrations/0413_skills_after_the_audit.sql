-- 0413: what an audit of the skills on real tasks found.
-- `ifc-spatial-reasoning` carried the room heights of one test model as its
-- example, so an answer could take them for the model at hand.
-- `reading-drawings` was not picked when somebody asked which open marks a new
-- index settles, and its examples addressed the person informally and asked in
-- the reply, both against the agent's own instructions. `excalidraw-sketch`
-- spoke of a trace the agent never sees.
--
-- Written as 0412 wrote its edit: only the text below is replaced, so an edit
-- made in Platform -> Skills around it is kept.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('ifc-spatial-reasoning', 'SKILL.md', $o0$  value put in its place without comment reads like a measurement: that is how
  an answer once gave 3.00 m for rooms that measure 2.70 m.$o0$, $n0$  value put in its place without comment reads like a measurement.$n0$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o1$"How high is the attic" names one room and means three. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. On a test model, one survey of `clearHeight` over the attic
returned three rooms: a stair corridor at 1.847 m and two attic rooms at
0.872 m, while the 79 rooms of the four storeys below are all 2.700 m.
Measuring one room and generalising reports 2.70 m, correctly measured, and the
rooms that matter are missing. A survey of the whole building measures the
first 50 of its 82 rooms and says that 82 matched: one survey per storey
reaches them all.$o1$, $n1$"How high is the attic" names one room and means every room up there. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. Measuring one room and generalising gives a figure that is
measured correctly and leaves out the rooms that matter. A survey measures the
first 50 elements of its selection and says how many matched: one survey per
storey reaches them all.$n1$),
      ('reading-drawings', 'SKILL.md', $o2$description: A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.$o2$, $n2$description: Comparing a new index of a plan, seeing which open marks it or a site photo settles, counting an element on a drawing, or finding a sheet and its current index? What the drawings say, with what was not read.$n2$),
      ('reading-drawings', 'references/worked-examples.md', $o3$5. Reply by verdict and ask: "Nr. 3 sieht behoben aus: soll ich sie
   erledigen? Nr. 5 und 7 übernehme ich auf Index C, wenn du willst; Nr. 9
   konnte ich nicht prüfen, Seite 4 fehlt in Index C."$o3$, $n3$5. Reply by verdict: "Nr. 3 sieht in Index C behoben aus, Nr. 5 ist offen, und
   bei Nr. 7 hat sich die Stelle geändert. Nr. 9 konnte ich nicht prüfen:
   Seite 4 fehlt in Index C." Ask whether to resolve no. 3 and to carry no. 5
   and 7 over (in ARCHOS's own chat with `ask_user`).$n3$),
      ('reading-drawings', 'references/worked-examples.md', $o4$3. Reply: "45 Steckdosen, dazu 2 Doppelsteckdosen, die du prüfen solltest;
   eine Datendose habe ich nicht gezählt."$o4$, $n4$3. Reply: "45 Steckdosen, dazu 2 Doppelsteckdosen, die Sie prüfen sollten;
   eine Datendose habe ich nicht gezählt."$n4$),
      ('reading-drawings', 'references/worked-examples.md', $o5$2. Reply: "Das Foto zeigt Nr. 12 (Geländer Stiege 2) als behoben, Nr. 4 ist
   darauf nicht eindeutig. Soll ich Nr. 12 erledigen?"$o5$, $n5$2. Reply: "Das Foto zeigt Nr. 12 (Geländer Stiege 2) als behoben, Nr. 4 ist
   darauf nicht eindeutig." Ask whether to resolve no. 12 (in ARCHOS's own chat
   with `ask_user`).$n5$),
      ('excalidraw-sketch', 'SKILL.md', $o6$A label such as "Living 30 m²" is counted
on the trace as a sketch claiming a measurement.$o6$, $n6$A label such as "Living 30 m²" claims a
measurement.$n6$)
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
    WITH "changed" AS (
      UPDATE "platform_skills"
      SET "body" = replace("body", edit."old", edit."new")
      WHERE edit."path" = 'SKILL.md' AND "name" = edit."skill" AND strpos("body", edit."old") > 0
      RETURNING "id"
    )
    SELECT array_agg("id") INTO found FROM "changed";
    edited := edited || coalesce(found, '{}');
  END LOOP;

  UPDATE "platform_skills"
  SET "description" = $new$Comparing a new index of a plan, seeing which open marks it or a site photo settles, counting an element on a drawing, or finding a sheet and its current index? What the drawings say, with what was not read.$new$
  WHERE "name" = 'reading-drawings' AND "description" = $old$A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.$old$;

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
