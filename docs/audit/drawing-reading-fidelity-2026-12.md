# How well drawings and scans are read, 2026-12

Measured on 2026-12-09, the day prod moved document reading to the file service
(`apps/files`), with [`task be:eval:drawing-reading`](../contributing/testing-and-verification.md#the-drawing-reading-eval).

## Verdict

Fidelity is lost, in two places, and the model is the smaller of them.

1. **The gate.** 17 of 52 dev pages that hold picture-only content are never
   looked at. The reader counts no pictures on pages whose photos it renders. The rule settles sparse vector
   plans as text, and Look stops just under its 0.8 threshold. Those pages keep
   their text layer and lose everything else, including Look's kind, view and storey.
2. **The model.** On the same pages, `openai/gpt-6-luna` (prod's Describe and
   Transcribe model) finds 62–65 % of the picture facts that
   `openai/gpt-6.1-terra` (the Python pipeline's vision model) finds at
   81–83 %. The gap is in sections, elevations and details, site plans, and the one
   photographed table. On raster plans and photos the two are within a few points.

Transcription of a low-resolution photo **invents text** with both models:
an address block, invoice numbers and line totals that the page does not show.

## After the gate fixes, replayed

Fixes 1, 2, 4, 5 and 6 below are built; Describe stays on luna. The numbers are
the eval's `--replay` on the same 56 pages, measured before the change reached
dev: this checkout's gate on each page, Look asked afresh on the 13 pages it now
sends to Look, and a fresh luna read of the 13 pages whose reading changed. One
run per model. Read on dev after #2409, the same pages give 56 %, the same four
gate misses and the same Look scores ([Measured on dev after #2409](#measured-on-dev-after-2409)).

| page kind | pages with picture facts | gate misses | picture facts | luna, as prod reads → after | terra on Describe, after | Look kind → after | view → after | storey → after |
|---|---|---|---|---|---|---|---|---|
| vector floor plans | 11 | 6 → 0 | 19 | 21 % → 37 % | 26 % | 5/11 → 11/11 | 4/11 → 10/11 | 0/11 → 10/11 |
| vector sections, elevations, details | 13 | 1 → 0 | 32 | 53 % → 56 % | 72 % | 13/13 → 13/13 | 12/13 → 12/13 | – |
| vector site and figure-ground plans | 5 | 1 → 0 | 10 | 30 % → 40 % | 60 % | 5/5 → 5/5 | 5/5 → 5/5 | – |
| scanned or raster plans, no text layer | 7 | 1 → 0 | 32 | 66 % → 84 % | 94 % | 6/7 → 7/7 | 6/7 → 7/7 | 1/2 → 2/2 |
| photographs | 6 | 0 → 0 | 13 | 77 % → 77 % | 85 % | 6/6 → 6/6 | – | – |
| text pages with a drawing or pictures | 7 | 6 → 2 | 12 | 8 % → 50 % | 58 % | 1/1 → 0/1 | – | – |
| tables and schedules | 1 | 0 → 0 | 8 | 38 % → 25 % | 25 % | 2/2 → 2/2 | – | – |
| forms | 2 | 2 → 2 | 3 | 0 % → 0 % | 0 % | 2/2 → 2/2 | – | – |
| **all** | **52** | **17 → 4** | **129** | **46 % → 57 %** | **65 %** | **43/50 → 49/50** | **27/36 → 34/36** | **1/13 → 12/13** |

*Terra on Describe*: terra describes the pages the new gate describes;
transcription stays with luna.

What the gate now reads:

- **The reader counts the pictures it renders.** It measured a picture as one
  of its pixels: hayro's image transform maps pixels, and the reader mapped the
  unit square. A picture cropped a point inside its frame, or one whose corner
  lies off the page, then showed nothing and did not count. `bb17c13b` p2–p8 and `76deb675` p1 now go to
  Look; `76deb675` p1 gives 6 of its 7 picture facts.
- **A sparse plan whose text names a drawing goes to Look.** All six floor plans
  that were settled as `table` or `text` are now described as drawings with view
  and storey; on dev this lifts 9 of the 5,508 pages settled by rule (8 drawings,
  1 competition brief).
- **Look describes every page it calls a drawing or a photo**, and still every
  other page from 0.8. This adds `c2c52b04` p1, `603e1414` p1 and the three
  photo boards of `bb17c13b` (0.69). On the 95 pages Look judged on dev, it adds
  2 describe calls.
- **Storey**: 12 of 13 floor plans, from a *Geschoss* field, a plan title or a
  storey title (*Tiefparterre*, *Hochparterre*, *Obergeschoss*).
- **A picture under 1,000 px is described, not transcribed.** `e3053193` loses
  one fact (3/8 → 2/8), and the description still misreads the figures it lists:
  three quantities, a total of 260,60 for 420,60. The floor stops a transcript of
  invented lines; it does not stop Describe reading figures off a picture too
  coarse for them.

Still missed: `1a6bb06e` p2 and `bb17c13b` p2 (Look 0.80 and 0.78, no kind
over 0.6) and the two forms of `26db8caf`.

### Which Look rule

The same replay, Look's rule varied (fixes 1, 2, 5 and 6 in every row). *Dev*
counts the describe calls the rule adds on the pages Look judged on dev before
this change.

| rule | gate misses | luna, after | pages read beyond the stored | added describe calls on dev |
|---|---|---|---|---|
| from 0.8 | 9 | 53 % | 8 | 0 |
| from 0.7 | 5 | 55 % | 12 | 3 |
| **from 0.8, and every drawing or photo** | **4** | **57 %** | **13** | **2** |
| from 0.7, and every drawing or photo | 2 | 58 % | 15 | 3 |

The third gives the most recall per added call, and adds none on a page Look
does not take for a picture.

### Cost

| | per read page | per document |
|---|---|---|
| Look (`liquid/d1.3-ultra`) | USD 0.00006 | |
| luna, as prod reads | USD 0.0007 | USD 0.0009 |
| terra on Describe | USD 0.0073 | USD 0.0086 |

*Per document*: the reads of the labelled pages of 41 documents, divided by 41.
Terra finds 8 points more picture facts for ten times luna's cost.

## Measured on dev after #2407

Dev has run the fixes (#2407, `4bdd9e7d78`) since 20:06 on 2026-12-09. At 20:07–20:08
the 41 labelled documents were read again with `document-reingest`. Every one
settled `completed` on a new round. The eval then fetched the stored reads
(`--fetch --replay`).

**Reading a document again does not reach a page read before.** All 56 labelled
pages kept their stored read (`files.page.read`) byte for byte. A read of the
same file takes each page's stored read
(`apps/files/service/src/read/attempt/reading.rs`, `pages_read`).
`Understander::pages_told` (`read/understanding/mod.rs`) asks Look
and Describe only for a page with no stored answer, and clears nothing but
`not_read`. A page that the rule settled, or that Look judged under the
threshold, keeps that answer. The new gate therefore reads only a file read for
the first time. Measured after the reingest, the stored reads give the before
numbers: 46 % of picture facts, 17 gate misses, and Look kind 43/50, view 27/36,
storey 1/13.

| page kind | pages with picture facts | gate misses, measured → replayed | luna, measured on dev after the reingest | luna, replayed in #2407 | luna, replayed again |
|---|---|---|---|---|---|
| vector floor plans | 11 | 6 → 0 | 21 % | 37 % | 37 % |
| vector sections, elevations, details | 13 | 1 → 0 | 53 % | 56 % | 56 % |
| vector site and figure-ground plans | 5 | 1 → 0 | 30 % | 40 % | 40 % |
| scanned or raster plans, no text layer | 7 | 1 → 0 | 66 % | 84 % | 84 % |
| photographs | 6 | 0 → 0 | 77 % | 77 % | 77 % |
| text pages with a drawing or pictures | 7 | 6 → 2 | 8 % | 50 % | 67 % |
| tables and schedules | 1 | 0 → 0 | 38 % | 25 % | 25 % |
| forms | 2 | 2 → 2 | 0 % | 0 % | 0 % |
| **all** | **52** | **17 → 4** | **46 %** | **57 %** | **59 %** |

*Replayed again*: the same `--replay` on the stored reads after the reingest,
with fresh Look and luna reads, one run. It gives the same Look scores (kind
49/50, view 34/36, storey 12/13) and misses the same four pages: `1a6bb06e` p2,
`bb17c13b` p2 and the two forms of `26db8caf`. Luna's fresh reads of the text
pages find 8 of 12 facts, against 6 of 12 in the first replay. Terra on Describe: 66 %.

#2409 closed this: a read again asks each step whose stored answer an older
version gave. The measured after is in [Measured on dev after #2409](#measured-on-dev-after-2409).

### The golden run (AT, dev)

| | run | release | passed | medianSeconds | medianCostUsd |
|---|---|---|---|---|---|
| before | `fffd6f38-89a1-4df2-9e37-d01b1b64db2b` | 758 | 28/28 | 11.9 | 0.0243 |
| after | `48086bd8-2860-44f7-bec8-580c08afdf09` | 758 | 28/28 | 9.7 | 0.0202 |

No case changed its verdict. The same nine checks that do not decide failed in
both runs: the expected wording in `at-a4`, `at-a7`, `at-b04`, `at-b07` (with its
citation), `at-b12`, `at-b15`, `at-b16` and `at-b19`. The cases read the released
base corpus, not the labelled documents. The run shows that the deploy left the
answers whole; it does not measure the gate.

Model spend: eval USD 0.65, golden run USD 0.56.

## Measured on dev after #2409

Dev has run #2409 (`f8f9049c92`) since 21:47 on 2026-12-09. Each page answer
now carries the version of each step (`versions`: look, transcript,
depiction). A read again asks every step whose stored answer an older version
gave, and embeds only the passages that changed. At 21:49 the 41 labelled
documents were read again with `document-reingest`. All settled `completed` by
21:49:50, and all 56 labelled pages hold `versions.look = 1` in
`files.page.read`. The eval then fetched the stored reads (`--fetch --replay`,
one run).

| page kind | pages with picture facts | gate misses, before → after | luna, measured before | luna, measured after | luna, replayed in #2407 |
|---|---|---|---|---|---|
| vector floor plans | 11 | 6 → 0 | 21 % | 37 % | 37 % |
| vector sections, elevations, details | 13 | 1 → 0 | 53 % | 50 % | 56 % |
| vector site and figure-ground plans | 5 | 1 → 0 | 30 % | 40 % | 40 % |
| scanned or raster plans, no text layer | 7 | 1 → 0 | 66 % | 81 % | 84 % |
| photographs | 6 | 0 → 0 | 77 % | 85 % | 77 % |
| text pages with a drawing or pictures | 7 | 6 → 2 | 8 % | 50 % | 50 % |
| tables and schedules | 1 | 0 → 0 | 38 % | 25 % | 25 % |
| forms | 2 | 2 → 2 | 0 % | 0 % | 0 % |
| **all** | **52** | **17 → 4** | **46 %** | **56 %** | **57 %** |

*Measured before*: the stored reads after the #2407 reingest. *Measured after*:
the stored reads after this one, 72 of 129 picture facts.

Look against the labels moves as replayed: kind 43/50 → 49/50, view 27/36 →
34/36, storey 1/13 → 12/13. The four pages still unread are the replay's:
`1a6bb06e` p2 (Look 0.72) and `bb17c13b` p2 (0.75), both under 0.8 with no
kind, and the two forms of `26db8caf`. Replayed on the new stored reads, this
checkout's gate changes no page: dev reads as the replay predicted.

Where the measured after differs from the replay, the model or the judge
differs, not the gate:

- `76deb675` p1, read for the first time, gives 5 of its 7 picture facts. The
  replay's fresh read gave 6. Raster plans: 81 % against 84 %.
- Of the sections and photographs, only `c2c52b04` p1 was described again. The
  ledger (`llm_usage_events`, `agent_group = describe`) holds no describe call
  for the other pages, so their descriptions are the ones measured before.
  `c2c52b04` p1 adds one fact (the arched entrance). The judge scores the
  unchanged section pages two facts lower than before (15 against 17), and
  the photographs one higher (11/13 against 10/13).

The reingest asked Look 59 times and Describe 14 times on 11 documents: the
pages the new gate sends to Describe, and `e3053193`, whose small photo is now
described instead of transcribed. It embedded 11 documents' changed passages.
Each document also gets one `understand` call. In all, USD 0.026.

**The files pods.** During the reingest (`kubectl top` every 5 s, 21:48:51–21:50:39)
the busier pod peaked at a 194 MiB working set, the other at 8 MiB, against a
2 GiB limit. After the eval and the golden run they held 244 MiB and 165 MiB.
No restart, no `OOMKilled`.

### The golden run after #2409 (AT, dev)

| | run | release | passed | medianSeconds | medianCostUsd |
|---|---|---|---|---|---|
| after #2409 | `b24cd77b-b093-4426-baa2-cd463ad68fb9` | 758 | 28/28 | 12.25 | 0.0229 |

No case changed its verdict against the two runs above. Seven of their nine
failing checks that do not decide failed again: the expected wording in
`at-a4`, `at-a7`, `at-b04`, `at-b07` (with its citation), `at-b12` and
`at-b16`. `at-b15` and `at-b19` found theirs. No check failed that passed
before. The slowest case, `at-a6`, took 80.8 s in 6 rounds (trace
`06318a8e152257108cf819893deefc8e`) and passed.

Model spend: eval USD 0.67, golden run USD 0.64, reingest USD 0.026.

## Picture facts found, per page kind

A picture fact is one only the page image shows: drawn content, or lettering
in a raster without a text layer. Two runs of each fresh model; ranges are run 1
and run 2. *Same gate* counts the model only where prod read the page.

| page kind | pages | gate misses | picture facts | luna, as prod reads | luna, same gate | terra, same gate | luna, every page read | terra, every page read |
|---|---|---|---|---|---|---|---|---|
| vector floor plans | 11 | 6 | 19 | 21 % | 21 % | 21–26 % | 32 % | 32 % |
| vector sections, elevations, details | 13 | 1 | 32 | 53 % | 50–53 % | 75 % | 53–59 % | 78 % |
| vector site and figure-ground plans | 5 | 1 | 10 | 30 % | 20–40 % | 50–60 % | 30–50 % | 60–70 % |
| scanned or raster plans, no text layer | 7 | 1 | 32 | 66 % | 66–72 % | 69–75 % | 88–91 % | 88–94 % |
| photographs | 6 | 0 | 13 | 77 % | 77–85 % | 85 % | 77–85 % | 85 % |
| text pages with a drawing or pictures | 7 | 6 | 12 | 8 % | 8 % | 8 % | 58–75 % | 58–75 % |
| tables and schedules | 2 | 0 | 8 | 38 % | 25 % | 75–100 % | 25 % | 75–100 % |
| forms | 2 | 2 | 3 | 0 % | 0 % | 0 % | 33 % | 0–33 % |
| text pages (controls) | 3 | 0 | 0 | – | – | – | – | – |
| **all** | **56** | **17** | **129** | **46 %** | **45–47 %** | **58–60 %** | **60–61 %** | **71–74 %** |

On the 93 picture facts of the pages prod read: luna stored 63 %, luna asked
again 62–65 %, terra 81–83 %. The rerun of luna through the eval's own rendering
(pdfium, not the service's hayro) lands on the stored number. The gap is the
model's, not the picture's.

Text-layer facts are found through the text layer on every page (100 %).

## Pages the gate does not read

| cause | pages | what is lost |
|---|---|---|
| The reader counts 0 pictures; the rule `pictures == 0 && segments < 1500` settles the page as text | `bb17c13b` p2, p3, p5, p7, p8 (a DINA3 competition board: 1–6 photos each, placed on the page inside its bounds); `76deb675` p1 (a raster *Grundriss 3. Obergeschoss 1:200*, one image overhanging the page edges, no text layer) | `76deb675` p1 is unsearchable: 0 characters stored. Asked, both models give 6 of its 7 picture facts (title, scale, Galerie, Wohnen, 1P./2P. rooms; terra also level +13.85) |
| Sparse vector plans under 1,500 segments, settled by rule as text or table | `1ff98258`, `7186991c`, `126e513a`, `193d58d9`, `522d9fe1`, `5a9b713e` (ground floor plans, electrical plan, opening plan); `1a6bb06e` p2 (a schematic section on a text page) | Kind stored as `table` or `text`, no view, no storey, no drawing passage |
| Look below `NEEDS_LOOKING_FROM` 0.8 | `c2c52b04` p1 (*Ansicht West*, 0.79), `603e1414` p1 (Schwarzplan, 0.75, 0 characters stored), `26db8caf` p2 (signature panels, 0.40) | `603e1414` is unsearchable |

`26db8caf` p1 (a form whose consent box is crossed) is settled by rule as well: the cross is drawn, not text.

## What the reading loses on pages it does read

Terra says, and luna does not:

- `fde360e2` p1: only part of the footprint is a basement.
- `478d30a9` p1: the sports hall with a basketball hoop on top, and the external stair.
- `023bc0f8` p1: the external stair down to the lower ground.
- `8d63fc1e` p1: the central hall with seating steps.
- `950009dc` p1: the timber structure standing inside the castle ruin.
- `bb17c13b` p6: the class storeys stacked above the Aula and library.
- `c339948a` p1: the spiral ramp roof.
- `a6847880` p1: the dashed site outline.
- `817266bc` p1: the yellow marking on the roof.
- `7db11937` p1: the round window.
- `e3053193` p1: the invoice's line prices.

Neither model says:

- Layout: which rooms lie side by side, what lies around a courtyard, which room is largest.
- Counts of drawn symbols, e.g. the 14 sockets of `126e513a`, even when the page is described.
- Storey counts in sections.
- The faint timestamp on the photo `5edfbcb7`.

The Describe prompt asks for three to six sentences and at most eight
quantities per region, so none of this is asked for.

## Transcription invents text on a small photo

`e3053193` is a 300 × 400 px photo of a stained invoice. Its totals read
120,00 / 360,00 / 18,00 / 54,00 / 2,20 / 6,60, net 376,36, total 420,60 €.

- The stored luna transcript has 130,00 / 390,00 / 10,00 / 30,00 / 2,00 / 6,00 and a total of 420,00.
- A second luna run wrote a different hotel address and invoice number.
- Terra read all but the Ortstaxe line right in one run and all eight figures in the other. Both times it also wrote a recipient block that does not exist: *Max Mustermann* or *Ihre Musterfirma*, *Musterstraße 123*.

The prompt's `[unleserlich]` rule does not hold at this resolution.

## Look against the labels

- **Kind** is right on every page Look judged. All seven wrong kinds are rule settlements, e.g. a floor plan stored as `table`.
- **View** is missing on `b231ea72` (a floor plan) and `1381a49d` p8 (a detail).
- **Storey** is set on 1 of 13 floor plans:
  - `fde360e2` *1. Untergeschoss* gets none.
  - The three `b6626f46` plans (Tiefparterre, Hochparterre, Obergeschoss) get none.
  - `storey_named` needs *Grundriss* and the storey on one text line. The model needs 0.8.

## Fixes, in order of value

Built: 1, 2, 4 (as *every drawing or photo*), 5 and 6, measured in
[After the gate fixes, replayed](#after-the-gate-fixes-replayed). Open: 3.

1. **Reader: count a placed image that the render shows.** In `draw_image`
   (`apps/files/reader/src/pdf.rs`) a picture counts only if its bounds,
   clipped to the current clip's bounding box, are non-empty. On the pages above that
   test drops every image. Pin `bb17c13b` p2 and `76deb675` p1 as reader
   fixtures that must count at least one picture, then fix the clip (most likely
   a clip box and image bounds in different spaces).
2. **Gate: send sparse drawings to Look.** A page whose own text names a
   drawing (a title block the rule already finds, *Maßstab*/*M 1:*, *Grundriss*,
   *Schnitt*, *Ansicht*) should not be settled by rule below 1,500 segments.
3. **Describe on terra.** +18 points of picture-fact recall on the same pages.
   Cost per described page in these runs:
   - terra: USD 0.002–0.007
   - luna: USD 0.0002–0.0007

   With at most 20 described pages a document, terra costs at most about USD 0.15 a document.
4. **Look threshold.** Lower `NEEDS_LOOKING_FROM` to 0.7, or describe whenever
   Look names a view; rerun this eval to see what it adds.
5. **Transcription floor.** Do not transcribe a picture whose long side is under
   about 1,000 px; store it as described instead, so no invoice figures are invented.
6. **Storey.** Read it from the title block's *Geschoss* field and from the
   sheet title, not only from a *Grundriss* line.

## Limits

- Dev holds few real drawings. Several plans are simple test documents (the *Lindengasse 12* set). Pages with personal or secret content were left out.
- `134b2ac2-20d1-4816-8c8f-1914a7555199` is not in the dev files database.
- One judge, `anthropic/claude-sonnet-5.5`, settles 66 of 198 facts: the ones string match cannot decide. Two runs per model.
- The Python pipeline's own gate no longer runs, so its *every page read* column is the comparison, not a measurement of Python.
- Model spend for building and running the eval: USD 1.23. The replay and its variants: USD 0.66.
- [After the gate fixes, replayed](#after-the-gate-fixes-replayed) is a replay: pdfium counts the pictures and linework, Python mirrors the rule, and the read of an unchanged page is the stored one. The read on dev is [Measured on dev after #2409](#measured-on-dev-after-2409), one run of the eval; it lands one point under the replay.
