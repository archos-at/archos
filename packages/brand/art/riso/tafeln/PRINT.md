# Piloti — Tafeln

Request (2026-09-26): a small series of procedural riso prints for the Piloti website.
Piloti is an AI knowledge platform for architecture and planning offices in Vienna. The
name comes from the columns that lift a modernist building off the ground. The prints
should be calm, precise and a little witty, drawn with an architect's sensibility, and
carry no text. They became the site's main visual language, so the series grew from four
plates to eight, with extra formats for plate I.

## Series principle

- **Accent.** Kelly Green is the only lime accent, and it always means growth or
  something alive: the roof garden, the lawn that runs on under the house. Bright Red is
  reserved and spent at most once per plate, on a meaning (a correction, a surveyor's
  ribbon).

## Plates

### I. Drei Stützen (three pilotis)

- **Our own building, on purpose.** The first version carried a curved rooftop screen,
  which is the signature of Le Corbusier's Villa Savoye. His work is in copyright in
  the EU until 2035, so the screen was replaced by a plain rectilinear roof pavilion.
  Nothing here quotes a particular house: a long 16 × 9 bar on three columns (Savoye
  stands on a regular grid of many), our own window rhythm and roof. The pilotis, the

## Inspected

`verify.mjs --times 0,…,18` (all 19 jobs, plates I–VIII) passes in Chromium and Firefox,
before and after the engine moved to `lib/` (now `node art/riso/verify.mjs --work tafeln`). The engines are not
pixel-identical to each other, as expected; exports use Firefox. `still.mjs` repeats
every job.
