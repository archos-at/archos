-- 0340: docx's charts.js gives chartImages, every chart as a PNG in one call.
-- On dev, after 0339, the agent drew its chart with toSvg but put the SVG into
-- Word with an empty 1x1 PNG as its fallback, skipping pngOf, which asked it to
-- drive the browser itself. chartImages([svg or { svg, alt }, ...]) launches
-- the browser, renders each SVG with build/print.css at twice its size and
-- returns PNG ImageRuns, so a chart shows in every program and in the
-- design system's faces. pngOf is gone; the Charts section names the one call.
--
-- Generated through `bff/skills/folder.ts` as 0339 was. An edit to docx
-- made in Platform -> Skills is overwritten.

-- docx: 8 files, revision 09899db993c782b26e2f0d9423d0dceb5dd783cbc2b2684fad827312a787166f
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'docx',
  $s_10afa705$Making or filling a Word file? Code Word opens first time, in the office's look.$s_10afa705$,
  $s_087adc3a$# A Word document

`docx` builds a new .docx; the person's template is filled in its XML with
`jszip`. Read `execute` first, and `document-design` before a document others
will read.

| Script | What it is |
|---|---|
| [`scripts/report.js`](scripts/report.js) | a complete document: title, caption, key figures, the finding, table with a total, bullets, footer with page x / y. Exports `wordDesign()`, `documentStyles(look)`, `table(look, rows, { widths, numeric, total })`, `figures(look, [[value, label], …])` (big numbers on the band) and `finding(look, label, text)` (the accent's one place) |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back: `paragraphs` (the first 40), `tables`, header and footer `parts`, `embeddedFonts`, `theme`, `placeholdersLeft` |
| [`scripts/template.js`](scripts/template.js) | fills the person's template; exports `escapeXml`, `PLACEHOLDER` |
| [`scripts/charts.js`](scripts/charts.js) | `chartImages([svg or { svg, alt }, …])`: every chart as a sharp PNG `ImageRun` in the design system's faces, one browser for all; its run puts two charts in a document |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with `{{DATE}}` split across runs; to try `template.js` on it, change its `/workspace/in/` path |

## The look: `wordDesign()`

`const look = await wordDesign()` reads `/workspace/design/`, the only source
of colour, face and size.

- `...documentStyles(look)` in the `Document` brings Title, Heading 1 to 3,
  Normal, Caption, `TableHead`, `TableText` and `TableTotal`, and the office
  template's styles when `design.json` names one. Style text through them; a run
  that needs its own size or colour takes it from a slot:
  `size: look.halfPoints("footer")` (half points), `color: look.color("faint")`
  (hex without `#`).
- `fonts: look.fonts` embeds the faces `manifest.json` marks `embed`.
- `properties: { page: look.page }` sets size and margins in twips;
  `look.width` is the text width.
- Numbers and dates through `Intl` for `look.locale`; every number with its
  unit.
- Write `await applyTheme(await Packer.toBuffer(doc))`, imported from
  `/workspace/skills/document-design/scripts/apply-theme.js`: it replaces
  `word/theme/theme1.xml` with the design system's.

## What breaks a .docx (docx 9.15)

- Lengths are twips (1 mm ≈ 56.7). Landscape takes the portrait size with
  `orientation: PageOrientation.LANDSCAPE`.
- Tables come from `table()`. One built by hand copies its borders,
  `tableHeader` and `cantSplit`, and needs `columnWidths` on the table and the
  same `width` on each cell, both `WidthType.DXA`, summing to the table width.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` paints it black.
- Put each line in its own `Paragraph`; a page break is a `PageBreak` inside
  one.
- Lists take a `numbering` config (`LevelFormat.BULLET`, `DECIMAL`), as in
  `report.js`.
- Headings are `HeadingLevel.HEADING_1` to `HEADING_3`, the styled levels, so
  the document has an outline.

## Charts

Word holds a chart as a picture, two bars as much as twenty: `toSvg` gives it
the design system's axis, series and faces, which bars built from table cells
lack. Read `document-design`'s `references/charts.md`, draw each chart with
`toSvg(spec)` from `/workspace/skills/document-design/scripts/chart.js`, and
pass them all to `chartImages` in one call: a PNG shows in every program that
opens the file, with the faces in it. Put each run in its own `Paragraph`.
Give each chart's key figures in the text too. When
`puppeteer.launch` fails with "no browser", write the document without the
charts, each chart as its own SVG beside it, and say so in one sentence.

## The person's template

It wins over the design system and keeps everything but its placeholders, its
theme included. Read
[`references/template.md`](references/template.md) before the run: Word splits
placeholders where a plain search misses them.

## Check it

Done when `read.js` on the file shows every heading, row and total of the
run's `value`, no `placeholdersLeft`, `embeddedFonts` counting the faces
marked `embed`, `theme: true` (`false` for the person's template, which keeps
its own), and page 1 was looked at once (`document-design`).$s_087adc3a$,
  $s_88e3b433${"agents":"researcher","title":"Word documents"}$s_88e3b433$::jsonb,
  true, 'always', '09899db993c782b26e2f0d9423d0dceb5dd783cbc2b2684fad827312a787166f', 'migration'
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
  ('SKILL.md', convert_to($f_f526940c$---
name: docx
description: Making or filling a Word file? Code Word opens first time, in the office's look.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: Word documents
---

# A Word document

`docx` builds a new .docx; the person's template is filled in its XML with
`jszip`. Read `execute` first, and `document-design` before a document others
will read.

| Script | What it is |
|---|---|
| [`scripts/report.js`](scripts/report.js) | a complete document: title, caption, key figures, the finding, table with a total, bullets, footer with page x / y. Exports `wordDesign()`, `documentStyles(look)`, `table(look, rows, { widths, numeric, total })`, `figures(look, [[value, label], …])` (big numbers on the band) and `finding(look, label, text)` (the accent's one place) |
| [`scripts/read.js`](scripts/read.js) | reads a .docx back: `paragraphs` (the first 40), `tables`, header and footer `parts`, `embeddedFonts`, `theme`, `placeholdersLeft` |
| [`scripts/template.js`](scripts/template.js) | fills the person's template; exports `escapeXml`, `PLACEHOLDER` |
| [`scripts/charts.js`](scripts/charts.js) | `chartImages([svg or { svg, alt }, …])`: every chart as a sharp PNG `ImageRun` in the design system's faces, one browser for all; its run puts two charts in a document |
| [`scripts/sample-letterhead.js`](scripts/sample-letterhead.js) | writes `/workspace/Letterhead.docx` with `{{DATE}}` split across runs; to try `template.js` on it, change its `/workspace/in/` path |

## The look: `wordDesign()`

`const look = await wordDesign()` reads `/workspace/design/`, the only source
of colour, face and size.

- `...documentStyles(look)` in the `Document` brings Title, Heading 1 to 3,
  Normal, Caption, `TableHead`, `TableText` and `TableTotal`, and the office
  template's styles when `design.json` names one. Style text through them; a run
  that needs its own size or colour takes it from a slot:
  `size: look.halfPoints("footer")` (half points), `color: look.color("faint")`
  (hex without `#`).
- `fonts: look.fonts` embeds the faces `manifest.json` marks `embed`.
- `properties: { page: look.page }` sets size and margins in twips;
  `look.width` is the text width.
- Numbers and dates through `Intl` for `look.locale`; every number with its
  unit.
- Write `await applyTheme(await Packer.toBuffer(doc))`, imported from
  `/workspace/skills/document-design/scripts/apply-theme.js`: it replaces
  `word/theme/theme1.xml` with the design system's.

## What breaks a .docx (docx 9.15)

- Lengths are twips (1 mm ≈ 56.7). Landscape takes the portrait size with
  `orientation: PageOrientation.LANDSCAPE`.
- Tables come from `table()`. One built by hand copies its borders,
  `tableHeader` and `cantSplit`, and needs `columnWidths` on the table and the
  same `width` on each cell, both `WidthType.DXA`, summing to the table width.
- Shade a cell with `ShadingType.CLEAR` and a `fill`; `SOLID` paints it black.
- Put each line in its own `Paragraph`; a page break is a `PageBreak` inside
  one.
- Lists take a `numbering` config (`LevelFormat.BULLET`, `DECIMAL`), as in
  `report.js`.
- Headings are `HeadingLevel.HEADING_1` to `HEADING_3`, the styled levels, so
  the document has an outline.

## Charts

Word holds a chart as a picture, two bars as much as twenty: `toSvg` gives it
the design system's axis, series and faces, which bars built from table cells
lack. Read `document-design`'s `references/charts.md`, draw each chart with
`toSvg(spec)` from `/workspace/skills/document-design/scripts/chart.js`, and
pass them all to `chartImages` in one call: a PNG shows in every program that
opens the file, with the faces in it. Put each run in its own `Paragraph`.
Give each chart's key figures in the text too. When
`puppeteer.launch` fails with "no browser", write the document without the
charts, each chart as its own SVG beside it, and say so in one sentence.

## The person's template

It wins over the design system and keeps everything but its placeholders, its
theme included. Read
[`references/template.md`](references/template.md) before the run: Word splits
placeholders where a plain search misses them.

## Check it

Done when `read.js` on the file shows every heading, row and total of the
run's `value`, no `placeholdersLeft`, `embeddedFonts` counting the faces
marked `embed`, `theme: true` (`false` for the person's template, which keeps
its own), and page 1 was looked at once (`document-design`).
$f_f526940c$, 'UTF8'), 4473, 'f526940ca9a490ca0ede5a3805676d9edf5f5c042bf9bd96f6bf649b2a9bcf6a', true),
  ('references/template.md', convert_to($f_c0a873ba$# Filling a Word template

`scripts/template.js` does all of this; change its `values` and paths.

- Placeholders sit in `word/document.xml`, `word/header*.xml` and
  `word/footer*.xml`: replace in all of them.
- Word splits runs where formatting, proofing or a revision changed, so
  `{{DATE}}` can read `{{DA</w:t></w:r><w:r><w:t>TE}}`. `PLACEHOLDER` matches
  across the tags; replace the whole match. It, `left` and `read.js`'s
  `placeholdersLeft` know only `{{NAME}}` in capitals: adapt all three to
  another form.
- Change only the text, each value through `escapeXml`; the rest of the XML
  stays byte for byte.
- Placeholder names unknown? Read the template first with `read.js` on
  `/workspace/in/<template>`. A template without placeholders: ask the person
  where each value goes.
- `template.js` returns `replaced` and `left`; name every left placeholder in
  the answer.
$f_c0a873ba$, 'UTF8'), 887, 'c0a873ba7341cd249bbd7de08ef37c38f4d45480bdbdb95e51f78d24c2d61a68', true),
  ('scripts/charts.js', convert_to($f_6040b9dc$import { readFile, writeFile } from "node:fs/promises";
import puppeteer from "@cloudflare/puppeteer";
import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";
import { toSvg } from "/workspace/skills/document-design/scripts/chart.js";
import { documentStyles, wordDesign } from "/workspace/skills/docx/scripts/report.js";

const charts = [
  { title: "The cost estimate is 39.000 EUR over the budget", note: "EUR net", values: [["Budget", 412000], ["Estimate", 451000], ["Calculation", 448500]] },
  { title: "The ground floor holds the most area", note: "m² net floor area", values: [["Basement", 96.4], ["Ground", 142.8], ["First", 138.2], ["Attic", 74.5]] },
];

export async function chartImages(items) {
  const css = await readFile("/workspace/design/build/print.css", "utf8");
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 2 });
    const runs = [];
    for (const item of items) {
      const { svg, alt } = typeof item === "string" ? { svg: item } : item;
      await page.setContent(`<style>${css}</style><body style="margin:0">${svg}</body>`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const element = await page.$("svg");
      const { width, height } = await element.boundingBox();
      runs.push(new ImageRun({
        type: "png",
        data: await element.screenshot({ type: "png" }),
        transformation: { width: Math.round(width), height: Math.round(height) },
        ...(alt ? { altText: { name: alt, title: alt, description: alt } } : {}),
      }));
    }
    return runs;
  } finally {
    await browser.close();
  }
}

export default async function () {
  const look = await wordDesign();
  const svgs = [];
  for (const { note, values } of charts) {
    svgs.push(await toSvg({
      width: 420, height: 200,
      data: { values: values.map(([label, value]) => ({ label, value })) },
      mark: { type: "bar" },
      encoding: {
        x: { field: "label", type: "nominal", sort: null, title: null, axis: { labelAngle: 0 } },
        y: { field: "value", type: "quantitative", title: note, axis: { format: ",.0f" } },
      },
    }));
  }
  const images = await chartImages(svgs.map((svg, i) => ({ svg, alt: charts[i].title })));
  const blocks = charts.flatMap(({ title }, i) => [
    new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(title)] }),
    new Paragraph({ children: [images[i]] }),
  ]);

  const doc = new Document({
    ...documentStyles(look),
    fonts: look.fonts,
    sections: [{ properties: { page: look.page }, children: [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun("Project figures")] }), ...blocks] }],
  });
  await writeFile("/workspace/Project-figures.docx", await applyTheme(await Packer.toBuffer(doc)));
  return { file: "/workspace/Project-figures.docx", charts: charts.length };
}
$f_6040b9dc$, 'UTF8'), 3086, '6040b9dc7b0145bf82ed5e1e12d427bc343262b9dccd8a5d999093c1828467a1', true),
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
  ('scripts/report.js', convert_to($f_7f4de08c$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, LevelFormat, Packer, PageNumber,
  Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import { applyTheme } from "/workspace/skills/document-design/scripts/apply-theme.js";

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
    face: { heading: styles.default.title.run.font, strong: styles.paragraphStyles.find(({ id }) => id === "TableTotal").run.font },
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

const NONE = { style: BorderStyle.NONE, size: 0, color: "auto" };
const OPEN = { top: NONE, left: NONE, right: NONE, bottom: NONE, insideHorizontal: NONE, insideVertical: NONE };

export function figures(look, pairs) {
  const width = Math.floor(look.width / pairs.length);
  const inset = twips(5);
  return new Table({
    width: { size: look.width, type: WidthType.DXA },
    columnWidths: pairs.map(() => width),
    borders: OPEN,
    rows: [new TableRow({
      cantSplit: true,
      children: pairs.map(([value, label], c) => new TableCell({
        width: { size: width, type: WidthType.DXA },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: look.color("band") },
        margins: { top: twips(4), bottom: twips(4), left: c === 0 ? inset : twips(3), right: c === pairs.length - 1 ? inset : twips(3) },
        borders: { top: NONE, left: NONE, right: NONE, bottom: NONE },
        children: [
          new Paragraph({ style: "TableText", children: [new TextRun({ text: String(value), font: look.face.heading, size: look.halfPoints("figure"), color: look.color("ink") })] }),
          new Paragraph({ style: "TableText", children: [new TextRun({ text: label, size: look.halfPoints("small"), color: look.color("muted") })] }),
        ],
      })),
    })],
  });
}

export function finding(look, label, text) {
  return new Paragraph({
    spacing: { before: 280, after: 280 },
    indent: { left: twips(4) },
    border: { left: { style: BorderStyle.SINGLE, size: 12, color: look.color("accent"), space: 9 } },
    children: [
      new TextRun({ text: `${label}  `, font: look.face.strong, color: look.color("accent") }),
      new TextRun(text),
    ],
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
        figures(look, [[`${area.format(total)} m²`, "Usable floor area"], [rooms.length, "Rooms on two storeys"], ["05.12.2026", "Services offer due"]]),
        finding(look, "Decision", "The client accepts the building services offer by 05.12.2026, or the heat pump moves to the next tender."),
        new Paragraph({ children: [new TextRun("A two-storey timber house on a concrete basement slab, with a heat pump and underfloor heating. The client still has to decide the window colour.")] }),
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
$f_7f4de08c$, 'UTF8'), 9076, '7f4de08c22765b785f754d4d11627ada29d8816b0291b0e1f9b7562f633e1858', true),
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
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('docx', '09899db993c782b26e2f0d9423d0dceb5dd783cbc2b2684fad827312a787166f', 8)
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
    RAISE EXCEPTION '0340: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
