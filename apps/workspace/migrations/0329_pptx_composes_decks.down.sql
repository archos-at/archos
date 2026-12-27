\set ON_ERROR_STOP on
-- Reverse 0329: pptx and document-design back to the folders 0326 seeded,
-- on the same rows. An edit made in Platform -> Skills after 0329 is
-- overwritten.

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
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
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
    RAISE EXCEPTION '0329 down: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
