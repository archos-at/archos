# Brand basis: what the brand says, and which source wins

The design system 3.0 handover (`tokens.json`, the component sheets) says how the brand
looks. The Markenbasis (the brand book, October 2026) says what the brand stands for and
how it speaks. Neither holds everything, and on a few points they disagree. This page
records the parts of the Markenbasis that no token or component carries, the values this
package had to derive because neither source gives them, and the precedence rule that
settles each conflict.

## Precedence

When two sources disagree, the first matching rule decides. The owner may revise it.

| Rule | Topic | Wins | Why |
|---|---|---|---|
| P1 | Visual values: colours, logo weight, nav weight, radii, spacing | Design system 3.0 | It is the later, binding hand-off („verbindliche Grundlage“) and the only source with exact values. |
| P2 | Positioning, values, tone, claims | Markenbasis | It is the brand's own statement. Where its examples break its own language rules, the rules win: no „KI-Workspace“, no „nimmt alles ab“. The audience is written „Architektur- und Planungsbüros“. |
| P3 | Third-party products | Neither may be shown | No third-party product imagery (the Moodboard's Harvey screenshot) and no competitor named on an ARCHOS surface, except in words on the website's comparison page (owner, 25 December 2026): every claim links the vendor's own page, a gap never reads as a failure. Harvey and Legora are a model for the business, never material. |
| P4 | Gaps | Encoded here | Markenbasis rules the design system lacks (below) live in this package and, where a machine can hold them, in `ci/checks/check_brand_rules.mjs`. |
| P5 | Austria | Facts stay, framing goes | „Hosting in Wien“ and the office address are facts. The brand itself is international: no Austria-centred marketing. |

## Tonality

Fixed terms: ARCHOS is a *Workspace* or a *Plattform*, never a tool or a copilot, never a
„KI-Workspace“. Use „KI“ sparingly, only where it explains something. German is the
default; avoid English marketing words where a clear German one exists. Gender with a
colon (Planer:innen). Recurring words: Planung, Planungsbüro, Planer:innen, Projekt,
Workspace, Pläne, Modelle, Unterlagen, Wissen, suchen, vergleichen, prüfen, automatisieren.

## Belegpflicht: every claim has a source

- A number, a percentage or a comparison in copy names its source next to it or in a
  footnote, and the source is public or ours (pilot data).

- No certificate, partner or customer that does not exist (design system, Datensicherheit).
- Until pilot numbers exist, the copy says what ARCHOS does, not how much it saves.

Machines cannot judge a source. Review holds this rule; `RETRACTED_CLAIMS` in
`ci/checks/check_brand_rules.mjs` holds the claims already retracted, on the website's copy.

## Logo: clear space and minimum size

- **Clear space: X on every side.** Nothing (text, image edge, button) comes closer. In the
  header (22px wordmark, X = 15px, 64px bar) the vertical space is 21px above and below; in
  the footer sets it at 28px (X = 19px). Check a new placement against it.
- **Minimum size: 16px font size on screen** (X = 11px, the word about 64px wide) and **20mm
  wide in print**. Below that the semibold counters close up. The app icon (`mark.svg`)
  stands in where the word would be smaller (below).

## App icon

**Derived, pending designer sign-off.** The design system defines the logo as the wordmark
alone, „ohne Bildmarke“, and hands over no icon; a browser tab, a home screen and an agent's
connector list still need a square. So the icon is typographic, taken from the wordmark itself:

- **The letter**: the wordmark's first letter, the product name's initial („A“), in Switzer
  Semibold, outlined to paths (no font at runtime). It follows `identity.json`: a rename
  redraws it (`node packages/brand/build-brand-assets.mjs`, whose `--check` fails until then).
- **Colour**: ink `#0f0e0d` on the warm white `#fafaf9`. Inverted (warm white on ink) for a
  dark colour scheme (the SVG favicon switches by `prefers-color-scheme`) and for the maskable
  launcher icon. No hue, no gradient, no outline.
- **Clear space**: on a launcher icon (home screen, manifest, Apple touch icon, 180 px and up)
  the letter's cap height is X = one third of the tile, so X stays free on every side, as for
  the wordmark; the maskable icon's letter sits well inside the 80 % safe circle. At tab size
  (16 to 48 px: `favicon.svg`, `favicon.ico`, the workspace's `icon.svg`) a third would be a
  five-pixel smudge, so there the letter is 10/16 of the tile (10 px tall at 16 px) and the
  tile's edge is its clear space.
- **Shape**: a square with a corner of 20/96 where the platform does not cut its own; full
  bleed for iOS and maskable icons.
- **Never beside the wordmark.** The icon replaces the word where the word would fall below its
  minimum size (the app's collapsed icon rail, a PDF cover's foot); it is never set next to it.

The share card (`apps/website/public/media/share-card.png`, 1200 × 630, every page's
`og:image`) is the stacked lockup on the warm white: the wordmark, the tagline below it at the
gap X, left-aligned with at least X of clear space, and the domain in ink-muted at the foot.
The same script draws it from `identity.json`, so it follows a rename too.
