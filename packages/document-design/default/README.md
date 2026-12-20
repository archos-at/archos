# The brand default

The look of every Word, Excel, PowerPoint and PDF file you make for an office that has
no design system of its own. The slots are in `design.json`, each with its `usage`;
`build/` carries them into each format. These rules say how to use them. A template
or a look the person hands you in the conversation wins over all of them.

Architects judge a document by its look before they read it. A file that looks like a
template from 2005 (blue title bars, clip art, a colour per bar that means nothing,
centred text, bold everywhere) gets redone by hand, whatever its content. Make it look
like the office's own drawings: white paper, black ink, one grey, exact alignment,
generous white space.

## Colour

- **Ink on paper, one grey.** Running text in `text`, titles and key figures in `ink`,
  labels and secondary text in `muted`, captions and the footer in `faint`, all on
  `paper`. Fills are flat and corners square: no gradients, no shadows.
- **`band` is the only ground.** It sits behind a row of key figures or a table head,
  at most twice per page and never twice in a row.
- **`accent` means „look here“.** It marks a finding, a defect, a deviation or a missed
  deadline, and nothing else: always beside a word that says what it is, once per
  finding, on `paper` or on `accentSoft`. Never a heading, a title, a series or
  decoration.
- **A colour that carries a convention keeps it.** Where the reader already reads
  colour as meaning (existing, demolished and new work as plans draw them, energy
  classes, a zoning plan's uses, on track, at risk and late), take the convention's
  colours and name each in a legend or a label. `series` is for colour that only tells
  series apart. A light colour gets a `lineStrong` edge.
- **Lines only where they work.** `lineStrong` is the one rule under a table head,
  `line` the hairline between rows, `ink` the rule over a total. Text stands without a
  frame, titles without an underline, tables without vertical lines.

## Type

- **One face, set in `type.heading` and `type.body`.** Hierarchy comes from size and
  space, not from weight or colour: `type.print` for pages, `type.slide` for slides.
  One title per page or slide, then the sizes step down.
- **Weight stays quiet.** Headings in the heading weight; the heavier heading file
  only for a table's head and its total. No bold inside running text, no italic for
  emphasis, no capitals except an abbreviation.
- **`type.mono`** only for codes and identifiers: a plan number, a file name, a
  formula.
- **Left-aligned** text and titles. Numbers right-aligned with tabular figures, each
  with its unit, formatted for the office's locale (`manifest.json`).

## Composition

- **The finding first.** A page opens with its conclusion, then what the reader must
  decide or do, then the key figures, then the evidence. A heading states its point:
  „The cost estimate is 9 % over budget“, not „Costs“.
- **A slide says one thing,** and its title is that thing as a sentence. At most five
  bullets; cut words before you shrink type below `type.slide.body`.
- **One graphic per page.** A chart has one series in `series.0` unless it compares or
  its colour carries a convention; at most three series told apart by `color.series`,
  in its order, a fourth goes to „Other“ or a second chart. Bars start at zero, values are labelled directly, flat (2D) only, a
  pie for three parts at most.
- **A source line closes the page** in `faint`: where every number comes from.
- **The page** is `page.size` with `page.margin`; leave the margins empty but for the
  footer.

## Slides

The rules above are written for pages. A slide is seen from across a room, one
idea at a time, and may carry more:

- **Colour, with restraint.** `accent`, `accentSoft` and `series` may mark what
  the reader should see first on a slide (the figure that matters, a bar, a
  deadline, one card), not only a finding. Paper and ink still carry the deck:
  one colour idea per slide, never decoration.
- **Cards and diagram nodes.** On a slide, text may stand in a box: a card
  filled in `band` or outlined in `lineStrong`, a diagram node filled in `ink`
  with its text in `paper`, connectors between them. Square corners, no shadow;
  a filled and an outlined box tell two kinds apart.
- **One idea per slide,** its title a sentence with its full stop; a second
  clause may follow in `muted`. Whitespace carries the slide.
- **Every slide** carries the office's name small at the bottom left and its
  number at the bottom right.

## What stays out

- Pictures nobody supplied: icons, emoji, stock and generated images. A plan, a photo
  or a logo goes in when the person or a document supplied it.
- Decoration: numbered eyebrows, coloured words in a title, boxes around text, more
  than three series, a 3D chart.
- Any logo of ours. The file is the office's: its name only, set in `ink` in the body
  face, while `assets.logo` and `assets.letterhead` are empty. The marking that the
  agent made it goes into the file's metadata, never onto the page.
