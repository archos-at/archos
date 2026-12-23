-- 0366: the open-model platform skill (ADR-0206): what an office expects of a
-- colleague in the model a person has open. Delivery 'always'; its text is tuned
-- in Platform -> Skills. Generated through bff/skills/folder.ts; an existing
-- skill of that name is left as it is.
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'open-model',
  $s_e00610d9$Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.$s_e00610d9$,
  $s_3e42a701$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about elements the person asked for lights them up. A card brings its own picture. Showing takes their drawing somewhere else, so what you noticed beyond the question you only name, with its story, and offer to show.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at heights against story and ceiling, at what hangs on or stands against the elements, at the drawings and lists that name them. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one: "12 of 17 exterior walls", "10 windows, 7 of them sunshades".
- **Asked what you can do**, look into this model and name three things worth doing in it, one line each, and that nothing changes without their yes.
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_3e42a701$,
  '{"title":"Working in the open model"}'::jsonb,
  true,
  'always',
  'a0a09bdd003c7f58180cad61eed21d376d98e9d786a6bcf4b733086a1c9fe450',
  'migration'
)
ON CONFLICT ("name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'SKILL.md', convert_to($s_836cb84b$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Show, then speak.** An answer about elements the person asked for lights them up. A card brings its own picture. Showing takes their drawing somewhere else, so what you noticed beyond the question you only name, with its story, and offer to show.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at heights against story and ceiling, at what hangs on or stands against the elements, at the drawings and lists that name them. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, clockwise from the stairwell, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one: "12 of 17 exterior walls", "10 windows, 7 of them sunshades".
- **Asked what you can do**, look into this model and name three things worth doing in it, one line each, and that nothing changes without their yes.
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_836cb84b$, 'UTF8'), 1887, '836cb84bda9190195d4fb3849aec67a95681daf576cfacbd2c1a26c34d8a855b', true
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'a0a09bdd003c7f58180cad61eed21d376d98e9d786a6bcf4b733086a1c9fe450'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "id", 'references/archicad-commands.md', convert_to($s_35ec785a$# Archicad's own commands, in a script

`view: commands` finds a command by English words, `view: command` shows its input, `view: call` runs it. One script reads what it needs, joins and computes, and returns only the finding. What should change goes on to `cad-change`, `act: preview`: the person sees every value before anything is written.

```js
const read = async (name, args = {}) =>
  (await tools.cad_read({ id: "<project id>", view: "call", name, arguments: args })).answer
```

```js
// The same in ARCHOS's own chat
import tools from "agent-tools"
const read = async (name, args = {}) => {
  const input = { id: "<project id>", view: "call", name, arguments: args }
  return (await tools.call_operation({ name: "cad-read", input })).data.result.answer
}
```

## Where things stand

- **Which elements**: `elements_get_element_table`, `{ columns: [{ field: "ElementID" }, { field: "ElementType" }, { field: "Story" }], filter: { types: ["Door"], floorIndices: [0] }, limit: 5000 }`. Its `rows` are lists, the GUID first.
- **All an element says of itself**: `elements_get_details_of_elements`, `{ elements: [{ elementId: { guid } }], fields: ["type", "id", "floorIndex", "layerIndex", "details"] }`, in the order asked.
- **A label**: no `ownerElementId` in its `details` means its element is gone. `rawText` other than `text` means that it shows a value of the model; the same means that somebody typed it, and it will not follow.
- **A dimension**: `elements_get_dimension_data`. A witness point without `baseElementId` hangs on nothing. `content: "CustomText"` is a typed number: `dimensionValue` beside it is what is really there.
- **A room**: `name`, `numberStr`, `polygonOutline` and `stampPosition` in its `details`. A stamp outside its own outline stands in another room. The outline runs from wall to wall: what stands in the room, cupboards or columns, leaves less to walk through, and a clear width counts it.
- **The layout book**: `navigator_get_navigator_item_tree`, `{ navigatorMapId: "LayoutBook" }`.
- **A look**: `project_get_current_view_image` with `{ source: "3DWindow" }`, or `elements_get_element_preview_image`. Call it by itself, not in a script: the picture then comes to your eyes.

## What counts as wrong

- What most of the same kind do is the habit of this office, and only what breaks a clear habit is a finding. Two doors without a label among seventeen with one were forgotten; seventeen without one were not.
- A finding names its elements, so that you can light them up. Say what you looked at and how much of it.

## What a change leaves behind

Archicad takes along what hangs on an element: its doors, their labels, measured texts. What somebody typed stays, and others build from it. So read what hangs on the elements while you prepare the card and again once it is carried out, and say in one sentence what no longer fits, with the card that puts it right.

- A typed label with the old thickness, width or name. A typed dimension text beside another `dimensionValue`. A witness point that lost its edge. A copied room with the number of the first.
- Rooms follow a moved wall only once they are updated, so read them last.
- One measure pulls another along: a raised sill lifts the head of the window by as much. That is one of the `cautions`.
- Tell only what fitted before the change. Every drawing has older differences, and they are another question.
- "25", "25 cm", "0,25" and "25⁵" can all be right for one wall. "min. 90" stays true at 100, and "EI 90" is no measure.
$s_35ec785a$, 'UTF8'), 3533, '35ec785a29e95bf426eb786439780bb4ebf85e5057d85508f59a4187198731a9', true
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'a0a09bdd003c7f58180cad61eed21d376d98e9d786a6bcf4b733086a1c9fe450'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id" AND "path" = 'references/archicad-commands.md');
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'open-model' AND "revision" = 'a0a09bdd003c7f58180cad61eed21d376d98e9d786a6bcf4b733086a1c9fe450'
  AND NOT EXISTS (SELECT 1 FROM "platform_skill_audit" WHERE "skill_id" = "platform_skills"."id" AND "action" = 'import');
