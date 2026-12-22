# Design Language

> **Partly superseded for new work (2026-11-22, [ADR-0192](../adr/0192-archos-design-governs-the-app-as-well-as-the-website.md)).** The design system 3.0 (`packages/brand/`) governs the app as well as the website. For shape, elevation and status colour it wins: „Paper on a desk“ below, and the radius ladder, shadows and status colours that section and „Weight, face and white“ set, describe the app as it is today until the migration moves each surface. Every other section (Principles, Tokens, Type ramp, the Accessibility gate, Touch, Breakpoints, Component layers, Overlays, Motion vocabulary, Do-not) stays in force for new work until the design system's app part replaces it.

> Branding note (2026-07-17): the user-facing product brand — wordmark, tab titles, all UI copy — is **the product name** (`src/lib/brand.ts`). The internal platform name stays unchanged, including this design language and its tokens (e.g. the `--law-blue` alias).

The single reference every page redesign builds against. Goal: an **understated, premium, precise** workspace for architects and planning offices, where they run projects, files, the building model, tasks and research. Two references: Linear for how a workspace people live in behaves (instant, keyboard-first, restrained, one opinion per default), and the architect's own drawing set for how exact its content is (a title block, an index, a sheet that is right or is not). Not consumer SaaS. Calm, trustworthy, dense-but-legible. No gradients, no emojis, no decorative color.

The visual language is **warm paper monochrome + provenance signal colors** (adopted from the click-dummy overhaul, see `docs/design/click-dummy-overhaul-spec.md` §1/§4): warm paper surfaces, a near-black ink ramp, hairline alpha-ink borders, layered soft shadows, **near-black action buttons** — and the *only* chroma in the app is the source/provenance signal system.

**Where it is headed.** The corporate design system 3.0 (`packages/brand/`, its README's „Design rules“) is the source this document follows, at the app's lighter level (§„Weight, face and white“). Where the two disagree, the design system wins and this document is changed in the same change: so far tracking (never tighter than 0) and the one grey (no alpha steps, nothing grey on grey). Inside the app that last rule is **superseded by [Paper on a desk](#paper-on-a-desk-2026-11-10)**: three planes, sheets with an edge and a shadow, and hairlines between list rows.

## Paper on a desk (2026-11-10)

**This section supersedes every conflicting surface rule below, including owner decision D4 (the tonal secondary press) and „one grey, nothing grey on grey“.** The owner approved it; the brand README (`packages/brand/README.md`) stays the website's rulebook, and the app keeps this layer on top of it. Rules below that it overrides carry a **Superseded** mark. Tokens: the final block of `apps/workspace/ui/styles/tokens.css`; ratchets: `apps/workspace/tests/brand-literals.spec.ts` and `bff/utils.spec.ts`. Built in Dateien (Ordner, E-Mail-Eingang, Offene Punkte, Papierkorb), the file preview and the folder brief; every other screen moves when it is reworked, by the recipes below.

**Thesis.** The app is a desk, the office's documents are sheets lying on it, and ink is the only thing that speaks. Chrome recedes, sheets rise, one black action per area.

**Why.** The brand's rules are a website system: „hierarchy comes from size“ works at 44 to 96px display type, an app has 11 to 24px; „no lines, no shadows, one grey“ works for five sections a page, an app has two hundred objects a screen. Surfaces sat at 1.00 to 1.14:1 against each other, type at one weight, and the raised shadow (1px at 4%) rendered as nothing.

### The three planes

Every pixel of a screen belongs to one plane. Name the plane in the class (`bg-paper`/`bg-background`, `bg-desk`, `bg-sheet`), never „the grey“ (`bg-muted`, `bg-secondary` are banned on reworked surfaces).

| Plane | Token | Light | Dark | What it is | Lies on it |
|---|---|---|---|---|---|
| Paper | `--paper` (`bg-background`, and the body's `bg-surface-base`) | `#fafaf9` (the brand's `surface`) | `#0e0e0d` | The working page: a tab's listing, the header band | Rows with hairlines, tiles, sheets |
| Desk | `--desk` | `#f2f1f0` (the brand's `surface-sunken`) | `#171716` | What sits beside or behind the page: the rail, a list column of a split view, the stage behind a document, a choice's track, the hover | Sheets, a picked row, the track's white thumb |
| Sheet | `--sheet` + `shadow-sm` (elevation 1, its 12% edge included) | `#ffffff` | `#222120` | An object: a document's page or thumbnail, a folder, a card, the open mail, an inspector group, the never-used address | Text, rows with hairlines, asides (a left rule), a desk (a stage, a rail) whose sheets are one level up again; never a sheet directly on a sheet |

**The paper and the desk are the brand's own grounds** (`packages/brand/tokens.json`: `surface` `#fafaf9`, `surface-sunken` `#f2f1f0`; the app adds steps under them, never a ground of its own). A white sheet stands 1.04:1 off the paper and 1.13:1 off the desk, so what separates it is its 12% edge and its elevation, which every sheet carries (principle 2); the desk is 1.08:1 under the paper. Two state fills sit on the ladder after the desk, one even step apart: **picked** `#e7e5e3` / `#1f1e1d` (the brand's `line` grey; a row or tile ticked for a batch, a nav pill off its track; `--selected`; 1.11:1 under the desk) and **pressed** `#dcdad7` / `#2a2928` (1.11:1 under picked). **Current and picked, when adjacent, differ by at least 1.2:1 in light** (the open mail's sheet over a picked run: 1.26:1), **and in dark by the current row's edge**: the field border, 3:1 or more on the picked grey (`dark:data-current:shadow-sheet-pointer`), over a fill only just lighter. A picked row has no edge, only its fill. **Current** (the one you are looking at: the open mail, the open tab) is white on the desk, **picked** the selected grey. **A fill is one step down the ladder from the plane it lies on**: a track, a hover or a well is the desk on paper or on a sheet, and the selected grey on the desk (the E-Mail-Eingang's Wartet/Bearbeitet track vanished on its desk column until it took `@3xl:bg-selected`). **Dark is derived, not mirrored: near black, one small step per plane, and the edge separates.** Paper is the darkest plane (`#0e0e0d`, never `#000`, which leaves no step below it for depth and makes white text bloom), the desk one step lighter (as macOS's sidebar sits lighter than its content), a picked row one step lighter again, and the sheet just above it: each step of the ladder (paper, desk, picked, pressed) is 1.07:1 to 1.15:1, as light's are, and a sheet stands at most 1.25:1 off the paper, a menu at most 1.15:1 off a sheet. Until 2026-11-24 the sheet was `#363330`, 1.54:1 off the paper, because the 1.2:1 floor between current and picked was met by lifting the sheet, and every card, field, composer and pane carries the sheet: dark read as grey slabs on black (owner review: „too light“, „I don't like just grey slates“). Still the open mail's row is the lightest thing in its list column (round 2 drew picked rows lighter than the open one, so „nearness“ ranked them above it). A darker desk was 1.03:1 under its paper and the list column vanished. **In dark only a sheet or a thumb is lighter than the plane it lies on**: a press is its plane's own fill with the 12% edge (transparent), a white wash one step up under the pointer; a chip is the desk's fill; a pin is a small sheet. Overlays stack on top: a menu or floating bar is a sheet at elevation 2 (radius 14; in dark its edge at 13% and a lit top edge, as a shadow is invisible on near black), a dialog a sheet at elevation 3 over a 40% ink scrim.

### One edge (2026-11-11)

**A surface draws one edge.** Every elevation token starts with its own 1px ring (`--elevation-xs/sm/md/lg`: `0 0 0 1px var(--edge)` before the drop shadow), so the shadow is the edge. A surface (a card, a menu, a popover, a dialog, a toast, a floating bar, a chip) sets no `border` beside a `shadow-*`; until 2026-11-11 the seven shared primitives (`Card`, `Popover`, `DropdownMenu`, `ContextMenu`, `Select`, `Dialog`, the toast) and about fifty hand-rolled panels kept theirs, and every one of them drew an 8% border inside a 12% ring (owner: „die doppelten Ränder“). A control whose border is its boundary (a radio, a key cap, a toggle, a field), and a border that carries meaning (a series colour, a warning, a dash for a placeholder), keeps its border and takes no ringed shadow; where it wants feedback under the pointer it changes tone, not elevation (`hover:bg-hover`). `tests/one-edge.spec.ts` holds it: no class string sets a neutral `border` beside a ringed shadow.

### Its principles

| # | Principle | Do | Do not |
|---|---|---|---|
| 1 | Three planes | Paper for the page, desk beside and behind it, sheets for objects (the table above) | A grey box on paper or on a sheet and call it a surface |
| 2 | A sheet has an edge and a shadow | Every document, thumbnail, folder, card: `bg-sheet shadow-sm`, elevation 1 with its 12% edge, on paper and desk alike; a sheet without both is a bug | A shadow on buttons in a row of ten; a shadow without the edge; a sheet directly on a sheet |
| 3 | Rank by two channels | Each heading level differs from the next by 1.2x size or a weight step, plus spacing | Same size and weight for a heading and its rows |
| 4 | White with an edge means you can touch it; its shape says what happens | **Press**: 32px, radius 4, the 12% edge and no shadow at rest, its 1px shadow under the pointer (`variant="secondary"`, `shadow-press`). **Thumb**: white with that shadow, only inside a desk track; the current choice. **Sheet**: radius 8, elevation 1; an object that opens (a folder says so with its chevron). **Chip** (Offene Punkte's filters): radius full, 28px, the desk's fill and no edge; picked, the selected grey and a tick; „Alle“ is a chip, picked while no other is. A chip never has the press's shape. **Current** is white on the desk, **picked** the selected grey, **ink** the one primary of an area, the **hover** one step down the ladder from its plane (the desk grey on a sheet; `hover:bg-hover`) | One look for two of these (round 2: a folder, „Ordner anlegen“, the open tab and the view toggle's thumb were one white rounded box); a thumb off a track; a fill laid over the kit's press |
| 5 | Lines for lists, space for sections | One inset hairline between rows (the rule below); 32px between sections, a brief's folded line included (it was 16px above the listing and read as the folders' caption, round 7) | Boxes inside boxes; rules between page sections; a hairline of a list's own |
| 6 | Actions appear where the hand is | A row shows its action at rest only when rows differ in what they offer (a group's „Ablegen“, „Ansehen“). Where every row offers the same action it is a ghost glyph at rest and the labelled press on hover, focus and selection (the Papierkorb's restore), a 44px glyph on a coarse pointer; a row's menu is ⋯ on hover, focus and selection (always on a coarse pointer, `ROW_REVEAL`), on files and folders alike | A column of identical buttons |
| 7 | Colour is a verdict | Ochre needs you, red failed or destroys, green done, always with glyph and word; a dot counts as the glyph only in a legend that keys a bar (the brief's meter) | A hue for decoration, a format, a rank or a person (the photo placeholder's gold PNG chip went; Offene Punkte's markers in the author's hue went; Dateien's avatars are neutral, `tone="neutral"`) |
| 8 | Dense by default, calm by alignment | Row 40 for one line, 56 for a name and one meta line; tiles of sheet + name + one meta line, the list above 50 documents, one left edge, tabular numerals | A third line at desk width, except a row's reason for needing the reader (the mail list's „Anhang prüfen“); explanatory subtitles in permanent chrome; a description on every tile |

**One primary per area.** An area is a pane: the list column, the reader, the preview's rail, a dialog, the page header. Each holds at most one ink press. A floating batch bar replaces its pane's primary while it is shown, and while it is up the reader's primary steps back to the raised press (`DecisionBar yieldPrimary`), so the screen never shows two ink presses for two different batches; the reader's „Verwerfen“ steps out too, so „Verwerfen“ is on screen once. **An empty state's action replaces the pane's primary**: while an empty folder shows its own Hochladen, the tool row's steps back to the raised press (`useSectionPrimaryYields`) and a phone's floating one steps out (`UploadFab`, on `data-empty-level`); two black Hochladen 300px apart asked which one (review of 2026-11-10, finding 8).

**Asks you.** A neutral request that needs the reader (a finding to check, an open question) is no verdict, so it takes no colour (principle 7); at the end of a grey sentence 13px of ink had no weight. It stands as a chip of its own after the quiet status: ink on a white pill with the press's edge, 28px, radius full, a chevron saying it opens (`AsksYouChip`; the brief's folded „1 Befund ›“). White and edged, it is neither a filter chip (the desk's fill, no edge) nor a press (radius 4).

### Hard numbers

- **Type** (General Sans, size/line/weight): 11/16/500 codes only (a format: PDF, DWG); 12/16/440 meta (`text-meta`); **12/16/500 muted label** (`SectionLabel`, the card eyebrow: a column head, a group label over a list such as „Dateien“, a field label such as „E-Mail-Text“); 13/20/500 names and controls (`text-name`); 14/20/440 body; 16/24/600 section (`text-section`: a group heading, the preview's file name, an empty state's headline); 18/26/500 pane title (`text-pane-title`: the open mail's subject); 20/28/500 page title (`text-page-title`, the `PageHeader`, and `PAGE_TITLE_CLASS` where a page lays out its own header); **mono 13/20/440** a string to copy (the project's mail address). Every row's name is `text-name`, the mail list's subject included (it was 14px). Weights 440, 500 and 600 only; a title carries its rank by size at 500 (the page title was 24/600 and the pane title 20/600 from 2026-11-10 to 2026-11-11, and read heavy beside every page that still set its own 20/500 title), 600 is for the 16px heading and for state (a mail or point that needs the reader), 500 for one that waits on a press, 440 for one that is handled; 700 stays the wordmark's. `cn()` knows these sizes (`TYPE_SCALE` in `bff/utils.ts`): before, tailwind-merge read `text-name` as a colour and dropped it beside `text-foreground`.
- **Spacing**: 4, 8, 12, 16, 24, 32, 48. Row 40 for one line, 56 for a name and one meta line (10px around 20 + 16; the Papierkorb, the mail list, Offene Punkte), compact 32 not built. Control 32 (touch 44). **On a phone a row is 56, or 72 with two meta lines; a meta line breaks only at a separator and never ends a line with one** (the Papierkorb's two fixed lines: what it holds, then what stays and who deleted it; Offene Punkte's one line: what, where, who has it, by when).
- **Radius**: 4 control and inline, 8 sheet and card, 14 overlay, floating bar and bubble, full for pills; each step 2px under the first ladder (6 / 10 / 16, 2026-11-24, the founder: „slightly reduce all the radii“). Hand-written values took the same 2px off from 6 up. There is no `--radius`.
- **Corner shape**: in Chrome and Edge every corner with a radius is a squircle (`corner-shape`, since 2026-12-15), drawn at 1.841× its radius: a squircle that size crosses the diagonal where the round corner did (Chromium 158: 368.2px squircle and 200px round both at 57.75px), so a corner keeps its size and a concentric pair stays concentric. Safari and Firefox draw the same radius round. Write every radius in round pixels as before, as a class or in CSS: `config/postcss/squircle-corners.cjs` runs after Tailwind, multiplies each `border-radius` by `--ds-radius-scale`, keeps a full radius (a pill, a circle, 50%) round and lets `inherit` inherit the shape too (`packages/brand/tokens.json` `corner-shape`, `radius-scale`). A radius set from script (`style.borderRadius`) is not seen by it and stays round at its own size. `check-concentric-radius.mjs --live` divides what it measures by the scale.
- **Concentric radius**: a rounded box inside a rounded box takes the outer radius less the gap between their edges (the outer's border and padding), so both curves share a centre. A menu item 4px inside an 8 menu is 4 (`DropdownMenu`, `ContextMenu`, `Select`: a menu is a small list on the surface step, its rows 4px in; at 14 a 220px menu read rounder than every card around it, 2026-11-24); `Command` sits its rows 6px inside the 14 palette, so 8; a 4 tab 4px inside its track makes the track 8 (`Tabs`); a 4 segment 2px inside its track makes the track 6 (`ToggleGroup segmented`, the section nav, the rail's switch); a press 4px inside an 8 floating bar is 4 (the BIM viewer's bars, `FloatingToolbar`). A corner under 4px reads as square, so the outer grows instead. A wrapper that paints nothing (a focus ring around a chip) takes the shape of what it wraps. The rule holds while the gap is at most half the outer radius: further in, a box no longer runs along the curve. A 6 item at 6px inside a 16 menu bulged against the menu's curve (2026-11-24). `scripts/check-concentric-radius.mjs` in `bun run lint` reads the JSX and fails a nesting off the rule, `--fix` rewrites the class where it is written (in the kit for a kit pair), and `--live` measures the rendered `/dev` previews for what JSX cannot show (a class chosen by a condition, a button rendered by a child component).
- **Neutrals**: the table above. **Lines**: hairline `rgb(15 14 13 / 0.08)` (`--hairline`; dark `rgb(245 244 242 / 0.08)`), edge `rgb(15 14 13 / 0.12)` (`--edge`; dark 0.12 of paper white), field border `#8a8784` (`--field-border`; dark `#73716e`): a field is white with it, never a desk well (the Ordner tab's search). **The thumb** (`--elevation-thumb`, `shadow-thumb`): the press's edge and 1px shadow in light; in dark the field border is its edge, since its fill stands barely above the track and the edge 3.7:1 (the open tab and the chosen view were barely lighter than their track, review of 2026-11-10).
- **The press** (`--elevation-press`, `shadow-press`): `0 0 0 1px var(--edge)`; under the pointer `--elevation-xs` (`shadow-xs`), the edge and `0 1px 2px rgb(15 14 13 / .06)`, which is also the thumb's at rest. **Elevation 1** (sheet, `--elevation-1`, `shadow-sm`): `0 0 0 1px var(--edge), 0 1px 2px rgb(15 14 13 / .06), 0 2px 6px rgb(15 14 13 / .04)`. **Elevation 2** (menu, floating bar, a document's page on its stage, `shadow-md`): `0 0 0 1px rgb(15 14 13 / .08), 0 4px 12px rgb(15 14 13 / .10), 0 12px 32px rgb(15 14 13 / .08)`; dark adds the 13% edge and an `inset 0 1px 0` lit top. **A field's list** (a `Select`'s, `--elevation-list`, `shadow-list`) is elevation 2 in light; in dark it takes the field border as its edge, since it opens over a dialog nearly its own grey and the 13% edge was lost there (the share dialog's „Wer diesen Chat sehen kann“, review of 2026-12-11). **Elevation 3** (dialog only, `shadow-lg`): `0 0 0 1px rgb(15 14 13 / .10), 0 24px 64px rgb(15 14 13 / .22)` over a 40% ink scrim.
- **Colour roles**: action = ink; picked = selected grey; hover = one step down the ladder (the wash, below); status = ochre, red, green; provenance hues unchanged; a person is no colour in Dateien.
- **Hover is one step down the ladder, and it is one token** (`--hover`, `hover:bg-hover`; 2026-11-11). The ladder's steps are each 5.5% ink over the one above (sheet → desk → selected → pressed, each within 2 of 255), so one wash, `rgb(15 14 13 / 0.055)`, is the desk on a sheet, the selected grey on the desk and the pressed grey on a picked row, and nobody has to know which plane a row lies on. In dark it is a paper-white wash, `rgb(245 244 242 / 0.04)`, which on the desk is the picked grey within 2 of 255, as light's is. Three rules follow. **An element with no fill of its own takes the wash**: a list or table row, a tile, a ghost or outline button, an icon tool, a menu or picker item under the pointer or the keys (`focus:bg-hover`, `data-[selected=true]:bg-hover`). **An element with a fill of its own names its next step**, since a wash would replace its fill: a chip of the desk hovers the selected grey (`bg-desk hover:bg-selected`), and a sheet answers itself with `hover:bg-sheet-hover` (`--sheet-hover`, the wash laid on the sheet and opaque: the desk grey in light, and in dark lighter than the sheet, where the desk would be a hole in it): a white chip, a choice card, a folder. **No grey is laid behind a sheet**: a folder's tile hovered its 6px inset, a grey frame round a white sheet that read as a second box (owner review, 2026-11-11); the sheet takes the fill now and its shell none (`group-hover`, so it holds while the pointer is on the ⋯ beside it). A file tile still hovers its shell, because its name and facts lie outside the thumbnail's sheet and the fill is what ties them to it. **A picked or open row holds its fill under the pointer** (`bg-selected hover:bg-selected`), or the wash would lighten it; a row that a toolbar overlaps takes an opaque step for the same reason (the inbox dock's `hover:bg-desk`). A block that must hide what slides under it on a hovered row is two layers, the row's plane and the wash over it (`bg-card` around `bg-hover`, the chat history's rename and delete): a named grey there was the wrong grey in dark, a hole in the row. The press is one step past the hover (`Item`: `active:bg-selected`). Before this the hover named a grey by hand and Paper on a desk moved the greys under the names: measured on eight previews, a row or a ghost on a sheet took one of five fills (`accent` two steps down, `muted` and `secondary` one, `card` none at all, and `/40` to `/60` fractions between), the open tab of a project's settings and the tab under the pointer were one grey, and a file row's ⋯ hovered the desk on its row's own desk. Held by `tests/hover-fill.spec.ts`, which also checks the wash against the ladder in `tokens.css`. Every control of the kit stands in every state on `/dev/interaction-states`; captured with `scripts/capture-forced-states.mjs` ([visual screenshots](../ux/visual-screenshots.md#every-state-at-once)).
- **The form says what it is, and under the pointer the element itself goes one step** (interaction review, owner decisions of 2026-11-12). Four kinds, one form each: an **action** is a button, a **place** a tab on a track or a row of the rail, a **choice** a segment, a chip or a box, a **thing** a row or a sheet. A fill goes one step down the ladder; where there is no fill to give (a picture, a field), the edge goes one step toward ink; ink goes one step lighter. Never a shadow, never a movement, never a grey laid behind a sheet. What that decided: **one press beside the primary** (`secondary`, white with its edge, filling to `sheet-hover`; `outline`, a second form for the same role at 230 sites, is gone from `Button`, and the 1px shadow the press gained under the pointer went with it). **One form for a page's places**: the track with its white thumb (`SectionNav track`, the kit's `Tabs`, a segmented `ToggleGroup`: one track, one thumb, `bg-desk` and `bg-sheet shadow-thumb`), except the Ablage's and the Bürobibliothek's places, which are plain words with an ink rule under the open one (`SectionNav words`, KAN-86: the track beside the view's segment and the presses read as one more group of presses); the project settings' grey pill is gone, and an unchosen tab or segment takes ink and the pointer's fill, where ink alone was next to nothing on a glyph. **A card fills, it does not lift** (`RaisedCard interactive`: the tray to the picked grey, the sheet to `sheet-hover`; the 2px lift and the deeper shadow are gone, a second language beside the fill and invisible in dark). **A file tile answers with the edge of its sheet** (`shadow-sheet-pointer`, the edge at the field's border): its thumbnail is a picture, and the grey its shell laid behind it was the folder's second box again. **A field answers at its border** (12% to 30% ink under the pointer, `--ring` with the keys), and an empty box or radio takes the pointer's fill.
- **The keyboard's ring is a mid grey of the ink ramp, never black and never blue** (`--ring`: `#7d7a76`, dark `#959390`, 4.7:1 on its pressed grey; 2026-11-12). It is 3:1 or more on every step of the ladder (sheet 4.3, paper 4.1, desk 3.8, picked 3.4, pressed 3.1) and 4.5:1 beside an ink button, so it is still the indicator WCAG asks for. It was ink at 64%, drawn twice on one band (the page's outline and the control's own ring), which read as a black frame; a click into a field jumped from a 12% hairline to that near-black. Under `prefers-contrast: more` the ring is ink again. The rail still names its step by hand (`hover:bg-selected` on the desk); that is the same grey and they may take the wash when they are next touched.
- **Contrast**: text 4.5:1; control boundary 3:1; **two neighbouring planes on the ladder (paper → desk → selected → pressed) step at least 1.07:1 in both themes** (light: 1.08, 1.11, 1.11), a sheet always carries its edge, and paper to sheet is at least the brand's 1.04:1 (the paper is never white). Changed from the critique's 1.15:1: its own light neutrals step 1.08 and read apart in every capture, so 1.15 was a rule its numbers broke; dark steps 1.08, 1.08, 1.15. Held by „the neutral ladder“ in `brand-literals.spec.ts`.

### Recipes for the next screen

- **Page header** (`PageHeader` with `crumb`, as `ProjectSectionFrame` builds Dateien): a 12/16 muted crumb of where the page is, the page itself as the 20/28/500 title, the places under it. In the Ablage the page is „Ablage“ on every place (Dateien, E-Mail-Eingang, Offene Punkte): the open place is the word with the rule under it, never a second title („E-Mail-Eingang“ over the inbox titled it until 2026-11-24, and the head jumped a row on every switch). **The title has its row and the tools have theirs** (review of 2026-11-10): the title at full width, two lines at most, then cut at its end with the whole of it as its tooltip. **The Ablage's head** (KAN-86, 2026-11-20; on every place since 2026-11-24): over the title the project and who sees it („Wohnbau Seestadt · Projektteam“); under it one row that never wraps and is 36px tall on every place, with tools or without (`files-tool-row`, `h-9`): the search, flexing from 160px up to 576px (`TOOL_ROW_SEARCH_CLASS`), then at the row's end „Auswählen“, the bin as a glyph that opens the Papierkorb as a window (`?bin=1`, `FolderBinDialog`; the old `/files/bin` redirects there), Hochladen and ⋯; under that row the places as words, their rule on the band's rule. **No press in the head is ink**: Hochladen is the raised press, so the empty level's own Hochladen is the pane's only ink. Hochladen's menu gathers every way in: „Dateien auswählen“, „Ordner hochladen“ and, in a project, under „E-Mails“, „Per E-Mail senden …“ and „Outlook-Archiv importieren …“. Behind ⋯: the view (Kacheln, Liste), „Filtern und sortieren“ (the filter's window, anchored to the ⋯, which carries the count of active filters) and „Ordner anlegen“; the view, the filter and „Ordner anlegen“ have no press of their own at any width. Beside a long folder name the tools had wrapped into three rows at 1440px. **The three shelves have one head** (`ShelfHead`, `components/shell/shelf-head.tsx`, since 2026-11-24): the project's Ablage (`ProjectSectionFrame`), the Bürobibliothek (`OfficeShelfHeader`) and Meine Ablage render it, each with its own crumb, title and places, so a rule of the head changes all three at once; Meine Ablage had kept a hand-drawn head of its own, which put the folder in the title and the way there in the crumb on a desktop too, and stood its tool row 8px higher. Meine Ablage's crumb is „Persönlich · Nur Sie“, its title „Meine Ablage“ with its count, and it has no places. The Bürobibliothek takes the same header (review of 2026-11-11; since KAN-86 a page beside the rail, no longer a sheet over the page, and with no Schließen): the office's name as its crumb as a project's name is over the Ablage, the tool row, then its places „Dateien“ and „Normen & Richtlinien“ as words, the latter with the count of norms waiting to be confirmed, and no standing subtitle. Its tool row has the bin glyph where the Ablage's has it (KAN-90, 2026-11-24): it opens the same window (`?bin=1`, `FolderBinDialog` with the office shelf) listing the Bürobibliothek's own Papierkorb. Normen & Richtlinien renders the same header (`OfficeShelfHeader`, a `ShelfHead`) and one tool row of its own in the same place (search, Hochladen, ⋯ with „Zu bestätigende prüfen …“, „Thema anlegen“, the chosen topic's rename and delete, „Aus Ordnern übernehmen“ and „So funktioniert es“). **Its norms are one list** (KAN-86): over it the categories „Alle“, „Zu bestätigen“, „Neuere Ausgabe“, „Prüfung fällig“ as words, each count in a pill, ochre where something waits for the reader („Zu bestätigen“, „Neuere Ausgabe“), and on its right the filters „Alle Themen“ and „Alle Arten“; the topic is a column and a filter, no tile, and no notice strip repeats the waiting norms. A Stand chip is never blue: what asks is ochre (`warning`). Switching the places moves neither the title, the places nor the tool row. **Going into a folder reads the same in every shelf** (`components/shell/section-place.tsx`; on a desktop the recipe „Inside a folder“, the head standing still with the path line under it): on a phone the crumb is the way there with every step a way up and a drop target („Atelier Nord › Bürobibliothek › Planung“, the middle levels folded into „…“, a menu of them), the title is the folder with what it holds beside it, and the title's line starts with ← one level up, in the same place however deep the folder is (on a desktop the ← starts the path line). The Bürobibliothek had a path row of its own under its tools („Zurück zu …“, a second „Alle Dateien“) and kept „Bürobibliothek“ as the title in every folder. **Every section's head stands on its content's left edge**: the header's children take the 1280px content container (`SECTION_CONTENT_WIDTH`, centred from a 1440px section), and so does every section's page (`listing-container`; the Übersicht's settings were centred at 1152px under a title at the screen's edge). **The band ends in one rule** (`SECTION_HEADER_CLASS`, `border-b border-border`, as before 2026-11-10): with white space alone the tool row read as the listing's first row. It is the only rule Dateien draws between blocks. What follows the rule starts 24px under it (the brief's line, the E-Mail-Eingang's list and mail, which had started on the rule). The row measures itself (`SectionToolTier`): from 680px every press with its words; below, on a tablet beside the rail, Hochladen keeps only its glyph. **Every place starts the tool row with its search** (2026-11-24): the same field (`FileSearchField`, `size="sm"`, `TOOL_ROW_SEARCH_CLASS`) in the same box, measured at 1440px at x 112, y 90, 576×32 on all three, its placeholder saying where it searches („In der Projektablage suchen …“, „Im E-Mail-Eingang suchen …“, „In den offenen Punkten suchen …“); the E-Mail-Eingang and Offene Punkte had only their tools at the row's end and the row read half empty. Each filters what its place lists as you type (the E-Mail-Eingang the mails of the list on show by sender, subject and attachment names; Offene Punkte the points by their text, document and assignee; both only what is loaded, and both keep the query in the address, `?q=`, as their filters live there), Escape clears it, and a search that finds nothing says so in the place's own empty state with „Suche leeren“. Another place's own tools (the E-Mail-Eingang's „Adresse kopieren“ and „Mehr zur Adresse“, Offene Punkte's Protokoll) stand at the tool row's end (`ml-auto`), where Hochladen and ⋯ stand on Dateien: the place passes the whole row as its tools (`ProjectSectionActions`, `ShelfHead`'s `tools`), and only on a phone puts its tools on the title's line (`onTitleLine={phone}`, `toolsAtEnd`). **Switching the places moves nothing in the head**: the crumb, the title, the tool row and the places stand where they stood, measured at 1440px (the places at y 140 on all three; they stood at 80 on the E-Mail-Eingang and Offene Punkte, 60px above Dateien's). The head belongs to the project's layout (`projects/[id]/layout.tsx`, `ProjectSectionFrame`), so a switch never mounts it again; only the content under it changes, and `files/loading.tsx` answers a switch at once in the content area alone (keyed per place, so a folder or a mail of the same place keeps its page). The tabs keep every name in a narrow section and give up their glyphs instead; a strip that scrolled cut „Papierkorb“ off. **No standing subtitle**: a place's list says what it holds. The tabs stand 24px under the title block (16px on a phone), so they read as the title's places and not as its last line. On a phone the page starts with its title at 16/24/500 („Ablage“ on every place, an opened mail titled by its place as a folder titles the page), with no crumb: the way back starts the title's line and the app's search ends it (the rail's rules, „No project name stands above a phone page“), the tabs name only the open place (the others are their glyph, `SectionNav compactOnPhone`), and a page whose tools fold into one ⋯ puts it on the title's line (`ProjectSectionActions onTitleLine`: the E-Mail-Eingang's address, Offene Punkte's Protokoll); Alle Dateien's search keeps its row, the E-Mail-Eingang's stands at the top of its list under its two lists' switch, and Offene Punkte has none on a phone.
- **Inside a folder** (the Dateien place below its top level; KAN-86, 2026-11-20, which replaced the 2026-11-10 rule that the folder titles the page and that no path row is drawn): **the page is the „Ablage“ and its first place is „Dateien“** („Documents“ and „Files“; it replaced „Dateien“ and „Ordner“: beside the office's „Büroablage“ the page's name read as the same place, and the office's shelf is now the Bürobibliothek). **The head stands still at every depth**: the crumb „Projekt · Projektteam“, the title „Ablage“, the tool row and the places do not move when a folder opens; so do the Bürobibliothek's and Meine Ablage's (`ShelfHead`: at 1440px the crumb at y 16, the title at 36 and the tool row at 88 in all three, the path line on the band's rule, at 181 under the places of the Ablage and the Bürobibliothek and at 141 in Meine Ablage, which has none). **Under the places a path line** (`SectionPlaceLine`, `section-place.tsx`) carries the way there: ← one level up, then „Ablage › Abgabepläne › … › Index C“ in muted 13px, the open folder in ink with what it holds beside it („240 Elemente“), one hairline under it; each step is a way up and a drop target, cut at 16rem with its whole name as its title; past two levels the middle folds into one „…“ that opens a menu of the hidden levels (`trailSteps`, `folder-trail.tsx`, through `ProjectSectionPlace`). At the top level there is no line. On a phone the head keeps the earlier form: the folder is the title, a one-line crumb in 13px stands above it without the project (the parent, and the levels above it folded into „…“), and the title's line starts with the ← one level up. While the field filters, the query is the place on the same line: „Ablage › Suche: „Bericht““ with „21 Treffer“ beside it, each result's folder a line of its own over its facts; Enter searches the contents in place and opens no window (the field says where it searches: „In der Projektablage suchen …“). **The read state is the list's last line** („Alle 2 Dokumente gelesen in diesem Ordner“), and only when something could not be read an ochre line stands at the top („2 Dokumente konnten nicht gelesen werden. Ansehen“, `UnreadHint`). A folder's description, where it has one, is the first line under the path line; „Beschreiben …“ is in the folder's ⋯ one level up. Held by `folder-trail.spec.tsx`.
- **List row**: 40px for one line, 56 for a name and one meta line, the hover the desk, a leading column (checkbox, avatar, format, glyph, marker) hanging left of the text. **One inset rule** (`ROW_HAIRLINE` in `ui/components/ui/row-hairline.ts`): the line runs from the row's first text to the list's text end. The list sets two numbers, `--row-text` (row edge to first text) and `--row-end` (its right padding), and nothing else; the last row has none, and a row with a fill of its own (`data-filled`: the open row, a picked or selected row) has none on either side. A table row takes `TABLE_ROW_HAIRLINE` (`--row-lead`, `data-row-text`, `data-row-skip`; a pseudo-element on a `<tr>` became a table column). A row wrapped by a context menu takes the menu's `asChild`, so it stays its list's (or its table's) own child and `last:` still finds the last one. A list row's summary sits on the name's line in muted 12px, in what is left of it, or is its one meta line („14 Dokumente · gelöscht von … am … · bleibt bis …“). Its action stands on the column's right edge (principle 6: shown at rest only where rows differ in what they offer), or in that slot one muted line saying why there is none. A page-wide list keeps its text to a measure (the Papierkorb's 880px, Offene Punkte's 720px) and stands what is scanned down the page (who has a point, by when) in a column on the right edge. **Tables**: the column head is the table's first row, above the folders; a folder is a row of the file table (`folderRows`, `FolderRow` in `folder-table-row.tsx`) with the file rows' 40px and columns, its count in the Größe column; numbers right-align to their head, dates left-align; a chip in a name line is 20px. On a phone the lone „Name“ head goes and every row has its ⋯. The head and Größe step in from a 36rem list and Hinzugefügt from 42rem (at 1024px beside the rail both were gone with their head); below that a row's second line says them in 12px („388 kB · vor 7 Tagen“, a folder's „7 Elemente · vor 7 Tagen“), so every row is 56px; a folder with nothing dated says „—“. The head is pinned while a long level scrolls under it (`Table scrollX={false}`).
- **Tile**: a sheet (the document's first page or kind sketch, 124px, white even when there is no picture: the glyph says what failed), what is open and in progress on the sheet's foot, then the name (13/20/500) and one meta line right under it, format · size · age; a row's tiles stretch to one height and the meta line stands at the foot, so every meta line of a row shares a baseline. **One rule names every file, on a tile and in a row** (`fitName`, `FittedName`): whole, broken only after a space, `_`, `-` or `–`, never inside a word; else the middle goes, keeping the extension and up to 8 characters before it, the head at least 6 characters, „…“ glued to both; else the end goes. Two lines on a tile (the first leaves its end to the ⋯ that stands there), one in a row. „Tragwerksplan/ung“ and „R…Stand-2026-11-03.pdf“ were three rules for one name. No description; the chat's card without a meta line keeps the summary as its second line. **No upload tile among the files**: a dashed „Dateien hierher ziehen“ cell stood in the grid as a file that was not one; the header's Hochladen is the one upload, the whole page takes a drop, and the foot of Hochladen's menu says so with the formats and the limit. A folder is a sheet 56px tall (glyph, name, what it holds, a chevron at its end; its ⋯ comes in left of the chevron) inside the same 6px inset (the sheet itself takes the hover, see Hard numbers), its name on one line cut at its end with the whole name as its title: a folder's start tells it apart, and a three-line name made its row 138px beside rows of 82. On a phone it stands one to a row, 240px at least so its name is whole (two to a row cut both names), as a 48px sheet with its ⋯ at its end, always shown, and the rows stand only their tiles' 6px insets apart: at 56px with the grid's row gap, three folders took a third of the screen. The phone's Hochladen is a 56px round glyph. **Every level has one grammar**: the folders first, a grid of their own, then the files, each under its label („Ordner“, „Dateien“, 32px apart, 12px over their sheets) when both kinds are there; a subfolder mixed them in one grid and stretched a folder to a thumbnail's height. A level of more than 50 documents opens as the list (`fileViewFor`), unless the reader chose.
- **Split view** (the E-Mail-Eingang): two whole objects on the title's edges, 16px apart and 24px off the foot so both show their corners: the list on the page itself, no panel behind it (a grey panel beside the white reader read as two boxes, owner review 2026-11-25), the reader a sheet. **The reader is never empty at desk width**: arriving with nothing open replaces the URL with the first mail (`useOpenFirstMail`, from a 48rem split; never on a phone, where opening hides the list). The open row is the selected grey, flat, 4px apart from a run of picked rows (one grey fused them into one block; as a white sheet with a shadow it read as a card lifted out of the list, owner review 2026-11-25), picked rows the same grey with their box ticked, and a selection's bar floats as a sheet at elevation 2. **The reader's foot** is pinned to the sheet's foot (24px off it, the content scrolling under it, a faint shadow while it does): the muted sentence of what one press files on the left („In E-Mail-Verlauf „Stellplatznachweis“ ablegen (wird Fassung 4)“, the press's accessible description), shown only once the choice it repeats has scrolled out of view, then „Verwerfen“ and the primary „Ablegen“. A thread is a heading in ink over its rows, with no press of its own. The „Wartet“ notice keeps to 64ch.
- **Inside a sheet** (the reader, a dialog): no grey boxes and no second shadow. A list keeps its hairlines and bleeds by its row inset; an aside (the header's details, a calendar invitation, what can still be restored) is set off by a 2px edge rule and 12px of indent, as a quote (`QuietPanel`); a disclosure is muted 12px with its chevron turning („Ganze E-Mail anzeigen ⌄“). The pinned action foot takes the sheet's own white. A sheet may hold a desk (the preview's stage and rail); the sheets on that desk are one level up again (the page at elevation 2, the rail's groups at 1).
- **Inspector** (the preview's rail): the rail is the stage's desk continued, no line between, and the desk runs under both columns so the rail's scroll fade dissolves into it (it showed the dialog's white); each group is a sheet (`InspectorGroup`) with hairlines between its rows; the one primary and the raised secondary stand on the desk. The dialog's title is the file name at 16/24/600 with its meta 12 under it; a summary in the rail is body, 14/20/440; „{productName} hält es für“ and the type share a line, the type 13/500.
- **A brief over a listing** (`FolderBrief`): folded, one muted line with its glyph on the column's edge, 24px under the tool row and 32px over the first label, so it reads as the level's line and not as the folders' caption (the upload tray's sheet stands 24px over it); shown on a phone at every level too. Open, a sheet whose edge stands on the column's edge and whose content is 16px in, its sections kept to a 720px measure with each action right after its own sentence („Anzeigen“ stood 1300px from it), on a phone inside the 16px gutters with its full edge and radius. **What it found sits with what it read**: at the project's root the findings from the documents (`DocumentFindingsSection`) are a section of the brief's sheet after what needs the reader, a heading by weight over one row per finding (its glyph and sentence in ink, the documents it rests on in the 12px meta line); folded, what it read is the quiet line and the findings an „Asks you“ chip after it („1 Befund ›“, which opens the brief); the upload report's link (`#document-findings`) opens the brief. They were a bordered box across the whole page above the brief (dev, 2026-11-10): two strips about one subject, the first off the column. A finding is a pointer to check, so it takes no hue (principle 7). Held in `folder-brief.spec.tsx` („what it found“).
- **An empty state's object** (the never-used address) is a sheet on the paper; in a dialog the dialog is the sheet. The empty state's glyph sits on a small sheet too (`EmptyStateDisc`), never a grey tile. Its headline is `text-section`; with an object under it, the glyph, the words and the object stand on the column's left edge (never centred in the pane at an edge of their own).

### What round 7 changed in the concept, and why

An independent review graded the 200 states of `/dev/files-page?project=real` (2026-11-10, 25 findings). What it changed:

1. **The header is two fixed rows and a tool row** (the recipe „Page header“): the title never shares a line with a tool, the tool row never wraps and gives way in measured tiers.
2. **„Ordner“ is the first tab**, „Dateien“ the top level's title, the folder the title inside it with its count beside it; a phone gets a crumb without the project.
3. **One rule names every file** (`fitName`): never broken inside a word, cut in the middle keeping the extension, the ellipsis always drawn. Folders are cut at their end, on one line, in cards of one height.
4. **One grammar at every level**: folders first, then files, labelled when both are there.
5. **An empty state's action replaces the pane's primary**, and a neutral request „asks you“ as an edged ink chip (principle „One primary per area“, „Asks you“).
6. **The read line has air** (24px over, 32px under) and stands on a phone at every level.
7. **The list keeps its columns at a laptop's width**, a narrow list says them on a second line, the head is pinned.
8. **The selection bar** names its count and its one action (the move keeps its word on a phone); „Alle auswählen“ is a text press beside it, as the upload tray's „Alle abbrechen“ stands on its headline's row. A transfer reads „3,0 von 6,0 MB“ (`formatByteProgress`).
9. **A tag still stored in German reads as its translation** in English (`tagLabel`), and matches its stored value too.
10. **The dark thumb carries an edge** at 3:1 against its track.

**Open proposals, not built** (they change the approved language and wait for the owner):

- **A file is one sheet** (finding 23): a folder is a sheet with its name inside, a file a thumbnail sheet with its name loose below, and selection lays a grey slab behind both. Proposed: an object is one sheet (thumbnail, name and meta inside one edge, 12px padding), and a picked object wears a 2px ink ring instead of the slab.
- **Tabs as underline tabs on the paper** (finding 25): the view toggle and the places use the same desk track for two meanings (a view of this level, a place beside it). Proposed: the places become underline tabs, the track stays the view's. Only the dark thumb's edge (its half that was a contrast fault) is built.

### What round 6 changed in the concept, and why

Built against the first real project on dev (2026-11-10), which the previews had not drawn: five folders and two loose files at the root, a finding from the documents, and the levels a person walks into. `/dev/files-page?project=real` now draws them (`?folder=`, `?folders=many`, `?picking=1`, `?brief=open`, `?q=`, `?upload=1`).

1. **Inside a folder the title is the folder** and the crumb the way there; the pane's path row went (the recipe „Inside a folder“).
2. **The findings are a section of the root's brief**, counted on its folded line, not a bordered strip across the page.
3. **No upload tile in the grid**; Hochladen's menu says where else files may go.
4. **Nothing is cut without its whole text in reach**: a crumb's step carries its title, a folder's name wraps before any cut as a file's does (`FileName wrap`; one line cut „Besprechungsprotokolle“ to „B…chungsprotokolle“), the selection's count never shrinks (on a phone the move press keeps its glyph instead), the brief's line wraps, a label never wraps inside a press („Zurück zu / Index C“ did), a finger's 44px ⋯ has a 44px cell (it ran 8px past a phone's table, which then scrolled sideways), and a sheet's edge is never under a band with a fill (the sticky path row painted the page's paper over the findings box's lower edge). `bun run clip-check` walks the states at 1700, 1440, 1024, 768 and 390px and finds each of these.
5. **The upload tray is a sheet on the column** (`UPLOAD_TRAY_SHEET`), its rows 16px in; it was a band from the rail to the screen's edge with a rule under it.
6. **A narrow section keeps its places whole** (a tablet or a small laptop beside the 272px rail): below a 60rem section the header's tools stand under the title instead of three rows beside it, and the level's presses („Auswählen“, „Ordner anlegen“) keep their glyph with their name as title; below 44rem and on a phone every place keeps its word and gives up its glyph: a glyph alone was a place to guess (review of 2026-12-22, which reversed naming only the open one). At 1024px „Offene Punkte“ was cut and „Papierkorb“ gone under the presses.
7. **An empty folder's glyph, words and Hochladen stand on the column's left edge**, not centred in the pane, and no longer send the reader to a sidebar that is not there.
8. **The tile's meta line joins who has it and its facts with the dot** („Anna · PDF · 240 kB · vor 7 Tagen“). A tile nobody is responsible for starts at the file type: a status that is fine says nothing.

### What round 5 changed in the concept, and why

1. **The light ground is the brand's again** (2026-11-10, a pilot office's colleague: the background had drifted away from the new corporate design, „Das helle finde ich passender.“; the founder agreed). Round 3 had darkened the paper to `#f6f5f3` and the desk to `#edece9` so a white tile would stand off the page by its plane; the page no longer looked like the brand. The paper is the brand's `surface` `#fafaf9`, the desk its `surface-sunken` `#f2f1f0`, picked `#e7e5e3` and pressed `#dcdad7` one even step under the desk each (1.11:1), and the browser's chrome follows. A sheet now separates by its 12% edge and its elevation, which round 3 had already put on every sheet. Dark is unchanged. Held by „the light paper and desk are the brand's surface and sunken surface“ in `brand-literals.spec.ts` and the brand check in `app/manifest.spec.ts`.
2. **Dateien's places have air under the title**: the tabs sat 12px under the title block (8px on a phone) and read as part of it. They stood 24px under it (16px on a phone). Since KAN-86 the tool row stands between, 24px under the title, and the places 16px under it with their rule on the band's rule. Held in `brand-literals.spec.ts` („the places stand under the tool row“).

### What round 4 changed in the concept, and why

1. **Principle 6 no longer contradicts the list-row recipe**: „one visible action per row“ produced the column of identical presses it forbade (the Papierkorb's five „Wiederherstellen“). A row shows its action at rest only where rows differ in what they offer; the same action on every row is a ghost glyph until the hand is there.
2. **A chip has its own shape** (it was the press at rest, and „Für Sie“ read as a command): a 28px desk pill, no edge, and „Alle“ as the state of no filter.
3. **Dark has a press rule and a floor between states**: a press is its plane's fill with the edge (round 3 drew it as the sheet, so a press, a folder and a chip were one box), and current over picked is at least 1.2:1 (the dark sheet went from `#2c2a27`, 1.08:1, to `#363330`); Offene Punkte's pins are small sheets, not fixed white discs.
4. **Phone rows and tables are ruled** (56 or 72; a meta line breaks only between clauses; the table's head above its folders, numbers right, dates left), and so are two type gaps (mono 13/20/440 for a string to copy, `text-section` for an empty state's headline).
5. **„32px between sections“ had one exception**, a brief's folded line 16px above the listing it describes; round 7 took it back (32px), since at 16px the line read as the folders' caption.

### What round 3 changed in the concept, and why

1. **Press, thumb and sheet have three shapes** (principle 4 said „raised white = press“ and „white thumb = choice“ and „sheet = object“, which were one look): the press lost its resting shadow, the folder became a 56px sheet with a chevron, the thumb kept the shadow and its track. Held by „press, thumb and sheet“.
2. **The paper is `#f6f5f3`, one step under the brand's surface**, and every sheet carries the 12% edge (was 8% on elevation 1): the commonest pair, a white tile on paper, was 1.04:1 and the contrast floor skipped it. The ladder moved with it (desk `#edece9`, selected `#e4e2df`, pressed `#d9d6d2`) and the browser's chrome follows the paper.
3. **Dark: the sheet is above a picked row** (`#2c2a27` over `#262422`): picked rows were lighter than the open one.
4. **Colour is a verdict, ratcheted where it slipped**: Offene Punkte's markers are ink, ochre only for a point assigned to the reader or overdue (who set it is the name in its meta line; the review keeps the author's hue beside the page, where it matches the pin on the sheet); a mention of the reader in a mark wins by weight on the desk, not by ochre; the preview's avatar and the fixture's slate bars lost their hues; the brief's red dot became a glyph.
5. **One primary per area is defined**: a pane is an area, and a floating batch bar takes its pane's primary while shown.
6. **A sheet may hold a desk; a sheet directly on a sheet is what is banned** (the preview is a sheet holding a stage of sheets, which the old wording forbade).
7. **Rows have two heights, 40 and 56**, and a third line only for a reason the reader is needed (row 40 was the rule while two- and three-line rows shipped). The label step 12/16/500 is in the scale.
8. **Principle 2 no longer names popovers and floating bars**: they are elevation 2, not 1.

Round 2 changed: the dark desk lighter than paper (measured 1.03:1); the floor 1.07:1 per ladder step (was 1.15); one inset rule as a mechanism (`ROW_HAIRLINE`); the tile's meta line right under the name; the rail as desk with sheet groups; asides as a rule, not a box; planes named in classes.

**Not yet done.** Offene Punkte may move out of Dateien later (to the Übersicht, or a place of its own): a pilot office found it does not quite belong among the files, and it stays there for now; compact density (32px rows); the rest of the app (chat, settings, the review canvas) still carries the previous rules; the review rail's mark rows still wrap their meta line; mails carry no read state, so the mail list's weight says „needs you / waits / handled“ rather than „unread“.

## Principles

1. **Restraint is the aesthetic.** Warm paper surfaces (`#f6f6f4`-family, warm charcoal in dark mode), a near-black ink ramp, and **no brand accent color on actions**: the primary action is ink (`#1f2023`, white text; paper-white on ink in dark mode). If everything is highlighted, nothing is. Blue is *not* the action color — it belongs to the Baurecht provenance signal.
2. **Provenance is (almost) the only color.** The one place chroma exists BY MEANING is the source signal system (`--source-law` blue, `--source-project` green, `--source-office` gold, `--source-auto` gray, `--signal-error` red). It runs through composer, citations, history filters, and insights — it is the product's trust affordance. **Color never travels alone: every signal is always icon + label + color together** (a11y and legibility). Green doubles as status "Aktiv"; red is for errors only. There is no general accent: `--accent-pop` was carved out for one in 2026-08 and withdrawn in 2026-09 (§"Accent pop" below has the reasoning, and it is worth reading before proposing another one).
3. **Authority through precision.** The agent cites its sources: the laws and norms among them, and the office's own files. Each claim resolves to a passage a person can open, so citations, legal basis and document provenance must look verifiable and exact on every surface: monospace for identifiers, clear source attribution, never decorative.
4. **Hierarchy over density.** Dense is fine (architects handle complex data), but every screen has ONE clear focal point and a legible reading order. Whitespace does the separating, not boxes-within-boxes.
5. **Motion with a reason.** Movement here is an argument, not an ornament: it says where something came from, that a press landed, or that a change took. Entrance fades with a slight rise for arriving content; smooth height only for a block arriving or folding at or below the reading point (see Motion vocabulary → Height); skeleton→content. **Springs are allowed where the motion's trajectory carries information the endpoint does not** — a panel arriving from an edge, a toggle thumb clicking into its detent, a dropped file landing, a row gliding to its new group. They are physics, not personality: the overshoot budget is **1–2 pixels of visible travel**, so the spring is chosen by distance, never by taste. Everything else — colour, opacity, hover, system-initiated entrance — is a tween, 120–240ms. Never a spring on colour, on legal content, on errors, or on anything repeating more than about five times per screen. Respect `prefers-reduced-motion` absolutely: motion must be droppable with no loss of information.
6. **Every state is designed.** Loading, empty, error, partial, success. Empty states especially are craft opportunities, not afterthoughts — they orient and invite the next action.
7. **Figma is an inspiration, never a template.** When a surface is a tool (search, a register, a panel, a property sheet), it can help to ask how Figma would approach it: a calm canvas, quiet sections, a command field with its shortcut, keyboard first. Take the spirit, not the look: nothing is copied from it, and this document decides every concrete choice (colour, type, spacing, atoms).
8. **Nielsen's ten usability heuristics are a must**, not a taste: visibility of system status; match with the real world (the office's own words: Plannummer, Index, Planstand, Maßstab); user control and freedom (undo, clear, back keeps state); consistency and standards; error prevention; recognition rather than recall; flexibility and efficiency of use; aesthetic and minimalist design; help users recognise, diagnose and recover from errors; help and documentation. A new or reworked surface goes through them one by one, and its PR states for each what the surface does about it, next to its screenshots ([Nielsen Norman Group, "10 Usability Heuristics"](https://www.nngroup.com/articles/ten-usability-heuristics/)).
9. **Question every explanation.** Explanatory copy is welcome where it adds what the surface cannot show (what a search reaches, why a result matched, what a file will hold). Each one first answers why it is needed: when it compensates for an unclear control, change the control, and the sentence may then shrink or go. When it carries real information, keep it short and concrete, in the office's words.

## Tokens (already defined in src/styles/tokens.css)

Use shadcn semantic classes: `bg-background/card/muted/accent`, `text-foreground/muted-foreground`, `border`, `bg-primary/text-primary-foreground` (primary = **ink**, near-black), `bg-destructive`, `ring-ring`. Feedback subtle backgrounds via the `--background-color-feedback-*-subtle` vars (already wired into Badge/Alert success/warning/info/destructive variants — these now resolve to the provenance tints). Never hardcode hex/oklch in components.

**Surfaces (light):** app bg `--background` ≈ #f6f6f4 warm paper · sidebar/rails `--background-color-surface-sunken` ≈ #f1f1ef · cards `--card` = the brand's raised surface `--ds-surface-raised` (#fafaf9, never pure white; a card is told from the paper by its hairline and faint shadow) · input surface `--input-background` = `--ds-surface` · chip/quiet fill `--secondary`/`--muted` = `--ds-surface-sunken` (#f2f1f0) · inset `--accent` ≈ #ececea (the hover is `--hover`, see Paper on a desk). Dark mode is near black with warm neutrals (same warm hues, no cold blue-grays).

**Surfaces (dark):** app bg `--background` = `--paper` #0e0e0d · sidebar/rails `--desk` #171716 · cards and fields `--card` = `--input-background` = `--sheet` #222120 · popovers and dialogs `--popover` #2a2928 · chip/quiet fill `--secondary`/`--muted` = the desk · inset `--accent` = the picked grey #1f1e1d (the hover is `--hover`). Text is `#ebebea`, muted `#a3a19e`. Every dark neutral is declared once, in the paper layer's `.dark` block of `tokens.css`; the `.dark` block after `:root` holds only the signal colours.

### Dark mode is derived, not mirrored

Dark builds depth **differently on purpose**: on paper a card separates mostly by
its drop shadow, and on near black a shadow contributes nothing. Before re-tuning
a dark surface, know why it is shaped this way:

- **Elevation is carried by the edge and a small step, not by a big lift.** Each
  plane is one step (1.07:1 to 1.15:1) above the one it lies on, and a sheet, a
  menu and a dialog are told from it by their paper-white edge (12%, 13% for an
  overlay). A wider step per plane compounds: a card in a card in a pane grew to a
  grey slab, which is what the first dark rounds shipped.
- **Raised planes get a lit top edge.** `--elevation-md/lg` in dark open with an
  `inset 0 1px 0` paper highlight: light comes from above, so a floating surface
  catches it on its top edge. `--elevation-xs` stays without it: on a chip or
  button that highlight reads as a seam.
- **Shadows anchor rather than lift.** They are deeper than light's and only
  separate a floating plane from what it covers (dialogs, popovers).
- **Near black, not black.** `#000` leaves no step below the page, makes white
  text bloom (many readers see a halo), and smears on OLED panels while
  scrolling. Text is `#ebebea`, a touch under paper white, for the same reason.
- **A disabled primary recedes**: a 7% ink wash with its glyph at 35%, never the
  ink button at half opacity, which on near black was a mid-grey square and the
  brightest thing on the screen (the composer's send).
- **Surface direction is preserved from light:** paper < desk < picked < sheet
  < popover.

Two failure modes this replaced, worth recognising if they reappear: a token
defined as a `color-mix()` of an **already transparent** token (that is how
`--input-background` became ~4% paper alpha and every field in dark mode went
invisible), and a scrim built from `--background` at near-full opacity (which
erased the page behind a modal instead of dimming it, so the dialog lost any
sense of sitting *on* something).

**The first paint is already in the theme.** The theme is a client-only fact
(a stored choice, or the OS), so the server renders without `.dark`. An inline
script in `<head>` (`app/theme-boot.ts`) sets it before the first paint, and
`providers.tsx` keeps it in step afterwards; applied from a React effect, a
dark load painted about 700 ms of light paper first. `color-scheme` follows
the theme (`light` on `:root`, `dark` on `.dark`), so scrollbars, form
controls and the overscroll canvas match it.

**Increased contrast is two steps harder, nothing else.** Under
`prefers-contrast: more` secondary text (`--muted-foreground`,
`--text-color-subtle`) takes the next ink step up, the placeholder takes the
old muted step, and every hairline (`--border`, `--input`,
`--border-color-base`) roughly triples. The hierarchy stays; it is only drawn
harder. Both themes are restated in full inside the query, `.dark` second,
because `:root` and `.dark` have equal specificity there. Decorative overlays
that paint the card's colour over content (the streaming caret's veil) are
hidden under `contrast-more:` and `forced-colors:`.

**Ink ramp (light):** #1f2023 (foreground/action) → #55565a secondary → #6f706c muted → #8a8a86 placeholder → #b3b3af ghost. Borders are **alpha ink hairlines** (`rgba(28,30,33,…)` equivalents at .08 base / .12 input / .16 strong / .22–.32 selected), so they composite on any surface. Focus ring is a grey of the ink ramp (`--ring`, see Paper on a desk; ink-based until 2026-11-12), never blue, and it is for the keyboard: the global `:focus-visible` outline is unlayered on purpose, so it survives every control's `outline-none` and gives the keyboard its 3:1 indicator on top of the softer `FOCUS_RING` halo (in a cascade layer, `outline-none` once dropped it app-wide); an overlay's panel never draws one when it takes the focus itself on open. **A field's focus is its border, nothing more.** A text field (`Input`, `Textarea`, `Select`, every search bar, the chat composer) shows `:focus-visible` on a mouse click, so a halo or the global outline on it is drawn on every click: three bands where the reader wanted a caret (Notion #38). `FIELD_FOCUS_RING` / `FIELD_FOCUS_WITHIN_RING` (`components/ui/focus-ring.ts`) turn the 1px border to `--ring` and switch the global outline off (`outline-hidden!`, which forced colours still draw); that border is above 3:1 against paper and against the resting border in both themes. Buttons keep `FOCUS_RING`. **A focus ring snaps.** No transition list in a control names `box-shadow` (a Tailwind ring is a box-shadow) or, on a field, `border-color` (a field's focus is its border turning to `--ring`): a ring that fades in is a ring that is not there yet when the reader looks for it.

**Provenance signal system** — each signal has a base color, a `-tint` surface (for chips/rows on cards), and a `-text` variant (AA-readable on the tint), both modes:

| Token family | Light base | Meaning | Paired icon |
|---|---|---|---|
| `--source-law(-tint/-text)` | blue #2359d3 | Rechtsquellen (RIS, BO Wien, Behörde) | "§" |
| `--source-oib(-tint/-text)` | indigo | **Accent inside law** — OIB-Richtlinien & Erläuterungen | "§" (same as law) |
| `--source-project(-tint/-text)` | green #17914d | Projektwissen (project documents) | doc |
| `--source-office(-tint/-text)` | gold #c08c28 | Bürobibliothek (Office library) | archive box |
| `--source-auto(-tint/-text)` | gray #83837f | Automatisch / **Lücke** (knowledge gap) | globe / gap |
| `--status-active(-tint)` | = project green | status "Aktiv" | dot |
| `--status-done(-tint)` | warm gray | status "Abgeschlossen" | dot |
| `--signal-error(-tint)` | red #c14a38 | errors only | alert |

All are mapped as Tailwind colors (`bg-source-law-tint`, `text-source-law-text`, `border-source-office`, `bg-status-active-tint`, …). **Rule: color never travels alone — a provenance color always appears together with its icon and a text label.** Never use a source color decoratively or for anything but its meaning. `--law-blue` survives only as a legacy alias of the law blue; it is not an accent.

**Accents vs. signals.** `--source-oib` is the one *accent*: a hue inside an
existing signal, not a fifth family. OIB stays `law` everywhere the coarse
stratum is what matters (icon, composer presets, trust grouping, `SourceKind`) —
the accent exists only because OIB and RIS are the two tiers architects compare
most, and a Herleitung fan-out painting both the same blue left the authority
badge carrying that whole distinction alone. Resolve it with `accentForLane`
(`lib/source-kinds.ts`), never by hand, so the Herleitung cards and
the "Belegt durch" chips cannot drift. The type is `SourceTint = SourceSignal |
'oib'`; an accent always keeps its stratum's icon.

**A source chip says its name once.** The authority badge (`AuthorityTag`)
stands only where the label beside it does not already name the authority as a
word: „OIB-Richtlinie 2.1" and „Rechtsquelle (RIS)" carry no second „OIB" or
„RIS" (`labelNamesAuthority`). A chip under an answer is as wide as its name,
up to the width of its row, and truncates only there; it had a fixed 224px cap
that cut „OIB-Richtlinie 2.1, Ausga…" in a row with room to spare.

**Accent pop — tried, and withdrawn (2026-08-27 to 2026-09-01).** There was
one carved-out general accent: `--accent-pop`, a moss/lime green (hue ~126)
taken from the marketing site's chat mock, deliberately a different hue from
`--source-project`'s forest green (hue ~152) so the two would not be read as
the same signal. It marked a moment as live/ready rather than stating a fact,
and it lived on the composer — the focus ring while typing, the send button
once a message was armed.

It is gone, and the tokens with it. Two reasons, in the order they matter:

1. **It contradicted Principle 1**, which this document opens with: no brand
   accent color on actions, the primary action is ink. The exception was
   written knowing that, and the composer is precisely where the rule earns
   its keep — the send button IS the primary action.
2. **A different hue is not a different signal to a reader.** The composer's
   ring is on screen for the entire time somebody is composing, directly above
   an answer whose provenance chips are green. Two greens a few degrees of hue
   apart, one meaning "project source" and one meaning nothing at all, is not a
   distinction anyone makes at a glance — and the one carrying no icon and no
   label is the one that cannot explain itself. Reported as such by the product
   stakeholder, who asked for the grey/black it had been.

The lesson is the one the section already tried to state and could not enforce:
a control that wants to stand out wants contrast, not chroma. The armed send
button reads as armed because it goes from muted to solid and becomes
pressable — the colour was carrying a distinction the contrast had already
made. **Do not reintroduce a general accent token.** If a future surface needs
"live/ready", say it with contrast, weight or motion.

## Type ramp (Tailwind classes — use verbatim)

The ramp targets the dummy's 9.5–24px scale: **20px page titles at 500** (`text-page-title`), **23px hero greeting** (the one larger moment, chat empty state only), and the **12px eyebrow/label convention** (sentence case, medium weight, muted ink; it was 10.5px until 2026-11, when the Dateien review found every section label reading as fine print beside 13px names, below the 11–12pt floor Apple's HIG sets for a label). Nothing but the wordmark is set in capitals: a label in capitals shouts, and the wide tracking it needs to stay legible reads as a rendering fault once the label is in sentence case. Acronyms, file-format codes (PDF, DWG) and keycaps keep their own spelling. **Tracking is never tighter than 0** (the design system 3.0, `packages/brand/README.md`, „Typography“): only the wordmark sets tighter. The ramp's `tracking-tight` on every title was the previous design language's and went app-wide on 2026-11-06; `tests/brand-literals.spec.ts` („tracking“) fails a new one. The few files that may set `uppercase` (the wordmark, format chips, authority tags, initials) are listed in `apps/workspace/tests/brand-literals.spec.ts`; a new one needs an entry there with its reason.

| Role | Classes |
|---|---|
| Hero greeting (chat empty state only, ≈23px) | `text-[23px] font-medium` |
| Page title (20px, 16px on a phone) | `PageHeader`, or `PAGE_TITLE_CLASS` from it where a page lays out its own header; every `h1` takes it (`tests/brand-literals.spec.ts`, „page titles“, lists the few that are not a page's title) |
| Section heading | `text-lg font-medium` |
| Card/subsection title | `text-sm font-medium` |
| Eyebrow / label (sentence case, 12px) | `text-xs font-medium text-muted-foreground`, written once as `.card-eyebrow` and reached through `SectionLabel`; no `uppercase`, no tracking; `TableHead` takes it too (existing `text-xs` eyebrows are acceptable until a screen is restyled) |
| Answer text (16px) | `text-answer` (`--text-answer`, `ui/styles/tokens.css`): the ONE size of an answer's text: prose, lede, standfirst, a block's body, a card's body and title (`.card-body` and `.card-title` read the token). Headings, figures and the caption/meta/eyebrow steps keep their own; a size step inside an answer that expresses no rank is the defect it removed (Notion #38) |
| Body | `text-sm` (leading-relaxed for prose) |
| Body secondary | `text-sm text-muted-foreground` |
| Caption / meta | `text-xs text-muted-foreground` |
| Identifiers (job id, § refs, collection names) | `font-mono text-xs` |
| Numeric stat | `text-2xl font-medium tabular-nums` |

### Weight, face and white (the app's brand level)

The app wears the corporate design with a lighter hand than the website
(owner decision D3: soft radius ladder, faint shadows and lucide icons are the
app's own choices, not defects). Inside that level the rules are the brand's:

- **Superseded by Paper on a desk (600 is allowed for the 16px heading and for state; titles stay 500).** **Content weight is 500.** Emphasis is size and ink, never 600 or 700: a
  title is `font-medium` at a larger size or in `text-foreground`, its
  context in `text-muted-foreground`. Secondary running text is the
  light end, `font-normal`, which is **440, not 400**: General Sans is
  variable and its 400 read thin on paper and charcoal alike (Notion #38).
  `--font-weight-normal` in `tokens.css` sets it once, `body` reads it, and
  nothing is set lighter (`tests/brand-literals.spec.ts`). The card scale in `globals.css` (`.card-title`,
  `.card-headline`, `.card-figure-*`) is 500 as well; its caption and body
  steps read `--font-weight-normal`.
- **One documented exception to 600:** numerals and initials set at 12px or
  smaller inside a badge, marker, count or avatar (a citation marker, a count
  pill, a stepper numeral, a collaborator's initials), where 500 loses against
  its fill. The files are listed in `tests/brand-literals.spec.ts`; a new one
  needs an entry there with this reason.
- **The wordmark** is the product's name (`PRODUCT_NAME`) in capitals, Switzer
  Semibold, tracked -0.02em, drawn only by `Logo` (`kind="wordmark"`, the default). It never
  stands beside a mark: where the word does not fit (the collapsed icon rail),
  `kind="icon"` draws the app icon's glyph, the name's initial, alone. Its face is the `@font-face` in
  `app/globals.css` (`--font-logo`), which the browser fetches only when the
  wordmark is on screen. The PDF exports set it in the same face
  (`bff/pdf/fonts.ts`).
- **Body face** is General Sans (`--font-sans`). **Geist Mono** is the app's
  monospace for code, keycaps, identifiers and the skill editor
  (`--font-mono`); the brand has no mono, and the app keeps one on purpose.
  Its 0 is plain, never slashed: a slashed 0 in a count read as a crossed-out
  zero. The face's own stylistic set (`ss09`) does it, switched on once with
  the family (`--font-mono--font-feature-settings` in `tokens.css`), which is
  why the font comes from the `geist` package and not Google Fonts, whose copy
  has no plain 0 ([gotcha](../contributing/gotchas.md)).
- **The brand has no colour of its own.** It is black and white: warm white `--ds-surface` (#fafaf9), black `--ds-ink` (#0f0e0d) and one light grey `--ds-surface-sunken` (#f2f1f0). The app's hues (provenance signals, status, the data palette, the energy scale) are functional and documented exceptions; add no new one.
- **Superseded by Paper on a desk (the secondary is raised white).** **The secondary press is tonal (owner decision D4, 2026-11-06).** The design system makes it an outline; the owner asked for fewer outlines, so the app's `secondary` button is the one grey on white and white on a grey panel (`data-surface="sunken"` on the panel; the variant reads it). One primary per area stays. Dateien and the E-Mail-Eingang set no `outline` button, held by `tests/brand-literals.spec.ts` („the secondary press“); the rest of the app moves when it is reworked. Which press takes which look, and why bare words are not a press: [A press looks pressable](#a-press-looks-pressable-and-a-choice-sits-on-its-track-2026-11-10).
- **Colour carries meaning, never decoration (owner, 2026-11-10).** One grey and ink are the frame, not a ban on colour: a hue stands where it tells a person something they act on. Ochre (`--warning`) for what needs a person (an overdue point, „Anhang prüfen“, an open point's marker), on the glyph, the words in ink where they must be read (§„Warning gold is a glyph colour“); red (`--destructive`) for a failure and for the press that destroys (its glyph in a row, the whole press in the confirm where it happens); green (`--status-active`) only for a confirmed done state; a count or marker that says „this needs you“ (the filter's `CountPill tone="attention"`). Never to decorate, never to rank ordinary presses, and never as the only signal: the word or the glyph stays beside it (WCAG 1.4.1). Only the brand's tokens (`packages/brand`, `ui/styles/tokens.css`), no new hex.
- **Superseded by Paper on a desk (five neutrals, grey on a white sheet).** **One grey, and nothing grey on grey.** A fill is the one grey (`bg-muted`, `--ds-surface-sunken`) or, for a state (hover, the open row, the selected tile), `bg-accent`; never a step of either (`bg-muted/60`). Inside a grey panel what sits on it is white (`bg-background`): a chip, a thumbnail, a secondary press, as the design system keeps a band's content white. Dateien and the E-Mail-Eingang are held to it by `tests/brand-literals.spec.ts` („one grey“); the rest of the app is not yet.
- **No pure white.** Surfaces are `--ds-surface` (paper), `--ds-surface-raised`
  (`--card`, `--popover`, overlays) and `--ds-surface-sunken`. Pure white stays
  only where something is a document's own paper (the PDF viewer page, a
  review pointer's ring on a page, a diagram export, text on a collaborator's
  fixed-hue cursor) and on printed PDFs (`bff/pdf/theme.ts`: a laser prints
  white, not a warm wash). `tests/brand-literals.spec.ts` lists them.
- **Data colours** (charts and meters) are typed once, in
  `ui/styles/data-palette.css`, with the validator notes; a chart reads
  `--chart-series-N` / `--spend-series-N`. Diagram colours are read off the
  tokens (`diagram-palette.ts`). Nothing else carries a data hex.
- **PDF exports:** ink, paper and greys are the brand neutrals (`theme.spec.ts` holds them to
  `apps/workspace/shared/brand/tokens.vars.css`); the wordmark is Switzer Semibold; the body
  stays Helvetica because the brand ships General Sans only as a variable
  WOFF2, which react-pdf embeds as blank glyphs. A static General Sans Medium
  TTF or OTF from `packages/brand` is the one thing that unlocks it.

### Accessibility gate (WCAG 2.2 AA, light and dark)

`task workspace:a11y` runs axe-core with the WCAG 2.0, 2.1 and 2.2 A and AA rule
sets over every `/dev` preview route (`scripts/a11y-audit.mjs` finds them on disk, so a
new preview is covered without an edit; the older routes still in `scripts/a11y-pending-routes.json` wait for their first audit), light and dark, at 1440 and 390 pixels. It
starts its own `next dev`; it is not in CI yet (see `docs/contributing/ci.md`), so run it before a UI change lands. It fails on any violation not in
`scripts/a11y-baseline.json` and on a baseline entry that is gone, so the list only
shrinks. `ui/components/brand/brand-surfaces.a11y.spec.tsx` holds the structural
rules in the unit suite (jsdom cannot measure contrast). Contrast rules for what
you write: text is 4.5:1 and large text 3:1; secondary text is
`text-muted-foreground` at full strength, never `/60` to `/90` of it; text on a
tint takes the `-text` token (`--source-*-text`, `--status-active-text`), never the
signal colour itself. Disabled controls are exempt, as WCAG 1.4.3 says
("inactive user interface components"); axe skips them. A scrollable region must be
reachable by keyboard (`tabIndex={0}`).

**Answer prose** (`MarkdownRenderer`). Paragraphs and lists hold a
`max-w-[72ch]` measure. The body hyphenates (`hyphens-auto`, words of ten
letters or more, four on each side, `[hyphenate-limit-chars:10_4_4]`) by the
document's `lang`: German compounds („Brandabschnittsfläche") left a ragged
edge and, in a narrow table column, a line of their own. Section headings are
`hyphens-manual`; they read as one phrase. **No `text-wrap: pretty` on prose
that can stream:** Chromium re-breaks the lines above the last as words are
appended, so lines the reader has already read jitter. A heading may balance
only if it arrives whole.

## Spacing & layout rhythm

- **Page container:** `mx-auto w-full max-w-5xl px-4 py-8 md:px-8` (content pages). Chat/full-bleed surfaces are exceptions.
- **Vertical section gap:** `space-y-8` between major sections; `space-y-4` within a section; `gap-3` in tight lists.
- **Card padding:** `p-6` for feature cards, `p-5` for stat cards, `px-4 py-3` for list rows.
- **Radius ladder:** the app's own ladder from the brand package (`tokens.json` radius tokens with `"scope": "app"`, as `--ds-radius-*` in `apps/workspace/shared/brand/tokens.vars.css`; the website never receives them). Small inline things take `rounded-inline` (4px — kbd, checkbox, a tag inside a field); controls `rounded-control` (4px — buttons, fields, selects, tabs, list items; a row inside a menu or a tab inside a track follows „Concentric radius“); surfaces `rounded-surface` (8px — cards, panels, list containers, toasts, tables, code blocks); floating layers `rounded-overlay` (14px — dialogs, popovers, sheets, the command palette); menus and select lists take `rounded-surface` (8px), since a small floating list sits beside cards; chat messages and the composer `rounded-bubble` (14px); `rounded-full` only for what is round (chips, badges, counts, avatars, dots, switches). Tailwind's `rounded-sm/md/lg/xl` are mapped onto the same four steps for code not yet on a semantic name. Each step is written in round pixels; Chrome and Edge draw it as a squircle („Corner shape“). The names differ from the website's `radius-md` (4px, controls) on purpose, so no name means two sizes. Radius is paint: a radius-only change moves no layout box.
- **Glyph sizes:** the glyph sits two steps below its well — `size-3.5` in badges/chips, `size-4` free-floating UI glyphs (pagination chevrons, dialog close, `size-9` wells), `size-3.5` in `size-7` wells, `size-5` in the empty-state/confirm discs. A new well picks the glyph its size already owns; it does not invent one.
- **Borders:** hairline `border` (border-border — alpha ink, composites on any surface). Prefer a single border + `bg-card` over nested boxes. Use `divide-y` for list groups inside one bordered container (the previous language's habit: a reworked surface draws neither, see [Surface rules](#surface-rules-dateien-and-the-e-mail-eingang-2026-11)). Depth = surface step + layered soft shadow (`shadow-xs/sm/md/lg` are bound to `--elevation-*`, and a bare `shadow` is the `sm` step rather than Tailwind's cold black default), never a heavy border.

## Surface rules (Dateien and the E-Mail-Eingang, 2026-11)

What took Dateien and the E-Mail-Eingang from a 5 to a 10 over the 2026-11 review rounds. Apply them to the next surface you rework; each names its reason, and what a machine holds says so (`tests/brand-literals.spec.ts` unless named).

### A press looks pressable, and a choice sits on its track (2026-11-10)

The rounds before scored „reduction“ and had no line for affordance, so 93 presses on Dateien ended up bare words and the segmented controls lost their track: „Als Fassung 4–6 ablegen“, „Auswählen“, „Filter“ and „Mehr zur Adresse“ read as labels, and an unchosen „Bearbeitet“ as plain text beside a filled word. A person must tell at a glance what is pressable and what is a choice, without outlines, lines or a second grey.

- **Primary: filled ink, one per area** (Hochladen, Ablegen, the decision bar's „Einordnen …“, which opens the filing; inside it „Ablegen“).
- **Superseded (raised white, see Paper on a desk).** **Secondary: tonal, for every press that does something** (D4: the one grey on white, white on a grey panel): it creates, files, selects, filters, opens a menu of actions, restores, deletes. „Auswählen“, „Ordner anlegen“, „Filter“, „Mehr zur Adresse“, a thread's „Als Fassung … ablegen“ and „Ansehen“, Offene Punkte's „Prüfansicht öffnen“, the brief's „Anzeigen“, the Papierkorb's two presses, the preview's „Herunterladen“, its ⋯ and „Ändern“, „Korrigieren“ in the reading. A row-end press of a heading or a thread line is tonal too, its 32px overhanging the 24px line.
- **Bare words or a bare glyph only where the press is not the thing:** navigation (a crumb, a back arrow, a tab), a disclosure (aria-expanded: „Vollständige Zusammenfassung“, „Zitierten Text zeigen“), a row in a menu, and an icon-only tool whose row is the target or which belongs to the window (a tile's ⋯ on its frosted disc, a notice's ×, the preview's enlarge and close). Each worded ghost left on these surfaces names its reason in `WORD_GHOSTS_ALLOWED` (`tests/brand-literals.spec.ts`, „a press looks pressable“); a new one fails there.
- **A choice sits on its track** (the hover is superseded: an unchosen segment takes ink and the pointer's fill, see Hard numbers). A segmented control (the E-Mail-Eingang's filter, the grid/list toggle, the filter menu's sort and Zuständig; Offene Punkte's filters are chips since round 3 of Paper on a desk) is a track of the one grey with the chosen item on a white thumb, Apple's segmented control; an unchosen item hovers to ink, not to a fill. There is no trackless form (`ToggleGroup` lost `bare`): every single choice on these surfaces is `segmented` (held: „a choice sits on its track“).
- **One meaning per look: white on the grey track is chosen, the grey alone is a press.** Dateien's tabs sat on a track too (`SectionNav track`): the open tab a white thumb, the others ink on the grey, 28px on a 32px track; since KAN-86 the Ablage's places are words with an ink rule under the open one (`SectionNav words`), so nothing grey in its head is chosen. As a text tab bar with the open tab filled grey (the first try), the reviewer read the open tab as one more press and „Auswählen“ and „Ordner anlegen“ beside it as a second group of tabs, and grey meant „chosen“ in the tabs and „not chosen“ on the filter below them.
- **Rhythm:** presses 12px apart (`gap-3`), the last one's fill on the content edge (no negative margin: a tonal fill is not given back); tonal presses are 32px (`size="sm"`), 44px under a coarse pointer; a segmented track is the control height of its row (the grid/list track holds 28px squares, `size="icon-sm"`, so it is Hochladen's 32px).

**Surface and colour**

- **Superseded (see Paper on a desk).** **One grey, nothing grey on grey.** A fill is `bg-muted` or, for a state, `bg-accent`; never a step (`/60`). What lies on a grey surface is white: a chip, a count, a secondary press, an avatar disc (held: „one grey“).
- **Superseded for the fill (see Hard numbers, „Hover is one step down the ladder“): the hover is `hover:bg-hover`, the picked item `bg-selected`.** **Hover is the one grey, the open or picked item the state grey.** A tile, a list row, a folder row and a mail row hover `bg-muted` and hold `bg-accent` when open or picked; a thumbnail sheet on that fill takes the fill (`bg-transparent`), or it is grey on grey.
- **A box earns its grey.** Folders are a glyph and a name on the page, not grey tiles: they read apart from files by shape (a line, not a sheet), and three grey blocks over a grid of grey sheets was the page's loudest thing. Thumbnails keep the grey: the design system lays cut-outs on `surface-sunken`.
- **Superseded (raised white).** **The secondary press is tonal** (D4): grey on white, white on a grey panel (`data-surface="sunken"`), never an outline (held: „the secondary press“), and every press that does something is one (above).
- **No section lines** (still true for page sections; lists now take an inset hairline, see Paper on a desk). No rule above or below a block, no hairlines between rows, no dashed box, no bordered card around a bar: white space and the one grey separate. A bar pinned over the content it sits in takes `shadow-pinned-foot` (`globals.css`), drawn only while content lies beneath it; a split view's pane divider is a function and stays (held: „no section lines“).
- **Superseded (a floating white bar at elevation 2).** **A mode is a band.** A selection bar under a list is a band of the one grey across its column, its content on the listing's edges, the secondary (white on it) before the primary at the end, in Dateien and the E-Mail-Eingang alike: one row where the column has the room (Dateien), the count above the presses in the E-Mail-Eingang's 26rem list.
- **A bar follows what it decides on.** On a desk the decision bar sits under the mail's content and pins only once the content overflows; on a phone it stays at the foot, under the thumb.
- **An unchecked control draws the field border** (`--ds-line-strong`, 3.4:1): the alpha `--input` measured under WCAG 1.4.11's 3:1 (`checkbox.tsx`, `radio-group.tsx`).
- **The header copies, the dialog shows.** The E-Mail-Eingang's header has „Adresse kopieren“ (the tonal secondary) and „Mehr zur Adresse“; the 45-character address is read in that dialog and in the never-used empty state. Whole in monospace it was the loudest thing in the header, cut in the middle it lost whose it was.
- **The agent's disc claims a suggestion.** The filled `AgentGlyph` stands only where the agent proposes something (a filing target); what the agent read is the brief's and the preview's one glyph, sparkles (held: „the agent's disc“).
- **A member wears their ink, a stranger the neutral disc.** The preview's assignee avatar takes the member's stored ink (ADR-0211, the same as their pins and their cursor); a mail sender, who is no member, is the one grey, white on a grey row.
- **Quiet is the normal case.** All read, nothing open, nothing waiting says nothing or one muted line; ochre is for what needs a person (an overdue point, a mail to check), red for a failure, each with its glyph and word (colour carries meaning, never decoration). A destructive press in a row is tonal like its neighbours with its glyph in red, the word in ink (five red words „Endgültig löschen“ led the Papierkorb, and the same press all in ink read as the same weight as „Wiederherstellen“); the confirm's press is the red one, where the act happens and what cannot be undone is said. An open point's marker keeps its hue: in Offene Punkte every marker means „open“, and it is the same pin, in the same author's hue, as on the page.

**Edges and rhythm**

- **One left and one right edge per tab container.** A listing is the design system's 1280px container with 32px margins (16px on a phone), its header included (`SECTION_HEADER_CLASS`), and so is every Dateien tab (Offene Punkte, Papierkorb, and the E-Mail-Eingang's split view: never a column or a width of its own), so the title and the tabs stand still when the tab changes; a full-width split moved them 80px. Every element's content stands on those edges. The container is `listing-container` (`globals.css`, held: „one ramp, one scale“).
- **Centre the container only where nothing stands beside it.** It keeps the section's left edge (beside the app rail, the rail's edge) and centres once the section is 1440px wide or more, by a container query on the section frame (`@container/section`): the page cannot ask whether a rail is shown, and a 1440px section has none beside it on a laptop and is a wide screen otherwise, where 192px of paper on one side read as a page that had slid.
- **On a phone a grey panel spans the screen** rather than bleed into the 16px gutter (the open brief, the mail's groups, the address panel: `-mx-4`, square, 16px inside); 12px of bleed left it 4px from the glass. A pill does not bleed on a phone (the tabs, the segmented filter start on the 16px gutter): 4px from the glass is cramped, and a band is not a pill.
- **Content on the edge, state fills bleed.** An inset that only holds a hover fill is given back as a negative margin: the file grid by the tile's 6px (`-mx-1.5`), the list by its cells' 8px (`md:-mx-2`), and the brief by 12px, so the first glyph stands on the title's edge. A fill that is always drawn is the edge itself and is not given back: a tonal press ends on the content edge with its fill, under Hochladen's, and a track (the tabs', a segmented control's) starts on it. Inside a tile the name sits on the thumbnail's edge, no inset of its own (held: „one left edge“).
- **Equal gaps between like sections, 24px or so on the 4px scale:** tabs → brief → folders → label each about 24px of visible white; a label sits 12px over what it heads, nearer to it than to what precedes it. Tiles are 24px apart (a 12px gap and their two 6px insets).
- **A level's tools end the row that names the level.** In the Ablage they stand in its tool row (`ProjectSectionTabActions`): „Auswählen“ as a press, „Ordner anlegen“ behind ⋯ (KAN-86); inside a folder they end the path row; on a phone they are the ⋯'s first entries (iOS Files' order). A row that holds only two presses is a row too many.
- **A phone's tools sit under the tabs**, never above them: the tabs stay put from tab to tab (`project-section-frame.tsx`). A tab with many tools folds them into the ⋯ of that row (Alle Dateien); a tab with one or two keeps them visible there, in the desk's look (the E-Mail-Eingang's tonal „Adresse kopieren“ and „Mehr zur Adresse“, Offene Punkte's „Offene Punkte exportieren“): a press that turns ghost on a phone is a second look for one press.

**Type and words**

- **A name is one size wherever it stands:** 13px medium in a tile, a file row and a folder row. **One size per band:** the tabs row's tools take the tabs' 14px.
- **A count is the muted pill** (`CountPill`), never brackets: „Bereit 3“, as the tabs write it; on a grey surface the pill is white.
- **A level outranks what it holds:** a section heading of a list is 13px in ink, a group inside it (a mail thread) 12px muted, and a group ends 24px before the next row.
- **A card has three styles at most.** The preview's reading card: the summary at 14px, the type at 14px medium, everything else the 12px muted meta (facts, label, disciplines, topics); seven styles in one card read as unranked.
- **A sender is a name and an address, told apart by tone:** the name in ink, the address muted beside it, no ‹ › around it; the line under it (trust, arrival, „Details“) is joined by the one separator, not by 12px gaps.
- **A label is muted, its value ink.** The brief's „Worum es hier geht“ and „Wo es hakt“ are 12px muted; what they hold is ink, since that is what is read.
- **One separator.** A line's clauses are joined by `CLAUSE_JOIN` (`bff/format.ts`): a middot bound to the clause before it by a no-break space, so a wrap never starts a line with „·“; a middot set as a flex item stands 4px from each neighbour (`gap-1`), the bound join's width. On a phone a clause that would wrap („bleibt bis …“) takes its own line with no dot. A clause that says zero is dropped („6 Dokumente“, not „6 Dokumente · 0 Ordner“) (held: „one separator“).
- **Controls in a bar are 12px apart, fill to fill:** the search field, „Auswählen“, the bin, Hochladen and ⋯; the search, „Adresse kopieren“ and „Mehr zur Adresse“; a pair of presses (Kopieren and Als Kontakt sichern, Besprechen and Kolleg:in fragen), each `gap-3` with no padding given back. A back press gives back its padding (`-ml-3.5`): the arrow stands on the gutter. The grid/list track is 32px (28px squares, `size="icon-sm"`, on its 2px), the search field's height. A row's text line is 20px (`leading-5`), so a chip adds no height.
- **One type ramp, one scale.** Text is 11px (codes, counts), 12px (meta, labels), 13px (names), 14px (body, headings in a list), 16px (fields on a phone) and 18px (a mail's subject); line heights are the named steps (`leading-snug` for names, `-normal` for meta); radii by their ladder names; a press is the kit's `size="sm"` (32px, 44px under touch), never a 28px override; presses in a bar are 12px apart (held: „one ramp, one scale“).
- **One absolute date form.** A date that matters reads in the locale's medium form („06.11.2026“, with the time where it matters: a mail's arrival); recency in a list reads relative, written out („vor 3 Stunden“, „vor 1 Monat“: months and years in numbers, never „letzten Monat“ beside „vor 4 Monaten“). A due date is the same form (`formatCalendarDay`), not „8. Nov. 2026“ beside „06.10.2026“.
- **A missing press says why.** Where a row's action is not offered (a folder the reader may only read in the Papierkorb), a muted line in its place says so (`restoreBlocked`); a hole where the press was is a question nobody answers.
- **A count on its way holds its width** as a skeleton pill, so the tabs after it do not jump when it lands.
- **One press per act.** Where a section is one thread and nothing else, only the thread's press files it; two presses 40px apart for the same mails was a choice with no difference.
- **Rows touch.** Rows of a list sit without a gap, so two picked rows read as one region, not two boxes with a sliver; where two picked rows meet their corners are square, so the seam shows no notch.
- **An empty state is one column**: its words and its panel share one width (512px) and one left edge, the words 24px above the panel, not a centred paragraph over a left-aligned card. An empty state without a panel stays centred. An empty detail pane is one muted 14px line under a muted glyph; while mails are picked it says what the bar does, not the count the bar already shows.
- **A label names what it heads:** the root's files are „Dateien“; „Zuletzt hochgeladen“ promised a subset.
- **What is in progress or open stands in one place.** In the list „Wird gelesen“ and „4 offen“ follow the file's name; on a tile both sit on the sheet's foot, „4 offen“ above „Wird gelesen“. A Status column held one and not the other, and a chip line under the summary left the row's other tiles a 50px hole. Sorting by status stays in the filter menu. Chips on a sheet or in a row are one size: 20px, 11px.
- **A search hit marks why.** The query's words stand in ink at 500 inside the muted passage, and for a long compound its stem too („Fluchtweg“ answers „Fluchtwegbreite“); the rank is shown only while another column orders the rows, since sorted by relevance the order is the rank.
- **A code is a word, not a disc:** the list writes a file's format as the tile's meta does (11px, muted, its own 32px column, where a folder row has its bare glyph); 8.5px in a 24px disc was below any legible size.
- **Names keep their end.** A file name wraps (`FileName wrap`) or is cut in the middle, never at its end: the revision and the drawing number are the end.
- **A clause drops whole, never cut.** Below 640px the comment chip shows „4 offen · 2 für Sie“ and drops „3 Vorschläge“; the accessible name says the whole sentence. A line that may wrap wraps whole (`text-pretty`), and a phrase that must stay together is bound in the copy with no-break spaces („wiederherstellbar bis 13.11.2026“).
- **A chevron follows its words**, not the far edge of its row: the brief's line ends in its chevron.

**Structure**

- **A tile row shares one meta baseline.** The footer fills the cell and sets its lines at its foot (`content-end`), so the size and age line is every tile's last line, whichever tile carries a second name line or „4 offen“ (`file-card.test.tsx`).
- **Columns appear only when a row fills them** (`listColumns` in `file-list-columns.ts`): an empty Status column is a promise of nothing.
- **One look for one of these.** The tabs and a segmented control beside them are both a track with a white thumb, and a worded one is set at the tabs' 14px (`[&>button]:text-sm`) (held: „a choice sits on its track“, „one size for a segmented control“). Until 2026-11-10 both were trackless (`bare`), the chosen one the one grey, and the unchosen options read as plain text.
- **A label stands 12px from what it labels.** A filter's label (Offene Punkte's „Zuständig“, „Frist“) sits 12px before its choices and the groups 32px apart; a fixed label column only on a phone, where the groups stack. A heading over rows (a document in Offene Punkte, a thread in the E-Mail-Eingang) is a line as tall as its tonal press, 32px (44px under touch), with less white above it than below the rows, so it stands nearer its first row; a 24px line with the press overhanging it put the press's 44px fill against the first row on a phone.
- **A folder row in the table's columns.** In the list view what a folder holds stands under Größe and when it changed (or was made) under Hinzugefügt, at the columns' widths (`@container/filelist` on the folder group), and the row has no chevron, as a file row has none (held: „a folder row in the table's columns“).
- **One primary per surface:** Hochladen in Dateien, the decision bar's „Einordnen …“ in an opened mail (the mail is read in the pane and decided in that dialog). **While items are picked the bar owns the action:** the section's and the thread's own presses step back.
- **One shape for one pick:** a square checkbox in the list, the E-Mail-Eingang and on a tile (`rounded-inline`), never a circle on one of them. Where rows can be picked the boxes are drawn on every row, not on hover: a hidden box left a column that read as an indent. A picked row or tile holds the state grey, as the open one does.
- **A column only where something can be in it:** the E-Mail-Eingang's handled list has no checkbox column, as an empty 28px gutter read as an indent.
- **Like things, like words:** a folder's count reads „2 Elemente“ in a tile and in a row; a chip beside a near-namesake wears its own glyph (the folder's folder, the Dokumentart's tag).
- **A placeholder is the thing's own shell.** A skeleton uses the real tile, row or pane geometry and draws no row the loaded page does not have; every empty state is `variant="bare"`, never the kit's dashed grey panel (held: „one ramp, one scale“).
- **A section opens 48px under what precedes it, a group ends 24px before the next row;** a section after a group takes the group's 24px into its 48, so the two never add up. Heading rows keep one height with their press or without: a section heading 32px, a thread's line a fixed 32px (`h-8`, 44px under touch, its press's height), so ticking a box, which steps the press back, moves no row.
- **The open tab shows whole.** On a phone the tabs row scrolls the nearest way that shows the open tab, not to its centre (both ends then showed fragments); the row starts on its first tab otherwise.
- **A missing press says why, in its place.** The reason stands where the press would (right-aligned in the press column on a desk, left on a phone with the delete on the same row), not in the meta.
- **Say a thing once per view.** The preview's header carries no type chip and no format box: the rail's reading says what the document is, the facts line under the name says „PDF“, and the name stands on the rail's 16px edge (held: „said once per view“). The never-used empty state does not repeat the subtitle's „warten hier“. A thumbnail that cannot be drawn is its 16px glyph alone; the tile's name says what the file is.
- **Copy names one cause.** „Wartet auf Ihre Ablage, weil der Absender in diesem Projekt nicht ablegen darf“, not „nicht freigegeben“ (Freigabe's word, CONTEXT.md) under „Domain bestätigt“; an expired part is „ohne Entscheidung abgelaufen“, so that it can still be restored reads as no contradiction.
- **Every hover reveal has a finger path** (`pointer-coarse:opacity-100`, `mobile-files.spec.ts`): the tile's ⋯ stays visible under touch.

### Reviewing a reworked surface

The rounds that took Dateien from a 5 to a 10 scored each screenshot set on these lines, 0 to 10, by a reviewer who sees only the screenshots. Use the same lines for the next surface; a rubric without a line for something optimises it away (the affordance line was added on 2026-11-10, after „reduction“ alone had turned 93 presses into bare words).

1. Visual hierarchy
2. Whitespace and rhythm (the 4px scale, equal gaps between like sections, one edge)
3. Reduction and cleanliness
4. Consistency
5. Nielsen's ten heuristics
6. Laws of UX (Fitts, Hick, Jakob, Miller, proximity, similarity, common region, Von Restorff, Tesler)
7. Fidelity to the design system 3.0 at the app's level
8. **Affordance:** can a person point to every pressable thing and every choice without hovering, and does nothing that is not pressable look so? Ask the reviewer per screen: „point to every pressable thing and every choice; what did you miss or misread?“, and fix what they misread.

## Touch

Sized on ONE axis — `pointer-coarse:`, never a viewport breakpoint. `md:` asks
about width, and width is a proxy for input device that is wrong at both ends: a
touch tablet past the breakpoint keeps mouse-sized controls, and a half-width
desktop window gets finger-sized ones.

**The floor is 44px on both axes**, and a control reaches it in one of two ways.
Which one is not a matter of taste — it is decided by what is next to the control:

- **Room around it → `touch-target`.** The utility centres a `max(100%, 44px)`
  catchment on the element and lets it overhang, so the drawn control does not
  move and the surface keeps its rhythm. Right for a caption-sized disclosure
  under a card's body, a lone link at the end of a turn.
- **A neighbour beside it → grow it** (`pointer-coarse:py-*`, `min-h-11`,
  `size-11`). Two 44px catchments on rows 33px apart overlap, and in the overlap
  the later element in the DOM takes the tap — the reader presses one row and
  opens the one below it. A confidently wrong target is worse than a small one.

Exceptions, and they are narrow: an inline target inside a sentence (a citation
marker, a mention pill, a prose link) cannot reach 44px without stealing its
neighbour's taps, which is why WCAG 2.5.8 exempts it. Those still grow to at
least the line box they sit in.

**A row of 44px targets wraps; it is never cut off.** At 280px a chat
answer's footer has room for four of them, so its actions are a `flex-wrap`
row capped at the column (`max-w-full`), each label kept on one line
(`whitespace-nowrap`), and the divider travels with the thumbs so it never
ends a line (`answer-footer.tsx`). Beside a plan at 301px the row ran past the
seam (QA, 2026-12-11).

**A list under a field is a popover, not a child.** The review's @ list is
portaled (`composer.tsx`): it hangs from the draft card at the card's x and width,
which it keeps at the screen's edge (no side collision padding), flips above when there is no room below, scrolls inside the room it has
(`--radix-popover-content-available-height`), and keeps focus in the field. As
a child of the card it covered „Setzen“, ran past the screen's bottom and
scrolled the typed line away.

**A hover reveal needs a second way in.** `opacity-0 group-hover:opacity-100`
is an affordance a touch device cannot generate, so the control is present,
focusable and permanently invisible. Add `pointer-coarse:opacity-100`. The
mobile-first inversion `md:opacity-0` is only half an escape: a touch tablet is
past `md` and has no hover either, so it carries `pointer-coarse:opacity-100`
too.

**A tooltip is a label for a pointer.** It never opens under a finger (a tap on
a control is a press, not a question), so it may only say what a mouse user
also gets another way: an icon-only control's name, a shortcut, the full text of
a truncated name. Anything the reader needs on a phone is visible text. Where
the information is the whole point of the trigger (an info glyph beside a term,
a chart column whose value is the answer, why a control is unavailable), use
`Toggletip` (`components/ui/tooltip.tsx`): the same bubble, opened and closed by
a tap. Never on a control that does something; there the tap stays the action.

**Nothing takes the page scroll.** A `touch-action` that refuses the vertical pan
strands every finger that lands on it, and the browser intersects that value
across the whole ancestor chain — so a library stylesheet can freeze a region
none of our code mentions. Only a surface that genuinely owns its gestures (the
3D model canvas) may keep one.

**A control's label is not selectable.** `Button` carries `select-none` and
`-webkit-touch-callout: none`: a long press on a phone selected the label or
offered to share a link-button, where a native control does neither. Content
(an address, an error message, an answer) stays selectable; only controls opt
out.

**Text fields are 16px on a coarse pointer** (`text-sm pointer-coarse:text-base`),
or iOS Safari zooms the page on focus and does not zoom back out. On the pointer
axis and never a breakpoint — `text-base md:text-sm` looks like a floor and is
not one, since a touch tablet past `md` drops to 14px and zooms as a phone would. **The action key is labelled**: `enterKeyHint` says what
Enter does, and a field that matches strings turns off autocapitalize and
autocorrect so the phone cannot edit a query on its way into a matcher.

**Heights are `dvh` or `svh`, never `vh`.** On iOS Safari `vh` is the large
viewport, measured with the toolbars collapsed, so `85vh` is taller than 85% of
what shows and a footer lands under the toolbar. `dvh` follows the toolbars;
`svh` is the stable small viewport, for a cap that must not move mid-scroll.

**Full-bleed surfaces pad the edges they touch.** `viewport-fit=cover` hands
the insets to each surface: a sheet's top runs under the status bar, its bottom
under the home indicator, and on a phone on its side the Dynamic Island sits on
one long edge, about 59px deep. Pad with `max(<the padding>,
env(safe-area-inset-*))` on the sides the surface touches, so the plain padding
holds wherever there is no inset. The paper still bleeds to the glass; only the
content steps in. A caller that replaces a primitive's padding (`p-0`) owns its
insets too.

Held statically by `apps/workspace/ui/components/ui/touch-target.spec.ts`,
`apps/workspace/ui/components/ui/mobile-affordances.spec.ts` and
`apps/workspace/ui/components/ui/breakpoints.spec.ts` and the lint rule
`grid/touch-target` (a control under 44px on a touch screen), and by hand in the
browser by `task workspace:phone-audit`: every `/dev` route at 390 and 360,
failing on any new sideways scroll or control under 44x44. What
`ci/phone-audit-baseline.json` lists is known and still to fix, so a green run does
not mean every page is clean (`docs/contributing/testing-and-verification.md`).

## Breakpoints: four axes, four questions

A layout decision picks the axis whose question it is asking. Width is a proxy
for most of these, and a proxy is wrong somewhere.

| Axis | Spelled | Answers | Decides |
|---|---|---|---|
| Input | `pointer-coarse:` / `pointer-fine:` | What is driving the pointer? | Touch size (44px floor), 16px fields, whether a hover can reveal anything |
| Phone | `phone:` (below `sm`, or a phone on its side) | Is this a phone-sized screen? | Overlay presentation: the Dialog's bottom sheet, its stacked footer |
| Layout | `md:` / `max-md:`, and `useIsMobile()` in JavaScript | Is there room for the desktop chrome? | Phone shell or desktop shell: the rail, split panes, page-sheet margins |
| Container | `@sm:`, `@md:` … under `@container` | How wide is THIS component's box? | A component's own arrangement, wherever it is mounted |

`sm:` alone still answers "is there horizontal room for a row?" (a footer's
buttons side by side, a two-column form), and a phone on its side, at 852px
wide, has that room.

**A phone on its side is still a phone.** An iPhone in landscape is 852 x 393.
Tailwind's own `md` is "at least 768px wide", so it got the desktop shell in
393px of height and every `md:opacity-0` reveal hid its control from a finger.
`globals.css` redefines `md` and `max-md` to exclude a phone on its side (a
coarse pointer, at most 500px tall, narrower than `lg`), and `useIsMobile()`
reads the same query from `hooks/use-is-mobile.ts`, so a class and a hook can
never disagree about one screen. `lg:` and up are Tailwind's own: no phone
reaches them. A breakpoint question in JavaScript uses the exported queries,
never a hand-written `(max-width: 767px)`; `breakpoints.spec.ts` holds the CSS
and the TypeScript to one string and fails on a raw `md` width.

**The stylesheet picks the tree; the hook only picks behaviour.** The server
cannot see the screen, so `useIsMobile()` answers `false` on the server and in
the hydration render: a tree it picks is the desktop one on a phone until the
bundle boots, then swaps, a pop and a layout shift. Where a phone and a desktop
arrangement differ, render both in `MobileLayoutOnly` and `DesktopLayoutOnly`
(`components/ui/layout-only.tsx`): each is hidden by `md:` or `max-md:` from the
first paint, and the one that does not belong is dropped once the hook knows
the screen. Inside both trees an `id` waits for `useIsMobileOnceKnown()`, so the
server markup never names an element twice. What a click does, which overlay
opens, whether to fetch: `useIsMobile()` answers those. The lint rule
`grid/layout-before-paint` fails a JSX branch, a JSX child or an early
`return null` chosen by `useIsMobile()`.

## Component layers (atomic design)

The UI is built atomically: **atoms** compose into **molecules**, molecules into
**organisms**, and only then into a route. The vocabulary is already in the code:
`project-atoms.tsx`, "the shared `SearchField` molecule", "the organisms import
from HERE". This section is what it means, because the layering is
a rule and not a filing convention.

| Layer | Where it lives | What it is |
|---|---|---|
| Atom | `components/ui/` for the product-wide kit; a local `*-atoms.tsx` or a `viewer/`-style kit folder for a surface's own | One decision each: a shape, a control, a piece of material. Knows no domain |
| Molecule | `components/ui/`, `components/<area>/` | A few atoms with one job. `SearchField`, `PageHeader`, `RaisedCard`, `LoadError` |
| Organism | `components/<area>/`, `features/<domain>/components/` | A meaningful chunk of a screen. The project overview's card, the model view |
| Route | `app/**` | Composition and data, not markup |

Three rules carry the weight:

**An organism reaches for an atom, never for Tailwind.** If a control needs a
shape the kit does not have, **the kit gains an atom** rather than the organism
gaining a `<div className="…">`. `features/bim/components/viewer/index.ts` is a
barrel that exists purely to enforce this: its atoms, exported from one place,
and everything the model view draws is built from them. The viewport before it
had four floating panels in three different materials, all written inline, none
testable.

**A second surface showing the same thing composes the same atoms.** It does not
hand-roll a lookalike. Two lookalikes drift on the first token retune, and the
divergence surfaces as one card with a different corner radius or a hover lift
that does not match. `project-atoms.tsx` exists so a genuinely different
*arrangement*, the dense list row next to the card grid, is still made of the
same material.

**Shape is a primitive; domain is an atom on top of it.** The raised white plate
on a subtler tray is `components/ui/raised-card.tsx`. What makes it a *project*
is `project-atoms.tsx`. Re-declaring the geometry in the domain file is how you
get the fifth hand-rolled copy of `rounded-b-[10px] bg-card shadow-xs`.

The layer names carry weight in review. "Make it an atom" and "that belongs in
the kit" are the two most common notes on a UI diff.

## Overlays: pick by what the content IS

The rule was already written, in two file headers nobody finds until they are
already editing one (`components/ui/sheet.tsx`, `components/ui/page-sheet.tsx`).
It lives here now, because the question it answers — "should this be a modal?" —
arrives from outside the code, and the honest answer is that SIZE is not the
criterion. All three of these are the same Radix Dialog underneath, so focus
trapping, Escape and scroll locking are identical; what differs is intent.

| Use | When the content is | Example |
|---|---|---|
| `Dialog` | One question with an answer — confirm, rename, a short form — or one artifact you look at with full attention. What is behind it does not matter while it is open. Also a self-contained conversation opened from the shell menu and closed again, with its own list beside it, when it belongs to no page: two panes from `md:` up, one with a back step below, full screen on a phone. | `ConfirmDialog`, `skill-editor-dialog.tsx`, the PDF viewer, „Mein Feedback" (`feedback-threads.tsx`) |
| `Sheet` (side) | The DETAIL of a row the reader just selected. The list stays put behind it and keeps updating. | `skill-detail.tsx` |
| `PageSheet` | A whole PLACE, independent of wherever the reader is standing. Route-backed, reached from the org nav. | Archiv, chat history |
| `Popover` | A transient choice attached to the control that opened it. Never a panel with its own header and scroll region. | the `/` command picker, filter menus |
| `ToolHelp` (`features/documents/components/review/tool-help.tsx`) | How a tool in hand is used: a „?“ beside its word opens each gesture as a small picture with one line, a note, and the keys on a computer, the modifier as this computer names it (⌘ or Strg); while the tool is in hand the key `?` toggles it instead of the shortcut sheet. A new tool gets its gestures here, never a hint of its own. | „So messen Sie“, „So setzen Sie Anmerkungen“ |
| `HoverPeekPanel` | A glance at what a reference in running text stands for: hover or focus to see, click or tap to pin, Escape or an outside click to close (`useHoverPopover`). Mounted on first engagement and BESIDE its trigger, never around it, so a page of references costs nothing until one is looked at and the trigger never remounts. It stays inside the window: it opens on the side with room, never taller than that side holds, and scrolls inside. | citation chips, `[N]` markers, Herleitung source cards, file references, @-mentions |
| `Collapsible` | More of THIS row, in place. No scrim, nothing dimmed. | the wizard's „Erweitert", the document lifecycle panel |
| No overlay | A multi-step flow that owns its section, or a second pane you read the first pane AGAINST. | `ScheduleWizard` inline in Tasks, the file peek |
| Docked panel (`DockedSplit`) | A panel beside the real page, not an overlay: it is beside the page, never behind anything, and it never draws a copy of what the page shows ([how](../architecture/docked-panels.md)). | the file peek beside the chat |

Two corollaries that are the whole reason the table exists:

**An editor form is a `Dialog`, never a `Sheet`.** An edit is a question, and a
question wants the page behind it to stop mattering. A `Sheet` full of fields
with a Save footer is a form pretending to be a detail view, and it gets the
one behaviour a form must not have: Escape and a scrim click discard the edit
with nothing asked.

**On a phone a `Dialog` is a bottom sheet.** Below `sm`, and on a phone on its
side (`phone:`), `DialogContent` anchors to the bottom edge, rounds its top,
caps itself in `dvh` under the status bar and scrolls inside. Its
`DialogFooter` is pinned to the bottom edge with its paper running under the
home indicator, and below `sm` its buttons stack full width in DOM order, so the
primary action (last, as it is rightmost on a desktop) is the one nearest the
thumb. A grabber says it pulls down, and it does: past 96px or on a flick, the
same two numbers the page sheet commits on (`sheet-pull.ts`). On a long sheet
the grabber, the close and a leading `DialogHeader` stay at the top while the
body scrolls under them, and a hairline marks each pinned edge only while
content passes beneath it. It arrives on
`--motion-deliberate` / `--ease-entrance` and leaves one step shorter; no
spring, because its travel is its own height. From `sm` up on anything else it
is the centred card, unchanged. Under a finger the dialog (and a side `Sheet`) itself takes focus on
open, not its first field: a focused field raises the keyboard over the sheet
before the reader has read it (`overlay-focus.ts`). A pinned footer is the
primitive's; a caller never adds its own `sticky`. `fullScreenOnMobile` (or
`mobilePresentation="fullscreen"`) takes the whole screen instead, below the
status bar, for an editor with several sections. A dialog that lays itself out
(sets its own `top`, `bottom`, `inset`, `translate-y` or height) keeps its own
geometry on a phone, and one that replaces the padding owns its safe area: the
primitive never paints over a caller's explicit class on the screens nobody
reviews on. `mobilePresentation="none"` says so outright.

**Every overlay has a visible close on a phone.** The pull is a shortcut nobody
is told about; the X is the way out everyone recognises. The page sheet shows
its X on every viewport, and its grabber pill is a real 44px tap target too.

**One viewer per kind of thing viewed.** Not "one viewer per surface that
happens to show it". The same stored file opened from Files and from the Archiv
must be the same component; two of them drift on the first change to either,
and each looks locally correct while doing so.

**Stacking.** One `Dialog` over one `Sheet` is fine — a confirm inside a detail
drawer is the shape people expect. Two drawers is not: two stacked modal focus
traps, and the reader cannot tell which list they are going back to.

**Getting back out.** Every overlay closes on Escape, on its own X, and on a
scrim click, and Escape does exactly ONE thing: close this overlay.

The one exception is the reason editor forms are `Dialog`s at all: **an editor
with unsaved changes does not close on any of the three.** All of them route
through the same discard confirmation, because a form that throws work away on
a stray Escape has the failure the rule above was written to prevent, and it has
it whichever gesture triggers it. A clean editor — nothing typed, or everything
saved — closes like any other overlay; the confirmation is about the unsaved
edit, not about the form. The shared form is `useUnsavedEditGuard` (`components/ui/unsaved-edit-confirm.tsx`): it takes the editor's `onOpenChange` and its dirty flag, and asks „Änderungen nicht übernehmen?“ (`common.unsavedEdit`). Never „verwerfen“ there: in the E-Mail-Eingang that word says no to a whole mail. The E-Mail-Eingang's „Ändern“ dialog and the Verlauf's „Herauslösen …“ name field use it; the custom-role, skill and sketch editors still carry their own copies of the question.

An overlay whose state is worth sending to a colleague puts that state on the
URL with `push`, so browser Back closes it. One whose state is not worth sharing
stays off the URL entirely. `replaceState` is the option that looks like a
compromise and is not: it produces a URL that promises a link and a Back button
that lies. When the URL carries the state, ONE place owns writing it: the
overlay opening pushes, the overlay closing replaces, and the reader's own
navigation is followed rather than fought. Two effects each pulling one way is
how Back ends up doing nothing.

## Component patterns

**Inspector** — facts about one object on a sunken rail are inset grouped lists:
`InspectorSection` (a quiet label inset to the group's content edge, closer to
its group than to the one before), `InspectorGroup` (one white sheet per
question, `rounded-lg border shadow-2xs`) and `InspectorRow` (glyph, label,
value; hairline inset past the glyph; the row owns the type of both columns, so
a value passed in carries no size of its own). `components/ui/inspector-group.tsx`;
the preview rail is the reference (`docs/ux/file-upload-and-explorer.md`, „The
preview pane"). A disclosure inside a group is a row with a trailing chevron,
never a fourth eyebrow.

**Project card** — "a project, listed" has ONE component: the project
overview's card (`ProjectOverview` in `components/projects/project-overview.tsx`).
Any future project surface that lists projects as cards renders that card; a
surface that genuinely needs another arrangement (the picker's row) is composed
from `components/projects/project-atoms.tsx`, the same material the card is made of.
Never hand-roll a lookalike — two of them drift on the first token retune. The
inventory, the honesty constraints on status and timestamps, and the decision
procedure are in **`docs/design/project-surfaces.md`**.

**Status on a card is a SWATCH — a 10px rounded square on the title line.**
Never a coloured rail down the card's edge, and never a tint across the whole
sheet. Both were tried on the task card and both fail the same way, by making
the status the loudest thing on a card whose subject is its title: a rail is a
third material on an anatomy that has two (a white sheet laid into a tray), and
a tint shouts — a red card is a red card even when the failure it names is four
days old and already understood.

The swatch is the quiet version of the same signal, and it is a shape this
product already uses to mean "this colour stands for this row": a chart legend
pairs exactly this square with a name. Reusing it
costs nothing to learn. `features/tasks/components/task-card.tsx`
(`STATUS_SWATCH`) is the reference.

Colour is never the only carrier. The swatch is a scan anchor; the status is
always also stated in words, in the chip under the title.

**Emphasis without a stripe.** Side stripes are discouraged: a coloured or
ruled bar down the left edge of a box, used as decoration or emphasis. The
reason is the product owner's preference, stated on 2026-10-27, after the UI had
grown one on callouts, cards, quotes, toasts, peeks, inbox rows and timetable
chips. Each did what the task card's rail did (above): the edge became the
loudest thing on a box whose subject is its content, and where it carried a
status it carried it in colour alone. This replaces the old quotation rule
(`border-l-2 border-border` on someone else's words). Prefer, in this order:

| To say | Prefer |
|---|---|
| These are someone else's words (a comment, a question asked, a lesson) | `Quote` (`components/ui/quote.tsx`): indented, italic, muted ink |
| This passage is the source's wording | `Quote variant="excerpt"`: a quiet tinted surface with the card radius |
| This wording is not verified | `Quote variant="paraphrase"`: upright, a dashed full hairline, and the stamp saying so |
| This block belongs together / stands apart | A tinted surface (`bg-muted`, the semantic tint) or a full hairline border with radius |
| This is a success, a warning, a Frist | An icon and a word (`Chip`, `Alert`, the callout's eyebrow), the colour only reinforcing them (WCAG 1.4.1) |
| This row is unread / this series is this colour | `AttentionDot` in the leading gutter; the 10px swatch beside the name |

A 1px `border-l` is still the right tool as a **structural divider**, where it
separates two things side by side: a pane seam, a table column, a
segmented control's segments, a timeline's axis with its nodes, a tree's guide
line. If a stripe seems genuinely the clearest answer somewhere else, say why
in the review.

**Page header** — every content page opens with `PageHeader`
(`apps/workspace/ui/components/ui/page-header.tsx`), so the title stays on-spec
(`text-page-title`, 20/28/500) instead of drifting:
```tsx
<header className="flex min-w-0 flex-col items-stretch gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
  <div className="min-w-0">
    <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
    <p className="mt-1 text-sm text-muted-foreground">{oneLineContext}</p>
  </div>
  <div className="sm:shrink-0">{primaryAction}</div>
</header>
```
The action stacks below the title on a narrow screen and only refuses to shrink
once there is a row to sit in. It was an unconditional row with a `shrink-0`
action, which a phone cannot honour: the action takes its natural width — a
256px search field, a toggle group — and the title column absorbs the whole
shortfall. Measured at 390px, the History subtitle rendered 44px wide across
eight lines, one word per line. Never reintroduce a bare `shrink-0` here;
`page-header.spec.ts` fails it.

**Headers: two kinds, one anatomy each** (review of 2026-11-11; before it, each page's header was its own).

*A workspace header* heads a place a person works in while its content scrolls under it: every project section
except **Chat** (`ProjectSectionFrame`), the Bürobibliothek and Meine Ablage (whose three shelves draw it through one
component, `ShelfHead`). It is a band that stays put, in this order, each line
only where the page has it:

1. **the crumb**, 12px muted: the project (the office, over the Bürobibliothek; „Persönlich · Nur Sie“ over Meine
   Ablage), and on a phone inside a folder the way there, each step a way up;
2. **the title**, 20/28/500, with ← one level up at its start inside a folder on a phone (on a desktop the folder is
   the path line under the band, `SectionPlaceLine`), what the level holds beside it, and at
   most one tool at its end (the E-Mail-Eingang's address, the Automatisierung's „Neue Aufgabe“);
3. **the section's places as tabs** on the desk track, 24px under the title: Dateien's four, the Übersicht's pages,
   the Automatisierung's Aufgaben and Skills. A page hands its own through `ProjectSectionTabs`; they were a strip
   inside the page, each in its own style, the Automatisierung's with a second rule;
4. **the tool row**, where the place has tools (Dateien's Ordner tab, the Bürobibliothek);
5. **one rule**, and the page starts 24px under it.

No standing sentence under a title whose tabs name the places. The band's children and the page under it share the
content container (1280px, `SECTION_CONTENT_WIDTH`, `listing-container`), so every title stands on its content's
left edge and on the same line from one section to the next; a reading column (a task list) starts on that edge and
ends at its measure (`SECTION_READING_COLUMN`, `components/shell/section-layout.ts`), never centred under the title.

*A document header* heads a page that is read top to bottom and scrolls as one: the projects list, Organisation,
Plattform, Profil, „Was ist neu“, the Suche. It is `PageHeader` at the top of the page's own column, title 20/28/500
and one muted sentence, as wide as the column and with no rule: a rule under something that scrolls away with the
page separates nothing. The intake wizard is a document page too, with a `SectionLabel` eyebrow.

Chat is the documented exception: it is a full-bleed conversation surface with
its own toolbar, not a content page. Evidence: `/dev/project-chrome`, and the real pages in the real frame at `/dev/files-page`, `/dev/settings`, `/dev/automation` and `/dev/office-shelf-library`.

**Section** — eyebrow label + content, no heavy chrome:
```tsx
<section className="space-y-3">
  <SectionLabel as="h2">{label}</SectionLabel>
  {content}
</section>
```

**Back navigation** — pages outside the project shell that still render as a full page rather than a sheet (Organisation, Platform, Profil) drop the rail for the org-scope header, so their back control is the whole way out. It is `BackLink` (`components/shell/back-link.tsx`), never a hand-rolled `<Link>`: an arrow in a raised disc plus a label that **names where the reader actually came from**, read from the tab's return trail (`lib/navigation/return-trail`, recorded by `NavigationTrail` in the root layout). Out of a project the name is the PROJECT'S — "Zurück zu Stadthaus Wien" — written into the trail by `NavigationTrailLabel` in the project shell while the reader was there, because a path holds an id and an id is not a name, and leaving that project is what the reader is undoing. Everywhere else the label comes from the destination's own `nav.sections.*` entry, so the wording cannot drift from the rail's. Navigation goes through `history.back()`, which restores the page as it was left — scroll position and open panels included — where a push to the same URL would not. The scroll half of that promise is not the browser's: the shell scrolls `<main>`, and the browser restores only the window, so `MainScrollMemory` (`components/shell/main-scroll-memory.tsx`) remembers `<main>`'s offset per URL and puts it back on Back and Forward. Each page still passes a server-resolved `fallbackHref`/`fallbackLabel` for the case with no trail (new tab, direct link). A back control that guesses a destination is worse than none: it teaches the reader that back does not work.

The Postfach is this case too: a page above the projects with a `BackLink` (`app/app/(shell)/inbox/page.tsx`), reached from the bell beside the person (`InboxBell`), which shows a glance of what waits first. Its opened entry is the thing the entry is about, never a second drawing of its row: an annotation shows the cut of the plan around its mark (`InboxMarkPlace`, a `PageRegionThumbnail`), its whole text, its replies and the answer field, and the row's sentence („Ihnen zugewiesen · Anmerkung 2“) is said once, under the title. A row carries no chip: the project and the document are one quiet line with the age at its end. Done, answered or archived, the entry gives its place to the next one, the same document's first (`nextAfterLeaving`). The Archiv is NOT this case since the org-nav redesign: it rises as a `PageSheet` (`components/ui/page-sheet.tsx`) over whatever the reader was looking at — a project's rail included — so "back" is the sheet's own close control (`router.back()` for the intercepted route, a push to `/app/projects` for a hard load), never `BackLink`. A sheet's whole visual claim is that the page underneath is still there; a `BackLink` would say the opposite.

**Page sheets pull down.** Every `PageSheet` is bottom-anchored on every viewport, with a sliver of app visible above its top edge and a grabber band at the top: grab the band (or the header) and pull past ~96px, or flick, to dismiss — on touch and with a mouse alike. An uncommitted pull snaps back on `springGlide` (the reader's own gesture handed back; travel unbounded, so that is the calibrated spring). The grabber's pill is also a real close button, so keyboard and AT keep a non-gesture close; the header X is shown on every viewport beside it (the pull is a gesture nobody is told about). The panel animates through motion.dev (`motionSheetEnter` / `motionSheetExit` in the motion kit), not CSS keyframes: a keyframe and a drag both write `transform`, and the loser jumps. Route-backed sheets navigate in `onExitComplete`, never on the close click — navigating immediately unmounts the page under the sheet mid-slide. A window the reader asks for from anywhere (the search palette, the project overview) is no route at all: a shell store opens it (`useShellOverlays`, `useProjectOverview`), it renders from what the shell already holds, and from the keyboard it stands at once while from a pointer it rises (`instant`), so nothing waits on the server and the page underneath never re-renders. Held by `project-overview-window.spec.tsx`.

Tabbed shells (Organisation, Platform) are **one place**, not a stack of submenus. Switching Models → Knowledge `replace`s the URL and collapses those siblings on the trail, so Back leaves the shell and returns to the project — it does not walk the previous settings tab. Project sections stay a real stack: Files → Chat is a step.

**Stat** — `rounded-lg border bg-card p-5 shadow-xs`, number in `text-2xl font-medium tabular-nums`, label in `text-sm text-muted-foreground` below. A leading icon sits in a `StatCardIcon` well (`components/ui/stat-card.tsx`: the chip tint pairs plus the office provenance tint, `size-9`/`size-7`). Stat vs charter Figure (§A2): a Stat is a dashboard tile whose number *is* the content; a Figure is the one emphasized answer *inside* an evidence card. A tile never carries a Figure, a card never carries a Stat.

**Search** — `SearchField` (`components/ui/search-field.tsx`) is the one magnifier + input + clear control. Archiv composes it inside `FileSearchBar` (sticky band, run button, result banner). Files composes the bare `FileSearchField` in the page header instead — no sticky band, no run button (Enter alone commits the semantic search), no banner (the results are the report); `useFileSearch` owns the two-mode query state one level above both the field and `FileBrowserPane`. Admin lists compose `SearchField` inside `DataToolbar`. Do not hand-roll another `relative` + `Search` icon + `Input`.

**Exclusive / multi filters** — `ToggleGroup` (`components/ui/toggle-group.tsx`). Segmented icon clusters (Files view switcher) use `segmented`. Inverted pills (folder / category chips) use `variant="inverted"`. Exclusive form choices with a description (the wizard's cadence: einmal / wiederkehrend / nur manuell) use `RadioGroup`, not a toggle row. A `segmented` cluster **hugs its segments** (`w-fit`) and scrolls rather than overflowing when they do not fit — `flex` alone is block-level, which left a tray stretched across a `max-w-3xl` column with a dead zone bolted to its right, and at phone width ran the last segment off the card where nobody could press it.

**Form field** — `Field` + `FieldLabel` + `FieldDescription` + `FieldError`. TanStack-backed forms wrap the same anatomy through `FieldShell`. Raw `<label>` next to an `Input` is a leftover.

**List container** — `ItemList` (`rounded-lg border divide-y`) with `Item` / `ItemMedia` / `ItemContent` / `ItemTitle` / `ItemDescription` / `ItemActions`. That is the list molecule for the chat history sheet (`SessionsPanel`), Inbox, Settings rosters, and admin pickers. Do not hand-roll a second `rounded-lg border` + `divide-y` row. The raised product card (Files tiles, project cards) is `RaisedCard`, not `Item`.

**A row in a list is connected, never a pill.** `ItemList` owns the outer corners (`overflow-hidden`) and the hairlines between rows (`divide-y`), so only the first and last row round, and the seam is one line rather than two stacked borders. A row (`Item`) takes no radius, border or shadow of its own. Hover tints the row and does not lift it, because a lifted row detaches from its neighbours. A drop target marks itself with `ring-inset`, since an outer ring on the first or last row is clipped; the selected row and the keyboard's row mark themselves inset too (`Item`, above under „Warning gold“). A row of a list is `Item`, even a dense one with a checkbox and a stretched link (the E-Mail-Eingang's `InboundMailRow`): its padding, hover and states come with it. The three layers are the atom `Item` (one row), the molecule `ItemList` (the connected run), and the organisms that fill it (`ProjectListRow`, `FolderRow`).

**Empty state** — `EmptyState` (`components/ui/empty-state.tsx`), never bare
text and never hand-rolled. The icon sits in a **raised disc** — border, card
surface, soft shadow — because a disc that catches the light reads as
considered where a flat muted circle reads as a placeholder. `variant="panel"`
adds the dashed container; the bare variant is for an empty region inside a
surface that already has a border.

```tsx
<div className="flex w-full min-w-0 flex-col items-center justify-center text-center
                rounded-lg border border-dashed bg-muted/25 px-6 py-12">
  <div className="mb-4 flex size-12 items-center justify-center rounded-full
                  border bg-card text-muted-foreground/70 shadow-sm">
    <Icon className="size-5" aria-hidden />
  </div>
  <p className="text-balance text-sm font-medium text-foreground">{title}</p>
  <p className="mt-1.5 max-w-sm text-pretty text-sm leading-relaxed text-muted-foreground">{whyAndWhatToDo}</p>
  <div className="mt-5">{primaryAction}</div>
</div>
```

**Loading** — Skeletons matched to the real content's shape (never a spinner for page-level loads; spinner only for inline/button-level). Match row heights and counts to the eventual layout.

**Error** — a load that failed where its content should be is `LoadError` (`components/ui/load-error.tsx`): a destructive `Alert` with the warning glyph, the failure in the surface's own words as its title, an optional hint, and a retry that is a `BusyButton` (busy is not disabled; it stays busy while the promise `onRetry` returns is in flight, or while the caller's `retrying` says so), plus any further `actions` (Answer feedback's „clear filters"). Never compose `Alert` + `Button` for this by hand: the twenty-one copies it replaced had drifted on glyph, title-vs-description and `disabled`. A pane the failure empties entirely (the task list, the file workspace) keeps `EmptyState tone="destructive"` with a retry action. `sonner` toast for transient action failures; inline field errors for forms (already handled by the TanStack Form FieldShell). Error red (`--signal-error`) is for errors only — never for emphasis.

**Counts** — `CountPill` (`components/ui/count-pill.tsx`) is the one rounded-full numeric pill. `tone="muted"` (default) for a quiet number beside a heading or tab label; `tone="attention"` — near-black action ink — only when the count *is* the signal that something waits for the reader (the inbox badge). Never hand-roll a third shape; never reach for chroma here (ink, because chroma belongs to provenance). A number goes in as `count={n}`, never as children: the pill caps it at `max` (default 99) and shows `99+`, so a big figure cannot widen a filter segment or a nav row, and the exact figure stays in the pill's `title` and in a screen-reader-only span. `children` is for words and ratios the caller composed („3/8 erfasst", `+4`, a locale-formatted analytics figure), which the pill shows as given. `max={Number.POSITIVE_INFINITY}` only where the exact number is the content and the row has room (the IFC explorer's element counts).

**People** — a group of people is `AvatarStack` (`components/ui/avatar-stack.tsx`): overlapping `Avatar` discs in the order given (it never re-sorts — ordering is the caller's information), ring-separated, tail collapsed into a neutral `+N`. `sm` is 28px, not 24px: below that the overlap plus the ring clips the second initial. A single disc is `PersonAvatar` from the same module. Initials and a person's colour come from `components/ui/avatar-identity.ts`, keyed on the **person id** (a WorkOS id, or a guest's `guest_<uuid>`). The colour is the person's **ink**, one of eight, given once and stored with them (ADR-0211), so one colleague is one colour on every surface: their avatar, their pins, their cursor and selection, their name chips, in every review and project. Each function returns the person's own CSS variable (`var(--ink-of-<id>, …)`), which the app shell and every response that names people fill in, and which falls back to neutral while the ink is unknown; it never guesses. An avatar mixes the ink's tint (`--person-tint-<n>`) against `--card`/`--foreground`, so dark mode needs no second avatar palette. What sits on a document's page takes `paperInk` (`--person-paper-ink-<n>`, white in both themes, white words on it); a ring, chip or name on the app's planes takes `identityInk` (`--person-ink-<n>`, lifted in dark). **Identity is not signal**: an ink carries no meaning, always rides with initials, a name or a photo, and sits clear of the verdict colours, ochre, red and green.

**Scroll boundaries** — a bounded list that clips its next row through the middle of its text reads as broken, not as "there is more below". Dissolve the edge with the `scroll-fade-bottom` utility (`app/globals.css`) on the scroll container itself. It is a **mask**, not an overlay gradient: masking composites against whatever surface the list happens to sit on (popover, card, dialog), so it names no colour and light/dark are free — an overlay would have to hard-code a surface token and be wrong on the next surface. It stays a one-line utility rather than a wrapper component precisely because it is one paint rule with no DOM, no state and no children. Anything that must stay sharp (a keyboard-hint footer, a dialog footer) belongs *outside* the faded scroll region.

**Warning gold is a glyph colour, not a small-text colour.** `text-warning` measures 4.48:1 on the paper background and about 4.2:1 inside `Alert variant="warning"` at 12–14px (axe `color-contrast`, measured 2026-10-22), under the 4.5:1 WCAG AA asks of body text. A warning line that a person must read before acting draws its glyph in `text-warning` and its words in ink, a step heavier: `FactLine tone="warning"` (`components/ui/fact-line.tsx`), and a default `Alert` with a gold icon. The signal red takes the same cure on a line (`FactLine tone="danger"`): red words measured 4.08:1 on the danger tint and barely 4.5:1 on paper, so a line that says filing is impossible („Schadsoftware gefunden“) draws a red glyph and ink words. The kit's `Alert variant="warning"` itself still fails the ratio wherever it carries text; retuning `--warning` (or that variant's text) is the open fix. Likewise a selected row does not take a tint under muted text (`bg-accent/70` behind `text-muted-foreground` is 4.33:1): it lifts to `bg-card` and draws the selected hairline (`--border-color-brand`, the ramp's .32 step) all round, inset (`inset-ring-strong`). That is `Item`'s current state (`aria-current="true"` on the row, or `data-current` where the row's link carries `aria-current` itself). A row the keyboard walks to while the focus stays put (J/K) is `data-cursor`: the keyboard's own ring, inset. Neither is a bar down the leading edge: that was the selected row's mark until 2026-11-03, and it is the stripe **Emphasis without a stripe** retired.

**Measured contrasts that decide a token (axe `color-contrast`, 2026-10-22).** `Tabs`' inactive label was `text-muted-foreground` on the strip's `bg-muted`: 4.44:1 at 12px, so the kit's `TabsList` now inks it `text-foreground/70`; the muted `CountPill` had the same pair (4.44:1 at 11px, 2026-10-27) and takes the same ink. The kit's `Alert variant="destructive"` drew its words in `text-error` on `bg-danger-subtle`, 4.08:1; since 2026-10-27 it takes the warning line's cure, the signal red on the glyph and the words in ink (`components/ui/alert.tsx`, held by `alert.spec.tsx`), and `LoadError` inherits it. A must-not-miss stop is still the default `Alert` with the signal red on its glyph and on its full hairline (`border-danger`, `features/inbound-mail/components/impersonation-warning.tsx`), the words in ink: a stop is not an error surface, and it carries no leading rule (**Emphasis without a stripe**). Muted text directly on the preview rail's `bg-surface-sunken` measures 4.41:1: a rail section sets its rows on a card (`InspectorGroup`, the „E-Mails“ tab's list) rather than straight on the sunken ground.

**The agent's mark claims the agent.** `FilingChip` draws `AgentGlyph` only when its target IS a stored the agent suggestion (`suggested`, default true for the suggestion surfaces); a folder a rule picked (the E-Mail-Eingang's correspondence default, `defaultThreadFolder`) or the person chose wears a plain folder glyph. A mark on a rule's guess is a false claim, and on a forged mail it puts the agent's weight behind a stranger (`lib/inbound-mail/suggest.ts`).

**Status badges** — Badge variants: `success` (ready/completed — project green family), `info` (in-progress/running — law blue family), `warning` (needs attention — office gold family), `danger` (failed — the signal-red tint, the same pair as Chip and Alert), `secondary` (neutral/cancelled). `destructive` is the solid red plate, action weight: a status that says something failed is a fact in a row and takes `danger`, or a four-day-old failure is the loudest thing in the list. A document's status (`DocumentStatusBadge`, the upload tray's row) carries a glyph per state from one table (`features/documents/components/ingestion-atoms.tsx`), because several states share a colour: „Wartet" and „Wird gelesen" are drawn in ink (the status family stays `info` in `data-variant`; reading is the normal course, and colour is red and ochre), „Abgelegt", „Abgebrochen" and „Unbekannt" all grey, and the glyph is what tells them apart. Project status chips: "Aktiv" = `--status-active(-tint)` (green), "Abgeschlossen" = `--status-done(-tint)` (warm gray) — always dot/icon + label, never a bare color dot.

## Motion vocabulary

One scale, one set of curves, four springs. Durations and easings are tokens
in `src/styles/tokens.css`; the springs and tweens live in
`src/components/motion/index.tsx`. **Never write a literal duration or
cubic-bezier in a component.**

### Durations

| Token / class | ms | For |
|---|---|---|
| `--motion-snap` / `duration-snap` | 120 | Press, checkbox tick, hover on dense rows |
| `--motion-quick` / `duration-quick` | 180 | **Default.** Colour, opacity, small transforms, chip in/out, row exit |
| `--motion-base` / `duration-base` | 240 | Content entrance (fade+rise), popover open, accordion height, skeleton→content |
| `--motion-deliberate` / `duration-deliberate` | 320 | **Ceiling.** Sheet, drawer, wizard step, panel open/close |
| `--motion-ambient` / `duration-ambient` | 1600 | Indeterminate loops: progress sweep, typing dots, connection ping |
| `--motion-ambient-slow` | 2600 | Text shimmer |

Exits run **one step shorter** than their entrance. Nobody wants to watch a
thing they just dismissed. A `motionQuick` entrance leaves on `motionSnapExit`
(120ms), a `motionBase` one on `motionQuickExit` (180ms).

### Easings

| Token / class | cubic-bezier | For |
|---|---|---|
| `--ease-out` / `ease-out` | `0.23, 1, 0.32, 1` | Colour, opacity, hover, press. Also the default for any transition utility that names no curve |
| `--ease-entrance` / `ease-entrance` | `0.16, 1, 0.3, 1` | Anything that **moves** on arrival |
| `--ease-exit` / `ease-exit` | `0.23, 1, 0.32, 1` | Anything **leaving**: it starts at once |
| `--ease-cycle` / `ease-cycle` | `0.65, 0, 0.35, 1` | **Only** looping / indeterminate motion |
| `--ease-move` / `ease-move` | `0.77, 0, 0.175, 1` | Something **already on screen** that moves or resizes: the docked split's width (`motionDeliberateMove`) |

**Why `--ease-out` is strong.** It was Tailwind's stock `0, 0, 0.2, 1`, which
spends its first third barely moving. A press or a hover is feedback, and
feedback is read in the first frames, so the curve front-loads the change
(Emil Kowalski's strong ease-out). A transition utility with no `duration-*`
or `ease-*` of its own runs on `--motion-quick` and this curve
(`--default-transition-*` in `tokens.css`), not on Tailwind's 150ms.

**Why exits no longer accelerate away.** `--ease-exit` was `0.4, 0, 1, 1`, an
ease-in, on the argument that a dismissal that decelerates looks reluctant.
In practice the ease-in was the reluctant one: after an Escape or a scrim click
the surface barely moved for the first third of its run, which is exactly when
the reader is watching to see the dismissal land, and a flicked sheet stalled
before it left. Exits now start at once on the same strong ease-out, and stay
one step shorter than their entrance; the tail runs while the surface is
already nearly gone. The token keeps its own name so exits can be retuned
without touching every hover.

**Ease-in-out for a move on screen, ease-out to enter and to leave, never
ease-in.** Something that is already on screen and moves or resizes takes
`--ease-move` (`motionMove` on the base step, `motionDeliberateMove` on the
ceiling): it starts at about a pixel, travels in the middle and settles. An
ease-out there jumps: on a 560px docked split at 320ms the entrance curve
covers about 160px in the first frame, and the page column reads as stepping
sideways before it glides. Arrivals and dismissals keep `--ease-entrance` and
`--ease-exit`: they answer the reader, so they start at once. An ease-in
starts slow wherever it is used, which is the moment the reader is watching.

No `ease-in-out` utility, no `ease-in`, no bare `ease`, and no `linear` on a
transition: the move curve is spelled `ease-move`. `linear` is allowed in exactly one place: inside a loop's own
`@keyframes` / `animation` shorthand where the motion is a constant velocity
with no arrival in it, a spinner's rotation (`animate-spin`) or a band sweeping
across a label (`animate-shimmer-*`). A wheel turning at a steady speed is the
physical case; easing it would make the spinner lurch once per turn. A loop
that breathes or shuttles still takes `--ease-cycle`. A lint rule
(`grid/motion-vocabulary`) flags `transition-all`, `ease-linear`, `ease-in`,
`ease-in-out`, `animate-pulse`, literal durations, hand-written
`[animation-delay:…]` / `[animation-duration:…]`, transitions on
layout-triggering properties, and `height`/`width`/`top`/`left` in a motion
`initial`/`animate`/`exit` object (see *Height* below for the sanctioned case).

### Springs

| Name | stiffness / damping / mass | ζ | Overshoot | For |
|---|---|---|---|---|
| `springPress` | 600 / 38 / 0.6 | 1.00 | **0%** | Press and release, tap scale, checkbox. Chosen for interruptibility and velocity carry-over, not bounce — a tween cannot resolve a press interrupted mid-flight. |
| `springSnap` | 520 / 30 / 1 | 0.658 | **6.4%** | **Travel ≤ 24px only.** Toggle thumb, segmented indicator, icon swap, landing file, snap-back. |
| `springDrawer` | 260 / 26 / 1 | 0.806 | **1.4%** | **Travel ≤ ~145px.** Large but BOUNDED surfaces: a dialog, wizard step, a card settling. |
| `springGlide` | 260 / 29 / 1 | 0.899 | **0.157%** | **Unbounded travel.** The distance is not knowable when the transition is written: shared-layout chips, anything whose travel is the reader's route history. |

`springSnapLinear` / `springDrawerLinear` are CSS `linear()` equivalents for
Radix-driven, class-only cases (`Switch`). A zero-overshoot spring needs none —
it *is* an ease-out.

**Overshoot is budgeted in pixels, not percent.** 6.4% of an 18px toggle thumb
is 1.2px — a detent you feel. 6.4% of a 400px drawer is 26px — a trampoline.
Same number, opposite verdict. That is why `springSnap` carries a 24px ceiling
as part of its contract rather than as advice.

**Which is why there are four and not three.** The first three each hold the
pixel budget up to a ceiling, so picking one means knowing the travel in
advance. Sometimes you cannot: the nav rail's active pill is a shared-layout
chip whose distance is whatever the reader's last two routes happen to be —
38px between neighbours, 288px from the top of the column to Inbox at the
bottom. On `springDrawer` the short hop is 0.53px and the long one is 4.0px,
which on a 38px row pitch is the pill barging into the row above its target.
`springGlide` is calibrated the other way round: ζ high enough that the pixel
overshoot is in budget at *any* distance (0.44px at 288px, 0.69px at 448px)
rather than up to a ceiling. It shares `springDrawer`'s natural frequency, so
only the landing differs, not the arrival time.

**A `layoutId` is global, so it has to be scoped by hand.** `layoutId` names
ONE travelling element across the entire React tree, not one per component —
two mounted at once are the same element, and the pill flies between them. This
shipped twice: `ToggleGroup` used the constant `"toggle-pill"` while the Tasks
tab mounts two segmented groups together (the view switcher above the status
filter row), and `Tabs` used `"tabs-pill"` for every strip on the page. Both
now take a `React.useId()` per instance, the way the nav rail already keyed its
own pill by rail width (`railActivePillId`). The rule: **one shared-layout id
per mounted group, never a module constant.** Since the id never reaches the
DOM, both atoms mirror it onto `data-pill-id` so a collision is visible in
devtools and assertable in a test rather than only in the animation.

**And why a sheet takes a tween.** Past roughly 300px of travel there is no
spring left to pick: anything with a perceptible overshoot percentage is out of
budget by construction, and anything damped enough to stay in it is an ease-out
with extra steps. A sheet's travel is its own width — 288px on the mobile nav,
448px for a `sm:max-w-md` panel — so it takes `--motion-deliberate` on
`--ease-entrance`, the same pair the side sheet and the page sheet use. A panel half the screen
wide flying 6px past its edge and coming back is precisely the failure the
pixel budget exists to catch.

### When a spring is earned

A spring is earned when **the motion's trajectory carries information the
endpoint does not.** Three ways:

1. **Continuation** — the element is completing an input the user made in the
   last ~400ms. The spring is their gesture's momentum, handed back.
2. **Direction of travel** — it came from somewhere and the reader must know
   where, so it can be found again.
3. **Snap-back** — it failed to reach a destination and returned. The overshoot
   *is* the message "that didn't take."

Everything else is a tween. **Four vetoes override all of the above:** travel
over 24px never uses `springSnap`, and travel over ~145px never uses
`springDrawer`; anything carrying legal, evidentiary,
provenance or error content is tween-only; and anything appearing more than
about five times per screenful is tween-only, because a spring repeated thirty
times stops being a physical cue and becomes texture.

### A box that opens grows out of what it was (the morph)

A disclosure whose closed form is a line, a pill or a chip opens the way the
Dynamic Island does: the box grows out of that shape, and what stands below
it moves down with it, so nothing appears in one frame and nothing jumps.
`useMorph(boxRef, open, anchor)` in `ui/components/motion/morph.ts` is the one
way to do it; the Herleitung uses it first.

- The box's `clip-path` opens from the anchor's rect to the whole box, and
  every element after it inside the nearest `data-morph-flow` container
  starts where it stood and slides down by the box's growth. Both are WAAPI on
  `clip-path` and `translate`: nothing is laid out per frame.
- The curve is `motionDeliberateMove`, a tween. The travel is the box's
  height, hundreds of pixels, past any spring's pixel budget (Springs), and
  what such a box holds is often provenance, which is tween-only. The ease-in-out of
  the move curve is what keeps the frames in between: on the entrance curve a
  900px slide is mostly done in its first 80ms and reads as a jump.
- What is uncovered comes into focus: `morphContentFrom` → `morphContentTo`
  (opacity, a 6px blur to sharp, an 8px rise) on `morphContentTransition`. It
  is Apple's blur-replace, a focus pull, not motion blur.
- A box that measures itself after mounting (a graph) re-aims the morph from
  where it stands on screen, so the content below never overshoots its place.
- Closing is a plain fold on `motionQuickExit`; under reduced motion the box
  stands open at once.

### Fixed choreography

- **A keyboard-summoned overlay does not animate.** The ⌘K palette and the
  `?` cheatsheet open and close in one frame, panel and scrim alike
  (`DialogContent instant`; `CommandDialog` is instant by default). They are
  opened from the keyboard many times a day, and an entrance there is latency
  between the keystroke and the thing asked for. A dialog opened with a click
  keeps its entrance, the palette included: the search button opens it with
  the dialog's fade and scale (`useShellOverlays().paletteSummon`), so a click
  never lands on a panel that simply appears.
  The chat composer's typed pickers (`/` skills, `@` mentions, the search
  picker) follow the same rule: the keystroke summons them, so they stand at
  once, with no fade and no rise (`instant` on `SlashCommandPicker` and
  `MentionPicker`; elsewhere they keep their entrance).
- **A switch of place does not replay travel.** Persönlich ↔ Projekt and
  project → project remount the chat and the project's section, and the chat
  store catches up with the new route a moment later (the other project's
  thread cleared, a session's messages claimed). That catching up is arrival,
  not something the reader did: the composer takes its new place at once and
  the greeting fades in on `--motion-snap` without rising. The composer's glide
  and the greeting's rise play only once the reader has pressed or typed anywhere
  in the window since the chat mounted (`components/motion/use-input-since-mount`),
  so sending the first message and „Neuer Chat“ keep them; an activation that
  sends no press or key (a screen reader's virtual cursor) places them at once.
  A chat opened cold lays out as it will settle from the first paint: a new
  chat words its placeholder for the route's side, and a link to a chat
  (`?session=`) holds the started chat's toolbar and composer lines while the
  list and its messages load (`layout/hooks/use-chat-started`). The server
  knows whether the chat will resume one (the newest of the side's chats
  touched within 12 hours, or the one left open there): the browser keeps a
  `chat_resume.<side>` cookie for each side that will, holding nothing but
  `1` and living exactly as long as the resume would (`bff/conversations/chat-resume-cookie`, written by `chat/components/chat-resume-recorder` in the shell layout).
  A chat that resumes paints the message skeleton; one that does not paints
  the greeting and the composer at their rest from the first frame, with the
  name the server read from the session (`layout/hooks/use-thread-phase`).
  Their rest is CSS, so it needs no measurement: the greeting's foot stands
  70px above the middle of the chat column (`50cqh`, the column is a size
  container) and the composer hangs 32px under it, on the floor when it is
  taller than the room below (`useComposerMetrics`, `restGeometry`). The time
  of day is the office's (`OFFICE_TIME_ZONE`) until the browser's own clock
  takes over. Should the browser disagree with the cookie (another tab, cleared
  storage), the greeting fades out under the arriving thread, or fades in as
  the skeleton leaves. A session whose token is still on its way counts as
  loading (`adapters/auth`), so nobody signed in sees the sign-in prompt; the
  greeting's heading holds its place unseen only where no server named the
  person.
  `bun run shift-check --load --session=<wos-session> <chat routes>` fails on
  any shift of the load at 390 and 360.
  Switching to another chat that is already loaded fades its turns in on the
  arrival fade (`--motion-snap`, instant under reduced motion), keyed by the
  conversation (`thread-turns` in `chat-area/chat-message-list`); the chat the
  page opened on, and every later render of the same chat, does not fade.
  In the rail, a new chat joins „Recent chats“ by fading in at the top while
  the rows below glide down by transform (`layout="position"`); a row that
  leaves is removed in the same commit, so the glide covers it.
  A line that arrives after its count is fetched (mail waiting, a mail import)
  fades on `duration-snap`, and a thread replacing its skeleton fades on
  `--motion-snap` too. An `EmptyState` stands at once where the reader arrived
  and fades on `duration-snap` only when their own press or key on the same
  page emptied the list within the moment before
  (`components/motion/reader-input`); its icon never zooms. A composer whose
  session is still being confirmed on a fresh load lands its controls without
  easing (`data-arriving` on its root), so they do not fade up from dimmed.
  A typing indicator already running when the thread mounts is simply there,
  and fades in only for a wait that begins in the open thread. The thread reopens
  where the reader left it (`lib/thread-positions`), and a side reopens the chat
  last open on it (`lastChatBySide`, written whenever a chat opens and kept across
  a reload), unless a link names another. Focus is not moved into the composer after
  a switch: it stays on the switch the reader pressed.
- **Turning a chat temporary is one calm change, on colour alone** (the owner,
  2026-11-24, against the concept on `claude/funny-meitner-k4hjls`). The
  switch is the glasses glyph alone while off; on, it fills with ink
  and „Temporär“ stands beside the glyph. Pressing it moves nothing on the
  page but the switch itself, and `bun run shift-check` against
  `/dev/temporary-switch` fails on any layout shift. The switch's box always
  holds the word, so its width never changes. The ink opens leftward by
  `clip-path` and the glyph slides by `translate` (`duration-base`,
  `ease-entrance`); the word fades in a snap later. Neither property is
  layout, so the browser records no shift. The focus ring is drawn by two
  more clipped layers, so it hugs the visible shape. The composer's sheet
  trades its shadow for a dashed ink line drawn as an inset outline, so its
  size never changes. An empty chat's greeting and „Temporärer Chat“ stand
  in one grid cell and cross-fade. In a started chat the line under the
  composer keeps its row, and every statement it can make stands in one
  cell. The toolbar's mark keeps its slot after the title and only fades.
- **What waits in a project stands as at most three small launchers under the
  empty chat's field** (the owner, 2026-12-22: two lists there were „super
  busy“): new documents, the reader's open points, mails to file. Each shows
  only while its count is above 0, so a quiet project shows only the field.
  All of it lands at once under reduced motion. While the server confirms,
  the switch keeps the wanted state at full ink and takes no second press;
  it never dims. On a new chat the switch is a draft (`composerTemporary`)
  that the first message carries, so pressing it creates no chat, no row in
  „Letzte Chats“ and no `?session=`. The welcome says what temporary means,
  so the line under the composer states nothing there, but keeps its row.
- **The composer keeps one height through a turn.** Its rows stand from the
  empty chat on: the AI notice under it is there unseen until the first
  message and then fades in, and the privacy line keeps its row in every
  state. The „lenkt“ chip of a steerable turn sits on the card's top edge,
  out of the flow, and fades in and out. Before, starting a chat grew the
  composer by both lines and the chip, and the end of every turn shrank it
  by the chip, moving the thread with it. `node scripts/measure-stream-socket.mjs`
  prints `composerHeights`, one entry when nothing moved.
- **The composer's row folds by its card, not by the screen.** The card's
  `@container` measures inside the card's padding: in a chat column under
  40rem that is the column less 56px, the 16px gutter and the card's 12px
  on each side. Inside a card under 24rem (`@sm`, a column under 440px)
  the file count leaves the row for the „… Dateien verwalten“ link under
  the chips, the temporary switch drops „Temporär“ from its box and is its
  glyph alone, „Aufwand“ drops its chevron, and a recording with a mouse
  shows only its stop square, as wide as the microphone, with the touch
  strip's pulsing dot on its corner; under 28rem (`@md`, a column under
  504px) the mention offer is its `@` and a recording drops its wave but
  keeps its time. On a touch screen, inside a card under 18.5rem
  (`@max-[18.5rem]`, a column under 352px), „Aufwand“ is not in the row at
  all: it is the last entry of the paperclip's menu, „Aufwand: Mittel“,
  opens the same slider from the paperclip, and is the paperclip's
  accessible description. The dial watches whether its chip is displayed,
  and the entry and the description exist exactly when it is not, so
  „Aufwand“ is in one place at every width. When the chip leaves or
  rejoins the row while the slider is open, as on turning a tablet or
  plugging in a mouse, the slider closes rather than hang from a box that
  is gone. The slider opens with the focus on itself, not on its „?“,
  whose tooltip would otherwise take the first Escape. That is what makes
  the row one line beside a document on a 1024px tablet, where the column
  is 301px, the card 269px and its inside 245px: `@`, the switch, the
  paperclip, the microphone and Send need 216px of it. A phone from 352px
  wide, a 360px Android or a 375px iPhone mini among them, keeps
  „Aufwand“ in the row, where it fits. On a touch screen the paperclip's
  menu opens whenever the person may write in the chat: while the agent
  answers, a file uploads or file upload is unavailable, its three ways to
  attach are off and the menu says why, the reason the drop zone gives,
  and „Aufwand“ still works. A chat column beside a document on a tablet
  is as narrow as a phone's while the screen is wide, so folds by the
  screen never reached it. Where even the folded row does not fit, it
  wraps, right-aligned, with Send last and whole. `/dev/composer-addressee`
  shows columns of 280, 301 and 320px, the touch row at 301px with
  „Aufwand“ in the menu, and the touch row at 440px, 24rem inside the
  card, the narrowest where the switch keeps its word and „Aufwand“ its
  chevron.
- **The thread's sides follow the chat column, not the screen.** The chat
  column is the container `chat` (`CHAT_COLUMN` in `thread-column.ts`); under
  40rem it has the phone's 16px gutter (`THREAD_GUTTER`) and the composer
  card the phone's 12px padding (`@min-[40rem]/chat:px-4` on the card), at
  any screen width. A page that shows the thread or the composer outside the app's
  column gives its frame `CHAT_COLUMN`, or it gets the narrow sides.
- **The chat's header joins in its final shape and moves nothing** (the
  owner, 2026-11-25: „no layout shift ever“). The first message lays out
  the whole row at once: the title's slot, the `⋯` and „Geändert am“ stand
  where they will stay before the title is in, and from `sm` the slot is a
  fixed 26rem, so the first line and then the generated name only fill it.
  The pill keeps room for who can read (`sm:max-w-[calc(100%-12rem)]`), so
  „Nur Sie · Teilen“ arriving once the server has the chat does not narrow
  the title. On a phone „Chats“ is the glyph over its word in an empty chat
  too, and the pill's glass is a layer of its own, so neither the door nor
  its padding changes as the chat starts. What joins (the glass, the row,
  the people, a new title over the old) fades on `motionQuick`; a chat
  opened cold is simply there. `/dev/chat-toolbar?case=journey` plays it:
  `bun run shift-check --press=chat-toolbar-journey '/dev/chat-toolbar?case=journey'`
  fails on any shift at 1280 and 390.
- **The chat's header folds by its column, not by the screen.** `MainLayout`'s
  chat column is the container `chat` (`@container-size/chat`). Under 36rem
  „Geändert am“ gives way in a narrow column (`@max-xl/chat:hidden`): as a
  line of its own under the title it hung below the pill beside a plan and read
  as a stray caption, so the date never runs under „Nur Sie“ and its arrival
  moves nothing. Under 24rem the header gives way before the title does: „Nur Sie“, „Projekt“ and „Organisation“ are their glyphs alone (the
  name kept for screen readers, or on hover), „Teilen“ leaves the right pill
  for the title's `⋯` menu, and the unseen „Temporär“ mark gives its room back.
  The pill keeps 6rem for who can read instead of 12rem and never shrinks
  under 8.5rem, so at 280px with touch, where `⋯` is 44px, the title still has
  4rem to read. The menu offers „Teilen“ exactly when the header's button is
  folded away (read at the menu's opening), so it is never in both places.
  Beside a plan on a 1024px screen the chat column was 301px, where the date
  ran under „Nur Sie“; at 280px a project-wide chat read „L…“ with a mouse and
  nothing with touch (QA, 2026-12-11). `/dev/chat-toolbar?case=narrow` shows
  the header in a 301px column.
- **Toasts move on Sonner's paths and our clock.** A toast drops in from the
  edge it sits on and leaves through it, and the stack lifts and expands, all
  through Sonner's own CSS transitions, which `globals.css` retimes onto
  `--motion-base` / `--ease-entrance` (leaving: `--motion-quick` /
  `--ease-exit`). Transitions, not keyframes: a toast dismissed while it is
  still arriving turns around from where it is.
- **Tooltips: one delay, then instant.** One `TooltipProvider` at the root
  (`components/ui/tooltip.tsx`; a `Tooltip` joins the one above it and only
  mounts its own where none exists). The first tooltip waits 300ms
  (`TOOLTIP_OPEN_DELAY_MS`), then fades and scales from its trigger on
  `--motion-quick`; within 300ms of one closing the next opens at once with no
  entrance at all (Radix's `instant-open`), so reading along a toolbar keeps up
  with the pointer. No slide: the scale from the trigger already says where it
  came from. Keyboard focus opens it instantly too. A provider of its own
  breaks the chain, so a surface adds one only to change the delay on purpose
  (the usage charts do).
- Content entrance: `animate-in fade-in-0` (+ `slide-in-from-bottom-1` for
  cards) via tw-animate-css.
- **Chat turn entrance: the thread row owns it.** Every block arriving in the
  transcript (a question, an answer, `AgentPrompt`, the `ErrorBanner` /
  `NoSourcesBanner` notices) enters with its row in `ChatArea`: a fade and a
  4px rise on `motionEntrance`, for genuinely new messages only. **Component
  roots carry no CSS entrance of their own.** A root's `animate-in` plays on
  every mount, so a restored thread replayed every bubble's entrance and a new
  message stacked two. A row leaving gives up its height with its opacity.
- **A round the agent takes back fades out and the next one fades in.** When
  a live answer's words are withdrawn (the agent starts its answer over), the
  words fade on `motionQuickExit`, „Arbeitet…“ holds the place, and the next
  round's prose fades in on `motionBase` from wherever the fade-out stood once
  the retraction ends (its first words, its masthead or the settle); its
  cards arrive again, and unplaced ones wait for the round's end. The round's
  states (writing, fading, quiet, returning) are an XState machine,
  `features/chat/lib/answer-round-machine.ts`, held by `answer-round-machine.spec.ts`.
  `node scripts/measure-stream-socket.mjs --scenario retract-with-card` plays it.
- **State changes inside an arrived turn are transitions, not entrances**:
  `AgentPrompt` dims to `opacity-75`; the answer's meta row is reserved at chip
  height (`min-h-6`) so late chips cannot grow the footer.
- **A card that moves glides; a filter press does not.** A task card that
  changes place under the reader (into another recency bucket, out of a
  narrow filter it no longer matches, pushed down by a new run) travels on
  `springGlide` with `layout="position"` and a `layoutId` per task, and the
  cards and bucket sections around it make room on the same spring. Position
  only: a card that grew takes its height at once. A filter swap must not move
  anything, so the shared layout is scoped to the filter: the group is keyed
  by it (every card remounts) and the filter is part of every `layoutId`, so
  no card has a namespace-mate in the old list to fly from; `useSwapFade`
  fades the new rows in. Reduced motion lands the card in one frame
  (`useMotionToken`). `features/tasks/components/task-list.tsx`; the ids are
  mirrored onto `data-layout-id` and asserted in `task-list.spec.tsx`.
- **Automation settles in place.** The Aufgaben pane swaps between the board,
  a task, a run, every run and the builder by fading its persistent frame
  (`useSwapFade`, keyed by the place and the shown task); the builder's and
  skill editor's step frames, the task page's result frame, the run page, the
  run result body, the run ledger, the task board, Empfohlen and its category
  chips, and the Skills card fade and glide height (`useHeightGlide`) only for
  the frame whose content was swapped, keyed by state and ids so a quiet 10 s
  poll never replays it. The schedule step's cadence body fades and glides,
  its recurring fields fade in place while their frame glides, the grounding
  documents and picker results fade in place, and a run row's file list folds
  with `useHeightGlide` (the closed list is gone from the DOM). A report's
  versions and run block, an upcoming-tasks list, the wizard's error and
  preview arrive with `HeightArrival` under
  `AnimatePresence initial={false}`; the Aufgaben/Empfohlen/Skills underline
  is the shared-layout pill. Each hook and primitive is keyed, stands still
  on first paint, and is instant under reduced motion.
- **Staggers are always capped** — `Stagger` ships a ceiling
  (`staggerMaxSteps`), because an uncapped stagger delayed one screen's seventh
  row by 350ms. Never on a list the reader opened to reach one specific row.
- **Height.** A height may animate in two cases: a block **arriving or
  folding at or below the reading point**, and a frame whose content was
  **swapped in place** where the reader is looking. Each has a sanctioned
  primitive, on `motionDeliberateEntrance` unless named otherwise, clipped
  only while it moves, and **instant under reduced motion** (`useMotionToken`,
  because `<MotionConfig reducedMotion="user">` does not cover height or
  opacity):
  - `HeightArrival` (`components/motion`): a block that mounts below the
    prose (takeaways, an unplaced card, a late Projektbezug), height 0 to
    `auto` while it fades in; inside `AnimatePresence initial={false}` so a
    stored block stands at once.
  - `HeightExpand`: a block that stays mounted and opens or closes (the answer
    footer); `instant` where nobody can see it.
  - `useHeightGlide(frameRef, swapKey)`: one content replaced by another in
    the same frame, on `motionBase`. A proposal card's decision becoming its
    one-line receipt (the decision fades out, the height glides while it is
    invisible, the receipt fades in), a tab strip switching panels, a diagram
    fence that fails to draw and shows its source. Keyed: any other size
    change lands at once.
  - `DrawingReveal` / `DrawingCaption` (`features/diagrams`): a drawing grows
    from its skeleton to its laid-out height, measured by a `ResizeObserver`
    once it stands still, and its caption arrives on the same step.
  - `CardSlot` (`CardSlotArrival.tsx`): a card slot growing into its card, or
    a held place folding away when the card never comes.
  - Radix Collapsible, for an accordion the reader opened.
  - `useSlideBelow(listRef, clipRef?)` (`components/motion`): a list growing
    while the reader watches it, where the growth is not at its end (the
    Herleitung's rows and the blocks under its graph, live and when the reader
    opens a step). It measures the children's layout in the commit that moved
    them and plays the move as motion the browser does not count as a layout
    shift: what moved slides from where it stood by `translate`, and what grew
    or joined is revealed from its top by `clip-path`, both on
    `motionDeliberateEntrance`. Under reduced motion what moved fades out where
    it stood and in where it lands (`--motion-quick` each way), and what grew
    is uncovered while it is invisible. An inner list's hook calls the
    enclosing one (`SlideBelowScope`), so a commit only the graph makes still
    moves the blocks under it. A height glide would still record a shift every
    frame (0.028 against 0.046 for the same 200 px jump, measured 2026-11);
    this records none, with one gap: Chromium credits the `translate` only to a
    block that had no transform in the frame before, so a growth that lands
    while the last slide is still running is scored (0.022 on a 4x throttled
    phone, 2026-11; nothing unthrottled at 1280). It works only in the same
    task as the change: started from a `ResizeObserver` it is one frame late
    and the jump is recorded first.

  Never in the same frame as a large commit (the settle of a streamed answer,
  a new turn mounting). A block above the reading point never animates its
  height: it moves the text the reader is on. Anything else that must change
  size while visible **fades first, then changes height in one frame while
  invisible** (a masthead gated out). Any other
  `height` in a motion target carries an
  `eslint-disable-next-line grid/motion-vocabulary -- <why>` above the element.
- **Disabled eases.** A control turning disabled or dimmed (`opacity-50`,
  a `BusyButton` blocked past its delay) tweens its opacity on
  `--motion-quick`: the primitives name `opacity` in their transition lists,
  so the state change reads as a change rather than a blink. The exception is
  the composer's first confirmation of the session on a load, which is
  arrival, not a change.
- **One press.** A `Button` or `TabsTrigger` dips on its own. Every other
  pressable (a citation chip, a copy link, a card row) composes `PRESSABLE`
  (`components/ui/press.ts`): colour, background, border, filter on
  `--motion-quick`, `active:scale-[0.98]` on `--motion-snap`, flat under
  reduced motion. **A transition list names `scale`, not `transform`.**
  Tailwind v4's `scale-*`, `translate-*` and `rotate-*` set the independent
  `scale` / `translate` / `rotate` properties, which a transition on
  `transform` does not cover: until 2026-10 every press in the app snapped
  while its comment said it eased. `grid/motion-vocabulary` flags a list that
  names `transform` beside one of those utilities; `transition-transform` lists
  all four. Its keyboard ring is `FOCUS_RING`
  (`components/ui/focus-ring`) with `outline-none`. The hand-rolled controls
  around an answer had drifted to four scales on two durations. Two
  exceptions, both from size, never from taste. A control under ~24px (a
  `Checkbox`, a `Radio`) takes `PRESSABLE_SMALL`: 0.95 on `--motion-snap`,
  because the press is budgeted in pixels like the springs, and 0.98 of a
  16px box is a third of a pixel. A row in an `ItemList` that is a link or a
  button presses by a tint one step past its hover, not by a scale: a
  full-width row that shrinks pulls its edges off the hairlines it shares. The
  `RaisedCard` dips to the same 0.98 on `springPress`, as a `transform` string
  on the compositor, and does not under reduced motion (it also lifted 2px
  under the pointer until 2026-11-12; it fills now). A checkbox tick and a radio dot land on
  `--motion-snap` (a fade and a 90% scale) as the box fills.
- **A loading `Button` holds still.** With a leading icon the spinner takes
  the icon's slot; with none it centres over the label, which turns
  transparent and keeps the width and the accessible name. A spinner inserted
  beside a bare label pushed the label sideways and widened the button.
  `BusyButton` is the choice when the label must stay readable.
- **Busy is not disabled.** A control that is working keeps its focus and its
  width: `aria-disabled` plus a guard in its handler, never `disabled`
  (Chrome blurs a focused button the moment it becomes disabled). Its labels
  sit stacked in one cell (`StackedLabel`), so „Ablegen" turning into „Wird
  abgelegt …" nudges nothing. The busy look appears only once the wait has
  lasted 150 ms (`useDelayedFlag`); below that the press is the feedback. A
  proposal card shows each row's verdict first and takes its decided state one
  `motionDeliberate` beat later, so the reader sees which file moved.
- **An icon swap springs its scale, never its opacity.** `iconSwapTransition`
  puts scale on `springSnap` and opacity on `motionQuick`; the leaving glyph
  goes on `motionQuickExit` (`iconSwapExitTransition`). Take the pair through
  `useIconSwapTransition()`, which makes both instant under reduced motion. A
  bare `transition={springSnap}` on an element that animates opacity springs
  the fade: about 500 ms, run by WAAPI as a `linear()` curve, and still played
  under reduced motion.
- **Send ↔ Stop is one button that morphs.** The composer's send control
  never swaps elements: the same `<button>` changes its job, label and glyph
  (arrow → square → arrow), so the press target and keyboard focus stay put.
  The glyph cross-fades under `AnimatePresence mode="popLayout"` on
  `useIconSwapTransition`; the press is the Button's own `active:scale` dip on
  `--motion-snap`. The square appears when the turn exists in the store and
  the arrow returns on the press, not on the server's acknowledgement. Escape
  stops the turn (`aria-keyshortcuts="Escape"`).
- **The streaming caret breathes, it does not blink.** It stands solid while
  words advance and breathes only once the reveal has stood still for 600 ms
  (`animate-caret-breathe`: opacity 1 → 0.35 → 1 on `--motion-ambient` and
  `--ease-cycle`, `motion-reduce:animate-none`, resting at full ink). It sits
  inside the text and takes no width
  ([streaming-chat-answer.md](streaming-chat-answer.md#the-reveal-is-paced-not-typed)).
- **The live Herleitung moves only its frontier segment.** While a turn is
  live, the spine segment into the newest node marches (`reasoning-flow-edge-live`
  in `globals.css`, standing still under reduced motion); nothing else in the
  graph loops, and a settled graph has no marching segment. The cost is
  accepted and bounded: one marching edge measured ~245 ms of main thread per
  second on a 4x throttled phone, so the flag is limited to the frontier and
  to live turns (`renderedEdges` in `flow-inner.tsx`, preview
  `/dev/derivation?variant=live`).
- **The Herleitung is laid out before it is painted.** Its rows are CSS
  (`flow-inner.tsx`): each node stands in its row at the column its fan
  planned, so the graph has its height in the first frame, a stored one
  included, and its spine is drawn from the boxes the browser laid out
  in the same frame. Until 2026-11 React Flow placed the nodes once it had
  measured them, after the paint: the graph stood invisible at 160 px and then
  took its height (CLS 0.150 on a cold `/dev/chat-turn` at 390). What joins a
  live graph (a row, a column, a card) fades in on `duration-base` and is
  revealed from its top while what stands below it slides down to make room
  (`useSlideBelow`, under **Height**); the live panel does the same for the blocks under
  the graph and for its own bottom edge.
- Hover: `transition-colors` on interactive rows and links; never a transform
  and never a shadow on hover. There is no exception: the raised card's lift
  was one until 2026-11-12.
- **One ambient loop per phase.** Every loop (skeleton shimmer, typing dots,
  progress sweep, text shimmer, the caret breath) runs on `--motion-ambient`
  (or `-slow`) and `--ease-cycle`, and at most one of them is on screen at a
  time. The working chat turn is the one exception, on purpose: its
  Herleitung header spins and shimmers, the spine's frontier segment marches
  and a running step chip pulses, because people who open that panel watch it
  to see the agent work (2026-10). While the answer streams the label stops shimmering and
  the caret is the text's one loop, pending citation pills muted and still;
  after the settle, none. At rest, only a skeleton. A spinner is a loop too: a state that repeats on rows (each attachment being scanned or filed) is a still glyph, and the one spinner is the surface's own line („Wird abgelegt …“). A stagger inside a loop belongs to its `@utility` and derives from
  the token (`animate-typing-dot` staggers its own siblings), never to an
  `[animation-delay:…]` at the call site.

### Binding constraints

- **Transform and opacity only.** Never animate `width`, `margin`,
  `padding`, `top/left/right/bottom`, `gap` or `grid-template-*`, and
  `height` only as the arrival/fold described under *Height* above. A panel
  that changes size sets its size in one pass and **translates** its content.
  A proportion that changes is a `scaleX` from its start edge, not a width or
  a `flex-grow` (`SegmentMeter`), and a band that sweeps across a surface is a
  translated layer, never an animated `background-position`, which repaints
  every frame (the skeleton shimmer, `ShimmerText`).
- **`prefers-reduced-motion` flattens everything.** `<MotionConfig
  reducedMotion="user">` covers only motion/react's transform and layout
  animations: opacity, colour and height still tween, and delays still hold.
  A motion transition with a delay, a height or a choreography step therefore
  goes through `useMotionToken(token)`, which returns `motionInstant` under
  reduced motion, and an icon swap through `useIconSwapTransition()`. The
  hook reads the media query synchronously, so the first client render is
  already right; `@/hooks/use-reduced-motion` is false until its mount effect. The global rule in `globals.css` clamps
  `animation-duration`, `transition-duration` **and the delays**. The
  delay is not optional: a staggered element that keeps its delay is simply
  invisible for that long, which is the opposite of what the reader asked for.
  Every animation still carries `motion-reduce:animate-none` and every non-hover
  transition `motion-reduce:transition-none`. (Hover `transition-colors` is
  exempt — a colour change on pointer intent is feedback, not motion.)
- **No chroma from motion.** Springs overshoot, and an overshooting colour lands
  outside its token — so colour never springs.

### Never

Numbers counting up. Shaking an error. Morphing a skeleton. Fading a focus ring.
Animating a citation, a legal basis, a § reference or a knowledge gap on its own.
More than one ambient loop on screen. `ease-linear`. `transition-all`.

## Domain-specific treatments

- **LegalBasisCard** = the product's proof-of-work. Treat as a first-class quotation: a distinct but quiet card on the card ground, the law/Richtlinie + article/§ in a header row (§ refs in `font-mono`, the law's chip carrying the provenance signal), the cited excerpt as an actual blockquote set with the `Quote` atom (italic, readable measure, no rule down its edge), and a plain-language summary. It should read like an authoritative citation, not a chat bubble. This used to prescribe a law-tinted left accent (`border-l-2 border-l-source-law/40`) and a muted `border-l` on the excerpt; both went on 2026-10-27, when the owner said he prefers boxes without side stripes (see **Emphasis without a stripe**).
- **Herleitung** (2026-12) — calm by default, whole on demand. From the send it is one line on the paper, the status icon, the live or settled sentence and a chevron that follows the words (while it works the sentence names the work, each phrase held at least 1.2 s, its box gliding to new words so they are uncovered, never drawn over what follows; a clock only past 15 s; [streaming-chat-answer.md](streaming-chat-answer.md#from-the-send-to-the-settle)): it opens only when the reader taps it and stays open through the answer once they have, never by itself, so nothing folds above the answer the reader is on. Open, it is the desk (`bg-desk`) with no shadow: a spine runs under the header's status icon and carries one 20px node per beat, a „?“ ring for the question, a numbered ring per step and the Basis as the one filled node with a check (`SpineMark` in `flow-nodes.tsx`). The files and calculations a turn made are one more numbered step, never a section of their own ([agent-made-files-ux.md](agent-made-files-ux.md#in-der-herleitung)). Steps and the Basis are text beside their node, never cards: the documents are the only sheets, so the eye lands on the evidence. A settled step folds its calls to their gist (verb icons, „3 Aktionen · 1 ohne Ergebnis“, `roundGist` in `lib/work-list.ts`), its documents to one line each (glyph, name, markers; `brief` in `SourceCard.tsx`) and what it read but the answer did not cite to one muted line, and opens on a tap or when a citation in the answer points into it; „Alle Schritte aufklappen“ under the graph opens every step at once for the whole picture and folds them back (`reasoning-every-step` in `ReasoningFlow.tsx`); a live step shows its rows, and the profile switch „Technische Herleitung anzeigen“ opens every step. The reasoning is chunked the way people read a derivation: question, steps, basis, each with one sentence first and its detail one tap below (preview `/dev/derivation?variant=work`).
- **Citations/sources** — numbered, verifiable, hover-to-preview where possible; every citation chip carries its provenance signal (icon + label + color); source filenames in the file corpus should feel traceable.
- **Knowledge gaps ("Lücke")** — missing knowledge is rendered honestly as a first-class source entry in the gray `--source-auto` family (gap icon + label + remediation hint), never hidden.
- **Deep-research progress** — legible over noisy: a calm task checklist as the primary signal; thinking/tools/files are secondary tabs. Progress should feel like watching a competent analyst work, not a log stream.
- **Project Brief** (overview) — the architect's owned context; reads like a concise fact sheet the agent works from, with clear "what the agent still doesn't know" prompts.

## Do-not

- No gradients.
- No emojis anywhere in UI. Icons are lucide-react only.
- No hardcoded colors — tokens only, so dark mode is free. The exceptions are listed under *Weight, face and white*.
- No nested cards (card-inside-card). Flatten with borders/dividers/spacing.
- Avoid side stripes: a coloured or ruled bar down the left (inline-start) edge of a card, callout, quote, toast, peek, row or chip, for status or for emphasis, is discouraged. And no status tint across a whole card. Status is a 10px rounded swatch on the title line, or an icon and a word — see **Emphasis without a stripe**.
- No purple/generic-AI aesthetic. **Provenance signals are the only chroma** — no blue active states (actions and focus are ink app-wide), and a source color is never used outside its meaning or without its icon + label. No general accent token: one existed briefly and was withdrawn (see §"Accent pop" above). A control that wants to stand out wants contrast, not chroma.
- No touch size on a `md:` breakpoint, no reveal that only hover can open, no `touch-action` that takes the page scroll from a surface that does not own the gesture, no `vh`, no meaning carried only by a tooltip. See [Touch](#touch).
- No hand-written breakpoint width in JavaScript; ask `useIsMobile()` or pass a query from `hooks/use-is-mobile.ts`. No tree chosen by `useIsMobile()`: `MobileLayoutOnly` / `DesktopLayoutOnly` decide before the first paint. See [Breakpoints](#breakpoints-four-axes-four-questions).

## The app rail

The rail (`app-sidebar.tsx`), its 64px icon rail, and its phone shapes (the same rail as a drawer, and the floating buttons that open it) are built on Paper on a desk. They stand on every page of the app (ADR-0196). `ui/components/shell/app-rail-material.spec.ts` holds the material by reading the files, `project-selector.spec.tsx` the selector; each exception there names its function.

**Why the version before (2026-11-06) failed.** Its rule was „the rail is the one grey band, what sits on it is white, and nothing on it is a box“. So the project selector, the one control that changes everything below it, was a 24px tile of initials beside a name wrapped on two lines with no box round them: a paragraph and a tile, not a press (the founder: „I really hate what the sidebar does to the project selector“). The current section was a fill with no edge, 1.08:1 off the band (now white with its edge, 1.13:1 since the desk is the brand's sunken surface; 1.18:1 on round 3's darker desk), and every other row was muted at weight 440, so nothing said where the reader was and the rows read as switched off. Both groups stood at the top under two competing heads (the project's two lines, the organisation's 12px name), and the lower 60% of a 900px band was empty grey. Next to Dateien, where a press has an edge, the open tab is a thumb and a sheet has a shadow, the rail was the one part of the screen with no material.

**The owner's corrections of 2026-11-11.** After the rail had shipped to dev, the owner found it too large and too heavy beside the page and asked for most of the version before back in its type: rows at 13px, muted at 440 at rest and ink at 500 where the reader is (14px ink at 500, the current row at 600, read as „zu groß und zu massiv“); the selector's name at 13/500; the person's name at 13px, muted; the hairline along the page's edge back; 20px between the office's doorways and the person (at 8px they hung on the name); the project list as wide as the selector; and the last chats as a list of their own under the sections, headed „Letzte Chats“ and scrolling between two parts that stand still, as a chat app lists its recent chats. The bullets below say the rail as it is now; `app-rail-material.spec.ts` holds each of these.

**What the rail is.** The desk beside the page. Two things on it are white: the project selector, which is a press, and where the reader is, which is a sheet. Everything else is ink on the desk.

- **The project selector is the rail's first control and the one press on it.** The kit's secondary press (`Button variant="secondary"`: white, the 12% edge, radius 4; principle 4) across the rail's column, 40px, right under the wordmark: the project's name at 13/500 on ONE line and the chevrons that say it opens. A name that does not fit loses its middle and keeps its end (`MiddleTruncate`: „Baufeld D12" is what tells sibling projects apart); it never wraps, and the whole name is the press's title and the open list's first row. It opens a list that hangs under it, as wide as the selector (288px ran past the rail's edge; beside the icon rail 240px): a search first, the three projects opened last, the rest, „Alle Projekte ansehen" as the last row; a row is a name, the current one at 500 with a check. One order with the phone's list (`project-list.ts`). The keyboard cursor starts on the first project that is not the current one.
- **Initials stand only where no name fits.** In the icon rail the selector is the same press as a 36px tile of the project's initials (`projectInitials`), on the selector's own 40px line, with the name as its tooltip, and its list opens beside the rail. Beside a name (the expanded rail, the lists, the phone's selector) initials said nothing the name did not; `ProjectMark` is gone.
- **On a phone the selector is where it is on a desktop: in the rail, which a phone opens as a drawer** (the owner, 2026-11-26). The project's name also floats beside the menu button as a pill (see below); a tap on it opens the drawer, whose first rows are the switch and the selector.
- **On a phone the rail is a drawer, opened by a floating menu button** (the owner, 2026-11-26, after a pilot user's iPhone 13 mini: „Chat UI überlagert sich“; the chat as ChatGPT draws it on a phone). Below `md` there is no tab bar, no „Mehr“ and no side row: the shell floats round 44px buttons over every page (`PhoneFloatingBar`, `phone-floating-bar.tsx`), each one a press (white, the press shadow): the menu at the top left, then, off the chat, the place the reader is in as a pill (the project's name cut in the middle, or „Persönlich“), and the search at the right; on the chat, a new chat at the right instead, and the chat's own header between them (its title and „…“, or the place pill while the chat is empty). A bare flow (the Einrichtung) floats its way back beside the menu. The menu and the pill open the rail as a drawer from the left (`Sidebar`'s `drawer`, a Radix dialog over the overlay, `min(85vw, 20rem)`, no edge and no shadow of its own): the same wordmark, switch, selector, sections, „Letzte Chats“, the office's doorways and the person as on a desktop, with the project's Projekteinstellungen as a row of their own (a desktop reaches them through the selector), and the search beside the wordmark. A followed link, a chat of the list included, and the search close it. A Postfach count or news from the product team puts a dot on the menu button. A page off the chat starts under the buttons (`--phone-top-room`, on `main` through `--phone-main-top`), and scrolls under them behind a fade of the paper; a page's own title line carries no search. On a 375×664 iPhone 13 mini the started chat's thread went from 270px (the side row, the chat's door row, the tab bar) to 420px. Two taps instead of one to Ablage or the Postfach is the price; the chat, where a phone spends its time, is the place that gained.
- **Where the reader is, is a sheet on the desk.** The current section is `bg-sheet shadow-xs`: white with the 12% edge and the thumb's 1px shadow, its label in ink at 500 and its glyph in ink, as the open tab on Dateien's track and the open mail in its list (current is white on the desk). It glides between rows (`railActivePillId`).
- **The project's last chats stand under the sections, headed „Letzte Chats“** (2026-11-10: none of the pilot offices found the chat history; some thought there was none, because its one door was an unlabelled glyph in the chat's toolbar. 2026-11-11: as a list of their own, no longer nested under „Chat“, where five rows pushed Dateien and Übersicht down the rail). At most eight a side (`RAIL_CHAT_LIMIT`), by last activity, the open chat always among them: when it is older than the eighth it takes the last place after the seven newest (the owner, 2026-11-11: no endless scroll of every chat; the rest is in the history sheet; 2026-11-24: ten were too many). The heading is a section label, quieter than its rows and apart from them (2026-11-24: heading and rows read alike, and the rows like the sections above): 12/16/500 in the subtle ink, 32px below the sections, its chevron only under the pointer or the focus (and while folded). The rows are each a title on one line cut at the end (the whole title its tooltip), at 13px in the muted ink, their text on the sections' glyphs (24px), 32px rows (44 under a finger) 2px apart, under the 36px sections; the hover and the press one and two steps down the ladder, and a row stays lit while the pointer rests on its menu button or its menu is open (2026-11-24: the subtle ink measured 4.42:1 on the rail, under AA, and the muted one 5.99:1; at 28px the rename field, 32px, pushed the list down by 4px; both as the concept drew them). **A chat is listed the moment its first message is sent**, at the top and current, before the answer, the name or the server's listing: its title is that message's first line (50 characters at most) in the subtle ink, the provisional title (`titleProvisional`, `features/chat/lib/conversation-title.ts`), or a short skeleton when the message has no words. The generated name replaces it in the same row, fading in over `motionSnap` (120ms, none under reduced motion); naming is not activity, so the row keeps its place. When no name comes (the naming is skipped or fails, the turn fails or is dropped before an answer, or the message went only to people), the first line stays and takes the rows' ink; a rename while the name is generated wins. The provisional mark lives in the open tab alone and is never stored, so a reload never shows it. A send the server refuses takes back only what it added (its message, and its title if no name came meanwhile), and a message the server has not yet taken is not restored after a reload. In dark the subtle ink is the muted one, so there the provisional title is told only by its words. While a side's first listing is on its way and nothing of it is cached, skeleton rows fill the list up to three (`aria-busy`); a side listed before shows its rows while it refreshes. The list is the rail's one part that scrolls, where its rows do not fit: the sections above it and the office's doorways and the person at the foot stand still. The open chat is the current place: a sheet of the list's own marks it, gliding from chat to chat inside the list and appearing in place when it comes from the sections (2026-11-24: shared with the sections' sheet it slid in from above the scroll box, which clips it, and stood cut off at its top for the length of the glide; `rail-chats.spec.tsx`), its title in ink at 500, and „Chat“ keeps its label and glyph in ink at 500, without the sheet (an ancestor of where the reader is). In the icon rail, which lists no chat, nothing is marked while a chat is open (KAN-84): a sheet on „Chat“ there said the reader was on the page that starts a new one. „Alle Chats“ ends the list while the side has more chats than it shows, and opens that side's history sheet over its chat; it and the heading share the group label's quiet face (12/16/500 subtle, ink under the pointer, no fill, no chevron), because at the rows' 13px with a chevron it read as one more chat. The heading folds the list away and back (its chevron points down while open, right while folded; `aria-expanded`), and the browser remembers the fold (`sidebar.recent-chats.collapsed`); folded, the heading alone stands under the sections (its search and its days hold the rest). A project with no chats shows nothing there: no heading, no empty list, no „Alle Chats“. The rows are the history sheet's own (`useSessionRows`, through `RailChatsSource`, `rail-chats.tsx`), so the two never disagree. **The icon rail lists none**: a 36px tile has no room for a title, a hover popover would be a hidden door again, and „Alle Chats“ and the history sheet hold the rest; the chat's toolbar has no door of its own.
- **The switch between Persönlich and Projekt glides** (the owner, 2026-11-24: „make the transition between the 2 sides very smooth“). One thumb slides under the two sides (`translate`, `duration-quick`, `ease-entrance`), ink under Persönlich and the white sheet under Projekt, its colour crossing on the way; it is CSS on the compositor, not a shared-layout animation, because the switch starts a route load and a main-thread animation drops frames under one. The rail below follows at once, from the side the switch chose (`rail-side.ts`), not when the route lands: the new side fades in with a 10px slide from the switch's direction while the old one fades out of flow (`popLayout`), so nothing below the switch jumps; the project selector is part of the side, so it comes and goes with it. The other side's last chats are fetched when the rail mounts and again on hover or focus of the switch, and a side is fetched once while fresh (20s), so the new list stands at once. The two sides are links in a navigation of their own, the shown one marked `aria-current`, never radio buttons: a radio group changes on an arrow key, and here a change leaves the page. So Tab walks the sides, only Enter or a click goes, and Ctrl or a middle click opens a tab. Under reduced motion the switch and the rail change at once. A project's chat loads as an empty chat (its composer's shape), not as a section's skeleton. The phone's drawer is the same rail with the same switch.
- **A row is muted until it is where the reader is.** 36px (44 under a finger), the label 13px muted at 440 (ink under the pointer), the glyph 16px muted; the current row (and „Chat“ while one of its chats is open) in ink at 500. 2026-11-10 set rows in ink at 14/500 because a muted 440 „read as switched off“; the owner found that too heavy (2026-11-11), and the sheet, not the ink, now says where the reader is. The pointer's fill is one step down the ladder from the desk (`bg-selected`), the press one more (`bg-pressed`); an open door (the Postfach docked beside the page) holds the picked grey, so open and current never share a look. Decided against the ink-only hover of the version before: on a label that is already ink it showed nothing.
- **Every other fill is one step down from its plane.** A count and the avatar's disc are the picked grey on the desk (`SHELL_COUNT`), the count on the current sheet the desk. No `bg-muted`, `bg-accent`, `bg-secondary` or `on-sunken` in the rail's files: a fill names its plane.
- **The project owns the top, the office and the person the foot.** Top: the wordmark (the way to all projects) with the search's magnifier and the fold control, the selector, the project's sections (Chat, Ablage, Automatisierung, Projekteinstellungen). Foot: the organisation's doorway (Bürobibliothek) under the organisation's name as a 12/16/500 muted label and 20px of space, then the connection row when there is one, then the person with the Postfach's bell beside the name (`InboxBell`); in the phone's drawer the Postfach is a labelled row above the person instead. Two owners at the band's two ends: neither reads as the other's, and the band is held at both. A label „Organisation" there was the user menu's word for the organisation's settings. Plattform, the organisation's settings and the switch to another organisation stay in the person's menu: they are doors a few people use a few times, not places of the office's daily work. The rail stands on every page of the app (ADR-0196): a page of the office or the person keeps the side the reader came from, with nothing of it lit, and a side whose project is gone gives way to the side the server read from the last place, then Persönlich.
- **No rule between its parts; one hairline along the page's edge.** The groups are separated by space and their owners. The rail ends in the `--border` hairline (`border-r` on the primitive's container), restored on 2026-11-11: the desk's step to the paper alone (1.08:1 in light) left the rail without a clear end. A field keeps its edge (the switcher's search).
- **272px by default** (it was 236), 64px folded, dragged between 200 and 420. At 272 the selector holds 212px of name, which is „Wohnbau Seestadt Baufeld D12" whole; at 236 a name of twenty-two letters already lost its middle.
- **One left edge, one axis.** The wordmark, the selector's name, the section glyphs and the group label start at 24px; the avatar (24px) starts at 20 and centres on the glyphs' axis, x=32, where the icon rail centres every tile, so nothing moves sideways on a fold; labels and the person's name start at 51px. The sections start 12px under the selector. The fold control stays in the head and in view in both widths, as one sign (`PanelLeft`): at the end of the brand row expanded, in the wordmark's place in the icon rail. Focus is the app's one outline, drawn inside each row (`data-focus-inset`).
- **One height per row, folded or open** (KAN-84). In the icon rail every glyph stands at the height of its row in the open rail: the fold control on the brand row, the selector's tile on the selector's line, the sections, and at the foot the office's doorways and the person (the compact person is a 36px disc, as high as the person's row). The chats and the organisation's name leave their room empty. So when the rail opens under the pointer a glyph keeps its place and only gains its label.
- **The folded rail opens over the page under the pointer** (KAN-84, `peekOnHover` on the primitive's `Sidebar`). After 90ms of rest on the strip the whole rail is laid out at its open width over the page (the page keeps the strip's 64px: `data-gap`), uncovered from the strip by a clip (`animate-rail-peek`, `--motion-base`, none under reduced motion). It casts no shadow on the page (owner decision 2026-11-24): its hairline is its edge, as when it is kept open. It folds 220ms after the pointer has left it, the window or whatever it opened (the selector's list, the person's menu, a chat's menu hold it open, and so does keyboard focus inside it), counted once from the leaving and not again with every move. A finger does not open it, and neither does keyboard focus, which would take the focused control away as the strip's controls give way to the rail's: a tap or Enter on a glyph goes there. The fold control then keeps the rail open („Seitenleiste geöffnet lassen“). Folding the rail with the pointer still on it does not open it again until the pointer has left once. Before, a folded rail showed a tooltip per glyph and had to be opened to reach a chat.
- **The search is a magnifier in the head, not a doorway** (KAN-84). It opens the search window, the one ⌘K opens, and its hint names the key: „Suche  Strg K“ on a white slip with the sheet's one edge and no arrow (`TooltipContent tone="paper"`), the key muted, as drawn in the concept. It is the one light hint; every other tooltip keeps the ink. On the search page the magnifier is lit: the sheet behind it, as where the reader is. The search page with its filters is reached from the window's last row and by `g u`; on a phone the magnifier floats at the top right off the chat, and stands beside the wordmark in the drawer.
- **A sheet's edge is a ring outside it** (gotchas.md): the sections keep 1px of their own above and below their rows (`py-px`), the scrolling „Letzte Chats“ 1px on every side (`p-px`, given back by `-mx-px`: a scroll box clips sideways too, and with `py-px` alone the open chat's edge was cut at its left and right), and the icon rail's clipped header 1px under the selector's tile, or the edge is cut to its corners.
- **A status that is fine says nothing.** The connection shows only while it is interrupted or gone, as a row above the person on a desktop and a line under the floating buttons on a phone (`ConnectionBand`; on the chat, `ChatConnectionLine`): a glyph in its colour beside its words (RefreshCw in ochre, „Verbindung unterbrochen"; WifiOff in red, „Keine Verbindung"), never a dot. In the icon rail the glyph stands alone with its words as its tooltip. While the server does not answer, „Erneut versuchen" (the kit's secondary press, 32px, 44 under a finger) pings now (`requestConnectionCheck`); offline has no button. While connected the status region stays in the tree, visually hidden, so the change is announced.
- **Counts are muted.** The Postfach's count is the muted `CountPill` in the shell's chrome (`InboxBadge tone="muted"`), 12px ink figures. The one ink count left is a reply from the product team under „Mein Feedback" in the person's menu (`CountPill` „attention"), where the count is the call to act; on a phone it and the Postfach put a dot on the menu button.
- **Type.** The selector's name 13/500; rows and the chats 13px muted at 440, the current row ink at 500; the person 13/500 muted; the group label 12/500; the phone's place pill 14/500; menus keep the app's 14px. Nothing under 12px.
- **Keys.** A section's tooltip names its `g …` jump, after a longer rest on its row.
- **Menus belong to their row.** The person's menu is as wide as the person's row and opens above it; in the icon rail it and the selector's list open beside the rail.
- **„Letzte Chats“ on a phone heads the chat's „Chats“ list** (the owner, 2026-11-24; `RecentChatsSection`): the rail's list of the side (`useRailChats`, shared chats included), the first five, as 44px rows on the list's card with the open chat marked, then the date groups without them. Not while searching or filtering, and not on a desktop, where the rail holds them. No new place in the navigation.
- **One chrome on every page** (ADR-0196, the owner, 2026-11-24). There is no bar above the project overview, the Postfach, the search, the Bürobibliothek or the person's and the office's pages: they stand in the rail (on a phone, under the floating menu), on the side the person was last on (`shell-side.ts`, read from `last_place` on the server), with nothing of that side lit. The doorway that leads there lights instead: the bell, the magnifier, the Bürobibliothek. Moving between two pages swaps the page, never the chrome. The wordmark opens the project overview, from either side.
