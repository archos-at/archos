-- 0331: the agent's tools were renamed (ADR-0221 step 4), and the platform
-- skills that name them follow. Each text reads as it did, with the new tool
-- and the argument shape the model now sees:
--   ifc_query -> ops__bim_model_query (`operation` -> `body.op`,
--     `model_name` -> `params.modelId`), canvas__mark -> ops__annotation_create,
--     canvas__update -> ops__annotation_update, file_draft ->
--     ops__conversation_draft_file (submitting for review is the separate
--     call `document-version-submit` through `workspace__call`).
-- The skills are the latest text of ifc-spatial-reasoning (0306),
-- reading-drawings (0315) and execute (0326); every other byte is theirs.
-- Written as 0315 wrote its edit: the same rows, a new revision, the files
-- written again with their size and sha256, and a `files` audit row. An edit
-- made in Platform -> Skills after 0306, 0315 and 0326 is overwritten.

-- ifc-spatial-reasoning: 3 files, revision bd8dca55c38e38640c55c53d377eefa57042969211d393c43940745c0617efa0
UPDATE "platform_skills" SET
  "description" = $s_b762e645$A figure from the building model? Measure it, and name it right.$s_b762e645$,
  "body" = $s_233af448$# Measure on the model

The tool descriptions list every operation and measure. This skill holds what
they leave out: the round budget, one call for many elements, and numbers that
measure something other than what was asked. The error to prevent is a
correctly measured number under the wrong name.

## The budget is rounds

After a fixed number of rounds the agent stops calling tools and answers from
what it has. A round is everything sent at once and costs one, however many
calls it holds, hits or not. Loading this skill was a round.

- Ask broadly in one round: `survey`, `element_profile` and `briefing` side by
  side cost what one of them costs.
- While the selection is open (which storey, which attribute names), send
  `briefing` in a round of its own first: its names are what the measurement's
  arguments are built from. Once the selection is fixed, it rides along with
  the measurement.
- If the budget does not reach the measurement, say in the answer which
  measurement is missing and where the number comes from instead. A declared
  value put in its place without comment reads like a measurement: that is how
  an answer once gave 3.00 m for rooms that measure 2.70 m.

## A plural question is about many elements

"How high is the attic" names one room and means three. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. On a test model, one survey of `clearHeight` over the attic
returned three rooms: a stair corridor at 1.847 m and two attic rooms at
0.872 m, while the 79 rooms of the four storeys below are all 2.700 m.
Measuring one room and generalising reports 2.70 m, correctly measured, and the
rooms that matter are missing. A survey of the whole building measures the
first 50 of its 82 rooms and says that 82 matched: one survey per storey
reaches them all.

**The range is the finding.** Say how many elements were measured out of how
many, the minimum, the maximum and every outlier by name. Each element that
returns `decidable: false` is named on its own, never counted as "like the
rest".

- A fixed set (the doors of an escape route, the windows of a facade):
  `operation: "measure"` with the whole id list in `global_id`.
- One element of interest, such as the outlier a survey named:
  `element_profile` takes every measure that applies to it in one call
  (`kind: "expensive"` adds escape route, reachability, turning circle and door
  swing).

## Which tool

`ops__bim_model_query` reads what the file **declares**: fast, model-wide,
empty where the export wrote nothing. `ifc_measure` measures the **geometry**,
also where nothing is declared, always with a tolerance.

| The question | Call |
|---|---|
| How many, which, what value the file holds | `ops__bim_model_query`, `body.op`: `types`, `elements`, `aggregate`, `properties` |
| Room schedule, quantities by material | `ops__bim_model_query`, `body.op`: `schedule`, `takeoff` |
| How complete the model is, what changed | `ops__bim_model_query`, `body.op`: `health`, `compare`, `compliance-diff` |
| One measure on one element or a known id list | `ifc_measure`: `measure` |
| One measure across a storey, a room group, a type | `ifc_measure`: `survey` |
| Every measure on one element | `ifc_measure`: `element_profile` |
| A measure between two elements | `ifc_measure`: `distance`, `clearance`, `overhang` |
| What borders, contains or lies above what | `ifc_measure`: `relations` |
| A whole fire-safety or envelope question | `ifc_measure`: `fire`, `envelope`, each with `kind` |

With several models in the project, name the one you mean: `ops__bim_model_query`
takes `params.modelId` (an id or a piece of the file name), `ifc_measure` takes
`model_name`. The project's only model needs no name. Without one the tool
answers with the list of models: pass that on rather than pick one.

## In order, the way a person reads a plan

Building, storey, room, element: each step supplies the GlobalId for the next.
For every rule the steps are the same, only the measures change:

1. **The provision**, from the knowledge base. It names the measure and the
   limit, and every angle or percentage a measure needs.
2. **The elements**, through `find_elements` or a survey's selection.
3. **The measure.**
4. **The report**: number, tolerance, origin, elements, the range for several.
   Comparing it with the limit is a separate, stated step.

Worked chains (room height, daylight past a roof, an escape route and its
doors) are in [`references/chains.md`](references/chains.md). The four
geometric relations (`bounds`, `enclosedBy`, `opensTo`, `adjacentSpaces`)
build a contact plan on their first call, which takes seconds: settle the
question, then call the one that answers it.

## Numbers that mean something else

Read [`references/pitfalls.md`](references/pitfalls.md) before you report a
width, a height, a sill, an area or an orientation, and before you turn an
empty result into "does not exist". Two traps cost the most, both making too
little look like enough:

- `clearWidth` is the structural opening, not the finished clear passage
  width, which is 15 to 25 % smaller.
- A storey height is about 30 cm more than the clear room height. A room
  height takes `clearHeight`.

## How the number reaches the answer

- Quote the tool's rendered line: it carries the right word for declared,
  measured (with its tolerance) or inferred. Each `caveat` goes into the answer
  text.
- Geometry is not a verdict. The provision decides whether a measure is met
  and supplies its parameters: `light_incidence` refuses without `angle_deg`
  rather than assume one. A cut light prism enlarges the required light entry
  area; it does not forbid the window.
- The tool draws floor plans only, so offer no section or elevation, and read
  no measure off an image. Look at the plan when it is unclear which element
  is meant, in the same round as the measurement.

## Show what was measured

A card is the default for a number from the model: `ifc_viewer` for a set (one
highlight group per meaning), `ifc_element` for the one element the answer
turns on, `ifc_schedule`, `ifc_compliance` and `ifc_diff` for their own
questions.

- Highlight exactly the ids on the measurement's `Bezug:` line: they are the
  elements the number came from.
- Every GlobalId and rule id comes from a line `ops__bim_model_query` or
  `ifc_measure` returned this turn (rule ids from `ops__bim_model_query` with
  `body.op: "compliance"`). An invented id highlights the wrong element and
  looks real.
- `status` follows the provision: `info` until a limit is applied. A red
  `fail` is a finding and needs a clause behind it.$s_233af448$,
  "metadata" = $s_1399a8e1${"agents":"researcher","cards":"ifc_viewer,ifc_element,ifc_schedule,ifc_compliance,ifc_diff","title":"Measuring the model"}$s_1399a8e1$::jsonb,
  "revision" = 'bd8dca55c38e38640c55c53d377eefa57042969211d393c43940745c0617efa0',
  "updated_at" = now()
WHERE "name" = 'ifc-spatial-reasoning';
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'ifc-spatial-reasoning');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_05d29cee$---
name: ifc-spatial-reasoning
description: A figure from the building model? Measure it, and name it right.
metadata:
  agents: researcher
  cards: ifc_viewer,ifc_element,ifc_schedule,ifc_compliance,ifc_diff
  title: Measuring the model
---

# Measure on the model

The tool descriptions list every operation and measure. This skill holds what
they leave out: the round budget, one call for many elements, and numbers that
measure something other than what was asked. The error to prevent is a
correctly measured number under the wrong name.

## The budget is rounds

After a fixed number of rounds the agent stops calling tools and answers from
what it has. A round is everything sent at once and costs one, however many
calls it holds, hits or not. Loading this skill was a round.

- Ask broadly in one round: `survey`, `element_profile` and `briefing` side by
  side cost what one of them costs.
- While the selection is open (which storey, which attribute names), send
  `briefing` in a round of its own first: its names are what the measurement's
  arguments are built from. Once the selection is fixed, it rides along with
  the measurement.
- If the budget does not reach the measurement, say in the answer which
  measurement is missing and where the number comes from instead. A declared
  value put in its place without comment reads like a measurement: that is how
  an answer once gave 3.00 m for rooms that measure 2.70 m.

## A plural question is about many elements

"How high is the attic" names one room and means three. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. On a test model, one survey of `clearHeight` over the attic
returned three rooms: a stair corridor at 1.847 m and two attic rooms at
0.872 m, while the 79 rooms of the four storeys below are all 2.700 m.
Measuring one room and generalising reports 2.70 m, correctly measured, and the
rooms that matter are missing. A survey of the whole building measures the
first 50 of its 82 rooms and says that 82 matched: one survey per storey
reaches them all.

**The range is the finding.** Say how many elements were measured out of how
many, the minimum, the maximum and every outlier by name. Each element that
returns `decidable: false` is named on its own, never counted as "like the
rest".

- A fixed set (the doors of an escape route, the windows of a facade):
  `operation: "measure"` with the whole id list in `global_id`.
- One element of interest, such as the outlier a survey named:
  `element_profile` takes every measure that applies to it in one call
  (`kind: "expensive"` adds escape route, reachability, turning circle and door
  swing).

## Which tool

`ops__bim_model_query` reads what the file **declares**: fast, model-wide,
empty where the export wrote nothing. `ifc_measure` measures the **geometry**,
also where nothing is declared, always with a tolerance.

| The question | Call |
|---|---|
| How many, which, what value the file holds | `ops__bim_model_query`, `body.op`: `types`, `elements`, `aggregate`, `properties` |
| Room schedule, quantities by material | `ops__bim_model_query`, `body.op`: `schedule`, `takeoff` |
| How complete the model is, what changed | `ops__bim_model_query`, `body.op`: `health`, `compare`, `compliance-diff` |
| One measure on one element or a known id list | `ifc_measure`: `measure` |
| One measure across a storey, a room group, a type | `ifc_measure`: `survey` |
| Every measure on one element | `ifc_measure`: `element_profile` |
| A measure between two elements | `ifc_measure`: `distance`, `clearance`, `overhang` |
| What borders, contains or lies above what | `ifc_measure`: `relations` |
| A whole fire-safety or envelope question | `ifc_measure`: `fire`, `envelope`, each with `kind` |

With several models in the project, name the one you mean: `ops__bim_model_query`
takes `params.modelId` (an id or a piece of the file name), `ifc_measure` takes
`model_name`. The project's only model needs no name. Without one the tool
answers with the list of models: pass that on rather than pick one.

## In order, the way a person reads a plan

Building, storey, room, element: each step supplies the GlobalId for the next.
For every rule the steps are the same, only the measures change:

1. **The provision**, from the knowledge base. It names the measure and the
   limit, and every angle or percentage a measure needs.
2. **The elements**, through `find_elements` or a survey's selection.
3. **The measure.**
4. **The report**: number, tolerance, origin, elements, the range for several.
   Comparing it with the limit is a separate, stated step.

Worked chains (room height, daylight past a roof, an escape route and its
doors) are in [`references/chains.md`](references/chains.md). The four
geometric relations (`bounds`, `enclosedBy`, `opensTo`, `adjacentSpaces`)
build a contact plan on their first call, which takes seconds: settle the
question, then call the one that answers it.

## Numbers that mean something else

Read [`references/pitfalls.md`](references/pitfalls.md) before you report a
width, a height, a sill, an area or an orientation, and before you turn an
empty result into "does not exist". Two traps cost the most, both making too
little look like enough:

- `clearWidth` is the structural opening, not the finished clear passage
  width, which is 15 to 25 % smaller.
- A storey height is about 30 cm more than the clear room height. A room
  height takes `clearHeight`.

## How the number reaches the answer

- Quote the tool's rendered line: it carries the right word for declared,
  measured (with its tolerance) or inferred. Each `caveat` goes into the answer
  text.
- Geometry is not a verdict. The provision decides whether a measure is met
  and supplies its parameters: `light_incidence` refuses without `angle_deg`
  rather than assume one. A cut light prism enlarges the required light entry
  area; it does not forbid the window.
- The tool draws floor plans only, so offer no section or elevation, and read
  no measure off an image. Look at the plan when it is unclear which element
  is meant, in the same round as the measurement.

## Show what was measured

A card is the default for a number from the model: `ifc_viewer` for a set (one
highlight group per meaning), `ifc_element` for the one element the answer
turns on, `ifc_schedule`, `ifc_compliance` and `ifc_diff` for their own
questions.

- Highlight exactly the ids on the measurement's `Bezug:` line: they are the
  elements the number came from.
- Every GlobalId and rule id comes from a line `ops__bim_model_query` or
  `ifc_measure` returned this turn (rule ids from `ops__bim_model_query` with
  `body.op: "compliance"`). An invented id highlights the wrong element and
  looks real.
- `status` follows the provision: `info` until a limit is applied. A red
  `fail` is a finding and needs a clause behind it.
$f_05d29cee$, 'UTF8'), 6984, '05d29cee8022add2c4918e9755d294456e7b8150fe371c8e6b32e0b631b25ccc', true),
  ('references/chains.md', convert_to($f_e1dbaa33$# Worked chains

Examples of the four steps, not the method itself. For any other rule the same
steps apply, and a chain gets shorter wherever a step runs over a set.

## Is the room height enough?

One `survey` with `measure: "clearHeight"` over the rooms of the storey: all
rooms, range included, in one call. The minimum height comes from the
provision.

## Does this window get daylight past the roof?

The longest chain here, and it starts in the knowledge base:

1. The provision that binds at the site, for `angle_deg` and `swivel_deg`.
   Fetching it costs a round.
2. `find_elements` with `ifc_type: "IfcWindow"`.
3. `relations` with `relation: "hostedIn"` for the wall.
4. `overhang` with the roof as `global_id` and that wall as
   `other_global_id`.
5. `light_incidence` on the window with the angles from step 1.
   `lightEntryArea` returns area and percentage in one measure.

The budget runs out here first. If a selection misses, name what is missing in
the answer rather than guess at the end.

## How long is the escape route, and how wide are its doors?

`measure: "egressPath"` on the room returns rooms, doors and length in one
call; its doors go as one id list into `measure: "clearWidth"`. Before any
statement about all routes, `fire` with `kind: "doorGraph"` says how sound the
basis is. The length is a polyline through midpoints, a **lower bound**, not
the route length the rule means: say so, or a route that is too long looks
fine.
$f_e1dbaa33$, 'UTF8'), 1461, 'e1dbaa337aee5e54136004b9286a2bef92404e8dedeacef9d62dcd2c5a48a847', true),
  ('references/pitfalls.md', convert_to($f_a2496c66$# Numbers that mean something else

Each of these once put a wrong number into an answer.

## Measures

- **`clearWidth` is the structural clear opening**, projected onto the opening
  plane. A door's clear passage width is measured between the finished frame
  rebates and is 15 to 25 % smaller, so an escape door that is too narrow looks
  wide enough. Put the operator's `caveat` in the answer and call the number
  the structural opening; the provision decides which of the two it requires.
  Without an opening that has geometry, the measured element body is an
  **upper bound**, useless as proof of a minimum width. For a non-rectangular
  opening the reported width is the largest, not the one clear throughout.
- **A storey height is about 30 cm above the clear room height**, the gap
  between failing and passing. `storey_heights` and the heights in the briefing
  run top edge to top edge of the structure; a room height takes `clearHeight`.
- **`clearHeight` measures up to the lowest obstacle**, on a 5 × 5 grid
  straight up, each ray stopping at the nearest element. Furniture, stairs,
  ramps and railings, with the parts they are built from, are excluded, and so
  is whatever the ray starts inside (a floor build-up, a plinth); everything
  else counts. A narrow beam
  between grid points can be missed; say so in a proof. With no grid point in
  the room body it returns `decidable: false`, and no finer grid exists: take
  `extent` and call that number the height of the modelled room body.
- **`sillAndHead` measures at the structural opening**, above the storey level,
  not above project zero. A floor build-up lowers the real sill by its
  thickness, which can decide a fall-protection limit.
- **Area and length units are independent.** A file can measure in millimetres
  and declare areas in square metres. When `floorArea` reports a
  CONTRADICTION between declared and measured area, report both and choose
  neither. 0 m² on a wall is a measurement, not a missing value.
- **`azimuth` can be turned by 180°.** "Outside" is the normal pointing away
  from the middle of the floor plan; at a courtyard or a re-entrant corner
  that is the wrong side.

## Empty results describe the export

None of these says anything about the building.

- **0 hits**: check the spelling before "does not exist". `ifc_type` compares
  the class exactly, without inheritance: IfcWall does not find
  IfcWallStandardCase. `storey` is compared literally: "GF" does not hit
  "00 Ground floor". `briefing` names both spellings.
- **`hostedIn` empty for a whole export**: some exports write no opening
  element and cut the wall body instead. Fetch the host wall through
  `relation: "bounds"` on the room or through `find_elements`.
- **`contains` empty on a room**: many exports assign elements to the storey,
  not the room.
- **An element's relation list lacks the geometric relations**: checking them
  costs seconds, so `element` never lists them. Call them through `relations`.
- **`adjacentSpaces` is not "walkable"**: two rooms sharing a wall with no door
  are neighbours. For a connection use `opensTo` on the door.
- **Listed is not found**: `find_elements` shows at most `limit` hits and names
  the total, which belongs in the answer. `survey` measures at most 50
  elements and names the total; for `balustrade`, `headroom`, `roomDepth` and
  `thresholdHeight` without an explicit `limit`, only **12**. Expecting forty
  doors and getting twelve rows means set `limit`.
- **`decidable: false` is a finding, not an error**: the question made sense,
  this file cannot answer it. `missing` names what is lacking and its remedy.
  An answer starting with "Error:" carries no statement: correct the call and
  run it again.
$f_a2496c66$, 'UTF8'), 3747, 'a2496c6697f59d5c4dcaae4320d834dc318b7d59757c90914dd0215e61a4801b', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'ifc-spatial-reasoning';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'ifc-spatial-reasoning';
--> statement-breakpoint
-- reading-drawings: 2 files, revision 9db8fa0bf26dfd2edf64b63989b5351b9d8717453d53cc726984a571b6197bc0
UPDATE "platform_skills" SET
  "description" = $s_061bac17$A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.$s_061bac17$,
  "body" = $s_ee02aed7$# Read drawings

Four cases an architect brings, in the order they meet them, each worked with
the operations a person uses. The error to prevent is a check that writes on
its own word, or reports as checked what it never read.

## Every case

- **Ask before you write.** Say what you will compare, at which index, what
  you leave out and why; write after the person's yes. Your findings stay
  proposals (`ops__annotation_create`). Resolving or carrying a mark and
  linking two files as indexes of one drawing each need the person's yes in
  this conversation.
- **Show it on the plan.** The result is the card a call returns
  (`revision_compare`) or the marks on the sheet. The text gives
  the counts and the two or three places to look at first, never a list of
  fifty rooms.
- **Name what was not read or not decidable.** A scan, a page without stamps,
  a file without a header row, a restricted folder, an estimated scale, a
  verdict below 0.5, a number listed twice: say which file and page, and why.
  On an unread region set a `not_read` finding. Never fill a gap with a guess.
- **Numbers as given**, with interval and provenance; never recompute one.
- **Set aside stays aside.** Give a finding its `subject` (room number,
  schedule row). A finding a person set aside (`annotation-set-aside`, with a
  reason) is not raised again: `annotation-batch-create` and
  `ops__annotation_create` list it under `notRaised`; a single `annotation-create` answers 409
  `set-aside-earlier` with it in `details.notRaised`. Say "2 set aside
  earlier, not raised again" in one line and never propose it again.

## Names

In the chat an operation runs through `workspace__call`, at the door through
`call-operation`. Four have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `ops__annotation_create` (one mark a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
| `ops__annotation_update` | `annotation-update` |
| `canvas__marks` | `annotation-list` |

A finding has a `finding` state and the `kind` that goes with it: `deviation`
a `defect`, `undecidable` a `question`, `met` and `not_read` (a region only) a
`hint`. Its evidence is in `basis`: the schedule row,
both printed figures, the measured value with its interval. The same finding on
two files: one write per file, the same `link` (chat) or `findingGroupId`
(door). Read `canvas__marks` first so nothing is marked twice.

## 1. A new index of a plan

"Index C ist da", "was hat sich geändert", "what changed", "is it fixed now".

1. The pair: the new file's `revision.supersedes` (`document-get`), else
   `project-sheet-list` with `drawingNumber`, else
   `document-revision-candidates`. Not linked yet: ask, then
   `document-revision-link-set`.
2. Changed pages: `list_files(revisions_of=…, compare_to=…)` in the chat; at
   the door, start with page 1.
3. `document-revision-compare` (`older`, `page`) per changed page. Its card is
   the plan with numbered places; name the ones `triage.matters` ranks first.
4. `annotation-recheck` (`older`): each open mark `fixed`, `still`, `changed`
   (a person looks) or `gone`; `null` with its `reason` was not checked.
5. Per mark the person names: resolve with `status: resolved` and a `note`
   saying what you saw; carry where `canCarry` (door: `carryToCurrent`; chat:
   the person's "Carry over" in the compare view the card opens).

## 2. Counting an element

"wie viele Steckdosen", "zähl die Türen im EG", "count the doors".

1. `drawing_measure` `count` with `what` in the person's words ("doors",
   "Steckdosen") and `region` for the area they framed or named (none: the
   page). Only when the words fit no symbol, `look` for one clean instance
   on the plan, not in the legend, and pass it as `from`.
2. Give the number found and the places to check apart; `canvas__highlight`
   a few of those. Name what was not looked at (`could not be looked at`,
   `were not looked at`) and the remedy as given. "No count" is never zero.
3. Places become findings only on request, in the state the person names:
   one `annotation-batch-create` with one `findingGroupId`, or
   `ops__annotation_create`, one call per place.

## 3. A site photo against the open marks

"Foto von der Baustelle", "ist das behoben?", "does the photo show it fixed".

1. `site-photo-check` (`id`: the photo); `site-photo-check-get` reads the last.
2. Per mark: number, file, verdict `fixed`, `still` or `unclear`. `outcome`
   `partly` or `failed` asked only some marks; `leftOut` counts marks past the
   limit. Never say "the photo shows none" then.
3. Where `proposal` is `resolve`, ask; resolve only what the person names.

## 4. The sheets and the current index

"Planliste", "welcher Index ist aktuell", "which sheets do we have".

1. `project-sheet-list`, with `kind: drawing` or a `drawingNumber`; follow
   `nextCursor`.
2. `laterIndex` names a document printing the number at a higher index: that
   one is current. A null number, index or scale was not read from the title
   block: say so.

Calls and answers per case: [worked examples](references/worked-examples.md).$s_ee02aed7$,
  "metadata" = $s_5178673a${"agents":"researcher","title":"Reading drawings"}$s_5178673a$::jsonb,
  "revision" = '9db8fa0bf26dfd2edf64b63989b5351b9d8717453d53cc726984a571b6197bc0',
  "updated_at" = now()
WHERE "name" = 'reading-drawings';
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'reading-drawings');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_b67841c3$---
name: reading-drawings
description: A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.
metadata:
  agents: researcher
  title: Reading drawings
---

# Read drawings

Four cases an architect brings, in the order they meet them, each worked with
the operations a person uses. The error to prevent is a check that writes on
its own word, or reports as checked what it never read.

## Every case

- **Ask before you write.** Say what you will compare, at which index, what
  you leave out and why; write after the person's yes. Your findings stay
  proposals (`ops__annotation_create`). Resolving or carrying a mark and
  linking two files as indexes of one drawing each need the person's yes in
  this conversation.
- **Show it on the plan.** The result is the card a call returns
  (`revision_compare`) or the marks on the sheet. The text gives
  the counts and the two or three places to look at first, never a list of
  fifty rooms.
- **Name what was not read or not decidable.** A scan, a page without stamps,
  a file without a header row, a restricted folder, an estimated scale, a
  verdict below 0.5, a number listed twice: say which file and page, and why.
  On an unread region set a `not_read` finding. Never fill a gap with a guess.
- **Numbers as given**, with interval and provenance; never recompute one.
- **Set aside stays aside.** Give a finding its `subject` (room number,
  schedule row). A finding a person set aside (`annotation-set-aside`, with a
  reason) is not raised again: `annotation-batch-create` and
  `ops__annotation_create` list it under `notRaised`; a single `annotation-create` answers 409
  `set-aside-earlier` with it in `details.notRaised`. Say "2 set aside
  earlier, not raised again" in one line and never propose it again.

## Names

In the chat an operation runs through `workspace__call`, at the door through
`call-operation`. Four have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `ops__annotation_create` (one mark a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
| `ops__annotation_update` | `annotation-update` |
| `canvas__marks` | `annotation-list` |

A finding has a `finding` state and the `kind` that goes with it: `deviation`
a `defect`, `undecidable` a `question`, `met` and `not_read` (a region only) a
`hint`. Its evidence is in `basis`: the schedule row,
both printed figures, the measured value with its interval. The same finding on
two files: one write per file, the same `link` (chat) or `findingGroupId`
(door). Read `canvas__marks` first so nothing is marked twice.

## 1. A new index of a plan

"Index C ist da", "was hat sich geändert", "what changed", "is it fixed now".

1. The pair: the new file's `revision.supersedes` (`document-get`), else
   `project-sheet-list` with `drawingNumber`, else
   `document-revision-candidates`. Not linked yet: ask, then
   `document-revision-link-set`.
2. Changed pages: `list_files(revisions_of=…, compare_to=…)` in the chat; at
   the door, start with page 1.
3. `document-revision-compare` (`older`, `page`) per changed page. Its card is
   the plan with numbered places; name the ones `triage.matters` ranks first.
4. `annotation-recheck` (`older`): each open mark `fixed`, `still`, `changed`
   (a person looks) or `gone`; `null` with its `reason` was not checked.
5. Per mark the person names: resolve with `status: resolved` and a `note`
   saying what you saw; carry where `canCarry` (door: `carryToCurrent`; chat:
   the person's "Carry over" in the compare view the card opens).

## 2. Counting an element

"wie viele Steckdosen", "zähl die Türen im EG", "count the doors".

1. `drawing_measure` `count` with `what` in the person's words ("doors",
   "Steckdosen") and `region` for the area they framed or named (none: the
   page). Only when the words fit no symbol, `look` for one clean instance
   on the plan, not in the legend, and pass it as `from`.
2. Give the number found and the places to check apart; `canvas__highlight`
   a few of those. Name what was not looked at (`could not be looked at`,
   `were not looked at`) and the remedy as given. "No count" is never zero.
3. Places become findings only on request, in the state the person names:
   one `annotation-batch-create` with one `findingGroupId`, or
   `ops__annotation_create`, one call per place.

## 3. A site photo against the open marks

"Foto von der Baustelle", "ist das behoben?", "does the photo show it fixed".

1. `site-photo-check` (`id`: the photo); `site-photo-check-get` reads the last.
2. Per mark: number, file, verdict `fixed`, `still` or `unclear`. `outcome`
   `partly` or `failed` asked only some marks; `leftOut` counts marks past the
   limit. Never say "the photo shows none" then.
3. Where `proposal` is `resolve`, ask; resolve only what the person names.

## 4. The sheets and the current index

"Planliste", "welcher Index ist aktuell", "which sheets do we have".

1. `project-sheet-list`, with `kind: drawing` or a `drawingNumber`; follow
   `nextCursor`.
2. `laterIndex` names a document printing the number at a higher index: that
   one is current. A null number, index or scale was not read from the title
   block: say so.

Calls and answers per case: [worked examples](references/worked-examples.md).
$f_b67841c3$, 'UTF8'), 5360, 'b67841c31fa37e08837be514f07f16725e8f8155446cb83c0023f239583b5208', true),
  ('references/worked-examples.md', convert_to($f_c98e63d0$# Worked examples

One per case, as a turn should go. Ids are shortened; inputs are
`{ params, query, body }` as `describe-operation` shows them. Replies are in
the person's language; the examples quote German where a person typed German.

## 1. "Index C vom Grundriss 1.OG ist da, was hat sich geändert?"

1. `document-get` on the new file: `revision.supersedes` names Index B.
   (Without it: `project-sheet-list` with `query.drawingNumber`, then ask
   before `document-revision-link-set` `{ body: { older, linked: true } }`.)
2. `list_files(revisions_of="1OG_Index_C.pdf", compare_to="1OG_Index_B.pdf")`:
   pages 1 and 3 changed.
3. `document-revision-compare` `{ params: { id: <C> }, body: { older: <B>, page: 1 } }`,
   then page 3. The cards show the sheets with numbered places. Reply: "Auf
   Blatt 1 ist die Tür zu 1.06 nach Westen gerückt und das Maß 3,51 jetzt
   3,26; dazu zwei kleinere Änderungen."
4. `annotation-recheck` `{ params: { id: <C> }, body: { older: <B> } }`: four
   open marks; no. 3 `fixed` (sure 0.8), no. 5 `still`, no. 7 `changed`, no. 9
   `null` (`reason`: page missing in C).
5. Reply by verdict and ask: "Nr. 3 sieht behoben aus: soll ich sie
   erledigen? Nr. 5 und 7 übernehme ich auf Index C, wenn du willst; Nr. 9
   konnte ich nicht prüfen, Seite 4 fehlt in Index C."
6. On yes for no. 3: `ops__annotation_update` `{ params: { annotationId: "3" },
   body: { status: "resolved",
   note: "In Index C behoben: Brüstung auf 1,00 m kotiert." } }`. Carrying no. 5
   and 7: at the door `annotation-update` with `carryToCurrent: true`; in the
   chat the person presses "Carry over" in the compare view.

## 2. "Wie viele Steckdosen sind im EG?"

1. `drawing_measure` `{ operation: "count", document: "EG_Elektro.pdf", what: "Steckdosen" }`:
   45 found, 3 more to check.
2. `look` at the three to check: two are double sockets, one is a data
   outlet.
3. Reply: "45 Steckdosen, dazu 2 Doppelsteckdosen, die du prüfen solltest;
   eine Datendose habe ich nicht gezählt." `canvas__highlight` the two.
4. A count that answers "No count" is reported with its reason and remedy,
   never as 0.
5. "Markier sie als erfüllt": `annotation-batch-create` `{ params: { id: <doc> },
   body: { annotations: [ … 45 regions, each `kind` `hint`, `finding` `met` … ],
   findingGroupId: <uuid> } }`; in the chat it arrives as a proposal card.
   Places the person calls wrong ("die im Bad fehlen") are a `deviation`, a
   `defect`.

## 3. "Hier ein Foto von heute, ist das mit dem Geländer erledigt?"

1. `site-photo-check` `{ params: { id: <photo> } }`: `outcome` `checked`;
   marks: no. 12 on `2OG_Grundriss.pdf` `fixed` (`proposal` resolve), no. 4
   on `Schnitt_A.pdf` `unclear`.
2. Reply: "Das Foto zeigt Nr. 12 (Geländer Stiege 2) als behoben, Nr. 4 ist
   darauf nicht eindeutig. Soll ich Nr. 12 erledigen?"
3. On yes: `ops__annotation_update` `{ params: { id: "2OG_Grundriss.pdf",
   annotationId: "12" }, body: { status: "resolved", note: "Laut
   Baustellenfoto vom 03.12. behoben." } }`.
4. With `outcome` `partly`: "Nur ein Teil der offenen Punkte wurde gegen das
   Foto geprüft"; never "keine weiteren".

## 4. "Welcher Index vom Plan A-101 ist aktuell?"

1. `project-sheet-list` `{ params: { id: <project> }, query: { drawingNumber: "A-101" } }`:
   two rows, `A-101_B.pdf` with `revisionIndex` B and `laterIndex`
   `{ documentName: "A-101_C.pdf", revisionIndex: "C" }`.
2. Reply in one line: "Aktuell ist Index C, A-101_C.pdf."
3. "Welche Pläne haben wir?": `query: { kind: "drawing" }`, follow
   `nextCursor`; one table row per drawing number with index, scale and
   storey. A null value: "nicht aus dem Plankopf gelesen".
$f_c98e63d0$, 'UTF8'), 3687, 'c98e63d03d9b551713d6c12edcf574f39c7680ed584b2ee32c8b66fff4d386d3', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'reading-drawings';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'reading-drawings';
--> statement-breakpoint
-- execute: 4 files, revision 39b954e970057bcea769d5d8e5551f85addd581f2e8ab26ed641a1c32c7b3cf3
UPDATE "platform_skills" SET
  "description" = $s_81572c0c$Computing a figure or making a file? Runs that work first time.$s_81572c0c$,
  "body" = $s_aa76e739$# Running code with execute

Use `execute` for every figure that has to be computed and for every file the
office will open. A figure is done when a run computed it. A file is done when
the person can open it, read it and keep working on it.

## The run

- `code` is an ES module whose default export does the work:
  `export default async function () { … }`. Its return value comes back as
  `value`. Nothing is passed in: the run reads its data from files, and the
  code holds only the few figures the person typed.
- Return plain JSON. An array with a hole or `undefined`, a `Date`, a
  `Decimal`, a `Map` or a `Set` fails the whole run. Return holes as `null`,
  dates as ISO strings, decimals through `toNumber()`, Maps through
  `Object.fromEntries`, Sets through `Array.from`.
- Read and write files inside the default export, with `node:fs/promises`
  (`readFile`, `writeFile`, `readdir`). File I/O at module scope fails with
  "can't run at module scope" or "Disallowed operation called within global
  scope". `writeFile` takes a string, a `Uint8Array` or a `Buffer`.
- Only the libraries below exist: no network, `fetch`, npm, shell, Python or
  LibreOffice. TypeScript types are stripped, so either language runs.
- `console.log` comes back on stdout, a thrown error on stderr. A run stops
  after 60 seconds (180 when it can call the agent's tools), and a
  conversation's runs go one at a time. One run returns at most 50 MB of files
  and 8 MiB of `value`, and uses at most 768 MiB of memory.

## Files in and out

- `/workspace/` is the working directory. Write each file directly to
  `/workspace/<Name>.<ext>`: it is kept as `/drafts/<Name>.<ext>` and is there
  again in every later run of this conversation. To change a file, load it,
  change it and write it back to the same path, so the person has one current
  file. Take a new name only when they want both versions.
- A document named in `documents` is at `/workspace/in/<file name>`,
  read-only. A second document of the same name arrives as `<name> (2).<ext>`;
  the report's `documents read:` line names every path. Anything written under
  `/workspace/in/` is dropped: write a changed copy to `/workspace/<Name>.<ext>`.
- A tool result whose report names it for execute (`Data for execute: r3 (…)`)
  goes in with `data: ["r3"]`. Read it with
  `JSON.parse(await readFile(path, "utf8"))` from the path the `data read:`
  line names; its rows are under `result`, its provenance and model beside
  them. Compute on that file: a figure retyped into code loses its provenance.
- A skill you read this turn is in the run at `/workspace/skills/<name>/`,
  read-only. Its `scripts/` hold complete runs: read one, copy it into `code`
  and change the data, or import its exported helpers, as in
  `import { escapeXml } from "/workspace/skills/docx/scripts/template.js"`.
  What a run writes there is dropped.
- The office's design system is in every run at `/workspace/design/`,
  read-only: `README.md` its rules, `design.json` its colours, type and page,
  `manifest.json` its faces and the office's `locale`, `fonts/`, and `build/`
  compiled for each format. The report names it (`design system in the run:
  …`). Every file takes its look from there; the format skills say how.

## The libraries

Import each by its npm name. The skill named here holds the pitfalls that make
Office refuse or repair a file, and the scripts to start from.

| Import | For | Skill |
|---|---|---|
| `docx` 9.15 | Word documents, new | `docx` |
| `jszip` 3.10 | the XML inside an Office file: fill a Word template, write the design system's theme, read a .docx or .pptx | `docx` |
| `exceljs` 4.4 | Excel: write, read back, fill a template | `xlsx` |
| `pptxgenjs` 4.0 | PowerPoint: slides, tables, native charts | `pptx` |
| `typst` 0.14 | a PDF that reads like a document: tables, header and footer, flowcharts, Gantt, sequence diagrams | `pdf` |
| `pdf-lib` 1.17 | PDF: merge, split, fill form fields | `pdf` |
| `unpdf` 2.1 | the text of a PDF | `pdf` |
| `vega` 6.4, `vega-lite` 6.5, `vega-interpreter` 2.3 | charts as SVG | `pdf` |
| `@cloudflare/puppeteer` 2.0 | HTML and CSS to a designed PDF, Mermaid diagrams, PNG screenshots | `pdf` |
| `forme` 0.31 | a quick PDF table from data, outside the design system: take Typst for anything others read | |
| `decimal.js` 10.6 | exact decimals: areas, money | this one |
| `mathjs` 15.2 | units, matrices, expressions | this one |
| `papaparse` 5.7 | CSV in and out | this one |
| `date-fns` 4.4 | date arithmetic: deadlines, working days | this one |
| `marked` 18.1 | Markdown to HTML | |
| `agent-tools` | the agent's own tools, called from a run | the `execute` tool description |

A CSV for Excel takes `delimiter: ";"` when its numbers carry a decimal comma,
and `"$s_aa76e739$ || chr(65279) || $s_aa76e739$"` before the text so Excel reads accented characters.

## Calculations

Sum areas and money with `decimal.js`: `0.1 + 0.2` is not `0.3` in floating
point. Return every input and every intermediate step in `value`, so the
answer can show the derivation, and round only for display, at the end.
[`scripts/calculation.js`](scripts/calculation.js) has that shape.

- A figure the person typed is claimed, not checked. Say so where the result
  turns on it.
- An input nobody gave is missing. Name it and leave the result open: an
  estimated input yields a clean, wrong number. Where you did assume a figure,
  write the assumption into the file where the reader sees it.
- Two figures with similar names are two figures: a storey height is not a
  clear room height. Compute with the one the question names.
- A table of figures from several sources (costs over phases, areas from
  several documents, a comparison over time) needs its rows made comparable
  first: read [`references/tables.md`](references/tables.md) before the run.

## The office's conventions

- The page, the look and the faces come from the design system: read
  `document-design` before the first file someone will show to others. A
  template or a look the person hands over wins over it.
- Format numbers and dates with `Intl` for `manifest.json`'s `locale`. m² and
  m³ work in every library.
- Name the document as the office does (file note, room schedule, drawing
  list), in its title and its file name. Write its text in the language of the
  person's message.
- Follow what the person specified literally: sheet names, column headings,
  the order they gave.

## Check what you made

1. Read the file back in a second run (each format skill has a `read` script)
   and compare it with the `value` of the run that wrote it: every heading,
   every row, every total.
2. Search what you read back for leftovers: `{{`, `xxx`, `lorem`, `TODO`, an
   empty cell where a figure belongs.
3. Look at its first page once and fix what you see once, as
   `document-design` says.
4. On an error, fix the code and run again. After the third failure on one
   file, tell the person what failed and what you have.

## After the file is made

- Show the file the person asked for with `present_draft`, in the run that
  writes it (`await tools.present_draft({ path: "/workspace/<Name>.<ext>" })`)
  or as its own call afterwards. It then appears in the chat, and later runs
  that change it update that card. Working files (data, intermediate parts)
  stay out of the chat.
- Say in one sentence what you made: its name, what is in it, the figure that
  matters.
- File it into the project with `ops__conversation_draft_file`
  (`body.path`: `/drafts/<Name>.<ext>`) only when the person asks. It takes
  .docx, .xlsx, .pptx, .pdf, .svg and .png. Submitting it for review is a
  separate call, `document-version-submit` through `workspace__call`, which
  the person confirms.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).$s_aa76e739$,
  "metadata" = $s_01174761${"agents":"researcher","title":"Computing and files"}$s_01174761$::jsonb,
  "revision" = '39b954e970057bcea769d5d8e5551f85addd581f2e8ab26ed641a1c32c7b3cf3',
  "updated_at" = now()
WHERE "name" = 'execute';
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'execute');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_a04dc56e$The file skills (execute, document-design, docx, xlsx, pptx, pdf) and their
scripts are our own text and code.

They learned from these sources, read on 2026-11-18; no text or code was copied:

- Anthropic's document skills docx, xlsx, pptx and pdf,
  https://github.com/anthropics/skills (skills/docx, skills/xlsx, skills/pptx,
  skills/pdf), Apache License 2.0. Taken as ideas and rewritten for a
  JavaScript sandbox without Python, LibreOffice, a shell or a network: the
  library pitfalls of docx and pptxgenjs (dual table widths, clear shading,
  numbering instead of typed bullets, styled heading levels, hex colours
  without a hash, fresh option objects, native charts and the stacked-label
  position), filling a template by editing word/document.xml with placeholders
  split across runs, spreadsheet rules (formulas over typed results, inputs in
  their own cells, functions every Excel has, a format on every formula cell,
  the template's conventions first), deck rules (one message per slide, type
  sizes, no text overflow), the content check for leftover placeholders, and
  filling PDF form fields after listing them. Where they recalculate or render
  with LibreOffice, these skills compute every result in the run and read the
  file back instead.
- Anthropic's document skills as of 2026-12-15 and its Design System, Slides
  and Data artifact types, read 2026-12-15: taken as structure only. Format
  skills carry no look of their own; the look is a design system the run is
  given (rules in words, tokens with a usage line each, font files), bound
  into each format after the file is written, and the result is looked at
  once.
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_a04dc56e$, 'UTF8'), 1877, 'a04dc56e7379ba4e02bc30748be935e205feb8134234d051a8228781f95428e5', true),
  ('SKILL.md', convert_to($f_e55ec414$---
name: execute
description: Computing a figure or making a file? Runs that work first time.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Computing and files
---

# Running code with execute

Use `execute` for every figure that has to be computed and for every file the
office will open. A figure is done when a run computed it. A file is done when
the person can open it, read it and keep working on it.

## The run

- `code` is an ES module whose default export does the work:
  `export default async function () { … }`. Its return value comes back as
  `value`. Nothing is passed in: the run reads its data from files, and the
  code holds only the few figures the person typed.
- Return plain JSON. An array with a hole or `undefined`, a `Date`, a
  `Decimal`, a `Map` or a `Set` fails the whole run. Return holes as `null`,
  dates as ISO strings, decimals through `toNumber()`, Maps through
  `Object.fromEntries`, Sets through `Array.from`.
- Read and write files inside the default export, with `node:fs/promises`
  (`readFile`, `writeFile`, `readdir`). File I/O at module scope fails with
  "can't run at module scope" or "Disallowed operation called within global
  scope". `writeFile` takes a string, a `Uint8Array` or a `Buffer`.
- Only the libraries below exist: no network, `fetch`, npm, shell, Python or
  LibreOffice. TypeScript types are stripped, so either language runs.
- `console.log` comes back on stdout, a thrown error on stderr. A run stops
  after 60 seconds (180 when it can call the agent's tools), and a
  conversation's runs go one at a time. One run returns at most 50 MB of files
  and 8 MiB of `value`, and uses at most 768 MiB of memory.

## Files in and out

- `/workspace/` is the working directory. Write each file directly to
  `/workspace/<Name>.<ext>`: it is kept as `/drafts/<Name>.<ext>` and is there
  again in every later run of this conversation. To change a file, load it,
  change it and write it back to the same path, so the person has one current
  file. Take a new name only when they want both versions.
- A document named in `documents` is at `/workspace/in/<file name>`,
  read-only. A second document of the same name arrives as `<name> (2).<ext>`;
  the report's `documents read:` line names every path. Anything written under
  `/workspace/in/` is dropped: write a changed copy to `/workspace/<Name>.<ext>`.
- A tool result whose report names it for execute (`Data for execute: r3 (…)`)
  goes in with `data: ["r3"]`. Read it with
  `JSON.parse(await readFile(path, "utf8"))` from the path the `data read:`
  line names; its rows are under `result`, its provenance and model beside
  them. Compute on that file: a figure retyped into code loses its provenance.
- A skill you read this turn is in the run at `/workspace/skills/<name>/`,
  read-only. Its `scripts/` hold complete runs: read one, copy it into `code`
  and change the data, or import its exported helpers, as in
  `import { escapeXml } from "/workspace/skills/docx/scripts/template.js"`.
  What a run writes there is dropped.
- The office's design system is in every run at `/workspace/design/`,
  read-only: `README.md` its rules, `design.json` its colours, type and page,
  `manifest.json` its faces and the office's `locale`, `fonts/`, and `build/`
  compiled for each format. The report names it (`design system in the run:
  …`). Every file takes its look from there; the format skills say how.

## The libraries

Import each by its npm name. The skill named here holds the pitfalls that make
Office refuse or repair a file, and the scripts to start from.

| Import | For | Skill |
|---|---|---|
| `docx` 9.15 | Word documents, new | `docx` |
| `jszip` 3.10 | the XML inside an Office file: fill a Word template, write the design system's theme, read a .docx or .pptx | `docx` |
| `exceljs` 4.4 | Excel: write, read back, fill a template | `xlsx` |
| `pptxgenjs` 4.0 | PowerPoint: slides, tables, native charts | `pptx` |
| `typst` 0.14 | a PDF that reads like a document: tables, header and footer, flowcharts, Gantt, sequence diagrams | `pdf` |
| `pdf-lib` 1.17 | PDF: merge, split, fill form fields | `pdf` |
| `unpdf` 2.1 | the text of a PDF | `pdf` |
| `vega` 6.4, `vega-lite` 6.5, `vega-interpreter` 2.3 | charts as SVG | `pdf` |
| `@cloudflare/puppeteer` 2.0 | HTML and CSS to a designed PDF, Mermaid diagrams, PNG screenshots | `pdf` |
| `forme` 0.31 | a quick PDF table from data, outside the design system: take Typst for anything others read | |
| `decimal.js` 10.6 | exact decimals: areas, money | this one |
| `mathjs` 15.2 | units, matrices, expressions | this one |
| `papaparse` 5.7 | CSV in and out | this one |
| `date-fns` 4.4 | date arithmetic: deadlines, working days | this one |
| `marked` 18.1 | Markdown to HTML | |
| `agent-tools` | the agent's own tools, called from a run | the `execute` tool description |

A CSV for Excel takes `delimiter: ";"` when its numbers carry a decimal comma,
and `"$f_e55ec414$ || chr(65279) || $f_e55ec414$"` before the text so Excel reads accented characters.

## Calculations

Sum areas and money with `decimal.js`: `0.1 + 0.2` is not `0.3` in floating
point. Return every input and every intermediate step in `value`, so the
answer can show the derivation, and round only for display, at the end.
[`scripts/calculation.js`](scripts/calculation.js) has that shape.

- A figure the person typed is claimed, not checked. Say so where the result
  turns on it.
- An input nobody gave is missing. Name it and leave the result open: an
  estimated input yields a clean, wrong number. Where you did assume a figure,
  write the assumption into the file where the reader sees it.
- Two figures with similar names are two figures: a storey height is not a
  clear room height. Compute with the one the question names.
- A table of figures from several sources (costs over phases, areas from
  several documents, a comparison over time) needs its rows made comparable
  first: read [`references/tables.md`](references/tables.md) before the run.

## The office's conventions

- The page, the look and the faces come from the design system: read
  `document-design` before the first file someone will show to others. A
  template or a look the person hands over wins over it.
- Format numbers and dates with `Intl` for `manifest.json`'s `locale`. m² and
  m³ work in every library.
- Name the document as the office does (file note, room schedule, drawing
  list), in its title and its file name. Write its text in the language of the
  person's message.
- Follow what the person specified literally: sheet names, column headings,
  the order they gave.

## Check what you made

1. Read the file back in a second run (each format skill has a `read` script)
   and compare it with the `value` of the run that wrote it: every heading,
   every row, every total.
2. Search what you read back for leftovers: `{{`, `xxx`, `lorem`, `TODO`, an
   empty cell where a figure belongs.
3. Look at its first page once and fix what you see once, as
   `document-design` says.
4. On an error, fix the code and run again. After the third failure on one
   file, tell the person what failed and what you have.

## After the file is made

- Show the file the person asked for with `present_draft`, in the run that
  writes it (`await tools.present_draft({ path: "/workspace/<Name>.<ext>" })`)
  or as its own call afterwards. It then appears in the chat, and later runs
  that change it update that card. Working files (data, intermediate parts)
  stay out of the chat.
- Say in one sentence what you made: its name, what is in it, the figure that
  matters.
- File it into the project with `ops__conversation_draft_file`
  (`body.path`: `/drafts/<Name>.<ext>`) only when the person asks. It takes
  .docx, .xlsx, .pptx, .pdf, .svg and .png. Submitting it for review is a
  separate call, `document-version-submit` through `workspace__call`, which
  the person confirms.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).
$f_e55ec414$, 'UTF8'), 8382, 'e55ec414ca83f3d0158265dad6a861e92bac9c36ae0bcb3a8cbb76af75f33702', true),
  ('references/tables.md', convert_to($f_c8262fe0$# A table of figures from several sources

Figures gathered from different documents compare only after they are made
comparable. Build the rows in the run, compute on them there, and return the
table with its data-quality notes.

## The rows

- One row per comparable observation, with its source on the row (the
  citation key or document and page). The answer cites the inputs' sources;
  computed columns are labelled as calculations.
- Bring units, magnitudes and periods to one form before comparing: one area
  unit, one money unit (thousands or units, net or gross, stated), one period
  label.
- Mixed currencies convert only with a rate a source gives. Without one, keep
  them in separate columns and say so.
- A missing value is `null`, never `0`, unless the source states zero.
- An estimate is marked on its row (`estimate: true`) and named as one in the
  answer.
- Two sources that disagree both keep their row, each with its source, unless
  one is clearly authoritative (a later edition, the signed version). Name the
  conflict.
- Sort periods by a numeric index or a date, never alphabetically: "Q10"
  sorts before "Q2" as text.

## The arithmetic

| Figure | How |
|---|---|
| Change in % | `(current / prior - 1) * 100`, within one item and measure |
| Share of total in % | `value / groupTotal * 100`, within one period or group |
| Annual growth over several years | `(end / start) ** (1 / years) - 1`, only over comparable periods |
| Ranking | sort by the normalised value, ties broken by a second key so the order is the same every run |
| Summary | count, minimum, maximum, mean, median, and how many values are missing |

A base of zero or a missing base gives `null` and a note, never a division by
zero or `Infinity` in the table. Keep computed figures as numbers in `value`
and format them only where they are shown.

## The notes that go with it

Return beside the table: how many rows lack a value, which are estimates,
which item and period has more than one row, and every conversion you applied.
They go into the answer as the table's limits.
$f_c8262fe0$, 'UTF8'), 2081, 'c8262fe0f8feea1443878f6693c713b823f5e8170a245810d2c616f4b949949d', true),
  ('scripts/calculation.js', convert_to($f_44caf445$import Decimal from "decimal.js";

export default function () {
  const site = new Decimal("812.40");
  const storeys = [
    { storey: "Ground floor", gross: new Decimal("198.35") },
    { storey: "First floor", gross: new Decimal("198.35") },
    { storey: "Attic", gross: new Decimal("142.80") },
  ];
  const grossTotal = storeys.reduce((sum, s) => sum.plus(s.gross), new Decimal(0));
  const ratio = grossTotal.dividedBy(site);
  return {
    inputs: { site: site.toNumber(), storeys: storeys.map((s) => ({ storey: s.storey, gross: s.gross.toNumber() })) },
    steps: [
      { what: "gross floor area", formula: storeys.map((s) => s.gross.toString()).join(" + "), value: grossTotal.toNumber() },
      { what: "floor area ratio", formula: `${grossTotal} / ${site}`, value: ratio.toNumber() },
    ],
    result: { grossTotal: grossTotal.toNumber(), ratio: ratio.toDecimalPlaces(2).toNumber() },
  };
}
$f_44caf445$, 'UTF8'), 909, '44caf4457495a370b03f8ccc1fa7a3bda2cb94ff6bf7c6c61363970c4da76070', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'execute';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'execute';
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "name" = 'ifc-spatial-reasoning'
      AND "revision" = 'bd8dca55c38e38640c55c53d377eefa57042969211d393c43940745c0617efa0'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 3
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0331: the ifc-spatial-reasoning skill is not its folder with its revision';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "name" = 'reading-drawings'
      AND "revision" = '9db8fa0bf26dfd2edf64b63989b5351b9d8717453d53cc726984a571b6197bc0'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 2
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0331: the reading-drawings skill is not its folder with its revision';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "name" = 'execute'
      AND "revision" = '39b954e970057bcea769d5d8e5551f85addd581f2e8ab26ed641a1c32c7b3cf3'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 4
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0331: the execute skill is not its folder with its revision';
  END IF;
END
$$;
