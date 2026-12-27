-- 0306: the ifc-spatial-reasoning platform skill (ADR-0206) describes
-- clearHeight as it now measures: each ray stops at the nearest element, and
-- stairs, ramps, railings and whatever the ray starts inside are let through.
-- The worked survey example moves to the attic, where the outliers now are.
-- Generated from 0278 through `bff/skills/folder.ts` as 0278 was: SKILL.md and
-- references/pitfalls.md edited, the hashes and the revision computed again;
-- applying it again rewrites the row.

-- ifc-spatial-reasoning: 3 files, revision 1ed430af85d0df8f1eed997b24048c8263e2f39edcd4d091bc1cc314a6b0b9c8
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'ifc-spatial-reasoning',
  $s_b762e645$A figure from the building model? Measure it, and name it right.$s_b762e645$,
  $s_eb8ac869$# Measure on the model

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

`ifc_query` reads what the file **declares**: fast, model-wide, empty where the
export wrote nothing. `ifc_measure` measures the **geometry**, also where
nothing is declared, always with a tolerance.

| The question | Call |
|---|---|
| How many, which, what value the file holds | `ifc_query`: `types`, `elements`, `aggregate`, `properties` |
| Room schedule, quantities by material | `ifc_query`: `schedule`, `takeoff` |
| How complete the model is, what changed | `ifc_query`: `health`, `compare`, `compliance-diff` |
| One measure on one element or a known id list | `ifc_measure`: `measure` |
| One measure across a storey, a room group, a type | `ifc_measure`: `survey` |
| Every measure on one element | `ifc_measure`: `element_profile` |
| A measure between two elements | `ifc_measure`: `distance`, `clearance`, `overhang` |
| What borders, contains or lies above what | `ifc_measure`: `relations` |
| A whole fire-safety or envelope question | `ifc_measure`: `fire`, `envelope`, each with `kind` |

With several models in the project, set `model_name` to a piece of the file
name. Without it the tool answers with the list of models: pass that on rather
than pick one.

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
- Every GlobalId and rule id comes from a line `ifc_query` or `ifc_measure`
  returned this turn (rule ids from `ifc_query` with
  `operation: "compliance"`). An invented id highlights the wrong element and
  looks real.
- `status` follows the provision: `info` until a limit is applied. A red
  `fail` is a finding and needs a clause behind it.$s_eb8ac869$,
  $s_1399a8e1${"agents":"researcher","cards":"ifc_viewer,ifc_element,ifc_schedule,ifc_compliance,ifc_diff","title":"Measuring the model"}$s_1399a8e1$::jsonb,
  true, 'always', '1ed430af85d0df8f1eed997b24048c8263e2f39edcd4d091bc1cc314a6b0b9c8', 'migration'
)
ON CONFLICT ("name") DO UPDATE SET
  "description" = EXCLUDED."description",
  "body" = EXCLUDED."body",
  "metadata" = EXCLUDED."metadata",
  "published" = true,
  "delivery" = 'always',
  "revision" = EXCLUDED."revision",
  "updated_at" = now();
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'ifc-spatial-reasoning');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_32ed146f$---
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

`ifc_query` reads what the file **declares**: fast, model-wide, empty where the
export wrote nothing. `ifc_measure` measures the **geometry**, also where
nothing is declared, always with a tolerance.

| The question | Call |
|---|---|
| How many, which, what value the file holds | `ifc_query`: `types`, `elements`, `aggregate`, `properties` |
| Room schedule, quantities by material | `ifc_query`: `schedule`, `takeoff` |
| How complete the model is, what changed | `ifc_query`: `health`, `compare`, `compliance-diff` |
| One measure on one element or a known id list | `ifc_measure`: `measure` |
| One measure across a storey, a room group, a type | `ifc_measure`: `survey` |
| Every measure on one element | `ifc_measure`: `element_profile` |
| A measure between two elements | `ifc_measure`: `distance`, `clearance`, `overhang` |
| What borders, contains or lies above what | `ifc_measure`: `relations` |
| A whole fire-safety or envelope question | `ifc_measure`: `fire`, `envelope`, each with `kind` |

With several models in the project, set `model_name` to a piece of the file
name. Without it the tool answers with the list of models: pass that on rather
than pick one.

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
- Every GlobalId and rule id comes from a line `ifc_query` or `ifc_measure`
  returned this turn (rule ids from `ifc_query` with
  `operation: "compliance"`). An invented id highlights the wrong element and
  looks real.
- `status` follows the provision: `info` until a limit is applied. A red
  `fail` is a finding and needs a clause behind it.
$f_32ed146f$, 'UTF8'), 6752, '32ed146f8e5f16cd4f44d89387a467f2187f68ccf3388c3f57b2330d5e7f86d2', true),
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
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'ifc-spatial-reasoning'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "name" = 'ifc-spatial-reasoning'
      AND "published"
      AND "delivery" = 'always'
      AND "revision" = '1ed430af85d0df8f1eed997b24048c8263e2f39edcd4d091bc1cc314a6b0b9c8'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 3
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0306: the ifc-spatial-reasoning skill is not seeded as a published always folder with its revision';
  END IF;
END
$$;
