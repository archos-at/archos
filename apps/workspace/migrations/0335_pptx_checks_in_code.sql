-- 0335: deck.js holds what the pptx skill said in rules, and the skill
-- ends on completion criteria. A slip with one meaning is made right: a slide
-- without a layout takes Page, colW scales to the table's w, "column" is a bar
-- chart, a negative shadow offset or box size turns, a combo on a second axis
-- gets its axes, a control character becomes a line break, a picture by path
-- is read from the run's files, an option left undefined is skipped. What has
-- no one meaning throws with the fix: an unknown colour, layout, placeholder,
-- section, shape or chart type, alpha in a colour, a layout defined twice,
-- stacked bars labelled outEnd, autoPage, an SVG or a web address as a
-- picture. Placeholders sit top left, charts start in the design system's
-- faces, colours and grid, a cell margin is in points, and "&" in a layout
-- name or company is escaped. save() returns what it measured: overlaps
-- (rotated text, tables by their rows), leftover placeholder text (chart text
-- too) and orphans (a last line of one word). columns(),
-- rows() and inset() split a box, and the slide's margins and gap are the
-- design system's slide slot when it has one. document-design and the pptx
-- skill let a chart take the colours of a convention the reader reads as
-- meaning (existing, demolished and new work, energy classes, status), as the
-- brand default's README now says.
--
-- Generated through `bff/skills/folder.ts` as 0334 was: the folder is
-- validated as a platform skill, and name, description, metadata, body and
-- `revision` are what folder.ts derives. An edit to pptx or
-- document-design made in Platform -> Skills is overwritten.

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
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('pptx', '7849bfec8469919132da6738e3b8efa32473312aa88448420797a1b29df14d91', 8),
    ('document-design', 'a5d93d68c796de4a71aa0d24483c2ee6eeb0283d877b66df7e11e069b7618437', 2)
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
    RAISE EXCEPTION '0335: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
