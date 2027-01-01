# Design language

Understated, premium, precise: a workspace architects live in all day. Two references: Linear for how it behaves
(instant, keyboard first, one opinion per default), and the architect's own drawing set for how exact it is.

The app is a desk, the office's documents are sheets lying on it, and ink is the only thing that speaks. Chrome recedes,
sheets rise, one black action per area.

## Principles

1. **Three planes.** Paper for the page, desk beside and behind it, sheets for objects. Never a grey box on paper as a
   surface.
2. **A sheet has an edge and a shadow** (`bg-sheet shadow-sm`), always both, and never lies directly on another sheet.
3. **Rank by two channels.** Each heading level differs from the next by 1.2x size or a weight step, plus spacing. A level
   outranks what it holds; a label is muted, its value ink.
4. **The shape says what a press does.** One look never serves two of these:
   - *Press*: 36px (32px small), radius 4, the 12% edge, no shadow (`variant="secondary"`).
   - *Thumb*: white with a 1px shadow, only inside a desk track; the current choice. In the rail's switch the person's
     own side is ink and a project is white, so the two are told apart without reading.
   - *Lit row*: the sheet's white, flat, radius 4; the place the reader is at, one in the whole rail.
   - *Sheet*: radius 8, elevation 1; an object that opens.
   - *Chip*: 28px, radius full, the desk's fill and no edge; picked, the selected grey and a tick.
   - Bare words or a bare glyph only for navigation, disclosure, a menu row, or an icon whose row is the target.
5. **Lines for lists, space for sections.** One inset hairline between rows, 32px between sections, no box in a box and
   no card in a card.
6. **Actions appear where the hand is.** A row shows its action at rest only when rows differ in what they offer;
   otherwise on hover, focus and selection, and always on a coarse pointer (`ROW_REVEAL`).
7. **Colour is a verdict or a source, never decoration.** Ochre needs you, red failed or destroys, green is done. The
   sources are law blue, project green, office gold, model measurement teal and automatic grey. Always with its glyph and its word. Actions and
   focus are ink; there is no accent colour. A control that must stand out gets contrast.
8. **Dense by default, calm by alignment.** Row 40 for one line, 56 for a name and one meta line, one left edge, tabular
   numerals, one focal point per screen. Where room runs out, a place keeps its word
   and gives up its glyph.
9. **One ink press per area** (list column, reader, rail, dialog, page header). An empty state's action or a batch bar
   replaces the area's primary while it shows; it never joins it.
10. **Quiet is the normal case.** Nothing waiting says nothing. A neutral request to the reader is `AsksYouChip`, not a
    colour. In a row, a destructive press is tonal with a red glyph; only the confirm's press is red.
11. **Precision is the authority.** Each claim resolves to a passage a person can open. Identifiers are monospace. A
    knowledge gap („Lücke“) is shown as a source entry of its own, never hidden.
12. **Every state is designed:** loading, empty, error, partial, success. A missing press says why in its place.
13. **Question every explanation.** When copy makes up for an unclear control, change the control. Say a thing once per
    view, and name one cause.

## Overlays: pick by what the content is

| Use | When the content is |
|---|---|
| `Dialog` | One question with an answer (confirm, rename, any editor form), or one artifact looked at with full attention |
| `Sheet` (side) | The detail of the row just selected; the list stays put behind it. Never a form: Escape would discard the edit unasked |
| `PageSheet` | A whole place, reached from the org navigation, with its own route |
| `Popover` | A transient choice attached to the control that opened it. Never a panel with a header and its own scroll |
| `ToolHelp` | How a tool in hand is used. A new tool gets its gestures here, never a hint of its own |
| `HoverPeekPanel` | A glance at what a reference in running text stands for |
| `Collapsible` | More of this row, in place |
| `DockedSplit` | A panel read against the page, which it never redraws |
| `PageSheet` as a `window` | A flow of several steps a person may leave and take up again, with the page it belongs to around it: the project setup |
| No overlay | A flow of several steps that owns its section |

## Motion

Movement says where something came from, that a press landed, or that a change took. Everything is a tween of 120–240 ms,
and droppable under `prefers-reduced-motion` without losing information.

What opens in place grows out of its trigger and folds back into it (`Collapsible`). A list that shows more glides to
its new height (`useHeightGlide`). What takes a view's place fades in where it stands (`animate-arrive`, `useSwapFade`,
`arrives`). The rail folds as one movement: its edge and the page beside it travel together, its icons stand still, and
its words fade (`useSidebarFold`, `glideFrom`). The switch between the two sides takes the page with it (`PageSwipe`):
the old one stands until the new one is there, then both move the way the switch points. Nothing a press brings lands in
one frame, and nothing it takes away leaves in one: a message comes and goes in an `Arrival`, a row or a chip in
`PresentRows` or `PresentChips`, a window in `WhileOpen`.
Rows that change places stand in `MovingRows`; a table that is sorted anew names its `order` on `TableBody`.
Words that change by themselves change in place, right of what stays, so they push nothing. The one thing that crosses
the page is what a person wrote and finds again elsewhere (`useFlightFrom`).

A spring is earned only when its path says what its end does not: it continues a gesture of the last 400 ms, it shows
where something came from, or it snaps back because the move failed. At most 1–2 pixels of visible overshoot; no
`springSnap` over 24px of travel, no `springDrawer` over 145px. Never a spring on colour, on legal, evidence, source or
error content, or on anything seen more than five times on a screen.

Never: numbers counting up, shaking an error, morphing a skeleton, fading a focus ring, animating a citation, more than
one ambient loop on screen, `ease-linear`, `transition-all`.

## Never

Gradients. Emojis (icons are lucide-react). A coloured bar down the edge of a card, quote, toast or row. A status tint
across a whole card. A purple, generic-AI look. Copying Figma: take its spirit for a tool, not its look.
