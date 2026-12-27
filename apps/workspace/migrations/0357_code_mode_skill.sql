-- 0357: a skill of its own for work over many calls. `code-mode` says when an
-- agent writes one script instead of calling one operation after another, and
-- how; its description is the trigger and is tuned in Platform -> Skills. The
-- skill for files, `execute` until now, is `making-files`: beside `code-mode`
-- the old name read as the same thing. The old name stays an alias
-- (LEGACY_SKILL_NAMES), and an office's switch, its clone, a task's attached
-- skill and `/execute` in its prompt move along, as 0326 moved them.
--
-- The text is edited as 0345 edited it: only the words below are replaced, so
-- an edit made in Platform -> Skills around them is kept.

DELETE FROM "platform_skills" WHERE "name" = 'execute'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'making-files');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'making-files', "updated_at" = now() WHERE "name" = 'execute';
--> statement-breakpoint
DELETE FROM "curated_skill_activations" "old"
  USING "curated_skill_activations" "new"
  WHERE "old"."skill_name" = 'execute'
    AND "new"."skill_name" = 'making-files'
    AND "new"."organization_id" = "old"."organization_id";
--> statement-breakpoint
UPDATE "curated_skill_activations" SET "skill_name" = 'making-files' WHERE "skill_name" = 'execute';
--> statement-breakpoint
UPDATE "skills" SET "name" = 'making-files'
  WHERE "origin" = 'platform-clone' AND "name" = 'execute' AND "cloned_from" = 'execute'
    AND NOT EXISTS (
      SELECT 1 FROM "skills" "other"
      WHERE "other"."organization_id" = "skills"."organization_id"
        AND "other"."scope" = "skills"."scope"
        AND "other"."project_id" IS NOT DISTINCT FROM "skills"."project_id"
        AND "other"."owner_user_id" IS NOT DISTINCT FROM "skills"."owner_user_id"
        AND "other"."name" = 'making-files'
    );
--> statement-breakpoint
UPDATE "skills" SET "cloned_from" = 'making-files' WHERE "origin" = 'platform-clone' AND "cloned_from" = 'execute';
--> statement-breakpoint
UPDATE "platform_skills" SET "description" = $n$Making a Word, Excel, PowerPoint or PDF file, or a chart? Runs that work first time.$n$, "metadata" = "metadata" || '{"title":"Making files"}'::jsonb
  WHERE "name" = 'making-files' AND "description" = $o$Computing a figure or making a file? Runs that work first time.$o$;
--> statement-breakpoint
DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('making-files', 'SKILL.md', $o0$name: execute
$o0$, $n0$name: making-files
$n0$),
      ('making-files', 'SKILL.md', $o1$description: Computing a figure or making a file? Runs that work first time.$o1$, $n1$description: Making a Word, Excel, PowerPoint or PDF file, or a chart? Runs that work first time.$n1$),
      ('making-files', 'SKILL.md', $o2$title: Computing and files$o2$, $n2$title: Making files$n2$),
      ('making-files', 'SKILL.md', $o3$# Running code with script-run

Use `script-run` for every figure that has to be computed and for every file the
office will open.$o3$, $n3$# Making files with script-run

Use `script-run` for every file the office will open, and for the figures in it.
Work over many calls without a file is the skill `code-mode`.$n3$),
      ('making-files', 'SKILL.md', $o4$the operations it lists in `operations`, and computes on that.$o4$, $n4$the operations its source calls, and computes on that.$n4$),
      ('making-files', 'SKILL.md', $o5$the operations named in `operations`, called from a run | the `script-run` description |$o5$, $n5$the operations of the door, called from a run | `code-mode` |$n5$),
      ('docx', 'SKILL.md', $o6$Read the `execute` skill first$o6$, $n6$Read the `making-files` skill first$n6$),
      ('xlsx', 'SKILL.md', $o7$Read the `execute` skill first$o7$, $n7$Read the `making-files` skill first$n7$),
      ('pptx', 'SKILL.md', $o8$Read the `execute` skill first$o8$, $n8$Read the `making-files` skill first$n8$),
      ('pdf', 'SKILL.md', $o9$Read the `execute` skill first$o9$, $n9$Read the `making-files` skill first$n9$),
      ('pdf', 'SKILL.md', $o10$as the `execute` skill says$o10$, $n10$as the `making-files` skill says$n10$),
      ('making-files', 'NOTICE', $o11$The file skills (execute, document-design$o11$, $n11$The file skills (making-files, document-design$n11$),
      ('document-design', 'NOTICE', $o12$The file skills (execute, document-design$o12$, $n12$The file skills (making-files, document-design$n12$),
      ('docx', 'NOTICE', $o13$The file skills (execute, document-design$o13$, $n13$The file skills (making-files, document-design$n13$),
      ('xlsx', 'NOTICE', $o14$The file skills (execute, document-design$o14$, $n14$The file skills (making-files, document-design$n14$),
      ('pptx', 'NOTICE', $o15$The file skills (execute, document-design$o15$, $n15$The file skills (making-files, document-design$n15$),
      ('pdf', 'NOTICE', $o16$The file skills (execute, document-design$o16$, $n16$The file skills (making-files, document-design$n16$)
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
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("task_definitions"."plan", '{skill}', jsonb_build_object(
      'name', "platform_skills"."name",
      'description', "platform_skills"."description",
      'body', "platform_skills"."body",
      'metadata', "platform_skills"."metadata",
      'origin', 'platform'
    )),
    "updated_at" = now()
FROM "platform_skills"
WHERE "platform_skills"."name" = 'making-files'
  AND coalesce("task_definitions"."plan" #>> '{skill,origin}', 'platform') = 'platform'
  AND "task_definitions"."plan" #>> '{skill,name}' = 'execute';
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("plan", '{prompt}', to_jsonb(regexp_replace("plan" ->> 'prompt', '(^|[[:space:]])/execute(?![[:alnum:]_/-])', '\1/making-files', 'g')))
WHERE ("plan" ->> 'prompt') ~ '(^|[[:space:]])/execute(?![[:alnum:]_/-])';
--> statement-breakpoint
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'code-mode',
  $d$Load this first for any work here that takes more than one call: finding a project and reading from it, going through documents, drawings, rooms, models, issues or people, measuring, counting, comparing, checking or computing. One script does the whole job and answers only the result. Not for a single lookup.$d$,
  $b$# Work in one script

A call after another carries every intermediate list through the conversation.
One script finds, reads side by side, joins and computes, and only what it
returns comes back. Write the whole job as one `script-run` before the first
single call.

## The shape

```js
export default async () => {
  const [project] = (await tools.project_list({ nameContains: "Lindengasse" })).result
  const { documents, nextCursor } = await tools.document_list({ projectId: project.id })
  // read side by side, join, compute
  return { project: project.name, files: documents.map((d) => d.filename), more: nextCursor !== null }
}
```

- `tools.<name>` is an operation with _ for -; its argument is what
  `call-operation` takes as `input`. An input you do not know:
  `describe-operation` first, once per operation, all of them in one step.
- A call resolves to the operation's JSON object, or to `{ result }` for a list
  or a text; a `nextCursor` that is not null means there is more. Not sure of the shape? Return `Object.keys(answer)` and one row
  first, then write the job.
- An operation that answers text hands its rows over as well: `data.content` of
  `drawing-measure` (every room, figure or place of a page), `measurements` of
  `ifc-measure`, `sources` of `knowledge-search`. Compute on those, never on
  figures cut out of the text.
- In ARCHOS's own chat the same run is the `execute` tool: it takes
  `import tools from "agent-tools"` and the tools of that chat by their own
  names, and a call resolves to `{ text, data }` with the rows under
  `data.result`.

## Rules

- Independent reads go through `Promise.all`; where one may fail,
  `Promise.allSettled`, and return what failed with its reason. A run makes at
  most 50 calls in 180 seconds: page or split a longer job.
- Return a small table or object with the ids the next step needs, not whole
  answers. Keep beside each figure its unit, its interval, whether its scale is
  confirmed, and the file and page it came from: the answer quotes them.
- Give every write an `idempotencyKey`, so a second run repeats none of them.
- A destructive operation or a decision only the person makes is refused in a
  script. Return the list, ask the person, then call it on its own.
- A thrown error names the call. Fix the script and run it again; do not finish
  by hand.

A file at the end (Word, Excel, PowerPoint, PDF)? Read `making-files` too: the
same script can write it.$b$,
  '{"agents": "researcher", "title": "Work in one script"}'::jsonb,
  true, 'always', '60c830465875029bc4af7b6b890a953ae8c0c77cbb58b7f971a259e676107b78', 'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'SKILL.md', convert_to($f$---
name: code-mode
description: >-
  Load this first for any work here that takes more than one call: finding a
  project and reading from it, going through documents, drawings, rooms, models,
  issues or people, measuring, counting, comparing, checking or computing. One
  script does the whole job and answers only the result. Not for a single lookup.
metadata:
  agents: researcher
  title: Work in one script
---

# Work in one script

A call after another carries every intermediate list through the conversation.
One script finds, reads side by side, joins and computes, and only what it
returns comes back. Write the whole job as one `script-run` before the first
single call.

## The shape

```js
export default async () => {
  const [project] = (await tools.project_list({ nameContains: "Lindengasse" })).result
  const { documents, nextCursor } = await tools.document_list({ projectId: project.id })
  // read side by side, join, compute
  return { project: project.name, files: documents.map((d) => d.filename), more: nextCursor !== null }
}
```

- `tools.<name>` is an operation with _ for -; its argument is what
  `call-operation` takes as `input`. An input you do not know:
  `describe-operation` first, once per operation, all of them in one step.
- A call resolves to the operation's JSON object, or to `{ result }` for a list
  or a text; a `nextCursor` that is not null means there is more. Not sure of the shape? Return `Object.keys(answer)` and one row
  first, then write the job.
- An operation that answers text hands its rows over as well: `data.content` of
  `drawing-measure` (every room, figure or place of a page), `measurements` of
  `ifc-measure`, `sources` of `knowledge-search`. Compute on those, never on
  figures cut out of the text.
- In ARCHOS's own chat the same run is the `execute` tool: it takes
  `import tools from "agent-tools"` and the tools of that chat by their own
  names, and a call resolves to `{ text, data }` with the rows under
  `data.result`.

## Rules

- Independent reads go through `Promise.all`; where one may fail,
  `Promise.allSettled`, and return what failed with its reason. A run makes at
  most 50 calls in 180 seconds: page or split a longer job.
- Return a small table or object with the ids the next step needs, not whole
  answers. Keep beside each figure its unit, its interval, whether its scale is
  confirmed, and the file and page it came from: the answer quotes them.
- Give every write an `idempotencyKey`, so a second run repeats none of them.
- A destructive operation or a decision only the person makes is refused in a
  script. Return the list, ask the person, then call it on its own.
- A thrown error names the call. Fix the script and run it again; do not finish
  by hand.

A file at the end (Word, Excel, PowerPoint, PDF)? Read `making-files` too: the
same script can write it.
$f$, 'UTF8'), 2868, '060cc01848be1afba3d4d328cf96a0dba940831f45f1d5dbda5bfe528e5f9de2', true
FROM "platform_skills"
WHERE "name" = 'code-mode' AND "revision" = '60c830465875029bc4af7b6b890a953ae8c0c77cbb58b7f971a259e676107b78'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id");
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'code-mode' AND "revision" = '60c830465875029bc4af7b6b890a953ae8c0c77cbb58b7f971a259e676107b78'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id" AND "action" = 'import');
