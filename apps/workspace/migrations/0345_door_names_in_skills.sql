-- 0345: a platform skill served over the MCP door names the door's operations,
-- not the tools of ARCHOS's own chat. An outside agent that loaded the PowerPoint,
-- Word, Excel, PDF and drawing skills was told to call `look`, `execute`,
-- `present_draft` and `conversation_draft_file`, which it does not have: they
-- name `document-look`, `script-run`, `conversation-message-change` `act: draft-file`
-- and `document-upload` `as: file` now. `present_draft`, `presence` and `look`'s
-- contact sheet stay, in a sentence that says "in ARCHOS's own chat" beside the
-- way for every other client. The pinned tools `bim_model_query`, `ifc_measure`,
-- `annotation_create`, `annotation_list`, `drawing_measure` and `call_operation`
-- are named by their operation (`bim-model-query`, `ifc-measure`, `annotation-create`,
-- `issue-get` `view: list`, `document-read` `how: measure`, `call-operation`).
-- `bff/skills/served-tool-names.integration.spec.ts` holds every served skill to it.
--
-- Written as 0342 wrote its edit: only the text below is replaced, in the one
-- file it was written in and in the skill's body, so an edit made in
-- Platform -> Skills around it is kept. A file that changed gets its size and
-- sha256 again, its skill a new revision (`folderRevision` in bff/skills/folder.ts:
-- sha256 over "path:sha256" lines in byte order) and a `files` audit row.

DO $$
DECLARE
  edit record;
  found uuid[];
  edited uuid[] := '{}';
BEGIN
  FOR edit IN
    SELECT "skill", "path", "old", "new" FROM (VALUES
      ('execute', 'SKILL.md', $o0$# Running code with execute

Use `execute` for every figure that has to be computed and for every file the
office will open.$o0$, $n0$# Running code with script-run

Use `script-run` for every figure that has to be computed and for every file the
office will open. In ARCHOS's own chat the same run is its `execute` tool, which
also takes `documents` and `data` (below); through the door a run takes `source`,
`input` and `operations`.$n0$),
      ('execute', 'SKILL.md', $o1$- `code` is an ES module whose default export does the work:
  `export default async function () { … }`. Its return value comes back as
  `value`. Nothing is passed in: the run reads its data from files, and the
  code holds only the few figures the person typed.$o1$, $n1$- `source` (`code` in ARCHOS's own chat) is an ES module whose default export does
  the work: `export default async function () { … }`. Its return value comes back as
  `value`. Through the door the default export receives `input`; in ARCHOS's own chat
  nothing is passed in: the run reads its data from files, and the
  code holds only the few figures the person typed.$n1$),
      ('execute', 'SKILL.md', $o2$- A document named in `documents` is at `/workspace/in/<file name>`,$o2$, $n2$- In ARCHOS's own chat, a document named in `documents` is at `/workspace/in/<file name>`,$n2$),
      ('execute', 'SKILL.md', $o3$- A tool result whose report names it for execute (`Data for execute: r3 (…)`)
  goes in with `data: ["r3"]`.$o3$, $n3$- In ARCHOS's own chat, a tool result whose report names it for a run (`Data for execute: r3 (…)`)
  goes in with `data: ["r3"]`.$n3$),
      ('execute', 'SKILL.md', $o4$Compute on that file: a figure retyped into code loses its provenance.$o4$, $n4$Compute on that file: a figure retyped into code loses its provenance.
  Through the door a run has no `documents` or `data`: it reads what it needs through
  the operations it lists in `operations`, and computes on that.$n4$),
      ('execute', 'SKILL.md', $o5$copy it into `code`
  and change the data$o5$, $n5$copy it into the module
  and change the data$n5$),
      ('execute', 'SKILL.md', $o6$| `agent-tools` | the agent's own tools, called from a run | the `execute` tool description |$o6$, $n6$| `agent-tools` | the operations named in `operations`, called from a run | the `script-run` description |$n6$),
      ('execute', 'SKILL.md', $o7$- Show the file the person asked for with `present_draft`, in the run that
  writes it (`await tools.present_draft({ path: "/workspace/<Name>.<ext>" })`)
  or as its own call afterwards. It then appears in the chat, and later runs
  that change it update that card. Working files (data, intermediate parts)
  stay out of the chat.$o7$, $n7$- Show the file the person asked for. In ARCHOS's own chat, `present_draft` does it,
  in the run that writes it (`await tools.present_draft({ path: "/workspace/<Name>.<ext>" })`)
  or as its own call afterwards: it then appears in the chat, and later runs
  that change it update that card. Through the door every file the run writes under
  `/workspace/` comes back with its result, as a resource or, for a large one, a
  download link, and the client shows it. Working files (data, intermediate
  parts) are not shown: in ARCHOS's own chat by not presenting them, through the door by
  returning them in `value` rather than writing them.$n7$),
      ('execute', 'SKILL.md', $o8$- File it into the project with `conversation_draft_file`
  (`body.path`: `/drafts/<Name>.<ext>`) only when the person asks. It takes
  .docx, .xlsx, .pptx, .pdf, .svg and .png. Submitting it for review is a
  separate call, `document-version-change` `act: submit` through `call_operation`, which
  the person confirms.$o8$, $n8$- File it into the project only when the person asks. A draft of ARCHOS's own chat
  is filed with `conversation-message-change` `act: draft-file` (`body.path`:
  `/drafts/<Name>.<ext>`); it takes .docx, .xlsx, .pptx, .pdf, .svg and .png. A file a
  run returned through the door is filed with `document-upload` `as: file`
  (`body.fields.stagedFileId` and `name` for a linked file). Submitting it for review is a
  separate call, `document-version-change` `act: submit` through `call-operation`, which
  the person confirms.$n8$),
      ('document-design', 'SKILL.md', $o9$Look with `look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`): page 1 of a PDF or Word file, the first sheet of a
workbook. A deck is the exception: every slide is looked at, all of them on one
contact sheet (`contact_sheet=true`), and again after the fix, as `pptx`
says.$o9$, $n9$Look with `document-look` (`document`: the stored file's name or id, `page`): page 1 of a PDF or Word file, the first sheet of a
workbook. A draft not filed yet is rendered to a PNG in a run and looked at as that;
in ARCHOS's own chat, `look` also takes the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`). A deck is the exception: every slide is looked at, in
ARCHOS's own chat all of them on one contact sheet (`contact_sheet=true` on
`look`), through the door slide by slide, and again after the fix, as `pptx`
says.$n9$),
      ('docx', 'SKILL.md', $o10$`jszip`. Read `execute` first, and `document-design` before a document others
will read.$o10$, $n10$`jszip`. Read the `execute` skill first, and `document-design` before a document others
will read.$n10$),
      ('xlsx', 'SKILL.md', $o11$Read `execute` first, and
`document-design` before a workbook others will read.$o11$, $n11$Read the `execute` skill first, and
`document-design` before a workbook others will read.$n11$),
      ('pptx', 'SKILL.md', $o12$Read `execute` first, and
`document-design` before a deck others will see.$o12$, $n12$Read the `execute` skill first, and
`document-design` before a deck others will see.$n12$),
      ('pdf', 'SKILL.md', $o13$Read `execute` first in this conversation$o13$, $n13$Read the `execute` skill first in this conversation$n13$),
      ('pdf', 'SKILL.md', $o14$check it as `execute` says$o14$, $n14$check it as the `execute` skill says$n14$),
      ('pptx', 'SKILL.md', $o15$2. **Contact sheet.** `look` with `contact_sheet=true`: up to 16 numbered
   slides per image (`page=17` for more).$o15$, $n15$2. **Contact sheet.** In ARCHOS's own chat, `look` with `contact_sheet=true`: up to 16 numbered
   slides per image (`page=17` for more); through the door, `document-look` slide by slide.$n15$),
      ('pptx', 'SKILL.md', $o16$6. **Hand it over** with `present_draft`, also with a flaw left:$o16$, $n16$6. **Hand it over** (in ARCHOS's own chat, with `present_draft`; through the door, the
   file the run returns), also with a flaw left:$n16$),
      ('reading-drawings', 'SKILL.md', $o17$proposals (`annotation_create`).$o17$, $n17$proposals (`annotation-create`).$n17$),
      ('reading-drawings', 'SKILL.md', $o18$`annotation_create` list it under `notRaised`$o18$, $n18$`annotation-create` list it under `notRaised`$n18$),
      ('reading-drawings', 'SKILL.md', $o19$In the chat an operation runs through `call_operation`, at the door through
`call-operation`. Three have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-read` `how: measure` |
| `annotation_create` (one mark a call) | `annotation-create`, `issue-import` `from: list` (200, all or none) |
| `annotation_list` | `issue-get` `view: list` |$o19$, $n19$An operation runs through `call-operation`, in ARCHOS's own chat as at the door.
Counting is `document-read` `how: measure`; one mark a call is `annotation-create`,
many are `issue-import` `from: list` (200, all or none); the marks of a document are
read with `issue-get` `view: list`.$n19$),
      ('reading-drawings', 'SKILL.md', $o20$the same `link` (chat) or `findingGroupId`
(door). Read `annotation_list` first so nothing is marked twice.$o20$, $n20$the same `link` (`annotation-create`) or `findingGroupId`
(`issue-import`). Read `issue-get` `view: list` first so nothing is marked twice.$n20$),
      ('reading-drawings', 'SKILL.md', $o21$1. `drawing_measure` `count` with$o21$, $n21$1. `document-read` `how: measure` `count` with$n21$),
      ('reading-drawings', 'SKILL.md', $o22$`look` for one clean instance$o22$, $n22$`document-look` for one clean instance$n22$),
      ('reading-drawings', 'SKILL.md', $o23$frame a few
   of those with `presence`.$o23$, $n23$frame a few
   of those on the sheet (in ARCHOS's own chat, with `presence`).$n23$),
      ('reading-drawings', 'SKILL.md', $o24$   `annotation_create`, one call per place.$o24$, $n24$   `annotation-create`, one call per place.$n24$),
      ('reading-drawings', 'references/worked-examples.md', $o25$1. `drawing_measure` `{ operation:$o25$, $n25$1. `document-read` `how: measure` `{ operation:$n25$),
      ('reading-drawings', 'references/worked-examples.md', $o26$2. `look` at the three$o26$, $n26$2. `document-look` at the three$n26$),
      ('reading-drawings', 'references/worked-examples.md', $o27$Frame the two with `presence`.$o27$, $n27$Frame the two on the sheet (in ARCHOS's own chat, with `presence`).$n27$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o28$`bim_model_query`$o28$, $n28$`bim-model-query`$n28$),
      ('ifc-spatial-reasoning', 'SKILL.md', $o29$`ifc_measure`$o29$, $n29$`ifc-measure`$n29$)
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
