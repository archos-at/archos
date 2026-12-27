-- 0326: the format skills pdf, docx, xlsx and pptx and the brief document-design
-- replace office-pdf, office-word, office-excel, office-powerpoint and
-- office-design (ADR-0219, docs/design/file-design-system.md, slice 3). The
-- skills carry no colour, face or size: every file takes its look from the
-- design system mounted at /workspace/design/, and the house-style module
-- they imported is gone from the runner. execute names the new skills.
--
-- Each old row is renamed in place (the same id, so its audit history stays),
-- then written as the folder below, as an import in Platform -> Skills writes
-- it. An office's decision, its clone of a renamed skill (when the new name is
-- free in the same holder), a task definition's attached skill and a `/old`
-- token in its prompt move to the new name, as 0169 moved them. The old names
-- stay typed aliases (LEGACY_SKILL_NAMES). Where a row of the new name already
-- exists the old one is dropped first, so the file can be applied twice.
--
-- Generated through `bff/skills/folder.ts` as 0278 was: every folder is
-- validated as a platform skill (country check included), and name,
-- description, metadata, body and `revision` are what folder.ts derives.
-- An edit made in Platform -> Skills after 0278 to one of these is overwritten.

DELETE FROM "platform_skills" WHERE "name" = 'office-pdf'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'pdf');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'pdf', "updated_at" = now() WHERE "name" = 'office-pdf';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'office-word'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'docx');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'docx', "updated_at" = now() WHERE "name" = 'office-word';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'office-excel'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'xlsx');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'xlsx', "updated_at" = now() WHERE "name" = 'office-excel';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'office-powerpoint'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'pptx');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'pptx', "updated_at" = now() WHERE "name" = 'office-powerpoint';
--> statement-breakpoint
DELETE FROM "platform_skills" WHERE "name" = 'office-design'
  AND EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" = 'document-design');
--> statement-breakpoint
UPDATE "platform_skills" SET "name" = 'document-design', "updated_at" = now() WHERE "name" = 'office-design';
--> statement-breakpoint
-- execute: 4 files, revision db553788c267cfb28a0d05547b66525675ab75c4cb5c6a9ed0e394d9656b8c6c
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'execute',
  $s_81572c0c$Computing a figure or making a file? Runs that work first time.$s_81572c0c$,
  $s_44488b78$# Running code with execute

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
and `"$s_44488b78$ || chr(65279) || $s_44488b78$"` before the text so Excel reads accented characters.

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
- File it into the project with `file_draft` (`/drafts/<Name>.<ext>`) only when the
  person asks. It takes .docx, .xlsx, .pptx, .pdf, .svg and .png.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).$s_44488b78$,
  $s_01174761${"agents":"researcher","title":"Computing and files"}$s_01174761$::jsonb,
  true, 'always', 'db553788c267cfb28a0d05547b66525675ab75c4cb5c6a9ed0e394d9656b8c6c', 'migration'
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
  ('SKILL.md', convert_to($f_34fd921a$---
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
and `"$f_34fd921a$ || chr(65279) || $f_34fd921a$"` before the text so Excel reads accented characters.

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
- File it into the project with `file_draft` (`/drafts/<Name>.<ext>`) only when the
  person asks. It takes .docx, .xlsx, .pptx, .pdf, .svg and .png.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).
$f_34fd921a$, 'UTF8'), 8220, '34fd921a866714144557b25fd7b3c35391db2e4100b1bf592f0ccbf25d198c2d', true),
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
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'execute'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- pdf: 14 files, revision cdb1f36b7376a34f85284f2d6c5ece2456960e77f7bb14b2ce0316d1a1639225
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'pdf',
  $s_4cac5651$PDF, chart or diagram to make, fill or read? Working code here, in the office's look.$s_4cac5651$,
  $s_96261f3f$# PDFs, charts and diagrams

Read `execute` first in this conversation, and `document-design` before a
document others will read. Pick the tool by what the person wants, then read
its reference before the first run: each holds the quirks that make a run fail
or a page come out wrong.

| The person wants | Tool | Read |
|---|---|---|
| A document: file note, report, building description, schedule, minutes, anything with tables across pages, flowcharts, Gantt or sequence diagrams | Typst | [`references/typst.md`](references/typst.md) |
| A designed layout (exposé, cover, free HTML and CSS), a Mermaid diagram, a PNG of HTML | the browser | [`references/browser.md`](references/browser.md) |
| A form filled, PDFs merged or split, the text of a PDF read | `pdf-lib`, `unpdf` | [`references/pdf-lib.md`](references/pdf-lib.md) |
| A chart, as its own SVG or inside a PDF or Word file | Vega-Lite | [`references/charts.md`](references/charts.md) |

Typst needs no browser, so it is the default for anything that reads like a
document. A PDF of a Word or Excel file the run made is not made here: offer
the .docx or .xlsx.

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds, and both ways to a PDF read it whole.

- Typst: the markup starts with `build/typst.typ`, which sets the page, type,
  headings and tables and binds every slot by name (`ink`, `muted`,
  `size.small`, `font.heading`).
- The browser: the page carries `build/print.css`, which embeds the faces and
  sets the page, type and tables, with every slot as a custom property.
- Charts take `build/vega.json` as their `config`.
- Both embed the design system's faces, so the PDF shows them anywhere.
- Numbers and dates are formatted for `manifest.json`'s `locale`.

| Script | Does |
|---|---|
| [`scripts/memo.js`](scripts/memo.js) | a one-page file note with Typst: title, key figures on a band, one finding, a table with a total, a source line, a footer; `typstDesign` to import |
| [`scripts/html-report.js`](scripts/html-report.js) | an area schedule from HTML in `print.css`; `htmlDesign` and `escape` to import |
| [`scripts/chart.js`](scripts/chart.js) | a bar chart as SVG; `toSvg`, `chartConfig` and `numberLocale` to import |
| [`scripts/mermaid.js`](scripts/mermaid.js) | a Mermaid flowchart as SVG and PNG; `mermaidTheme` to import |
| [`scripts/screenshot.js`](scripts/screenshot.js) | a PNG of an HTML card holding that SVG |
| [`scripts/read.js`](scripts/read.js) | the text of each page, with `unpdf` |
| [`scripts/form.js`](scripts/form.js) | lists a form's fields and fills them |
| [`scripts/sample-form.js`](scripts/sample-form.js) | writes `/workspace/Form.pdf` with fields; `form.js` reads a form from `/workspace/in/`, so point it there to try it |

## Check it

Read every PDF you made back with `read.js` (page count, the text of each
page) and compare every heading and figure with the data the run had. A chart
drawn into a PDF is outlines: its labels cannot be searched, so state its key
figures in the text or a table as well. Then look at page 1 once, as
`document-design` says.$s_96261f3f$,
  $s_f8feecdb${"agents":"researcher","title":"PDFs and charts"}$s_f8feecdb$::jsonb,
  true, 'always', 'cdb1f36b7376a34f85284f2d6c5ece2456960e77f7bb14b2ce0316d1a1639225', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'pdf');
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
  ('SKILL.md', convert_to($f_de84f229$---
name: pdf
description: PDF, chart or diagram to make, fill or read? Working code here, in the office's look.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PDFs and charts
---

# PDFs, charts and diagrams

Read `execute` first in this conversation, and `document-design` before a
document others will read. Pick the tool by what the person wants, then read
its reference before the first run: each holds the quirks that make a run fail
or a page come out wrong.

| The person wants | Tool | Read |
|---|---|---|
| A document: file note, report, building description, schedule, minutes, anything with tables across pages, flowcharts, Gantt or sequence diagrams | Typst | [`references/typst.md`](references/typst.md) |
| A designed layout (exposé, cover, free HTML and CSS), a Mermaid diagram, a PNG of HTML | the browser | [`references/browser.md`](references/browser.md) |
| A form filled, PDFs merged or split, the text of a PDF read | `pdf-lib`, `unpdf` | [`references/pdf-lib.md`](references/pdf-lib.md) |
| A chart, as its own SVG or inside a PDF or Word file | Vega-Lite | [`references/charts.md`](references/charts.md) |

Typst needs no browser, so it is the default for anything that reads like a
document. A PDF of a Word or Excel file the run made is not made here: offer
the .docx or .xlsx.

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds, and both ways to a PDF read it whole.

- Typst: the markup starts with `build/typst.typ`, which sets the page, type,
  headings and tables and binds every slot by name (`ink`, `muted`,
  `size.small`, `font.heading`).
- The browser: the page carries `build/print.css`, which embeds the faces and
  sets the page, type and tables, with every slot as a custom property.
- Charts take `build/vega.json` as their `config`.
- Both embed the design system's faces, so the PDF shows them anywhere.
- Numbers and dates are formatted for `manifest.json`'s `locale`.

| Script | Does |
|---|---|
| [`scripts/memo.js`](scripts/memo.js) | a one-page file note with Typst: title, key figures on a band, one finding, a table with a total, a source line, a footer; `typstDesign` to import |
| [`scripts/html-report.js`](scripts/html-report.js) | an area schedule from HTML in `print.css`; `htmlDesign` and `escape` to import |
| [`scripts/chart.js`](scripts/chart.js) | a bar chart as SVG; `toSvg`, `chartConfig` and `numberLocale` to import |
| [`scripts/mermaid.js`](scripts/mermaid.js) | a Mermaid flowchart as SVG and PNG; `mermaidTheme` to import |
| [`scripts/screenshot.js`](scripts/screenshot.js) | a PNG of an HTML card holding that SVG |
| [`scripts/read.js`](scripts/read.js) | the text of each page, with `unpdf` |
| [`scripts/form.js`](scripts/form.js) | lists a form's fields and fills them |
| [`scripts/sample-form.js`](scripts/sample-form.js) | writes `/workspace/Form.pdf` with fields; `form.js` reads a form from `/workspace/in/`, so point it there to try it |

## Check it

Read every PDF you made back with `read.js` (page count, the text of each
page) and compare every heading and figure with the data the run had. A chart
drawn into a PDF is outlines: its labels cannot be searched, so state its key
figures in the text or a table as well. Then look at page 1 once, as
`document-design` says.
$f_de84f229$, 'UTF8'), 3382, 'de84f2299df3ec416040287dc4c7b64b7ca158b8c02ff5d95d73c7f2e88fd361', true),
  ('references/browser.md', convert_to($f_82a3d94b$# The browser: HTML to PDF, Mermaid, screenshots

## When there is none

If `puppeteer.launch` fails with "no browser", this deployment has none and a
retry gets the same answer. Keep the format the person asked for: a PDF with
Typst in the same design system; a diagram drawn with Typst's `fletcher` or
`timeliney`, or as an SVG chart; a Word file with that SVG beside it. A PNG of
HTML needs the browser: offer the SVG or PDF instead and say so in one
sentence, without naming the engine. On "busy", run once more first.

## The rules

- `import puppeteer from "@cloudflare/puppeteer"` and
  `const browser = await puppeteer.launch(env.BROWSER)`: ordinary Puppeteer.
  Close it in `finally`. A run may launch 2 browsers and open 10 pages.
- The page has no network. `page.goto` to an address is refused, and so is
  every request the page makes, except `data:` and `blob:` URLs. Put the HTML
  in with `page.setContent(html)`; read a file from `/workspace/` and pass its
  text, or embed it as a `data:` URL (an image, an SVG).
- Downloads, file uploads, request interception and new windows are blocked.
- `page.pdf()` and `page.screenshot()` return bytes; write them with
  `writeFile`. A run's PDFs and screenshots together stay under 50 MB.

## The design system

`/workspace/design/build/print.css` is the whole look of a page: the slots as
custom properties (`--ink`, `--text`, `--muted`, `--faint`, `--line`,
`--line-strong`, `--band`, `--accent`, `--accent-soft`, `--series-1` …,
`--font-heading`, `--font-body`, `--font-mono`), every face that may be
embedded as an `@font-face` data URL, the page through `@page`, and base rules
for the body, headings, tables and captions. Put its text into a `<style>` in
the page; there is nothing to link to.

- Anything else you style takes the custom properties for colour and face, and
  `design.json`'s `type.print` for sizes (`htmlDesign()` in `html-report.js`
  adds the blocks `meta`, `figures`, `finding`, `n` and `source` that way).
- `await page.evaluate(() => document.fonts.ready)` before `page.pdf` or a
  screenshot, or the faces are not loaded yet.
- `page.pdf({ preferCSSPageSize: true, printBackground: true })` takes the
  page from `@page`. The footer template is rendered apart from the page and
  sees none of its CSS: `htmlDesign().footer(text)` builds it from
  `design.json`.
- Escape every text from data before it goes into the HTML (`escape`).

## Mermaid

`await page.addScriptTag({ url: "http://assets.local/mermaid.min.js" })` is the
one script the page may load. Render with `theme: "base"` and the
`themeVariables` of `mermaidTheme()` in `mermaid.js` (slots, not values), and
with `htmlLabels: false` (and `flowchart: { htmlLabels: false }`), so the SVG
shows its labels in Word, in an `<img>` and in other viewers. For a PNG, put
the SVG into a page that carries `print.css` and screenshot the `svg` element;
Word takes the PNG (`ImageRun`, `type: "png"`) at the aspect ratio
`boundingBox()` measured.

## Screenshots

`deviceScaleFactor: 2` gives a sharp PNG. Screenshot an element, not the
page, to get its size exactly.
$f_82a3d94b$, 'UTF8'), 3107, '82a3d94b65b5edfbb8b8f986c0d7fe7911a04473fca43d4e3b7a01c688c70a7a', true),
  ('references/charts.md', convert_to($f_1807a819$# Charts with Vega-Lite

Write a Vega-Lite spec and pass it to `toSvg` from `chart.js`. The sandbox
forbids `eval`, so a view always takes `vega-interpreter`:
`vega.parse(spec, null, { ast: true })` and
`new vega.View(runtime, { expr: expressionInterpreter, renderer: "none" })`.
`toSvg` does both.

- The look is `/workspace/design/build/vega.json`, the spec's `config`: the
  design system's face, its `series` as the category range, quiet axes.
  `toSvg` sets it, with the number format of `manifest.json`'s `locale`
  (`numberLocale`); axes then take `format: ",.0f"`.
- A colour you set yourself comes from the config's `range.category` or
  `design.json`, never a value: the accent only on the one bar that is the
  finding.
- Bars start at zero; one colour unless a second one means something; the
  axis title names the unit.
- Where the chart goes: as its own SVG file; in a Typst PDF through `files`
  (`typst.md`); in a Word file as a PNG the browser draws (`docx`); in a deck
  as a native chart instead (`pptx`).
$f_1807a819$, 'UTF8'), 1026, '1807a819ef900f7e477b19a59739d787eeef79d0accc3048ef76f043aa42ddf5', true),
  ('references/pdf-lib.md', convert_to($f_b4f555f9$# Filling, merging and reading with pdf-lib and unpdf

`pdf-lib` changes PDFs that exist; a new page is made with Typst, because
`pdf-lib` can write text only in the PDF standard fonts, never in the design
system's face.

## Merging, splitting, stamping

- `PDFDocument.load(bytes)` opens an existing PDF; `copyPages` merges and
  splits. Save with `await pdf.save()`.
- Lengths are points (1 cm = 28.35) and `y` counts from the bottom of the
  page.
- To put a page of your own into a PDF the person sent (a cover, a note),
  make it with Typst and merge it in.

## A form

Fill a form with fillable fields through `pdf-lib`'s form API. List the fields
first (`form.js` returns name and type) and match each to what the person told
you. A field you cannot fill from what you know stays empty and is named in the
answer. A field's value is drawn in the standard fonts, which know only
WinAnsi characters: accented letters, ß, €, ², ³, °, Ø, „ “ and – work; ≤ ≥ −
≈ Δ ⌀ and the narrow space throw "WinAnsi cannot encode", so write them out.
A form without fields cannot be filled reliably here: say so.

## Reading

`extractText(await getDocumentProxy(bytes), { mergePages: false })` from
`unpdf` gives the text per page, for a PDF you made or one the person sent
(named in `documents`, at `/workspace/in/`). A scanned PDF has no text layer
and comes back empty: say so.
$f_b4f555f9$, 'UTF8'), 1394, 'b4f555f99c1b255a0b8fc182218b98964e5075736f419fa1321f7c388a4737d5', true),
  ('references/typst.md', convert_to($f_9c9ddfac$# Typst

`import { compile } from "typst"`, then
`await compile(markup, { files, inputs })` returns the PDF as a `Uint8Array`
to write to `/workspace/<Name>.pdf`. `files` maps a name the markup uses
(`"chart.svg"`, `"logo.png"`) to a string or bytes. A run takes a few seconds.

## The design system

- Start the markup with the text of `/workspace/design/build/typst.typ`:
  string concatenation, not `#import`, because a `#set` or `#show` rule in an
  imported file does not reach the document. It sets the page, the text, the
  headings and the tables, and binds the slots: `paper`, `ink`, `text-color`,
  `muted`, `faint`, `line-color`, `line-strong`, `band`, `accent`,
  `accent-soft`, `series`, `font` (`heading`, `body`, `mono`) and `size`
  (`title`, `heading`, `subheading`, `body`, `figure`, `small`, `footer`).
  Write `fill: muted`, `size: size.small`, never a value.
- Weights are not bound there; `typstDesign()` in `memo.js` adds
  `weight.heading`, `weight.body` and `weight.strong` from `design.json` and
  `manifest.json`, and the blocks `doc-title`, `figures`, `finding`, `source`
  and `footer-text`. Import `typstDesign` and write only the document.
- The faces are the design system's, from `/workspace/design/fonts/`, loaded
  for every compile. A family that is not there falls back silently, so name
  families only through `font`.
- The page has no footer of its own: `#set page(footer: footer-text(…))`.
  Page numbers are `counter(page).display("1 / 1", both: true)` inside
  `context`.

## Rules that keep a compile working

- Text from the person or a document goes in as data, not markup:
  `inputs: { data: JSON.stringify(data) }` and
  `#let data = json(bytes(sys.inputs.data))` in the markup. Pasted into the
  markup, a `#`, `*`, `_`, `$`, `<`, `@` or a leading `+` or `-` in it changes
  the document (a leading `+ ` starts a numbered list).
- `table.header(...)` repeats on every page. Right-align numbers and format
  them in JavaScript for `manifest.json`'s `locale`.
- `#pagebreak()` before a part that must start on a new page;
  `#block(breakable: false)[…]` keeps a diagram with its heading.
- These packages exist, at exactly these versions, and any other import fails:
  `@preview/fletcher:0.5.8` (flowcharts), `@preview/timeliney:0.4.0` (Gantt),
  `@preview/chronos:0.3.0` (sequence), `@preview/cetz:0.4.2` (drawing). Give
  their strokes and fills slots (`stroke: 0.6pt + ink`, `fill: band`).
- A compile error comes back on stderr with `main.typ:line:column`; the line
  counts from the top of the preamble. Fix that line and run again.
- A chart: make the SVG with `toSvg` from `chart.js`, pass it as
  `files: { "costs.svg": svg }` and place it with
  `#image("costs.svg", width: 80%)`.
- A sequence diagram:
  `#import "@preview/chronos:0.3.0"` and
  `#chronos.diagram({ import chronos: *; _par("A", display-name: "Architect"); _par("B", display-name: "Authority"); _seq("A", "B", comment: "Submission") })`.
$f_9c9ddfac$, 'UTF8'), 2964, '9c9ddfac9d5e787a22ce1f0132fe4fd0a2d1e3b74e28d15c9bcd13941d19eefd', true),
  ('scripts/chart.js', convert_to($f_dbead459$import { readFile, writeFile } from "node:fs/promises";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";

export function numberLocale(locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const part = (type, fallback) => parts.find((entry) => entry.type === type)?.value ?? fallback;
  return { decimal: part("decimal", "."), thousands: part("group", ","), grouping: [3], currency: ["", ""] };
}

export async function chartConfig() {
  const config = JSON.parse(await readFile("/workspace/design/build/vega.json", "utf8"));
  const { locale } = JSON.parse(await readFile("/workspace/design/manifest.json", "utf8"));
  return { ...config, locale: { number: numberLocale(locale) } };
}

export async function toSvg(vegaLiteSpec) {
  const spec = vegaLite.compile({ config: await chartConfig(), ...vegaLiteSpec }).spec;
  const view = new vega.View(vega.parse(spec, null, { ast: true }), { expr: expressionInterpreter, renderer: "none" });
  const svg = await view.toSVG();
  await view.finalize();
  return svg;
}

export default async function () {
  const values = [
    { stage: "Budget", eur: 412000 },
    { stage: "Cost estimate", eur: 451000 },
    { stage: "Cost calculation", eur: 448500 },
  ];
  const svg = await toSvg({
    width: 420,
    height: 240,
    data: { values },
    mark: { type: "bar" },
    encoding: {
      x: { field: "stage", type: "nominal", sort: null, title: null, axis: { labelAngle: 0 } },
      y: { field: "eur", type: "quantitative", title: "EUR net", axis: { format: ",.0f" } },
    },
  });
  await writeFile("/workspace/Cost-trend.svg", svg);
  return { file: "/workspace/Cost-trend.svg", bytes: svg.length, values };
}
$f_dbead459$, 'UTF8'), 1769, 'dbead4592e61737404cd37e4c6e990201587d2c552b3c1b84b327396e6c6299c', true),
  ('scripts/form.js', convert_to($f_414e9941$import { readFile, writeFile } from "node:fs/promises";
import { PDFCheckBox, PDFDocument, PDFTextField } from "pdf-lib";

export default async function () {
  const pdf = await PDFDocument.load(await readFile("/workspace/in/Form.pdf"));
  const form = pdf.getForm();
  const fields = form.getFields().map((field) => ({
    name: field.getName(),
    type: field instanceof PDFTextField ? "text" : field instanceof PDFCheckBox ? "checkbox" : field.constructor.name,
  }));
  const values = { project: "House 12 Sample Street", date: "18.11.2026" };
  for (const [name, value] of Object.entries(values)) form.getTextField(name).setText(value);
  form.getCheckBox("site_manager").check();
  await writeFile("/workspace/Form-filled.pdf", await pdf.save());
  return { fields, filled: Object.keys(values).length + 1 };
}
$f_414e9941$, 'UTF8'), 817, '414e99414b3717f70be0a070207b515be28039e7eb30dda2f939985701e402fe', true),
  ('scripts/html-report.js', convert_to($f_aaa94ae8$import puppeteer from "@cloudflare/puppeteer";
import { readFile, writeFile } from "node:fs/promises";

const DESIGN = "/workspace/design/";

export const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export async function htmlDesign() {
  const design = JSON.parse(await readFile(`${DESIGN}design.json`, "utf8"));
  const { locale } = JSON.parse(await readFile(`${DESIGN}manifest.json`, "utf8"));
  const css = await readFile(`${DESIGN}build/print.css`, "utf8");
  const print = design.type.print;
  const parts = `
.meta { font-size: ${print.small.size}pt; color: var(--muted); margin-bottom: 8mm; }
.figures { display: flex; gap: 8mm; background: var(--band); padding: 4mm 5mm; margin: 0 0 6mm; }
.figures b { display: block; font-family: var(--font-heading); font-weight: ${design.type.heading.weight}; font-size: ${print.figure.size}pt; line-height: ${print.figure.leading}; color: var(--ink); font-variant-numeric: tabular-nums; }
.figures span { font-size: ${print.small.size}pt; color: var(--muted); }
.finding { border-left: 1.5pt solid var(--accent); padding: 0.5mm 0 0.5mm 4mm; margin: 0 0 5mm; }
.finding strong { color: var(--accent); font-weight: ${design.type.heading.weight}; }
.n { text-align: right; white-space: nowrap; }
.source { font-size: ${print.small.size}pt; color: var(--faint); }`;
  const page = ({ title, lang, body }) =>
    `<!doctype html><html lang="${escape(lang)}"><head><meta charset="utf-8"><title>${escape(title)}</title><style>${css}${parts}</style></head><body>${body}</body></html>`;
  const footer = (left) => ({
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-family: ${escape(design.type.body.family)}, sans-serif; font-size: ${print.footer.size}pt; color: ${design.color.faint.value}; width: 100%; margin: 0 ${design.page.margin.side}mm; display: flex; justify-content: space-between;"><span>${escape(left)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  });
  return { design, locale, page, footer };
}

const rooms = [
  { room: "Living and dining", storey: "Ground floor", area: 38.4 },
  { room: "Kitchen", storey: "Ground floor", area: 11.2 },
  { room: "Bedroom 1", storey: "First floor", area: 14.85 },
  { room: "Bathroom", storey: "First floor", area: 7.9 },
];

export default async function () {
  const { locale, page, footer } = await htmlDesign();
  const area = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = rooms.reduce((sum, r) => sum + Math.round(r.area * 100), 0) / 100;
  const html = page({
    title: "Area schedule",
    lang: "en",
    body: `
    <h1>The bathroom is smaller than the brief asks for</h1>
    <div class="meta">Area schedule · House 4 Sample Way · 18.11.2026</div>
    <div class="figures">
      <div><b>${area.format(total)} m²</b><span>Usable floor area</span></div>
      <div><b>${rooms.length}</b><span>Rooms</span></div>
    </div>
    <div class="finding"><strong>Check</strong> The bathroom has ${area.format(7.9)} m²; the brief asks for ${area.format(8.5)} m².</div>
    <table>
      <thead><tr><th>Room</th><th>Storey</th><th class="n">Area m²</th></tr></thead>
      <tbody>${rooms.map((r) => `<tr><td>${escape(r.room)}</td><td>${escape(r.storey)}</td><td class="n">${area.format(r.area)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total</td><td></td><td class="n">${area.format(total)}</td></tr></tfoot>
    </table>
    <p class="source">Source: area schedule of 18.11.2026, net floor areas.</p>`,
  });

  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const tab = await browser.newPage();
    await tab.setContent(html, { waitUntil: "load" });
    await tab.evaluate(() => document.fonts.ready);
    const pdf = await tab.pdf({ preferCSSPageSize: true, printBackground: true, ...footer("House 4 Sample Way · Area schedule") });
    await writeFile("/workspace/Area-schedule.pdf", pdf);
    return { file: "/workspace/Area-schedule.pdf", total, bytes: pdf.length };
  } finally {
    await browser.close();
  }
}
$f_aaa94ae8$, 'UTF8'), 4191, 'aaa94ae8a502eaeb8ed6e85fa7062dccbaa3565d6c23c5c8963c8d81729ac76b', true),
  ('scripts/memo.js', convert_to($f_59031b44$import { readFile, writeFile } from "node:fs/promises";
import { compile } from "typst";

const DESIGN = "/workspace/design/";

export async function typstDesign() {
  const design = JSON.parse(await readFile(`${DESIGN}design.json`, "utf8"));
  const manifest = JSON.parse(await readFile(`${DESIGN}manifest.json`, "utf8"));
  const preamble = await readFile(`${DESIGN}build/typst.typ`, "utf8");
  const { family, weight: body } = design.type.body;
  const heavier = manifest.fonts.filter((font) => font.family === family && font.style === "normal" && font.weight > body).map((font) => font.weight);
  const weights = `#let weight = (heading: ${design.type.heading.weight}, body: ${body}, strong: ${heavier.length ? Math.min(...heavier) : body})\n`;
  return { design, locale: manifest.locale, preamble: preamble + weights + PARTS };
}

const PARTS = String.raw`
#let footer-text(left) = context {
  set text(size: size.footer, fill: faint)
  left
  h(1fr)
  counter(page).display("1 / 1", both: true)
}
#let doc-title(title, meta: none) = block(below: 2em, {
  text(font: font.heading, size: size.title, weight: weight.heading, fill: ink, title)
  if meta != none { v(0.6em); text(size: size.small, fill: muted, meta) }
})
#let figures(..pairs) = block(fill: band, inset: (x: 5mm, y: 4mm), width: 100%, below: 1.6em,
  grid(columns: pairs.pos().len(), column-gutter: 6mm,
    ..pairs.pos().map(((value, label)) => [#text(size: size.figure, weight: weight.heading, fill: ink, value) \ #text(size: size.small, fill: muted, label)])))
#let finding(label, body) = block(stroke: (left: 1.5pt + accent), inset: (left: 4mm, y: 1mm), below: 1.4em,
  [#text(fill: accent, weight: weight.strong, label) #h(0.4em) #body])
#let source(body) = block(above: 1.2em, text(size: size.small, fill: faint, body))
`;

const groups = [["Construction", 301000, 296000], ["Building services", 107500, 138500], ["Outdoor works", 3500, 16500]];

export default async function () {
  const { locale, preamble } = await typstDesign();
  const eur = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const signed = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const budget = groups.reduce((sum, [, value]) => sum + value, 0);
  const estimate = groups.reduce((sum, [, , value]) => sum + value, 0);
  const cells = groups.flatMap(([name, planned, estimated]) => [name, eur.format(planned), eur.format(estimated), signed.format(estimated - planned)]);
  const totals = ["Total", eur.format(budget), eur.format(estimate), signed.format(estimate - budget)];

  const markup = preamble + String.raw`
#set text(lang: sys.inputs.lang)
#set page(footer: footer-text(sys.inputs.footer))
#let data = json(bytes(sys.inputs.data))

#doc-title([The cost estimate is 9 % over budget], meta: [File note · House Linden Lane · 18.11.2026])

#figures(
  ([#data.estimate EUR], [Cost estimate, net]),
  ([#data.budget EUR], [Budget, net]),
  ([#data.over EUR], [Over budget]),
)

#finding([Over budget], [Building services are #data.services EUR over: the client asked for a heat pump instead of a gas boiler.])

= The client decides on the heat pump by 05.12.2026
Keeping the heat pump keeps the cost at #data.estimate EUR; returning to the gas boiler brings the estimate within 8.000 EUR of the budget. Outdoor works rose with the new retaining wall.

#table(columns: (1fr, auto, auto, auto), align: (left, right, right, right),
  table.header[Cost group][Budget EUR][Estimate EUR][Difference EUR],
  ..data.cells,
  table.hline(stroke: 0.75pt + ink),
  ..data.totals.map(cell => text(weight: weight.strong, fill: ink, cell)))

#source[Source: cost estimate of 18.11.2026; budget of 02.06.2026.]
`;
  const data = {
    estimate: eur.format(estimate), budget: eur.format(budget), over: signed.format(estimate - budget),
    services: eur.format(138500 - 107500), cells, totals,
  };
  const pdf = await compile(markup, { inputs: { lang: "en", footer: "House Linden Lane · File note", data: JSON.stringify(data) } });
  await writeFile("/workspace/File-note.pdf", pdf);
  return { file: "/workspace/File-note.pdf", budget, estimate, over: estimate - budget };
}
$f_59031b44$, 'UTF8'), 4177, '59031b4457db5a49284e32c009710726083c6512ab924468cecc0261db421a42', true),
  ('scripts/mermaid.js', convert_to($f_2db3417f$import puppeteer from "@cloudflare/puppeteer";
import { readFile, writeFile } from "node:fs/promises";

const diagram = `flowchart LR
  D[Design] --> S[Submission]
  S --> R{Review}
  R -- defects --> D
  R -- ok --> P[Permit]`;

export async function mermaidTheme() {
  const design = JSON.parse(await readFile("/workspace/design/design.json", "utf8"));
  const color = (slot) => design.color[slot].value;
  return {
    fontFamily: `"${design.type.body.family}", sans-serif`,
    background: color("paper"),
    primaryColor: color("paper"),
    primaryBorderColor: color("ink"),
    primaryTextColor: color("ink"),
    secondaryColor: color("band"),
    tertiaryColor: color("band"),
    lineColor: color("muted"),
    textColor: color("text"),
  };
}

export default async function () {
  const css = await readFile("/workspace/design/build/print.css", "utf8");
  const themeVariables = await mermaidTheme();
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 2 });
    await page.setContent(`<style>${css}</style><body></body>`, { waitUntil: "load" });
    await page.addScriptTag({ url: "http://assets.local/mermaid.min.js" });
    const svg = await page.evaluate(async (source, variables) => {
      mermaid.initialize({ startOnLoad: false, theme: "base", htmlLabels: false, flowchart: { htmlLabels: false }, themeVariables: variables });
      return (await mermaid.render("flow", source)).svg;
    }, diagram, themeVariables);
    await page.setContent(`<style>${css}</style><body>${svg}</body>`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const element = await page.$("svg");
    const box = await element.boundingBox();
    const png = await element.screenshot({ type: "png" });
    await writeFile("/workspace/Flow.svg", svg);
    await writeFile("/workspace/Flow.png", png);
    return { files: ["/workspace/Flow.svg", "/workspace/Flow.png"], size: { width: box.width, height: box.height } };
  } finally {
    await browser.close();
  }
}
$f_2db3417f$, 'UTF8'), 2119, '2db3417f99dc3e0c309b81880d38516f5bde1b324ae2df5f184259221056ce63', true),
  ('scripts/read.js', convert_to($f_fb509143$import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";

export default async function () {
  const pdf = await getDocumentProxy(new Uint8Array(await readFile("/workspace/File-note.pdf")));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return { totalPages, pages: text.map((page, i) => ({ page: i + 1, chars: page.length, start: page.slice(0, 400) })) };
}
$f_fb509143$, 'UTF8'), 435, 'fb509143d98e2d0db471ba936a0e7a73f4484324bf11125fb807e1b1b2204a69', true),
  ('scripts/sample-form.js', convert_to($f_557ebfcc$import { writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

export default async function () {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const form = pdf.getForm();
  form.createTextField("project").addToPage(page, { x: 160, y: 752, width: 360, height: 20 });
  form.createTextField("date").addToPage(page, { x: 160, y: 712, width: 120, height: 20 });
  form.createCheckBox("site_manager").addToPage(page, { x: 200, y: 676, width: 14, height: 14 });
  await writeFile("/workspace/Form.pdf", await pdf.save());
  return { file: "/workspace/Form.pdf" };
}
$f_557ebfcc$, 'UTF8'), 628, '557ebfccd40a7c4a6b7b81846140ba417745cc469ce36dbaaef9f458adbd47d0', true),
  ('scripts/screenshot.js', convert_to($f_6722e8ff$import puppeteer from "@cloudflare/puppeteer";
import { readFile, writeFile } from "node:fs/promises";

export default async function () {
  const css = await readFile("/workspace/design/build/print.css", "utf8");
  const diagram = encodeURIComponent(await readFile("/workspace/Flow.svg", "utf8"));
  const html = `<style>${css} body { padding: 0; } #card { width: 900px; padding: 32px; }</style>
    <div id="card"><h2>The permit follows the second review</h2>
      <img src="data:image/svg+xml,${diagram}" style="width:100%"></div>`;
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 964, height: 600, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const png = await (await page.$("#card")).screenshot({ type: "png" });
    await writeFile("/workspace/Project-status.png", png);
    return { file: "/workspace/Project-status.png", bytes: png.length };
  } finally {
    await browser.close();
  }
}
$f_6722e8ff$, 'UTF8'), 1084, '6722e8ff0b04ec1864e0b27382bb2fb2bd12dc47322452e391abbeab3701cdc1', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'pdf';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'pdf'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- docx: 9 files, revision 8452f0eacc93fcda09ac74d39e4f3d03a56548154dd18803d9ab50fad62287c6
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'docx',
  $s_10afa705$Making or filling a Word file? Code Word opens first time, in the office's look.$s_10afa705$,
  $s_3aca6be2$# A Word document

A .docx is a ZIP of XML parts. `docx` builds a new one; `jszip` opens an
existing one and changes its XML. Read `execute` first in this conversation,
and `document-design` before a document others will read.

| Script | Does |
|---|---|
| [`scripts/report.js`](scripts/report.js) | a building description in the design system: title, date line, a table with a total, a list, a footer; `wordDesign`, `documentStyles` and `table` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back: paragraphs, tables, embedded faces, theme, leftover placeholders |
| [`scripts/template.js`](scripts/template.js) | fills the person's template; `escapeXml` and `PLACEHOLDER` to import |
| [`scripts/charts.js`](scripts/charts.js) | Vega-Lite charts as sharp PNGs in a document; `chartSvg` and `numberLocale` to import |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with a split placeholder; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds. `wordDesign()` in `report.js` reads all of it.

- `styles: build/word-styles.json` gives Title, Heading 1 to 3, Normal,
  Caption and the paragraph styles `TableHead`, `TableText` and `TableTotal`.
  Put text in these styles rather than setting a run's font, size or colour.
- `fonts:` embeds every face `manifest.json` marks `embed`, one entry per
  `office` name, with its italic beside it, so the document shows the face on
  any computer. A face not marked `embed` is only named, never embedded.
- The page is `design.json`'s `page.size` with `page.margin` (millimetres;
  Word counts twips, 1 mm = 56.7).
- A table's rules come from the colour slots: `lineStrong` under the head,
  `line` between rows, `ink` over a total, no vertical lines (`table()`).
- After `Packer.toBuffer`, pass the bytes through `applyTheme` before you write
  them: it replaces `word/theme/theme1.xml` with `build/office-theme.xml`, so
  whoever edits the file later finds the design system's colours and fonts in
  Word's own pickers.
- `design.json`'s `templates.docx`, when set, is the office's Word template:
  its `word/styles.xml` goes in as `externalStyles`, and only the styles it
  lacks come from `word-styles.json` (`documentStyles()`).
- Numbers and dates are formatted for `manifest.json`'s `locale`
  (`new Intl.NumberFormat(locale, …)`), each number with its unit.

## What Word refuses or repairs

- Lengths are twips (1 cm = 567). For landscape pass the portrait size with
  `orientation: PageOrientation.LANDSCAPE`.
- A table needs `columnWidths` on the table and the same `width` on each cell,
  both in `WidthType.DXA`, and the columns sum to the table width: Word reads
  the cells, other programs the columns. `tableHeader: true` repeats the head
  row on every page; `cantSplit: true` keeps a row on one page.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` turns it black.
- Every new line is its own `Paragraph`; `\n` in a text does nothing. A page
  break is a `PageBreak` inside a `Paragraph`.
- Lists come from a `numbering` config with `LevelFormat.BULLET` or
  `LevelFormat.DECIMAL`. A typed `•` makes a fake list Word cannot renumber.
- Headings take `HeadingLevel.HEADING_1` … so the document has an outline;
  `word-styles.json` styles three levels and keeps each with the next line.
- A run's `size` is in half points and its `color` is six hex digits without
  `#`; read both from a slot (`look.halfPoints("footer")`, `look.color("faint")`).
- Page numbers: a `TextRun` with
  `children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES]` in the
  footer.
- m² is the character ² or a run with `superScript: true`.
- Save with `await Packer.toBuffer(doc)`, then `applyTheme`.

## Charts

Word shows a chart as a picture: draw it as SVG with Vega-Lite and
`build/vega.json` as its `config`, turn it into a PNG with the browser at
`deviceScaleFactor: 2` with `build/print.css` in the page (it carries the
faces), and place it with `ImageRun` at the size `boundingBox()` measured. One
browser and one page serve every chart of the document, all in one run. State
each chart's key figures in the text as well: a picture cannot be searched or
read aloud. When `puppeteer.launch` fails with "no browser", make the Word file
without the charts and each chart as its own SVG file beside it, and say so in
one sentence.

## The person's template

A template the person hands over in the conversation wins over the design
system. `docx` cannot open an existing .docx: pass it in `documents` and
replace its placeholders in the XML with `jszip`, keeping its fonts, styles,
theme and layout exactly. Read
[`references/template.md`](references/template.md) before the run; Word splits
placeholders in ways a plain search misses.

## Check it

Read the file back with `read.js` and compare every heading, row and total with
the run's `value`; `embeddedFonts` counts the faces, `theme` says the design
system's theme is in. Then look at page 1 once, as `document-design` says.$s_3aca6be2$,
  $s_88e3b433${"agents":"researcher","title":"Word documents"}$s_88e3b433$::jsonb,
  true, 'always', '8452f0eacc93fcda09ac74d39e4f3d03a56548154dd18803d9ab50fad62287c6', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'docx');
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
  ('SKILL.md', convert_to($f_e2d892b2$---
name: docx
description: Making or filling a Word file? Code Word opens first time, in the office's look.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Word documents
---

# A Word document

A .docx is a ZIP of XML parts. `docx` builds a new one; `jszip` opens an
existing one and changes its XML. Read `execute` first in this conversation,
and `document-design` before a document others will read.

| Script | Does |
|---|---|
| [`scripts/report.js`](scripts/report.js) | a building description in the design system: title, date line, a table with a total, a list, a footer; `wordDesign`, `documentStyles` and `table` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back: paragraphs, tables, embedded faces, theme, leftover placeholders |
| [`scripts/template.js`](scripts/template.js) | fills the person's template; `escapeXml` and `PLACEHOLDER` to import |
| [`scripts/charts.js`](scripts/charts.js) | Vega-Lite charts as sharp PNGs in a document; `chartSvg` and `numberLocale` to import |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with a split placeholder; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds. `wordDesign()` in `report.js` reads all of it.

- `styles: build/word-styles.json` gives Title, Heading 1 to 3, Normal,
  Caption and the paragraph styles `TableHead`, `TableText` and `TableTotal`.
  Put text in these styles rather than setting a run's font, size or colour.
- `fonts:` embeds every face `manifest.json` marks `embed`, one entry per
  `office` name, with its italic beside it, so the document shows the face on
  any computer. A face not marked `embed` is only named, never embedded.
- The page is `design.json`'s `page.size` with `page.margin` (millimetres;
  Word counts twips, 1 mm = 56.7).
- A table's rules come from the colour slots: `lineStrong` under the head,
  `line` between rows, `ink` over a total, no vertical lines (`table()`).
- After `Packer.toBuffer`, pass the bytes through `applyTheme` before you write
  them: it replaces `word/theme/theme1.xml` with `build/office-theme.xml`, so
  whoever edits the file later finds the design system's colours and fonts in
  Word's own pickers.
- `design.json`'s `templates.docx`, when set, is the office's Word template:
  its `word/styles.xml` goes in as `externalStyles`, and only the styles it
  lacks come from `word-styles.json` (`documentStyles()`).
- Numbers and dates are formatted for `manifest.json`'s `locale`
  (`new Intl.NumberFormat(locale, …)`), each number with its unit.

## What Word refuses or repairs

- Lengths are twips (1 cm = 567). For landscape pass the portrait size with
  `orientation: PageOrientation.LANDSCAPE`.
- A table needs `columnWidths` on the table and the same `width` on each cell,
  both in `WidthType.DXA`, and the columns sum to the table width: Word reads
  the cells, other programs the columns. `tableHeader: true` repeats the head
  row on every page; `cantSplit: true` keeps a row on one page.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` turns it black.
- Every new line is its own `Paragraph`; `\n` in a text does nothing. A page
  break is a `PageBreak` inside a `Paragraph`.
- Lists come from a `numbering` config with `LevelFormat.BULLET` or
  `LevelFormat.DECIMAL`. A typed `•` makes a fake list Word cannot renumber.
- Headings take `HeadingLevel.HEADING_1` … so the document has an outline;
  `word-styles.json` styles three levels and keeps each with the next line.
- A run's `size` is in half points and its `color` is six hex digits without
  `#`; read both from a slot (`look.halfPoints("footer")`, `look.color("faint")`).
- Page numbers: a `TextRun` with
  `children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES]` in the
  footer.
- m² is the character ² or a run with `superScript: true`.
- Save with `await Packer.toBuffer(doc)`, then `applyTheme`.

## Charts

Word shows a chart as a picture: draw it as SVG with Vega-Lite and
`build/vega.json` as its `config`, turn it into a PNG with the browser at
`deviceScaleFactor: 2` with `build/print.css` in the page (it carries the
faces), and place it with `ImageRun` at the size `boundingBox()` measured. One
browser and one page serve every chart of the document, all in one run. State
each chart's key figures in the text as well: a picture cannot be searched or
read aloud. When `puppeteer.launch` fails with "no browser", make the Word file
without the charts and each chart as its own SVG file beside it, and say so in
one sentence.

## The person's template

A template the person hands over in the conversation wins over the design
system. `docx` cannot open an existing .docx: pass it in `documents` and
replace its placeholders in the XML with `jszip`, keeping its fonts, styles,
theme and layout exactly. Read
[`references/template.md`](references/template.md) before the run; Word splits
placeholders in ways a plain search misses.

## Check it

Read the file back with `read.js` and compare every heading, row and total with
the run's `value`; `embeddedFonts` counts the faces, `theme` says the design
system's theme is in. Then look at page 1 once, as `document-design` says.
$f_e2d892b2$, 'UTF8'), 5540, 'e2d892b27b335fe6f5e6136883a27682e182c31a51daaaabbc046207de88a2e7', true),
  ('references/template.md', convert_to($f_bdcb30b1$# Filling a Word template

`scripts/template.js` in this skill does all of this; adapt its
`values` and paths.

- The text is in `word/document.xml`, the letterhead in `word/header1.xml` …,
  the footer in `word/footer1.xml` …: go through all of them.
- Word splits text into runs where formatting, spell checking or revisions
  changed, so a placeholder such as `{{DATE}}` is often not one string in the
  XML (`{{DA</w:t></w:r><w:r><w:t>TE}}`). Match it with XML tags allowed
  between its characters (`PLACEHOLDER`) and replace the whole match.
- Change only the text. Leave the rest of the XML byte for byte as it was, and
  escape `&`, `<`, `>` and `"` in the values (`escapeXml`).
- Unsure what the placeholders are called? Read the template first with
  `read.js` on `/workspace/in/<template>`. A template without placeholders:
  ask the person where each value goes.
- Return which placeholders were replaced and which are left, and name any
  left one in the answer.
$f_bdcb30b1$, 'UTF8'), 980, 'bdcb30b1b7632336b763a281aec2716354ea6f16509bc26a00af7a9685f9bb95', true),
  ('scripts/apply-theme.js', convert_to($f_0c664a4f$import { readdir, readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

const THEME = "/workspace/design/build/office-theme.xml";
const PARTS = ["word/theme/theme1.xml", "xl/theme/theme1.xml", "ppt/theme/theme1.xml"];

export async function applyTheme(bytes, theme) {
  const xml = theme ?? (await readFile(THEME, "utf8"));
  const zip = await JSZip.loadAsync(bytes);
  const part = PARTS.find((path) => zip.file(path));
  if (!part) throw new Error("This file has no theme part to replace; it is not a Word, Excel or PowerPoint file written by a library.");
  zip.file(part, xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export default async function () {
  const themed = [];
  for (const name of (await readdir("/workspace")).filter((file) => /\.(docx|xlsx|pptx)$/i.test(file))) {
    const path = `/workspace/${name}`;
    await writeFile(path, await applyTheme(await readFile(path)));
    themed.push(path);
  }
  return { themed };
}
$f_0c664a4f$, 'UTF8'), 1000, '0c664a4fe122291e9ee921a524fb80d36fd1229df4db9f5edac9386f3305a5a3', true),
  ('scripts/charts.js', convert_to($f_02ef651a$import { readFile, writeFile } from "node:fs/promises";
import puppeteer from "@cloudflare/puppeteer";
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { applyTheme } from "/workspace/skills/docx/scripts/apply-theme.js";
import { documentStyles, wordDesign } from "/workspace/skills/docx/scripts/report.js";

const charts = [
  { title: "The cost estimate is 39.000 EUR over the budget", note: "EUR net", values: [["Budget", 412000], ["Estimate", 451000], ["Calculation", 448500]] },
  { title: "The ground floor holds the most area", note: "m² net floor area", values: [["Basement", 96.4], ["Ground", 142.8], ["First", 138.2], ["Attic", 74.5]] },
];

export function numberLocale(locale) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const part = (type, fallback) => parts.find((entry) => entry.type === type)?.value ?? fallback;
  return { decimal: part("decimal", "."), thousands: part("group", ","), grouping: [3], currency: ["", ""] };
}

export async function chartSvg({ note, values }, locale) {
  const config = JSON.parse(await readFile("/workspace/design/build/vega.json", "utf8"));
  const spec = vegaLite.compile({
    width: 420, height: 200,
    config: { ...config, locale: { number: numberLocale(locale) } },
    data: { values: values.map(([label, value]) => ({ label, value })) },
    mark: { type: "bar" },
    encoding: {
      x: { field: "label", type: "nominal", sort: null, title: null, axis: { labelAngle: 0 } },
      y: { field: "value", type: "quantitative", title: note, axis: { format: ",.0f" } },
    },
  }).spec;
  const view = new vega.View(vega.parse(spec, null, { ast: true }), { expr: expressionInterpreter, renderer: "none" });
  const svg = await view.toSVG();
  await view.finalize();
  return svg;
}

export default async function () {
  const look = await wordDesign();
  const css = await readFile("/workspace/design/build/print.css", "utf8");
  const browser = await puppeteer.launch(env.BROWSER);
  const blocks = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 2 });
    for (const chart of charts) {
      const svg = await chartSvg(chart, look.locale);
      await page.setContent(`<style>${css}</style><body>${svg}</body>`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const element = await page.$("svg");
      const { width, height } = await element.boundingBox();
      const png = await element.screenshot({ type: "png" });
      blocks.push(
        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(chart.title)] }),
        new Paragraph({ children: [new ImageRun({ type: "png", data: png, transformation: { width: Math.round(width), height: Math.round(height) } })] }),
      );
    }
  } finally {
    await browser.close();
  }

  const doc = new Document({
    ...documentStyles(look),
    fonts: look.fonts,
    sections: [{ properties: { page: look.page }, children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Project figures")] }), ...blocks] }],
  });
  await writeFile("/workspace/Project-figures.docx", await applyTheme(await Packer.toBuffer(doc)));
  return { file: "/workspace/Project-figures.docx", charts: charts.length };
}
$f_02ef651a$, 'UTF8'), 3462, '02ef651ae8c984ebc7cc1d7815bc280c3b570b6b000a3f3eadc631b4bd2c82bd', true),
  ('scripts/read.js', convert_to($f_58acd938$import { readFile } from "node:fs/promises";
import JSZip from "jszip";

export const paragraphsOf = (xml) =>
  xml
    .split("</w:p>")
    .map((p) => p.replace(/<w:tab\/>/g, "\t").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"))
    .filter((text) => text.trim());

export default async function () {
  const zip = await JSZip.loadAsync(await readFile("/workspace/Building-description.docx"));
  const xml = await zip.file("word/document.xml").async("string");
  const paragraphs = paragraphsOf(xml);
  return {
    parts: Object.keys(zip.files).filter((name) => /^word\/(header|footer)\d*\.xml$/.test(name)),
    paragraphs: paragraphs.slice(0, 40),
    tables: (xml.match(/<w:tbl>/g) ?? []).length,
    embeddedFonts: Object.keys(zip.files).filter((name) => name.startsWith("word/fonts/")).length,
    theme: (await zip.file("word/theme/theme1.xml")?.async("string")) === (await readFile("/workspace/design/build/office-theme.xml", "utf8")),
    placeholdersLeft: paragraphs.join("\n").match(/\{\{[A-Z_]+\}\}/g) ?? [],
  };
}
$f_58acd938$, 'UTF8'), 1098, '58acd9385d9853e6b67bd86012fd5ded2b068a88924048e4588e866a96ee4d7e', true),
  ('scripts/report.js', convert_to($f_c5fbc775$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber,
  Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import { applyTheme } from "/workspace/skills/docx/scripts/apply-theme.js";

const DESIGN = "/workspace/design/";
const PAPER_MM = { A3: [297, 420], A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] };
const twips = (mm) => Math.round((mm * 1440) / 25.4);
const json = async (path) => JSON.parse(await readFile(DESIGN + path, "utf8"));

export async function wordDesign() {
  const [design, manifest, styles] = await Promise.all([json("design.json"), json("manifest.json"), json("build/word-styles.json")]);
  const faces = new Map();
  for (const font of manifest.fonts.filter((entry) => entry.embed)) {
    const face = faces.get(font.office) ?? { name: font.office };
    face[font.style === "italic" ? "italic" : "data"] = await readFile(DESIGN + font.file);
    faces.set(font.office, face);
  }
  const [width, height] = PAPER_MM[design.page.size];
  const { top, side, bottom } = design.page.margin;
  const template = design.templates.docx ? await JSZip.loadAsync(await readFile(DESIGN + design.templates.docx)) : null;
  const templateStyles = template?.file("word/styles.xml");
  let externalStyles;
  if (templateStyles) externalStyles = await templateStyles.async("string");
  return {
    design,
    locale: manifest.locale,
    color: (slot) => design.color[slot].value.slice(1).toUpperCase(),
    halfPoints: (slot) => Math.round(design.type.print[slot].size * 2),
    styles,
    externalStyles,
    fonts: [...faces.values()].filter((face) => face.data),
    page: {
      size: { width: twips(width), height: twips(height) },
      margin: { top: twips(top), right: twips(side), bottom: twips(bottom), left: twips(side) },
    },
    width: twips(width - 2 * side),
  };
}

export function table(look, rows, { widths, numeric = [], total = false }) {
  const rule = (slot, size) => ({ style: BorderStyle.SINGLE, size, color: look.color(slot) });
  const none = { style: BorderStyle.NONE, size: 0, color: "auto" };
  const last = rows.length - 1;
  return new Table({
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    columnWidths: widths,
    borders: { top: none, left: none, right: none, bottom: none, insideHorizontal: none, insideVertical: none },
    rows: rows.map((row, r) => new TableRow({
      tableHeader: r === 0,
      cantSplit: true,
      children: row.map((text, c) => new TableCell({
        width: { size: widths[c], type: WidthType.DXA },
        margins: { top: 60, bottom: 60, left: 0, right: c === row.length - 1 ? 0 : 120 },
        borders: {
          top: total && r === last ? rule("ink", 6) : none,
          bottom: r === 0 ? rule("lineStrong", 6) : total && r === last ? none : rule("line", 4),
          left: none,
          right: none,
        },
        children: [new Paragraph({
          style: r === 0 ? "TableHead" : total && r === last ? "TableTotal" : "TableText",
          alignment: numeric.includes(c) ? AlignmentType.RIGHT : AlignmentType.LEFT,
          children: [new TextRun(String(text))],
        })],
      })),
    })),
  });
}

export function documentStyles(look) {
  if (!look.externalStyles) return { styles: look.styles };
  const missing = look.styles.paragraphStyles.filter(({ id }) => !look.externalStyles.includes(`w:styleId="${id}"`));
  return { externalStyles: look.externalStyles, styles: { paragraphStyles: missing } };
}

const rooms = [
  ["Ground floor", "Living and dining", 38.4], ["Ground floor", "Kitchen", 11.2], ["Ground floor", "Study", 12.6],
  ["First floor", "Bedroom 1", 14.85], ["First floor", "Bedroom 2", 12.1], ["First floor", "Bathroom", 7.9],
];

export default async function () {
  const look = await wordDesign();
  const area = new Intl.NumberFormat(look.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const total = rooms.reduce((sum, [, , value]) => sum + Math.round(value * 100), 0) / 100;
  const third = Math.round(look.width * 0.3);
  const doc = new Document({
    title: "Building description",
    ...documentStyles(look),
    fonts: look.fonts,
    numbering: {
      config: [{
        reference: "bullets",
        levels: [{ level: 0, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }],
      }],
    },
    sections: [{
      properties: { page: look.page },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({
              children: ["House Linden Lane · Building description · ", PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES],
              size: look.halfPoints("footer"),
              color: look.color("faint"),
            })],
          })],
        }),
      },
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`The house has ${area.format(total)} m² of usable floor area on two storeys`)] }),
        new Paragraph({ style: "Caption", children: [new TextRun("Building description · House Linden Lane · 18.11.2026")] }),
        new Paragraph({ children: [new TextRun("A two-storey timber house on a concrete basement slab, with a heat pump and underfloor heating. The client still has to decide the window colour and accept the building services offer.")] }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Six rooms, the largest the living and dining room")] }),
        table(
          look,
          [["Storey", "Room", "Area m²"], ...rooms.map(([storey, room, value]) => [storey, room, area.format(value)]), ["", "Total", area.format(total)]],
          { widths: [third, look.width - 2 * third, third], numeric: [2], total: true },
        ),
        new Paragraph({ style: "Caption", children: [new TextRun("Source: area schedule of 18.11.2026, net floor areas.")] }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Two decisions are open")] }),
        ...["Window colour: anthracite or oak", "Accept the building services offer by 05.12.2026"].map(
          (text) => new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun(text)] }),
        ),
        new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun("Construction")] }),
        new Paragraph({ children: [new TextRun("External walls in timber frame with 240 mm mineral wool, a ventilated larch facade, and a green roof over the garage.")] }),
      ],
    }],
  });
  await writeFile("/workspace/Building-description.docx", await applyTheme(await Packer.toBuffer(doc)));
  return { file: "/workspace/Building-description.docx", rooms: rooms.length, total };
}
$f_c5fbc775$, 'UTF8'), 6968, 'c5fbc7757bd21f38dc27f44cdc0625ae39ed914b2380d0a1cbb00517809322bb', true),
  ('scripts/sample-letterhead.js', convert_to($f_67ac07cb$import { writeFile } from "node:fs/promises";
import { Document, Header, Packer, Paragraph, TextRun } from "docx";

export default async function () {
  const doc = new Document({
    sections: [{
      headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun("Project: {{PROJECT}}")] })] }) },
      children: [
        new Paragraph({ children: [new TextRun("Date: {{DA"), new TextRun({ text: "TE}}", bold: true })] }),
        new Paragraph({ children: [new TextRun("Subject: {{SUBJECT}}")] }),
      ],
    }],
  });
  await writeFile("/workspace/Letterhead.docx", await Packer.toBuffer(doc));
  return { file: "/workspace/Letterhead.docx" };
}
$f_67ac07cb$, 'UTF8'), 675, '67ac07cbce191172f0ffaf68b8351d8ddf462b214af18be86dfeab3711180b75', true),
  ('scripts/template.js', convert_to($f_bf0b53fd$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

export const escapeXml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const PLACEHOLDER = /\{(?:<[^>]+>)*\{((?:[A-Z_]|<[^>]+>)+)\}(?:<[^>]+>)*\}/g;

export default async function () {
  const values = {
    PROJECT: "House 12 Sample Street",
    DATE: "18.11.2026",
    SUBJECT: "Facade & windows",
  };
  const zip = await JSZip.loadAsync(await readFile("/workspace/in/Letterhead.docx"));
  const parts = Object.keys(zip.files).filter((name) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(name));
  const replaced = {};
  for (const name of parts) {
    let xml = await zip.file(name).async("string");
    xml = xml.replace(PLACEHOLDER, (match, inner) => {
      const key = inner.replace(/<[^>]+>/g, "");
      if (!(key in values)) return match;
      replaced[key] = (replaced[key] ?? 0) + 1;
      return escapeXml(values[key]);
    });
    zip.file(name, xml);
  }
  const left = [];
  for (const name of parts) {
    const text = (await zip.file(name).async("string")).replace(/<[^>]+>/g, "");
    left.push(...(text.match(/\{\{[A-Z_]+\}\}/g) ?? []));
  }
  await writeFile("/workspace/Letter.docx", await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
  return { replaced, left };
}
$f_bf0b53fd$, 'UTF8'), 1383, 'bf0b53fda9933c630d8ba16d63fdc114a18dabb526c17554a244ac8e5cc43542', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'docx';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'docx'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- xlsx: 7 files, revision d931e7265c4922e837312c074b16efe09cf6469b26718ba55e85a3acb3c9111c
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'xlsx',
  $s_768fcede$Making, filling or reading Excel? Sheets that open, add up and look like the office's.$s_768fcede$,
  $s_f8bc84ef$# An Excel workbook

`exceljs` writes, reads and fills workbooks. Read `execute` first in this
conversation, and `document-design` before a workbook others will read.

| Script | Does |
|---|---|
| [`scripts/room-schedule.js`](scripts/room-schedule.js) | a room schedule: columns, unit format, a `SUM` with its result, the design system's cell styles, filter, print setup, source line; `excelDesign`, `styleTable` and `place` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads a workbook back as plain JSON rows; `cell` to import for any workbook the person sent |
| [`scripts/template.js`](scripts/template.js) | fills the rows the person's template leaves for input |
| [`scripts/sample-template.js`](scripts/sample-template.js) | writes `/workspace/Drawing-list-template.xlsx`; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds.

- `build/xlsx-styles.json` holds the cell styles `header`, `cell`, `number`,
  `total` and `note`, each a font, border and alignment. Copy one onto a cell
  with `place(cell, style, numFmt)`; `styleTable` does a whole table (head row,
  number columns, total row, frozen head).
- The styles carry no number format: give each number column its own `numFmt`.
- `design.json`'s `templates.xlsx`, when set, is the office's workbook
  template: `excelDesign()` loads it, so the new sheet takes its styles and
  page setup.
- After `writeBuffer`, pass the bytes through `applyTheme` before you write
  them: it replaces `xl/theme/theme1.xml` with `build/office-theme.xml`, so
  Excel's own colour and font pickers offer the design system.
- Excel shows a face only where it is installed; the theme names the design
  system's face and the office's computers show it or their fallback.
- A source line closes the sheet, in the `note` style.

## A sheet that opens and adds up

- Write numbers as numbers and dates as `Date`, never as formatted strings:
  Excel formats them in the reader's locale. Units go into the format,
  `'#,##0.00 "m²"'`, dates take `"dd.mm.yyyy"` (make a date with
  `new Date(Date.UTC(y, m - 1, d))`). Every formula cell needs its own
  `numFmt` too; nothing infers it.
- Totals and derived columns are formulas, so the sheet still adds up when
  someone changes an input. Each input sits in its own labelled cell and
  formulas refer to it (`=C5*$B$2`).
- Nothing here recalculates a workbook: Excel computes the formulas when it
  opens the file. So compute each formula's value in the run too, give it as
  the cell's `result` (`{ formula: "SUM(C2:C4)", result: total }`) for
  previews, and return it in `value` for your answer. Check that the range you
  wrote is the range you computed: an off-by-one range gives a clean file with
  a wrong number.
- Use functions every Excel has: `SUM`, `SUMIFS`, `ROUND`, `IF`, `IFERROR`,
  `INDEX`/`MATCH`. Sort and filter in the run before writing: `XLOOKUP`,
  `FILTER`, `SORT`, `UNIQUE` and `SEQUENCE` break in older Excel. A sheet name
  with a space is quoted in a reference: `='Areas GF'!C5`.
- `sheet.columns` sets header, key and width at once; give the data rows an
  `autoFilter`.
- Print setup: `paperSize: 9` is A4, `fitToWidth: 1` with `fitToHeight: 0`
  fits the columns on one page width.
- One sheet per storey or group when the person will read them separately, a
  total row per sheet. A sheet someone else fills in gets a line saying which
  cells to fill.
- In a merged range write only the top-left cell. `Object.assign` a style from
  `xlsx-styles.json` through `structuredClone`: ExcelJS shares style objects
  between cells.
- Save with `new Uint8Array(await workbook.xlsx.writeBuffer())`, then
  `applyTheme`.

## Reading a workbook

A row's `values` has holes for empty cells, `Date`s and formula objects, and a
run returns only plain JSON: map every cell through `cell` from `read.js`. A
formula cell of a workbook Excel saved carries Excel's last result in
`result`; one written by a program may carry none.

## The person's template

A template the person hands over wins over the design system. Pass it in
`documents`, load it, fill the cells, and save under a new name. Its
conventions win over everything above: read it first, find the rows or cells it
leaves for input, write only there, and leave its formulas, styles, widths and
theme as they are. `exceljs` drops charts, pivot tables, text boxes and form
controls from a workbook it saves: if the template has them, say so instead of
returning a file that silently lost them.

## Check it

Read the workbook back with `read.js` and compare every row and total with the
run's `value`; `theme` says the design system's theme is in. Then look at the
first sheet once, as `document-design` says.$s_f8bc84ef$,
  $s_275132c2${"agents":"researcher","title":"Excel workbooks"}$s_275132c2$::jsonb,
  true, 'always', 'd931e7265c4922e837312c074b16efe09cf6469b26718ba55e85a3acb3c9111c', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'xlsx');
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
  ('SKILL.md', convert_to($f_beeca73a$---
name: xlsx
description: Making, filling or reading Excel? Sheets that open, add up and look like the office's.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Excel workbooks
---

# An Excel workbook

`exceljs` writes, reads and fills workbooks. Read `execute` first in this
conversation, and `document-design` before a workbook others will read.

| Script | Does |
|---|---|
| [`scripts/room-schedule.js`](scripts/room-schedule.js) | a room schedule: columns, unit format, a `SUM` with its result, the design system's cell styles, filter, print setup, source line; `excelDesign`, `styleTable` and `place` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads a workbook back as plain JSON rows; `cell` to import for any workbook the person sent |
| [`scripts/template.js`](scripts/template.js) | fills the rows the person's template leaves for input |
| [`scripts/sample-template.js`](scripts/sample-template.js) | writes `/workspace/Drawing-list-template.xlsx`; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds.

- `build/xlsx-styles.json` holds the cell styles `header`, `cell`, `number`,
  `total` and `note`, each a font, border and alignment. Copy one onto a cell
  with `place(cell, style, numFmt)`; `styleTable` does a whole table (head row,
  number columns, total row, frozen head).
- The styles carry no number format: give each number column its own `numFmt`.
- `design.json`'s `templates.xlsx`, when set, is the office's workbook
  template: `excelDesign()` loads it, so the new sheet takes its styles and
  page setup.
- After `writeBuffer`, pass the bytes through `applyTheme` before you write
  them: it replaces `xl/theme/theme1.xml` with `build/office-theme.xml`, so
  Excel's own colour and font pickers offer the design system.
- Excel shows a face only where it is installed; the theme names the design
  system's face and the office's computers show it or their fallback.
- A source line closes the sheet, in the `note` style.

## A sheet that opens and adds up

- Write numbers as numbers and dates as `Date`, never as formatted strings:
  Excel formats them in the reader's locale. Units go into the format,
  `'#,##0.00 "m²"'`, dates take `"dd.mm.yyyy"` (make a date with
  `new Date(Date.UTC(y, m - 1, d))`). Every formula cell needs its own
  `numFmt` too; nothing infers it.
- Totals and derived columns are formulas, so the sheet still adds up when
  someone changes an input. Each input sits in its own labelled cell and
  formulas refer to it (`=C5*$B$2`).
- Nothing here recalculates a workbook: Excel computes the formulas when it
  opens the file. So compute each formula's value in the run too, give it as
  the cell's `result` (`{ formula: "SUM(C2:C4)", result: total }`) for
  previews, and return it in `value` for your answer. Check that the range you
  wrote is the range you computed: an off-by-one range gives a clean file with
  a wrong number.
- Use functions every Excel has: `SUM`, `SUMIFS`, `ROUND`, `IF`, `IFERROR`,
  `INDEX`/`MATCH`. Sort and filter in the run before writing: `XLOOKUP`,
  `FILTER`, `SORT`, `UNIQUE` and `SEQUENCE` break in older Excel. A sheet name
  with a space is quoted in a reference: `='Areas GF'!C5`.
- `sheet.columns` sets header, key and width at once; give the data rows an
  `autoFilter`.
- Print setup: `paperSize: 9` is A4, `fitToWidth: 1` with `fitToHeight: 0`
  fits the columns on one page width.
- One sheet per storey or group when the person will read them separately, a
  total row per sheet. A sheet someone else fills in gets a line saying which
  cells to fill.
- In a merged range write only the top-left cell. `Object.assign` a style from
  `xlsx-styles.json` through `structuredClone`: ExcelJS shares style objects
  between cells.
- Save with `new Uint8Array(await workbook.xlsx.writeBuffer())`, then
  `applyTheme`.

## Reading a workbook

A row's `values` has holes for empty cells, `Date`s and formula objects, and a
run returns only plain JSON: map every cell through `cell` from `read.js`. A
formula cell of a workbook Excel saved carries Excel's last result in
`result`; one written by a program may carry none.

## The person's template

A template the person hands over wins over the design system. Pass it in
`documents`, load it, fill the cells, and save under a new name. Its
conventions win over everything above: read it first, find the rows or cells it
leaves for input, write only there, and leave its formulas, styles, widths and
theme as they are. `exceljs` drops charts, pivot tables, text boxes and form
controls from a workbook it saves: if the template has them, say so instead of
returning a file that silently lost them.

## Check it

Read the workbook back with `read.js` and compare every row and total with the
run's `value`; `theme` says the design system's theme is in. Then look at the
first sheet once, as `document-design` says.
$f_beeca73a$, 'UTF8'), 5206, 'beeca73a3f38c9d7d7313382c4a4d41268dc31923becbe4a7c0b842bef4b5f9f', true),
  ('scripts/apply-theme.js', convert_to($f_0c664a4f$import { readdir, readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

const THEME = "/workspace/design/build/office-theme.xml";
const PARTS = ["word/theme/theme1.xml", "xl/theme/theme1.xml", "ppt/theme/theme1.xml"];

export async function applyTheme(bytes, theme) {
  const xml = theme ?? (await readFile(THEME, "utf8"));
  const zip = await JSZip.loadAsync(bytes);
  const part = PARTS.find((path) => zip.file(path));
  if (!part) throw new Error("This file has no theme part to replace; it is not a Word, Excel or PowerPoint file written by a library.");
  zip.file(part, xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export default async function () {
  const themed = [];
  for (const name of (await readdir("/workspace")).filter((file) => /\.(docx|xlsx|pptx)$/i.test(file))) {
    const path = `/workspace/${name}`;
    await writeFile(path, await applyTheme(await readFile(path)));
    themed.push(path);
  }
  return { themed };
}
$f_0c664a4f$, 'UTF8'), 1000, '0c664a4fe122291e9ee921a524fb80d36fd1229df4db9f5edac9386f3305a5a3', true),
  ('scripts/read.js', convert_to($f_90fe8fa4$import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import JSZip from "jszip";

export const cell = (v) =>
  v instanceof Date ? v.toISOString().slice(0, 10)
    : v?.formula ? `=${v.formula}`
    : v?.richText ? v.richText.map((part) => part.text).join("")
    : v ?? null;

export default async function () {
  const bytes = await readFile("/workspace/Room-schedule.xlsx");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  const sheet = workbook.getWorksheet("Rooms");
  const rows = [];
  sheet.eachRow((row, number) => rows.push([number, ...Array.from(row.values.slice(1), cell)]));
  const sumCell = sheet.getCell(`C${sheet.rowCount}`);
  return {
    sheets: workbook.worksheets.map((s) => s.name),
    rows,
    numFmt: sheet.getCell("C2").numFmt,
    frozen: sheet.views[0]?.state,
    sum: { formula: sumCell.formula, cached: sumCell.result },
    headFont: sheet.getCell("A1").font?.name,
    theme: (await (await JSZip.loadAsync(bytes)).file("xl/theme/theme1.xml")?.async("string")) === (await readFile("/workspace/design/build/office-theme.xml", "utf8")),
  };
}
$f_90fe8fa4$, 'UTF8'), 1130, '90fe8fa4af3cd4d480e414bb2ae45c68a41dd4bfa6e396ce97bc7a250e9a0a40', true),
  ('scripts/room-schedule.js', convert_to($f_56e3243f$import { readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { applyTheme } from "/workspace/skills/xlsx/scripts/apply-theme.js";

const DESIGN = "/workspace/design/";

export async function excelDesign() {
  const design = JSON.parse(await readFile(`${DESIGN}design.json`, "utf8"));
  const styles = JSON.parse(await readFile(`${DESIGN}build/xlsx-styles.json`, "utf8"));
  const workbook = new ExcelJS.Workbook();
  if (design.templates.xlsx) await workbook.xlsx.load(await readFile(DESIGN + design.templates.xlsx));
  return { design, styles, workbook };
}

export function place(cell, style, numFmt) {
  Object.assign(cell, structuredClone(style));
  if (numFmt) cell.numFmt = numFmt;
}

export function styleTable(sheet, styles, { head = 1, numeric = [], numFmt, total = false }) {
  const last = sheet.rowCount;
  sheet.eachRow({ includeEmpty: false }, (row, number) => {
    if (number < head) return;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      const isNumber = numeric.includes(column);
      if (number === head) place(cell, { ...styles.header, alignment: { ...styles.header.alignment, ...(isNumber ? { horizontal: "right" } : {}) } });
      else if (total && number === last) place(cell, isNumber ? styles.total : { ...styles.total, alignment: { ...styles.total.alignment, horizontal: "left" } }, isNumber ? numFmt : undefined);
      else place(cell, isNumber ? styles.number : styles.cell, isNumber ? numFmt : undefined);
    });
  });
  sheet.views = [{ state: "frozen", ySplit: head }];
}

const rooms = [
  ["Ground floor", "Living and dining", 38.4], ["Ground floor", "Kitchen", 11.2], ["Ground floor", "Study", 12.6],
  ["First floor", "Bedroom 1", 14.85], ["First floor", "Bedroom 2", 12.1], ["First floor", "Bathroom", 7.9],
];

export default async function () {
  const { styles, workbook } = await excelDesign();
  const total = rooms.reduce((sum, [, , area]) => sum + Math.round(area * 100), 0) / 100;
  const sheet = workbook.addWorksheet("Rooms", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [
    { header: "Storey", key: "storey", width: 16 },
    { header: "Room", key: "room", width: 32 },
    { header: "Area", key: "area", width: 14 },
  ];
  sheet.addRows(rooms);
  const last = rooms.length + 1;
  sheet.addRow([null, "Total", { formula: `SUM(C2:C${last})`, result: total }]);
  const area = '#,##0.00 "m²"';
  styleTable(sheet, styles, { numeric: [3], numFmt: area, total: true });
  sheet.autoFilter = { from: "A1", to: { row: last, column: 3 } };
  const note = sheet.getCell(`A${last + 3}`);
  note.value = "Source: area schedule of 18.11.2026, net floor areas.";
  place(note, styles.note);

  const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
  await writeFile("/workspace/Room-schedule.xlsx", await applyTheme(bytes));
  return { file: "/workspace/Room-schedule.xlsx", rows: rooms.length, total };
}
$f_56e3243f$, 'UTF8'), 3000, '56e3243f4aa74931c4d3ff19effb6b316022f1e0efcf2ef4efad813b0ab1010e', true),
  ('scripts/sample-template.js', convert_to($f_b1d4ee12$import { writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export default async function () {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Drawing list");
  ws.getCell("A1").value = "Drawing list";
  ws.getCell("A1").font = { bold: true };
  ws.getRow(4).values = ["Number", "Content", "Revision", "Date"];
  ws.getRow(4).font = { bold: true };
  await writeFile("/workspace/Drawing-list-template.xlsx", new Uint8Array(await wb.xlsx.writeBuffer()));
  return { file: "/workspace/Drawing-list-template.xlsx" };
}
$f_b1d4ee12$, 'UTF8'), 553, 'b1d4ee122b11ad74d2f29e2d0f8609c8da2b3b428b8dae591f9d95b279ebbeb2', true),
  ('scripts/template.js', convert_to($f_f8bc6247$import { readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export default async function () {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile("/workspace/in/Drawing-list-template.xlsx"));
  const sheet = workbook.worksheets[0];
  const entries = [
    ["A-101", "Ground floor plan", "C", new Date(Date.UTC(2026, 10, 12))],
    ["A-102", "First floor plan", "B", new Date(Date.UTC(2026, 10, 3))],
  ];
  const first = 5;
  entries.forEach((entry, index) => {
    const row = sheet.getRow(first + index);
    row.values = entry;
    row.getCell(4).numFmt = "dd.mm.yyyy";
    row.commit();
  });
  await writeFile("/workspace/Drawing-list.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
  return { sheet: sheet.name, filled: entries.length, from: first, to: first + entries.length - 1 };
}
$f_f8bc6247$, 'UTF8'), 864, 'f8bc624742caa72badda4628e3614a8ebe20e0d5dae04bbc0906e3ca3ee9acf8', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'xlsx';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'xlsx'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- pptx: 5 files, revision 819b78500a5a370b1097a7c9fa00f0c2289601f43ce7828fe1aa119aea259f6e
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'pptx',
  $s_1bf26039$Making a PowerPoint deck? Slides that open, one message each, in the office's look.$s_1bf26039$,
  $s_18c6c402$# A PowerPoint deck

`pptxgenjs` builds new decks. Read `execute` first in this conversation, and
`document-design` before a deck others will see.

| Script | Does |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | cover, decisions with a table, a native chart with notes, in the design system; `slideDesign`, `grid` and `deck` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads every slide's text and chart count back, in slide order, and whether the theme is in |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds. `slideDesign()` in `deck.js` reads it.

- Type sizes are `design.json`'s `type.slide` (`cover`, `section`, `title`,
  `body`, `small`), in points as `fontSize` takes them.
- Faces are named by their Office name in `manifest.json` (`office`, which
  names a weight of a static face): the heading slot's weight for titles, the
  body slot's for text, the next heavier body file for a table's head and
  total. Set `pptx.theme = { headFontFace, bodyFontFace }` with the same names.
  PowerPoint shows a face only where it is installed, so the office's
  computers show it or their fallback; nothing here embeds it.
- Colours are the slots, as six hex digits without `#`: `ink` for titles,
  `text` for text, `muted` for labels, `faint` for the footer, `series` in
  order for a chart, `accent` only on the one finding.
- After `pptx.write`, pass the bytes through `applyTheme` before you write
  them: it replaces `ppt/theme/theme1.xml` with `build/office-theme.xml`, so
  PowerPoint's own pickers offer the design system's colours and fonts.
- `design.json`'s `templates.pptx`, when set, is the office's .potx.
  `pptxgenjs` cannot open it: `slideDesign()` reads its
  `ppt/theme/theme1.xml` as `theme`, which `applyTheme` writes in place of the
  compiled one. Say in one sentence that its masters were not used.
- `grid()` in `deck.js` is one way to place boxes: margins and a title band
  derived from the slide size. Change it when the content asks for it; keep
  every box inside the margins.

## The deck

- One message per slide, and the deck built toward what the meeting is for: a
  decision, the open points, the next dates. About two minutes of talk per
  slide.
- The title says what the slide shows, as a sentence without a full stop, in
  the same place on every slide. Body text left-aligned.
- At most five bullets on a slide. Text that overflows its box gets cut or
  split onto a second slide; the type size stays.

## What breaks a .pptx

- Set `pptx.layout = "LAYOUT_16x9"` before adding slides (`grid` does): the
  slide is 10 × 5.625 inches, every `x`, `y`, `w`, `h` is in inches, and a
  shape past the edge is written off the slide, not clamped.
- Colours are six hex digits without `#`; a `#` or an alpha digit corrupts
  the file.
- Build a fresh options object for every `add…` call: the library changes the
  objects you pass.
- Bullets are an array of `{ text, options: { bullet: … } }` in one
  `addText`; a typed `•` makes a fake list.
- `addTable` takes rows of strings or `{ text, options }`; `colW` sets the
  column widths. Write numbers already formatted for `manifest.json`'s
  `locale`.
- Charts stay native: `addChart(pptx.ChartType.bar, [{ name, labels, values }], options)`
  makes a chart the office can edit. Set `valAxisMinVal: 0`, `chartColors`
  from `series`, `showLegend: false` for one series, and `showValue: true`
  with a `dataLabelFormatCode`. On a stacked chart
  `dataLabelPosition: "outEnd"` corrupts the file; take `"inEnd"` or `"ctr"`.
- One `new PptxGenJS()` per file. Speaker notes go in `slide.addNotes("…")`.
- Save with `await pptx.write({ outputType: "uint8array" })`, then
  `applyTheme`.

## Check it

Read the deck back with `read.js` and compare every title, bullet and figure
with the run's `value`; `theme` says the design system's theme is in. Then look
at the cover and the fullest slide once, as `document-design` says.$s_18c6c402$,
  $s_74b6d0cf${"agents":"researcher","title":"PowerPoint decks"}$s_74b6d0cf$::jsonb,
  true, 'always', '819b78500a5a370b1097a7c9fa00f0c2289601f43ce7828fe1aa119aea259f6e', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'pptx');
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
  ('SKILL.md', convert_to($f_8661e960$---
name: pptx
description: Making a PowerPoint deck? Slides that open, one message each, in the office's look.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PowerPoint decks
---

# A PowerPoint deck

`pptxgenjs` builds new decks. Read `execute` first in this conversation, and
`document-design` before a deck others will see.

| Script | Does |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | cover, decisions with a table, a native chart with notes, in the design system; `slideDesign`, `grid` and `deck` to import |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | writes the design system's theme into a finished file; `applyTheme` to import |
| [`scripts/read.js`](scripts/read.js) | reads every slide's text and chart count back, in slide order, and whether the theme is in |

## The look comes from `/workspace/design/`

Set no colour, font or size of your own: each comes from the design system the
run holds. `slideDesign()` in `deck.js` reads it.

- Type sizes are `design.json`'s `type.slide` (`cover`, `section`, `title`,
  `body`, `small`), in points as `fontSize` takes them.
- Faces are named by their Office name in `manifest.json` (`office`, which
  names a weight of a static face): the heading slot's weight for titles, the
  body slot's for text, the next heavier body file for a table's head and
  total. Set `pptx.theme = { headFontFace, bodyFontFace }` with the same names.
  PowerPoint shows a face only where it is installed, so the office's
  computers show it or their fallback; nothing here embeds it.
- Colours are the slots, as six hex digits without `#`: `ink` for titles,
  `text` for text, `muted` for labels, `faint` for the footer, `series` in
  order for a chart, `accent` only on the one finding.
- After `pptx.write`, pass the bytes through `applyTheme` before you write
  them: it replaces `ppt/theme/theme1.xml` with `build/office-theme.xml`, so
  PowerPoint's own pickers offer the design system's colours and fonts.
- `design.json`'s `templates.pptx`, when set, is the office's .potx.
  `pptxgenjs` cannot open it: `slideDesign()` reads its
  `ppt/theme/theme1.xml` as `theme`, which `applyTheme` writes in place of the
  compiled one. Say in one sentence that its masters were not used.
- `grid()` in `deck.js` is one way to place boxes: margins and a title band
  derived from the slide size. Change it when the content asks for it; keep
  every box inside the margins.

## The deck

- One message per slide, and the deck built toward what the meeting is for: a
  decision, the open points, the next dates. About two minutes of talk per
  slide.
- The title says what the slide shows, as a sentence without a full stop, in
  the same place on every slide. Body text left-aligned.
- At most five bullets on a slide. Text that overflows its box gets cut or
  split onto a second slide; the type size stays.

## What breaks a .pptx

- Set `pptx.layout = "LAYOUT_16x9"` before adding slides (`grid` does): the
  slide is 10 × 5.625 inches, every `x`, `y`, `w`, `h` is in inches, and a
  shape past the edge is written off the slide, not clamped.
- Colours are six hex digits without `#`; a `#` or an alpha digit corrupts
  the file.
- Build a fresh options object for every `add…` call: the library changes the
  objects you pass.
- Bullets are an array of `{ text, options: { bullet: … } }` in one
  `addText`; a typed `•` makes a fake list.
- `addTable` takes rows of strings or `{ text, options }`; `colW` sets the
  column widths. Write numbers already formatted for `manifest.json`'s
  `locale`.
- Charts stay native: `addChart(pptx.ChartType.bar, [{ name, labels, values }], options)`
  makes a chart the office can edit. Set `valAxisMinVal: 0`, `chartColors`
  from `series`, `showLegend: false` for one series, and `showValue: true`
  with a `dataLabelFormatCode`. On a stacked chart
  `dataLabelPosition: "outEnd"` corrupts the file; take `"inEnd"` or `"ctr"`.
- One `new PptxGenJS()` per file. Speaker notes go in `slide.addNotes("…")`.
- Save with `await pptx.write({ outputType: "uint8array" })`, then
  `applyTheme`.

## Check it

Read the deck back with `read.js` and compare every title, bullet and figure
with the run's `value`; `theme` says the design system's theme is in. Then look
at the cover and the fullest slide once, as `document-design` says.
$f_8661e960$, 'UTF8'), 4366, '8661e960d0670d92dd8db9a2b64e40c5eb545606a395d0497e888e2344ccf75a', true),
  ('scripts/apply-theme.js', convert_to($f_0c664a4f$import { readdir, readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

const THEME = "/workspace/design/build/office-theme.xml";
const PARTS = ["word/theme/theme1.xml", "xl/theme/theme1.xml", "ppt/theme/theme1.xml"];

export async function applyTheme(bytes, theme) {
  const xml = theme ?? (await readFile(THEME, "utf8"));
  const zip = await JSZip.loadAsync(bytes);
  const part = PARTS.find((path) => zip.file(path));
  if (!part) throw new Error("This file has no theme part to replace; it is not a Word, Excel or PowerPoint file written by a library.");
  zip.file(part, xml);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export default async function () {
  const themed = [];
  for (const name of (await readdir("/workspace")).filter((file) => /\.(docx|xlsx|pptx)$/i.test(file))) {
    const path = `/workspace/${name}`;
    await writeFile(path, await applyTheme(await readFile(path)));
    themed.push(path);
  }
  return { themed };
}
$f_0c664a4f$, 'UTF8'), 1000, '0c664a4fe122291e9ee921a524fb80d36fd1229df4db9f5edac9386f3305a5a3', true),
  ('scripts/deck.js', convert_to($f_fe2c2828$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { applyTheme } from "/workspace/skills/pptx/scripts/apply-theme.js";

const DESIGN = "/workspace/design/";
const json = async (path) => JSON.parse(await readFile(DESIGN + path, "utf8"));

export async function slideDesign() {
  const [design, manifest] = await Promise.all([json("design.json"), json("manifest.json")]);
  const face = (slot) => {
    const { family, weight } = design.type[slot];
    return manifest.fonts.find((font) => font.family === family && font.weight === weight && font.style === "normal")?.office ?? family;
  };
  const strong = (slot) => {
    const { family } = design.type[slot];
    const heavier = manifest.fonts.filter((font) => font.family === family && font.style === "normal" && font.weight > design.type[slot].weight);
    return heavier.sort((a, b) => a.weight - b.weight)[0]?.office ?? face(slot);
  };
  const hex = (value) => value.slice(1).toUpperCase();
  const template = design.templates.pptx ? await JSZip.loadAsync(await readFile(DESIGN + design.templates.pptx)) : null;
  return {
    design,
    theme: await template?.file("ppt/theme/theme1.xml")?.async("string"),
    locale: manifest.locale,
    color: (slot) => hex(design.color[slot].value),
    series: design.color.series.map((entry) => hex(entry.value)),
    size: design.type.slide,
    font: { heading: face("heading"), body: face("body"), strong: strong("body") },
  };
}

export function grid(pptx) {
  const width = 10;
  const height = 5.625;
  const margin = width * 0.06;
  const inner = width - 2 * margin;
  const gap = margin * 0.6;
  const top = height * 0.26;
  const body = height - top - margin * 1.4;
  const half = (inner - gap) / 2;
  pptx.layout = "LAYOUT_16x9";
  return {
    width, height, margin, inner, top, body,
    title: { x: margin, y: margin * 0.8, w: inner, h: top - margin * 1.1 },
    full: { x: margin, y: top, w: inner, h: body },
    left: { x: margin, y: top, w: half, h: body },
    right: { x: margin + half + gap, y: top, w: half, h: body },
    footer: { x: margin, y: height - margin * 0.75, w: inner, h: margin * 0.4 },
  };
}

export function deck(pptx, look, { footer = "" } = {}) {
  const box = grid(pptx);
  pptx.theme = { headFontFace: look.font.heading, bodyFontFace: look.font.body };
  const text = (slot, extra = {}) => ({ fontFace: look.font.body, fontSize: look.size[slot], color: look.color("text"), margin: 0, valign: "top", ...extra });
  const finish = (slide, number) => {
    if (footer) slide.addText(footer, { ...box.footer, ...text("small", { color: look.color("faint") }) });
    slide.addText(String(number), { ...box.footer, ...text("small", { color: look.color("faint"), align: "right" }) });
    return slide;
  };
  let count = 0;
  return {
    box,
    text,
    cover({ title, subtitle = "", meta = "" }) {
      const slide = pptx.addSlide();
      slide.background = { color: look.color("paper") };
      slide.addText(title, { x: box.margin, y: box.height * 0.36, w: box.inner, h: box.height * 0.26, ...text("cover", { fontFace: look.font.heading, color: look.color("ink"), valign: "bottom", fit: "shrink" }) });
      if (subtitle) slide.addText(subtitle, { x: box.margin, y: box.height * 0.65, w: box.inner, h: box.height * 0.1, ...text("body") });
      if (meta) slide.addText(meta, { ...box.footer, ...text("small", { color: look.color("muted") }) });
      count += 1;
      return slide;
    },
    slide(title) {
      const slide = pptx.addSlide();
      slide.background = { color: look.color("paper") };
      slide.addText(title, { ...box.title, ...text("title", { fontFace: look.font.heading, color: look.color("ink"), valign: "bottom" }) });
      count += 1;
      return finish(slide, count);
    },
    bullets: (items) => items.map((item) => ({ text: item, options: { bullet: { indent: look.size.body }, breakLine: true } })),
    body: (where = "full", extra = {}) => ({ ...box[where], ...text("body", { paraSpaceAfter: look.size.body / 2, ...extra }) }),
    table(rows, { numeric = [], total = false } = {}) {
      const last = rows.length - 1;
      const none = { type: "none" };
      return rows.map((row, r) =>
        row.map((cell, c) => {
          const head = r === 0;
          const sum = total && r === last;
          return {
            text: String(cell),
            options: {
              fontFace: head || sum ? look.font.strong : look.font.body,
              color: look.color(head ? "muted" : sum ? "ink" : "text"),
              align: numeric.includes(c) ? "right" : "left",
              border: [
                sum ? { type: "solid", pt: 0.75, color: look.color("ink") } : none,
                none,
                head ? { type: "solid", pt: 0.75, color: look.color("lineStrong") } : sum ? none : { type: "solid", pt: 0.5, color: look.color("line") },
                none,
              ],
            },
          };
        }),
      );
    },
    tableOptions: (where = "full", extra = {}) => ({ ...box[where], h: undefined, fontSize: look.size.body, margin: [4, 6, 4, 0], valign: "middle", ...extra }),
    chart(where = "full", { series = 1, ...extra } = {}) {
      return {
        ...box[where],
        chartColors: look.series.slice(0, Math.max(1, series)),
        fontFace: look.font.body,
        catAxisLabelFontFace: look.font.body, valAxisLabelFontFace: look.font.body, dataLabelFontFace: look.font.body, legendFontFace: look.font.body,
        catAxisLabelColor: look.color("muted"), valAxisLabelColor: look.color("muted"), dataLabelColor: look.color("text"), legendColor: look.color("muted"),
        catAxisLabelFontSize: look.size.small, valAxisLabelFontSize: look.size.small, dataLabelFontSize: look.size.small, legendFontSize: look.size.small,
        catAxisLineShow: true, catAxisLineColor: look.color("lineStrong"), valAxisLineShow: false,
        valGridLine: { color: look.color("line"), size: 0.5 },
        valAxisMinVal: 0, barGapWidthPct: 60, showLegend: series > 1, legendPos: "b",
        ...extra,
      };
    },
  };
}

export default async function () {
  const look = await slideDesign();
  const eur = new Intl.NumberFormat(look.locale, { maximumFractionDigits: 0 });
  const pptx = new PptxGenJS();
  pptx.title = "Client meeting 4";
  const slides = deck(pptx, look, { footer: "House Linden Lane · Client meeting 4" });

  slides.cover({ title: "Client meeting 4", subtitle: "Costs, open decisions, next dates", meta: "House Linden Lane · 18.11.2026" });

  const decisions = slides.slide("We need three decisions today");
  decisions.addText(
    slides.bullets(["Window colour: anthracite or oak", "Accept the building services offer", "Confirm the submission on 05.12.2026"]),
    slides.body("left"),
  );
  const costs = [["Construction", 296000], ["Building services", 138500], ["Outdoor works", 16500]];
  decisions.addTable(
    slides.table([["Cost group", "EUR"], ...costs.map(([name, value]) => [name, eur.format(value)]), ["Total", eur.format(451000)]], { numeric: [1], total: true }),
    slides.tableOptions("right", { colW: [slides.box.right.w * 0.62, slides.box.right.w * 0.38] }),
  );

  const chart = slides.slide("The cost estimate is 9 % over budget");
  chart.addChart(
    pptx.ChartType.bar,
    [{ name: "EUR net", labels: ["Budget", "Cost estimate"], values: [412000, 451000] }],
    slides.chart("left", { barDir: "col", valAxisLabelFormatCode: "#,##0", showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0" }),
  );
  chart.addText(`Building services are ${eur.format(31000)} EUR over: a heat pump instead of a gas boiler, at the client's request.`, slides.body("right"));
  chart.addNotes("Building services: heat pump instead of a gas boiler, at the client's request.");

  const bytes = await pptx.write({ outputType: "uint8array" });
  await writeFile("/workspace/Client-meeting.pptx", await applyTheme(bytes, look.theme));
  return { file: "/workspace/Client-meeting.pptx", slides: 3 };
}
$f_fe2c2828$, 'UTF8'), 8051, 'fe2c2828481ef89b55ed18bd9889233db7c993b19db16fb3cfc435672bc2779f', true),
  ('scripts/read.js', convert_to($f_f2ccc628$import { readFile } from "node:fs/promises";
import JSZip from "jszip";

export const textOf = (xml) =>
  xml
    .split("</a:p>")
    .map((p) => p.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").trim())
    .filter(Boolean);

export default async function () {
  const zip = await JSZip.loadAsync(await readFile("/workspace/Client-meeting.pptx"));
  const number = (name) => Number(name.match(/(\d+)\.xml$/)[1]);
  const slides = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => number(a) - number(b));
  const result = [];
  for (const name of slides) {
    const xml = await zip.file(name).async("string");
    result.push({ slide: number(name), text: textOf(xml), charts: (xml.match(/<c:chart\b/g) ?? []).length });
  }
  const theme = (await zip.file("ppt/theme/theme1.xml")?.async("string")) === (await readFile("/workspace/design/build/office-theme.xml", "utf8"));
  return { slides: result, theme, placeholdersLeft: result.flatMap((slide) => slide.text.join("\n").match(/\{\{[A-Z_]+\}\}/g) ?? []) };
}
$f_f2ccc628$, 'UTF8'), 1137, 'f2ccc628b74277b9a63d05136faec554bd9902f2c9a7e44675242a3012a48e21', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'pptx';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'pptx'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- document-design: 2 files, revision 74c0e7556b6805cc56806ec0a3160d06c2cc41be95af4ef1c55ea6c515fa7642
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'document-design',
  $s_948fc950$A file others will read? How a good office composes it, and the one look before you hand it over.$s_948fc950$,
  $s_f34ca53e$# Composing a document

The goal: the person can send the file on as the office's own work without
touching it. An architect judges a document by its first page before reading a
line, and a page that needs reworking costs them more than writing it
themselves.

## Where the look comes from

Every run holds the office's design system at `/workspace/design/`.
`README.md` there holds its rules in words; `design.json` its colours, type and
page, each with a line that says what it is for; `build/` the same compiled for
each format, which the `pdf`, `docx`, `xlsx` and `pptx` skills read. The look
is decided there, so a file takes no colour, face or size from anywhere else. A
template or a look the person hands over in the conversation wins over it.

## How a good office composes a page

- **The conclusion first**, because most readers stop after the first lines:
  then what the reader must decide or do, then the key figures, then the
  evidence.
- **Headings state their point** ("The cost estimate is 9 % over budget", not
  "Costs"), so the headings alone tell the story.
- **One graphic** per page, the one that carries the finding. A table when the
  reader needs the values, a chart when they need the comparison.
- **Numbers right-aligned with their unit**, formatted for the office's locale,
  so columns can be compared at a glance.
- **The accent appears once, on the finding**, beside a word that says what it
  is; used twice, it no longer points anywhere.
- **A source line closes the page**: where every number comes from, so the
  reader can check it and the office can stand behind it.
- **A deck says one thing per slide**, its title that thing as a sentence.

## What stays out, and why

Each of these makes a file look generated and gets it redone by hand:
decoration, numbered eyebrows above headings, icons and emoji, pictures nobody
supplied, boxes around text, more than three series in a chart, a 3D chart, a
coloured word in a title, a logo the office did not supply.

## Done

The file is done when its first page was looked at once and what was wrong on
it was fixed once. Look with `look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`): page 1 of a PDF or Word file, the first sheet of a
workbook, the cover and the fullest slide of a deck. An HTML page or an SVG
cannot be looked at directly: screenshot it to a PNG in a run and look at the
PNG. Fix what you saw in one more run: text that runs out of its box, a
heading that wraps badly, a table that breaks, a figure that does not read,
anything the rules above or the design system's README name. Then hand the
file over; a second look is not needed, and a turn has two.$s_f34ca53e$,
  $s_2b8c44d5${"agents":"researcher","title":"Composing a document"}$s_2b8c44d5$::jsonb,
  true, 'always', '74c0e7556b6805cc56806ec0a3160d06c2cc41be95af4ef1c55ea6c515fa7642', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'document-design');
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
  ('SKILL.md', convert_to($f_5a934e46$---
name: document-design
description: A file others will read? How a good office composes it, and the one look before you hand it over.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Composing a document
---

# Composing a document

The goal: the person can send the file on as the office's own work without
touching it. An architect judges a document by its first page before reading a
line, and a page that needs reworking costs them more than writing it
themselves.

## Where the look comes from

Every run holds the office's design system at `/workspace/design/`.
`README.md` there holds its rules in words; `design.json` its colours, type and
page, each with a line that says what it is for; `build/` the same compiled for
each format, which the `pdf`, `docx`, `xlsx` and `pptx` skills read. The look
is decided there, so a file takes no colour, face or size from anywhere else. A
template or a look the person hands over in the conversation wins over it.

## How a good office composes a page

- **The conclusion first**, because most readers stop after the first lines:
  then what the reader must decide or do, then the key figures, then the
  evidence.
- **Headings state their point** ("The cost estimate is 9 % over budget", not
  "Costs"), so the headings alone tell the story.
- **One graphic** per page, the one that carries the finding. A table when the
  reader needs the values, a chart when they need the comparison.
- **Numbers right-aligned with their unit**, formatted for the office's locale,
  so columns can be compared at a glance.
- **The accent appears once, on the finding**, beside a word that says what it
  is; used twice, it no longer points anywhere.
- **A source line closes the page**: where every number comes from, so the
  reader can check it and the office can stand behind it.
- **A deck says one thing per slide**, its title that thing as a sentence.

## What stays out, and why

Each of these makes a file look generated and gets it redone by hand:
decoration, numbered eyebrows above headings, icons and emoji, pictures nobody
supplied, boxes around text, more than three series in a chart, a 3D chart, a
coloured word in a title, a logo the office did not supply.

## Done

The file is done when its first page was looked at once and what was wrong on
it was fixed once. Look with `look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`): page 1 of a PDF or Word file, the first sheet of a
workbook, the cover and the fullest slide of a deck. An HTML page or an SVG
cannot be looked at directly: screenshot it to a PNG in a run and look at the
PNG. Fix what you saw in one more run: text that runs out of its box, a
heading that wraps badly, a table that breaks, a figure that does not read,
anything the rules above or the design system's README name. Then hand the
file over; a second look is not needed, and a turn has two.
$f_5a934e46$, 'UTF8'), 2922, '5a934e46685b1a025b881cf9381f489627f1d9ad927877ab3d59efca8fa14c62', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'document-design';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'document-design'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
WITH "names"("old_name", "new_name") AS (VALUES
  ('office-pdf', 'pdf'),
  ('office-word', 'docx'),
  ('office-excel', 'xlsx'),
  ('office-powerpoint', 'pptx'),
  ('office-design', 'document-design')
)
DELETE FROM "curated_skill_activations" "old"
  USING "names", "curated_skill_activations" "new"
  WHERE "old"."skill_name" = "names"."old_name"
    AND "new"."skill_name" = "names"."new_name"
    AND "new"."organization_id" = "old"."organization_id";
--> statement-breakpoint
WITH "names"("old_name", "new_name") AS (VALUES
  ('office-pdf', 'pdf'),
  ('office-word', 'docx'),
  ('office-excel', 'xlsx'),
  ('office-powerpoint', 'pptx'),
  ('office-design', 'document-design')
)
UPDATE "curated_skill_activations" SET "skill_name" = "names"."new_name"
  FROM "names"
  WHERE "curated_skill_activations"."skill_name" = "names"."old_name";
--> statement-breakpoint
WITH "names"("old_name", "new_name") AS (VALUES
  ('office-pdf', 'pdf'),
  ('office-word', 'docx'),
  ('office-excel', 'xlsx'),
  ('office-powerpoint', 'pptx'),
  ('office-design', 'document-design')
)
UPDATE "skills" SET "name" = "names"."new_name"
  FROM "names"
  WHERE "skills"."origin" = 'platform-clone'
    AND "skills"."name" = "names"."old_name"
    AND "skills"."cloned_from" = "names"."old_name"
    AND NOT EXISTS (
      SELECT 1 FROM "skills" "other"
      WHERE "other"."organization_id" = "skills"."organization_id"
        AND "other"."scope" = "skills"."scope"
        AND "other"."project_id" IS NOT DISTINCT FROM "skills"."project_id"
        AND "other"."owner_user_id" IS NOT DISTINCT FROM "skills"."owner_user_id"
        AND "other"."name" = "names"."new_name"
    );
--> statement-breakpoint
WITH "names"("old_name", "new_name") AS (VALUES
  ('office-pdf', 'pdf'),
  ('office-word', 'docx'),
  ('office-excel', 'xlsx'),
  ('office-powerpoint', 'pptx'),
  ('office-design', 'document-design')
)
UPDATE "skills" SET "cloned_from" = "names"."new_name"
  FROM "names"
  WHERE "skills"."origin" = 'platform-clone' AND "skills"."cloned_from" = "names"."old_name";
--> statement-breakpoint
WITH "names"("old_name", "new_name") AS (VALUES
  ('office-pdf', 'pdf'),
  ('office-word', 'docx'),
  ('office-excel', 'xlsx'),
  ('office-powerpoint', 'pptx'),
  ('office-design', 'document-design')
)
UPDATE "task_definitions"
SET "plan" = jsonb_set("task_definitions"."plan", '{skill}', jsonb_build_object(
      'name', "platform_skills"."name",
      'description', "platform_skills"."description",
      'body', "platform_skills"."body",
      'metadata', "platform_skills"."metadata",
      'origin', 'platform'
    )),
    "updated_at" = now()
FROM "names", "platform_skills"
WHERE "platform_skills"."name" = "names"."new_name"
  AND coalesce("task_definitions"."plan" #>> '{skill,origin}', 'platform') = 'platform'
  AND "task_definitions"."plan" #>> '{skill,name}' = "names"."old_name";
--> statement-breakpoint
DO $$
DECLARE
  pair text[];
  renames text[] := ARRAY[
    'office-pdf:pdf',
    'office-word:docx',
    'office-excel:xlsx',
    'office-powerpoint:pptx',
    'office-design:document-design'
  ];
  entry text;
BEGIN
  FOREACH entry IN ARRAY renames LOOP
    pair := string_to_array(entry, ':');
    UPDATE "task_definitions"
      SET "plan" = jsonb_set(
        "plan",
        '{prompt}',
        to_jsonb(regexp_replace("plan" ->> 'prompt', '(^|[[:space:]])/' || pair[1] || '(?![[:alnum:]_/-])', '\1/' || pair[2], 'g'))
      )
      WHERE ("plan" ->> 'prompt') ~ ('(^|[[:space:]])/' || pair[1] || '(?![[:alnum:]_/-])');
  END LOOP;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('execute', 'db553788c267cfb28a0d05547b66525675ab75c4cb5c6a9ed0e394d9656b8c6c', 4),
    ('pdf', 'cdb1f36b7376a34f85284f2d6c5ece2456960e77f7bb14b2ce0316d1a1639225', 14),
    ('docx', '8452f0eacc93fcda09ac74d39e4f3d03a56548154dd18803d9ab50fad62287c6', 9),
    ('xlsx', 'd931e7265c4922e837312c074b16efe09cf6469b26718ba55e85a3acb3c9111c', 7),
    ('pptx', '819b78500a5a370b1097a7c9fa00f0c2289601f43ce7828fe1aa119aea259f6e', 5),
    ('document-design', '74c0e7556b6805cc56806ec0a3160d06c2cc41be95af4ef1c55ea6c515fa7642', 2)
  ) AS "expected"("name", "revision", "files")
  WHERE NOT EXISTS (
    SELECT 1 FROM "platform_skills"
    WHERE "platform_skills"."name" = "expected"."name"
      AND "platform_skills"."published"
      AND "platform_skills"."delivery" = 'always'
      AND "platform_skills"."revision" = "expected"."revision"
      AND (SELECT count(*) FROM "platform_skill_files" WHERE "skill_id" = "platform_skills"."id") = "expected"."files"
      AND EXISTS (
        SELECT 1 FROM "platform_skill_files"
        WHERE "skill_id" = "platform_skills"."id" AND "path" = 'SKILL.md'
      )
  );
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION '0326: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
  IF EXISTS (SELECT 1 FROM "platform_skills" WHERE "name" IN ('office-pdf', 'office-word', 'office-excel', 'office-powerpoint', 'office-design')) THEN
    RAISE EXCEPTION '0326: a retired skill name is still a platform skill';
  END IF;
END
$$;
