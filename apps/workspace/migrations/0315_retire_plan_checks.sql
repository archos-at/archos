-- 0315: plan checks („Abgleich“) are retired (ADR-0218). This is the expand
-- half: it changes data and leaves every table as it is, so the build before
-- it still starts on this schema and shows each plan check without findings.
-- A later migration labelled `migration:contract` drops the five plan_check
-- tables once production runs a build that no longer reads them.
--
-- 1. The Anmerkungen that were a plan check's findings go: they were proposals
--    and marks the agent set for a check nobody can open any more. Their
--    replies, photos and wakes, their `plan_check_findings` rows and the
--    `plan_check_not_raised` rows naming them go with them (ON DELETE CASCADE).
-- 2. The `plan-checks` platform skill becomes `reading-drawings`, written as
--    an edit of its folder in Platform -> Skills writes it: the same row, a new
--    revision, the old name's activations dropped and a `files` audit row. It
--    keeps four of its six cases (a new index, a count, a site photo, the
--    sheet list) and the rules every case follows, word for word but for the
--    names of what this release removes; the room schedule, a consultant's
--    plan and running a plan check go. Generated from 0294's folder through
--    `bff/skills/folder.ts`. An edit made in Platform -> Skills after 0294 is
--    overwritten, as applying 0294 again would.

DELETE FROM "document_annotations"
WHERE "id" IN (SELECT "annotation_id" FROM "plan_check_findings");
--> statement-breakpoint
-- reading-drawings: 2 files, revision 53ae52c81ef256f7671aa812e633a94c98fd0d575f49ab87109f6afcc1a1038b
UPDATE "platform_skills" SET
  "name" = 'reading-drawings',
  "description" = $s_061bac17$A new index, a count, a site photo or the sheet list? What the drawings say, with what was not read.$s_061bac17$,
  "body" = $s_4e6f3887$# Read drawings

Four cases an architect brings, in the order they meet them, each worked with
the operations a person uses. The error to prevent is a check that writes on
its own word, or reports as checked what it never read.

## Every case

- **Ask before you write.** Say what you will compare, at which index, what
  you leave out and why; write after the person's yes. Your findings stay
  proposals (`canvas__mark`). Resolving or carrying a mark and linking two
  files as indexes of one drawing each need the person's yes in this
  conversation.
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
   one `annotation-batch-create` with one `findingGroupId`, or `canvas__mark`
   20 at a time.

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

Calls and answers per case: [worked examples](references/worked-examples.md).$s_4e6f3887$,
  "metadata" = $s_5178673a${"agents":"researcher","title":"Reading drawings"}$s_5178673a$::jsonb,
  "revision" = '53ae52c81ef256f7671aa812e633a94c98fd0d575f49ab87109f6afcc1a1038b',
  "updated_at" = now()
WHERE "name" = 'plan-checks';
--> statement-breakpoint
DELETE FROM "curated_skill_activations" WHERE "skill_name" = 'plan-checks';
--> statement-breakpoint
DELETE FROM "platform_skill_files"
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'reading-drawings');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_f45311cb$---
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
  proposals (`canvas__mark`). Resolving or carrying a mark and linking two
  files as indexes of one drawing each need the person's yes in this
  conversation.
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
   one `annotation-batch-create` with one `findingGroupId`, or `canvas__mark`
   20 at a time.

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
$f_f45311cb$, 'UTF8'), 5299, 'f45311cb37f2a684d6d977226dd4e17f712422306d0f08615df73d62fd8f269a', true),
  ('references/worked-examples.md', convert_to($f_313d9c6d$# Worked examples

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
6. On yes for no. 3: `canvas__update` `{ annotation: "3", status: "resolved",
   note: "In Index C behoben: Brüstung auf 1,00 m kotiert." }`. Carrying no. 5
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
3. On yes: `canvas__update` on `2OG_Grundriss.pdf`, no. 12, `status`
   `resolved`, `note` "Laut Baustellenfoto vom 03.12. behoben."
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
$f_313d9c6d$, 'UTF8'), 3601, '313d9c6d9c7b44610d244aa8fbfef6f79e82d02d467a659aa7fd7c28b0d07944', true)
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
  IF EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'plan-checks')
    OR EXISTS (
      SELECT 1 FROM "platform_skills"
      WHERE "name" = 'reading-drawings'
        AND NOT (
          "revision" = '53ae52c81ef256f7671aa812e633a94c98fd0d575f49ab87109f6afcc1a1038b'
          AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 2
          AND EXISTS (
            SELECT 1 FROM "platform_skill_files"
            WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
          )
        )
    ) THEN
    RAISE EXCEPTION '0315: the plan-checks skill is not the reading-drawings folder with its revision';
  END IF;
END
$$;
