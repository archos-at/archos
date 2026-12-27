-- 0332: readDeck() measures text as it is set. overlaps compared the text
-- boxes, so on dev a box 0.05 in wider than its text read as a collision
-- nobody could see, and the agent withheld a finished deck. It now sets each
-- text in the design system's faces (cmap and hmtx of the font files in
-- /workspace/design/), wraps it at its box and places it by alignment and
-- anchor, so it reports what a person sees: text on other text, on the footer
-- or page number, past the slide's edge, or spilling out of its box into the
-- one below, with how far it runs in. The check ends by handing the deck over
-- with present_draft, naming what is left.
--
-- Generated through `bff/skills/folder.ts` as 0330 was: the folder is
-- validated as a platform skill, and name, description, metadata, body and
-- `revision` are what folder.ts derives. An edit to pptx made in
-- Platform -> Skills is overwritten.

-- pptx: 8 files, revision 4522aace80b9f679a2f702a185d710edb40fc2571fd5deb44c2d75856eebdbea
INSERT INTO "platform_skills" ("name", "description", "body", "metadata", "published", "delivery", "revision", "created_by")
VALUES (
  'pptx',
  $s_fa5785d8$Making a PowerPoint deck? Slides people respect, one idea each, composed in the office's design system and looked at slide by slide.$s_fa5785d8$,
  $s_a3875ed9$# A PowerPoint deck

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
| [`scripts/deck.js`](scripts/deck.js) | plumbing to import: `slideDesign()` reads the design system; `newDeck()` starts a deck with the theme, the faces, the footer and page numbers on every layout, `source()` sets a slide's source line, and `save()` writes it with the theme in and the faces it uses embedded |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the design system's theme into a finished file |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the design system's faces a finished file uses, as `save()` does |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: every slide's layout, text, charts, tables and pictures in order, whether the design system's theme is in, leftover placeholder text, and `overlaps`: text that runs into other text, the footer or the page number, or past the slide's edge, measured as it is set in the design system's faces, with how far it runs in |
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
  `bold: true` makes PowerPoint smear a fake bold over the regular one.
  `save()` embeds the faces the deck uses whose licence allows it, so a
  computer without them still shows them; a face that may not be embedded is
  only named, and shows the fallback there.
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
- **A source has one place**: `source(slide, text)` sets it as one line
  (about 90 characters) at the foot of the slide, above the footer. `area`
  already stops above it; never place a source by hand.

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
   part of the slide that is free of them and of the source line. `layout(name, { background, objects })`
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
takes the place of `document-design`'s one look at page 1.

1. **Content.** `readDeck("/workspace/<Name>.pptx")` from `read.js`: compare
   every title, figure and step with what the deck should say; `theme` is
   `true` (unless a template's theme went in) and `leftovers` is empty.
   Read `overlaps` and fix every entry in the code before you look: each
   names text, measured as it is set, that sits on other text or leaves the
   slide, which a contact sheet hides. Move or resize what the entry names
   and read the deck again.
2. **Every slide at once.** `look` at `/workspace/<Name>.pptx` with
   `contact_sheet=true`: one image with up to 16 slides, each numbered, as
   the file's preview in the chat draws them. Look at it fresh, as the person
   will, not as the code says it should be, and compare the slides with each
   other: a title that moved, a margin that differs, one slide crowded beside
   empty ones. A longer deck takes a second sheet from `page=17`.
3. **Closer where something seems off.** The sheet draws a slide about 650 px
   wide. A label, a wrap or a gap you cannot judge there: `look` at that
   slide's `page`, or a `region` of it, before you change the code.
4. **What to look for**, the most common first: a title centred because its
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
5. **Fix it in the code**, run it again, and take the contact sheet again: a
   fix moves things on the slides beside it. A turn holds six looks, three of
   them contact sheets, so seeing, fixing and seeing again fits one turn with
   three closer looks between.
6. **Hand it over** with `present_draft`, also when something is left that you
   could not fix: name it in one sentence. A deck held back reaches nobody.

The preview is drawn with the design system's faces installed. An office face
that is only named shows a fallback there, so give boxes set in it a tenth more
room than the preview needs.$s_a3875ed9$,
  $s_74b6d0cf${"agents":"researcher","title":"PowerPoint decks"}$s_74b6d0cf$::jsonb,
  true, 'always', '4522aace80b9f679a2f702a185d710edb40fc2571fd5deb44c2d75856eebdbea', 'migration'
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
  ('SKILL.md', convert_to($f_ffd10a46$---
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
| [`scripts/deck.js`](scripts/deck.js) | plumbing to import: `slideDesign()` reads the design system; `newDeck()` starts a deck with the theme, the faces, the footer and page numbers on every layout, `source()` sets a slide's source line, and `save()` writes it with the theme in and the faces it uses embedded |
| [`scripts/apply-theme.js`](scripts/apply-theme.js) | `applyTheme` writes the design system's theme into a finished file |
| [`scripts/embed-fonts.js`](scripts/embed-fonts.js) | `embedFonts(bytes)` embeds the design system's faces a finished file uses, as `save()` does |
| [`scripts/read.js`](scripts/read.js) | `readDeck(path)`: every slide's layout, text, charts, tables and pictures in order, whether the design system's theme is in, leftover placeholder text, and `overlaps`: text that runs into other text, the footer or the page number, or past the slide's edge, measured as it is set in the design system's faces, with how far it runs in |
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
  `bold: true` makes PowerPoint smear a fake bold over the regular one.
  `save()` embeds the faces the deck uses whose licence allows it, so a
  computer without them still shows them; a face that may not be embedded is
  only named, and shows the fallback there.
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
- **A source has one place**: `source(slide, text)` sets it as one line
  (about 90 characters) at the foot of the slide, above the footer. `area`
  already stops above it; never place a source by hand.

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
   part of the slide that is free of them and of the source line. `layout(name, { background, objects })`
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
takes the place of `document-design`'s one look at page 1.

1. **Content.** `readDeck("/workspace/<Name>.pptx")` from `read.js`: compare
   every title, figure and step with what the deck should say; `theme` is
   `true` (unless a template's theme went in) and `leftovers` is empty.
   Read `overlaps` and fix every entry in the code before you look: each
   names text, measured as it is set, that sits on other text or leaves the
   slide, which a contact sheet hides. Move or resize what the entry names
   and read the deck again.
2. **Every slide at once.** `look` at `/workspace/<Name>.pptx` with
   `contact_sheet=true`: one image with up to 16 slides, each numbered, as
   the file's preview in the chat draws them. Look at it fresh, as the person
   will, not as the code says it should be, and compare the slides with each
   other: a title that moved, a margin that differs, one slide crowded beside
   empty ones. A longer deck takes a second sheet from `page=17`.
3. **Closer where something seems off.** The sheet draws a slide about 650 px
   wide. A label, a wrap or a gap you cannot judge there: `look` at that
   slide's `page`, or a `region` of it, before you change the code.
4. **What to look for**, the most common first: a title centred because its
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
5. **Fix it in the code**, run it again, and take the contact sheet again: a
   fix moves things on the slides beside it. A turn holds six looks, three of
   them contact sheets, so seeing, fixing and seeing again fits one turn with
   three closer looks between.
6. **Hand it over** with `present_draft`, also when something is left that you
   could not fix: name it in one sentence. A deck held back reaches nobody.

The preview is drawn with the design system's faces installed. An office face
that is only named shows a fallback there, so give boxes set in it a tenth more
room than the preview needs.
$f_ffd10a46$, 'UTF8'), 18264, 'ffd10a4622a07a3c5545fe61e70b50b01c2fef8ca59ec6706faf7a2abde667ce', true),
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
  ('scripts/deck.js', convert_to($f_1c762289$import { readFile, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { applyTheme } from "/workspace/skills/pptx/scripts/apply-theme.js";
import { embedFonts } from "/workspace/skills/pptx/scripts/embed-fonts.js";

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
  const frame = { w: 10, h: 5.625, margin: 0.6, footer: 5.625 - 0.45, source: 5.625 - 0.45 - 0.4 };
  const area = { x: frame.margin, y: 0.45, w: frame.w - 2 * frame.margin, h: frame.source - 0.15 - 0.45 };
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
  const source = (slide, text) =>
    slide.addText(text, { x: frame.margin, y: frame.source, w: area.w, h: 0.25, fontFace: look.font.body, fontSize: Math.round((look.size.small + look.size.body) / 2), color: look.color("muted"), margin: 0, valign: "top", isTextBox: true });
  layout("Page");
  return {
    pptx,
    look,
    frame,
    area,
    layout,
    source,
    async save(name) {
      const path = `/workspace/${name}`;
      await writeFile(path, await embedFonts(await applyTheme(await pptx.write({ outputType: "uint8array" }), look.theme)));
      return path;
    },
  };
}
$f_1c762289$, 'UTF8'), 3522, '1c762289f448aacd38e2ec57da25ec66958dfc2ac7997090342045ce3c606808', true),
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
  ('scripts/example-deck.js', convert_to($f_854ca183$import { newDeck } from "/workspace/skills/pptx/scripts/deck.js";

export default async function exampleDeck() {
  const deck = await newDeck({ title: "Client meeting 4", footer: "House Linden Lane" });
  const { pptx, look, area, layout, source } = deck;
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
  source(figures, "Cost estimate of 14.11.2026 against the budget of 12.03.2026, cost groups 300 to 500.");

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
    put(flow, name, { x: area.x + 0.18, y: y + 0.13, w: side - 0.36, h: 0.27 }, heading("body"));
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
$f_854ca183$, 'UTF8'), 13613, '854ca18366336dcdf77e592f1270049d0405b68ec846dedc6c5c25d9216772cb', true),
  ('scripts/read.js', convert_to($f_c342141d$import { readdir, readFile } from "node:fs/promises";
import JSZip from "jszip";

const LEFTOVER = /\{\{[^}]*\}\}|\bx{3,}\b|\blorem\b|\bipsum\b|\bTODO\b|\[insert/gi;
const EMU = 914400;
const TOUCH = 0.02;
const AVERAGE = 0.5;
const LEADING = 1.2;
const SCRIPT = 2 / 3;
const HYPHEN = /[-\u2010\u2013\u2014]/;
const DESIGN = "/workspace/design/";
const SHAPE = /<(\/?)p:(sp|grpSp|graphicFrame|pic|cxnSp)\b[^>]*?(\/?)>/g;
const PARAGRAPH = /<a:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:p>)/g;
const PIECE = /<a:(r|fld)\b[^>]*>([\s\S]*?)<\/a:\1>|<a:br\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:br>)/g;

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
    return [{
      kind,
      text: textOf(part.match(/<p:txBody>[\s\S]*<\/p:txBody>|<a:tbl>[\s\S]*<\/a:tbl>/)?.[0] ?? "").join(" "),
      ph: ph && { type: (ph.match(/type="(\w+)"/)?.[1] ?? "body").replace("ctrTitle", "title"), idx: ph.match(/idx="(\d+)"/)?.[1] },
      body: kind === "shape" ? body : undefined,
      box: own && place(own),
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
      const space = /\s/.test(char);
      const width = char === "\u00ad" ? 0 : ((char === "\t" ? 4 * advance(32) : advance(char.codePointAt(0))) * glyph + (style.spc ?? 0) / 100) / 72;
      const last = atoms.at(-1);
      if (last && !last.br && !last.closed && last.space === space) {
        last.widths.push(width);
        last.size = Math.max(last.size, size);
      } else atoms.push({ space, widths: [width], size });
      atoms.at(-1).closed = HYPHEN.test(char);
    }
  }
  return sized ? atoms : null;
}

function linesOf(atoms, limit) {
  let line = { width: 0, trail: 0, size: 0, fresh: false, soft: false };
  const lines = [line];
  const next = (soft) => {
    line.soft = soft;
    line = { width: 0, trail: 0, size: 0, fresh: soft, soft: false };
    lines.push(line);
  };
  const place = (width) => {
    line.width += line.trail + width;
    line.trail = 0;
    line.fresh = false;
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
      place(width);
      continue;
    }
    for (const part of atom.widths) {
      if (line.width > 0 && line.width + part > limit(lines.length - 1)) next(true);
      line.size = Math.max(line.size, atom.size);
      place(part);
    }
  }
  return lines;
}

function inkOf(shape, styles, bodies, look) {
  if (shape.kind !== "shape" || !shape.body || !shape.box || !shape.text) return shape.box;
  const frame = [...bodies, shape.body].map(frameOf).reduce(merge, {});
  const lists = [...styles, levelsOf(element(shape.body, "lstStyle")?.[2])];
  const inset = (name, fallback) => (frame[name] ?? fallback) / EMU;
  const inner = { x: inset("lIns", 91440), y: inset("tIns", 45720) };
  inner.w = shape.box.w - inner.x - inset("rIns", 91440);
  inner.h = shape.box.h - inner.y - inset("bIns", 45720);
  const scaled = { ...look, scale: (frame.scale ?? 100000) / 100000 };
  const reduce = 1 - (frame.reduce ?? 0) / 100000;
  const rows = [];
  let y = 0;
  let after = 0;
  for (const [, content = ""] of shape.body.matchAll(PARAGRAPH)) {
    const own = element(content, "pPr");
    const props = [...lists.map((list) => list[Number(attr(own?.[1], "lvl") ?? 0)] ?? {}), paragraphOf(own)].reduce(merge, {});
    const atoms = atomsOf(content, props, scaled);
    if (!atoms) return shape.box;
    const bullet = Boolean(props.bullet);
    const start = (index) => ((props.marL ?? 0) + (index === 0 && !bullet ? props.indent ?? 0 : 0)) / EMU;
    const wraps = frame.wrap !== "none";
    const lines = linesOf(atoms, (index) => (wraps ? inner.w - start(index) + 1e-6 : Infinity));
    const empty = ((merge(props.run, runOf(element(content, "endParaRPr"))).sz ?? props.run?.sz ?? 1800) / 100) * scaled.scale;
    const height = (size) => (props.lnSpc?.pts !== undefined ? props.lnSpc.pts / 100 : LEADING * size * ((props.lnSpc?.pct ?? 100000) / 100000) * reduce) / 72;
    const gap = (space, size) => (space?.pts !== undefined ? space.pts / 100 : ((space?.pct ?? 0) / 100000) * size) / 72;
    const first = lines.find((line) => line.size)?.size || empty;
    y += gap(props.spcBef, first);
    lines.forEach((line, index) => {
      const room = inner.w - start(index);
      const width = (props.algn === "just" && line.soft) || props.algn === "dist" ? Math.max(room, line.width) : line.width;
      const left = props.algn === "ctr" ? start(index) + (room - width) / 2 : props.algn === "r" ? inner.w - width : start(index);
      const lead = bullet && index === 0 && (props.algn ?? "l") === "l" ? Math.min(left, ((props.marL ?? 0) + (props.indent ?? 0)) / EMU) : left;
      const tall = height(line.size || empty);
      if (line.width > 0) rows.push({ left: lead, right: left + width, top: y, bottom: y + tall });
      y += tall;
    });
    after = gap(props.spcAft, first);
    y += after;
  }
  if (!rows.length) return null;
  const total = y - after;
  const shift = frame.anchor === "b" ? inner.h - total : frame.anchor === "ctr" ? (inner.h - total) / 2 : 0;
  const x = Math.min(...rows.map((row) => row.left));
  const top = Math.min(...rows.map((row) => row.top));
  return {
    x: shape.box.x + inner.x + x,
    y: shape.box.y + inner.y + shift + top,
    w: Math.max(...rows.map((row) => row.right)) - x,
    h: Math.max(...rows.map((row) => row.bottom)) - top,
  };
}

const inches = ({ x, y, w, h }) => ({ x: x / EMU, y: y / EMU, w: w / EMU, h: h / EMU });
const overlap = (a, b) => Math.min(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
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
      .filter((other) => overlap(shape.ink, other.ink) > TOUCH)
      .map((other) => (other.ph?.type !== "sldNum" && shape.ph?.type === "sldNum" ? [other, shape] : [shape, other]))
      .map(([a, b]) => `slide ${number}: ${nameOf(a)} runs into ${nameOf(b)}${by(overlap(a.ink, b.ink))}`),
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
    return { ...shape, ink: inkOf(shape, lists, parents.map((parent) => parent.body), look) };
  };
  const overlaps = [];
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
      return measured({ ...shape, box: shape.box ?? parents.findLast((parent) => parent.box)?.box ?? null }, parents, masterXml);
    });
    overlaps.push(...overlapsOn(number(name), shapes, frame, size));
    slides.push({ slide: number(name), layout, text: textOf(xml), charts: (xml.match(/<c:chart\b/g) ?? []).length, tables: (xml.match(/<a:tbl>/g) ?? []).length, pictures: (xml.match(/<p:pic>/g) ?? []).length });
  }
  const designTheme = await readFile("/workspace/design/build/office-theme.xml", "utf8").catch(() => null);
  const theme = (await zip.file("ppt/theme/theme1.xml")?.async("string")) === designTheme;
  return { slides, theme, overlaps, leftovers: slides.flatMap((slide) => slide.text.join("\n").match(LEFTOVER) ?? []) };
}

export default async function () {
  const decks = (await readdir("/workspace")).filter((name) => /\.pptx$/i.test(name)).sort();
  return Object.fromEntries(await Promise.all(decks.map(async (name) => [name, await readDeck(`/workspace/${name}`)])));
}
$f_c342141d$, 'UTF8'), 20097, 'c342141dfdb53302d093aab3c588852b27f38d4c207fdb98b3e43a1647bb2a87', true)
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
    ('pptx', '4522aace80b9f679a2f702a185d710edb40fc2571fd5deb44c2d75856eebdbea', 8)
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
    RAISE EXCEPTION '0332: platform skills not seeded as published always folders with their revision: %', missing;
  END IF;
END
$$;
