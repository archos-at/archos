\set ON_ERROR_STOP on
-- Reverse 0338: document-design, docx, xlsx, pdf, pptx and execute back
-- to the folders seeded before 0338, on their rows. An edit made in
-- Platform -> Skills after 0338 is overwritten.

-- document-design: 2 files, revision a5d93d68c796de4a71aa0d24483c2ee6eeb0283d877b66df7e11e069b7618437
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'document-design',
  $s_948fc950$A file others will read? How a good office composes it, and the one look before you hand it over.$s_948fc950$,
  $s_61eb26f4$# Composing a document

The goal: the person can send the file on as the office's own work without
touching it. An architect judges a document by its first page before reading a
line, and a page that needs reworking costs them more than writing it
themselves.

## Where the look comes from

Every run holds the office's design system at `/workspace/design/`.
`README.md` there holds its rules in words; `design.json` its colours, type and
page, each with a line that says what it is for; `build/` the same compiled for
each format, which the `pdf`, `docx`, `xlsx` and `pptx` skills read. The look
is decided there, so a file takes no colour, face or size from anywhere else,
save the colours of a convention the reader reads as meaning (the README names
them). A template or a look the person hands over in the conversation wins over
it.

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
supplied, boxes around text, more than three series told apart by colour alone,
a 3D chart, a coloured word in a title, a logo the office did not supply.

## Done

The file is done when its first page was looked at once and what was wrong on
it was fixed once. Look with `look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`): page 1 of a PDF or Word file, the first sheet of a
workbook. A deck is the exception: every slide is looked at, all of them on one
contact sheet (`contact_sheet=true`), and again after the fix, as `pptx`
says. An HTML page or an SVG cannot be looked at directly: screenshot it to a
PNG in a run and look at the PNG. Fix what you saw in one more run: text that
runs out of its box, a heading that wraps badly, a table that breaks, a figure
that does not read, anything the rules above or the design system's README
name. Then hand the file over; a document needs no second look.$s_61eb26f4$,
  $s_2b8c44d5${"agents":"researcher","title":"Composing a document"}$s_2b8c44d5$::jsonb,
  true, 'always', 'a5d93d68c796de4a71aa0d24483c2ee6eeb0283d877b66df7e11e069b7618437', 'migration'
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
  ('SKILL.md', convert_to($f_0337103e$---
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
is decided there, so a file takes no colour, face or size from anywhere else,
save the colours of a convention the reader reads as meaning (the README names
them). A template or a look the person hands over in the conversation wins over
it.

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
supplied, boxes around text, more than three series told apart by colour alone,
a 3D chart, a coloured word in a title, a logo the office did not supply.

## Done

The file is done when its first page was looked at once and what was wrong on
it was fixed once. Look with `look` on the draft's path (`/workspace/<Name>`
or `/drafts/<Name>`): page 1 of a PDF or Word file, the first sheet of a
workbook. A deck is the exception: every slide is looked at, all of them on one
contact sheet (`contact_sheet=true`), and again after the fix, as `pptx`
says. An HTML page or an SVG cannot be looked at directly: screenshot it to a
PNG in a run and look at the PNG. Fix what you saw in one more run: text that
runs out of its box, a heading that wraps badly, a table that breaks, a figure
that does not read, anything the rules above or the design system's README
name. Then hand the file over; a document needs no second look.
$f_0337103e$, 'UTF8'), 3114, '0337103edaa4030062d274b84263e3c132fc849ce82aaaa6f90fca91551a48fb', true)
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
-- pptx: 8 files, revision 7849bfec8469919132da6738e3b8efa32473312aa88448420797a1b29df14d91
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'pptx',
  $s_fa5785d8$Making a PowerPoint deck? Slides people respect, one idea each, composed in the office's design system and looked at slide by slide.$s_fa5785d8$,
  $s_54bee015$# A PowerPoint deck

An architect judges a deck slide by slide, in the first seconds. The goal: the
person presents it as the office's own without touching it.

You compose every slide yourself. `pptxgenjs` builds new decks; to change a deck someone sent, read
[`references/editing.md`](references/editing.md). Read `execute` first, and
`document-design` before a deck others will see.

| Script | What it is |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | `slideDesign()` reads the design system. `newDeck()` starts a deck: theme, faces, footer and page number on every layout, `source()` for a slide's source line, `columns()`, `rows()` and `inset()`, `save()` writes the theme in, embeds the faces used and returns `readDeck`'s findings. On its slides a colour may be a slot name (`color: "muted"`), every options object is copied (reuse is safe), a text box is `isTextBox`, table text is `text`, placeholders sit top left, charts start in the design system (your options win); an unknown colour, layout or placeholder, and an option that corrupts the file, throw with the fix |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the theme into a finished file |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the faces a finished file uses |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: per slide its layout, text, charts, tables and pictures; whether the theme is in; leftover placeholder text, in charts too; `overlaps`: text and tables, measured as set (rotated, tables by their rows), that run into other text, the footer or past the edge, and by how much; `orphans`: a last line of one word |
| [`scripts/example-deck.js`](scripts/example-deck.js) | one example deck: read it for the calls, not the layouts |

## The design system on a slide

`/workspace/design/` holds the office's design system: `README.md` its rules,
`design.json` its slots, each with a `usage` line (`look.design` after
`slideDesign()`). Read both before the first slide and take colour and face
from nowhere else. A template or look the person hands over wins.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font` and `locale`.

| Slot | On a slide |
|---|---|
| `paper` | the ground |
| `ink` | titles, key figures, a diagram's filled node; as ground, the one slide that stands apart |
| `text` | running text |
| `muted` | labels, a title's second clause |
| `faint` | the kicker above a card or column, the source line, the page number |
| `line` | hairlines between rows |
| `lineStrong` | card outlines, connectors, axes, timelines |
| `band` | a filled card or panel, a table head |
| `accent` | the one thing to see first |
| `accentSoft` | the ground under that one thing |
| `series` | chart series and categories, in order |

- **Colour with restraint.** Paper and ink carry the deck; `accent`,
  `accentSoft` and `series` mark one thing per slide, more freely than on
  pages, never as decoration.
- **Type scale**: `size.cover` (cover title, key figures), `section`
  (statement, divider), `title`, `body`, `small` (footer only). A label read
  across the room sits between `small` and `body`. Few sizes, one per role
  across the deck. Text people must read stays at `body`: cut words, widen or
  split before you shrink.
- **Faces by weight**: `font.heading`, `font.body`, `font.strong` (table head,
  a label with weight), `font.mono` (file names, codes). Each weight is its own static face; `bold: true` fakes
  a smeared bold.
- **Numbers and dates** through `Intl` for `locale`, each with its unit.
- **A template** (`design.json` `templates.pptx`, a .potx): pptxgenjs cannot
  open it; `slideDesign()` reads its `theme`, which `save()` writes instead.
  Say in one sentence that its layouts were not used.

## The deck

- **One idea per slide**, ordered answer first: the message, the decision
  asked for, the evidence, the next steps. A short deck needs no agenda; a long
  one gets a divider per section.
- **Live or read alone**: presented live, few words and large figures; sent
  ahead, enough text to stand alone.
- About two minutes per slide.
- **Sections**: `pptx.addSection({ title })`, then `sectionTitle` on every later
  `addSlide`, or slides land in a stray "Default" section.

## A slide people respect

Assertion-evidence: the title states the claim, the body proves it.

- **The title** is a sentence with its full stop ("The estimate is 9 % over
  budget.", not "Costs"), optionally a second clause in `muted` as a second
  run. It sits at the same x, y, face and size on every content slide, held by
  a layout placeholder; a cover, divider or closing slide may differ.
- **Whitespace**: margins of 0.5 in or more, one gap (0.3 or 0.5 in)
  throughout, a slide about two thirds full, a text column half to two thirds
  of the width.
- **Evidence on every slide**: a figure, diagram, chart, table, cards, a
  timeline, or the person's plan or photo. Title and bullets alone is
  forgettable.
- **Vary the form** from slide to slide; repeat one motif across the deck.
- **Left-aligned**; numbers right-aligned in tables.
- **The source** goes through `source(slide, text)`: one line of about 90
  characters above the footer, where `area` already stops.

Forms to compose from, none a template: key figures at `size.cover`, a `muted`
label each, the deciding one in `accent`; cards, filled `band` beside outlined
`lineStrong` to tell what is from what is proposed, square, no shadow; a
diagram of native shapes the office can edit (`ShapeType.line` with
`endArrowType: "triangle"`, a curve as a `custGeom` whose second point carries
`curve: { type: "cubic", x1, y1, x2, y2 }`); a numbered list on hairlines; a
comparison; a timeline; a table; a native chart with its takeaway beside it; a
one-sentence statement; the person's picture across half the slide, edge to
edge.

The template look, which marks a deck as generated: a rule under the title,
coloured bars or edge stripes, centred body text, a title that jumps, the same
layout three slides running, icons or pictures nobody supplied, gradients,
shadows, rounded corners, 3D charts, chartjunk, low contrast (`muted` on `band`
is the floor).

## Theme, layouts, placeholders

1. `newDeck({ title, footer })` sets 16:9, the faces and a blank layout `Page`;
   `area` is the part free of footer and source, inside the design system's
   margins. Place by `columns(area, [2, 1])` and `rows(box, 3)`: boxes like
   `area`, one `frame.gap` apart or the gap you pass; `inset(box, 0.2)` for the
   text inside a card. `layout(name, { background, objects })` adds a layout with the same
   footer: one per kind of frame (content, statement, cover).
2. A layout's text regions are placeholders:
   `{ placeholder: { options: { name: "title", type: "title", x, y, w, h, fontFace, fontSize, color }, text: "" } }`.
3. Fill one by name, `slide.addText("…", { placeholder: "title" })`, with no
   position or style; runs (`[{ text, options }]`) style a part. Only title,
   body and chart placeholders fill by name; `addImage` and `addTable` into one
   need `w` and `h`.
4. `await deck.save("Name.pptx")` writes `/workspace/Name.pptx` with the theme
   in, so PowerPoint's pickers offer its colours and faces. `pptx.SchemeColor`
   knows only `ink`, `paper`, `text`, `band`, `accent` and the series; slot
   names know every slot.

## What breaks a .pptx (pptxgenjs 4.0)

- **10 × 5.625 in** (`LAYOUT_16x9`), positions in inches; past the edge is
  written off the slide, not clamped.
- **See-through** is `transparency` (0 to 100) on a fill or image.
- **Text**: `margin: 0` where text lines up with a shape or line; tracking is
  `charSpacing`.
- **Lists**: one `addText` with runs, `bullet: true` (or `{ type: "number" }`)
  on each, `breakLine: true` on all but the last, spacing by `paraSpaceAfter`
  (`lineSpacing` opens huge gaps). A typed `•` doubles the bullet.
- **Shapes**: `rectRadius` only on `roundRect`; no gradients.
- **Tables**: `colW` in proportion (scaled to `w`); a cell `margin` in points.
  Borders `[top, right, bottom, left]`, each
  `{ type: "solid", pt, color }` or `{ type: "none" }`. A long table runs off
  the slide: split it.
- **Charts** stay native (`addChart`), in the design system's faces and quiet
  axes, coloured by `series` or by the convention the colour means (README).
  Values on the bars are `showValue` with `dataLabelPosition` and
  `dataLabelFormatCode`, then `valAxisHidden`; `showLegend: false` for one
  series. One series with a `chartColors` entry per bar colours bar by bar:
  `accent` on the one that matters. A format code follows the viewer's Office
  locale (31,000 where the text says 31 000).
- One `new PptxGenJS()` per file; speaker notes through `slide.addNotes`.

## Check every slide

The deck is done when `save()` reports no `overlaps`, `orphans` or `leftovers`,
`theme` is `true` (unless a template's went in), and every slide was seen with
no flaw left from the list below; this replaces `document-design`'s one look at
page 1.

1. **Findings.** Return what `save()` returns (`readDeck(path)` for a deck
   someone sent). Fix what it names by moving, resizing or rewording, in the
   same pass as what the sheet shows.
2. **Contact sheet.** `look` with `contact_sheet=true`: up to 16 numbered
   slides per image (`page=17` for more). Compare slides: a title that moved,
   a margin that differs, one slide crowded beside empty ones.
3. **Closer**, with `page` or `region`, where the sheet's 650 px leave a label,
   wrap or gap in doubt.
4. **Look for**: labels running into lines or shapes; a word broken at its
   hyphen or a figure parted from its unit; uneven gaps or gaps under 0.3 in;
   columns out of line; a box so narrow it wraps every few words; half a slide
   empty, the other crowded.
5. **Fix in code, rerun, look again**: a fix moves its neighbours. A turn holds
   six looks, three of them contact sheets.
6. **Hand it over** with `present_draft`, also with a flaw left: name it in one
   sentence. A deck held back reaches nobody.

The preview has the design system's faces installed. A face that is only named
shows a fallback there: give its boxes a tenth more room.$s_54bee015$,
  $s_74b6d0cf${"agents":"researcher","title":"PowerPoint decks"}$s_74b6d0cf$::jsonb,
  true, 'always', '7849bfec8469919132da6738e3b8efa32473312aa88448420797a1b29df14d91', 'migration'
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
  ('NOTICE', convert_to($f_a612fba9$The file skills (execute, document-design, docx, xlsx, pptx, pdf) and their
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
- Anthropic's pptx skill as of 2026-12-15, https://github.com/anthropics/skills
  (skills/pptx), Apache License 2.0, read again for this skill's rewrite on
  2026-12-15. Taken as knowledge and written anew in our words, for a runner
  without LibreOffice, Python or a shell: decks on a theme, layouts with named
  placeholders, sections, the footer and page number on the layout; one message
  per slide and a deck built toward what it is for; something to look at on
  every slide, varied forms (key figures, cards, comparison, process, table, a
  native chart with its point beside it, a picture across half the slide); size
  contrast, titles that stay in place, whitespace, and what makes a deck look
  generated (lines under titles, bars and edge stripes, centred text, overflow);
  the pptxgenjs pitfalls (hex colours, mutated options, text box flags and
  padding, lists, rounded rectangles, chart styling, the stacked-label position,
  secondary axes, unescaped names); the rules for changing a deck through its
  XML; and looking at every slide before the deck is handed over, here with the
  look tool on the draft. Its colour palettes and font advice are replaced by the
  design system the run is given.
- pstack by Lauren Tan, https://github.com/cursor/plugins/tree/main/pstack/skills,
  MIT License. Taken as structure only: a description that says when to use the
  skill, and short, focused skills instead of one long one.
$f_a612fba9$, 'UTF8'), 3093, 'a612fba9fe11d274b925fa6174ed9e91688dcbcab944443a143c62c262c69346', true),
  ('SKILL.md', convert_to($f_2fe6f5d0$---
name: pptx
description: Making a PowerPoint deck? Slides people respect, one idea each, composed in the office's design system and looked at slide by slide.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PowerPoint decks
---

# A PowerPoint deck

An architect judges a deck slide by slide, in the first seconds. The goal: the
person presents it as the office's own without touching it.

You compose every slide yourself. `pptxgenjs` builds new decks; to change a deck someone sent, read
[`references/editing.md`](references/editing.md). Read `execute` first, and
`document-design` before a deck others will see.

| Script | What it is |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | `slideDesign()` reads the design system. `newDeck()` starts a deck: theme, faces, footer and page number on every layout, `source()` for a slide's source line, `columns()`, `rows()` and `inset()`, `save()` writes the theme in, embeds the faces used and returns `readDeck`'s findings. On its slides a colour may be a slot name (`color: "muted"`), every options object is copied (reuse is safe), a text box is `isTextBox`, table text is `text`, placeholders sit top left, charts start in the design system (your options win); an unknown colour, layout or placeholder, and an option that corrupts the file, throw with the fix |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the theme into a finished file |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the faces a finished file uses |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: per slide its layout, text, charts, tables and pictures; whether the theme is in; leftover placeholder text, in charts too; `overlaps`: text and tables, measured as set (rotated, tables by their rows), that run into other text, the footer or past the edge, and by how much; `orphans`: a last line of one word |
| [`scripts/example-deck.js`](scripts/example-deck.js) | one example deck: read it for the calls, not the layouts |

## The design system on a slide

`/workspace/design/` holds the office's design system: `README.md` its rules,
`design.json` its slots, each with a `usage` line (`look.design` after
`slideDesign()`). Read both before the first slide and take colour and face
from nowhere else. A template or look the person hands over wins.
`slideDesign()` gives `color(slot)` as hex, `series`, `size` (`type.slide`),
`font` and `locale`.

| Slot | On a slide |
|---|---|
| `paper` | the ground |
| `ink` | titles, key figures, a diagram's filled node; as ground, the one slide that stands apart |
| `text` | running text |
| `muted` | labels, a title's second clause |
| `faint` | the kicker above a card or column, the source line, the page number |
| `line` | hairlines between rows |
| `lineStrong` | card outlines, connectors, axes, timelines |
| `band` | a filled card or panel, a table head |
| `accent` | the one thing to see first |
| `accentSoft` | the ground under that one thing |
| `series` | chart series and categories, in order |

- **Colour with restraint.** Paper and ink carry the deck; `accent`,
  `accentSoft` and `series` mark one thing per slide, more freely than on
  pages, never as decoration.
- **Type scale**: `size.cover` (cover title, key figures), `section`
  (statement, divider), `title`, `body`, `small` (footer only). A label read
  across the room sits between `small` and `body`. Few sizes, one per role
  across the deck. Text people must read stays at `body`: cut words, widen or
  split before you shrink.
- **Faces by weight**: `font.heading`, `font.body`, `font.strong` (table head,
  a label with weight), `font.mono` (file names, codes). Each weight is its own static face; `bold: true` fakes
  a smeared bold.
- **Numbers and dates** through `Intl` for `locale`, each with its unit.
- **A template** (`design.json` `templates.pptx`, a .potx): pptxgenjs cannot
  open it; `slideDesign()` reads its `theme`, which `save()` writes instead.
  Say in one sentence that its layouts were not used.

## The deck

- **One idea per slide**, ordered answer first: the message, the decision
  asked for, the evidence, the next steps. A short deck needs no agenda; a long
  one gets a divider per section.
- **Live or read alone**: presented live, few words and large figures; sent
  ahead, enough text to stand alone.
- About two minutes per slide.
- **Sections**: `pptx.addSection({ title })`, then `sectionTitle` on every later
  `addSlide`, or slides land in a stray "Default" section.

## A slide people respect

Assertion-evidence: the title states the claim, the body proves it.

- **The title** is a sentence with its full stop ("The estimate is 9 % over
  budget.", not "Costs"), optionally a second clause in `muted` as a second
  run. It sits at the same x, y, face and size on every content slide, held by
  a layout placeholder; a cover, divider or closing slide may differ.
- **Whitespace**: margins of 0.5 in or more, one gap (0.3 or 0.5 in)
  throughout, a slide about two thirds full, a text column half to two thirds
  of the width.
- **Evidence on every slide**: a figure, diagram, chart, table, cards, a
  timeline, or the person's plan or photo. Title and bullets alone is
  forgettable.
- **Vary the form** from slide to slide; repeat one motif across the deck.
- **Left-aligned**; numbers right-aligned in tables.
- **The source** goes through `source(slide, text)`: one line of about 90
  characters above the footer, where `area` already stops.

Forms to compose from, none a template: key figures at `size.cover`, a `muted`
label each, the deciding one in `accent`; cards, filled `band` beside outlined
`lineStrong` to tell what is from what is proposed, square, no shadow; a
diagram of native shapes the office can edit (`ShapeType.line` with
`endArrowType: "triangle"`, a curve as a `custGeom` whose second point carries
`curve: { type: "cubic", x1, y1, x2, y2 }`); a numbered list on hairlines; a
comparison; a timeline; a table; a native chart with its takeaway beside it; a
one-sentence statement; the person's picture across half the slide, edge to
edge.

The template look, which marks a deck as generated: a rule under the title,
coloured bars or edge stripes, centred body text, a title that jumps, the same
layout three slides running, icons or pictures nobody supplied, gradients,
shadows, rounded corners, 3D charts, chartjunk, low contrast (`muted` on `band`
is the floor).

## Theme, layouts, placeholders

1. `newDeck({ title, footer })` sets 16:9, the faces and a blank layout `Page`;
   `area` is the part free of footer and source, inside the design system's
   margins. Place by `columns(area, [2, 1])` and `rows(box, 3)`: boxes like
   `area`, one `frame.gap` apart or the gap you pass; `inset(box, 0.2)` for the
   text inside a card. `layout(name, { background, objects })` adds a layout with the same
   footer: one per kind of frame (content, statement, cover).
2. A layout's text regions are placeholders:
   `{ placeholder: { options: { name: "title", type: "title", x, y, w, h, fontFace, fontSize, color }, text: "" } }`.
3. Fill one by name, `slide.addText("…", { placeholder: "title" })`, with no
   position or style; runs (`[{ text, options }]`) style a part. Only title,
   body and chart placeholders fill by name; `addImage` and `addTable` into one
   need `w` and `h`.
4. `await deck.save("Name.pptx")` writes `/workspace/Name.pptx` with the theme
   in, so PowerPoint's pickers offer its colours and faces. `pptx.SchemeColor`
   knows only `ink`, `paper`, `text`, `band`, `accent` and the series; slot
   names know every slot.

## What breaks a .pptx (pptxgenjs 4.0)

- **10 × 5.625 in** (`LAYOUT_16x9`), positions in inches; past the edge is
  written off the slide, not clamped.
- **See-through** is `transparency` (0 to 100) on a fill or image.
- **Text**: `margin: 0` where text lines up with a shape or line; tracking is
  `charSpacing`.
- **Lists**: one `addText` with runs, `bullet: true` (or `{ type: "number" }`)
  on each, `breakLine: true` on all but the last, spacing by `paraSpaceAfter`
  (`lineSpacing` opens huge gaps). A typed `•` doubles the bullet.
- **Shapes**: `rectRadius` only on `roundRect`; no gradients.
- **Tables**: `colW` in proportion (scaled to `w`); a cell `margin` in points.
  Borders `[top, right, bottom, left]`, each
  `{ type: "solid", pt, color }` or `{ type: "none" }`. A long table runs off
  the slide: split it.
- **Charts** stay native (`addChart`), in the design system's faces and quiet
  axes, coloured by `series` or by the convention the colour means (README).
  Values on the bars are `showValue` with `dataLabelPosition` and
  `dataLabelFormatCode`, then `valAxisHidden`; `showLegend: false` for one
  series. One series with a `chartColors` entry per bar colours bar by bar:
  `accent` on the one that matters. A format code follows the viewer's Office
  locale (31,000 where the text says 31 000).
- One `new PptxGenJS()` per file; speaker notes through `slide.addNotes`.

## Check every slide

The deck is done when `save()` reports no `overlaps`, `orphans` or `leftovers`,
`theme` is `true` (unless a template's went in), and every slide was seen with
no flaw left from the list below; this replaces `document-design`'s one look at
page 1.

1. **Findings.** Return what `save()` returns (`readDeck(path)` for a deck
   someone sent). Fix what it names by moving, resizing or rewording, in the
   same pass as what the sheet shows.
2. **Contact sheet.** `look` with `contact_sheet=true`: up to 16 numbered
   slides per image (`page=17` for more). Compare slides: a title that moved,
   a margin that differs, one slide crowded beside empty ones.
3. **Closer**, with `page` or `region`, where the sheet's 650 px leave a label,
   wrap or gap in doubt.
4. **Look for**: labels running into lines or shapes; a word broken at its
   hyphen or a figure parted from its unit; uneven gaps or gaps under 0.3 in;
   columns out of line; a box so narrow it wraps every few words; half a slide
   empty, the other crowded.
5. **Fix in code, rerun, look again**: a fix moves its neighbours. A turn holds
   six looks, three of them contact sheets.
6. **Hand it over** with `present_draft`, also with a flaw left: name it in one
   sentence. A deck held back reaches nobody.

The preview has the design system's faces installed. A face that is only named
shows a fallback there: give its boxes a tenth more room.
$f_2fe6f5d0$, 'UTF8'), 10502, '2fe6f5d0f4296b733caee04d0489e813f0ee4ba524452459495f8ffdcdffd4d7', true),
  ('references/editing.md', convert_to($f_0210d8a1$# Changing a deck someone sent

`pptxgenjs` writes new decks and cannot open one. A deck the person sent is a
ZIP of XML: change it with `jszip` in a run. It arrives read-only at
`/workspace/in/<file name>`; write the changed deck to `/workspace/<Name>.pptx`.

## Find your way in

- Read it first: point `scripts/read.js` at it. Map each piece of your content
  onto a slide of the deck, and take different slides for different kinds of
  content, not the same title-and-text slide every time.
- `ppt/presentation.xml` holds the order (`<p:sldIdLst>`); each slide is
  `ppt/slides/slideN.xml` with its relationships in
  `ppt/slides/_rels/slideN.xml.rels`; `[Content_Types].xml` lists every part.
- The deck keeps its own look: do not write the design system's theme over it,
  and match its sizes and faces.

## Structure before text

- Add, delete and reorder slides before you change any text: a copied slide
  copies whatever was already changed on it.
- A new slide needs its part, its `.rels`, an `<Override>` in
  `[Content_Types].xml`, a relationship in `ppt/_rels/presentation.xml.rels`
  and an `<p:sldId>` (id above every other, `r:id` of that relationship). A
  copied slide still points at its source's charts: changing one changes both.
- Delete a slide by removing its `<p:sldId>`, its relationship, its part, its
  `.rels` and its `<Override>`. Delete an animated shape and the slide's
  `<p:timing>` goes too, or PowerPoint offers to repair the file.
- Reorder by moving `<p:sldId>` elements. Never reorder the other children of
  `<p:presentation>`.

## Text

- Change the text of a run (`<a:t>`) and keep its `<a:rPr>`; a run's text is
  XML, so `&`, `<` and `>` are escaped.
- One `<a:p>` per item, copying its neighbour's `<a:pPr>`. Bullets come from
  the layout; add `<a:buChar>`, `<a:buAutoNum>` or `<a:buNone>` only to change
  them, never a typed `•`.
- A placeholder in the template (`{{NAME}}`) is often split across runs:
  join the runs of the paragraph before you replace it.
- The template's slots are not your items. Four boxes for three items: delete
  the fourth box with everything in its group, not just its text.

## Before you hand it over

Read it back with `read.js` and search the text for what the template left:
`xxx`, `lorem`, `ipsum`, `TODO`, `[insert`, `{{`. Then look at the deck on a
contact sheet and closer at every slide you changed, as the skill says. An old
`.ppt` cannot be read here: ask for a `.pptx`.
$f_0210d8a1$, 'UTF8'), 2462, '0210d8a1d1fdce6703e14772a9c492e716336375d6b40410aaa020fe087ebc15', true),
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
  ('scripts/deck.js', convert_to($f_2271898e$import { Buffer } from "node:buffer";
import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { applyTheme } from "/workspace/skills/pptx/scripts/apply-theme.js";
import { embedFonts } from "/workspace/skills/pptx/scripts/embed-fonts.js";
import { readDeck } from "/workspace/skills/pptx/scripts/read.js";

export { applyTheme };
export { default } from "/workspace/skills/pptx/scripts/example-deck.js";

const DESIGN = "/workspace/design/";
const DARK = ["ink", "accent"];
const json = async (path) => JSON.parse(await readFile(DESIGN + path, "utf8"));
const SCHEME = /^(tx|bg)[12]$|^accent[1-6]$/;
const ENTITY = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escaped = (text) => String(text).replace(/[&<>"]/g, (char) => ENTITY[char]);
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const SHAPES = { circle: "ellipse", oval: "ellipse", rectangle: "rect", square: "rect", roundedrect: "roundRect", roundedrectangle: "roundRect" };
const luminance = (hex) => {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const inches = (margin) => (Array.isArray(margin) && margin[0] < 1 && margin.some((value) => value >= 1) ? margin.map((value) => value / 72) : margin);
const chartLook = (look, type, data, options) => {
  const label = Math.round((look.size.small + look.size.body) / 2);
  const values = (data ?? []).flatMap((series) => series.values ?? []);
  const round = ["pie", "doughnut"].includes(type);
  const at = options.dataLabelPosition;
  const inside = round ? at !== "outEnd" : /stacked/i.test(options.barGrouping ?? "") ? at !== "outEnd" : ["inEnd", "ctr", "inBase"].includes(at);
  return {
    chartColors: round || (data ?? []).length !== 1 ? look.series : look.series.slice(0, 1),
    ...Object.fromEntries(["catAxisLabel", "valAxisLabel", "dataLabel", "legend", "catAxisTitle", "valAxisTitle"].flatMap((part) => [[`${part}FontFace`, look.font.body], [`${part}FontSize`, label]])),
    titleFontFace: look.font.heading,
    titleFontSize: look.size.body,
    catAxisLabelColor: "muted",
    valAxisLabelColor: "muted",
    dataLabelColor: inside ? "paper" : "text",
    legendColor: "text",
    titleColor: "ink",
    catAxisLineColor: "lineStrong",
    valAxisLineColor: "lineStrong",
    valGridLine: { color: "line", size: 0.5 },
    catGridLine: { style: "none" },
    ...(["bar", "area"].includes(type) && values.length && values.every((value) => value >= 0) ? { valAxisMinVal: 0 } : {}),
  };
};
const shadowed = (options) =>
  options?.shadow?.offset < 0 ? { ...options, shadow: { ...options.shadow, offset: -options.shadow.offset, angle: ((options.shadow.angle ?? 0) + 180) % 360 } } : options;
const shapeOf = (pptx, given) => {
  if (given !== null && typeof given === "object") return given;
  const names = Object.values(pptx.ShapeType);
  const asked = String(given).toLowerCase();
  const name = names.includes(given) ? given : (names.find((known) => known.toLowerCase() === asked) ?? SHAPES[asked]);
  if (!name) throw new Error(`no shape ${JSON.stringify(given)}: pptx.ShapeType names them (rect, roundRect, ellipse, line, triangle, rightArrow, chevron, ...)`);
  return name;
};
const chartOf = (pptx, given, options) => {
  const names = Object.values(pptx.ChartType);
  const asked = String(given).toLowerCase();
  if (asked === "column") return ["bar", { barDir: "col", ...options }];
  const name = names.includes(given) ? given : names.find((known) => known.toLowerCase() === asked);
  if (!name) throw new Error(`no chart type ${JSON.stringify(given)}: pptx.ChartType names them (${names.join(", ")})`);
  return [name, options];
};
const CALLS = {
  addText: ([text, options = {}, ...rest]) => [text, shadowed({ ...(options.placeholder ? {} : { isTextBox: true }), ...options }), ...rest],
  addShape: ([type, options = {}, ...rest], { pptx }) => {
    const box = { ...options };
    if (box.w < 0) Object.assign(box, { x: (box.x ?? 0) + box.w, w: -box.w, flipH: !box.flipH });
    if (box.h < 0) Object.assign(box, { y: (box.y ?? 0) + box.h, h: -box.h, flipV: !box.flipV });
    return [shapeOf(pptx, type), shadowed(box), ...rest];
  },
  addImage: ([options = {}, ...rest]) => {
    const source = String(options.path ?? options.data ?? "");
    if (/\.svg$|svg\+xml/i.test(source)) throw new Error("pptxgenjs cannot turn an SVG into a picture inside a run: give it as PNG or JPG");
    if (/^https?:/i.test(source)) throw new Error("a run has no network: the picture must be a file under /workspace or data");
    return [shadowed(options), ...rest];
  },
  addTable: ([rows, options = {}, ...rest]) => {
    if (options.autoPage) throw new Error("autoPage loses rows here: give each slide its own addTable with the rows that fit");
    const width = Array.isArray(options.colW) ? options.colW.reduce((sum, part) => sum + part, 0) : 0;
    const colW = width && options.w ? { colW: options.colW.map((part) => (part * options.w) / width) } : {};
    const cells = rows.map((row) => row.map((cell) => (cell?.options?.margin === undefined ? cell : { ...cell, options: { ...cell.options, margin: inches(cell.options.margin) } })));
    return [cells, { color: "text", ...options, ...colW, ...(options.margin === undefined ? {} : { margin: inches(options.margin) }) }, ...rest];
  },
  addChart: (args, { look, pptx }) => {
    const combo = Array.isArray(args[0]);
    const [given, data, options = {}] = combo ? [null, null, args[1] ?? {}] : args;
    const [type, own] = combo ? [null, options] : chartOf(pptx, given, options);
    if (/stacked/i.test(own.barGrouping ?? "") && own.dataLabelPosition === "outEnd")
      throw new Error('stacked bars with dataLabelPosition "outEnd" corrupt the file: use "inEnd", "ctr" or "inBase"');
    const axes = combo && args[0].some((entry) => entry.options?.secondaryValAxis) && !own.valAxes ? { valAxes: [{}, {}], catAxes: [{}, { catAxisHidden: true }] } : {};
    const styled = { ...chartLook(look, type, data, own), ...axes, ...own };
    if (!combo) return [type, data, styled];
    let at = 0;
    const types = args[0].map((entry) => {
      const colors = (entry.data ?? []).map((_, index) => look.series[(at + index) % look.series.length]);
      at += colors.length;
      return { ...entry, type: chartOf(pptx, entry.type, {})[0], options: { chartColors: colors, ...entry.options } };
    });
    return [types, styled];
  },
};
const plain = (value) => typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
const painted = (value, paint, key = "") =>
  Array.isArray(value)
    ? value.map((item) => painted(item, paint, key))
    : plain(value)
      ? Object.fromEntries(Object.entries(value).map(([name, item]) => [name, painted(item, paint, name)]))
      : /color|fill|highlight|bkgd/i.test(key) && typeof value === "string"
        ? paint(value)
        : value;
const cleaned = (value) =>
  typeof value === "string"
    ? value.replace(CONTROL, (char) => (char === "\v" || char === "\f" ? "\n" : ""))
    : Array.isArray(value)
      ? value.map(cleaned)
      : plain(value)
        ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleaned(item)]))
        : value;
const split = (along, size, box, parts, gap) => {
  const weights = typeof parts === "number" ? Array.from({ length: parts }, () => 1) : parts;
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const free = box[size] - gap * (weights.length - 1);
  let at = box[along];
  return weights.map((weight) => {
    const part = { x: box.x, y: box.y, w: box.w, h: box.h, [along]: at, [size]: (free * weight) / total };
    at += part[size] + gap;
    return part;
  });
};
const optionsAt = (name, args) => (name === "addImage" ? args[0] : name === "addChart" && !Array.isArray(args[0]) ? args[2] : args[1]);
const brushed = (target, deck, placeholders) => {
  const { look } = deck;
  const proxy = new Proxy(target, {
    get: (object, name) =>
      typeof object[name] === "function" && String(name).startsWith("add")
        ? (...given) => {
            const args = cleaned(given);
            const own = optionsAt(name, args)?.placeholder;
            if (own !== undefined && !placeholders.includes(own))
              throw new Error(`this slide's layout has ${placeholders.length ? `the placeholders ${placeholders.map((ph) => `"${ph}"`).join(", ")}` : "no placeholders"}, not "${own}"`);
            const shaped = CALLS[name] ? CALLS[name](args, deck) : args;
            const result = object[name](...shaped.map((arg) => painted(arg, look.paint)));
            return result === object ? proxy : result;
          }
        : object[name],
    set: (object, name, value) => {
      object[name] = painted(value, look.paint, String(name));
      return true;
    },
  });
  return proxy;
};

export async function slideDesign() {
  const [design, manifest] = await Promise.all([json("design.json"), json("manifest.json")]);
  const weights = (slot) =>
    manifest.fonts.filter((font) => font.family === design.type[slot].family && font.style === "normal").sort((a, b) => a.weight - b.weight);
  const face = (slot, weight = design.type[slot].weight) => weights(slot).find((font) => font.weight === weight)?.office ?? design.type[slot].family;
  const heavier = (slot) => weights(slot).find((font) => font.weight > design.type[slot].weight)?.office ?? face(slot);
  const hex = (value) => value.slice(1).toUpperCase();
  const color = (slot) => hex(design.color[slot].value);
  const template = design.templates.pptx ? await JSZip.loadAsync(await readFile(DESIGN + design.templates.pptx)) : null;
  return {
    design,
    theme: await template?.file("ppt/theme/theme1.xml")?.async("string"),
    locale: manifest.locale,
    color,
    paint: (value) => {
      if (typeof value !== "string" || SCHEME.test(value)) return value;
      if (design.color[value]?.value && value !== "series") return color(value);
      if (/^#?[0-9a-f]{6}$/i.test(value)) return value.replace("#", "").toUpperCase();
      throw new Error(
        /^#?[0-9a-f]{8}$/i.test(value)
          ? `colour "${value}" carries alpha, which corrupts the file: give six hex digits and "transparency" (0 to 100)`
          : `colour "${value}" is neither a slot (${Object.keys(design.color).filter((slot) => slot !== "series").join(", ")}) nor six hex digits`,
      );
    },
    series: design.color.series.map((entry) => hex(entry.value)),
    size: design.type.slide,
    font: { heading: face("heading"), body: face("body"), strong: heavier("body"), mono: face("mono") },
  };
}

export async function newDeck({ title = "", footer = "" } = {}) {
  const look = await slideDesign();
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_16x9";
  pptx.title = title;
  pptx.theme = { headFontFace: look.font.heading, bodyFontFace: look.font.body };
  const addSlide = pptx.addSlide.bind(pptx);
  const defineSlideMaster = pptx.defineSlideMaster.bind(pptx);
  const layouts = new Map();
  pptx.addSlide = (options = {}) => {
    const name = (typeof options === "string" ? options : options.masterName) ?? "Page";
    const known = [escaped(name), name].find((key) => layouts.has(key));
    if (!known) throw new Error(`no layout "${name}": the layouts are ${[...layouts.values()].map((entry) => `"${entry.name}"`).join(", ")}`);
    const section = typeof options === "string" ? undefined : options.sectionTitle;
    if (section !== undefined && !pptx.sections.some((entry) => entry.title === section))
      throw new Error(`no section "${section}": ${pptx.sections.length ? `the sections are ${pptx.sections.map((entry) => `"${entry.title}"`).join(", ")}` : "add it first with pptx.addSection({ title })"}`);
    return brushed(addSlide({ ...(typeof options === "string" ? {} : options), masterName: known }), { look, pptx }, layouts.get(known).placeholders);
  };
  pptx.defineSlideMaster = (props) => {
    const objects = (props.objects ?? []).map((object) =>
      object.placeholder ? { ...object, placeholder: { ...object.placeholder, options: { align: "left", valign: "top", margin: 0, ...object.placeholder.options } } } : object,
    );
    if (layouts.has(escaped(props.title))) throw new Error(`a layout "${props.title}" exists, and pptxgenjs keeps the first: give this one its own name`);
    layouts.set(escaped(props.title), { name: props.title, placeholders: objects.flatMap((object) => (object.placeholder ? [object.placeholder.options.name] : [])) });
    defineSlideMaster(painted({ ...props, title: escaped(props.title), objects }, look.paint));
  };
  let company = pptx.company;
  Object.defineProperty(pptx, "company", { get: () => escaped(company), set: (value) => (company = value) });
  const inch = (mm) => mm / 25.4;
  const own = look.design.slide;
  const edge = own ? { top: inch(own.margin.top), margin: inch(own.margin.side), bottom: inch(own.margin.bottom), gap: inch(own.gap) } : { top: 0.45, margin: 0.6, bottom: 0.45, gap: 0.3 };
  const frame = { w: 10, h: 5.625, ...edge, footer: 5.625 - edge.bottom, source: 5.625 - edge.bottom - 0.4 };
  const area = { x: frame.margin, y: frame.top, w: frame.w - 2 * frame.margin, h: frame.source - 0.15 - frame.top };
  const on = (dark, slot) => look.color(dark ? "paper" : slot);
  const layout = (name, { background = "paper", objects = [] } = {}) => {
    const ground = typeof background === "string" ? background : (background?.color ?? "paper");
    const fill = look.paint(ground);
    const dark = DARK.includes(ground) || luminance(fill) < 0.18;
    return pptx.defineSlideMaster({
      title: name,
      background: { ...(typeof background === "string" ? {} : background), color: fill },
      objects: [
        ...objects,
        ...(footer
          ? [{ text: { text: footer, options: { x: frame.margin, y: frame.footer, w: area.w - 1, h: 0.25, fontFace: look.font.strong, fontSize: look.size.small, color: on(dark, "ink"), margin: 0, valign: "top" } } }]
          : []),
      ],
      slideNumber: { x: frame.w - frame.margin - 1, y: frame.footer, w: 1, h: 0.25, fontFace: look.font.body, fontSize: look.size.small, color: on(dark, "faint"), align: "right", valign: "top", margin: [0, 0, 0, 0] },
    });
  };
  const source = (slide, text) =>
    slide.addText(text, { x: frame.margin, y: frame.source, w: area.w, h: 0.25, fontFace: look.font.body, fontSize: Math.round((look.size.small + look.size.body) / 2), color: look.color("faint"), margin: 0, valign: "top", isTextBox: true });
  layout("Page");
  return {
    pptx,
    look,
    frame,
    area,
    layout,
    source,
    columns: (box, parts, gap = frame.gap) => split("x", "w", box, parts, gap),
    rows: (box, parts, gap = frame.gap) => split("y", "h", box, parts, gap),
    inset: (box, by = frame.gap) => ({ x: box.x + by, y: box.y + by, w: box.w - 2 * by, h: box.h - 2 * by }),
    async save(name) {
      const path = `/workspace/${name}`;
      const filed = new Set(pptx.sections.flatMap((section) => section._slides));
      const loose = pptx.sections.length ? pptx._slides.filter((slide) => !filed.has(slide)).map((slide) => slide._slideNum) : [];
      if (loose.length) throw new Error(`slides ${loose.join(", ")} belong to no section: add the first section before the first slide`);
      const media = [...pptx._slides, ...pptx.slideLayouts].flatMap((target) => target._relsMedia ?? []).filter((rel) => rel.path && !rel.data && rel.type !== "online");
      await Promise.all(media.map(async (rel) => (rel.data = Buffer.from(await readFile(rel.path)).toString("base64"))));
      await writeFile(path, await embedFonts(await applyTheme(await pptx.write({ outputType: "uint8array" }), look.theme)));
      const { theme, overlaps, leftovers, orphans } = await readDeck(path);
      return { path, theme, overlaps, leftovers, orphans };
    },
  };
}
$f_2271898e$, 'UTF8'), 16023, '2271898ef3e3dffa0923cf4392f541537e5f6ea01087dc568e8966b831661a39', true),
  ('scripts/embed-fonts.js', convert_to($f_167e041b$import { readdir, readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";

const DESIGN = "/workspace/design/";
const FONT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/font";
const SLOTS = { Regular: "regular", Bold: "bold", Italic: "italic", "Bold Italic": "boldItalic" };
const ORDER = ["regular", "bold", "italic", "boldItalic"];
const LATER = ["custShowLst", "photoAlbum", "custDataLst", "kinsoku", "defaultTextStyle", "modifyVerifier", "extLst"];
const FORBIDDEN = 0x0002 | 0x0200;
const USING = /^ppt\/(slides|slideLayouts|slideMasters|theme|charts|notesSlides)\/[^/]+\.xml$/;
const PRESENTATION = "ppt/presentation.xml";
const RELS = "ppt/_rels/presentation.xml.rels";
const TYPES = "[Content_Types].xml";

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const tag = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));

const join = (parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0);
  return out;
};

const little = (size) => (value) => {
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  if (size === 4) view.setUint32(0, value, true);
  else if (size === 2) view.setUint16(0, value, true);
  else view.setUint8(0, value);
  return out;
};
const [u8, u16, u32] = [1, 2, 4].map(little);

function tables(bytes, view) {
  const count = view.getUint16(4);
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [tag(bytes, 12 + 16 * index), view.getUint32(12 + 16 * index + 8)]));
}

function names(bytes, view, at) {
  const strings = at + view.getUint16(at + 4);
  const records = Array.from({ length: view.getUint16(at + 2) }, (_, index) => {
    const record = at + 6 + 12 * index;
    const [platform, encoding, language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((field) => view.getUint16(record + field));
    return { platform, encoding, language, id, raw: bytes.subarray(strings + offset, strings + offset + length) };
  });
  const rank = (record) => (record.platform === 3 ? (record.language === 0x0409 ? 0 : 1) : record.platform === 0 ? 2 : 3);
  return (id) => {
    const record = records.filter((entry) => entry.id === id && entry.platform !== 2 && (entry.platform !== 1 || entry.encoding === 0)).sort((a, b) => rank(a) - rank(b))[0];
    if (!record) return { text: "", utf16: new Uint8Array() };
    const units = record.platform === 1 ? [...record.raw] : Array.from({ length: record.raw.length >> 1 }, (_, index) => (record.raw[2 * index] << 8) | record.raw[2 * index + 1]);
    return { text: String.fromCharCode(...units), utf16: join(units.map(u16)) };
  };
}

function embeddedOpenType(font, view, os2, head, name) {
  const range = (from, count) => Array.from({ length: count }, (_, index) => u32(view.getUint32(from + 4 * index)));
  const strings = [1, 2, 5, 4].map((id) => name(id).utf16);
  const body = join([
    u32(font.length),
    u32(0x00020001),
    u32(0),
    font.subarray(os2 + 32, os2 + 42),
    u8(1),
    u8(view.getUint16(os2 + 62) & 1),
    u32(view.getUint16(os2 + 4)),
    u16(view.getUint16(os2 + 8)),
    u16(0x504c),
    ...range(os2 + 42, 4),
    ...(view.getUint16(os2) >= 1 ? range(os2 + 78, 2) : [u32(0), u32(0)]),
    u32(view.getUint32(head + 8)),
    u32(0), u32(0), u32(0), u32(0),
    ...strings.flatMap((string) => [u16(0), u16(string.length), string]),
    u16(0),
    u16(0),
    font,
  ]);
  return join([u32(body.length + 4), body]);
}

export function readFace(font) {
  if (font.length < 12 || tag(font, 0) === "OTTO") return null;
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const table = tables(font, view);
  if (table["OS/2"] === undefined || table.name === undefined || table.head === undefined || table.glyf === undefined) return null;
  const os2 = table["OS/2"];
  if (view.getUint16(os2 + 8) & FORBIDDEN) return null;
  const name = names(font, view, table.name);
  const slot = SLOTS[name(2).text];
  if (!slot) return null;
  return {
    typeface: name(1).text,
    slot,
    panose: [...font.subarray(os2 + 32, os2 + 42)].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase(),
    data: () => embeddedOpenType(font, view, os2, table.head, name),
  };
}

async function usedTypefaces(zip) {
  const parts = await Promise.all(zip.file(USING).map((file) => file.async("string")));
  return new Set(parts.flatMap((xml) => [...xml.matchAll(/typeface="([^"+][^"]*)"/g)].map((match) => match[1])));
}

async function designFaces() {
  const manifest = JSON.parse(await readFile(DESIGN + "manifest.json", "utf8").catch(() => '{"fonts":[]}'));
  const files = await Promise.all(manifest.fonts.filter((font) => font.embed).map((font) => readFile(DESIGN + font.file).catch(() => null)));
  return files.filter(Boolean).map((bytes) => readFace(new Uint8Array(bytes))).filter(Boolean);
}

function families(faces, used) {
  const chosen = new Map();
  for (const face of faces.filter((face) => used.has(face.typeface))) {
    const family = chosen.get(face.typeface) ?? { typeface: face.typeface, slots: {} };
    family.slots[face.slot] ??= face;
    chosen.set(face.typeface, family);
  }
  return [...chosen.values()].map((family) => ({ ...family, panose: (family.slots.regular ?? Object.values(family.slots)[0]).panose }));
}

const nextId = (rels) => Math.max(0, ...[...rels.matchAll(/Id="rId(\d+)"/g)].map((match) => Number(match[1]))) + 1;

function listing(family, ids) {
  const slots = ORDER.filter((slot) => family.slots[slot]).map((slot) => `<p:${slot} r:id="${ids.get(family.slots[slot])}"/>`);
  return `<p:embeddedFont><p:font typeface="${escape(family.typeface)}" panose="${family.panose}" charset="0"/>${slots.join("")}</p:embeddedFont>`;
}

function placeList(presentation, list) {
  const at = Math.min(...LATER.map((name) => presentation.search(new RegExp(`<p:${name}[\\s>/]`))).filter((index) => index >= 0), presentation.lastIndexOf("</p:presentation>"));
  const opened = presentation.slice(0, at).replace(/<p:presentation\b[^>]*>/, (open) => open.replace(/\s+(saveSubsetFonts|embedTrueTypeFonts)="[^"]*"/g, "").replace(/>$/, ' embedTrueTypeFonts="1">'));
  return opened + list + presentation.slice(at);
}

export async function embedFonts(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  const presentation = await zip.file(PRESENTATION)?.async("string");
  const rels = await zip.file(RELS)?.async("string");
  if (!presentation || !rels || /<p:embeddedFontLst\b/.test(presentation)) return bytes;
  const chosen = families(await designFaces(), await usedTypefaces(zip));
  const faces = chosen.flatMap((family) => ORDER.map((slot) => family.slots[slot]).filter(Boolean));
  if (!faces.length) return bytes;
  const first = nextId(rels);
  const ids = new Map(faces.map((face, index) => [face, `rId${first + index}`]));
  faces.forEach((face, index) => zip.file(`ppt/fonts/font${index + 1}.fntdata`, face.data()));
  const links = faces.map((face, index) => `<Relationship Id="${ids.get(face)}" Type="${FONT}" Target="fonts/font${index + 1}.fntdata"/>`).join("");
  zip.file(RELS, rels.replace("</Relationships>", `${links}</Relationships>`));
  zip.file(PRESENTATION, placeList(presentation, `<p:embeddedFontLst>${chosen.map((family) => listing(family, ids)).join("")}</p:embeddedFontLst>`));
  const types = await zip.file(TYPES).async("string");
  if (!/Extension="fntdata"/i.test(types)) zip.file(TYPES, types.replace(/(<Types\b[^>]*>)/, '$1<Default Extension="fntdata" ContentType="application/x-fontdata"/>'));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

export default async function () {
  const embedded = [];
  for (const name of (await readdir("/workspace")).filter((file) => /\.pptx$/i.test(file))) {
    const path = `/workspace/${name}`;
    const bytes = await readFile(path);
    const written = await embedFonts(bytes);
    if (written === bytes) continue;
    await writeFile(path, written);
    embedded.push(path);
  }
  return { embedded };
}
$f_167e041b$, 'UTF8'), 8132, '167e041b422c349abb1f1577522815bf86188c97cd795979b15f43ca5104527f', true),
  ('scripts/example-deck.js', convert_to($f_b5d4c847$import { newDeck } from "/workspace/skills/pptx/scripts/deck.js";

export default async function exampleDeck() {
  const deck = await newDeck({ title: "Client meeting 4", footer: "House Linden Lane" });
  const { pptx, look, frame, area, layout, source, columns, rows, inset } = deck;
  const { size, font, series } = look;
  const number = new Intl.NumberFormat(look.locale, { maximumFractionDigits: 0 });
  const signed = new Intl.NumberFormat(look.locale, { maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const label = Math.round((size.small + size.body) / 2);
  const top = 1.6;
  const stage = { ...area, y: top, h: area.y + area.h - top };

  const text = (slot, extra = {}) => ({ fontFace: font.body, fontSize: size[slot], color: "text", margin: 0, align: "left", valign: "top", ...extra });
  const heading = (slot, extra = {}) => text(slot, { fontFace: font.heading, color: "ink", ...extra });
  const put = (slide, content, box, options) => slide.addText(content, { ...box, ...options, isTextBox: true });
  const title = (slide, statement, after = "") =>
    slide.addText(after ? [{ text: statement }, { text: ` ${after}`, options: { color: "muted" } }] : statement, { placeholder: "title" });
  const box = (slide, { x, y, w, h }, kind) =>
    slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: kind === "filled" ? { color: "band" } : { type: "none" }, line: kind === "filled" ? { type: "none" } : { color: "lineStrong", width: 0.75 } });
  const rule = (slide, x, y, w, slot = "line") => slide.addShape(pptx.ShapeType.line, { x, y, w, h: 0, line: { color: slot, width: 0.75 } });
  const curve = (slide, from, to, arrow) => {
    const y = Math.min(from.y, to.y);
    const h = Math.max(Math.abs(to.y - from.y), 0.001);
    const w = to.x - from.x;
    const start = from.y - y;
    const end = to.y - y;
    slide.addShape(pptx.ShapeType.custGeom, {
      x: from.x, y, w, h,
      points: [{ x: 0, y: start }, { x: w, y: end, curve: { type: "cubic", x1: w / 2, y1: start, x2: w / 2, y2: end } }],
      line: { color: "lineStrong", width: 1, ...(arrow ? { endArrowType: "triangle" } : {}) },
    });
  };

  const [coverTitle, coverMeta] = columns(area, [7, 3], 0);
  layout("Cover", {
    objects: [
      { placeholder: { options: { name: "title", type: "title", ...coverTitle, y: 1.4, h: 1.9, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "meta", type: "body", ...coverMeta, y: 2.6, h: 0.7, ...text("small", { fontSize: label, color: "muted", align: "right", valign: "bottom" }) }, text: "" } },
    ],
  });
  layout("Content", {
    objects: [{ placeholder: { options: { name: "title", type: "title", x: area.x, y: area.y, w: area.w, h: 0.95, ...heading("title") }, text: "" } }],
  });
  const [closingTitle, closingNext] = columns(area, [6, 4], 0);
  layout("Closing", {
    objects: [
      { placeholder: { options: { name: "title", type: "title", ...closingTitle, y: 2.2, h: 1.1, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "next", type: "body", ...closingNext, y: 2.6, h: 0.7, ...text("small", { fontSize: label, align: "right", valign: "bottom" }) }, text: "" } },
    ],
  });

  pptx.addSection({ title: "Costs" });
  const cover = pptx.addSlide({ masterName: "Cover", sectionTitle: "Costs" });
  cover.addText([{ text: "Client meeting 4.", options: { breakLine: true } }, { text: "Costs, decisions, dates." }], { placeholder: "title" });
  cover.addText([{ text: "House Linden Lane", options: { breakLine: true } }, { text: "18.11.2026" }], { placeholder: "meta" });

  const budget = 412000;
  const estimate = 451000;
  const figures = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(figures, "The estimate is 9 % over budget.", "One reason.");
  const thirds = columns(stage, 3);
  [
    { value: number.format(budget), caption: "Budget, EUR net" },
    { value: number.format(estimate), caption: "Cost estimate, EUR net" },
    { value: signed.format(estimate - budget), caption: "Over budget, EUR net", tone: "accent" },
  ].forEach(({ value, caption, tone = "ink" }, index) => {
    const { x, w } = thirds[index];
    rule(figures, x, top + 0.7, w, "lineStrong");
    put(figures, value, { x, y: top + 0.9, w, h: 0.7 }, heading("cover", { color: tone }));
    put(figures, caption, { x, y: top + 1.65, w, h: 0.4 }, text("body", { color: "muted" }));
  });
  source(figures, "Cost estimate of 14.11.2026 against the budget of 12.03.2026, cost groups 300 to 500.");

  const overruns = [["Construction", 6500], ["Building services", 31000], ["Outdoor works", 1500]];
  const chart = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(chart, "Building services cause the overrun.");
  const [plot, aside] = columns(stage, [5.1, 3.1], 2 * frame.gap);
  chart.addChart(pptx.ChartType.bar, [{ name: "Over budget, EUR", labels: overruns.map(([name]) => name), values: overruns.map(([, value]) => value) }], {
    ...plot,
    barDir: "col", barGapWidthPct: 80,
    chartColors: overruns.map(([, value]) => (value === 31000 ? "accent" : series[0])),
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0", dataLabelColor: "ink", dataLabelFontSize: size.body,
    catAxisLabelFontSize: size.body, catAxisLineShow: true, valAxisHidden: true, valGridLine: { style: "none" }, showLegend: false,
  });
  put(chart, `${number.format(31000)} EUR`, { ...aside, y: top + 0.2, h: 0.7 }, heading("cover", { color: "accent" }));
  put(chart, "come from the heat pump the client asked for in place of a gas boiler.", { ...aside, y: top + 1, h: 1 }, text("body"));
  put(chart, "Construction and outdoor works each stay within 2 % of their budget.", { ...aside, y: top + 2.15, h: 0.8 }, text("body", { color: "muted" }));

  const groups = [
    ["300", "Construction", 289500, 296000],
    ["400", "Building services", 107500, 138500],
    ["500", "Outdoor works", 15000, 16500],
  ];
  const none = { type: "none" };
  const cell = (content, options = {}) => ({ text: content, options: { fontFace: font.body, fontSize: size.body, color: "text", valign: "middle", margin: [0, 0.1, 0, 0.1], border: [none, none, { type: "solid", pt: 0.75, color: "line" }, none], ...options } });
  const head = (content, align = "left") => cell(content, { fontFace: font.strong, color: "muted", fill: { color: "band" }, align, border: [none, none, none, none] });
  const total = (content, align = "left") => cell(content, { fontFace: font.strong, color: "ink", align, border: [{ type: "solid", pt: 1, color: "ink" }, none, none, none] });
  const table = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(table, "Three cost groups, one far over budget.");
  table.addTable(
    [
      [head("Group"), head("EUR net"), head("Budget", "right"), head("Estimate", "right"), head("Difference", "right")],
      ...groups.map(([code, name, planned, estimated]) => [
        cell(code, { color: "muted" }),
        cell(name),
        cell(number.format(planned), { align: "right" }),
        cell(number.format(estimated), { align: "right" }),
        cell(signed.format(estimated - planned), { align: "right", color: estimated - planned > 10000 ? "accent" : "text" }),
      ]),
      [total(""), total("Total"), total(number.format(budget), "right"), total(number.format(estimate), "right"), total(signed.format(estimate - budget), "right")],
    ],
    { x: area.x, y: top, w: area.w, colW: [1.1, 2.9, 1.6, 1.6, 1.6], rowH: 0.48 },
  );

  pptx.addSection({ title: "Decisions" });
  const flow = pptx.addSlide({ masterName: "Content", sectionTitle: "Decisions" });
  title(flow, "Three inputs decide the submission date.");
  const [needs, hub, opens] = columns({ ...stage, y: top + 0.45, h: 2.52 }, [2.6, 1.8, 2.6], 0.9);
  const middle = hub.y + hub.h / 2;
  const node = { ...hub, y: middle - 0.42, h: 0.84 };
  put(flow, "What it needs", { ...needs, y: top, h: 0.3 }, text("small", { fontSize: label, color: "muted" }));
  put(flow, "What it opens", { ...opens, y: top, h: 0.3 }, text("small", { fontSize: label, color: "muted" }));
  const inputs = rows(needs, 3, 0.18);
  [
    ["Window colour", "your choice, today"],
    ["Services offer", "your approval, today"],
    ["Structural design", "engineer, by 28.11."],
  ].forEach(([name, note], index) => {
    const { x, y, w, h } = inputs[index];
    box(flow, inputs[index], "filled");
    put(flow, name, { x: x + 0.18, y: y + 0.13, w: w - 0.36, h: 0.27 }, heading("body"));
    put(flow, note, { x: x + 0.18, y: y + 0.4, w: w - 0.36, h: 0.25 }, text("small", { fontSize: label, color: "muted" }));
    curve(flow, { x: x + w, y: y + h / 2 }, { x: node.x, y: middle });
  });
  flow.addShape(pptx.ShapeType.rect, { ...node, fill: { color: "ink" }, line: { type: "none" } });
  put(flow, "Submission 05.12.", node, heading("body", { color: "paper", align: "center", valign: "middle" }));
  const outputs = rows(opens, 3, 0.18);
  ["Building permit", "Tender documents", "Start on site"].forEach((name, index) => {
    const { x, y, w, h } = outputs[index];
    box(flow, outputs[index], "outlined");
    put(flow, name, { x: x + 0.18, y, w: w - 0.36, h }, heading("body", { valign: "middle" }));
    curve(flow, { x: node.x + node.w, y: middle }, { x, y: y + h / 2 }, true);
  });

  const cards = pptx.addSlide({ masterName: "Content", sectionTitle: "Decisions" });
  title(cards, "Two decisions are yours today.", "The third is ours.");
  const decisions = columns({ ...stage, y: top + 0.1, h: 2.5 }, 3);
  [
    { kicker: "Your decision", head: "Windows", body: `Oak costs ${number.format(4200)} EUR more than anthracite and is two weeks later.`, kind: "filled" },
    { kicker: "Your decision", head: "Services", body: `Accept ${number.format(138500)} EUR with the heat pump, as asked for on 02.10.`, kind: "filled" },
    { kicker: "Our part", head: "Submission", body: "We confirm 05.12.2026 to the authority once both are decided.", kind: "outlined" },
  ].forEach(({ kicker, head: name, body, kind }, index) => {
    const inner = inset(decisions[index], 0.2);
    box(cards, decisions[index], kind);
    put(cards, kicker, { ...inner, h: 0.3 }, text("small", { fontSize: label, color: "faint" }));
    put(cards, name, { ...inner, y: inner.y + 0.6, h: 0.45 }, heading("title"));
    put(cards, body, { ...inner, y: inner.y + 1.15, h: 1 }, text("body"));
  });

  const dates = [
    ["18.11.", "Client meeting", "today"],
    ["25.11.", "Decisions confirmed"],
    ["28.11.", "Structural calculations"],
    ["05.12.", "Submission", "deadline"],
    ["19.12.", "Check by the authority"],
  ];
  const timeline = pptx.addSlide({ masterName: "Content", sectionTitle: "Decisions" });
  title(timeline, "Five dates lead to the submission.");
  const axis = top + 1.55;
  const dot = 0.16;
  const stops = columns(area, dates.length, 0);
  rule(timeline, area.x, axis, area.w, "lineStrong");
  dates.forEach(([date, what, mark], index) => {
    const x = stops[index].x;
    const w = stops[index].w - 0.15;
    const tone = mark === "deadline" ? "accent" : "ink";
    timeline.addShape(pptx.ShapeType.ellipse, { x, y: axis - dot / 2, w: dot, h: dot, fill: { color: tone }, line: { type: "none" } });
    if (mark) put(timeline, mark, { x, y: axis - 1.15, w, h: 0.3 }, text("small", { fontSize: label, color: mark === "deadline" ? "accent" : "muted" }));
    put(timeline, date, { x, y: axis - 0.85, w, h: 0.6 }, heading("title", { color: tone, valign: "bottom" }));
    put(timeline, what, { x, y: axis + 0.25, w, h: 0.6 }, text("body"));
  });

  pptx.addSection({ title: "Next" });
  const next = pptx.addSlide({ masterName: "Content", sectionTitle: "Next" });
  title(next, "Eight steps follow the submission.");
  const steps = ["Completeness check", "Fire safety concept", "Tender for the shell", "Bids opened", "Award of the shell", "Building permit", "Site set-up", "Start on site"];
  const lines = columns({ ...stage, y: top + 0.2, h: 4 * 0.46 }, 2, 0.5).flatMap((column) => rows(column, 4, 0));
  steps.forEach((item, index) => {
    const { x, y, w, h } = lines[index];
    rule(next, x, y, w);
    put(next, String(index + 1), { x, y: y + 0.1, w: 0.45, h: 0.3 }, text("body", { color: "faint" }));
    put(next, item, { x: x + 0.45, y: y + 0.1, w: w - 0.45, h: 0.3 }, text("body"));
    if (index % 4 === 3) rule(next, x, y + h, w);
  });

  const closing = pptx.addSlide({ masterName: "Closing", sectionTitle: "Next" });
  closing.addText("Thank you.", { placeholder: "title" });
  closing.addText([{ text: "Next meeting", options: { breakLine: true, color: "muted" } }, { text: "02.12.2026, on site" }], { placeholder: "next" });
  closing.addNotes("Ask for the two decisions before closing.");

  return deck.save("Client-meeting.pptx");
}
$f_b5d4c847$, 'UTF8'), 12835, 'b5d4c8470accbca7c11f1168f16f4dca3c01b69eecaf21ebe12696044ba1ee8f', true),
  ('scripts/read.js', convert_to($f_5e62854d$import { readdir, readFile } from "node:fs/promises";
import JSZip from "jszip";

const LEFTOVER = /\{\{[^}]*\}\}|\bx{3,}\b|\blorem\b|\bipsum\b|\bTODO\b|\[insert/gi;
const EMU = 914400;
const TOUCH = 0.02;
const AVERAGE = 0.5;
const FULL = 0.75;
const LEADING = 1.2;
const SCRIPT = 2 / 3;
const HYPHEN = /[-\u2010\u2013\u2014]/;
const NOBREAK = /[\u00a0\u2007\u202f]/;
const DESIGN = "/workspace/design/";
const SHAPE = /<(\/?)p:(sp|grpSp|graphicFrame|pic|cxnSp)\b[^>]*?(\/?)>/g;
const PARAGRAPH = /<a:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:p>)/g;
const PIECE = /<a:(r|fld)\b[^>]*>([\s\S]*?)<\/a:\1>|<a:br\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:br>)/g;
const PAINT = /<a:(solidFill|gradFill|pattFill|blipFill)\b/;
const VERTICAL = { vert: 90, eaVert: 90, mongolianVert: 90, vert270: 270 };

const decode = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export const textOf = (xml) =>
  xml
    .split("</a:p>")
    .map((p) => decode(p.replace(/<[^>]+>/g, "")).trim())
    .filter(Boolean);

const topLevel = (xml) => {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (const match of xml.matchAll(SHAPE)) {
    if (match[3]) continue;
    if (!match[1] && depth++ === 0) start = match.index;
    if (match[1] && --depth === 0) parts.push({ tag: match[2], xml: xml.slice(start, match.index + match[0].length) });
  }
  return parts;
};

const pair = (xml, a, b) => {
  const match = xml.match(new RegExp(`<a:${a} x="(-?\\d+)" y="(-?\\d+)"\\s*/>\\s*<a:${b} cx="(\\d+)" cy="(\\d+)"`));
  return match && { x: +match[1], y: +match[2], w: +match[3], h: +match[4] };
};

const gridOf = (xml) => ({
  columns: [...xml.matchAll(/<a:gridCol\b[^>]*?\bw="(\d+)"/g)].map((match) => +match[1] / EMU),
  styled: /<a:tableStyleId>(?!\{2D5ABB26-0587-4C30-8999-92F81FD0307C\})/i.test(xml),
  rows: [...xml.matchAll(/<a:tr\b([^>]*)>([\s\S]*?)<\/a:tr>/g)].map(([, attrs, inner]) => ({
    h: (numeric(attrs, "h") ?? 0) / EMU,
    cells: [...inner.matchAll(/<a:tc\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:tc>)/g)].map(([, attrs, content = ""]) => {
      const [, props, paint = ""] = element(content, "tcPr") ?? [];
      return {
        across: numeric(attrs, "gridSpan") ?? 1,
        down: numeric(attrs, "rowSpan") ?? 1,
        merged: Boolean(flag(attrs, "hMerge") || flag(attrs, "vMerge")),
        body: content.match(/<a:txBody>[\s\S]*<\/a:txBody>/)?.[0],
        painted: PAINT.test(paint),
        frame: { lIns: numeric(props, "marL") ?? 91440, rIns: numeric(props, "marR") ?? 91440, tIns: numeric(props, "marT") ?? 45720, bIns: numeric(props, "marB") ?? 45720, anchor: attr(props, "anchor"), vert: attr(props, "vert") },
      };
    }),
  })),
});

const shapesOf = (xml, place = (box) => box) =>
  topLevel(xml).flatMap(({ tag, xml: part }) => {
    const head = part.split(/<p:txBody|<a:graphicData/)[0];
    const own = pair(head, "off", "ext");
    if (tag === "grpSp") {
      const inner = pair(head, "chOff", "chExt");
      const body = part.slice(part.indexOf("</p:grpSpPr>"));
      const scale = (value, total) => (total ? value / total : 1);
      return shapesOf(body.slice(0, body.lastIndexOf("</p:grpSp>")), (box) =>
        place({ x: own.x + (box.x - inner.x) * scale(own.w, inner.w), y: own.y + (box.y - inner.y) * scale(own.h, inner.h), w: box.w * scale(own.w, inner.w), h: box.h * scale(own.h, inner.h) }),
      );
    }
    const ph = head.match(/<p:ph\b([^>]*)>/)?.[1];
    const kind = /<a:tbl>/.test(part) ? "table" : /<c:chart\b/.test(part) ? "chart" : tag === "pic" ? "picture" : "shape";
    const body = part.match(/<p:txBody>[\s\S]*<\/p:txBody>/)?.[0];
    const xfrm = head.match(/<[ap]:xfrm\b([^>]*)>/)?.[1];
    return [{
      kind,
      text: textOf(part.match(/<p:txBody>[\s\S]*<\/p:txBody>|<a:tbl>[\s\S]*<\/a:tbl>/)?.[0] ?? "").join(" "),
      ph: ph && { type: (ph.match(/type="(\w+)"/)?.[1] ?? "body").replace("ctrTitle", "title"), idx: ph.match(/idx="(\d+)"/)?.[1] },
      body: kind === "shape" ? body : undefined,
      table: kind === "table" ? gridOf(part) : undefined,
      box: own && place(own),
      turn: own ? (numeric(xfrm, "rot") ?? 0) / 60000 + (kind === "shape" && flag(xfrm, "flipV") ? 180 : 0) : undefined,
    }];
  });

const matchIn = (list, ph) => list.find((other) => other.ph && (ph.idx ? other.ph.idx === ph.idx : other.ph.type === ph.type)) ?? list.find((other) => other.ph?.type === ph.type);

const fontTables = (view) =>
  Object.fromEntries(Array.from({ length: view.getUint16(4) }, (_, index) => {
    const at = 12 + 16 * index;
    return [String.fromCharCode(...[0, 1, 2, 3].map((byte) => view.getUint8(at + byte))), view.getUint32(at + 8)];
  }));

function glyphsOf(view, at) {
  const subtables = Array.from({ length: view.getUint16(at + 2) }, (_, index) => {
    const platform = view.getUint16(at + 4 + 8 * index);
    const offset = at + view.getUint32(at + 8 + 8 * index);
    return { unicode: platform === 0 || platform === 3, offset, format: view.getUint16(offset) };
  }).filter((entry) => entry.unicode);
  const twelve = subtables.find((entry) => entry.format === 12);
  if (twelve) {
    const groups = Array.from({ length: view.getUint32(twelve.offset + 12) }, (_, index) => [0, 4, 8].map((field) => view.getUint32(twelve.offset + 16 + 12 * index + field)));
    return (code) => {
      const group = groups.find(([first, last]) => code >= first && code <= last);
      return group ? group[2] + code - group[0] : 0;
    };
  }
  const four = subtables.find((entry) => entry.format === 4);
  if (!four) return () => 0;
  const segments = view.getUint16(four.offset + 6) / 2;
  const ends = four.offset + 14;
  const [starts, deltas, ranges] = [1, 2, 3].map((step) => ends + 2 * segments * step + 2);
  return (code) => {
    if (code > 0xffff) return 0;
    for (let segment = 0; segment < segments; segment++) {
      if (view.getUint16(ends + 2 * segment) < code) continue;
      const first = view.getUint16(starts + 2 * segment);
      if (first > code) return 0;
      const delta = view.getUint16(deltas + 2 * segment);
      const range = view.getUint16(ranges + 2 * segment);
      if (!range) return (code + delta) & 0xffff;
      const glyph = view.getUint16(ranges + 2 * segment + range + 2 * (code - first));
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
}

function advancesOf(bytes) {
  if (bytes.length < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const table = fontTables(view);
  if (["head", "hhea", "hmtx", "cmap"].some((name) => table[name] === undefined)) return null;
  const unit = view.getUint16(table.head + 18);
  const metrics = view.getUint16(table.hhea + 34);
  const glyph = glyphsOf(view, table.cmap);
  const known = new Map();
  return (code) => {
    if (!known.has(code)) {
      const id = glyph(code);
      known.set(code, id ? view.getUint16(table.hmtx + 4 * Math.min(id, metrics - 1)) / unit : AVERAGE);
    }
    return known.get(code);
  };
}

async function designFaces() {
  const manifest = JSON.parse(await readFile(DESIGN + "manifest.json", "utf8").catch(() => '{"fonts":[]}'));
  const faces = await Promise.all((manifest.fonts ?? []).map(async (font) => {
    const bytes = await readFile(DESIGN + font.file).catch(() => null);
    const advance = bytes && advancesOf(new Uint8Array(bytes));
    return advance && { office: String(font.office ?? font.family ?? "").toLowerCase(), weight: font.weight ?? 400, italic: font.style === "italic", advance };
  }));
  const chosen = new Map();
  return (typeface, bold, italic) => {
    const key = `${typeface}|${bold}|${italic}`;
    if (!chosen.has(key)) {
      const score = (face) => (face.italic === italic ? 0 : 1000) + Math.abs(face.weight - (bold ? 700 : 400));
      const named = faces.filter((face) => face?.office === typeface.toLowerCase()).sort((a, b) => score(a) - score(b));
      chosen.set(key, named[0]?.advance ?? (() => AVERAGE));
    }
    return chosen.get(key);
  };
}

const element = (xml, name) => xml?.match(new RegExp(`<a:${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</a:${name}>)`)) ?? null;
const attr = (attrs, name) => attrs?.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
const numeric = (attrs, name) => {
  const value = attr(attrs, name);
  return value === undefined ? undefined : Number(value);
};
const flag = (attrs, name) => {
  const value = attr(attrs, name);
  return value === undefined ? undefined : value === "1" || value === "true";
};

const merge = (low, high) => {
  const out = { ...low };
  for (const [key, value] of Object.entries(high ?? {})) {
    if (value === undefined) continue;
    out[key] = key === "run" ? merge(low?.run, value) : value;
  }
  return out;
};

const runOf = (found) =>
  found
    ? { sz: numeric(found[1], "sz"), b: flag(found[1], "b"), i: flag(found[1], "i"), spc: numeric(found[1], "spc"), baseline: numeric(found[1], "baseline"), cap: attr(found[1], "cap"), latin: found[2]?.match(/<a:latin\b[^>]*?typeface="([^"]*)"/)?.[1] }
    : {};

const spacing = (inner, name) => {
  const match = inner?.match(new RegExp(`<a:${name}>\\s*<a:spc(Pct|Pts) val="(-?\\d+)"`));
  return match ? { [match[1] === "Pct" ? "pct" : "pts"]: +match[2] } : undefined;
};

const paragraphOf = (found) => {
  if (!found) return {};
  const [, attrs, inner] = found;
  return {
    algn: attr(attrs, "algn"),
    marL: numeric(attrs, "marL"),
    indent: numeric(attrs, "indent"),
    lnSpc: spacing(inner, "lnSpc"),
    spcBef: spacing(inner, "spcBef"),
    spcAft: spacing(inner, "spcAft"),
    bullet: /<a:buNone\b/.test(inner ?? "") ? false : /<a:bu(Char|AutoNum|Blip)\b/.test(inner ?? "") ? true : undefined,
    run: runOf(element(inner, "defRPr")),
  };
};

const levelsOf = (xml) => Array.from({ length: 9 }, (_, index) => paragraphOf(element(xml, `lvl${index + 1}pPr`)));

const frameOf = (body) => {
  const found = element(body, "bodyPr");
  if (!found) return {};
  const fit = element(found[2], "normAutofit")?.[1];
  return {
    ...Object.fromEntries(["lIns", "tIns", "rIns", "bIns"].map((name) => [name, numeric(found[1], name)])),
    anchor: attr(found[1], "anchor"),
    vert: attr(found[1], "vert"),
    wrap: attr(found[1], "wrap"),
    scale: numeric(fit, "fontScale"),
    reduce: numeric(fit, "lnSpcReduction"),
  };
};

const STYLE = { title: "titleStyle", body: "bodyStyle", subTitle: "bodyStyle", obj: "bodyStyle" };

function atomsOf(inner, props, look) {
  const atoms = [];
  let sized = true;
  for (const [, tag, content = "", br = ""] of inner.matchAll(PIECE)) {
    const style = merge(props.run, runOf(element(tag ? content : br, "rPr")));
    const size = ((style.sz ?? 0) / 100) * look.scale;
    if (!tag) {
      atoms.push({ br: true, size });
      continue;
    }
    let text = decode(content.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/)?.[1] ?? "");
    if (/\S/.test(text) && !style.sz) sized = false;
    if (style.cap === "all" || style.cap === "small") text = text.toUpperCase();
    const glyph = size * (style.baseline ? SCRIPT : 1);
    const advance = look.face(look.typeface(style.latin), Boolean(style.b), Boolean(style.i));
    for (const char of text) {
      const space = /\s/.test(char) && !NOBREAK.test(char);
      const width = char === "\u00ad" ? 0 : ((char === "\t" ? 4 * advance(32) : advance(char.codePointAt(0))) * glyph + (style.spc ?? 0) / 100) / 72;
      const last = atoms.at(-1);
      if (last && !last.br && !last.closed && last.space === space) {
        last.widths.push(width);
        last.chars.push(char);
        last.size = Math.max(last.size, size);
      } else atoms.push({ space, widths: [width], chars: [char], size });
      atoms.at(-1).closed = HYPHEN.test(char);
    }
  }
  return sized ? atoms : null;
}

function linesOf(atoms, limit) {
  let line = { width: 0, trail: 0, size: 0, fresh: false, soft: false, words: [] };
  const lines = [line];
  const next = (soft) => {
    line.soft = soft;
    line = { width: 0, trail: 0, size: 0, fresh: soft, soft: false, words: [] };
    lines.push(line);
  };
  const place = (width, text, joined = false) => {
    line.width += line.trail + width;
    line.trail = 0;
    line.fresh = false;
    if (joined) line.words[line.words.length - 1] += text;
    else line.words.push(text);
  };
  for (const atom of atoms) {
    if (atom.br) {
      line.size = Math.max(line.size, atom.size);
      next(false);
      continue;
    }
    line.size = Math.max(line.size, atom.size);
    const width = atom.widths.reduce((sum, value) => sum + value, 0);
    if (atom.space) {
      if (!line.fresh) line.trail += width;
      continue;
    }
    if (line.width > 0 && line.width + line.trail + width > limit(lines.length - 1)) next(true);
    if (width <= limit(lines.length - 1)) {
      place(width, atom.chars.join(""));
      continue;
    }
    let joined = false;
    atom.widths.forEach((part, index) => {
      if (line.width > 0 && line.width + part > limit(lines.length - 1)) {
        next(true);
        joined = false;
      }
      line.size = Math.max(line.size, atom.size);
      place(part, atom.chars[index], joined);
      joined = true;
    });
  }
  return lines;
}

const lonely = (lines, room) =>
  lines
    .filter((line, index) => {
      const before = lines[index - 1];
      return before?.soft && !line.soft && line.words.length === 1 && before.width >= FULL * room(index - 1) && line.width < before.width / 2;
    })
    .map((line) => line.words[0]);

function flowOf(body, lists, frame, width, look) {
  const scaled = { ...look, scale: (frame.scale ?? 100000) / 100000 };
  const reduce = 1 - (frame.reduce ?? 0) / 100000;
  const rows = [];
  const orphans = [];
  let y = 0;
  let after = 0;
  for (const [, content = ""] of body.matchAll(PARAGRAPH)) {
    const own = element(content, "pPr");
    const props = [...lists.map((list) => list[Number(attr(own?.[1], "lvl") ?? 0)] ?? {}), paragraphOf(own)].reduce(merge, {});
    const atoms = atomsOf(content, props, scaled);
    if (!atoms) return null;
    const bullet = Boolean(props.bullet);
    const start = (index) => ((props.marL ?? 0) + (index === 0 && !bullet ? props.indent ?? 0 : 0)) / EMU;
    const wraps = frame.wrap !== "none";
    const lines = linesOf(atoms, (index) => (wraps ? width - start(index) + 1e-6 : Infinity));
    const empty = ((merge(props.run, runOf(element(content, "endParaRPr"))).sz ?? props.run?.sz ?? 1800) / 100) * scaled.scale;
    const height = (size) => (props.lnSpc?.pts !== undefined ? props.lnSpc.pts / 100 : LEADING * size * ((props.lnSpc?.pct ?? 100000) / 100000) * reduce) / 72;
    const gap = (space, size) => (space?.pts !== undefined ? space.pts / 100 : ((space?.pct ?? 0) / 100000) * size) / 72;
    const first = lines.find((line) => line.size)?.size || empty;
    const text = lines.flatMap((line) => line.words).join(" ");
    orphans.push(...lonely(lines, (index) => width - start(index)).map((word) => ({ word, text })));
    y += gap(props.spcBef, first);
    lines.forEach((line, index) => {
      const room = width - start(index);
      const span = (props.algn === "just" && line.soft) || props.algn === "dist" ? Math.max(room, line.width) : line.width;
      const left = props.algn === "ctr" ? start(index) + (room - span) / 2 : props.algn === "r" ? width - span : start(index);
      const lead = bullet && index === 0 && (props.algn ?? "l") === "l" ? Math.min(left, ((props.marL ?? 0) + (props.indent ?? 0)) / EMU) : left;
      const tall = height(line.size || empty);
      if (line.width > 0) rows.push({ left: lead, right: left + span, top: y, bottom: y + tall });
      y += tall;
    });
    after = gap(props.spcAft, first);
    y += after;
  }
  return { rows, orphans, total: y - after };
}

const sumOf = (values) => values.reduce((sum, value) => sum + value, 0);

const around = (points) => {
  const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]));
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

const turned = (ink, box, degrees = 0) => {
  const corners = [[ink.x, ink.y], [ink.x + ink.w, ink.y], [ink.x + ink.w, ink.y + ink.h], [ink.x, ink.y + ink.h]];
  if (!(degrees % 360)) return corners;
  const [cos, sin] = [Math.cos, Math.sin].map((of) => of((degrees * Math.PI) / 180));
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  return corners.map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
};

function inkOf(body, box, frame, lists, look) {
  const inset = (name, fallback) => (frame[name] ?? fallback) / EMU;
  const pad = { l: inset("lIns", 91440), t: inset("tIns", 45720), r: inset("rIns", 91440), b: inset("bIns", 45720) };
  const turn = VERTICAL[frame.vert];
  if (turn) {
    const across = { x: box.x + (box.w - box.h) / 2, y: box.y + (box.h - box.w) / 2, w: box.h, h: box.w };
    const sides = turn === 90 ? [pad.t, pad.r, pad.b, pad.l] : [pad.b, pad.l, pad.t, pad.r];
    const laid = inkOf(body, across, { ...frame, vert: undefined, ...Object.fromEntries(["lIns", "tIns", "rIns", "bIns"].map((name, index) => [name, sides[index] * EMU])) }, lists, look);
    return laid && { ink: laid.ink && around(turned(laid.ink, across, turn)), orphans: laid.orphans };
  }
  const inner = { x: box.x + pad.l, y: box.y + pad.t, w: box.w - pad.l - pad.r, h: box.h - pad.t - pad.b };
  const flow = flowOf(body, lists, frame, inner.w, look);
  if (!flow) return null;
  const { rows, orphans, total } = flow;
  const height = pad.t + total + pad.b;
  if (!rows.length) return { ink: null, orphans, height };
  const shift = frame.anchor === "b" ? inner.h - total : frame.anchor === "ctr" ? (inner.h - total) / 2 : 0;
  const x = Math.min(...rows.map((row) => row.left));
  const top = Math.min(...rows.map((row) => row.top));
  return {
    ink: {
      x: inner.x + x,
      y: inner.y + shift + top,
      w: Math.max(...rows.map((row) => row.right)) - x,
      h: Math.max(...rows.map((row) => row.bottom)) - top,
    },
    orphans,
    height,
  };
}

function setOf(shape, styles, bodies, look) {
  const unset = { ink: shape.box, orphans: [] };
  if (shape.kind !== "shape" || !shape.body || !shape.box || !shape.text) return unset;
  const frame = [...bodies, shape.body].map(frameOf).reduce(merge, {});
  const lists = [...styles, levelsOf(element(shape.body, "lstStyle")?.[2])];
  const laid = inkOf(shape.body, shape.box, frame, lists, look);
  return laid ? { ink: laid.ink, orphans: laid.orphans } : unset;
}

function tableOf(shape, styles, look) {
  const { columns, rows, styled } = shape.table;
  if (!shape.box) return { ink: null, orphans: [] };
  const cells = rows.flatMap((row, top) => row.cells.map((cell, column) => ({ ...cell, top, column, bottom: Math.min(top + cell.down, rows.length) - 1 }))).filter((cell) => !cell.merged);
  const width = (cell) => sumOf(columns.slice(cell.column, cell.column + cell.across));
  const set = (cell, box) => (cell.body ? inkOf(cell.body, box, cell.frame, [...styles, levelsOf(element(cell.body, "lstStyle")?.[2])], look) : { ink: null, height: 0 });
  const heights = rows.map((row) => row.h);
  for (const cell of [...cells].sort((a, b) => a.bottom - a.top - (b.bottom - b.top))) {
    const needs = set(cell, { x: 0, y: 0, w: width(cell), h: 0 })?.height ?? 0;
    const has = sumOf(heights.slice(cell.top, cell.bottom + 1));
    if (needs > has) heights[cell.bottom] += needs - has;
  }
  const inks = cells.map((cell) => {
    const box = { x: shape.box.x + sumOf(columns.slice(0, cell.column)), y: shape.box.y + sumOf(heights.slice(0, cell.top)), w: width(cell), h: sumOf(heights.slice(cell.top, cell.bottom + 1)) };
    return styled || cell.painted ? box : (set(cell, box) ?? { ink: box }).ink;
  });
  const corners = inks.filter(Boolean).flatMap(({ x, y, w, h }) => [[x, y], [x + w, y + h]]);
  return { ink: corners.length ? around(corners) : null, orphans: [] };
}

const inches = ({ x, y, w, h }) => ({ x: x / EMU, y: y / EMU, w: w / EMU, h: h / EMU });
const overlap = (a, b) => {
  const edges = [a, b].flatMap((outline) => outline.map((point, index) => [0, 1].map((axis) => outline[(index + 1) % outline.length][axis] - point[axis])));
  const axes = [[1, 0], [0, 1], ...edges.filter(([dx, dy]) => dx || dy).flatMap(([dx, dy]) => [[dx, dy], [-dy, dx]].map(([ux, uy]) => [ux / Math.hypot(dx, dy), uy / Math.hypot(dx, dy)]))];
  const along = (outline, [ux, uy]) => outline.map(([x, y]) => x * ux + y * uy);
  return Math.min(...axes.map((axis) => Math.min(Math.max(...along(a, axis)), Math.max(...along(b, axis))) - Math.max(Math.min(...along(a, axis)), Math.min(...along(b, axis)))));
};
const by = (amount) => ` by ${amount.toFixed(2)} in`;
const quote = (text) => {
  const words = text.split(/\s+/).filter(Boolean);
  return `"${words.slice(0, 4).join(" ")}${words.length > 4 ? " …" : ""}"`;
};
const nameOf = (shape) =>
  shape.frame ? `the footer ${quote(shape.text)}` : shape.ph?.type === "sldNum" ? "the page number" : shape.kind === "table" ? `the table ${quote(shape.text)}` : shape.kind === "chart" ? "a chart" : shape.text ? quote(shape.text) : `a ${shape.kind}`;
const reads = (shape) => shape.ink && (shape.text || shape.kind === "chart");

const overlapsOn = (number, shapes, frame, size) => {
  const own = shapes.filter(reads);
  const runs = own.flatMap((shape, index) =>
    [...own.slice(0, index), ...frame.filter(reads)]
      .filter((other) => overlap(shape.outline, other.outline) > TOUCH)
      .map((other) => (other.ph?.type !== "sldNum" && shape.ph?.type === "sldNum" ? [other, shape] : [shape, other]))
      .map(([a, b]) => `slide ${number}: ${nameOf(a)} runs into ${nameOf(b)}${by(overlap(a.outline, b.outline))}`),
  );
  const edges = shapes
    .filter((shape) => shape.ink)
    .map((shape) => {
      const { x, y, w, h } = shape.ink;
      const sides = { left: -x, top: -y, right: x + w - size.w, bottom: y + h - size.h };
      const past = Object.keys(sides).filter((side) => sides[side] > TOUCH);
      return past.length ? `slide ${number}: ${nameOf(shape)} runs past the slide's ${past.join(" and ")} edge${by(Math.max(...past.map((side) => sides[side])))}` : null;
    })
    .filter(Boolean);
  return [...runs, ...edges];
};

const chartsOf = (rels) =>
  [...rels.matchAll(/<Relationship\b[^>]*>/g)]
    .map(([tag]) => tag)
    .filter((tag) => /\bType="[^"]*\/chart"/.test(tag))
    .map((tag) => {
      const target = tag.match(/\bTarget="([^"]+)"/)?.[1] ?? "";
      return (target.startsWith("/") ? target.slice(1) : `ppt/slides/${target}`).replace(/[^/]+\/\.\.\//g, "");
    });

const chartText = (xml) => [
  ...new Set([
    ...textOf((xml.match(/<c:rich>[\s\S]*?<\/c:rich>/g) ?? []).join("")),
    ...[...xml.matchAll(/<c:(tx|cat)>([\s\S]*?)<\/c:\1>/g)].flatMap(([, , inner]) => [...inner.matchAll(/<c:v>([\s\S]*?)<\/c:v>/g)].map((value) => decode(value[1]).trim())),
  ]),
].filter(Boolean);

export async function readDeck(path) {
  const zip = await JSZip.loadAsync(await readFile(path));
  const number = (name) => Number(name.match(/(\d+)\.xml$/)[1]);
  const names = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => number(a) - number(b));
  const part = async (name) => (await zip.file(name)?.async("string")) ?? "";
  const relsOf = (name) => part(name.replace(/([^/]+)$/, "_rels/$1.rels"));
  const target = async (name, kind) => (await relsOf(name)).match(new RegExp(`${kind}s/(${kind}\\d+)\\.xml`))?.[1] ?? null;
  const parsed = async (name) => shapesOf(await part(name)).map((shape) => ({ ...shape, box: shape.box && inches(shape.box) }));
  const presentation = await part("ppt/presentation.xml");
  const sldSz = presentation.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/);
  const size = { w: +(sldSz?.[1] ?? 9144000) / EMU, h: +(sldSz?.[2] ?? 5143500) / EMU };
  const themeXml = await part("ppt/theme/theme1.xml");
  const themeFont = (kind) => themeXml.match(new RegExp(`<a:${kind}Font>\\s*<a:latin\\b[^>]*?typeface="([^"]*)"`))?.[1] ?? "";
  const fonts = { "+mj-lt": themeFont("major"), "+mn-lt": themeFont("minor") };
  const look = { face: await designFaces(), typeface: (latin) => fonts[latin ?? "+mn-lt"] ?? latin, scale: 1 };
  const defaults = levelsOf(presentation.match(/<p:defaultTextStyle>[\s\S]*?<\/p:defaultTextStyle>/)?.[0]);
  const measured = (shape, parents = [], master = "") => {
    const style = shape.ph && (master.match(new RegExp(`<p:${STYLE[shape.ph.type] ?? "otherStyle"}>[\\s\\S]*?</p:${STYLE[shape.ph.type] ?? "otherStyle"}>`))?.[0]);
    const lists = [defaults, ...(style ? [levelsOf(style)] : []), ...parents.map((parent) => levelsOf(element(parent.body, "lstStyle")?.[2]))];
    const laid = shape.table ? tableOf(shape, [defaults], look) : setOf(shape, lists, parents.map((parent) => parent.body), look);
    const outline = laid.ink && turned(laid.ink, shape.box, shape.turn);
    return { ...shape, ...laid, ink: outline && around(outline), outline };
  };
  const overlaps = [];
  const orphans = [];
  const leftovers = [];
  const slides = [];
  for (const name of names) {
    const xml = await zip.file(name).async("string");
    const rels = (await zip.file(name.replace("slides/", "slides/_rels/").replace(".xml", ".xml.rels"))?.async("string")) ?? "";
    const layout = rels.match(/slideLayouts\/(slideLayout\d+)\.xml/)?.[1] ?? null;
    const layoutName = `ppt/slideLayouts/${layout}.xml`;
    const masterName = `ppt/slideMasters/${await target(layoutName, "slideMaster")}.xml`;
    const [layoutShapes, masterShapes, masterXml] = [await parsed(layoutName), await parsed(masterName), await part(masterName)];
    const showsMaster = !/showMasterSp="0"/.test(await part(layoutName));
    const frame = [...layoutShapes, ...(showsMaster ? masterShapes : [])].filter((shape) => !shape.ph).map((shape) => measured({ ...shape, frame: true }));
    const shapes = (await parsed(name)).map((shape) => {
      if (!shape.ph) return measured(shape);
      const parents = [matchIn(masterShapes, shape.ph), matchIn(layoutShapes, shape.ph)].filter(Boolean);
      const placed = shape.box ? shape : parents.findLast((parent) => parent.box);
      return measured({ ...shape, box: placed?.box ?? null, turn: placed?.turn }, parents, masterXml);
    });
    overlaps.push(...overlapsOn(number(name), shapes, frame, size));
    orphans.push(...shapes.flatMap((shape) => shape.orphans).map(({ word, text }) => `slide ${number(name)}: ${quote(text)} leaves "${word}" alone on a line`));
    const text = textOf(xml);
    const labels = await Promise.all(chartsOf(rels).map(async (chart) => chartText(await part(chart))));
    leftovers.push(...([...text, ...labels.flat()].join("\n").match(LEFTOVER) ?? []));
    slides.push({ slide: number(name), layout, text, charts: (xml.match(/<c:chart\b/g) ?? []).length, tables: (xml.match(/<a:tbl>/g) ?? []).length, pictures: (xml.match(/<p:pic>/g) ?? []).length });
  }
  const designTheme = await readFile("/workspace/design/build/office-theme.xml", "utf8").catch(() => null);
  const theme = (await zip.file("ppt/theme/theme1.xml")?.async("string")) === designTheme;
  return { slides, theme, overlaps, orphans, leftovers };
}

export default async function () {
  const decks = (await readdir("/workspace")).filter((name) => /\.pptx$/i.test(name)).sort();
  return Object.fromEntries(await Promise.all(decks.map(async (name) => [name, await readDeck(`/workspace/${name}`)])));
}
$f_5e62854d$, 'UTF8'), 27517, '5e62854da1965415878948860f516b12125a5de2ac09304ba2324ea169e561da', true)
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
-- execute: 4 files, revision df9aba5efaa5fbd3fec456a36e91a3546f97ac4908a47e296a945643520e9b69
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'execute',
  $s_81572c0c$Computing a figure or making a file? Runs that work first time.$s_81572c0c$,
  $s_85a49977$# Running code with execute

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
and `"$s_85a49977$ || chr(65279) || $s_85a49977$"` before the text so Excel reads accented characters.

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
- File it into the project with `conversation_draft_file`
  (`body.path`: `/drafts/<Name>.<ext>`) only when the person asks. It takes
  .docx, .xlsx, .pptx, .pdf, .svg and .png. Submitting it for review is a
  separate call, `document-version-submit` through `call_operation`, which
  the person confirms.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).$s_85a49977$,
  $s_01174761${"agents":"researcher","title":"Computing and files"}$s_01174761$::jsonb,
  true, 'always', 'df9aba5efaa5fbd3fec456a36e91a3546f97ac4908a47e296a945643520e9b69', 'migration'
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
  ('SKILL.md', convert_to($f_55f6120d$---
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
and `"$f_55f6120d$ || chr(65279) || $f_55f6120d$"` before the text so Excel reads accented characters.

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
- File it into the project with `conversation_draft_file`
  (`body.path`: `/drafts/<Name>.<ext>`) only when the person asks. It takes
  .docx, .xlsx, .pptx, .pdf, .svg and .png. Submitting it for review is a
  separate call, `document-version-submit` through `call_operation`, which
  the person confirms.
- A figure in the file that came from a document keeps its citation in your
  answer. The file is your work, never a source.

## The office's template

When the person names a template (their letterhead, a .docx or .xlsx in the
project), pass it in `documents` and fill it, keeping its fonts, styles and
layout exactly. `docx` cannot open an existing file: fill a Word template with
`jszip` (`docx`), an Excel template with `exceljs` (`xlsx`).
$f_55f6120d$, 'UTF8'), 8376, '55f6120d22bc77e92f8338c2428e841ea650b77c69d205df22379930ea411c78', true),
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
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('document-design', 'a5d93d68c796de4a71aa0d24483c2ee6eeb0283d877b66df7e11e069b7618437', 2),
    ('docx', '8452f0eacc93fcda09ac74d39e4f3d03a56548154dd18803d9ab50fad62287c6', 9),
    ('xlsx', 'd931e7265c4922e837312c074b16efe09cf6469b26718ba55e85a3acb3c9111c', 7),
    ('pdf', 'cdb1f36b7376a34f85284f2d6c5ece2456960e77f7bb14b2ce0316d1a1639225', 14),
    ('pptx', '7849bfec8469919132da6738e3b8efa32473312aa88448420797a1b29df14d91', 8),
    ('execute', 'df9aba5efaa5fbd3fec456a36e91a3546f97ac4908a47e296a945643520e9b69', 4)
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
    RAISE EXCEPTION '0338 down: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
