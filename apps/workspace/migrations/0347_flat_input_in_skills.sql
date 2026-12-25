-- 0347: a platform skill shows a call the way the door does, with every field at
-- the top of `input`. The drawing, model and run skills still showed
-- `{ params, query, body }` and `body.op`. Two examples that left out the
-- document, or named it by its file name, name its id now.
-- `bff/skills/served-tool-names.integration.spec.ts` holds every served skill to it.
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
      ('reading-drawings', 'references/worked-examples.md', $o0$inputs are
`{ params, query, body }` as `describe-operation` shows them. Replies are in
the person's language;$o0$, $n0$inputs are
flat, as `describe-operation` shows them. Replies are in
the person's language;$n0$),
      ('reading-drawings', 'references/worked-examples.md', $o1$`view: sheets` with `query.drawingNumber`, then ask$o1$, $n1$`view: sheets` with `drawingNumber`, then ask$n1$),
      ('reading-drawings', 'references/worked-examples.md', $o2$`{ body: { older, linked: true } }`$o2$, $n2$`{ id: <C>, older: <B>, linked: true }`$n2$),
      ('reading-drawings', 'references/worked-examples.md', $o3$`{ params: { id: <C> }, body: { older: <B>, page: 1 } }`$o3$, $n3$`{ id: <C>, older: <B>, page: 1 }`$n3$),
      ('reading-drawings', 'references/worked-examples.md', $o4$`{ params: { id: <C> }, body: { older: <B> } }`$o4$, $n4$`{ id: <C>, older: <B> }`$n4$),
      ('reading-drawings', 'references/worked-examples.md', $o5$`{ params: { annotationId: "3" },
   body: { status: "resolved",
   note: "In Index C behoben: Brüstung auf 1,00 m kotiert." } }`$o5$, $n5$`{ id: <C>, annotationId: "3",
   status: "resolved",
   note: "In Index C behoben: Brüstung auf 1,00 m kotiert." }`$n5$),
      ('reading-drawings', 'references/worked-examples.md', $o6$`{ params: { id: <doc> },
   body: { annotations: [ … 45 regions, each `kind` `hint`, `finding` `met` … ],
   findingGroupId: <uuid> } }`$o6$, $n6$`{ id: <doc>,
   annotations: [ … 45 regions, each `kind` `hint`, `finding` `met` … ],
   findingGroupId: <uuid> }`$n6$),
      ('reading-drawings', 'references/worked-examples.md', $o7$`{ params: { id: <photo> } }`$o7$, $n7$`{ id: <photo> }`$n7$),
      ('reading-drawings', 'references/worked-examples.md', $o8$`{ params: { id: "2OG_Grundriss.pdf",
   annotationId: "12" }, body: { status: "resolved", note: "Laut
   Baustellenfoto vom 03.12. behoben." } }`$o8$, $n8$`{ id: <doc>,
   annotationId: "12", status: "resolved", note: "Laut
   Baustellenfoto vom 03.12. behoben." }`$n8$),
      ('reading-drawings', 'references/worked-examples.md', $o9$`{ params: { id: <project> }, query: { drawingNumber: "A-101" } }`$o9$, $n9$`{ id: <project>, drawingNumber: "A-101" }`$n9$),
      ('reading-drawings', 'references/worked-examples.md', $o10$`query: { kind: "drawing" }`$o10$, $n10$`kind: "drawing"`$n10$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o11$| How many, which, what value the file holds | `bim-model-query`, `body.op`:$o11$, $n11$| How many, which, what value the file holds | `bim-model-query`, `op`:$n11$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o12$| Room schedule, quantities by material | `bim-model-query`, `body.op`:$o12$, $n12$| Room schedule, quantities by material | `bim-model-query`, `op`:$n12$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o13$| How complete the model is, what changed | `bim-model-query`, `body.op`:$o13$, $n13$| How complete the model is, what changed | `bim-model-query`, `op`:$n13$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o14$`params.modelId`$o14$, $n14$`modelId`$n14$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o15$`body.op: "compliance"`$o15$, $n15$`op: "compliance"`$n15$),
      ('execute', 'SKILL.md', $o16$(`body.path`:
  `/drafts/$o16$, $n16$(`path`:
  `/drafts/$n16$),
      ('execute', 'SKILL.md', $o17$(`body.fields.stagedFileId` and `name`$o17$, $n17$(`fields.stagedFileId` and `name`$n17$)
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
