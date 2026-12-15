-- 0329: the pptx skill teaches composing a deck instead of handing over a
-- grid and three slide functions. It carries what makes a slide good
-- (sentence titles, whitespace, one idea, something to look at on every
-- slide, colour with restraint), how each design system slot reads on a
-- slide, the pptxgenjs pitfalls, changing a deck through its XML, and looking
-- at every slide with `look` before the deck is handed over. scripts/deck.js
-- is plumbing only (the design system, the theme and faces, footer and page
-- numbers on every layout); scripts/example-deck.js is an example deck, which
-- deck.js still writes when run as a script.
--
-- Generated through `bff/skills/folder.ts` as 0326 was: the folder is
-- validated as a platform skill (country check included), and name,
-- description, metadata, body and `revision` are what folder.ts derives.
-- An edit to pptx made in Platform -> Skills is overwritten.

-- pptx: 7 files, revision 4717b022e9d387e9bc187b12b423e51c7ae94ede1f99a7a3a7b6c49f632182f3
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'pptx',
  $s_fa5785d8$Making a PowerPoint deck? Slides people respect, one idea each, composed in the office's design system and looked at slide by slide.$s_fa5785d8$,
  $s_d5cbecc8$# A PowerPoint deck

An architect judges a deck slide by slide, in the first seconds, before reading
a word. A grey title over three bullets on white gets rebuilt by hand. The goal:
the person presents the deck as the office's own without touching it.

You compose every slide yourself. This skill is what you need to know to do it
well: how the design system reads on a slide, what makes a slide good, what
breaks a file, and how to check the result. `pptxgenjs` builds new decks; to
change a deck someone sent, read [`references/editing.md`](references/editing.md).
Read `execute` first in this conversation, and `document-design` before a deck
others will see.

| Script | What it is |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | plumbing to import: `slideDesign()` reads the design system; `newDeck()` starts a deck with the theme, the faces, the footer and page numbers on every layout, and `save()` writes it with the theme in |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the design system's theme into a finished file |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: every slide's layout, text, charts, tables and pictures in order, whether the design system's theme is in, and leftover placeholder text |
| [`scripts/example-deck.js`](scripts/example-deck.js) | an example deck, one way among many: read it for the calls, never as the layouts to use |

## The design system on a slide

Every run holds the office's design system at `/workspace/design/`. Read it
before the first slide: `README.md` holds the office's rules, and every slot in
`design.json` carries a `usage` line that says what it is for (`look.design`
after `slideDesign()`). Compose from what they say. `slideDesign()` hands you
the values for pptxgenjs: `color(slot)` as six hex digits, `series`, `size`
(the points of `design.json`'s `type.slide`), `font` and `locale`. Take no
colour or face from anywhere else. A template or a look the person hands over
wins over all of it.

| Slot | On a slide |
|---|---|
| `paper` | the ground of almost every slide |
| `ink` | titles, key figures, the filled node of a diagram; as a ground, the one slide that must stand apart |
| `text` | running text |
| `muted` | labels, the second clause of a title, the quieter half of a statement |
| `faint` | the small label above a card or column, the page number |
| `line` | hairlines between list items and table rows |
| `lineStrong` | the outline of a card, a connector, an axis or a timeline |
| `band` | a filled card or panel, a table head |
| `accent` | what the reader should see first: the figure that matters, the bar to look at, the deadline |
| `accentSoft` | the ground under that one card, row or panel |
| `series` | chart series in order, and colours for categories |

- **Colour, with restraint.** A deck need not be black and white: `accent`,
  `accentSoft` and `series` may carry colour wherever it helps the reader, on
  slides more freely than the README allows on pages. Paper and ink carry the
  deck; colour marks one thing per slide and never decorates.
- **Type sizes are anchors**: `size.cover` (the cover's title, key figures),
  `size.section` (a statement, a divider), `size.title`, `size.body` and
  `size.small` (the footer, the page number). A role that falls between two
  anchors takes a size between them: a label that must be read across the room
  sits between `small` and `body` (`Math.round((size.small + size.body) / 2)`),
  since `small` is too small for anything but the footer. Use few sizes, the
  same one for the same role on every slide, and none outside the anchors.
  Hierarchy comes from contrast: a figure at `cover` over a label reads at
  once, a title at `title` over text at `body` does too. Text people must read
  stays at `body`: cut words, widen the box or split the slide before you
  shrink it.
- **Faces** are named by weight: `font.heading` for titles and figures,
  `font.body` for text, `font.strong` for a table head or a label that needs
  weight. Each weight is its own static face with its own Office name, so
  `bold: true` makes PowerPoint smear a fake bold over the regular one. A deck
  names its faces and embeds none: a computer without them shows the
  fallback.
- **Numbers and dates** through `Intl` for `locale`, each with its unit.
- **A template.** `design.json`'s `templates.pptx`, when set, is the office's
  .potx. `pptxgenjs` cannot open it: `slideDesign()` reads its theme as
  `theme`, which `save()` writes in place of the compiled one. Say in one
  sentence that its layouts were not used.

## The deck

- **One idea per slide.** A slide that needs two titles is two slides.
- **Built toward what the meeting is for**: a decision, agreement, the next
  dates. The main message first, then what the reader must decide, then the
  evidence, then the next steps. A short deck needs no agenda; a long one gets a
  divider per section.
- **Live or read alone.** A deck presented live carries few words and large
  figures. One sent ahead has to tell its story by itself, so it carries more
  text, still one idea per slide. Analysis leans on tables and charts.
- **Sized to the talk**: about two minutes per slide, with time left for
  questions.
- **Sections**: `pptx.addSection({ title })` before a section's first slide,
  and `sectionTitle` on every `addSlide` after it; a slide without one lands
  in a stray "Default" section.

## A slide people respect

- **The title is a sentence, with its full stop**: "The estimate is 9 % over
  budget." rather than "Costs". A second clause in `muted` may follow it, as a
  second run of the same text: what follows from it, or what comes next.
- **The title stands still.** Every content slide sets it at the same x, y,
  face and size, and the content starts at the same height. A placeholder on a
  layout keeps it there. A cover, a divider or a closing slide may place it
  elsewhere.
- **Whitespace carries the slide.** Margins of at least 0.5 in, one gap
  (0.3 in or 0.5 in) used everywhere, and content that leaves air: a slide two
  thirds full looks considered, a full one crammed. A text column reads best
  at half to two thirds of the slide's width.
- **Size every box for its words before you look.** A line of a sans face at
  `size` points holds about `144 / size` characters per inch of width (26 pt:
  5.5, 16 pt: 9) and is about `size / 60` in tall. A title of 50 characters at
  26 pt needs 9 in; a card head of 13 characters at 26 pt needs 2.4 in. Shorten
  the words before the box overflows, and never leave one word alone on a
  title's second line.
- **Every slide has something to look at**: a figure, a diagram, a chart, a
  table, cards, a timeline, a plan or photo the person supplied. Title and
  bullets alone is the slide nobody remembers.
- **Vary the form** from slide to slide, and repeat one motif across the deck
  (hairline rules, filled against outlined boxes, an ink node).
- **Left-aligned** titles and text; numbers right-aligned in a table.
- **A footer on every slide**: the office's name (or the project's) small at the
  bottom left, the page number at the bottom right. `newDeck()` puts both on
  every layout it makes.

Forms that work, each composed for its content, none a template:

- **Key figures**: two to four figures at `size.cover` in `font.heading`, each
  with a short label in `muted` below it; the one that decides in `accent`.
- **Cards**: a small label in `muted` or `faint` at the top, the content below it: a
  statement, a figure, two lines of text. A filled card (`band`) beside an
  outlined one (`lineStrong`) tells two kinds apart: what is, what we propose.
  Square corners, no shadow.
- **A diagram from native shapes**: what goes in on the left, one filled `ink`
  node in the middle with its name in `paper`, what comes out on the right,
  connectors in `lineStrong` between them, a small `faint` label above each
  column. Shapes the
  office can still edit, never a picture of a diagram: rectangles,
  `ShapeType.line` with `endArrowType: "triangle"`, a curved connector as a
  `custGeom` whose second point carries `curve: { type: "cubic", x1, y1, x2, y2 }`.
- **A numbered list** in one or two columns, each item on a hairline, its
  number in `faint`: calmer than bullets, and two columns hold eight items.
- **A comparison**: two columns with the same rows, the difference in `accent`.
- **A process or timeline**: a hairline with a dot per step, the date above,
  the step below; today or the deadline in `accent`.
- **A table**: head on `band`, hairlines between rows, a rule in `ink` over the
  total, the unit in the head.
- **A chart with its point beside it**: the native chart on one side, the
  takeaway at `size.title` or larger on the other; the bar that matters in
  `accent`, the others in `series`.
- **A statement**: one sentence at `size.section`, alone. For a conclusion or a
  divider.
- **A picture** the person supplied (plan, photo, rendering) across one half of
  the slide, edge to edge, the text on the other half.
- **The cover**: the title large and left, a second sentence if it helps, the
  project and date small. **The closing slide**: one word or one line, large,
  with whatever the reader needs next small beside it.

What stays out, because each makes a deck look generated:

- A line under a title; a coloured bar across the top or bottom; a stripe down
  one edge of the slide or of a card.
- Centred body text; a title that sits somewhere else on the next slide.
- The same layout three slides running; one designed slide among plain ones.
- Icons, emoji and pictures nobody supplied; gradients, shadows, rounded
  corners, 3D charts.
- Low contrast: light on light, dark on dark. `muted` on `band` is the lowest
  that still reads.
- Text that leaves its box or is cut off; a word, or a figure and its unit,
  broken across two lines.

## Theme, layouts, placeholders

A deck built on layouts can be changed in one place and edited in PowerPoint
without a fight.

1. `newDeck({ title, footer })` sets 16:9, the theme's heading and body faces,
   and a blank layout `Page` with the footer and page number. `area` is the
   part of the slide that is free of them. `layout(name, { background, objects })`
   makes another layout with the same footer and number: one per kind of frame
   you use (content with a title, statement, cover). `defineSlideMaster` makes a
   layout under the deck's one master.
2. A layout's text regions are placeholders:
   `{ placeholder: { options: { name: "title", type: "title", x, y, w, h, fontFace, fontSize, color, align: "left", valign: "top", margin: 0 }, text: "" } }`.
   Without `align: "left"` a placeholder centres its text.
3. Fill one by name, `slide.addText("…", { placeholder: "title" })`, with no
   position, size or colour; runs (`[{ text, options }]`) style a part. A
   misspelt `placeholder` or `masterName` fails silently: a text box at the top
   left, or the blank layout. Only title, body and chart placeholders fill by
   name alone; `addImage` and `addTable` into one take its x and y but need `w`
   and `h`.
4. Compose the rest on top, slide by slide: shapes, text boxes, tables, charts.
5. `await deck.save("Name.pptx")` writes `/workspace/Name.pptx` with the design
   system's theme in, so PowerPoint's pickers offer its colours and faces.
   `pptx.SchemeColor` follows that theme too, but it knows only `ink`, `paper`,
   `text`, `band`, `accent` and the series; hex from `color(slot)` knows every
   slot.

## What breaks a .pptx (pptxgenjs 4.0)

- **The slide is 10 × 5.625 in** (`LAYOUT_16x9`, set before the first slide).
  Every x, y, w, h is inches; a shape past the edge is written off the slide,
  not clamped.
- **Colours are six hex digits** without `#` and without alpha: either
  corrupts the file. See-through is `transparency` (0 to 100) on a fill or an
  image; `opacity` works on shadows only.
- **A fresh options object for every `add…` call**: the library converts the
  one you pass in place, so a shared object goes wrong the second time.
- **Text boxes**: `isTextBox: true` on every `addText` that fills no
  placeholder, or screen readers announce a graphic; `margin: 0` where text must
  line up with a shape or a line, since a box pads its text. Tracking is
  `charSpacing`; `letterSpacing` is ignored.
- **Lists** are one `addText` with an array of runs: `bullet: true` (or
  `{ type: "number" }`) on each, `breakLine: true` on all but the last, space
  through `paraSpaceAfter` (`lineSpacing` opens huge gaps). A typed `•` makes a
  second bullet.
- **Shapes**: `rectRadius` works only on `ROUNDED_RECTANGLE`; there are no
  gradient fills; a shadow `offset` below 0 corrupts the file.
- **Tables** take rows of strings or `{ text, options }`, with `colW` adding up
  to `w`. A cell `margin` is read as points only when its first value is 1 or
  more, otherwise as inches: `[0, 8, 0, 8]` gives eight-inch sides and a
  column of single letters; write `[0, 0.1, 0, 0.1]`. Borders are
  `[top, right, bottom, left]`, each `{ type: "solid", pt, color }` or
  `{ type: "none" }`. A long table pages itself off the slide: split it
  yourself.
- **Charts stay native** (`addChart`), so the office can change them.
  Unstyled they come out bare and in Office's palette: set `chartColors` from
  `series`, `showValue: true` with a `dataLabelPosition` and a
  `dataLabelFormatCode`, `valAxisMinVal: 0`, `showLegend: false` for one
  series, quiet axes (`valAxisHidden: true` or `valGridLine: { color, size }`,
  `catGridLine: { style: "none" }`) and a face on every chart text
  (`catAxisLabelFontFace`, `dataLabelFontFace`, …), which is Arial otherwise.
  One series with several `chartColors` colours its bars one by one: the bar
  that matters in `accent`. A format code shows the separators of the
  viewer's Office language, so a label may read 31,000 where the text says
  31 000.
- **On a stacked bar or column chart** `dataLabelPosition: "outEnd"`
  corrupts the file: take `ctr`, `inEnd` or `inBase`.
- **A combo chart on a secondary axis** needs `valAxes` and `catAxes`, two
  entries each, or PowerPoint drops the chart and calls the file corrupt.
- **An `&` in `pptx.company` or a layout's name** is written unescaped and
  makes the file unreadable: write "and".
- **One `new PptxGenJS()` per file**; speaker notes in `slide.addNotes("…")`,
  never on the slide.

## Check every slide

A first render always has something wrong, so this round is not optional:
make the deck, look at it, fix it, before you say it is done. The deck is done
when every slide was looked at and what was wrong was fixed; for a deck this
takes the place of `document-design`'s one look at the cover and the fullest
slide.

1. **Content.** `readDeck("/workspace/<Name>.pptx")` from `read.js`: compare
   every title, figure and step with what the deck should say; `theme` is
   `true` (unless a template's theme went in) and `leftovers` is empty.
2. **Every slide, by eye.** `look` at `/workspace/<Name>.pptx`, page by page:
   it shows the slide as the file's preview in the chat draws it. Look at it
   fresh, as the person will, not as the code says it should be. A turn holds
   six looks, two of them whole pages: look at the first two slides whole and
   at every further one as the region `[0, 0, 1, 1]`. A deck longer than your
   looks: see every kind of slide at least once and the fullest ones, and name
   the slides you did not see when you hand it over.
3. **What to look for**, the most common first: a title centred because its
   placeholder or box has no `align: "left"`; a label running into the next
   one because its box was sized for fewer words; a word broken at its hyphen
   (`build-` / `tokens`) or a figure parted from its unit, because the box is a
   little too narrow; text that leaves its box or is cut off; shapes or text on
   top of each other; content touching the footer;
   gaps under 0.3 in, or wide in one place and tight in another; a margin
   under 0.5 in; a title that moved between slides; columns that do not line
   up; low contrast; a word or a figure broken across lines; a box so narrow
   its text wraps every few words; leftover placeholder text; half a slide
   empty while the other half is crowded.
4. **Fix it in the code**, run it again, and look again at the slides you
   changed.

The preview is drawn with the design system's faces installed. An office face
that is only named shows a fallback there, so give boxes set in it a tenth more
room than the preview needs.$s_d5cbecc8$,
  $s_74b6d0cf${"agents":"researcher","title":"PowerPoint decks"}$s_74b6d0cf$::jsonb,
  true, 'always', '4717b022e9d387e9bc187b12b423e51c7ae94ede1f99a7a3a7b6c49f632182f3', 'migration'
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
  ('SKILL.md', convert_to($f_b6447704$---
name: pptx
description: Making a PowerPoint deck? Slides people respect, one idea each, composed in the office's design system and looked at slide by slide.
license: Proprietary. Attribution in NOTICE.
metadata:
  agents: researcher
  title: PowerPoint decks
---

# A PowerPoint deck

An architect judges a deck slide by slide, in the first seconds, before reading
a word. A grey title over three bullets on white gets rebuilt by hand. The goal:
the person presents the deck as the office's own without touching it.

You compose every slide yourself. This skill is what you need to know to do it
well: how the design system reads on a slide, what makes a slide good, what
breaks a file, and how to check the result. `pptxgenjs` builds new decks; to
change a deck someone sent, read [`references/editing.md`](references/editing.md).
Read `execute` first in this conversation, and `document-design` before a deck
others will see.

| Script | What it is |
|---|---|
| [`scripts/deck.js`](scripts/deck.js) | plumbing to import: `slideDesign()` reads the design system; `newDeck()` starts a deck with the theme, the faces, the footer and page numbers on every layout, and `save()` writes it with the theme in |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the design system's theme into a finished file |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: every slide's layout, text, charts, tables and pictures in order, whether the design system's theme is in, and leftover placeholder text |
| [`scripts/example-deck.js`](scripts/example-deck.js) | an example deck, one way among many: read it for the calls, never as the layouts to use |

## The design system on a slide

Every run holds the office's design system at `/workspace/design/`. Read it
before the first slide: `README.md` holds the office's rules, and every slot in
`design.json` carries a `usage` line that says what it is for (`look.design`
after `slideDesign()`). Compose from what they say. `slideDesign()` hands you
the values for pptxgenjs: `color(slot)` as six hex digits, `series`, `size`
(the points of `design.json`'s `type.slide`), `font` and `locale`. Take no
colour or face from anywhere else. A template or a look the person hands over
wins over all of it.

| Slot | On a slide |
|---|---|
| `paper` | the ground of almost every slide |
| `ink` | titles, key figures, the filled node of a diagram; as a ground, the one slide that must stand apart |
| `text` | running text |
| `muted` | labels, the second clause of a title, the quieter half of a statement |
| `faint` | the small label above a card or column, the page number |
| `line` | hairlines between list items and table rows |
| `lineStrong` | the outline of a card, a connector, an axis or a timeline |
| `band` | a filled card or panel, a table head |
| `accent` | what the reader should see first: the figure that matters, the bar to look at, the deadline |
| `accentSoft` | the ground under that one card, row or panel |
| `series` | chart series in order, and colours for categories |

- **Colour, with restraint.** A deck need not be black and white: `accent`,
  `accentSoft` and `series` may carry colour wherever it helps the reader, on
  slides more freely than the README allows on pages. Paper and ink carry the
  deck; colour marks one thing per slide and never decorates.
- **Type sizes are anchors**: `size.cover` (the cover's title, key figures),
  `size.section` (a statement, a divider), `size.title`, `size.body` and
  `size.small` (the footer, the page number). A role that falls between two
  anchors takes a size between them: a label that must be read across the room
  sits between `small` and `body` (`Math.round((size.small + size.body) / 2)`),
  since `small` is too small for anything but the footer. Use few sizes, the
  same one for the same role on every slide, and none outside the anchors.
  Hierarchy comes from contrast: a figure at `cover` over a label reads at
  once, a title at `title` over text at `body` does too. Text people must read
  stays at `body`: cut words, widen the box or split the slide before you
  shrink it.
- **Faces** are named by weight: `font.heading` for titles and figures,
  `font.body` for text, `font.strong` for a table head or a label that needs
  weight. Each weight is its own static face with its own Office name, so
  `bold: true` makes PowerPoint smear a fake bold over the regular one. A deck
  names its faces and embeds none: a computer without them shows the
  fallback.
- **Numbers and dates** through `Intl` for `locale`, each with its unit.
- **A template.** `design.json`'s `templates.pptx`, when set, is the office's
  .potx. `pptxgenjs` cannot open it: `slideDesign()` reads its theme as
  `theme`, which `save()` writes in place of the compiled one. Say in one
  sentence that its layouts were not used.

## The deck

- **One idea per slide.** A slide that needs two titles is two slides.
- **Built toward what the meeting is for**: a decision, agreement, the next
  dates. The main message first, then what the reader must decide, then the
  evidence, then the next steps. A short deck needs no agenda; a long one gets a
  divider per section.
- **Live or read alone.** A deck presented live carries few words and large
  figures. One sent ahead has to tell its story by itself, so it carries more
  text, still one idea per slide. Analysis leans on tables and charts.
- **Sized to the talk**: about two minutes per slide, with time left for
  questions.
- **Sections**: `pptx.addSection({ title })` before a section's first slide,
  and `sectionTitle` on every `addSlide` after it; a slide without one lands
  in a stray "Default" section.

## A slide people respect

- **The title is a sentence, with its full stop**: "The estimate is 9 % over
  budget." rather than "Costs". A second clause in `muted` may follow it, as a
  second run of the same text: what follows from it, or what comes next.
- **The title stands still.** Every content slide sets it at the same x, y,
  face and size, and the content starts at the same height. A placeholder on a
  layout keeps it there. A cover, a divider or a closing slide may place it
  elsewhere.
- **Whitespace carries the slide.** Margins of at least 0.5 in, one gap
  (0.3 in or 0.5 in) used everywhere, and content that leaves air: a slide two
  thirds full looks considered, a full one crammed. A text column reads best
  at half to two thirds of the slide's width.
- **Size every box for its words before you look.** A line of a sans face at
  `size` points holds about `144 / size` characters per inch of width (26 pt:
  5.5, 16 pt: 9) and is about `size / 60` in tall. A title of 50 characters at
  26 pt needs 9 in; a card head of 13 characters at 26 pt needs 2.4 in. Shorten
  the words before the box overflows, and never leave one word alone on a
  title's second line.
- **Every slide has something to look at**: a figure, a diagram, a chart, a
  table, cards, a timeline, a plan or photo the person supplied. Title and
  bullets alone is the slide nobody remembers.
- **Vary the form** from slide to slide, and repeat one motif across the deck
  (hairline rules, filled against outlined boxes, an ink node).
- **Left-aligned** titles and text; numbers right-aligned in a table.
- **A footer on every slide**: the office's name (or the project's) small at the
  bottom left, the page number at the bottom right. `newDeck()` puts both on
  every layout it makes.

Forms that work, each composed for its content, none a template:

- **Key figures**: two to four figures at `size.cover` in `font.heading`, each
  with a short label in `muted` below it; the one that decides in `accent`.
- **Cards**: a small label in `muted` or `faint` at the top, the content below it: a
  statement, a figure, two lines of text. A filled card (`band`) beside an
  outlined one (`lineStrong`) tells two kinds apart: what is, what we propose.
  Square corners, no shadow.
- **A diagram from native shapes**: what goes in on the left, one filled `ink`
  node in the middle with its name in `paper`, what comes out on the right,
  connectors in `lineStrong` between them, a small `faint` label above each
  column. Shapes the
  office can still edit, never a picture of a diagram: rectangles,
  `ShapeType.line` with `endArrowType: "triangle"`, a curved connector as a
  `custGeom` whose second point carries `curve: { type: "cubic", x1, y1, x2, y2 }`.
- **A numbered list** in one or two columns, each item on a hairline, its
  number in `faint`: calmer than bullets, and two columns hold eight items.
- **A comparison**: two columns with the same rows, the difference in `accent`.
- **A process or timeline**: a hairline with a dot per step, the date above,
  the step below; today or the deadline in `accent`.
- **A table**: head on `band`, hairlines between rows, a rule in `ink` over the
  total, the unit in the head.
- **A chart with its point beside it**: the native chart on one side, the
  takeaway at `size.title` or larger on the other; the bar that matters in
  `accent`, the others in `series`.
- **A statement**: one sentence at `size.section`, alone. For a conclusion or a
  divider.
- **A picture** the person supplied (plan, photo, rendering) across one half of
  the slide, edge to edge, the text on the other half.
- **The cover**: the title large and left, a second sentence if it helps, the
  project and date small. **The closing slide**: one word or one line, large,
  with whatever the reader needs next small beside it.

What stays out, because each makes a deck look generated:

- A line under a title; a coloured bar across the top or bottom; a stripe down
  one edge of the slide or of a card.
- Centred body text; a title that sits somewhere else on the next slide.
- The same layout three slides running; one designed slide among plain ones.
- Icons, emoji and pictures nobody supplied; gradients, shadows, rounded
  corners, 3D charts.
- Low contrast: light on light, dark on dark. `muted` on `band` is the lowest
  that still reads.
- Text that leaves its box or is cut off; a word, or a figure and its unit,
  broken across two lines.

## Theme, layouts, placeholders

A deck built on layouts can be changed in one place and edited in PowerPoint
without a fight.

1. `newDeck({ title, footer })` sets 16:9, the theme's heading and body faces,
   and a blank layout `Page` with the footer and page number. `area` is the
   part of the slide that is free of them. `layout(name, { background, objects })`
   makes another layout with the same footer and number: one per kind of frame
   you use (content with a title, statement, cover). `defineSlideMaster` makes a
   layout under the deck's one master.
2. A layout's text regions are placeholders:
   `{ placeholder: { options: { name: "title", type: "title", x, y, w, h, fontFace, fontSize, color, align: "left", valign: "top", margin: 0 }, text: "" } }`.
   Without `align: "left"` a placeholder centres its text.
3. Fill one by name, `slide.addText("…", { placeholder: "title" })`, with no
   position, size or colour; runs (`[{ text, options }]`) style a part. A
   misspelt `placeholder` or `masterName` fails silently: a text box at the top
   left, or the blank layout. Only title, body and chart placeholders fill by
   name alone; `addImage` and `addTable` into one take its x and y but need `w`
   and `h`.
4. Compose the rest on top, slide by slide: shapes, text boxes, tables, charts.
5. `await deck.save("Name.pptx")` writes `/workspace/Name.pptx` with the design
   system's theme in, so PowerPoint's pickers offer its colours and faces.
   `pptx.SchemeColor` follows that theme too, but it knows only `ink`, `paper`,
   `text`, `band`, `accent` and the series; hex from `color(slot)` knows every
   slot.

## What breaks a .pptx (pptxgenjs 4.0)

- **The slide is 10 × 5.625 in** (`LAYOUT_16x9`, set before the first slide).
  Every x, y, w, h is inches; a shape past the edge is written off the slide,
  not clamped.
- **Colours are six hex digits** without `#` and without alpha: either
  corrupts the file. See-through is `transparency` (0 to 100) on a fill or an
  image; `opacity` works on shadows only.
- **A fresh options object for every `add…` call**: the library converts the
  one you pass in place, so a shared object goes wrong the second time.
- **Text boxes**: `isTextBox: true` on every `addText` that fills no
  placeholder, or screen readers announce a graphic; `margin: 0` where text must
  line up with a shape or a line, since a box pads its text. Tracking is
  `charSpacing`; `letterSpacing` is ignored.
- **Lists** are one `addText` with an array of runs: `bullet: true` (or
  `{ type: "number" }`) on each, `breakLine: true` on all but the last, space
  through `paraSpaceAfter` (`lineSpacing` opens huge gaps). A typed `•` makes a
  second bullet.
- **Shapes**: `rectRadius` works only on `ROUNDED_RECTANGLE`; there are no
  gradient fills; a shadow `offset` below 0 corrupts the file.
- **Tables** take rows of strings or `{ text, options }`, with `colW` adding up
  to `w`. A cell `margin` is read as points only when its first value is 1 or
  more, otherwise as inches: `[0, 8, 0, 8]` gives eight-inch sides and a
  column of single letters; write `[0, 0.1, 0, 0.1]`. Borders are
  `[top, right, bottom, left]`, each `{ type: "solid", pt, color }` or
  `{ type: "none" }`. A long table pages itself off the slide: split it
  yourself.
- **Charts stay native** (`addChart`), so the office can change them.
  Unstyled they come out bare and in Office's palette: set `chartColors` from
  `series`, `showValue: true` with a `dataLabelPosition` and a
  `dataLabelFormatCode`, `valAxisMinVal: 0`, `showLegend: false` for one
  series, quiet axes (`valAxisHidden: true` or `valGridLine: { color, size }`,
  `catGridLine: { style: "none" }`) and a face on every chart text
  (`catAxisLabelFontFace`, `dataLabelFontFace`, …), which is Arial otherwise.
  One series with several `chartColors` colours its bars one by one: the bar
  that matters in `accent`. A format code shows the separators of the
  viewer's Office language, so a label may read 31,000 where the text says
  31 000.
- **On a stacked bar or column chart** `dataLabelPosition: "outEnd"`
  corrupts the file: take `ctr`, `inEnd` or `inBase`.
- **A combo chart on a secondary axis** needs `valAxes` and `catAxes`, two
  entries each, or PowerPoint drops the chart and calls the file corrupt.
- **An `&` in `pptx.company` or a layout's name** is written unescaped and
  makes the file unreadable: write "and".
- **One `new PptxGenJS()` per file**; speaker notes in `slide.addNotes("…")`,
  never on the slide.

## Check every slide

A first render always has something wrong, so this round is not optional:
make the deck, look at it, fix it, before you say it is done. The deck is done
when every slide was looked at and what was wrong was fixed; for a deck this
takes the place of `document-design`'s one look at the cover and the fullest
slide.

1. **Content.** `readDeck("/workspace/<Name>.pptx")` from `read.js`: compare
   every title, figure and step with what the deck should say; `theme` is
   `true` (unless a template's theme went in) and `leftovers` is empty.
2. **Every slide, by eye.** `look` at `/workspace/<Name>.pptx`, page by page:
   it shows the slide as the file's preview in the chat draws it. Look at it
   fresh, as the person will, not as the code says it should be. A turn holds
   six looks, two of them whole pages: look at the first two slides whole and
   at every further one as the region `[0, 0, 1, 1]`. A deck longer than your
   looks: see every kind of slide at least once and the fullest ones, and name
   the slides you did not see when you hand it over.
3. **What to look for**, the most common first: a title centred because its
   placeholder or box has no `align: "left"`; a label running into the next
   one because its box was sized for fewer words; a word broken at its hyphen
   (`build-` / `tokens`) or a figure parted from its unit, because the box is a
   little too narrow; text that leaves its box or is cut off; shapes or text on
   top of each other; content touching the footer;
   gaps under 0.3 in, or wide in one place and tight in another; a margin
   under 0.5 in; a title that moved between slides; columns that do not line
   up; low contrast; a word or a figure broken across lines; a box so narrow
   its text wraps every few words; leftover placeholder text; half a slide
   empty while the other half is crowded.
4. **Fix it in the code**, run it again, and look again at the slides you
   changed.

The preview is drawn with the design system's faces installed. An office face
that is only named shows a fallback there, so give boxes set in it a tenth more
room than the preview needs.
$f_b6447704$, 'UTF8'), 16836, 'b6447704387aeb27b8715c7ae4e9433e2b888aaf76a6d96636ab8379a7481337', true),
  ('references/editing.md', convert_to($f_e7533a05$# Changing a deck someone sent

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
`xxx`, `lorem`, `ipsum`, `TODO`, `[insert`, `{{`. Then look at every slide you
changed, as the skill says. An old `.ppt` cannot be read here: ask for a
`.pptx`.
$f_e7533a05$, 'UTF8'), 2420, 'e7533a05e0ea7e57ebfb71593c9c67c67dc19df7447095bab1797bdfc0e94017', true),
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
  ('scripts/deck.js', convert_to($f_ba1ab9c6$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { applyTheme } from "/workspace/skills/pptx/scripts/apply-theme.js";

export { applyTheme };
export { default } from "/workspace/skills/pptx/scripts/example-deck.js";

const DESIGN = "/workspace/design/";
const DARK = ["ink", "accent"];
const json = async (path) => JSON.parse(await readFile(DESIGN + path, "utf8"));

export async function slideDesign() {
  const [design, manifest] = await Promise.all([json("design.json"), json("manifest.json")]);
  const weights = (slot) =>
    manifest.fonts.filter((font) => font.family === design.type[slot].family && font.style === "normal").sort((a, b) => a.weight - b.weight);
  const face = (slot, weight = design.type[slot].weight) => weights(slot).find((font) => font.weight === weight)?.office ?? design.type[slot].family;
  const heavier = (slot) => weights(slot).find((font) => font.weight > design.type[slot].weight)?.office ?? face(slot);
  const hex = (value) => value.slice(1).toUpperCase();
  const template = design.templates.pptx ? await JSZip.loadAsync(await readFile(DESIGN + design.templates.pptx)) : null;
  return {
    design,
    theme: await template?.file("ppt/theme/theme1.xml")?.async("string"),
    locale: manifest.locale,
    color: (slot) => hex(design.color[slot].value),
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
  const frame = { w: 10, h: 5.625, margin: 0.6, footer: 5.625 - 0.45 };
  const area = { x: frame.margin, y: 0.45, w: frame.w - 2 * frame.margin, h: frame.footer - 0.3 - 0.45 };
  const on = (background, slot) => look.color(DARK.includes(background) ? "paper" : slot);
  const layout = (name, { background = "paper", objects = [] } = {}) =>
    pptx.defineSlideMaster({
      title: name,
      background: { color: look.color(background) },
      objects: [
        ...objects,
        ...(footer
          ? [{ text: { text: footer, options: { x: frame.margin, y: frame.footer, w: area.w - 1, h: 0.25, fontFace: look.font.strong, fontSize: look.size.small, color: on(background, "ink"), margin: 0, valign: "top" } } }]
          : []),
      ],
      slideNumber: { x: frame.w - frame.margin - 1, y: frame.footer, w: 1, h: 0.25, fontFace: look.font.body, fontSize: look.size.small, color: on(background, "faint"), align: "right", valign: "top", margin: [0, 0, 0, 0] },
    });
  layout("Page");
  return {
    pptx,
    look,
    frame,
    area,
    layout,
    async save(name) {
      const path = `/workspace/${name}`;
      await writeFile(path, await applyTheme(await pptx.write({ outputType: "uint8array" }), look.theme));
      return path;
    },
  };
}
$f_ba1ab9c6$, 'UTF8'), 3111, 'ba1ab9c64254c605b9960f32450953d37310bb3364f11ce5835e9753d0ffe50f', true),
  ('scripts/example-deck.js', convert_to($f_ef71d7cb$import { newDeck } from "/workspace/skills/pptx/scripts/deck.js";

export default async function exampleDeck() {
  const deck = await newDeck({ title: "Client meeting 4", footer: "House Linden Lane" });
  const { pptx, look, area, layout } = deck;
  const { color, size, font, series } = look;
  const number = new Intl.NumberFormat(look.locale, { maximumFractionDigits: 0 });
  const signed = new Intl.NumberFormat(look.locale, { maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const gap = 0.3;
  const label = Math.round((size.small + size.body) / 2);
  const top = 1.6;
  const bottom = area.y + area.h;

  const text = (slot, extra = {}) => ({ fontFace: font.body, fontSize: size[slot], color: color("text"), margin: 0, align: "left", valign: "top", ...extra });
  const heading = (slot, extra = {}) => text(slot, { fontFace: font.heading, color: color("ink"), ...extra });
  const put = (slide, content, box, options) => slide.addText(content, { ...box, ...options, isTextBox: true });
  const title = (slide, statement, after = "") =>
    slide.addText(after ? [{ text: statement }, { text: ` ${after}`, options: { color: color("muted") } }] : statement, { placeholder: "title" });
  const box = (slide, { x, y, w, h }, kind) =>
    slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: kind === "filled" ? { color: color("band") } : { type: "none" }, line: kind === "filled" ? { type: "none" } : { color: color("lineStrong"), width: 0.75 } });
  const rule = (slide, x, y, w, slot = "line") => slide.addShape(pptx.ShapeType.line, { x, y, w, h: 0, line: { color: color(slot), width: 0.75 } });
  const curve = (slide, from, to, arrow) => {
    const y = Math.min(from.y, to.y);
    const h = Math.max(Math.abs(to.y - from.y), 0.001);
    const w = to.x - from.x;
    const start = from.y - y;
    const end = to.y - y;
    slide.addShape(pptx.ShapeType.custGeom, {
      x: from.x, y, w, h,
      points: [{ x: 0, y: start }, { x: w, y: end, curve: { type: "cubic", x1: w / 2, y1: start, x2: w / 2, y2: end } }],
      line: { color: color("lineStrong"), width: 1, ...(arrow ? { endArrowType: "triangle" } : {}) },
    });
  };

  layout("Cover", {
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: area.x, y: 1.4, w: area.w * 0.7, h: 1.9, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "meta", type: "body", x: area.x + area.w * 0.7, y: 2.6, w: area.w * 0.3, h: 0.7, ...text("small", { fontSize: label, color: color("muted"), align: "right", valign: "bottom" }) }, text: "" } },
    ],
  });
  layout("Content", {
    objects: [{ placeholder: { options: { name: "title", type: "title", x: area.x, y: area.y, w: area.w, h: 0.95, ...heading("title") }, text: "" } }],
  });
  layout("Closing", {
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: area.x, y: 2.2, w: area.w * 0.6, h: 1.1, ...heading("cover", { valign: "bottom" }) }, text: "" } },
      { placeholder: { options: { name: "next", type: "body", x: area.x + area.w * 0.6, y: 2.6, w: area.w * 0.4, h: 0.7, ...text("small", { fontSize: label, align: "right", valign: "bottom" }) }, text: "" } },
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
  const third = (area.w - 2 * gap) / 3;
  [
    { value: number.format(budget), caption: "Budget, EUR net" },
    { value: number.format(estimate), caption: "Cost estimate, EUR net" },
    { value: signed.format(estimate - budget), caption: "Over budget, EUR net", tone: "accent" },
  ].forEach(({ value, caption, tone = "ink" }, index) => {
    const x = area.x + index * (third + gap);
    rule(figures, x, top + 0.7, third, "lineStrong");
    put(figures, value, { x, y: top + 0.9, w: third, h: 0.7 }, heading("cover", { color: color(tone) }));
    put(figures, caption, { x, y: top + 1.65, w: third, h: 0.4 }, text("body", { color: color("muted") }));
  });
  put(figures, "Cost estimate of 14.11.2026 against the budget of 12.03.2026, cost groups 300 to 500.", { x: area.x, y: bottom - 0.3, w: area.w, h: 0.3 }, text("small", { fontSize: label, color: color("muted") }));

  const overruns = [["Construction", 6500], ["Building services", 31000], ["Outdoor works", 1500]];
  const chart = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(chart, "Building services cause the overrun.");
  const chartWidth = area.w * 0.58;
  chart.addChart(pptx.ChartType.bar, [{ name: "Over budget, EUR", labels: overruns.map(([name]) => name), values: overruns.map(([, value]) => value) }], {
    x: area.x, y: top, w: chartWidth, h: bottom - top,
    barDir: "col", barGapWidthPct: 80,
    chartColors: overruns.map(([, value]) => (value === 31000 ? color("accent") : series[0])),
    showValue: true, dataLabelPosition: "outEnd", dataLabelFormatCode: "#,##0", dataLabelColor: color("ink"), dataLabelFontFace: font.body, dataLabelFontSize: size.body,
    catAxisLabelColor: color("muted"), catAxisLabelFontFace: font.body, catAxisLabelFontSize: size.body, catAxisLineShow: true, catAxisLineColor: color("lineStrong"),
    valAxisHidden: true, valAxisMinVal: 0, valGridLine: { style: "none" }, catGridLine: { style: "none" }, showLegend: false,
  });
  const aside = area.x + chartWidth + 2 * gap;
  const asideWidth = area.x + area.w - aside;
  put(chart, `${number.format(31000)} EUR`, { x: aside, y: top + 0.2, w: asideWidth, h: 0.7 }, heading("cover", { color: color("accent") }));
  put(chart, "come from the heat pump the client asked for in place of a gas boiler.", { x: aside, y: top + 1, w: asideWidth, h: 1 }, text("body"));
  put(chart, "Construction and outdoor works stay within 2 % of their budget.", { x: aside, y: top + 2.15, w: asideWidth, h: 0.8 }, text("body", { color: color("muted") }));

  const groups = [
    ["300", "Construction", 289500, 296000],
    ["400", "Building services", 107500, 138500],
    ["500", "Outdoor works", 15000, 16500],
  ];
  const none = { type: "none" };
  const cell = (content, options = {}) => ({ text: content, options: { fontFace: font.body, fontSize: size.body, color: color("text"), valign: "middle", margin: [0, 0.1, 0, 0.1], border: [none, none, { type: "solid", pt: 0.75, color: color("line") }, none], ...options } });
  const head = (content, align = "left") => cell(content, { fontFace: font.strong, color: color("muted"), fill: { color: color("band") }, align, border: [none, none, none, none] });
  const total = (content, align = "left") => cell(content, { fontFace: font.strong, color: color("ink"), align, border: [{ type: "solid", pt: 1, color: color("ink") }, none, none, none] });
  const table = pptx.addSlide({ masterName: "Content", sectionTitle: "Costs" });
  title(table, "Three cost groups, one far over budget.");
  table.addTable(
    [
      [head("Group"), head("EUR net"), head("Budget", "right"), head("Estimate", "right"), head("Difference", "right")],
      ...groups.map(([code, name, planned, estimated]) => [
        cell(code, { color: color("muted") }),
        cell(name),
        cell(number.format(planned), { align: "right" }),
        cell(number.format(estimated), { align: "right" }),
        cell(signed.format(estimated - planned), { align: "right", color: color(estimated - planned > 10000 ? "accent" : "text") }),
      ]),
      [total(""), total("Total"), total(number.format(budget), "right"), total(number.format(estimate), "right"), total(signed.format(estimate - budget), "right")],
    ],
    { x: area.x, y: top, w: area.w, colW: [1.1, 2.9, 1.6, 1.6, 1.6], rowH: 0.48 },
  );

  pptx.addSection({ title: "Decisions" });
  const flow = pptx.addSlide({ masterName: "Content", sectionTitle: "Decisions" });
  title(flow, "Three inputs decide the submission date.");
  const side = 2.6;
  const rowHeight = 0.72;
  const rowGap = 0.18;
  const rows = top + 0.45;
  const middle = rows + (3 * rowHeight + 2 * rowGap) / 2;
  const node = { x: area.x + (area.w - 1.8) / 2, y: middle - 0.42, w: 1.8, h: 0.84 };
  const right = area.x + area.w - side;
  put(flow, "What it needs", { x: area.x, y: top, w: side, h: 0.3 }, text("small", { fontSize: label, color: color("muted") }));
  put(flow, "What it opens", { x: right, y: top, w: side, h: 0.3 }, text("small", { fontSize: label, color: color("muted") }));
  [
    ["Window colour", "your choice, today"],
    ["Services offer", "your approval, today"],
    ["Structural design", "engineer, by 28.11."],
  ].forEach(([name, note], index) => {
    const y = rows + index * (rowHeight + rowGap);
    box(flow, { x: area.x, y, w: side, h: rowHeight }, "filled");
    put(flow, name, { x: area.x + 0.18, y: y + 0.13, w: side - 0.36, h: 0.3 }, heading("body"));
    put(flow, note, { x: area.x + 0.18, y: y + 0.4, w: side - 0.36, h: 0.25 }, text("small", { fontSize: label, color: color("muted") }));
    curve(flow, { x: area.x + side, y: y + rowHeight / 2 }, { x: node.x, y: middle });
  });
  flow.addShape(pptx.ShapeType.rect, { ...node, fill: { color: color("ink") }, line: { type: "none" } });
  put(flow, "Submission 05.12.", node, heading("body", { color: color("paper"), align: "center", valign: "middle" }));
  ["Building permit", "Tender documents", "Start on site"].forEach((name, index) => {
    const y = rows + index * (rowHeight + rowGap);
    box(flow, { x: right, y, w: side, h: rowHeight }, "outlined");
    put(flow, name, { x: right + 0.18, y, w: side - 0.36, h: rowHeight }, heading("body", { valign: "middle" }));
    curve(flow, { x: node.x + node.w, y: middle }, { x: right, y: y + rowHeight / 2 }, true);
  });

  const cards = pptx.addSlide({ masterName: "Content", sectionTitle: "Decisions" });
  title(cards, "Two decisions are yours today.", "The third is ours.");
  [
    { kicker: "Your decision", head: "Windows", body: `Oak costs ${number.format(4200)} EUR more than anthracite and comes two weeks later.`, kind: "filled" },
    { kicker: "Your decision", head: "Services", body: `Accept ${number.format(138500)} EUR with the heat pump, as asked for on 02.10.`, kind: "filled" },
    { kicker: "Our part", head: "Submission", body: "We confirm 05.12.2026 to the authority once both are decided.", kind: "outlined" },
  ].forEach(({ kicker, head: name, body, kind }, index) => {
    const x = area.x + index * (third + gap);
    const y = top + 0.1;
    box(cards, { x, y, w: third, h: 2.5 }, kind);
    put(cards, kicker, { x: x + 0.2, y: y + 0.2, w: third - 0.4, h: 0.3 }, text("small", { fontSize: label, color: color("muted") }));
    put(cards, name, { x: x + 0.2, y: y + 0.8, w: third - 0.4, h: 0.45 }, heading("title"));
    put(cards, body, { x: x + 0.2, y: y + 1.35, w: third - 0.4, h: 1 }, text("body"));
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
  const step = area.w / dates.length;
  const axis = top + 1.55;
  const dot = 0.16;
  rule(timeline, area.x, axis, area.w, "lineStrong");
  dates.forEach(([date, what, mark], index) => {
    const x = area.x + index * step;
    const tone = mark === "deadline" ? "accent" : "ink";
    timeline.addShape(pptx.ShapeType.ellipse, { x, y: axis - dot / 2, w: dot, h: dot, fill: { color: color(tone) }, line: { type: "none" } });
    if (mark) put(timeline, mark, { x, y: axis - 1.15, w: step - 0.15, h: 0.3 }, text("small", { fontSize: label, color: color(mark === "deadline" ? "accent" : "muted") }));
    put(timeline, date, { x, y: axis - 0.85, w: step - 0.15, h: 0.6 }, heading("title", { color: color(tone), valign: "bottom" }));
    put(timeline, what, { x, y: axis + 0.25, w: step - 0.15, h: 0.6 }, text("body"));
  });

  pptx.addSection({ title: "Next" });
  const next = pptx.addSlide({ masterName: "Content", sectionTitle: "Next" });
  title(next, "Eight steps follow the submission.");
  const steps = ["Completeness check", "Fire safety concept", "Tender for the shell", "Bids opened", "Award of the shell", "Building permit", "Site set-up", "Start on site"];
  const column = (area.w - 0.5) / 2;
  const line = 0.46;
  steps.forEach((item, index) => {
    const x = area.x + Math.floor(index / 4) * (column + 0.5);
    const y = top + 0.2 + (index % 4) * line;
    rule(next, x, y, column);
    put(next, String(index + 1), { x, y: y + 0.1, w: 0.45, h: 0.3 }, text("body", { color: color("faint") }));
    put(next, item, { x: x + 0.45, y: y + 0.1, w: column - 0.45, h: 0.3 }, text("body"));
    if (index % 4 === 3) rule(next, x, y + line, column);
  });

  const closing = pptx.addSlide({ masterName: "Closing", sectionTitle: "Next" });
  closing.addText("Thank you.", { placeholder: "title" });
  closing.addText([{ text: "Next meeting", options: { breakLine: true, color: color("muted") } }, { text: "02.12.2026, on site" }], { placeholder: "next" });
  closing.addNotes("Ask for the two decisions before closing.");

  const file = await deck.save("Client-meeting.pptx");
  return { file, slides: 9 };
}
$f_ef71d7cb$, 'UTF8'), 13711, 'ef71d7cbeea896f3c52873ec5e35146aa5e8b033f02e780d7e24ff7b20c106c8', true),
  ('scripts/read.js', convert_to($f_2b48f2ed$import { readdir, readFile } from "node:fs/promises";
import JSZip from "jszip";

const LEFTOVER = /\{\{[^}]*\}\}|\bx{3,}\b|\blorem\b|\bipsum\b|\bTODO\b|\[insert/gi;

export const textOf = (xml) =>
  xml
    .split("</a:p>")
    .map((p) => p.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim())
    .filter(Boolean);

export async function readDeck(path) {
  const zip = await JSZip.loadAsync(await readFile(path));
  const number = (name) => Number(name.match(/(\d+)\.xml$/)[1]);
  const names = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => number(a) - number(b));
  const slides = [];
  for (const name of names) {
    const xml = await zip.file(name).async("string");
    const rels = (await zip.file(name.replace("slides/", "slides/_rels/").replace(".xml", ".xml.rels"))?.async("string")) ?? "";
    const layout = rels.match(/slideLayouts\/(slideLayout\d+)\.xml/)?.[1] ?? null;
    slides.push({ slide: number(name), layout, text: textOf(xml), charts: (xml.match(/<c:chart\b/g) ?? []).length, tables: (xml.match(/<a:tbl>/g) ?? []).length, pictures: (xml.match(/<p:pic>/g) ?? []).length });
  }
  const designTheme = await readFile("/workspace/design/build/office-theme.xml", "utf8").catch(() => null);
  const theme = (await zip.file("ppt/theme/theme1.xml")?.async("string")) === designTheme;
  return { slides, theme, leftovers: slides.flatMap((slide) => slide.text.join("\n").match(LEFTOVER) ?? []) };
}

export default async function () {
  const decks = (await readdir("/workspace")).filter((name) => /\.pptx$/i.test(name)).sort();
  return Object.fromEntries(await Promise.all(decks.map(async (name) => [name, await readDeck(`/workspace/${name}`)])));
}
$f_2b48f2ed$, 'UTF8'), 1822, '2b48f2ed014448e1dcce4b58af6e7c37f0467b33e54ee5c45596e57c401538bf', true)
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
DO $$
DECLARE
  missing text;
BEGIN
  SELECT string_agg("expected"."name", ', ') INTO missing
  FROM (VALUES
    ('pptx', '4717b022e9d387e9bc187b12b423e51c7ae94ede1f99a7a3a7b6c49f632182f3', 7)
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
    RAISE EXCEPTION '0329: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
