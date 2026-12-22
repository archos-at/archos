# Design Language

The single reference every page redesign builds against. Goal: an **understated, premium, precise** workspace for architects and planning offices, where they run projects, files, the building model, tasks and research. Two references: Linear for how a workspace people live in behaves (instant, keyboard-first, restrained, one opinion per default), and the architect's own drawing set for how exact its content is (a title block, an index, a sheet that is right or is not). Not consumer SaaS. Calm, trustworthy, dense-but-legible. No gradients, no emojis, no decorative color.

## Paper on a desk (2026-11-10)

**Thesis.** The app is a desk, the office's documents are sheets lying on it, and ink is the only thing that speaks. Chrome recedes, sheets rise, one black action per area.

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

## Principles

1. **Restraint is the aesthetic.** Warm paper surfaces (`#f6f6f4`-family, warm charcoal in dark mode), a near-black ink ramp, and **no brand accent color on actions**: the primary action is ink (`#1f2023`, white text; paper-white on ink in dark mode). If everything is highlighted, nothing is. Blue is *not* the action color — it belongs to the Baurecht provenance signal.
2. **Provenance is (almost) the only color.** The one place chroma exists BY MEANING is the source signal system (`--source-law` blue, `--source-project` green, `--source-office` gold, `--source-auto` gray, `--signal-error` red). It runs through composer, citations, history filters, and insights — it is the product's trust affordance. **Color never travels alone: every signal is always icon + label + color together** (a11y and legibility). Green doubles as status "Aktiv"; red is for errors only. There is no general accent: `--accent-pop` was carved out for one in 2026-08 and withdrawn in 2026-09 (§"Accent pop" below has the reasoning, and it is worth reading before proposing another one).
3. **Authority through precision.** The agent cites its sources: the laws and norms among them, and the office's own files. Each claim resolves to a passage a person can open, so citations, legal basis and document provenance must look verifiable and exact on every surface: monospace for identifiers, clear source attribution, never decorative.
4. **Hierarchy over density.** Dense is fine (architects handle complex data), but every screen has ONE clear focal point and a legible reading order. Whitespace does the separating, not boxes-within-boxes.
5. **Motion with a reason.** Movement here is an argument, not an ornament: it says where something came from, that a press landed, or that a change took. Entrance fades with a slight rise for arriving content; smooth height only for a block arriving or folding at or below the reading point (see Motion vocabulary → Height); skeleton→content. **Springs are allowed where the motion's trajectory carries information the endpoint does not** — a panel arriving from an edge, a toggle thumb clicking into its detent, a dropped file landing, a row gliding to its new group. They are physics, not personality: the overshoot budget is **1–2 pixels of visible travel**, so the spring is chosen by distance, never by taste. Everything else — colour, opacity, hover, system-initiated entrance — is a tween, 120–240ms. Never a spring on colour, on legal content, on errors, or on anything repeating more than about five times per screen. Respect `prefers-reduced-motion` absolutely: motion must be droppable with no loss of information.
6. **Every state is designed.** Loading, empty, error, partial, success. Empty states especially are craft opportunities, not afterthoughts — they orient and invite the next action.
7. **Figma is an inspiration, never a template.** When a surface is a tool (search, a register, a panel, a property sheet), it can help to ask how Figma would approach it: a calm canvas, quiet sections, a command field with its shortcut, keyboard first. Take the spirit, not the look: nothing is copied from it, and this document decides every concrete choice (colour, type, spacing, atoms).

9. **Question every explanation.** Explanatory copy is welcome where it adds what the surface cannot show (what a search reaches, why a result matched, what a file will hold). Each one first answers why it is needed: when it compensates for an unclear control, change the control, and the sentence may then shrink or go. When it carries real information, keep it short and concrete, in the office's words.

## Surface rules (Dateien and the E-Mail-Eingang, 2026-11)

### A press looks pressable, and a choice sits on its track (2026-11-10)

- **Bare words or a bare glyph only where the press is not the thing:** navigation (a crumb, a back arrow, a tab), a disclosure (aria-expanded: „Vollständige Zusammenfassung“, „Zitierten Text zeigen“), a row in a menu, and an icon-only tool whose row is the target or which belongs to the window (a tile's ⋯ on its frosted disc, a notice's ×, the preview's enlarge and close). Each worded ghost left on these surfaces names its reason in `WORD_GHOSTS_ALLOWED` (`tests/brand-literals.spec.ts`, „a press looks pressable“); a new one fails there.

- **A box earns its grey.** Folders are a glyph and a name on the page, not grey tiles: they read apart from files by shape (a line, not a sheet), and three grey blocks over a grid of grey sheets was the page's loudest thing. Thumbnails keep the grey: the design system lays cut-outs on `surface-sunken`.

- **Quiet is the normal case.** All read, nothing open, nothing waiting says nothing or one muted line; ochre is for what needs a person (an overdue point, a mail to check), red for a failure, each with its glyph and word (colour carries meaning, never decoration). A destructive press in a row is tonal like its neighbours with its glyph in red, the word in ink (five red words „Endgültig löschen“ led the Papierkorb, and the same press all in ink read as the same weight as „Wiederherstellen“); the confirm's press is the red one, where the act happens and what cannot be undone is said. An open point's marker keeps its hue: in Offene Punkte every marker means „open“, and it is the same pin, in the same author's hue, as on the page.

**Type and words**

- **A level outranks what it holds:** a section heading of a list is 13px in ink, a group inside it (a mail thread) 12px muted, and a group ends 24px before the next row.

- **A label is muted, its value ink.** The brief's „Worum es hier geht“ and „Wo es hakt“ are 12px muted; what they hold is ink, since that is what is read.

- **A missing press says why.** Where a row's action is not offered (a folder the reader may only read in the Papierkorb), a muted line in its place says so (`restoreBlocked`); a hole where the press was is a question nobody answers.

- **A label names what it heads:** the root's files are „Dateien“; „Zuletzt hochgeladen“ promised a subset.

- **Say a thing once per view.** The preview's header carries no type chip and no format box: the rail's reading says what the document is, the facts line under the name says „PDF“, and the name stands on the rail's 16px edge (held: „said once per view“). The never-used empty state does not repeat the subtitle's „warten hier“. A thumbnail that cannot be drawn is its 16px glyph alone; the tile's name says what the file is.
- **Copy names one cause.** „Wartet auf Ihre Ablage, weil der Absender in diesem Projekt nicht ablegen darf“, not „nicht freigegeben“ (Freigabe's word, CONTEXT.md) under „Domain bestätigt“; an expired part is „ohne Entscheidung abgelaufen“, so that it can still be restored reads as no contradiction.

## Overlays: pick by what the content IS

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
| Docked panel (`DockedSplit`) | A panel beside the real page, not an overlay: it is beside the page, never behind anything, and it never draws a copy of what the page shows (how). | the file peek beside the chat |

**An editor form is a `Dialog`, never a `Sheet`.** An edit is a question, and a
question wants the page behind it to stop mattering. A `Sheet` full of fields
with a Save footer is a form pretending to be a detail view, and it gets the
one behaviour a form must not have: Escape and a scrim click discard the edit
with nothing asked.

## Motion vocabulary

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

### Never

Numbers counting up. Shaking an error. Morphing a skeleton. Fading a focus ring.
Animating a citation, a legal basis, a § reference or a knowledge gap on its own.
More than one ambient loop on screen. `ease-linear`. `transition-all`.

## Domain-specific treatments

- **Knowledge gaps ("Lücke")** — missing knowledge is rendered honestly as a first-class source entry in the gray `--source-auto` family (gap icon + label + remediation hint), never hidden.
- **Deep-research progress** — legible over noisy: a calm task checklist as the primary signal; thinking/tools/files are secondary tabs. Progress should feel like watching a competent analyst work, not a log stream.

## Do-not

- No gradients.
- No emojis anywhere in UI. Icons are lucide-react only.

- No nested cards (card-inside-card). Flatten with borders/dividers/spacing.
- Avoid side stripes: a coloured or ruled bar down the left (inline-start) edge of a card, callout, quote, toast, peek, row or chip, for status or for emphasis, is discouraged. And no status tint across a whole card. Status is a 10px rounded swatch on the title line, or an icon and a word — see **Emphasis without a stripe**.
- No purple/generic-AI aesthetic. **Provenance signals are the only chroma** — no blue active states (actions and focus are ink app-wide), and a source color is never used outside its meaning or without its icon + label. No general accent token: one existed briefly and was withdrawn (see §"Accent pop" above). A control that wants to stand out wants contrast, not chroma.
