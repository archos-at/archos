-- 0351: the listen-abgleich platform skill (ADR-0206, KAN-49): compare two or
-- more lists or plans line by line, or files against a chosen guideline, with
-- every deviation and its place in each file. A task made from the ARCHOS
-- template "Dateien abgleichen" attaches it; delivery 'always', so every office
-- has it without switching it on. Generated through `bff/skills/folder.ts` as
-- 0278 was (platform holder, country check included); applying it again
-- rewrites the row.
-- listen-abgleich: 2 files, revision 960c075a6aed75cecae6964a39215e6c611d54f9619e6774afb60a693edcadd8
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'listen-abgleich',
  $s_570d4545$Comparing two or more lists or plans line by line, or checking files against a chosen guideline? Every deviation with its place.$s_570d4545$,
  $s_b6c2f176$# Compare lists line by line

An office hands over two versions of a room list, a plan list and the title
blocks, or plans and a guideline, and wants to know where they disagree. The
answer is a list of deviations the person can check one by one. The error to
prevent is a deviation without a place: it cannot be checked, so it cannot be
trusted, and one guessed line makes the whole list worthless.

## Only the basis

When the run names a basis (a block headed `GRUNDLAGE`), it is the whole basis:

- Read only the files and guidelines it lists, in the versions it names. Do
  not search the project for more, and do not fill a gap from another file.
- Begin the answer with the basis: each file with its version or date, each
  guideline, or "no guideline". When the block says the run reads earlier
  versions on purpose, that sentence comes first, said as a fact, not as a
  problem.
- If a listed file cannot be read, say so at the top and compare what is left.
  Never replace it with a similar file.

Without such a block, ask which files are meant when the question does not
name them.

## Read the lists into rows first

Twenty pages of a list do not fit in an eye's comparison. Turn every list into
rows before comparing anything:

1. Read each file whole. For a spreadsheet or CSV, read it with `script-run`
   (in ARCHOS's own chat, its `execute` tool), every sheet that holds the
   list. For a PDF, read every page; a table that runs over several pages is
   one table.
2. Write each row with its place: file, sheet or page, and row number or line
   as the file shows it (the room number, the plan number, the line on the
   page).
3. Say how many rows each file has. A count that differs from the file's own
   total, or a page without rows, is a reading gap: name it.

## Match, then compare

1. **Key.** Match rows by what identifies them: a number (room, plan, unit),
   else the name, else number and name together. Say which key you used. Two
   rows with the same key in one file are a finding of their own.
2. **Normalise before comparing**, and only this: whitespace, case, decimal
   comma or point, thousands separators, units written differently (`m²`,
   `m2`, `qm`). Anything else that differs is a deviation.
3. **Compare every other column** both lists have. A column only one list has
   is named once, not reported per row.
4. Areas and other measures: report any difference, with both values and the
   difference. Never round a difference away; if the person named a
   tolerance, mark the rows above it.

## The answer

A table, one deviation per line, in the order of the first file:

| Key | Column | File A (place) | File B (place) | Difference |
|---|---|---|---|---|
| 0.12 Lager | Fläche | 14,20 m² (p. 3, line 12) | 14,02 m² (Sheet1, row 18) | −0,18 m² |

Write the Key and Column cells the same way in every run: the key exactly as
the file spells it (no added words), the column under the header the file
gives it. A repeated task compares its runs by Key and Column, so a finding
spelled differently next time counts as fixed and new at once.

Then, each as its own short list with places:

- **Only in one file**: rows that have no partner. Never pair them with a
  guess; a likely renaming is mentioned as "maybe the same as …", still listed
  here.
- **Not comparable**: rows that could not be read or matched, and why.

Close with the counts: rows per file, matched, deviations, only in one file.
Say "no deviations" only when every row was matched and compared.

## Against a guideline

When the basis names a guideline or a standard, every finding names two
places: where in the file (plan, page, room or row) and where in the
guideline (section, paragraph or table, as the knowledge base returns it).
Look the provision up in the knowledge base before you cite it; a provision
you cannot find there is not cited, and the finding says that the provision
was not found. A requirement the files cannot show (a value that is not drawn
or not listed) is "not shown in the files", never a pass or a fail.

More on matching and reading traps: [matching traps](references/matching.md).$s_b6c2f176$,
  $s_df1028a1${"agents":"researcher","title":"Comparing lists"}$s_df1028a1$::jsonb,
  true, 'always', '960c075a6aed75cecae6964a39215e6c611d54f9619e6774afb60a693edcadd8', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'listen-abgleich');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_750e577c$---
name: listen-abgleich
description: Comparing two or more lists or plans line by line, or checking files against a chosen guideline? Every deviation with its place.
metadata:
  agents: researcher
  title: Comparing lists
---

# Compare lists line by line

An office hands over two versions of a room list, a plan list and the title
blocks, or plans and a guideline, and wants to know where they disagree. The
answer is a list of deviations the person can check one by one. The error to
prevent is a deviation without a place: it cannot be checked, so it cannot be
trusted, and one guessed line makes the whole list worthless.

## Only the basis

When the run names a basis (a block headed `GRUNDLAGE`), it is the whole basis:

- Read only the files and guidelines it lists, in the versions it names. Do
  not search the project for more, and do not fill a gap from another file.
- Begin the answer with the basis: each file with its version or date, each
  guideline, or "no guideline". When the block says the run reads earlier
  versions on purpose, that sentence comes first, said as a fact, not as a
  problem.
- If a listed file cannot be read, say so at the top and compare what is left.
  Never replace it with a similar file.

Without such a block, ask which files are meant when the question does not
name them.

## Read the lists into rows first

Twenty pages of a list do not fit in an eye's comparison. Turn every list into
rows before comparing anything:

1. Read each file whole. For a spreadsheet or CSV, read it with `script-run`
   (in ARCHOS's own chat, its `execute` tool), every sheet that holds the
   list. For a PDF, read every page; a table that runs over several pages is
   one table.
2. Write each row with its place: file, sheet or page, and row number or line
   as the file shows it (the room number, the plan number, the line on the
   page).
3. Say how many rows each file has. A count that differs from the file's own
   total, or a page without rows, is a reading gap: name it.

## Match, then compare

1. **Key.** Match rows by what identifies them: a number (room, plan, unit),
   else the name, else number and name together. Say which key you used. Two
   rows with the same key in one file are a finding of their own.
2. **Normalise before comparing**, and only this: whitespace, case, decimal
   comma or point, thousands separators, units written differently (`m²`,
   `m2`, `qm`). Anything else that differs is a deviation.
3. **Compare every other column** both lists have. A column only one list has
   is named once, not reported per row.
4. Areas and other measures: report any difference, with both values and the
   difference. Never round a difference away; if the person named a
   tolerance, mark the rows above it.

## The answer

A table, one deviation per line, in the order of the first file:

| Key | Column | File A (place) | File B (place) | Difference |
|---|---|---|---|---|
| 0.12 Lager | Fläche | 14,20 m² (p. 3, line 12) | 14,02 m² (Sheet1, row 18) | −0,18 m² |

Write the Key and Column cells the same way in every run: the key exactly as
the file spells it (no added words), the column under the header the file
gives it. A repeated task compares its runs by Key and Column, so a finding
spelled differently next time counts as fixed and new at once.

Then, each as its own short list with places:

- **Only in one file**: rows that have no partner. Never pair them with a
  guess; a likely renaming is mentioned as "maybe the same as …", still listed
  here.
- **Not comparable**: rows that could not be read or matched, and why.

Close with the counts: rows per file, matched, deviations, only in one file.
Say "no deviations" only when every row was matched and compared.

## Against a guideline

When the basis names a guideline or a standard, every finding names two
places: where in the file (plan, page, room or row) and where in the
guideline (section, paragraph or table, as the knowledge base returns it).
Look the provision up in the knowledge base before you cite it; a provision
you cannot find there is not cited, and the finding says that the provision
was not found. A requirement the files cannot show (a value that is not drawn
or not listed) is "not shown in the files", never a pass or a fail.

More on matching and reading traps: [matching traps](references/matching.md).
$f_750e577c$, 'UTF8'), 4370, '750e577cd52b637e914db297d11810314caa250884a248871e56f9c1c24c3524', true),
  ('references/matching.md', convert_to($f_bc23ab3a$# Matching traps

- **Renumbered rows.** When most keys of one list are shifted by one (0.11 is
  now 0.12), the rooms were renumbered. Say so once and match by name for that
  range, naming the range.
- **Merged and split rows.** One room in list A, two in list B with the same
  number and suffixes (0.12a, 0.12b): report it as a split with the sum of the
  areas next to the old area.
- **Sums and subtotals.** Rows that add up a group are not rooms. Compare them
  as sums, after the rows: a differing sum whose rows all match means a row is
  missing from one list.
- **Repeated headers.** A header row repeated on every page of a PDF is not a
  data row. A page break inside a row joins the two halves.
- **Index and revision.** For plan lists, the plan number is the key and the
  index (revision letter or number) is a column. A title block with a newer
  index than the plan list is a deviation in either direction.
- **Dates.** Compare dates as dates: 03.11.2026, 3.11.26 and 2026-11-03 are the
  same day.
- **Empty against zero.** An empty cell and a 0 are different; report it, the
  person decides.
$f_bc23ab3a$, 'UTF8'), 1113, 'bc23ab3a9532dc53521ecb2f2b08b650750518e3213619c534e0952e0deeab0f', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'listen-abgleich';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'listen-abgleich'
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
    WHERE "name" = 'listen-abgleich'
      AND "published"
      AND "delivery" = 'always'
      AND "revision" = '960c075a6aed75cecae6964a39215e6c611d54f9619e6774afb60a693edcadd8'
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = 2
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  ) THEN
    RAISE EXCEPTION '0351: the listen-abgleich skill is not seeded as a published always folder with its revision';
  END IF;
END
$$;
