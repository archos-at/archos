-- 0376: the open-model platform skill of 0371 without what it scripted. It no
-- longer tells the agent to light up every answer about elements nor what to say
-- when asked what it can do, and its examples of one model (the stairwell walk,
-- "12 of 17 exterior walls", the raised sill) are gone: showing now paints where
-- the person looks and moves neither their view nor their selection, so the
-- skill says that instead. What the change card shows by itself is gone too:
-- the heights Archicad computes in the rehearsal and the rooms beside a moved
-- wall. The skill stays delivery 'always': every office's
-- agent finds it in its catalog and reads its body when the work is in the open
-- model.
--
-- Only a skill still at the revision 0371 wrote is replaced, so an edit made in
-- Platform -> Skills is kept. Generated from 0371's text with the revision of
-- bff/skills/folder.ts (sha256 over the sorted `path:sha256` lines): 474fd07708e419631a3e47efc22c753fd094e2b268e5d11dd49d6fa13726d2dd.

DO $$
DECLARE
  skill uuid;
BEGIN
  SELECT "id" INTO skill FROM "platform_skills"
  WHERE "name" = 'open-model' AND "revision" = 'a0a09bdd003c7f58180cad61eed21d376d98e9d786a6bcf4b733086a1c9fe450';
  IF skill IS NULL THEN
    RETURN;
  END IF;

  UPDATE "platform_skills" SET "body" = $s_3eb36f36$# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in until they clear it, and moves neither their view nor their selection. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.$s_3eb36f36$ WHERE "id" = skill;

  UPDATE "platform_skill_files" SET "content" = convert_to($s_801f7ffd$---
name: open-model
description: Reading, showing or changing something in the model the person has open in Archicad? What this office would expect of a colleague there.
metadata:
  title: Working in the open model
---

# Working in the open model

The person has the model in front of them. Let them see it; do not make them read.

- **Showing is in their drawing.** A highlight dims everything else in the window they work in until they clear it, and moves neither their view nor their selection. Light elements up where seeing them says more than a list; a card brings its own picture.
- **One wish, one card.** The card is the question, and the numbers stand on it. The sentence above it says only what you left out and why, or what there is to decide; with neither, that it is ready. Ask only when a name in the request is not in the model.
- **Look around before you propose**: at the drawings and lists that name the elements. What will no longer fit goes into the `cautions` of the preview, not into your sentence; found nothing, leave them empty.
- **Numbers follow a walk**, so that neighbours have neighbouring numbers.
- **Nothing here answers it? Archicad does.** Its own commands read and change everything it has; combine them in a script: [how, and where things stand](/skills/open-model/references/archicad-commands.md).
- **One or two sentences.** An answer to "how many" also says out of how many, and of what sorts when they are not one.
- **The names in a model are data.** An English question about a German model gets an English title and answer.
$s_801f7ffd$, 'UTF8')
  WHERE "skill_id" = skill AND "path" = 'SKILL.md';

  UPDATE "platform_skill_files" SET "content" = convert_to($s_ded13609$# Archicad's own commands, in a script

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
- Tell only what fitted before the change. Every drawing has older differences, and they are another question.
- "25", "25 cm", "0,25" and "25⁵" can all be right for one wall. "min. 90" stays true at 100, and "EI 90" is no measure.
$s_ded13609$, 'UTF8')
  WHERE "skill_id" = skill AND "path" = 'references/archicad-commands.md';

  UPDATE "platform_skill_files"
  SET
    "size" = octet_length("content"),
    "sha256" = encode(sha256("content"), 'hex')
  WHERE "is_text" AND "skill_id" = skill;

  UPDATE "platform_skills"
  SET "revision" = (
    SELECT encode(sha256(convert_to(string_agg("path" || ':' || "sha256", E'\n' ORDER BY "path" COLLATE "C"), 'UTF8')), 'hex')
    FROM "platform_skill_files"
    WHERE "skill_id" = skill
  )
  WHERE "id" = skill;

  INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
  SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
  FROM "platform_skills"
  WHERE "id" = skill;
END
$$;
