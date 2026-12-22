# Riso art

Procedural risograph prints: the picture language of the retired public site
(replaced by `apps/website` in 2026-10), and still the source of
the product app's empty-state vignettes and of decks, social posts and printed
postcards.

| Path | Holds |
|---|---|

| `LICENSE-NOTICE.md` | The kit's MIT notice, which ships with the adapted engine |

## Commands

From `packages/brand`, with `bun install --frozen-lockfile` done in `apps/website`
(the scripts borrow its sharp, `kit.mjs` `loadSharp`; this folder has no install of its own):

```bash
node art/riso/setup.mjs                         # task art:setup
node art/riso/new.mjs karten --title "Karten"   # task art:new -- karten
node art/riso/export.mjs                        # task art:export (all works)
node art/riso/export.mjs --work vignetten --dest app
node art/riso/export.mjs --variant page         # only the on-page files (or: paper)
node art/riso/export.mjs --manifest             # rewrite apps/workspace/bff/art/art.json only
node art/riso/check.mjs                         # task art:check
node art/riso/verify.mjs --work tafeln          # task art:verify (minutes)
```

To look at a job, open `<work>/index.html?t=<job>` in Firefox. Views by query
string: `?only=<ink>` one plate in colour, `?sep=<ink>` the press separation,
`?paper=0` the inks alone on white (what the on-page file is made from),
`?debug=lines` where a plate implements it.

## Making a print

- Our own designs: generic architectural vocabulary in our own proportions,
  never a real building, a recognisable signature element, a logo or a
  copyrighted work. Plate I lost a Villa Savoye rooftop screen for this; Le
  Corbusier is in copyright in the EU until 2035.

**Keep a work exportable.**

- `draw(c, compose)` is pure: randomness only from `c.rng`, `c.sr` or
  `rngFor('<stable key>')`. The plate `name` seeds every stream, so freeze it
  once a proof is approved and never rename a shipped plate.

- Changing `lib/engine.js` or `lib/piloti.js` changes every plate of every
  work. Re-export all works and confirm `public/art/` comes back
  byte-identical, unless the change is meant to alter them.

## The kit

Firefox is the kit's primary engine and made every committed file. Chromium
antialiases differently, so a Chromium export does not reproduce them: fine
for a proof, not for a commit. To move the pin, edit `kit.json`, run setup,
re-export every work and read the diff.

## Export

- **Separations** (formats with `separations: true`) add one grayscale PNG per
  ink, `<stem>-sep-<n>-<ink>.png`, from the page's `?sep=<ink>` view: that
  ink's screened plate, black on white, no paper, no registration offset (the
  press brings its own). `<stem>-separations.json` names the drum, hex and
  order for the print shop. A riso press leaves about 5 mm unprinted at the
  edge, so the `a6` composition keeps the drawing inside it.

## Checks

`verify.mjs` runs the kit's `verify.mjs` on every job, in Chromium and
Firefox: repeated, reordered and cold seeks, and a fresh page drawn in
reverse, must all give identical pixels. Run it after changing a drawing,
`lib/` or the pin. It takes about two minutes for Tafeln and is not in CI.
