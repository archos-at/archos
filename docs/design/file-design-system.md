# Files the agent makes take their look from a design system

When this is done, every Word, Excel, PowerPoint and PDF file the agent makes reads
as the work of a good office. It opens with its finding, carries one graphic, is set
in the office's type and colour, and has nothing decorative. Today that look is
the brand default, the design system of `packages/brand`. Once an office has a design system of its own, the look is the
office's, and no skill, the runner and the agent change for it. Before the agent
hands a file over, it looks at the file once, and at every slide of a deck.

Status: accepted ([ADR-0219](../adr/0219-a-files-look-is-a-design-system-the-run-is-given.md),
[ADR-0220](../adr/0220-files-are-set-in-the-brand-face.md)). A part is built
only once its [slice](#slices) says so. What runs today:
[agent-code-execution.md § The format skills](agent-code-execution.md#the-format-skills).

## Why the look leaves the code

Before slice 3 every format skill (`office-pdf`, `office-word`, `office-excel`,
`office-powerpoint`) took its look from one module,
`apps/code-runner/src/house-style/index.js`. That module hard-coded the brand's ten
print colours, the fonts (`fonts.office = "Aptos"`, `fonts.pdf = "Hanken Grotesk"`),
the PowerPoint masters and fixed boxes. So every improvement is another helper in that
module or another rule in a skill. The agent never sees a page it made: the seeded
skills say „Nothing here renders a page for you to look at“. An office cannot get
its own look, because the module has one look built in, and because a platform skill
shadows an office skill of the same name (`markShadows`,
`apps/workspace/bff/skills/service.ts`). Anthropic's
[Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses)
(8 Dec 2026) names these two patterns, fixed process guidance and narrow tools, as
structure that holds current models back.

This design follows how Claude makes its own files. Its `pdf`, `docx`, `xlsx` and
`pptx` skills carry no brand. The look is a design system: a README of rules,
tokens with a usage line each, font files and assets. That design system is found
by default and bound into the work. A short brief says how a page is composed, and
the result is rendered and looked at once.

## The parts

| Part | What it is | Where it lives |
|---|---|---|
| [Design system](#the-design-system) | The look as data: fixed slots, rules, fonts, assets, templates | The default from `packages/brand`; an office's in the database ([later](#office-design-systems-later-decided-now)) |
| [Compiler](#who-compiles), [contract](#the-contract) | Turns a design system into an Office theme, Word styles, CSS, Typst and a Vega config | `packages/document-design/` (new) |
| [Resolution](#which-design-system-a-file-gets) | Which design system a conversation's files get | BFF |
| [Mount](#how-a-run-gets-it) | The resolved design system, read-only at `/workspace/design/`, in every run | `packages/agent/src/agent/tools/execute/run.py` |
| [Format skills](#the-skills) | `pdf`, `docx`, `xlsx`, `pptx`: format mechanics and how to read the mount | Platform skills |
| [Brief](#the-skills) | `document-design`: how a good office composes a document | Platform skill |
| [Look once](#look-once) | `look` opens a draft's page; the agent fixes once | `packages/agent/src/agent/tools/look/`, `conversation-draft-rendition-get` |

## The design system

### Fixed slots

Every design system fills the same slots, so neither the skills nor the compiler
ever ask whose system it is. Claude uses two patterns. Its Slides type installs a
system's free tokens, and its Data type maps any system onto fixed semantic slots
that the runtime validates. Files need the second. Four formats must read one system
the same way, and an office's system must not be able to leave out a slot that a
format relies on. A document has no dark theme, so every slot has one value.

`design.json`, with the values the brand default fills in (from `packages/brand/tokens.json`
and the retired `house-style`):

| Slot | Meaning | Brand default |
|---|---|---|
| `color.paper` | The page | `#ffffff` |
| `color.ink` | Titles and key figures | `#0f0e0d` (`ink`) |
| `color.text` | Running text | `#2e2c29` (`ink-hover`) |
| `color.muted` | Labels and secondary text | `#5e5b57` (`ink-muted`) |
| `color.faint` | Captions, the footer: text, so held to 4.5:1 like the others | `#5e5b57` (`ink-muted`: the brand keeps `ink-faint` off readable text and sets captions and footers in `ink-muted`) |
| `color.line` | Hairlines and table rules | `#e7e5e3` (`line`) |
| `color.lineStrong` | The one rule under a table head | `#8a8784` (`line-strong`) |
| `color.band` | A quiet ground behind a figure row or a table head | `#f2f1f0` (`surface-sunken`) |
| `color.accent` | „Look here“: a finding, a defect or a deviation, and nothing else | `#c42b1c` (`markup`) |
| `color.accentSoft` | The ground under an accent | `#fbe9e6` (`markup-soft`) |
| `color.series` | Chart series in order; the accent is never a series | `ink`, `ink-muted`, `line-strong` |
| `type.heading`, `type.body`, `type.mono` | Family, weights, the font files, and an Office fallback | General Sans (ADR-0220) for heading and body, with Arial as fallback; Source Code Pro |
| `type.print` (pt) | `title`, `heading`, `subheading`, `body`, `figure`, `small`, `footer`, with line heights | 22, 13, 10.5, 10/1.5, 20, 8.5, 7.5 |
| `type.slide` (pt, 16:9) | `cover`, `section`, `title`, `body`, `small` | 36, 32, 26, 16, 9 |
| `page` | Size and margins in mm (top, sides, bottom) | A4, 28, 22, 24 |
| `assets.logo`, `assets.letterhead` | SVG, optional | None: the office's name only |
| `templates.docx`, `.pptx`, `.xlsx` | The office's .dotx, .potx and .xltx, optional | None |

Every slot carries `usage`, one line that tells the agent when to use it. That is
the Design System type's rule that every token says what it is for. The compiler
refuses a system in which any text slot falls under 4.5:1 against `paper` or `band`.
Claude's Data type replaces such a value at render time; a file is never re-themed
after it is written, so ours refuses at save.

`accentSoft` follows `accent`. Its value is the accent's ground: a tenth of the
accent mixed onto `paper`, a hundredth lighter at a time until `text` reaches 4.5:1
and the accent 3:1 on it, and `paper` itself when no share does
(`accentGround` in `packages/document-design/src/accent-ground.mjs`). Every way a
system changes gives the same ground: the import, the editor's highlight colour,
and `design-system-check`, `-create` and `-update`, which the chat and the door
both write through. A write that changes `accent` but leaves `accentSoft` as it was
in the system it starts from (`from`, or the stored system for an update) saves the
new accent's ground (`followAccent`); a write that also sets `accentSoft` keeps the
ground it gives.

Two things are not part of a design system:

- **Number and date formats.** These belong to the office's country, not its look
  (1.234,50 in Germany and Austria, 1'234.50 in Switzerland). The mount's
  `manifest.json` carries the organization's locale beside the design system.
- **How an office writes a kind of document** (minutes, a building description).
  That is office conventions (`office_conventions`, migration 0181).

`README.md` holds the rules as prose that names slots: „`accent` marks a finding,
never a heading“, „the office's name, never a logo of ours“. The brand default's README
takes the document rules from `packages/brand/README.md` and the retired `office-design`
skill, and adds a paragraph for slides: a slide may carry `accent`, `accentSoft` and
`series` wherever they help the reader, and filled or outlined cards and diagram nodes,
with restraint, one idea per slide.

### The folder

```
/workspace/design/
  manifest.json        name, scope, revision (sha256 of the inputs), the office's locale, each font's licence
  design.json          the slots
  README.md            the rules
  fonts/               TTF or OTF, static weights
  assets/              logo.svg, letterhead.svg (optional)
  templates/           report.dotx, deck.potx, sheet.xltx (optional)
  build/               compiled, never edited by hand or by the agent
    office-theme.xml     DrawingML theme: colour scheme and font scheme
    word-styles.json     docx `styles`: Title, Heading 1 to 3, Normal, Caption, the table
    print.css            custom properties, @font-face as data: URLs, the A4 page
    typst.typ            preamble: page, fonts, colours, sizes
    vega.json            Vega-Lite config: fonts, series range, axes
```

The Office theme is the part that matters most. Word, Excel and PowerPoint share one
theme part (`theme1.xml`). Once the design system is written into it, the person
who edits the file later finds the design system's colours and heading and body
fonts in Office's own pickers. Claude's pptx skill does the same with `applyTheme`
after writing. `dk1` is `ink`, `lt1` is `paper`, `dk2` is `text`, `lt2` is
`band`, `accent1` is `accent`, `accent2` onward are the series, and the major
and minor fonts are heading and body.

### Who compiles

`compile()` in `packages/document-design/src/index.mjs` (brand-free like every
identifier, ADR-0149) turns `design.json` plus the files into `build/`. It is the one place that
knows Office theme XML, docx styles, CSS and Typst.

- **The default** is compiled at build time. `packages/brand/build-tokens.mjs` writes
  the brand default's `design.json` from `tokens.json`, and `sync.mjs` copies the
  compiled folder into `apps/workspace` for the BFF to serve. A token change in
  `packages/brand` therefore reaches every file on the next deploy, which is the north
  star of [corporate-design-plan.md](corporate-design-plan.md). It replaced the
  copy of `document-colors.json` into the runner.
- **An office's system** is compiled by the BFF when it is saved, with the same
  module. A run never compiles.

## Which design system a file gets

The narrowest scope wins, and it replaces the wider system whole, never slot by
slot. Mixing slots from two systems produces a look nobody designed.

1. **The person's words**, or a template they hand over in the conversation. The agent
   follows them, as today.
2. **Project** (later): a client's corporate design, or an anonymous one for a
   competition entry, with no logo and no office name.
3. **Organization** (later): the office's own.
4. **Platform**: the brand default.

This mirrors the scopes of skills (ADR-0203) without the person's scope: a file
speaks for the office, not for one person. The BFF resolves it per conversation and
answers the folder with its revision as the ETag. Until office design systems exist,
it always answers the platform default.

## How a run gets it

- `_with_design`, beside `_with_skills` in `packages/agent/src/agent/tools/execute/run.py`,
  puts the resolved folder at `/workspace/design/` in every run. It is read-only
  like `/workspace/skills/` (`READ_ONLY_DIRS`): changes are dropped and named.
- It goes into every run, not only when a skill was read, because a file can be
  written without reading a skill and the look must still hold.
- It counts against `MAX_INPUT_BYTES` like a skill folder. A template that does not
  fit stays out, and the report names it.
- The run report names it: „design system in the run: brand default (r 3f2a…) at
  /workspace/design/“.
- The `execute` span in Langfuse carries `design_system.scope`, `design_system.name`
  and `design_system.revision`, so a trace shows which look a file got.
- When the runner's `src/typst.js` builds the compiler, it adds every font under
  `/workspace/design/fonts/` with `add_raw_font`. The faces bundled for the house
  look (Hanken Grotesk, Source Sans 3 in `libraries.json`) then leave the bundle.

## Fonts

A face reaches a file in one of two ways. It is embedded, so the file shows it
anywhere, or it is named, so the file shows it only where the face is installed.

| Format | How the face travels | Brand default |
|---|---|---|
| PDF (Typst, browser) | Embedded as a subset | General Sans |
| Word | Embedded through the `docx` library's `fonts` option, and named in the theme | General Sans, Arial as fallback |
| PowerPoint | Embedded by the `pptx` skill's `save()` as Embedded OpenType in `ppt/fonts/` (`pptxgenjs` cannot embed), and named in the theme | General Sans, Arial as fallback |
| Excel | Named in the theme | Named, Arial as fallback |

**Licence.** Every face in a design system names its licence in `manifest.json`. The
brand default's face is General Sans; the product owner confirmed its licence covers
the files the agent makes (ADR-0220). An office's own face is embedded only when the
office confirms its licence allows that, and its entry in `manifest.json` then says
`"embed": true`. A face without that confirmation never enters a run: the BFF serves
only the font files marked for embedding, so neither Typst nor `print.css` can embed
it. A PDF sets that text in the brand face; an Office file names the office's face,
which shows where it is installed.

**Files.** Typst reads TTF and OTF; Word embeds TTF, and PowerPoint embeds TTF wrapped as Embedded OpenType. The repository holds General
Sans only as a variable WOFF2, so slice 1 added the static weights 400, 500, 600 and
the italic 400 from the official Fontshare download, unmodified, beside their licence
text (`packages/document-design/default/fonts/`). A static file names its weight in
its Office family name („General Sans Medium“), so the compiler reads that name from
the file and writes it wherever Office names a face (`office` in `manifest.json`).

**Previews.** A Word, Excel or PowerPoint draft is previewed, and seen by `look`, as
the PDF the file service's Gotenberg makes. That converter has the brand default's
faces installed: its image (`deploy/gotenberg/Dockerfile`) copies the files of
`packages/document-design/default/fonts/` into it, so LibreOffice resolves
„General Sans“, „General Sans Medium“, „General Sans Semibold“ and „Source Code Pro“
by name, and a deck or workbook that only names them previews in them. An office's
own face that the file only names is not installed there, so its preview shows a
fallback face, as on any computer without it.

## The skills

- **`pdf`, `docx`, `xlsx`, `pptx`** replace `office-pdf`, `office-word`,
  `office-excel` and `office-powerpoint`. Each holds its libraries, their pitfalls,
  its scripts, and how its format reads `/workspace/design/`: the theme part for the
  three Office formats (`document-design`'s `apply-theme.js` replaces `theme1.xml` with
  `build/office-theme.xml` through JSZip after writing), `build/word-styles.json`
  for Word, and `build/print.css` or `build/typst.typ` for PDF. None has a colour,
  a font or a layout of its own. `docx`, `xlsx` and `pdf` are written in the model's
  own terms and end on a completion criterion (migration 0338). `pptx` (migrations 0329, 0330, 0332, 0334 and 0335) teaches composing a deck
  rather than handing over layouts, in terms the model already knows (assertion-evidence,
  answer first, chartjunk): how each slot reads on a slide, what makes a slide good, and
  when the deck is done. What code can hold, `deck.js` holds instead of a rule: the design
  system, the theme and faces, footer and page numbers on every layout, the faces embedded,
  one row at the foot of a slide for its source, `columns()`, `rows()` and `inset()` to split
  a box, and on every slide a colour given as a slot name (`"muted"`), options objects copied,
  text boxes marked as such, placeholders top left, table text in `text` with cell margins in
  points, and charts in the design system's faces, colours and grid. A slip with one meaning
  is made right: a slide without a layout takes the page layout, `colW` scales to `w`,
  `"column"` is a bar chart, a negative shadow offset or box size turns, a combo on a second
  axis gets its axes, a control character becomes a line break, a picture by path is read
  from the run's files. What pptxgenjs would write wrong or broken, with no one meaning,
  throws with the fix: an unknown colour, layout, placeholder, section, shape or chart type,
  alpha in a colour, a layout defined twice, stacked bars labelled `outEnd`, `autoPage`, an
  SVG or a web address as a picture. `save()`
  returns what `read.js` measured, set in the design system's faces rather than by box: text
  and tables (by their rows, rotation included) that run into other text or off the slide,
  leftover placeholder text (in charts too), and orphans (a last line of one word); the deck is done when all three are empty and every slide was seen.
  Its example deck is labelled as one. Each starts from
  `templates/` when the folder has one, so they already learn this against a test
  template in slice 3 and do not change when offices arrive. The old names resolve through
  `packages/agent/src/agent/skills/legacy_names.py`.
- **`document-design`** replaces `office-design` and says how a good office
  composes a document. The conclusion comes first, then what the reader must
  decide or do, the key figures, one graphic, and headings that state their point.
  Numbers are right-aligned with their unit, and the accent appears once, on the
  finding. A source line closes the page. It also lists what to leave out:
  decoration, numbered eyebrows, icons, more than three series told apart by colour
  alone, a coloured word in a title. A colour the reader reads as meaning (existing,
  demolished and new work, energy classes, a zoning plan, status) keeps its
  convention's colour in every format, as the brand default's README says (migration
  0335): `series` is for colour that only tells series apart. It gives the goal, the reasons and the completion criterion, with no fixed
  steps and no boosters, as the harness post asks. The completion criterion is that
  page 1 was looked at once and fixed once; a deck is seen whole on a contact
  sheet, as `pptx` asks for every slide. Its `scripts/` hold what every format
  shares (migration 0338): `apply-theme.js` and `chart.js` (`toSvg`, a Vega-Lite
  spec as SVG in the design system's config and locale) with `references/charts.md`.
  A format skill's script imports them by path, and a run mounts each skill its
  code or a mounted script imports (`agent.skills.runtime.run_folders`). Layout
  helpers stay in `pptx`'s `deck.js` until a second format places boxes. Each
  format's example opens as the deck and the memo do (migration 0338): Word's
  `report.js` exports `figures` (key figures on the band) and `finding` (the
  accent's one place), and Excel's `room-schedule.js` puts a title, a `note` line
  and `figures` above the table, each figure a formula over it. A Word chart is
  the picture `toSvg` draws, for two bars as for twenty (migration 0339): on dev
  a note drew its bars from shaded table cells, with no axis and no series colour.
  `charts.js`'s `chartImages` turns every chart into a PNG `ImageRun` in one call
  (migration 0340), so the agent never drives the browser itself: after 0339 it
  put the SVG in with an empty fallback image instead.
- **`execute`** names `/workspace/design/` and the report line.

## Look once

The agent looks at page 1 once (a workbook: its first sheet), fixes what it sees
once, and hands the file over. A deck is looked at whole, as `pptx` says: one
`look` with `contact_sheet=true` tiles up to 16 slides into one numbered image
(`knowledge_layer/contact_sheet.py`, three to a row and about 650 px each for 9 to
15 slides), the agent looks closer at a slide that seems off, fixes the deck and
takes the contact sheet again. A turn holds three contact sheets among its six
looks, apart from its two whole pages, so seeing, fixing and seeing again fits
one turn with three closer looks to spare.

- `look` takes a draft's path as `document` (`/drafts/<name>.<ext>`, or the run's
  `/workspace/<name>.<ext>`), beside a document from the inventory or a document id
  (`tools/look/draft.py`). A PDF draft is read from the draft store as it is; a
  Word, Excel or PowerPoint draft's PDF comes through
  `conversation-draft-rendition-get`, the operation the file card uses, which
  converts it with the file service's Gotenberg. A PNG or JPEG draft is shown as
  it is. The page is drawn by `view_image.render_loaded_view` with pdfium, behind
  the same gate as a document's page. A draft is the agent's own work, so no
  licence gate applies and the look carries no `[N]`; a whole page counts against
  `MAX_OVERVIEW_VIEWS_PER_TURN`, a contact sheet against
  `MAX_CONTACT_SHEETS_PER_TURN`, and every look against `MAX_IMAGE_VIEWS_PER_TURN`.
  Only a draft has a contact sheet; a stored document's pages are looked at one by
  one.
- A rendition that fails says so in a sentence: 503 (or the BFF unreachable): the
  page cannot be shown right now; 502 `rendition-failed`: the file cannot be made
  into a PDF.
- An HTML or SVG draft is refused: the agent host has no browser and no SVG
  rasterizer, and `browser-renderer` admits only the code runner. The refusal
  tells the agent to take a PNG screenshot in a run (`cloudflare-puppeteer`) and
  look at that.

## What goes

- `apps/code-runner/src/house-style/`, its row in the runner's library table and
  the copy `apps/code-runner/src/house-style/brand/document-colors.json` that
  `packages/brand/sync.mjs` writes.
- The skills `office-design`, `office-pdf`, `office-word`, `office-excel` and
  `office-powerpoint`, with their names kept as legacy names.
- Hanken Grotesk and Source Sans 3 in the Typst bundle.

## How we know it is better

- **Golden files.** A fixed set of prompts, each a document an office actually
  sends: an area schedule as PDF, a room book in Excel, a building description and
  minutes in Word, a project presentation in PowerPoint, a cost estimate in Excel,
  an exposé and a schedule as PDF. They run on dev before and after slices 3 and 4.
  Page 1 of each is kept, compared side by side, and attached to the pull request.
- **The golden run** before and after slice 3, which changes what shapes an answer
  ([which run](../contributing/testing-and-verification.md#which-run-gates-a-change)).
- **Snapshot tests** of the compiler's output for the brand default and for a test
  office system with a template, in `packages/document-design`.

## Office design systems: later, decided now

Office design systems use the same contract, the same compiler and the same mount.
The only new things are storage, an editor and an import.

- **Storage.** `design_systems` (organization, project or none, scope, name,
  revision, `design` jsonb, `readme` text, who changed it and when) and
  `design_system_files` (path, `content` bytea, size, sha256), each with
  `secure_table`. The shape is that of `platform_skill_files`, but the limits are
  the runner's, not a skill's: a skill file is at most 256 KiB, and an office's .potx
  is often bigger. One file may be up to 16 MiB and one system up to 24 MiB; a run
  takes 50 MB of input, one file at most 32 MiB. As built (migration 0327): an
  office holds at most one system of its own and a project at most one; the files
  table also keeps what the compiler made (`manifest.json`, `build/`), replaced on
  every save, so a run never compiles. The limits count the office's own files.
- **Editor.** In the office's settings („Erscheinungsbild“): the slots with colour
  and font pickers, the rules, the assets and the templates. A preview shows one
  sample per format, made the way the agent makes files. Saving compiles and
  validates the system: every slot present, contrast, and a licence confirmation for
  each embedded face.
  As built (6b): the basics come first (the logo, a highlight colour from swatches
  that also sets `accentSoft` to its ground, the title and body text colours, the two
  faces as samples), every other slot under „Weitere Einstellungen“, folded until a refusal
  names something inside; a page drawn from the draft shows each pick before saving,
  and the sample files sit beside it.
- **In the chat.** The agent sets the look up with the person through the same
  operations: it reads, imports and checks, and its `design-system-create` or
  `design-system-update` is a proposal whose card is the proposed look and what
  changes, not its JSON ([proposed-changes.md](../architecture/proposed-changes.md)),
  drawn as it will be saved: a new accent with the ground that follows it.
  The person applies it there; the settings page shows the result.
- **Import** (slice 7, built). `design-system-import` reads the office's own files,
  at most four: a letterhead .docx, a .dotx, .potx or .xltx (or their documents) and
  past PDFs, each sent as bytes or named by `documentId` where the office keeps it.
  A stored document is read as its download is: `getAccessibleDocument` decides (a
  document the person may not see answers as one that does not exist), the office's
  licensed copy of a standard is not read for an agent, one the upload screening has
  not released is refused, and the download log records a download, since the file
  can come back as the template. It takes only what the formats state. From an Office file: the theme
  part (`lt1` paper, `dk1` ink, `dk2` text, `lt2` band, `accent1` accent, `accent2`
  onward the series, the major and minor fonts), the inverse of the compiler's
  mapping; Word's `styles.xml` (Title, Heading 1 and 2, Normal, Caption and Footer by
  their built-in names, sizes and leading through `basedOn` and `docDefaults`); the
  page size and margins of the last `sectPr`; the slide master's title and body
  sizes; embedded faces (Word's obfuscated `.odttf`, PowerPoint's uncompressed
  `.fntdata`), with what the face's `fsType` allows; the one picture of the header
  or slide master as the logo; and the file itself as a template (a document
  retyped as one). A theme that keeps Office's own colour or font scheme says
  nothing. From a PDF (pdfjs-dist, the first four pages): the colour most text is
  set in (`text`), the most-used coloured text (`accent`), the body and title sizes,
  the faces of most text and of the largest, and the page size. Office files win
  over PDFs, and the first file sent over the next.
  It answers a proposed `design.json` and README over the brand default's files
  (`from`: `platform-default`), so `design-system-check` accepts it and
  `design-system-create` saves it unchanged; `sources` says for each slot where its
  value came from, `null` where the brand default's stands. An accent the files
  state gives `accentSoft` its ground ([Fixed slots](#fixed-slots)). A colour short
  of the contrast its slot needs is lifted toward `ink` (toward black or white for
  `ink` itself) as the compiler lifts, and `sources` keeps the office's own as
  `original`. A face the material names is listed in `faces` and not put into the
  slot, since a slot names files: once its files are put with
  `design-system-file-put` and its licence confirmed, `design-system-update` names
  it. Found files come back with the `path` that operation takes; a raster logo
  has none, because an asset is SVG. It saves nothing; refining the proposal is
  the agent's work in the chat with the person. A face inside a PDF is rewritten
  for display, so a PDF names faces and never offers their files. The office's
  website is not read: a later slice.
- **Who may change it** is a permission of its own, `org:design-systems:manage`,
  checked through `bff/authz/decide.ts`; a project's own system takes
  `project:manage` on that project (decided, see [Open decisions](#open-decisions)).
- **The door.** Storage, editor and import are each a route and an operation first;
  the next section lists them.

## Every part is an operation

Whatever a person can do with a design system, an agent can do through the door, with
the same operation ([headless-first.md](../contributing/headless-first.md), ADR-0122).
The editor is one client of these operations, the agent in the chat another, and an
outside agent a third. A design system is the office's own work, like its skills, so
every operation is offered on the door, and each write waits for the person's yes as
every write there does.

| Operation | Route | What it does | Slice |
|---|---|---|---|
| `design-system-resolve` | `GET /api/design-systems/resolved?projectId=` | Which system a project's files get and from which scope, with its id and revision | 2 |
| `design-system-get` | `GET /api/design-systems/{id}` | The slots with their usage lines, the README, the manifest (fonts, `lifted`) and the compiled files, so an outside agent can set its own files in the office's look; small `build/` files inline, any other file's bytes by `?path=` | 2 |
| `design-system-list` | `GET /api/design-systems` | The office's system, each project's own (with its `projectId`, only for a project the person may view) and the brand default; the office's serves every project without its own | 6 |
| `design-system-check` | `POST /api/design-systems/check` | Compiles a proposed `design.json` against the files of `from` without saving and answers what the compiler refuses or lifts | 6 |
| `design-system-create` | `POST /api/design-systems` | Saves the office's system, or a project's own with `projectId`, starting from the files of `from` (the brand default unless named); refused with the check's reasons | 6 |
| `design-system-update` | `PATCH /api/design-systems/{id}` | Changes slots, the README or a face's licence confirmation; compiles and checks again | 6 |
| `design-system-file-put` | `PUT /api/design-systems/{id}/files/{path}` | Adds or replaces a logo, letterhead, font or template under `fonts/`, `assets/` or `templates/`; a face no slot names is kept but not used until `design-system-update` names it | 6 |
| `design-system-file-delete` | `DELETE /api/design-systems/{id}/files/{path}` | Removes one of them | 6 |
| `design-system-preview` | `POST /api/design-systems/{id}/preview` | Makes one sample file in `format` (`pdf`, `docx`, `xlsx`, `pptx`) the way the agent makes files, with that format skill's own example script, and answers the file; call it once per format | 6 |
| `project-design-system-set` | `PUT /api/projects/{id}/design-system` | Gives a project a copy of a system as its own, or none (the office's); the anonymous one waits for open decision 2 | 6 |
| `design-system-delete` | `DELETE /api/design-systems/{id}` | Deletes a stored system; a project's own falls back to the office's, the office's to the brand default | 6 |
| `design-system-import` | `POST /api/design-systems/import` | Reads a letterhead, template or past PDFs, sent or stored as documents (the website is a later slice) and answers a proposed `design.json` and README, where each slot came from, the lifted colours and the files found; `design-system-create` saves the proposal unchanged | 7 |

The brand default's id is `platform-default`; a stored system's id is a UUID, so the two
never collide. Both reads resolve through `bff/document-design/resolve.ts`, the same
resolution the internal route uses, so a door caller and a run see one `revision`.

The internal route a run reads (below) is transport, not a capability, and needs no
operation. The test of this section is the door alone: an outside agent with no
screen creates a system, checks it, previews it, gives it to a project and imports
another from a letterhead.

## The contract

Every part above is built against these shapes. A change to one changes the compiler,
its snapshot tests and every reader in the same pull request.

### `design.json`

```json
{
  "schema": 1,
  "name": "the system's name, copy",
  "color": {
    "paper":      { "value": "#ffffff", "usage": "The page." },
    "ink":        { "value": "#0f0e0d", "usage": "Titles and key figures." },
    "text":       { "value": "#2e2c29", "usage": "Running text." },
    "muted":      { "value": "#5e5b57", "usage": "Labels and secondary text." },
    "faint":      { "value": "#5e5b57", "usage": "Captions and the footer." },
    "line":       { "value": "#e7e5e3", "usage": "Hairlines and table rules." },
    "lineStrong": { "value": "#8a8784", "usage": "The one rule under a table head." },
    "band":       { "value": "#f2f1f0", "usage": "A quiet ground behind a figure row or a table head." },
    "accent":     { "value": "#c42b1c", "usage": "A finding, a defect or a deviation, and nothing else." },
    "accentSoft": { "value": "#fbe9e6", "usage": "The ground under an accent." },
    "series": [
      { "value": "#0f0e0d", "usage": "First series." },
      { "value": "#5e5b57", "usage": "Second series." },
      { "value": "#8a8784", "usage": "Third series." }
    ]
  },
  "type": {
    "heading": { "family": "General Sans", "files": { "500": "fonts/GeneralSans-Medium.ttf", "600": "fonts/GeneralSans-Semibold.ttf" }, "weight": 500, "officeFallback": "Arial",
                 "licence": { "name": "ITF FFL 2.0", "text": "fonts/FFL.txt", "embed": true }, "usage": "Titles and headings." },
    "body":    { "family": "General Sans", "files": { "400": "fonts/GeneralSans-Regular.ttf", "400italic": "fonts/GeneralSans-Italic.ttf", "500": "fonts/GeneralSans-Medium.ttf" }, "weight": 400, "officeFallback": "Arial",
                 "licence": { "name": "ITF FFL 2.0", "text": "fonts/FFL.txt", "embed": true }, "usage": "Running text, tables, labels." },
    "mono":    { "family": "Source Code Pro", "files": { "400": "fonts/SourceCodePro-Regular.ttf" }, "weight": 400, "officeFallback": "Consolas",
                 "licence": { "name": "OFL-1.1", "text": "fonts/OFL.txt", "embed": true }, "usage": "Codes and identifiers." },
    "print": {
      "title":      { "size": 22,   "leading": 1.2 },
      "heading":    { "size": 13,   "leading": 1.3 },
      "subheading": { "size": 10.5, "leading": 1.3 },
      "body":       { "size": 10,   "leading": 1.5 },
      "figure":     { "size": 20,   "leading": 1.1 },
      "small":      { "size": 8.5,  "leading": 1.4 },
      "footer":     { "size": 7.5,  "leading": 1.3 }
    },
    "slide": { "cover": 36, "section": 32, "title": 26, "body": 16, "small": 9 }
  },
  "page": { "size": "A4", "margin": { "top": 28, "side": 22, "bottom": 24 } },
  "assets": { "logo": null, "letterhead": null },
  "templates": { "docx": null, "pptx": null, "xlsx": null }
}
```

Sizes are points, margins millimetres, colours six-digit hex. `series` holds 3 to 5
entries: `accent1` of the Office theme holds the accent, which leaves room for five.
A path in `files`, `assets` or `templates` is relative to the folder. A key in
`files` is a weight, with `italic` after it for an italic file (`400italic`).
`licence` names the face's licence, the path of its text or `null`, and whether a
file may embed the face. `page.size` is `A3`, `A4`, `A5` or `Letter`.
`slide` is optional: `{ "margin": { "top", "side", "bottom" }, "gap" }` in millimetres
on the 254 × 142.875 mm (16:9) slide, the frame and gap a deck is placed in. Without it
the `pptx` skill's own frame holds (11.43, 15.24, 11.43 and 7.62 mm). The bottom margin
carries the footer and page number, so it is at least 8 mm, and the margins leave at
least half the slide.

The brand default's `design.json` is written from the `document` group of
`packages/brand/tokens.json`, its name from `identity.json`.

### Checks the compiler makes

- Every slot is present and well-formed (`slide` may be left out); an unknown key is refused.
- `text`, `ink`, `muted` and `faint` reach 4.5:1 against `paper` and `band`. A system
  that fails is refused.
- `accent` and every `series` colour reach 3:1 against `paper`, the contrast a line
  or a bar needs. A colour that falls short is moved toward `ink` until it does,
  as T3 Code's `graphicColorOn` does for its HTML renders, and `manifest.json` lists
  the change under `lifted`.
- Every font file exists, is a TrueType or OpenType file of the slot's family, of the
  weight and style its key names, and carries a licence entry that says whether it
  may be embedded. A file two slots name carries the same entry in both, and every
  font under `fonts/` is named by a slot. A licence text that is named exists.
- A face that may not be embedded is still named in the Office theme and the Word
  styles. For PDF (`print.css`, `typst.typ`, `vega.json`) the brand default's face of
  the same slot stands in: its files are copied to `build/fonts/` and listed in
  `manifest.json`, so the compiler needs the brand default (`fallback`) for such a
  system.
- Every asset and template that is named exists; an asset is SVG, a template an
  Office (ZIP) file. `README.md` is not empty.

`compile({ design, readme, files, scope, fallback })` takes the design system as data,
`files` a `Map` of path to bytes, and reads no file system. It throws
`DesignSystemRefused` with every problem in `problems`, or returns `{ files, manifest }`:
`files` maps `manifest.json`, each `build/` file (paths in `BUILD`) and any
`build/fonts/` file to its content.
### `manifest.json`

```json
{
  "name": "…", "scope": "platform", "revision": "sha256 of design.json, README.md and every file, hex",
  "locale": "de-AT",
  "fonts": [{ "file": "fonts/GeneralSans-Regular.ttf", "family": "General Sans", "weight": 400, "style": "normal", "office": "General Sans", "licence": "ITF FFL 2.0", "embed": true }],
  "lifted": [{ "slot": "series.2", "from": "#…", "to": "#…" }]
}
```

The compiler writes it without `locale`. The BFF adds the office's locale when it
serves the folder, and answers a `revision` that hashes the compiled revision with the
scope and the locale, so two offices on one system with different locales never share a
cache entry, and a project's copy of the office's system is never served from the
office's.
`office` is the face's family name in Office, which names a static
weight („General Sans Semibold“). Typst and Word load every font marked `embed`; the
Word `fonts` option takes one entry per `office` name. The revision is the sha256 over
each file's path, length and bytes, sorted by path, with `design.json` in canonical
form (keys sorted), so a database's key order does not change it.

### Compiled files in `build/`

| File | What it holds | Read by |
|---|---|---|
| `office-theme.xml` | A complete `a:theme` part: `clrScheme` (`dk1` ink, `lt1` paper, `dk2` text, `lt2` band, `accent1` accent, `accent2` to `accent6` the series and then `muted`, `hlink` ink, `folHlink` muted) and `fontScheme` (major heading, minor body, Latin only) | `docx`, `xlsx`, `pptx` through `document-design`'s `apply-theme.js` |
| `word-styles.json` | The `styles` option of the `docx` library: `default.document`, Title, Heading1 to Heading3, Normal, Caption, and the paragraph styles `TableHead`, `TableText` and `TableTotal` for text in a table (the library's `styles` takes no table style; a table's rules come from `line`, `lineStrong` and `ink`); sizes in half-points, colours without `#` | `docx` |
| `xlsx-styles.json` | ExcelJS cell styles `header`, `cell`, `number`, `total`, `note`: font, fill, border, alignment, `numFmt` left out (the locale sets it) | `xlsx` |
| `print.css` | `:root` custom properties named `--paper`, `--ink`, `--text`, `--muted`, `--faint`, `--line`, `--line-strong`, `--band`, `--accent`, `--accent-soft`, `--series-1` to `--series-5`, `--font-heading`, `--font-body`, `--font-mono`; `@font-face` for every font file that may be embedded, as a data: URL; `@page` with size and margins; base rules for body, h1 to h3, table, caption | `pdf` through the browser |
| `typst.typ` | `#set page`, `#set text`, `#show heading`, the table's rules, and `#let` bindings `paper`, `ink`, `text-color`, `muted`, `faint`, `line-color`, `line-strong`, `band`, `accent`, `accent-soft`, `series`, and the dictionaries `font` (heading, body, mono) and `size` (the print sizes). `text-color` and `line-color` keep Typst's own `text` and `line` callable | `pdf` through Typst |
| `vega.json` | A Vega-Lite `config`: fonts, the series as `range.category`, axis and legend colours | charts in every format |

### Where the brand default lives

- Source: `packages/document-design/default/` (`design.json` written from
  `packages/brand/tokens.json` by the build, `README.md`, `fonts/` with the static
  General Sans and Source Code Pro files and their licence texts).
- The compiler: `packages/document-design/src/`, dependency-free ES modules.
- The sync (`packages/brand/sync.mjs`, a new target) writes committed copies of the
  compiled default to `apps/workspace/shared/document-design/default/` and of the
  compiler to `apps/workspace/shared/document-design/compiler/`, which the BFF
  serves from and compiles office systems with. `--check` fails on drift, as for
  every brand target.

### The route the agent reads

`GET /api/internal/design-system?conversation_id=<uuid>` (an `internalApiRoute`, as
`/api/internal/skills/files`) answers
`{ "name", "scope", "revision", "files": [{ "path", "base64" }] }` with every path
under the folder, `build/` and `manifest.json` included. The agent caches it by that
`revision`, locale included, in its shared cache, as skill files are cached.

## Slices

| # | Slice | Lands in | Estimate | State |
|---|---|---|---|---|
| 1 | The contract and the compiler; the brand default's `design.json` from `packages/brand`; the static General Sans and Source Code Pro files with their licences (ADR-0220); snapshot tests | `packages/document-design`, `packages/brand` | 4 days | built |
| 2 | The mount: the BFF serves the default, `_with_design`, the report line, Langfuse metadata; Typst loads the mounted fonts; `design-system-resolve` and `design-system-get` on the door | `apps/workspace`, `packages/agent`, `apps/code-runner` | 3 days | built |
| 3 | The skills `pdf`, `docx`, `xlsx`, `pptx` and `document-design`; Word embeds the face; the `office-*` skills retired; `house-style` deleted; golden files before and after. Lands after slice 4: the brief's completion criterion looks at a draft | a migration, `apps/code-runner` | 4 days | built: migration 0326; golden files before and after attached to the pull request; Hanken Grotesk and Source Sans 3 stay in the Typst bundle until every run is sure to get the mount |
| 4 | Look once: `look` opens a draft through its rendition | `packages/agent` | 2 days | built: PDF, Word, Excel, PowerPoint, PNG and JPEG drafts; HTML and SVG refused with the screenshot route |
| 5 | Folded into slices 1 and 3: the font files land with the compiler that needs them, Word embedding with the `docx` skill | | | folded |
| 6 | Office design systems: tables, resolution, permission, and their operations before the editor, which is wired to them | `apps/workspace` | 6 days | 6a built: `design_systems` and `design_system_files` (migration 0327), resolution project, office, brand default, `org:design-systems:manage`, and every operation of the table above but `design-system-preview`; 6b: the editor „Erscheinungsbild“ built on these operations (office settings and project settings, read-only without the permission, each refusal at its slot); 6b: `design-system-preview` built, one file per call because the door cuts a JSON answer at 40,000 characters; the BFF cannot reach the runner, so the chat tier makes the sample (`POST /v1/internal/design-preview`, [agent-code-execution.md](agent-code-execution.md#the-runner)), and the editor shows the four samples of the saved state |
| 7 | Import from the office's own files, as `design-system-import` | `apps/workspace` | 4 days | built: letterhead, Office templates and past PDFs, sent or stored as documents; no platform skill; the website not read |
| 8 | Embedding the face in PowerPoint | `pptx` skill | 1 day | built: migration 0330; `save()` embeds each face of `manifest.json` marked `embed` that the deck names, if its outlines are TrueType and its `fsType` allows embedding (`scripts/embed-fonts.js`); seen in LibreOffice 26.8 on a computer without General Sans; not yet opened in PowerPoint. Migration 0332: `readDeck` measures text instead of comparing boxes, after a box 0.05 in wider than its text read as a collision on dev and the agent withheld a finished deck; the check now ends by handing the deck over |

The estimates are rough. Slices 1 to 5 change every file the agent makes, before any
office has a design system.

## Open decisions

1. Decided (slice 6a): a new permission, `org:design-systems:manage`, held by the
   roles that hold `org:skills:manage` (the Admin), and every member reads. Who
   owns the office's look is often not who writes its skills: an office hands its
   corporate design to one person or an outside designer, and a custom role can
   now give them that without its skills. A project's own system takes
   `project:manage` on the project, the permission that guards the project's
   settings, so a project admin gives a client's design to their project.
2. Whether a project's anonymous design for competitions comes with office design
   systems or earlier.
