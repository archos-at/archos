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
- Model spend for building and running the eval: USD 1.23.
