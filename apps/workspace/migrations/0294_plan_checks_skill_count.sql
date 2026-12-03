-- 0294: the plan-checks platform skill (ADR-0206) counts the way the count now
-- works: by the person's words or a pointed symbol, the places to check apart,
-- and what was not looked at named, never reported as zero. Generated from
-- 0293 through `bff/skills/folder.ts` as 0293 was: case 4 in SKILL.md and its
-- worked example rewritten, the hashes and the revision computed again;
-- applying it again rewrites the row.

-- plan-checks: 3 files, revision dfbf366e0fef951587b5f4a7746b19e3653ce2d7ebcaa1c56fc72a042bb0bf1b
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'plan-checks',
  $s_9dd007fb$Checking plans? Against the room schedule, a new index, a consultant's plan; a count, a site photo, the sheet list, or a plan check handed to you.$s_9dd007fb$,
  $s_7143acd3$# Check plans

Six cases an architect brings, in the order they meet them, each worked with
the operations a person uses. The error to prevent is a check that writes on
its own word, or reports as checked what it never read.

## Every case

- **Ask before you write.** Say what you will compare, at which index, what
  you leave out and why; write after the person's yes. Your findings stay
  proposals (`canvas__mark`). Resolving or carrying a mark, linking two files
  as indexes of one drawing and starting a plan check each need the person's
  yes in this conversation; a check they started is the yes for its points,
  never for resolving.
- **Show it on the plan.** The result is the card a call returns
  (`revision_compare`, `plan_check`) or the marks on the sheet. The text gives
  the counts and the two or three places to look at first, never a list of
  fifty rooms.
- **Name what was not read or not decidable.** A scan, a page without stamps,
  a file without a header row, a restricted folder, an estimated scale, a
  verdict below 0.5, a number listed twice: say which file and page, and why.
  On an unread region set a `not_read` finding. Never fill a gap with a guess.
- **Numbers as given**, with interval and provenance; never recompute one.
- **Set aside stays aside.** Give a finding its `subject` (room number,
  schedule row). A finding a person set aside (`annotation-set-aside`, with a
  reason) is not raised again: `annotation-batch-create` and `canvas__mark`
  list it under `notRaised`; a single `annotation-create` answers 409
  `set-aside-earlier` with it in `details.notRaised`. Say "2 set aside
  earlier, not raised again" in one line and never propose it again.

## Names

In the chat an operation runs through `workspace__call`, at the door through
`call-operation`. Four have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `canvas__mark` (20 a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
| `canvas__update` | `annotation-update` |
| `canvas__marks` | `annotation-list` |

A finding has a `finding` state and the `kind` that goes with it: `deviation`
a `defect`, `undecidable` a `question`, `met` and `not_read` (a region only) a
`hint`. Its evidence is in `basis`: the schedule row,
both printed figures, the measured value with its interval. The same finding on
two files: one write per file, the same `link` (chat) or `findingGroupId`
(door). Read `canvas__marks` first so nothing is marked twice.

## 1. Floor plans against the room schedule

"Raumbuch prüfen", "Grundrisse mit dem Raumbuch abgleichen", "check the plans
against the room schedule".

1. `document-list`: up to 8 floor plan PDFs and the schedule (xlsx, csv, or a
   PDF that prints a table). Ask when more than one schedule fits.
2. `project-room-schedule-compare` with `plans` and `scheduleId`.
3. Report `counts`, then each `differs` room (column, both values),
   `only_in_plan`, `only_in_schedule`, `ambiguous` and `unread` with its
   reason. A `measured` area at an estimated scale decides nothing.
4. On yes, a `deviation` per differing room at its plan `box`, the row as
   `basis`.

## 2. A new index of a plan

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

## 3. A consultant's plan against ours

"Durchbruchsplan gegen unseren Grundriss", "check the engineer's openings on
our plan".

1. Confirm which file is ours and which pages pair. `document-revision-compare`
   on ours with `older` = the consultant's; no link is needed.
2. `method: geometry` laid the sheets on one another by shared printed texts;
   any other method compared pictures: say the placement is approximate.
3. Per place, `look` at both, `drawing_measure` for a size at a confirmed
   scale. Findings go on our plan, each mirrored on theirs with one `link`.

## 4. Counting an element

"wie viele Steckdosen", "zähl die Türen im EG", "count the doors".

1. `drawing_measure` `count` with `what` in the person's words ("doors",
   "Steckdosen") and `region` for the area they framed or named (none: the
   page). Only when the words fit no symbol, `look` for one clean instance
   on the plan, not in the legend, and pass it as `from`.
2. Give the number found and the places to check apart; `canvas__highlight`
   a few of those. Name what was not looked at (`could not be looked at`,
   `were not looked at`) and the remedy as given. "No count" is never zero.
3. Places become findings only on request, in the state the person names:
   one `annotation-batch-create` with one `findingGroupId`, or `canvas__mark`
   20 at a time.

## 5. A site photo against the open marks

"Foto von der Baustelle", "ist das behoben?", "does the photo show it fixed".

1. `site-photo-check` (`id`: the photo); `site-photo-check-get` reads the last.
2. Per mark: number, file, verdict `fixed`, `still` or `unclear`. `outcome`
   `partly` or `failed` asked only some marks; `leftOut` counts marks past the
   limit. Never say "the photo shows none" then.
3. Where `proposal` is `resolve`, ask; resolve only what the person names.

## 6. The sheets and the current index

"Planliste", "welcher Index ist aktuell", "which sheets do we have".

1. `project-sheet-list`, with `kind: drawing` or a `drawingNumber`; follow
   `nextCursor`.
2. `laterIndex` names a document printing the number at a higher index: that
   one is current. A null number, index or scale was not read from the title
   block: say so.

## A plan check

When several files are to be checked and recorded ("abgleichen",
"Planabgleich"), propose one: `plan-check-create` with the files at their
revision (`role` `subject` or `reference`), `focus`, `purpose` and the check
points, one line each. Its card is the proposal; say what it leaves out. Call
`plan-check-start` only when the person asks to start this one.

Woken by a started check, work its points with the cases above and record as
you go: [running a plan check](references/running-a-plan-check.md). Calls and
answers per case: [worked examples](references/worked-examples.md).$s_7143acd3$,
  $s_c225fcc2${"agents":"researcher","title":"Checking plans"}$s_c225fcc2$::jsonb,
  true, 'always', 'dfbf366e0fef951587b5f4a7746b19e3653ce2d7ebcaa1c56fc72a042bb0bf1b', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'plan-checks');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_d0b4db7b$---
name: plan-checks
description: Checking plans? Against the room schedule, a new index, a consultant's plan; a count, a site photo, the sheet list, or a plan check handed to you.
metadata:
  agents: researcher
  title: Checking plans
---

# Check plans

Six cases an architect brings, in the order they meet them, each worked with
the operations a person uses. The error to prevent is a check that writes on
its own word, or reports as checked what it never read.

## Every case

- **Ask before you write.** Say what you will compare, at which index, what
  you leave out and why; write after the person's yes. Your findings stay
  proposals (`canvas__mark`). Resolving or carrying a mark, linking two files
  as indexes of one drawing and starting a plan check each need the person's
  yes in this conversation; a check they started is the yes for its points,
  never for resolving.
- **Show it on the plan.** The result is the card a call returns
  (`revision_compare`, `plan_check`) or the marks on the sheet. The text gives
  the counts and the two or three places to look at first, never a list of
  fifty rooms.
- **Name what was not read or not decidable.** A scan, a page without stamps,
  a file without a header row, a restricted folder, an estimated scale, a
  verdict below 0.5, a number listed twice: say which file and page, and why.
  On an unread region set a `not_read` finding. Never fill a gap with a guess.
- **Numbers as given**, with interval and provenance; never recompute one.
- **Set aside stays aside.** Give a finding its `subject` (room number,
  schedule row). A finding a person set aside (`annotation-set-aside`, with a
  reason) is not raised again: `annotation-batch-create` and `canvas__mark`
  list it under `notRaised`; a single `annotation-create` answers 409
  `set-aside-earlier` with it in `details.notRaised`. Say "2 set aside
  earlier, not raised again" in one line and never propose it again.

## Names

In the chat an operation runs through `workspace__call`, at the door through
`call-operation`. Four have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `canvas__mark` (20 a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
| `canvas__update` | `annotation-update` |
| `canvas__marks` | `annotation-list` |

A finding has a `finding` state and the `kind` that goes with it: `deviation`
a `defect`, `undecidable` a `question`, `met` and `not_read` (a region only) a
`hint`. Its evidence is in `basis`: the schedule row,
both printed figures, the measured value with its interval. The same finding on
two files: one write per file, the same `link` (chat) or `findingGroupId`
(door). Read `canvas__marks` first so nothing is marked twice.

## 1. Floor plans against the room schedule

"Raumbuch prüfen", "Grundrisse mit dem Raumbuch abgleichen", "check the plans
against the room schedule".

1. `document-list`: up to 8 floor plan PDFs and the schedule (xlsx, csv, or a
   PDF that prints a table). Ask when more than one schedule fits.
2. `project-room-schedule-compare` with `plans` and `scheduleId`.
3. Report `counts`, then each `differs` room (column, both values),
   `only_in_plan`, `only_in_schedule`, `ambiguous` and `unread` with its
   reason. A `measured` area at an estimated scale decides nothing.
4. On yes, a `deviation` per differing room at its plan `box`, the row as
   `basis`.

## 2. A new index of a plan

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

## 3. A consultant's plan against ours

"Durchbruchsplan gegen unseren Grundriss", "check the engineer's openings on
our plan".

1. Confirm which file is ours and which pages pair. `document-revision-compare`
   on ours with `older` = the consultant's; no link is needed.
2. `method: geometry` laid the sheets on one another by shared printed texts;
   any other method compared pictures: say the placement is approximate.
3. Per place, `look` at both, `drawing_measure` for a size at a confirmed
   scale. Findings go on our plan, each mirrored on theirs with one `link`.

## 4. Counting an element

"wie viele Steckdosen", "zähl die Türen im EG", "count the doors".

1. `drawing_measure` `count` with `what` in the person's words ("doors",
   "Steckdosen") and `region` for the area they framed or named (none: the
   page). Only when the words fit no symbol, `look` for one clean instance
   on the plan, not in the legend, and pass it as `from`.
2. Give the number found and the places to check apart; `canvas__highlight`
   a few of those. Name what was not looked at (`could not be looked at`,
   `were not looked at`) and the remedy as given. "No count" is never zero.
3. Places become findings only on request, in the state the person names:
   one `annotation-batch-create` with one `findingGroupId`, or `canvas__mark`
   20 at a time.

## 5. A site photo against the open marks

"Foto von der Baustelle", "ist das behoben?", "does the photo show it fixed".

1. `site-photo-check` (`id`: the photo); `site-photo-check-get` reads the last.
2. Per mark: number, file, verdict `fixed`, `still` or `unclear`. `outcome`
   `partly` or `failed` asked only some marks; `leftOut` counts marks past the
   limit. Never say "the photo shows none" then.
3. Where `proposal` is `resolve`, ask; resolve only what the person names.

## 6. The sheets and the current index

"Planliste", "welcher Index ist aktuell", "which sheets do we have".

1. `project-sheet-list`, with `kind: drawing` or a `drawingNumber`; follow
   `nextCursor`.
2. `laterIndex` names a document printing the number at a higher index: that
   one is current. A null number, index or scale was not read from the title
   block: say so.

## A plan check

When several files are to be checked and recorded ("abgleichen",
"Planabgleich"), propose one: `plan-check-create` with the files at their
revision (`role` `subject` or `reference`), `focus`, `purpose` and the check
points, one line each. Its card is the proposal; say what it leaves out. Call
`plan-check-start` only when the person asks to start this one.

Woken by a started check, work its points with the cases above and record as
you go: [running a plan check](references/running-a-plan-check.md). Calls and
answers per case: [worked examples](references/worked-examples.md).
$f_d0b4db7b$, 'UTF8'), 7198, 'd0b4db7b3a2d68a3380472b9f46247afdd5248060e1925d11d421f61195f1b4e', true),
  ('references/running-a-plan-check.md', convert_to($f_a010e2c0$# Running a plan check

A plan check is one object the person, the chat agent and an outside agent
share: its files at a revision, a focus, a purpose, check points, its findings
and its coverage. The person confirms it before anything runs; you then work it
with your normal tools and record what you did through the same operations
every client uses.

## Proposing one

1. `document-list` for the files; `document-version-list` when the person
   names an older revision than the current one.
2. `plan-check-create`:
   - `title`: short, in the person's language ("EG gegen Raumbuch").
   - `documents`: each `documentId`, `versionId` when not the current one,
     `role` `subject` (checked) or `reference` (checked against), `pages`
     when not all, a `note` saying why this file.
   - `focus`: any of `dimensions`, `areas`, `fire_escape`, `accessibility`,
     `openings`; empty is general.
   - `points`: one line each, what a person can tick off ("Raumflächen EG
     gegen Raumbuch, ±0,5 %"). A check without points cannot start.
3. The `plan_check` card is the proposal. In the text say what is compared,
   what is not and why (a scan, a file in a restricted folder, a file of
   another project), and that the person starts it from the card.
4. A change the person asks for before the start: `plan-check-update`
   (`documents` and `points` replace the lists). Once it runs, 409.

`plan-check-start` runs only on the person's own yes: call it when they asked
to start this check, never because the plan looks ready. At the door it may
answer with the check's link for the person to start it there.

## Working a started check

The turn says a plan check woke you, with its id. Nobody watches live and
nobody answers a question in this turn.

1. `plan-check-get`: files with revision and role, points with outcome,
   findings so far.
2. Per point, the case that fits:

   | Point is about | Case |
   |---|---|
   | rooms, areas, names against a list | 1, room schedule |
   | what changed against an older index, open marks | 2, new index |
   | a consultant's plan against ours, openings | 3, consultant |
   | how many of an element | 4, count |
   | a dimension, a clear width, a distance | `drawing_measure` with `threshold_min`/`threshold_max` from the requirement you looked up |

3. Set each finding with `canvas__mark` (`document` names the file). They
   stay proposals; the person takes them over on the check's page.
4. `canvas__marks` on that file for the new annotations' ids, then
   `plan-check-finding-add` with `annotationIds` (at most 100 a call). An id
   in `refused` is not on the check's files: leave it.
5. `plan-check-point-record` as you go, not at the end: `checked`, or
   `not_checked` / `undecidable` with a `reason` the person reads ("Seite 3
   ist ein Scan", "Maßstab nur geschätzt, keine Kalibrierung"). `add` appends
   a point found along the way.
6. `plan-check-finish` with `summary`: two to five sentences, the findings by
   group and what was not checked. Points still `planned` become not reached.

Never resolve, carry or dismiss a mark in a run: those are the person's.
Never cancel a check you did not start; when the files cannot be read at all,
record every point `not_checked` with the reason and finish.

## Refusals

| Code | Means | Do |
|---|---|---|
| `plan-check-not-planned` | it is already running or ended | read it again with `plan-check-get` |
| `plan-check-not-running` | outcomes and findings only while it runs | stop recording; say so |
| `plan-check-no-points` | nothing to check | add points with `plan-check-update` |
| `plan-check-document-elsewhere` | a file of another project | leave it out and say why |
| `plan-check-no-version` | the file has no readable version | leave it out and say why |
| `plan-check-budget` | the run budget is spent | the person reads it; nothing to retry |
$f_a010e2c0$, 'UTF8'), 3871, 'a010e2c061ec75258850bbf87bb9930bb20fe719855aa78208b8b02e4c21fb3f', true),
  ('references/worked-examples.md', convert_to($f_37620c4e$# Worked examples

One per case, as a turn should go. Ids are shortened; inputs are
`{ params, query, body }` as `describe-operation` shows them. Replies are in
the person's language; the examples quote German where a person typed German.

## 1. "Gleich die Grundrisse EG und 1.OG mit dem Raumbuch ab"

1. `document-list` (`query.projectId`): `EG_Grundriss.pdf`,
   `1OG_Grundriss.pdf`, `Raumbuch.xlsx`, `Raumbuch_alt.xlsx`. Two schedules:
   ask which one; the person says the current one.
2. Before writing anything, one line: "Ich gleiche die Raumstempel von EG und
   1.OG mit Raumbuch.xlsx ab; Toleranz ±0,5 % bzw. ±0,05 m²."
3. `project-room-schedule-compare`:
   `{ params: { id: <project> }, body: { plans: [{ documentId: <EG> }, { documentId: <1OG> }], scheduleId: <Raumbuch> } }`
4. The answer: `counts` matches 31, differs 3, undecided 2, only_in_plan 1,
   only_in_schedule 2; `unread`: 1OG page 2, `no_stamps`.
5. Reply in five lines: 31 rooms agree; three differ (1.04 Bad: Fläche 6,12
   im Plan, 6,40 im Raumbuch; …); two are undecided because their stamps print
   no area and the scale is only estimated; 1.12 is on the plan only, 0.07 and
   0.08 in the schedule only; page 2 of the 1OG plan has no room stamps and was
   not compared. Ask: "Soll ich die drei Abweichungen im Plan markieren?"
6. On yes: `canvas__mark` on `EG_Grundriss.pdf`, per differing room a
   `region` at its `box`, `kind` `defect`, `finding` `deviation`, `body`
   "Fläche weicht vom Raumbuch ab", `basis` "Raumbuch.xlsx Zeile 14: 6,40 m²;
   Stempel: 6,12 m²".

## 2. "Index C vom Grundriss 1.OG ist da, was hat sich geändert?"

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
6. On yes for no. 3: `canvas__update` `{ annotation: "3", status: "resolved",
   note: "In Index C behoben: Brüstung auf 1,00 m kotiert." }`. Carrying no. 5
   and 7: at the door `annotation-update` with `carryToCurrent: true`; in the
   chat the person presses "Carry over" in the compare view.

## 3. "Leg den Durchbruchsplan vom Statiker auf unseren Grundriss EG"

1. Confirm: ours is `EG_Grundriss.pdf` page 1, theirs `TWP_Durchbrueche_EG.pdf`
   page 1.
2. `document-revision-compare` `{ params: { id: <ours> }, body: { older: <theirs>, page: 1 } }`:
   `method: geometry`, 14 places. Reply: the sheets lie on one another by
   their shared texts; 3 places matter.
3. Per place, `look` at the crop on both; `drawing_measure` `distance` for an
   opening's offset from the axis (scale `verified`: a number; `estimated`:
   a number with its caveat and no verdict).
4. Ask, then `canvas__mark` on ours, `finding` `deviation`, `basis` "TWP
   Durchbruch D12: 30×30 cm; Grundriss: keine Aussparung", `link`
   `d12-core-wall`; the same call on theirs with the same `link`.
5. Name what was not compared: page 2 of their plan has no counterpart in ours.

## 4. "Wie viele Steckdosen sind im EG?"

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

## 5. "Hier ein Foto von heute, ist das mit dem Geländer erledigt?"

1. `site-photo-check` `{ params: { id: <photo> } }`: `outcome` `checked`;
   marks: no. 12 on `2OG_Grundriss.pdf` `fixed` (`proposal` resolve), no. 4
   on `Schnitt_A.pdf` `unclear`.
2. Reply: "Das Foto zeigt Nr. 12 (Geländer Stiege 2) als behoben, Nr. 4 ist
   darauf nicht eindeutig. Soll ich Nr. 12 erledigen?"
3. On yes: `canvas__update` on `2OG_Grundriss.pdf`, no. 12, `status`
   `resolved`, `note` "Laut Baustellenfoto vom 03.12. behoben."
4. With `outcome` `partly`: "Nur ein Teil der offenen Punkte wurde gegen das
   Foto geprüft"; never "keine weiteren".

## 6. "Welcher Index vom Plan A-101 ist aktuell?"

1. `project-sheet-list` `{ params: { id: <project> }, query: { drawingNumber: "A-101" } }`:
   two rows, `A-101_B.pdf` with `revisionIndex` B and `laterIndex`
   `{ documentName: "A-101_C.pdf", revisionIndex: "C" }`.
2. Reply in one line: "Aktuell ist Index C, A-101_C.pdf."
3. "Welche Pläne haben wir?": `query: { kind: "drawing" }`, follow
   `nextCursor`; one table row per drawing number with index, scale and
   storey. A null value: "nicht aus dem Plankopf gelesen".
$f_37620c4e$, 'UTF8'), 5785, '37620c4efa2b3ba656fc66a046a6539c9144f22d74233e03268ab755c2cee3d7', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'plan-checks';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'plan-checks'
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
    WHERE "name" = 'plan-checks'
      AND "published"
      AND "delivery" = 'always'
      AND "revision" = 'dfbf366e0fef951587b5f4a7746b19e3653ce2d7ebcaa1c56fc72a042bb0bf1b'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 3
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0294: the plan-checks skill is not seeded as a published always folder with its revision';
  END IF;
END
$$;
