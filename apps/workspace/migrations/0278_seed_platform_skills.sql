-- 0278: seed the platform skills every office's agent is served (ADR-0206).
--
-- The builtin skill files are gone from the repository; from here on the
-- database is the only source. Each skill below is a folder validated by
-- `bff/skills/folder.ts` as a platform skill (country check included) when this
-- file was generated, with name, description, metadata and body derived from
-- its SKILL.md and `revision` computed as folder.ts computes it. Applying the
-- file again rewrites the same rows and files.
--
-- Eleven builtins are not carried over. An office's decision about one of them,
-- or about one of its old names, is dropped. A task definition that attached one
-- runs as its plain prompt from now on (an office's own copy under such a name
-- is the office's and stays attached); one that attached office-pdf-charts or
-- office-html-pdf gets office-pdf, which replaced both.

-- execute: 4 files, revision d7a3e48db8c10aee3867afb645dbe00633f7b6f977b8370d7c0b297a354ad996
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'execute',
  $s_81572c0c$Computing a figure or making a file? Runs that work first time.$s_81572c0c$,
  $s_adac7c9a$# Running code with execute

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
  `import { escapeXml } from "/workspace/skills/office-word/scripts/template.js"`.
  What a run writes there is dropped.

## The libraries

Import each by its npm name. The skill named here holds the pitfalls that make
Office refuse or repair a file, and the scripts to start from.

| Import | For | Skill |
|---|---|---|
| `docx` 9.15 | Word documents, new | `office-word` |
| `jszip` 3.10 | the XML inside an Office file: fill a Word template, read a .docx or .pptx | `office-word` |
| `exceljs` 4.4 | Excel: write, read back, fill a template | `office-excel` |
| `pptxgenjs` 4.0 | PowerPoint: slides, tables, native charts | `office-powerpoint` |
| `typst` 0.14 | a PDF that reads like a document: tables, header and footer, flowcharts, Gantt, sequence diagrams | `office-pdf` |
| `forme` 0.31 | a one-page PDF table or list from data | `office-pdf` |
| `pdf-lib` 1.17 | PDF: draw, merge, split, fill form fields | `office-pdf` |
| `unpdf` 2.1 | the text of a PDF | `office-pdf` |
| `vega` 6.4, `vega-lite` 6.5, `vega-interpreter` 2.3 | charts as SVG | `office-pdf` |
| `@cloudflare/puppeteer` 2.0 | HTML and CSS to a designed PDF, Mermaid diagrams, PNG screenshots | `office-pdf` |
| `house-style` 1.0 | the house look of every file: colours, deck master, PDF and Word styles, number and date formats | `office-design` |
| `decimal.js` 10.6 | exact decimals: areas, money | this one |
| `mathjs` 15.2 | units, matrices, expressions | this one |
| `papaparse` 5.7 | CSV in and out | this one |
| `date-fns` 4.4 | date arithmetic: deadlines, working days | this one |
| `marked` 18.1 | Markdown to HTML | |
| `agent-tools` | the agent's own tools, called from a run | the `execute` tool description |

A CSV for Excel takes `delimiter: ";"` when its numbers carry a decimal comma,
and `"$s_adac7c9a$ || chr(65279) || $s_adac7c9a$"` before the text so Excel reads accented characters.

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

- A4 portrait unless asked otherwise. The look, fonts and number formats come
  from `house-style`: read `office-design` before the first file someone will
  show to others. The office's template and the person's request win over it.
- When you format numbers with `Intl` yourself, take a locale whose thousands
  separator is a plain character: the narrow no-break space some locales use
  breaks the PDF standard fonts. m² and m³ work in every library.
- Name the document as the office does (file note, room schedule, drawing
  list), in its title and its file name. Write its text in the language of the
  person's message.
- Follow what the person specified literally: sheet names, column headings,
  the order they gave.

## Check what you made

Nothing here renders a page for you to look at, so check the content.

1. Read the file back in a second run (each office skill has a `read` script)
   and compare it with the `value` of the run that wrote it: every heading,
   every row, every total.
2. Search what you read back for leftovers: `{{`, `xxx`, `lorem`, `TODO`, an
   empty cell where a figure belongs.
3. On an error, fix the code and run again. After the third failure on one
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
`jszip` (`office-word`), an Excel template with `exceljs` (`office-excel`).$s_adac7c9a$,
  $s_01174761${"agents":"researcher","title":"Computing and files"}$s_01174761$::jsonb,
  true, 'always', 'd7a3e48db8c10aee3867afb645dbe00633f7b6f977b8370d7c0b297a354ad996', 'migration'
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
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_301fb9cc$---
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
  `import { escapeXml } from "/workspace/skills/office-word/scripts/template.js"`.
  What a run writes there is dropped.

## The libraries

Import each by its npm name. The skill named here holds the pitfalls that make
Office refuse or repair a file, and the scripts to start from.

| Import | For | Skill |
|---|---|---|
| `docx` 9.15 | Word documents, new | `office-word` |
| `jszip` 3.10 | the XML inside an Office file: fill a Word template, read a .docx or .pptx | `office-word` |
| `exceljs` 4.4 | Excel: write, read back, fill a template | `office-excel` |
| `pptxgenjs` 4.0 | PowerPoint: slides, tables, native charts | `office-powerpoint` |
| `typst` 0.14 | a PDF that reads like a document: tables, header and footer, flowcharts, Gantt, sequence diagrams | `office-pdf` |
| `forme` 0.31 | a one-page PDF table or list from data | `office-pdf` |
| `pdf-lib` 1.17 | PDF: draw, merge, split, fill form fields | `office-pdf` |
| `unpdf` 2.1 | the text of a PDF | `office-pdf` |
| `vega` 6.4, `vega-lite` 6.5, `vega-interpreter` 2.3 | charts as SVG | `office-pdf` |
| `@cloudflare/puppeteer` 2.0 | HTML and CSS to a designed PDF, Mermaid diagrams, PNG screenshots | `office-pdf` |
| `house-style` 1.0 | the house look of every file: colours, deck master, PDF and Word styles, number and date formats | `office-design` |
| `decimal.js` 10.6 | exact decimals: areas, money | this one |
| `mathjs` 15.2 | units, matrices, expressions | this one |
| `papaparse` 5.7 | CSV in and out | this one |
| `date-fns` 4.4 | date arithmetic: deadlines, working days | this one |
| `marked` 18.1 | Markdown to HTML | |
| `agent-tools` | the agent's own tools, called from a run | the `execute` tool description |

A CSV for Excel takes `delimiter: ";"` when its numbers carry a decimal comma,
and `"$f_301fb9cc$ || chr(65279) || $f_301fb9cc$"` before the text so Excel reads accented characters.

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

- A4 portrait unless asked otherwise. The look, fonts and number formats come
  from `house-style`: read `office-design` before the first file someone will
  show to others. The office's template and the person's request win over it.
- When you format numbers with `Intl` yourself, take a locale whose thousands
  separator is a plain character: the narrow no-break space some locales use
  breaks the PDF standard fonts. m² and m³ work in every library.
- Name the document as the office does (file note, room schedule, drawing
  list), in its title and its file name. Write its text in the language of the
  person's message.
- Follow what the person specified literally: sheet names, column headings,
  the order they gave.

## Check what you made

Nothing here renders a page for you to look at, so check the content.

1. Read the file back in a second run (each office skill has a `read` script)
   and compare it with the `value` of the run that wrote it: every heading,
   every row, every total.
2. Search what you read back for leftovers: `{{`, `xxx`, `lorem`, `TODO`, an
   empty cell where a figure belongs.
3. On an error, fix the code and run again. After the third failure on one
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
`jszip` (`office-word`), an Excel template with `exceljs` (`office-excel`).
$f_301fb9cc$, 'UTF8'), 8141, '301fb9ccd9b700721d231dfe1c698feaa6e89e1ce962b9f49f0d2063a007ee00', true),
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
-- office-design: 2 files, revision 0c87d65cc8ab6cacdd79232749021935a5bfc46c0f8de7c3e4641a71ed722a12
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-design',
  $s_167d2ce0$A file others will see? The house look, mostly ready made.$s_167d2ce0$,
  $s_a3027eef$# The house style

Architects judge a document by its look before they read it. A file that looks
like a template from 2005 (blue title bars, clip art, a colour per bar, centred
text, bold everywhere) gets redone by hand, whatever its content. Make it look
like the office's own drawings: white paper, black ink, one grey, exact
alignment, generous white space.

`import { … } from "house-style"` gives you most of that ready made. Use it
for every file unless the person gives a template or asks for another look:
their letterhead, their template and their colours win. Take what fits from
the module and set anything else yourself in the same spirit.

## The rules

- **Ink, paper, one grey.** Text in `colors.text`, headings and figures in
  `colors.ink`, secondary text in `colors.muted`, a band or highlighted area in
  `colors.band`. Titles and table heads stand on white paper; fills are flat,
  corners square.
- **Red means "look here".** `colors.markup` marks only a finding, a defect, a
  deviation or a missed deadline, always with a word beside it.
- **Hierarchy by size and space.** One title per page or slide, then size
  steps down. Bold only for a table's head and its total.
- **Lines only where they work.** A rule under a table head, a hairline between
  rows, a rule over a total. Text stands without a frame, titles without an
  underline, tables without vertical lines.
- **Left-aligned** text and titles. Numbers right-aligned with tabular figures,
  formatted with `format.number`, `format.area`, `format.date`.
- **A slide says one thing,** and its title is that thing as a sentence: "The
  cost estimate is 9 % over budget", not "Costs". At most five bullets; cut
  words before you shrink type.
- **A chart has one series in ink** unless it compares; at most three series
  (`series`: ink, dark grey, grey), a fourth goes to "Other" or a second chart.
  Bars start at zero, values are labelled directly, flat (2D) only, a pie for
  three parts at most.
- **Only pictures someone supplied.** A plan, a photo or a logo goes in when
  the person or a document supplied it. Icons, emoji, stock and generated
  images stay out.
- **The office's name only.** The file is the office's; the module writes the
  marking that the agent made it into the file's metadata.

## The module

| Import | What it is | Skill |
|---|---|---|
| `colors`, `series`, `hex(color)` | the brand's print colours (`#rrggbb`); `hex` strips the `#` for pptxgenjs and docx | all |
| `fonts` | `office` (Aptos; Arial for an older Office), `pdf` (Hanken Grotesk, embedded in every PDF), `mono` | all |
| `format.number(n, digits)`, `format.area(n)`, `format.date(d)` | 1.234,56 · 32,40 m² · 18.11.2026 | all |
| `houseDeck(pptx, { footer })` | 16:9 masters with title placeholder, footer and slide number. Returns `cover({ title, subtitle, meta })`, `section(title)`, `slide(title)` and fresh options for each `add…`: `text(box)`, `bullets(items)`, `table(rows, { numeric, total })` with `tableOptions(box)`, `chart(box, { series, … })`. Boxes: `full`, `left`, `right`, `wide`, `aside` | `office-powerpoint` |
| `htmlPage({ title, lang, body })`, `css`, `pdfOptions(footer)` | A4 page, type scale, tables, and the classes `meta`, `lead`, `n` (number cell), `figures`, `band`, `finding`, `cover` | `office-pdf` |
| `typstPreamble`, `typstInputs({ header, footer, lang })` | page, type, headings, tables, the `house` colours and `#house-title`, `#house-band`, `#house-finding`, `#house-figures` | `office-pdf` |
| `docxStyles`, `docxPage`, `docxTableBorders()`, `docxHeaderCell()` | `new Document({ styles: docxStyles })`, `properties: { page: docxPage }`, a table's borders and its head cells; the paragraph style `Meta` for a date line | `office-word` |
| `styleSheet(worksheet, { header, numeric, numFmt, total })` | head row, number columns, total row, frozen head | `office-excel` |
| `vegaLiteConfig` | `config` of a Vega-Lite spec: type, ink series, quiet axes | `office-pdf` |

`lang` defaults to `"de"` in `htmlPage` and `typstInputs`: pass the language of
the document's text so hyphenation follows it. Every office skill's scripts use
the module, so start from them.$s_a3027eef$,
  $s_4e321973${"agents":"researcher","title":"House style"}$s_4e321973$::jsonb,
  true, 'always', '0c87d65cc8ab6cacdd79232749021935a5bfc46c0f8de7c3e4641a71ed722a12', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-design');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_f236f429$---
name: office-design
description: A file others will see? The house look, mostly ready made.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: House style
---

# The house style

Architects judge a document by its look before they read it. A file that looks
like a template from 2005 (blue title bars, clip art, a colour per bar, centred
text, bold everywhere) gets redone by hand, whatever its content. Make it look
like the office's own drawings: white paper, black ink, one grey, exact
alignment, generous white space.

`import { … } from "house-style"` gives you most of that ready made. Use it
for every file unless the person gives a template or asks for another look:
their letterhead, their template and their colours win. Take what fits from
the module and set anything else yourself in the same spirit.

## The rules

- **Ink, paper, one grey.** Text in `colors.text`, headings and figures in
  `colors.ink`, secondary text in `colors.muted`, a band or highlighted area in
  `colors.band`. Titles and table heads stand on white paper; fills are flat,
  corners square.
- **Red means "look here".** `colors.markup` marks only a finding, a defect, a
  deviation or a missed deadline, always with a word beside it.
- **Hierarchy by size and space.** One title per page or slide, then size
  steps down. Bold only for a table's head and its total.
- **Lines only where they work.** A rule under a table head, a hairline between
  rows, a rule over a total. Text stands without a frame, titles without an
  underline, tables without vertical lines.
- **Left-aligned** text and titles. Numbers right-aligned with tabular figures,
  formatted with `format.number`, `format.area`, `format.date`.
- **A slide says one thing,** and its title is that thing as a sentence: "The
  cost estimate is 9 % over budget", not "Costs". At most five bullets; cut
  words before you shrink type.
- **A chart has one series in ink** unless it compares; at most three series
  (`series`: ink, dark grey, grey), a fourth goes to "Other" or a second chart.
  Bars start at zero, values are labelled directly, flat (2D) only, a pie for
  three parts at most.
- **Only pictures someone supplied.** A plan, a photo or a logo goes in when
  the person or a document supplied it. Icons, emoji, stock and generated
  images stay out.
- **The office's name only.** The file is the office's; the module writes the
  marking that the agent made it into the file's metadata.

## The module

| Import | What it is | Skill |
|---|---|---|
| `colors`, `series`, `hex(color)` | the brand's print colours (`#rrggbb`); `hex` strips the `#` for pptxgenjs and docx | all |
| `fonts` | `office` (Aptos; Arial for an older Office), `pdf` (Hanken Grotesk, embedded in every PDF), `mono` | all |
| `format.number(n, digits)`, `format.area(n)`, `format.date(d)` | 1.234,56 · 32,40 m² · 18.11.2026 | all |
| `houseDeck(pptx, { footer })` | 16:9 masters with title placeholder, footer and slide number. Returns `cover({ title, subtitle, meta })`, `section(title)`, `slide(title)` and fresh options for each `add…`: `text(box)`, `bullets(items)`, `table(rows, { numeric, total })` with `tableOptions(box)`, `chart(box, { series, … })`. Boxes: `full`, `left`, `right`, `wide`, `aside` | `office-powerpoint` |
| `htmlPage({ title, lang, body })`, `css`, `pdfOptions(footer)` | A4 page, type scale, tables, and the classes `meta`, `lead`, `n` (number cell), `figures`, `band`, `finding`, `cover` | `office-pdf` |
| `typstPreamble`, `typstInputs({ header, footer, lang })` | page, type, headings, tables, the `house` colours and `#house-title`, `#house-band`, `#house-finding`, `#house-figures` | `office-pdf` |
| `docxStyles`, `docxPage`, `docxTableBorders()`, `docxHeaderCell()` | `new Document({ styles: docxStyles })`, `properties: { page: docxPage }`, a table's borders and its head cells; the paragraph style `Meta` for a date line | `office-word` |
| `styleSheet(worksheet, { header, numeric, numFmt, total })` | head row, number columns, total row, frozen head | `office-excel` |
| `vegaLiteConfig` | `config` of a Vega-Lite spec: type, ink series, quiet axes | `office-pdf` |

`lang` defaults to `"de"` in `htmlPage` and `typstInputs`: pass the language of
the document's text so hyphenation follows it. Every office skill's scripts use
the module, so start from them.
$f_f236f429$, 'UTF8'), 4379, 'f236f4292d6ab1e1d57a54295b2de1bc5a40c383630b1fd0805b270af70392f5', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'office-design';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-design'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- office-word: 8 files, revision e7480fd8e10632e860f183735dc9150e673223976fe59e51eb7fd3214bd367b0
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-word',
  $s_0848be66$Making or filling a Word file? Code Word opens first time.$s_0848be66$,
  $s_ae00464a$# A Word document

A .docx is a ZIP of XML parts. `docx` builds a new one; `jszip` opens an
existing one and changes its XML. Read `execute` first in this conversation.
A new document takes its look from `house-style` (`office-design`):
`styles: docxStyles`, `page: docxPage`, and `docxTableBorders()` with
`docxHeaderCell()` for tables.

| Script | Does |
|---|---|
| [`scripts/memo.js`](scripts/memo.js) | a file note: title, date line, header and footer, a table with a total, a list |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back as paragraphs, tables and leftover placeholders |
| [`scripts/template.js`](scripts/template.js) | fills the office's template; `escapeXml` and `PLACEHOLDER` to import |
| [`scripts/charts.js`](scripts/charts.js) | Vega-Lite charts as sharp PNGs in a document; `chartSvg` to import |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with a split placeholder; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## What Word refuses or repairs

- Lengths are twips: 1 cm = 567. The default page is A4
  (`{ width: 11906, height: 16838 }`); for landscape pass the same portrait
  size with `orientation: PageOrientation.LANDSCAPE`. Margins of 2.5 cm left
  and 2 cm right are `left: 1418, right: 1134`.
- A table needs `columnWidths` on the table and the same `width` on each cell,
  both in `WidthType.DXA`, and the columns sum to the table width: Word reads
  the cells, other programs the columns. `tableHeader: true` repeats the head
  row on every page.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` turns it black.
- Every new line is its own `Paragraph`; `\n` in a text does nothing. A page
  break is a `PageBreak` inside a `Paragraph`.
- Lists come from a `numbering` config with `LevelFormat.BULLET` or
  `LevelFormat.DECIMAL`. A typed `•` makes a fake list Word cannot renumber.
- Headings take `HeadingLevel.HEADING_1` … so the document has an outline, and
  each level you use is styled in `styles.default` (`heading1`, `heading2`)
  with its font, spacing and `keepNext: true`: the built-in ones keep nothing
  with the next line. `docxStyles` does this for three levels. The body font
  goes in `styles.default.document.run`; `size` is in half points (20 = 10 pt).
- Page numbers: a `TextRun` with
  `children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES]` in
  the footer.
- A rule under a line is the paragraph's bottom `border`, not a table.
- m² is the character ² or a run with `superScript: true`.
- Save with `await Packer.toBuffer(doc)`.

## Charts

Word shows a chart as a picture: draw it as SVG with Vega-Lite, turn it into a
PNG with the browser at `deviceScaleFactor: 2` so it prints sharp, and place
it with `ImageRun` at the size `boundingBox()` measured. One browser and one
page serve every chart of the document, all in one run. State each chart's key
figures in the text as well: a picture cannot be searched or read aloud. When
`puppeteer.launch` fails with "no browser", make the Word file without the
charts and each chart as its own SVG file beside it, and say so in one
sentence.

## The office's template

`docx` cannot open an existing .docx: pass the template in `documents` and
replace its placeholders in the XML with `jszip`. Read
[`references/template.md`](references/template.md) before the run; Word splits
placeholders in ways a plain search misses.$s_ae00464a$,
  $s_88e3b433${"agents":"researcher","title":"Word documents"}$s_88e3b433$::jsonb,
  true, 'always', 'e7480fd8e10632e860f183735dc9150e673223976fe59e51eb7fd3214bd367b0', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-word');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_fffedd00$---
name: office-word
description: Making or filling a Word file? Code Word opens first time.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Word documents
---

# A Word document

A .docx is a ZIP of XML parts. `docx` builds a new one; `jszip` opens an
existing one and changes its XML. Read `execute` first in this conversation.
A new document takes its look from `house-style` (`office-design`):
`styles: docxStyles`, `page: docxPage`, and `docxTableBorders()` with
`docxHeaderCell()` for tables.

| Script | Does |
|---|---|
| [`scripts/memo.js`](scripts/memo.js) | a file note: title, date line, header and footer, a table with a total, a list |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back as paragraphs, tables and leftover placeholders |
| [`scripts/template.js`](scripts/template.js) | fills the office's template; `escapeXml` and `PLACEHOLDER` to import |
| [`scripts/charts.js`](scripts/charts.js) | Vega-Lite charts as sharp PNGs in a document; `chartSvg` to import |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with a split placeholder; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

## What Word refuses or repairs

- Lengths are twips: 1 cm = 567. The default page is A4
  (`{ width: 11906, height: 16838 }`); for landscape pass the same portrait
  size with `orientation: PageOrientation.LANDSCAPE`. Margins of 2.5 cm left
  and 2 cm right are `left: 1418, right: 1134`.
- A table needs `columnWidths` on the table and the same `width` on each cell,
  both in `WidthType.DXA`, and the columns sum to the table width: Word reads
  the cells, other programs the columns. `tableHeader: true` repeats the head
  row on every page.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` turns it black.
- Every new line is its own `Paragraph`; `\n` in a text does nothing. A page
  break is a `PageBreak` inside a `Paragraph`.
- Lists come from a `numbering` config with `LevelFormat.BULLET` or
  `LevelFormat.DECIMAL`. A typed `•` makes a fake list Word cannot renumber.
- Headings take `HeadingLevel.HEADING_1` … so the document has an outline, and
  each level you use is styled in `styles.default` (`heading1`, `heading2`)
  with its font, spacing and `keepNext: true`: the built-in ones keep nothing
  with the next line. `docxStyles` does this for three levels. The body font
  goes in `styles.default.document.run`; `size` is in half points (20 = 10 pt).
- Page numbers: a `TextRun` with
  `children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES]` in
  the footer.
- A rule under a line is the paragraph's bottom `border`, not a table.
- m² is the character ² or a run with `superScript: true`.
- Save with `await Packer.toBuffer(doc)`.

## Charts

Word shows a chart as a picture: draw it as SVG with Vega-Lite, turn it into a
PNG with the browser at `deviceScaleFactor: 2` so it prints sharp, and place
it with `ImageRun` at the size `boundingBox()` measured. One browser and one
page serve every chart of the document, all in one run. State each chart's key
figures in the text as well: a picture cannot be searched or read aloud. When
`puppeteer.launch` fails with "no browser", make the Word file without the
charts and each chart as its own SVG file beside it, and say so in one
sentence.

## The office's template

`docx` cannot open an existing .docx: pass the template in `documents` and
replace its placeholders in the XML with `jszip`. Read
[`references/template.md`](references/template.md) before the run; Word splits
placeholders in ways a plain search misses.
$f_fffedd00$, 'UTF8'), 3671, 'fffedd008b1173ad8a2ff4a9d98222f03481335517568b8860fac29747ae879a', true),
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
  ('scripts/charts.js', convert_to($f_1978280e$import { writeFile } from "node:fs/promises";
import puppeteer from "@cloudflare/puppeteer";
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { docxPage, docxStyles, vegaLiteConfig } from "house-style";

const charts = [
  { title: "Cost by stage", note: "EUR net", values: [["Estimate", 412000], ["Calculation", 451000], ["Tender", 448500]] },
  { title: "Area by storey", note: "m² net floor area", values: [["Basement", 96.4], ["Ground", 142.8], ["First", 138.2], ["Attic", 74.5]] },
];

export async function chartSvg({ note, values }) {
  const spec = vegaLite.compile({
    width: 420, height: 200,
    config: { ...vegaLiteConfig, locale: { number: { decimal: ",", thousands: ".", grouping: [3], currency: ["", " €"] } } },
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
  const browser = await puppeteer.launch(env.BROWSER);
  const blocks = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 800, height: 600, deviceScaleFactor: 2 });
    for (const chart of charts) {
      const svg = await chartSvg(chart);
      await page.setContent(`<body style="margin:0;background:#fff">${svg}</body>`);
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
    styles: docxStyles,
    sections: [{ properties: { page: docxPage }, children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Project figures")] }), ...blocks] }],
  });
  await writeFile("/workspace/Project-figures.docx", await Packer.toBuffer(doc));
  return { file: "/workspace/Project-figures.docx", charts: charts.length };
}
$f_1978280e$, 'UTF8'), 2706, '1978280e1ea7c236438382a22a9d48db4ad390d719eb685265c71e97995283fc', true),
  ('scripts/memo.js', convert_to($f_0d98e83a$import { writeFile } from "node:fs/promises";
import Decimal from "decimal.js";
import {
  AlignmentType, Document, Footer, Header, HeadingLevel, LevelFormat, Packer, PageNumber,
  Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import { colors, docxHeaderCell, docxPage, docxStyles, docxTableBorders, format, hex } from "house-style";

const COLUMNS = [1400, 5154, 2800];

export function cell(text, width, { header = false, right = false } = {}) {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    ...(header ? docxHeaderCell() : {}),
    children: [new Paragraph({
      alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: [new TextRun({ text, bold: header })],
    })],
  });
}

export default async function () {
  const rooms = [
    { storey: "Ground floor", name: "Living", area: 32.4 },
    { storey: "Ground floor", name: "Kitchen", area: 11.2 },
    { storey: "First floor", name: "Bedroom 1", area: 14.85 },
  ];
  const total = rooms.reduce((sum, room) => sum.plus(room.area), new Decimal(0)).toNumber();

  const table = new Table({
    width: { size: COLUMNS.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: COLUMNS,
    borders: docxTableBorders(),
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          cell("Storey", COLUMNS[0], { header: true }),
          cell("Room", COLUMNS[1], { header: true }),
          cell("Area m²", COLUMNS[2], { header: true, right: true }),
        ],
      }),
      ...rooms.map((room) => new TableRow({
        children: [
          cell(room.storey, COLUMNS[0]),
          cell(room.name, COLUMNS[1]),
          cell(format.number(room.area), COLUMNS[2], { right: true }),
        ],
      })),
      new TableRow({
        children: [
          cell("", COLUMNS[0]),
          cell("Total", COLUMNS[1], { header: true }),
          cell(format.number(total), COLUMNS[2], { header: true, right: true }),
        ],
      }),
    ],
  });

  const doc = new Document({
    creator: "Office",
    title: "File note",
    styles: docxStyles,
    numbering: {
      config: [{
        reference: "bullets",
        levels: [{ level: 0, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }],
      }],
    },
    sections: [{
      properties: { page: docxPage },
      headers: {
        default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: "Project 12 Sample Street", size: 16, color: hex(colors.muted) })] })] }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 16, color: hex(colors.muted) })],
          })],
        }),
      },
      children: [
        new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("File note")] }),
        new Paragraph({ style: "Meta", children: [new TextRun(`Project 12 Sample Street · ${format.date(new Date(2026, 10, 18))}`)] }),
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Areas")] }),
        new Paragraph({
          spacing: { after: 120 },
          children: [
            new TextRun("The usable floor area is "),
            new TextRun({ text: `${format.number(total)} m`, bold: true }),
            new TextRun({ text: "2", bold: true, superScript: true }),
            new TextRun("."),
          ],
        }),
        table,
        new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun("Next steps")] }),
        ...["Agree the window colour with the client", "Check the areas against the next issue"].map(
          (text) => new Paragraph({ numbering: { reference: "bullets", level: 0 }, children: [new TextRun(text)] }),
        ),
      ],
    }],
  });

  await writeFile("/workspace/File-note.docx", await Packer.toBuffer(doc));
  return { file: "/workspace/File-note.docx", rooms, total };
}
$f_0d98e83a$, 'UTF8'), 4111, '0d98e83aa956ec7f1321bbdb4233feb500b72b7ebd9848f7414b7f3a8c6b76fe', true),
  ('scripts/read.js', convert_to($f_d8f568ba$import { readFile } from "node:fs/promises";
import JSZip from "jszip";

export const paragraphsOf = (xml) =>
  xml
    .split("</w:p>")
    .map((p) => p.replace(/<w:tab\/>/g, "\t").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"))
    .filter((text) => text.trim());

export default async function () {
  const zip = await JSZip.loadAsync(await readFile("/workspace/File-note.docx"));
  const xml = await zip.file("word/document.xml").async("string");
  const paragraphs = paragraphsOf(xml);
  return {
    parts: Object.keys(zip.files).filter((name) => /^word\/(header|footer)\d*\.xml$/.test(name)),
    paragraphs: paragraphs.slice(0, 40),
    tables: (xml.match(/<w:tbl>/g) ?? []).length,
    placeholdersLeft: paragraphs.join("\n").match(/\{\{[A-Z_]+\}\}/g) ?? [],
  };
}
$f_d8f568ba$, 'UTF8'), 844, 'd8f568ba602fd9627e1fa21b10523bd7aee72d3b58eef027929ee70c245dc610', true),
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
  ('scripts/template.js', convert_to($f_fe79f94d$import { readFile, writeFile } from "node:fs/promises";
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
  await writeFile("/workspace/File-note.docx", await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
  return { replaced, left };
}
$f_fe79f94d$, 'UTF8'), 1386, 'fe79f94df4d4a7eb11b45d1743da728a0754c6419c45a681eb3dca0c896c6303', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'office-word';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-word'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- office-excel: 6 files, revision 255a6a1752d6945509ed384099eb3b43d96fe06fc5931f6f8ff25c40f695e024
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-excel',
  $s_48845c0b$Making, filling or reading Excel? Sheets that open and add up.$s_48845c0b$,
  $s_d5658d7f$# An Excel workbook

`exceljs` writes, reads and fills workbooks. Read `execute` first in this
conversation.

| Script | Does |
|---|---|
| [`scripts/area-schedule.js`](scripts/area-schedule.js) | an area schedule: columns, unit format, a `SUM` with its result, house style, filter, print setup |
| [`scripts/read.js`](scripts/read.js) | reads a workbook back as plain JSON rows; `cell` to import for any workbook the person sent |
| [`scripts/template.js`](scripts/template.js) | fills the rows a template leaves for input |
| [`scripts/sample-template.js`](scripts/sample-template.js) | writes `/workspace/Drawing-list-template.xlsx`; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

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
- `sheet.columns` sets header, key and width at once. After the rows are
  written, `styleSheet(sheet, { numeric: [3], total: true })` from
  `house-style` styles the head row, the number columns and the total row and
  freezes the head; give it an `autoFilter` over the data rows.
- Print setup: `paperSize: 9` is A4, `fitToWidth: 1` with `fitToHeight: 0`
  fits the columns on one page width.
- One sheet per storey or group when the person will read them separately, a
  total row per sheet. A sheet someone else fills in gets a line saying which
  cells to fill.
- In a merged range write only the top-left cell.
- Save with `new Uint8Array(await workbook.xlsx.writeBuffer())`.

## Reading a workbook

A row's `values` has holes for empty cells, `Date`s and formula objects, and a
run returns only plain JSON: map every cell through `cell` from `read.js`. A
formula cell of a workbook Excel saved carries Excel's last result in
`result`; one written by a program may carry none.

## The office's template

Pass the template in `documents`, load it, fill the cells, and save under a new
name. Its conventions win over everything above: read it first, find the rows
or cells it leaves for input, write only there, and leave its formulas, styles
and widths as they are. `exceljs` drops charts, pivot tables, text boxes and
form controls from a workbook it saves: if the template has them, say so
instead of returning a file that silently lost them.$s_d5658d7f$,
  $s_275132c2${"agents":"researcher","title":"Excel workbooks"}$s_275132c2$::jsonb,
  true, 'always', '255a6a1752d6945509ed384099eb3b43d96fe06fc5931f6f8ff25c40f695e024', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-excel');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_d7c2cd01$---
name: office-excel
description: Making, filling or reading Excel? Sheets that open and add up.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Excel workbooks
---

# An Excel workbook

`exceljs` writes, reads and fills workbooks. Read `execute` first in this
conversation.

| Script | Does |
|---|---|
| [`scripts/area-schedule.js`](scripts/area-schedule.js) | an area schedule: columns, unit format, a `SUM` with its result, house style, filter, print setup |
| [`scripts/read.js`](scripts/read.js) | reads a workbook back as plain JSON rows; `cell` to import for any workbook the person sent |
| [`scripts/template.js`](scripts/template.js) | fills the rows a template leaves for input |
| [`scripts/sample-template.js`](scripts/sample-template.js) | writes `/workspace/Drawing-list-template.xlsx`; `template.js` reads a template from `/workspace/in/`, so point it there to try it |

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
- `sheet.columns` sets header, key and width at once. After the rows are
  written, `styleSheet(sheet, { numeric: [3], total: true })` from
  `house-style` styles the head row, the number columns and the total row and
  freezes the head; give it an `autoFilter` over the data rows.
- Print setup: `paperSize: 9` is A4, `fitToWidth: 1` with `fitToHeight: 0`
  fits the columns on one page width.
- One sheet per storey or group when the person will read them separately, a
  total row per sheet. A sheet someone else fills in gets a line saying which
  cells to fill.
- In a merged range write only the top-left cell.
- Save with `new Uint8Array(await workbook.xlsx.writeBuffer())`.

## Reading a workbook

A row's `values` has holes for empty cells, `Date`s and formula objects, and a
run returns only plain JSON: map every cell through `cell` from `read.js`. A
formula cell of a workbook Excel saved carries Excel's last result in
`result`; one written by a program may carry none.

## The office's template

Pass the template in `documents`, load it, fill the cells, and save under a new
name. Its conventions win over everything above: read it first, find the rows
or cells it leaves for input, write only there, and leave its formulas, styles
and widths as they are. `exceljs` drops charts, pivot tables, text boxes and
form controls from a workbook it saves: if the template has them, say so
instead of returning a file that silently lost them.
$f_d7c2cd01$, 'UTF8'), 3603, 'd7c2cd01e72b14e1125cb9001fee6d2457d40d4821c4d915dd1591cbd822929a', true),
  ('scripts/area-schedule.js', convert_to($f_4fa09ad5$import { writeFile } from "node:fs/promises";
import Decimal from "decimal.js";
import ExcelJS from "exceljs";
import { styleSheet } from "house-style";

export default async function () {
  const rooms = [
    ["Ground floor", "Living", 32.4],
    ["Ground floor", "Kitchen", 11.2],
    ["First floor", "Bedroom 1", 14.85],
  ];
  const total = rooms.reduce((sum, row) => sum.plus(row[2]), new Decimal(0)).toNumber();

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Areas", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [
    { header: "Storey", key: "storey", width: 16 },
    { header: "Room", key: "room", width: 32 },
    { header: "Area", key: "area", width: 16, style: { numFmt: '#,##0.00 "m²"' } },
  ];
  sheet.addRows(rooms);

  const last = rooms.length + 1;
  sheet.addRow([null, "Total", { formula: `SUM(C2:C${last})`, result: total }]);
  styleSheet(sheet, { numeric: [3], numFmt: '#,##0.00 "m²"', total: true });
  sheet.autoFilter = { from: "A1", to: { row: last, column: 3 } };

  await writeFile("/workspace/Area-schedule.xlsx", new Uint8Array(await workbook.xlsx.writeBuffer()));
  return { file: "/workspace/Area-schedule.xlsx", rows: rooms.length, total };
}
$f_4fa09ad5$, 'UTF8'), 1303, '4fa09ad517930df8de4d1987420ebca3dc86218c7d54a6e15be235a0b0201b0c', true),
  ('scripts/read.js', convert_to($f_f776d7f2$import { readFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export const cell = (v) =>
  v instanceof Date ? v.toISOString().slice(0, 10)
    : v?.formula ? `=${v.formula}`
    : v?.richText ? v.richText.map((part) => part.text).join("")
    : v ?? null;

export default async function () {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await readFile("/workspace/Area-schedule.xlsx"));
  const sheet = workbook.getWorksheet("Areas");
  const rows = [];
  sheet.eachRow((row, number) => rows.push([number, ...Array.from(row.values.slice(1), cell)]));
  const sumCell = sheet.getCell(`C${sheet.rowCount}`);
  return {
    sheets: workbook.worksheets.map((s) => s.name),
    rows,
    numFmt: sheet.getCell("C2").numFmt,
    frozen: sheet.views[0]?.state,
    sum: { formula: sumCell.formula, cached: sumCell.result },
  };
}
$f_f776d7f2$, 'UTF8'), 865, 'f776d7f2b483ae4b363a262c629ba6b177a809e9ef4e05e04e3794925bae0a7e', true),
  ('scripts/sample-template.js', convert_to($f_53acd83c$import { writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

export default async function () {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Drawing list");
  ws.getCell("A1").value = "Drawing list";
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getRow(4).values = ["Number", "Content", "Revision", "Date"];
  ws.getRow(4).font = { bold: true };
  await writeFile("/workspace/Drawing-list-template.xlsx", new Uint8Array(await wb.xlsx.writeBuffer()));
  return { file: "/workspace/Drawing-list-template.xlsx" };
}
$f_53acd83c$, 'UTF8'), 563, '53acd83ccbfd8f60b3a7b02bdbc89b34493303d5316023d36b9b014d6de3171e', true),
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
WHERE "platform_skills"."name" = 'office-excel';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-excel'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- office-powerpoint: 4 files, revision 92e9cd4c8b6d34aa358de012390e1bf7f4cc62c9fac64ed386e44a72a75a2981
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-powerpoint',
  $s_84c5e193$Making a PowerPoint deck? Slides that open, one message each.$s_84c5e193$,
  $s_bca83b77$# A PowerPoint deck

`pptxgenjs` builds new decks. Read `execute` first in this conversation, and
`office-design` for the look: `houseDeck` from `house-style` sets the layout,
the masters, titles, footer and slide numbers, and returns fresh options for
every `add…` call.

| Script | Does |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | cover, decisions with a table, a section, a native chart with notes |
| [`scripts/read.js`](scripts/read.js) | reads every slide's text and chart count back, in slide order |

## The deck

- One message per slide, and the deck built toward what the meeting is for: a
  decision, the open points, the next dates. About two minutes of talk per
  slide.
- The title says what the slide shows, as a sentence without a full stop.
  `deck.slide(title)` puts it in the same place on every slide. Body text
  left-aligned, 14 pt or larger.
- Aptos (`fonts.office`): the person's PowerPoint draws the font you name, and
  an older Office substitutes it. When the person says their Office has no
  Aptos, take Arial.
- At most five bullets on a slide. Text that overflows its box gets cut or
  split onto a second slide; the type size stays.

## What breaks a .pptx

- Set `pptx.layout = "LAYOUT_16x9"` before adding slides (`houseDeck` does):
  the slide is 10 × 5.625 inches, every `x`, `y`, `w`, `h` is in inches, and a
  shape past the edge is written off the slide, not clamped. Keep 0.5 inch to
  every edge.
- Colours are six hex digits without `#` (`"4C6A92"`); a `#` or an alpha digit
  corrupts the file. `hex()` from `house-style` strips it.
- Build a fresh options object for every `add…` call: the library changes the
  objects you pass.
- Bullets are an array of `{ text, options: { bullet: true } }` in one
  `addText` (`deck.bullets`); a typed `•` makes a fake list.
- `addTable` takes rows of strings or `{ text, options }`; `colW` sets the
  column widths. Write numbers already formatted (412.000).
- Charts stay native: `addChart(pptx.ChartType.bar, [{ name, labels, values }], options)`
  makes a chart the office can edit. Set `valAxisMinVal: 0`, `chartColors`,
  `showLegend: false` for one series, and `showValue: true` with a
  `dataLabelFormatCode`. On a stacked chart `dataLabelPosition: "outEnd"`
  corrupts the file; take `"inEnd"` or `"ctr"`.
- One `new PptxGenJS()` per file. Speaker notes go in `slide.addNotes("…")`.
- Save with `await pptx.write({ outputType: "uint8array" })`.$s_bca83b77$,
  $s_74b6d0cf${"agents":"researcher","title":"PowerPoint decks"}$s_74b6d0cf$::jsonb,
  true, 'always', '92e9cd4c8b6d34aa358de012390e1bf7f4cc62c9fac64ed386e44a72a75a2981', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-powerpoint');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_c16085f4$---
name: office-powerpoint
description: Making a PowerPoint deck? Slides that open, one message each.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PowerPoint decks
---

# A PowerPoint deck

`pptxgenjs` builds new decks. Read `execute` first in this conversation, and
`office-design` for the look: `houseDeck` from `house-style` sets the layout,
the masters, titles, footer and slide numbers, and returns fresh options for
every `add…` call.

| Script | Does |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | cover, decisions with a table, a section, a native chart with notes |
| [`scripts/read.js`](scripts/read.js) | reads every slide's text and chart count back, in slide order |

## The deck

- One message per slide, and the deck built toward what the meeting is for: a
  decision, the open points, the next dates. About two minutes of talk per
  slide.
- The title says what the slide shows, as a sentence without a full stop.
  `deck.slide(title)` puts it in the same place on every slide. Body text
  left-aligned, 14 pt or larger.
- Aptos (`fonts.office`): the person's PowerPoint draws the font you name, and
  an older Office substitutes it. When the person says their Office has no
  Aptos, take Arial.
- At most five bullets on a slide. Text that overflows its box gets cut or
  split onto a second slide; the type size stays.

## What breaks a .pptx

- Set `pptx.layout = "LAYOUT_16x9"` before adding slides (`houseDeck` does):
  the slide is 10 × 5.625 inches, every `x`, `y`, `w`, `h` is in inches, and a
  shape past the edge is written off the slide, not clamped. Keep 0.5 inch to
  every edge.
- Colours are six hex digits without `#` (`"4C6A92"`); a `#` or an alpha digit
  corrupts the file. `hex()` from `house-style` strips it.
- Build a fresh options object for every `add…` call: the library changes the
  objects you pass.
- Bullets are an array of `{ text, options: { bullet: true } }` in one
  `addText` (`deck.bullets`); a typed `•` makes a fake list.
- `addTable` takes rows of strings or `{ text, options }`; `colW` sets the
  column widths. Write numbers already formatted (412.000).
- Charts stay native: `addChart(pptx.ChartType.bar, [{ name, labels, values }], options)`
  makes a chart the office can edit. Set `valAxisMinVal: 0`, `chartColors`,
  `showLegend: false` for one series, and `showValue: true` with a
  `dataLabelFormatCode`. On a stacked chart `dataLabelPosition: "outEnd"`
  corrupts the file; take `"inEnd"` or `"ctr"`.
- One `new PptxGenJS()` per file. Speaker notes go in `slide.addNotes("…")`.
- Save with `await pptx.write({ outputType: "uint8array" })`.
$f_c16085f4$, 'UTF8'), 2663, 'c16085f464a3a1293939ca0d263ba46f19243885f3ef92702797e80fb839e87e', true),
  ('scripts/deck.js', convert_to($f_a5958887$import { writeFile } from "node:fs/promises";
import PptxGenJS from "pptxgenjs";
import { houseDeck } from "house-style";

export default async function () {
  const pptx = new PptxGenJS();
  pptx.title = "Client meeting 4";
  const deck = houseDeck(pptx, { footer: "House 12 Sample Street · Client meeting 4" });

  deck.cover({
    title: "Client meeting 4",
    subtitle: "Costs, open decisions, next dates",
    meta: "House 12 Sample Street · 18.11.2026",
  });

  const decisions = deck.slide("We need three decisions today");
  decisions.addText(
    deck.bullets(["Window colour: anthracite or oak", "Accept the building services offer", "Confirm the submission on 05.12.2026"]),
    deck.text("left"),
  );
  decisions.addTable(
    deck.table(
      [["Cost group", "EUR"], ["Construction", "412.000"], ["Services", "138.500"], ["Total", "550.500"]],
      { numeric: [1], total: true },
    ),
    deck.tableOptions("right", { colW: [2.6, 1.6] }),
  );

  deck.section("Costs");

  const costs = deck.slide("The cost estimate is 9 % over budget");
  costs.addChart(
    pptx.ChartType.bar,
    [{ name: "Costs", labels: ["Budget", "Cost estimate", "Cost calculation"], values: [412000, 451000, 448500] }],
    deck.chart("wide", { barDir: "col", valAxisLabelFormatCode: "#,##0", showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0" }),
  );
  costs.addText("The extra cost comes mostly from building services (+ 31.000 EUR) and the facade (+ 8.000 EUR).", deck.text("aside", { fontSize: 14 }));
  costs.addNotes("Building services: heat pump instead of a gas boiler, at the client's request.");

  await writeFile("/workspace/Client-meeting.pptx", await pptx.write({ outputType: "uint8array" }));
  return { file: "/workspace/Client-meeting.pptx", slides: 4 };
}
$f_a5958887$, 'UTF8'), 1798, 'a59588874cb97e1f29cbc1a7e4299760a0b763537978bf5dfc1a0d71b7ed9031', true),
  ('scripts/read.js', convert_to($f_02037dd3$import { readFile } from "node:fs/promises";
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
  return { slides: result, placeholdersLeft: result.flatMap((slide) => slide.text.join("\n").match(/\{\{[A-Z_]+\}\}/g) ?? []) };
}
$f_02037dd3$, 'UTF8'), 982, '02037dd3ea2928fd478e1bf809e4c809e44f7b6ccbae38e16e3329a5ad87bd96', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'office-powerpoint';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-powerpoint'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- office-pdf: 16 files, revision afcd9c9c2bbf792650f6e58e87b496b1c50675d3befe40d6391fc3b1d64f95a4
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'office-pdf',
  $s_2f24ddbd$PDF, chart or diagram to make, fill or read? Working code here.$s_2f24ddbd$,
  $s_e96f41f3$# PDFs, charts and diagrams

Read `execute` first in this conversation. Pick the tool by what the person
wants, then read its reference before the first run: each holds the quirks
that make a run fail or a page come out wrong.

| The person wants | Tool | Read |
|---|---|---|
| A document: report, building description, schedule, minutes, anything with tables across pages, flowcharts, Gantt or sequence diagrams | Typst | [`references/typst.md`](references/typst.md) |
| A one-page table or list from data, or Typst failed twice | Forme | [`references/typst.md`](references/typst.md) |
| A designed layout (exposé, cover, free HTML and CSS), a Mermaid diagram, a PNG of HTML | the browser | [`references/browser.md`](references/browser.md) |
| A form filled, PDFs merged or split, text drawn onto a page, the text of a PDF read | `pdf-lib`, `unpdf` | [`references/pdf-lib.md`](references/pdf-lib.md) |
| A chart, as its own SVG or inside a PDF or Word file | Vega-Lite | [`references/charts.md`](references/charts.md) |

Typst needs no browser, so it is the default for anything that reads like a
document. A PDF of a Word or Excel file the run made is not made here: offer
the .docx or .xlsx.

| Script | Does |
|---|---|
| [`scripts/typst-report.js`](scripts/typst-report.js) | a building description with a table, a flowchart and a Gantt chart |
| [`scripts/forme-list.js`](scripts/forme-list.js) | a drawing list as a table, header and page numbers |
| [`scripts/html-report.js`](scripts/html-report.js) | an area schedule from HTML in the house CSS; `escape` to import |
| [`scripts/mermaid.js`](scripts/mermaid.js) | a Mermaid flowchart as SVG, PNG and in a .docx |
| [`scripts/screenshot.js`](scripts/screenshot.js) | a PNG of an HTML card holding that SVG |
| [`scripts/draw.js`](scripts/draw.js) | a page drawn with `pdf-lib`: table, wrapped note, page numbers; `safe` and `wrap` to import |
| [`scripts/read.js`](scripts/read.js) | the text of each page, with `unpdf` |
| [`scripts/form.js`](scripts/form.js) | lists a form's fields and fills them |
| [`scripts/sample-form.js`](scripts/sample-form.js) | writes `/workspace/Form.pdf` with fields; `form.js` reads a form from `/workspace/in/`, so point it there to try it |
| [`scripts/chart.js`](scripts/chart.js) | a bar chart as SVG; `toSvg` to import |

## Check it

Read every PDF you made back with `read.js` (page count, the text of each
page) and compare every heading and figure with the data the run had, before
you name the file in the answer. A chart drawn into a PDF is outlines: its
labels cannot be searched, so state its key figures in the text or a table as
well. A PNG you only see through its size and the run's `value`.$s_e96f41f3$,
  $s_f8feecdb${"agents":"researcher","title":"PDFs and charts"}$s_f8feecdb$::jsonb,
  true, 'always', 'afcd9c9c2bbf792650f6e58e87b496b1c50675d3befe40d6391fc3b1d64f95a4', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'office-pdf');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('NOTICE', convert_to($f_d544b1d2$The office skills (execute, office-design, office-word, office-excel,
office-powerpoint, office-pdf) and their scripts are our own text and code.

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
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_d544b1d2$, 'UTF8'), 1526, 'd544b1d2215e4d7872cd42072696ff01e4bf5d650484b000c0a492219b044d8a', true),
  ('SKILL.md', convert_to($f_b8c81474$---
name: office-pdf
description: PDF, chart or diagram to make, fill or read? Working code here.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PDFs and charts
---

# PDFs, charts and diagrams

Read `execute` first in this conversation. Pick the tool by what the person
wants, then read its reference before the first run: each holds the quirks
that make a run fail or a page come out wrong.

| The person wants | Tool | Read |
|---|---|---|
| A document: report, building description, schedule, minutes, anything with tables across pages, flowcharts, Gantt or sequence diagrams | Typst | [`references/typst.md`](references/typst.md) |
| A one-page table or list from data, or Typst failed twice | Forme | [`references/typst.md`](references/typst.md) |
| A designed layout (exposé, cover, free HTML and CSS), a Mermaid diagram, a PNG of HTML | the browser | [`references/browser.md`](references/browser.md) |
| A form filled, PDFs merged or split, text drawn onto a page, the text of a PDF read | `pdf-lib`, `unpdf` | [`references/pdf-lib.md`](references/pdf-lib.md) |
| A chart, as its own SVG or inside a PDF or Word file | Vega-Lite | [`references/charts.md`](references/charts.md) |

Typst needs no browser, so it is the default for anything that reads like a
document. A PDF of a Word or Excel file the run made is not made here: offer
the .docx or .xlsx.

| Script | Does |
|---|---|
| [`scripts/typst-report.js`](scripts/typst-report.js) | a building description with a table, a flowchart and a Gantt chart |
| [`scripts/forme-list.js`](scripts/forme-list.js) | a drawing list as a table, header and page numbers |
| [`scripts/html-report.js`](scripts/html-report.js) | an area schedule from HTML in the house CSS; `escape` to import |
| [`scripts/mermaid.js`](scripts/mermaid.js) | a Mermaid flowchart as SVG, PNG and in a .docx |
| [`scripts/screenshot.js`](scripts/screenshot.js) | a PNG of an HTML card holding that SVG |
| [`scripts/draw.js`](scripts/draw.js) | a page drawn with `pdf-lib`: table, wrapped note, page numbers; `safe` and `wrap` to import |
| [`scripts/read.js`](scripts/read.js) | the text of each page, with `unpdf` |
| [`scripts/form.js`](scripts/form.js) | lists a form's fields and fills them |
| [`scripts/sample-form.js`](scripts/sample-form.js) | writes `/workspace/Form.pdf` with fields; `form.js` reads a form from `/workspace/in/`, so point it there to try it |
| [`scripts/chart.js`](scripts/chart.js) | a bar chart as SVG; `toSvg` to import |

## Check it

Read every PDF you made back with `read.js` (page count, the text of each
page) and compare every heading and figure with the data the run had, before
you name the file in the answer. A chart drawn into a PDF is outlines: its
labels cannot be searched, so state its key figures in the text or a table as
well. A PNG you only see through its size and the run's `value`.
$f_b8c81474$, 'UTF8'), 2906, 'b8c81474f69fc86f9825bdac782a6b3ad90cd6af9bb8087bd86abb210e67b143', true),
  ('references/browser.md', convert_to($f_082c2f5f$# The browser: HTML to PDF, Mermaid, screenshots

## When there is none

If `puppeteer.launch` fails with "no browser", this deployment has none and a
retry gets the same answer. Keep the format the person asked for: a PDF with
Typst in the same look; a diagram drawn with Typst's `fletcher` or `timeliney`,
or as an SVG chart; a Word file with that SVG beside it. A PNG of HTML needs
the browser: offer the SVG or PDF instead and say so in one sentence, without
naming the engine. On "busy", run once more first.

## The rules

- `import puppeteer from "@cloudflare/puppeteer"` and
  `const browser = await puppeteer.launch(env.BROWSER)`: ordinary Puppeteer.
  Close it in `finally`. A run may launch 2 browsers and open 10 pages.
- The page has no network. `page.goto` to an address is refused, and so is
  every request the page makes, except `data:` and `blob:` URLs. Put the HTML
  in with `page.setContent(html)`; read a file from `/workspace/` and pass its
  text, or embed it as a `data:` URL (an image, an SVG).
- Fonts: "Hanken Grotesk" (the house face, 400 to 600 with italics),
  "Source Sans 3" (also `sans-serif`) and "Source Code Pro" (also
  `monospace`). No other web font loads.
- Downloads, file uploads, request interception and new windows are blocked.
- `page.pdf()` and `page.screenshot()` return bytes; write them with
  `writeFile`. A run's PDFs and screenshots together stay under 50 MB.

## A designed PDF

`htmlPage({ title, lang, body })` from `house-style` wraps your body in the
house CSS: A4 with margins through `@page`, type, tables (`class="n"`
right-aligns a number cell), and the blocks `meta`, `lead`, `figures`, `band`,
`finding` and `cover`. `pdfOptions(footer)` gives `page.pdf` the footer with
page numbers. Add your own `<style>` in the body for anything else, in the
same colours (`colors`). Escape every text from data before it goes into the
HTML (`escape` in `html-report.js`).

## Mermaid

`await page.addScriptTag({ url: "http://assets.local/mermaid.min.js" })` is the
one script the page may load. Render with `htmlLabels: false` (and
`flowchart: { htmlLabels: false }`), so the SVG shows its labels in Word, in an
`<img>` and in other viewers. For a PNG, put the SVG into the page and
screenshot the `svg` element; Word takes the PNG (`ImageRun`, `type: "png"`)
at the aspect ratio `boundingBox()` measured.

## Screenshots

`deviceScaleFactor: 2` gives a sharp PNG. Screenshot an element, not the
page, to get its size exactly.
$f_082c2f5f$, 'UTF8'), 2480, '082c2f5fe6924749db120b876c27199c7f7549e8cc06f113595b55e5a8454e3c', true),
  ('references/charts.md', convert_to($f_1d44650c$# Charts with Vega-Lite

Write a Vega-Lite spec and pass it to `toSvg` from `chart.js`. The sandbox
forbids `eval`, so a view always takes `vega-interpreter`:
`vega.parse(spec, null, { ast: true })` and
`new vega.View(runtime, { expr: expressionInterpreter, renderer: "none" })`.
`toSvg` does both.

- The look comes from `config: { ...vegaLiteConfig }` (`house-style`):
  Hanken Grotesk, ink bars, quiet axes, the ink series for up to three series.
- The number format on the axes comes from `config.locale`, as in `chart.js`,
  with `axis: { format: ",.0f" }`.
- Bars start at zero; one colour unless a second one means something; the
  axis title names the unit.
- Where the chart goes: as its own SVG file; in a Typst PDF through `files`
  (`typst.md`); in a Word file as a PNG the browser draws (`office-word`); in a
  deck as a native chart instead (`office-powerpoint`).
$f_1d44650c$, 'UTF8'), 878, '1d44650c6881df5e42d837349389a75f47c2a012461f9d9d9f7f446ffb71e111', true),
  ('references/pdf-lib.md', convert_to($f_71b0e94a$# Drawing, filling and reading with pdf-lib and unpdf

## Drawing a page

- Lengths are points: A4 is `[595.28, 841.89]`, 1 cm = 28.35. `y` counts from
  the bottom of the page.
- The standard fonts (`StandardFonts.Helvetica`, `HelveticaBold`) know only
  WinAnsi characters. Accented letters, ß, €, ², ³, °, Ø, „ “ and – work;
  ≤ ≥ − ≈ Δ ⌀ and the narrow space throw "WinAnsi cannot encode". Map them
  first with `safe` from `draw.js`. No other font can be embedded here.
- `drawText` does not wrap: break lines with `wrap` from `draw.js`
  (`widthOfTextAtSize`), and start a new page when `y` reaches the bottom
  margin.
- Draw page numbers after all pages exist, so "of N" is right.
- Save with `await pdf.save()`. `PDFDocument.load(bytes)` opens an existing
  PDF; `copyPages` merges and splits.

## A form

Fill a form with fillable fields through `pdf-lib`'s form API. List the fields
first (`form.js` returns name and type) and match each to what the person told
you. A field you cannot fill from what you know stays empty and is named in the
answer. Values go through the same WinAnsi limit. A form without fields cannot
be filled reliably here: say so.

## Reading

`extractText(await getDocumentProxy(bytes), { mergePages: false })` from
`unpdf` gives the text per page, for a PDF you made or one the person sent
(named in `documents`, at `/workspace/in/`). A scanned PDF has no text layer
and comes back empty: say so.
$f_71b0e94a$, 'UTF8'), 1457, '71b0e94abc01e7a7f6da7d473200665b22535fab7e194d312bcb04103b8c4a66', true),
  ('references/typst.md', convert_to($f_b79ab4b5$# Typst and Forme

## Typst

`import { compile } from "typst"`, then
`await compile(markup, { files, inputs })` returns the PDF as a `Uint8Array`
to write to `/workspace/<Name>.pdf`. `files` maps a name the markup uses
(`"chart.svg"`, `"logo.png"`) to a string or bytes. A run takes a few seconds.

- Start every document with `typstPreamble` from `house-style`: A4, margins,
  header and footer, type, headings, tables, and the `house` colours and
  helpers. Header, footer and language go in through
  `typstInputs({ header, footer, lang })`; merge your own inputs into the same
  object.
- The fonts are Hanken Grotesk (the house face: Regular, Medium, Semibold,
  each with italic), Source Sans 3 and, for code, Source Code Pro. These are
  all there is.
- Page numbers belong in the footer, as `counter(page).display()` and
  `counter(page).final().first()` inside `context`; the preamble does it.
- `table.header(...)` repeats on every page. Right-align numbers and format
  them in JavaScript (`format.number`).
- `#pagebreak()` before a part that must start on a new page;
  `#block(breakable: false)[…]` keeps a diagram with its heading.
- These packages exist, at exactly these versions, and any other import fails:
  `@preview/fletcher:0.5.8` (flowcharts), `@preview/timeliney:0.4.0` (Gantt),
  `@preview/chronos:0.3.0` (sequence), `@preview/cetz:0.4.2` (drawing).
- Text from the person or a document goes in as data, not markup:
  `compile(markup, { inputs: { ...typstInputs({ … }), note: text } })` and
  `#sys.inputs.note` in the markup. Pasted into the markup, a `#`, `*`, `_`,
  `$`, `<` or `@` in it changes the document.
- A compile error comes back on stderr with `main.typ:line:column`: fix that
  line and run again.
- A chart: make the SVG with `toSvg` from `chart.js`, pass it as
  `files: { "costs.svg": svg }` and place it with
  `#image("costs.svg", width: 80%)`.
- A sequence diagram:
  `#import "@preview/chronos:0.3.0"` and
  `#chronos.diagram({ import chronos: *; _par("A", display-name: "Architect"); _par("B", display-name: "Authority"); _seq("A", "B", comment: "Submission") })`.

## Forme

Components built with `h(Component, props, ...children)`; there is no JSX.
`await renderDocument(tree)` returns the PDF bytes. `Fixed` with
`position: "header"` or `"footer"` repeats on every page, and
`{{pageNumber}}` and `{{totalPages}}` in its text are filled in. An SVG (a
Vega-Lite chart) goes in as `h(Svg, { width, height, content: svg })`.
$f_b79ab4b5$, 'UTF8'), 2477, 'b79ab4b5c375a953e17203008c1f849e7d83d1a610569d6634db79c6991e79b3', true),
  ('scripts/chart.js', convert_to($f_a68e2e54$import { writeFile } from "node:fs/promises";
import * as vega from "vega";
import * as vegaLite from "vega-lite";
import { expressionInterpreter } from "vega-interpreter";
import { vegaLiteConfig } from "house-style";

export async function toSvg(vegaLiteSpec) {
  const spec = vegaLite.compile(vegaLiteSpec).spec;
  const view = new vega.View(vega.parse(spec, null, { ast: true }), { expr: expressionInterpreter, renderer: "none" });
  const svg = await view.toSVG();
  await view.finalize();
  return svg;
}

export default async function () {
  const values = [
    { stage: "Cost estimate", eur: 412000 },
    { stage: "Cost calculation", eur: 451000 },
    { stage: "Tender", eur: 448500 },
  ];
  const svg = await toSvg({
    width: 420,
    height: 240,
    config: { ...vegaLiteConfig, locale: { number: { decimal: ",", thousands: ".", grouping: [3], currency: ["", " €"] } } },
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
$f_a68e2e54$, 'UTF8'), 1288, 'a68e2e54ca8307c92364de3dedda982f5e9ec210bc7c35ec58eb0713bbce5ae5', true),
  ('scripts/draw.js', convert_to($f_c0825335$import { writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const A4 = [595.28, 841.89];
const MARGIN = 56.7;

const WIN_ANSI = { "≤": "<=", "≥": ">=", "−": "-", "≈": "~", "Δ": "Delta ", "⌀": "Ø", "∅": "Ø", " ": " " };
export const safe = (text) => [...String(text)].map((ch) => WIN_ANSI[ch] ?? ch).join("");

export function wrap(text, font, size, width) {
  const lines = [];
  let current = "";
  for (const word of safe(text).split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(next, size) > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  return current ? [...lines, current] : lines;
}

export default async function () {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Drawing list");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(A4);
  let y = A4[1] - MARGIN;

  const line = (text, { font = regular, size = 10, x = MARGIN, right = false } = {}) => {
    const shown = safe(text);
    const at = right ? x - font.widthOfTextAtSize(shown, size) : x;
    page.drawText(shown, { x: at, y, size, font, color: rgb(0, 0, 0) });
  };

  line("Drawing list", { font: bold, size: 16 });
  y -= 28;
  const rows = [["A-101", "Ground floor plan", "C", "12.11.2026"], ["A-102", "First floor plan", "B", "03.11.2026"]];
  for (const [index, row] of [["Number", "Content", "Revision", "Date"], ...rows].entries()) {
    if (y < MARGIN + 40) {
      page = pdf.addPage(A4);
      y = A4[1] - MARGIN;
    }
    const font = index === 0 ? bold : regular;
    line(row[0], { font });
    line(row[1], { font, x: MARGIN + 70 });
    line(row[2], { font, x: MARGIN + 300 });
    line(row[3], { font, x: A4[0] - MARGIN, right: true });
    y -= 16;
  }
  y -= 8;
  const note = "Sill height ≥ 1,00 m at every first-floor window; the flat measures 58,45 m². Agree any deviation with the client and work it into the next issue.";
  for (const text of wrap(note, regular, 9, A4[0] - 2 * MARGIN)) {
    line(text, { size: 9 });
    y -= 12;
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(label, { x: A4[0] - MARGIN - regular.widthOfTextAtSize(label, 8), y: 28, size: 8, font: regular });
  });

  await writeFile("/workspace/Drawing-list.pdf", await pdf.save());
  return { file: "/workspace/Drawing-list.pdf", pages: pages.length };
}
$f_c0825335$, 'UTF8'), 2610, 'c0825335117e15af71165d9cd800032c5ba78f520fd50dd6ba2772e870da06e8', true),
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
  ('scripts/forme-list.js', convert_to($f_73de0b24$import { writeFile } from "node:fs/promises";
import { Document, Page, Text, Table, Row, Cell, Fixed, h, renderDocument } from "forme";

const cell = (text, style) => h(Cell, { style: { padding: 4, ...style } }, h(Text, null, text));

export default async function () {
  const rows = [["A-101", "Ground floor plan", "C"], ["A-102", "First floor plan", "B"]];
  const doc = h(Document, null,
    h(Page, { size: "A4", margin: 48 },
      h(Fixed, { position: "header" }, h(Text, { style: { fontSize: 8, color: "#555" } }, "Office – House Linden Lane")),
      h(Fixed, { position: "footer" }, h(Text, { style: { fontSize: 8, textAlign: "right" } }, "Page {{pageNumber}} of {{totalPages}}")),
      h(Text, { style: { fontSize: 18, fontWeight: "bold", marginBottom: 8 } }, "Drawing list"),
      h(Table, { columns: [{ width: { fraction: 0.2 } }, { width: { fraction: 0.65 } }, { width: { fraction: 0.15 } }] },
        h(Row, { header: true, style: { backgroundColor: "#e6e6e6" } }, cell("Number"), cell("Content"), cell("Revision")),
        ...rows.map((row) => h(Row, null, ...row.map((value) => cell(value)))))));
  await writeFile("/workspace/Drawing-list-table.pdf", await renderDocument(doc));
  return { file: "/workspace/Drawing-list-table.pdf" };
}
$f_73de0b24$, 'UTF8'), 1261, '73de0b24f770f701a12708839907e64ac1b01b25bf977ae3248599602718e4db', true),
  ('scripts/html-report.js', convert_to($f_7fa0f333$import puppeteer from "@cloudflare/puppeteer";
import { writeFile } from "node:fs/promises";
import { format, htmlPage, pdfOptions } from "house-style";

const rooms = [
  { room: "Living/dining", storey: "Ground floor", area: 38.4 },
  { room: "Kitchen", storey: "Ground floor", area: 11.2 },
  { room: "Bedroom 1", storey: "First floor", area: 14.6 },
  { room: "Bathroom", storey: "First floor", area: 7.9 },
];

export const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export default async function () {
  const total = rooms.reduce((sum, r) => sum + r.area * 100, 0) / 100;
  const html = htmlPage({
    title: "Area schedule",
    lang: "en",
    body: `
    <h1>Area schedule</h1>
    <div class="meta">House 4 Sample Way · Issue ${format.date(new Date())}</div>
    <div class="figures">
      <div><b>${format.area(total)}</b><span>Usable floor area</span></div>
      <div><b>${rooms.length}</b><span>Rooms</span></div>
    </div>
    <table>
      <thead><tr><th>Room</th><th>Storey</th><th class="n">Area m²</th></tr></thead>
      <tbody>${rooms.map((r) => `<tr><td>${escape(r.room)}</td><td>${escape(r.storey)}</td><td class="n">${format.number(r.area)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total</td><td></td><td class="n">${format.number(total)}</td></tr></tfoot>
    </table>
    <div class="finding"><strong>Check</strong> The bathroom is smaller than the brief asks for (8,50 m²).</div>`,
  });

  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf(pdfOptions("House 4 Sample Way · Area schedule"));
    await writeFile("/workspace/Area-schedule.pdf", pdf);
    return { file: "/workspace/Area-schedule.pdf", total, bytes: pdf.length };
  } finally {
    await browser.close();
  }
}
$f_7fa0f333$, 'UTF8'), 1940, '7fa0f33348c4e8bfa974f888638e9c5ee66afd89ab2e2b80f167ae0f282891d2', true),
  ('scripts/mermaid.js', convert_to($f_b1c77a2b$import puppeteer from "@cloudflare/puppeteer";
import docx from "docx";
import { writeFile } from "node:fs/promises";

const diagram = `flowchart LR
  D[Design] --> S[Submission]
  S --> R{Review}
  R -- defects --> D
  R -- ok --> P[Permit]`;

export default async function () {
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 2 });
    await page.setContent('<body style="margin:0"></body>');
    await page.addScriptTag({ url: "http://assets.local/mermaid.min.js" });
    const svg = await page.evaluate(async (source) => {
      mermaid.initialize({
        startOnLoad: false,
        theme: "neutral",
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        themeVariables: { fontFamily: '"Hanken Grotesk", sans-serif' },
      });
      return (await mermaid.render("flow", source)).svg;
    }, diagram);
    await page.setContent(`<body style="margin:0; background:#fff">${svg}</body>`);
    const element = await page.$("svg");
    const box = await element.boundingBox();
    const png = await element.screenshot({ type: "png" });
    await writeFile("/workspace/Flow.svg", svg);
    await writeFile("/workspace/Flow.png", png);

    const width = 450;
    const height = Math.round((width * box.height) / box.width);
    const doc = new docx.Document({
      sections: [{
        children: [
          new docx.Paragraph({ text: "Submission process", heading: docx.HeadingLevel.HEADING_1 }),
          new docx.Paragraph({ children: [new docx.ImageRun({ type: "png", data: png, transformation: { width, height } })] }),
        ],
      }],
    });
    await writeFile("/workspace/Flow.docx", new Uint8Array(await docx.Packer.toArrayBuffer(doc)));
    return { files: ["/workspace/Flow.svg", "/workspace/Flow.png", "/workspace/Flow.docx"], size: { width: box.width, height: box.height } };
  } finally {
    await browser.close();
  }
}
$f_b1c77a2b$, 'UTF8'), 2000, 'b1c77a2bcfbc21210eee7a3563446b4893806a41c3ae94da133421873198f0b8', true),
  ('scripts/read.js', convert_to($f_949207d5$import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";

export default async function () {
  const pdf = await getDocumentProxy(new Uint8Array(await readFile("/workspace/Drawing-list.pdf")));
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  return { totalPages, pages: text.map((page, i) => ({ page: i + 1, chars: page.length, start: page.slice(0, 400) })) };
}
$f_949207d5$, 'UTF8'), 438, '949207d55364f83227eec70399fcb46b3ac28085ec4e601e4ea9f88040538545', true),
  ('scripts/sample-form.js', convert_to($f_565b2c78$import { writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";

export default async function () {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595.28, 841.89]);
  const form = pdf.getForm();
  page.drawText("Project", { x: 56, y: 760, size: 10, font });
  form.createTextField("project").addToPage(page, { x: 160, y: 752, width: 360, height: 20 });
  page.drawText("Date", { x: 56, y: 720, size: 10, font });
  form.createTextField("date").addToPage(page, { x: 160, y: 712, width: 120, height: 20 });
  page.drawText("Site manager appointed", { x: 56, y: 680, size: 10, font });
  form.createCheckBox("site_manager").addToPage(page, { x: 200, y: 676, width: 14, height: 14 });
  await writeFile("/workspace/Form.pdf", await pdf.save());
  return { file: "/workspace/Form.pdf" };
}
$f_565b2c78$, 'UTF8'), 905, '565b2c780ee0eb0181369449f2d88ea53323b4fd5d02c96e155056d908016237', true),
  ('scripts/screenshot.js', convert_to($f_d1baa648$import puppeteer from "@cloudflare/puppeteer";
import { readFile, writeFile } from "node:fs/promises";

export default async function () {
  const diagram = encodeURIComponent(await readFile("/workspace/Flow.svg", "utf8"));
  const html = `<body style="margin:0; font-family: 'Hanken Grotesk'; background:#ffffff">
    <div id="card" style="width:900px; padding:32px; background:#fff">
      <h2 style="margin:0 0 16px; font-weight:600">Project status, week 47</h2>
      <img src="data:image/svg+xml,${diagram}" style="width:100%">
    </div></body>`;
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 964, height: 600, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "load" });
    const png = await (await page.$("#card")).screenshot({ type: "png" });
    await writeFile("/workspace/Project-status.png", png);
    return { file: "/workspace/Project-status.png", bytes: png.length };
  } finally {
    await browser.close();
  }
}
$f_d1baa648$, 'UTF8'), 1047, 'd1baa6488ee438912ab4a69deeaf044bfdcd2cb7b2c1a0e1d8070b7b6e07cf00', true),
  ('scripts/typst-report.js', convert_to($f_5d38772e$import { writeFile } from "node:fs/promises";
import { compile } from "typst";
import { format, typstInputs, typstPreamble } from "house-style";

const rooms = [["Ground floor", "Living", 32.4], ["Ground floor", "Kitchen", 11.2], ["First floor", "Bedroom 1", 14.8]];

export default async function () {
  const rows = rooms.map(([floor, room, area]) => `[${floor}], [${room}], [${format.number(area)}],`).join("\n");
  const total = format.number(rooms.reduce((sum, [, , area]) => sum + area, 0));
  const markup = typstPreamble + String.raw`
#import "@preview/fletcher:0.5.8": diagram, node, edge
#import "@preview/timeliney:0.4.0"
#set heading(numbering: "1.")

#house-title([Building description], subtitle: [House Linden Lane], meta: [Issue 18.11.2026])

= Areas
#table(columns: (auto, 1fr, auto), align: (left, left, right),
  table.header[Storey][Room][Area m²],
  ${rows}
  table.hline(stroke: 0.75pt + house.ink), [], [*Total*], [*${total}*])

= Process
#diagram(node-stroke: 0.6pt + house.ink, spacing: 14mm,
  node((0,0), [Design]), edge("-|>"),
  node((1,0), [Submission]), edge("-|>"),
  node((2,0), [Permit], fill: house.band))

= Schedule
#timeliney.timeline(show-grid: true, {
  import timeliney: *
  headerline(group(([2027], 6)))
  headerline(group(..range(6).map(n => "M" + str(n + 1))))
  taskgroup(title: [Design], {
    task("Concept design", (0, 2), style: (stroke: 6pt + house.ink))
    task("Permit drawings", (1.5, 4), style: (stroke: 6pt + house.muted))
  })
  milestone(at: 4, style: (stroke: (paint: house.markup, dash: "dashed")), align(center, text(fill: house.markup)[Submission]))
})
`;
  const pdf = await compile(markup, { inputs: typstInputs({ header: "House Linden Lane · Building description", footer: "Issue 18.11.2026", lang: "en" }) });
  await writeFile("/workspace/Building-description.pdf", pdf);
  return { file: "/workspace/Building-description.pdf", bytes: pdf.byteLength };
}
$f_5d38772e$, 'UTF8'), 1925, '5d38772e7e90bdf329067fd546a8e24cd5724693fcfd022f14c8c259a1508e3f', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'office-pdf';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'office-pdf'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
-- ifc-spatial-reasoning: 3 files, revision 85da21cf1d658e7147792fdb83b0fc97379ce938de83a0d26acca736834117a3
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'ifc-spatial-reasoning',
  $s_b762e645$A figure from the building model? Measure it, and name it right.$s_b762e645$,
  $s_d6bb7a48$# Measure on the model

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

"How high is the basement" names one room and means seventeen. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. On a test model, one survey of `clearHeight` over the basement
rooms returned sixteen at 2.700 m and one stair corridor at 0.250 m. Measuring
one room and generalising reports 2.70 m, correctly measured, and the room that
matters is missing.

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
  `fail` is a finding and needs a clause behind it.$s_d6bb7a48$,
  $s_1399a8e1${"agents":"researcher","cards":"ifc_viewer,ifc_element,ifc_schedule,ifc_compliance,ifc_diff","title":"Measuring the model"}$s_1399a8e1$::jsonb,
  true, 'always', '85da21cf1d658e7147792fdb83b0fc97379ce938de83a0d26acca736834117a3', 'migration'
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
  ('SKILL.md', convert_to($f_368c6e3a$---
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

"How high is the basement" names one room and means seventeen. `survey`
measures one measure on all elements of a selection (`storey`, `ifc_type`,
`name_contains`, `kind`) and returns each element's name, storey and answer,
plus the range. On a test model, one survey of `clearHeight` over the basement
rooms returned sixteen at 2.700 m and one stair corridor at 0.250 m. Measuring
one room and generalising reports 2.70 m, correctly measured, and the room that
matters is missing.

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
$f_368c6e3a$, 'UTF8'), 6551, '368c6e3aba2bf61d4b58c80227b744cd7e70bf254c0fba93af82b5898276aa50', true),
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
  ('references/pitfalls.md', convert_to($f_9d1b1443$# Numbers that mean something else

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
  straight up, furniture excluded, everything else counted. A narrow beam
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
$f_9d1b1443$, 'UTF8'), 3560, '9d1b1443a59a14dd4acffa398b9a337c74d867c237ee968b7e5652785e8f9d3e', true)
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
-- excalidraw-sketch: 2 files, revision 1d09f939bcae993e7feb86ad97a045a3daa2653c6422083edabe2fc1c6e85cd7
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'excalidraw-sketch',
  $s_c1bf4a12$Sketching rooms, a site or a timeline? A sketch they can rework.$s_c1bf4a12$,
  $s_8fda4ca1$# A sketch the reader can rework

An ```` ```excalidraw ```` fence in the answer is drawn in the chat as a
hand-drawn sketch, and the person can open it in Excalidraw, change it and file
it into the project. Draw one when the person asks for a sketch or for
Excalidraw, or when the picture is spatial or free-form: rooms arranged by how
they connect, a site with its street and access, the idea of a section, the
layout of a document, a timeline, a mind map, two options side by side, notes
pointing at parts of a shape. A flow that forks, a hand-over sequence or an
outline stays a mermaid fence: its layout is computed, a sketch's is yours.

One sketch per answer, with a sentence before it saying what it shows. Labels
are in the language of the person's message.

## A sketch claims no dimension

The app labels every sketch "not to scale" wherever it is shown and filed. So
labels carry no lengths, areas, heights, distances or angles, and no shape is
sized to mean a size. A measured value comes from the model or a document, in
prose or a table with its citation. A label such as "Living 30 m²" is counted
on the trace as a sketch claiming a measurement.

## The format

The fence holds JSON: `{"title": "…", "elements": [ … ]}`. The title names the
filed file. Elements are Excalidraw's element skeleton; the browser measures
text, sizes labelled shapes and binds arrows, so write only this:

| type | write | optional |
|---|---|---|
| `rectangle`, `ellipse`, `diamond` | `id`, `x`, `y`, `label: {"text"}` | `width`, `height`, `backgroundColor`, `fillStyle`, `strokeStyle`, `roundness: {"type": 3}` |
| `text` | `x`, `y`, `text` (`\n` for a second line) | `fontSize` |
| `arrow` | `x`, `y`, `points`, `start: {"id"}`, `end: {"id"}` | `label: {"text"}`, `endArrowhead`, `startArrowhead` (`null` for none) |
| `line` | `x`, `y`, `points` (`[[0,0],[dx,dy],…]`, offsets from `x`, `y`) | `strokeStyle`, `roughness` (0 to 2) |
| `frame` | `children` (ids), `name` | |

Every other field is dropped. A sketch holding an `image`, `embeddable`,
`iframe` or `freedraw` element is refused and the reader gets no picture. At
most 150 elements and 32 KB; every `id` unique; every `start`, `end` and
`children` id one the scene holds.

## Drawing it well

- Lay it on a grid of 40. Labelled shapes at least 160 × 80, gaps of 60 to
  100 between them, the whole scene inside about 1000 × 700, so it reads at
  the chat's width without zooming.
- Label the shape itself. Free `text` is for a title above the scene
  (`fontSize` 24) and for notes beside it (16). Labels of three words at most;
  a sentence goes in the answer.
- An arrow starts on the edge of the shape it leaves (`x`, `y` there) and its
  `points` `[[0,0],[dx,dy]]` reach the edge of the shape it ends at, both ends
  bound by `id`. A callout is a `text` and an arrow bound only at its `end`.
- Colour carries meaning or nothing: one pastel `backgroundColor` per group
  (`#a5d8ff`, `#b2f2bb`, `#ffd8a8`, `#d0bfff`, `#fff3bf`), `fillStyle`
  `hachure` for the hand-drawn fill, `solid` for a calm one. Dashed
  (`strokeStyle: "dashed"`) for what is proposed or uncertain.
- Order is z-order: zones and frames first, then shapes, then arrows, then
  notes.

For rooms by adjacency, a site sketch, a section idea, a document wireframe, a
timeline or a comparison board, read
[`references/shapes.md`](references/shapes.md) first.

## Example

```excalidraw
{"title": "Flat, zones", "elements": [
 {"type": "text", "x": 0, "y": -60, "text": "Zones of the flat", "fontSize": 24},
 {"type": "ellipse", "id": "living", "x": 0, "y": 0, "width": 200, "height": 110, "backgroundColor": "#b2f2bb", "fillStyle": "hachure", "label": {"text": "Living"}},
 {"type": "ellipse", "id": "kitchen", "x": 300, "y": 0, "width": 180, "height": 100, "backgroundColor": "#b2f2bb", "fillStyle": "hachure", "label": {"text": "Kitchen / dining"}},
 {"type": "ellipse", "id": "sleeping", "x": 0, "y": 220, "width": 180, "height": 100, "backgroundColor": "#a5d8ff", "fillStyle": "hachure", "label": {"text": "Sleeping"}},
 {"type": "arrow", "x": 200, "y": 55, "points": [[0, 0], [100, 0]], "start": {"id": "living"}, "end": {"id": "kitchen"}, "startArrowhead": null, "endArrowhead": null, "label": {"text": "open"}},
 {"type": "arrow", "x": 90, "y": 110, "points": [[0, 0], [0, 110]], "start": {"id": "living"}, "end": {"id": "sleeping"}, "strokeStyle": "dashed", "startArrowhead": null, "endArrowhead": null},
 {"type": "text", "x": 520, "y": 30, "text": "Morning sun\nat the table", "fontSize": 16}
]}
```$s_8fda4ca1$,
  $s_132ebeed${"agents":"researcher","title":"Sketches"}$s_132ebeed$::jsonb,
  true, 'always', '1d09f939bcae993e7feb86ad97a045a3daa2653c6422083edabe2fc1c6e85cd7', 'migration'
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
WHERE "skill_id" = (SELECT "id" FROM "platform_skills" WHERE "name" = 'excalidraw-sketch');
--> statement-breakpoint
INSERT INTO "platform_skill_files" ("skill_id", "path", "content", "size", "sha256", "is_text")
SELECT "platform_skills"."id", "file"."path", "file"."content", "file"."size", "file"."sha256", "file"."is_text"
FROM "platform_skills"
CROSS JOIN (VALUES
  ('SKILL.md', convert_to($f_55aadce2$---
name: excalidraw-sketch
description: Sketching rooms, a site or a timeline? A sketch they can rework.
metadata:
  agents: researcher
  title: Sketches
---

# A sketch the reader can rework

An ```` ```excalidraw ```` fence in the answer is drawn in the chat as a
hand-drawn sketch, and the person can open it in Excalidraw, change it and file
it into the project. Draw one when the person asks for a sketch or for
Excalidraw, or when the picture is spatial or free-form: rooms arranged by how
they connect, a site with its street and access, the idea of a section, the
layout of a document, a timeline, a mind map, two options side by side, notes
pointing at parts of a shape. A flow that forks, a hand-over sequence or an
outline stays a mermaid fence: its layout is computed, a sketch's is yours.

One sketch per answer, with a sentence before it saying what it shows. Labels
are in the language of the person's message.

## A sketch claims no dimension

The app labels every sketch "not to scale" wherever it is shown and filed. So
labels carry no lengths, areas, heights, distances or angles, and no shape is
sized to mean a size. A measured value comes from the model or a document, in
prose or a table with its citation. A label such as "Living 30 m²" is counted
on the trace as a sketch claiming a measurement.

## The format

The fence holds JSON: `{"title": "…", "elements": [ … ]}`. The title names the
filed file. Elements are Excalidraw's element skeleton; the browser measures
text, sizes labelled shapes and binds arrows, so write only this:

| type | write | optional |
|---|---|---|
| `rectangle`, `ellipse`, `diamond` | `id`, `x`, `y`, `label: {"text"}` | `width`, `height`, `backgroundColor`, `fillStyle`, `strokeStyle`, `roundness: {"type": 3}` |
| `text` | `x`, `y`, `text` (`\n` for a second line) | `fontSize` |
| `arrow` | `x`, `y`, `points`, `start: {"id"}`, `end: {"id"}` | `label: {"text"}`, `endArrowhead`, `startArrowhead` (`null` for none) |
| `line` | `x`, `y`, `points` (`[[0,0],[dx,dy],…]`, offsets from `x`, `y`) | `strokeStyle`, `roughness` (0 to 2) |
| `frame` | `children` (ids), `name` | |

Every other field is dropped. A sketch holding an `image`, `embeddable`,
`iframe` or `freedraw` element is refused and the reader gets no picture. At
most 150 elements and 32 KB; every `id` unique; every `start`, `end` and
`children` id one the scene holds.

## Drawing it well

- Lay it on a grid of 40. Labelled shapes at least 160 × 80, gaps of 60 to
  100 between them, the whole scene inside about 1000 × 700, so it reads at
  the chat's width without zooming.
- Label the shape itself. Free `text` is for a title above the scene
  (`fontSize` 24) and for notes beside it (16). Labels of three words at most;
  a sentence goes in the answer.
- An arrow starts on the edge of the shape it leaves (`x`, `y` there) and its
  `points` `[[0,0],[dx,dy]]` reach the edge of the shape it ends at, both ends
  bound by `id`. A callout is a `text` and an arrow bound only at its `end`.
- Colour carries meaning or nothing: one pastel `backgroundColor` per group
  (`#a5d8ff`, `#b2f2bb`, `#ffd8a8`, `#d0bfff`, `#fff3bf`), `fillStyle`
  `hachure` for the hand-drawn fill, `solid` for a calm one. Dashed
  (`strokeStyle: "dashed"`) for what is proposed or uncertain.
- Order is z-order: zones and frames first, then shapes, then arrows, then
  notes.

For rooms by adjacency, a site sketch, a section idea, a document wireframe, a
timeline or a comparison board, read
[`references/shapes.md`](references/shapes.md) first.

## Example

```excalidraw
{"title": "Flat, zones", "elements": [
 {"type": "text", "x": 0, "y": -60, "text": "Zones of the flat", "fontSize": 24},
 {"type": "ellipse", "id": "living", "x": 0, "y": 0, "width": 200, "height": 110, "backgroundColor": "#b2f2bb", "fillStyle": "hachure", "label": {"text": "Living"}},
 {"type": "ellipse", "id": "kitchen", "x": 300, "y": 0, "width": 180, "height": 100, "backgroundColor": "#b2f2bb", "fillStyle": "hachure", "label": {"text": "Kitchen / dining"}},
 {"type": "ellipse", "id": "sleeping", "x": 0, "y": 220, "width": 180, "height": 100, "backgroundColor": "#a5d8ff", "fillStyle": "hachure", "label": {"text": "Sleeping"}},
 {"type": "arrow", "x": 200, "y": 55, "points": [[0, 0], [100, 0]], "start": {"id": "living"}, "end": {"id": "kitchen"}, "startArrowhead": null, "endArrowhead": null, "label": {"text": "open"}},
 {"type": "arrow", "x": 90, "y": 110, "points": [[0, 0], [0, 110]], "start": {"id": "living"}, "end": {"id": "sleeping"}, "strokeStyle": "dashed", "startArrowhead": null, "endArrowhead": null},
 {"type": "text", "x": 520, "y": 30, "text": "Morning sun\nat the table", "fontSize": 16}
]}
```
$f_55aadce2$, 'UTF8'), 4706, '55aadce2e40f91fafec8fcbfba135329ec0b112e4780efd409ae37dbfdab22c3', true),
  ('references/shapes.md', convert_to($f_83b609f5$# Shapes that recur

- **Rooms by adjacency (a room programme):** an `ellipse` per room, rooms that
  must touch drawn close and joined by a solid `line`, a visual or acoustic
  link dashed, groups (day, night, service) in one colour each. Position says
  "near", never "how big".
- **Site sketch:** the plot as a closed `line` (`roughness` 2), the street a
  `text` beside its edge, access an `arrow`, the north arrow an `arrow` with a
  `text` "N", the building a `rectangle` placed, not sized.
- **Section idea:** floors as `line`s, spaces as labelled `rectangle`s, light
  or air as dashed arrows. Storeys stacked, with no height on them.
- **Document wireframe:** a page `rectangle`, blocks inside it labelled with
  what goes there (header, site plan, legend, signature).
- **Timeline:** one long `line`, `diamond`s on it for milestones, a `text`
  under each. Dates only as a document states them, with that citation in the
  answer.
- **Comparison board:** one `frame` or `rectangle` column per option, the same
  rows in the same order in each, the recommended one in green.
$f_83b609f5$, 'UTF8'), 1084, '83b609f5c025bf79b447dd52db76e2dbd9f2952dea52b4475493beb25a25967c', true)
) AS "file"("path", "content", "size", "sha256", "is_text")
WHERE "platform_skills"."name" = 'excalidraw-sketch';
--> statement-breakpoint
INSERT INTO "platform_skill_audit" ("skill_id", "skill_name", "action", "revision", "delivery", "published", "actor")
SELECT "id", "name", 'import', "revision", 'always', true, 'migration'
FROM "platform_skills"
WHERE "name" = 'excalidraw-sketch'
  AND NOT EXISTS (
    SELECT 1 FROM "platform_skill_audit"
    WHERE "platform_skill_audit"."skill_id" = "platform_skills"."id"
      AND "platform_skill_audit"."action" = 'import'
      AND "platform_skill_audit"."actor" = 'migration'
      AND "platform_skill_audit"."revision" = "platform_skills"."revision"
  );
--> statement-breakpoint
DELETE FROM "curated_skill_activations"
WHERE "skill_name" IN (
  'requirement-check',
  'existing-building',
  'submission-check',
  'data-table-analysis',
  'lightweight-calculation',
  'forecast-analysis',
  'prediction-report-writer',
  'long-form-report-writer',
  'inspection-report-writer',
  'office-pdf-charts',
  'office-html-pdf',
  'einreichcheck',
  'bestand',
  'pruefbericht-writer',
  'brandschutz',
  'fire-safety',
  'nutzungssicherheit',
  'safety-in-use',
  'gebaeudeklasse',
  'building-class',
  'waermeschutz',
  'thermal-protection',
  'bebauung',
  'plot-development',
  'hygiene'
);
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("plan", '{skill}', jsonb_build_object(
      'name', "platform_skills"."name",
      'description', "platform_skills"."description",
      'body', "platform_skills"."body",
      'metadata', "platform_skills"."metadata",
      'origin', 'platform'
    )),
    "updated_at" = now()
FROM "platform_skills"
WHERE "platform_skills"."name" = 'office-pdf'
  AND coalesce("task_definitions"."plan" #>> '{skill,origin}', 'platform') = 'platform'
  AND "task_definitions"."plan" #>> '{skill,name}' IN ('office-pdf-charts', 'office-html-pdf');
--> statement-breakpoint
UPDATE "task_definitions"
SET "plan" = jsonb_set("plan", '{skill}', '{}'::jsonb), "updated_at" = now()
WHERE coalesce("plan" #>> '{skill,origin}', 'platform') = 'platform'
  AND "plan" #>> '{skill,name}' IN (
  'requirement-check',
  'existing-building',
  'submission-check',
  'data-table-analysis',
  'lightweight-calculation',
  'forecast-analysis',
  'prediction-report-writer',
  'long-form-report-writer',
  'inspection-report-writer',
  'office-pdf-charts',
  'office-html-pdf',
  'einreichcheck',
  'bestand',
  'pruefbericht-writer',
  'brandschutz',
  'fire-safety',
  'nutzungssicherheit',
  'safety-in-use',
  'gebaeudeklasse',
  'building-class',
  'waermeschutz',
  'thermal-protection',
  'bebauung',
  'plot-development',
  'hygiene'
);
--> statement-breakpoint
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('execute', 'd7a3e48db8c10aee3867afb645dbe00633f7b6f977b8370d7c0b297a354ad996', 4),
    ('office-design', '0c87d65cc8ab6cacdd79232749021935a5bfc46c0f8de7c3e4641a71ed722a12', 2),
    ('office-word', 'e7480fd8e10632e860f183735dc9150e673223976fe59e51eb7fd3214bd367b0', 8),
    ('office-excel', '255a6a1752d6945509ed384099eb3b43d96fe06fc5931f6f8ff25c40f695e024', 6),
    ('office-powerpoint', '92e9cd4c8b6d34aa358de012390e1bf7f4cc62c9fac64ed386e44a72a75a2981', 4),
    ('office-pdf', 'afcd9c9c2bbf792650f6e58e87b496b1c50675d3befe40d6391fc3b1d64f95a4', 16),
    ('ifc-spatial-reasoning', '85da21cf1d658e7147792fdb83b0fc97379ce938de83a0d26acca736834117a3', 3),
    ('excalidraw-sketch', '1d09f939bcae993e7feb86ad97a045a3daa2653c6422083edabe2fc1c6e85cd7', 2)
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
    RAISE EXCEPTION '0278: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
