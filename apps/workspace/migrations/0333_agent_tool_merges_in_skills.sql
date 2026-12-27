-- 0333: the chat agent has fewer tools, and the reading-drawings skill
-- that names them follows. canvas__point and canvas__highlight are one tool,
-- canvas__room, which points or frames when given a place; changing a mark
-- runs `annotation-update` through `workspace__call`, so the skill's table of
-- native tools loses that row and its worked examples call the operation.
-- The text is 0331's; every other byte is its. Written as 0331 wrote its
-- edit: the same row, a new revision, the files written again with their size
-- and sha256, and a `files` audit row. An edit made in Platform -> Skills
-- after 0331 is overwritten.

-- reading-drawings: 2 files, revision e182a6874083cdaea53594531fd17a17fca5993b499a546cf5cec4c5fa8beef8
UPDATE "platform_skills" SET
  "description" = $s_061bac17$A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.$s_061bac17$,
  "body" = $s_619351fc$# Read drawings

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
`call-operation`. Three have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `ops__annotation_create` (one mark a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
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
2. Give the number found and the places to check apart; frame a few
   of those with `canvas__room`. Name what was not looked at (`could not be looked at`,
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

Calls and answers per case: [worked examples](references/worked-examples.md).$s_619351fc$,
  "metadata" = $s_5178673a${"agents":"researcher","title":"Reading drawings"}$s_5178673a$::jsonb,
  "revision" = 'e182a6874083cdaea53594531fd17a17fca5993b499a546cf5cec4c5fa8beef8',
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
  ('SKILL.md', convert_to($f_a0730334$---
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
`call-operation`. Three have a native tool in the chat:

| Chat | Door |
|---|---|
| `drawing_measure` | `document-measure` |
| `ops__annotation_create` (one mark a call) | `annotation-create`, `annotation-batch-create` (200, all or none) |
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
2. Give the number found and the places to check apart; frame a few
   of those with `canvas__room`. Name what was not looked at (`could not be looked at`,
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
$f_a0730334$, 'UTF8'), 5316, 'a073033456cb3d637c892967fb2e5cb4e8d63569e513f32e812f6bfcc12fd1bf', true),
  ('references/worked-examples.md', convert_to($f_049965f8$# Worked examples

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
6. On yes for no. 3: `annotation-update` `{ params: { annotationId: "3" },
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
   eine Datendose habe ich nicht gezählt." Frame the two with `canvas__room`.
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
3. On yes: `annotation-update` `{ params: { id: "2OG_Grundriss.pdf",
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
$f_049965f8$, 'UTF8'), 3683, '049965f87a3c80dedda5452b391bc68f209b5a5d02057164406cb43d2f2a5752', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'reading-drawings';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'files', "revision", "delivery", "published", 'migration'
FROM "platform_skills"
WHERE "name" = 'reading-drawings';
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "name" = 'reading-drawings'
      AND "revision" = 'e182a6874083cdaea53594531fd17a17fca5993b499a546cf5cec4c5fa8beef8'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 2
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0333: the reading-drawings skill is not its folder with its revision';
  END IF;
END
$$;
