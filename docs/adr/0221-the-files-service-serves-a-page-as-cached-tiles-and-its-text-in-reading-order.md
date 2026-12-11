---
status: proposed
date: 2026-12-11
decision-makers: product owner (Matthias)
consulted: Grid engineering; two independent reviews, 2026-12-11
informed: everyone working on the files service, the document view or the agent door
---

# The files service serves a page as cached tiles, and its text in reading order with word boxes

## Context and Problem Statement

[ADR-0219](0219-the-document-view-renders-in-the-persons-own-assistant-as-an-mcp-app.md)
shows the document view in the person's own assistant. pdf.js cannot draw
there: the spec's CSP allows no blob worker and no `wasm-unsafe-eval`
(ext-apps#566, #605), and VS Code starts no blob worker (vscode#331633). So the
frame draws pictures that the files service renders, and lays a text layer over
them. [ADR-0220](0220-an-annotation-can-anchor-to-text-as-a-quote-with-its-line-boxes.md)
anchors an Anmerkung to text, and needs the same text, with boxes, on the
server. This record decides how the files service serves both.

What the files service does today (develop 754f35bbf6):

- **One picture per call, kept nowhere.** `/v1/files/{id}/pages/{n}/picture`
  draws a page, or a part of it in page shares, at 16 to 4,000 px on the long
  side (`LONGEST_SIDE`), as a JPEG at quality 85 (`PICTURE_QUALITY`,
  `service/src/read/picture.rs:16-21`). Only the thumbnail is kept, in the object
  store beside the file (`{key}.thumb.jpg`), and `storage/erase.rs:15-23`
  deletes it with the file.
- **Each picture interprets the page several times.** The service keeps up to
  four parsed files open while they are used within 30 s (`Opened`,
  `OPEN_AT_MOST`, `KEPT_OPEN`, `picture.rs:82-110`). Each picture still parses
  the file again (`parsed_again`, `reader/src/lib.rs:266-269`), interprets the
  page once to measure its footprint (`picture.rs:207`), and interprets it again
  for each band it draws, up to 64 bands (`render.rs:94-113`,
  `footprint.rs:30`, `:127-142`). A part costs as much interpretation as the
  whole page.
- **A drawing holds its claim to the end.** It claims its measured bytes from
  the pod's `Room` and runs on a blocking thread, one at a time per CPU
  (`memory/src/room.rs:59-68`, `serve.rs:88-89`). A drawing whose caller has
  gone runs on and keeps its claim.
- **Prod has two interactive pods**, each 2 CPU and 2 GiB
  (`deploy/pulumi/src/app/files.ts:31-51`, `config/files.ts:8`).
- **No render time alone has been measured.** The agent's `look` round trip,
  which includes a hayro picture and a model call, took 3.5 to 4.9 s on dev
  ([frame-and-ask, Asking](../design/document-workspace/frame-and-ask.md#asking)).
- **`/words` is not a text layer.** It cuts a line into figures only at gaps
  over 0.8 em (`FIGURE_GAP`); a gap over 0.22 em only inserts a space
  (`WORD_GAP`, `reader/src/text.rs:8-10`, `:237`). A prose line is one figure.
  Rows span the page and are sorted top to bottom, then left to right
  (`text.rs:63-96`), so a two-column page reads left line 1, right line 1, left
  line 2. It answers each figure's centre, not its box (`lib.rs:250-264`).
  `read()` orders the same page by `layout::arrange` (`lib.rs:301-311`): the
  reading order the agent gets.
- **The reader's text differs from pdf.js's.** A raised digit becomes a
  superscript character (`text.rs:180-184`, `:249-253`), a glyph struck twice is
  dropped (`text.rs:233-236`), and ligatures, soft hyphens and NBSP pass through
  as the PDF gives them.
- **A narrow part is widened.** A part under 24 pt is grown to 24 pt
  (`SMALLEST_PART`, `geometry.rs:3`, `:67-76`), and the JPEG does not say so.
- **An Office or DWG file is converted on its first view**, inside the request
  that asks for it (`read/form.rs:165-171`, `:189`).

What the hosts and the door allow (read 2026-12-11, links under More
Information):

- Claude writes a tool result over about 150,000 characters to its code sandbox,
  when the sandbox is on, instead of handing it to the view.
- Cowork pushes at most 64 KiB to a view and allows 60 calls from a view per
  minute and conversation.
- Every call from a view is one HTTP request to the agent door, and counts
  against `mcp-request`: 600 per 10 min, burst 30 per 5 s, per member, shared
  with the model (`bff/limits/rules.js:403-408`, `mcp-door-route.ts:48`).

## Decision Drivers

* **A first picture within 3 s at p75**, with 20 people looking at once on the
  prod pod shape.
* **A render is paid once** per Fassung, page and zoom level, not once per
  person or per pan.
* **A result fits the smallest per-call budget** a passing host delivers
  intact.
* **Line art stays legible**: thin lines, and the colour of thin coloured lines
  on CAD sheets.
* **The text a person selects is the text the server finds**: one reading order
  and one normalization on both sides.
* **Erasing a file erases everything drawn from it.**

## Considered Options

1. **Tiles on a fixed grid, each level rendered once and cached per file, page,
   level and tile; a text layer in reading order with word boxes** (chosen).
2. **One picture per settled view, of the visible part.** Rejected because
   every pan and zoom asks for a different part, so nothing can be reused, and
   each part interprets the whole page once for the footprint and once per band.
   Premise: hayro interprets the whole page for any part (`render.rs:94-113`
   draws through a translated transform), and parts differ per viewport.
3. **Each tile rendered on its own, as a part.** Rejected because a 4,000 px
   level of an A-series sheet has 48 tiles, and each would interpret the whole
   page; one render cut into tiles interprets it once per band. Same premise as
   option 2.
4. **pdf.js in the frame, with the file's bytes in `_meta`.** Rejected for
   plans, on three premises:
   - its worker and its wasm decoders do not run where the spec's CSP and VS Code
     and Goose forbid blob workers and `wasm-unsafe-eval` (ext-apps#566, #605,
     vscode#331633); without them pdf.js runs on the main thread and does not
     decode JBIG2, CCITT or JPEG 2000 scans;
   - the whole file passes through the vendor's backend, where tiles pass only
     what the person looked at;
   - a 20 MB A0 plan is about 70 calls at the 384 KiB design budget, base64
     included, before its first paint.

   It returns for born-digital text PDFs under 2 MB without scanned images, with
   the bytes in `_meta` and pdf.js run without a worker, if the selection test
   below fails on the server's text layer.
5. **A cache keyed by the file's content hash.** Rejected because two uploads of
   the same bytes would share tiles, so erasing one file would leave its tiles
   for the other, or take the other's. Premise: erasure deletes by the file's
   own key (`storage/erase.rs:15-23`), and the files service never shares a file
   between uploads (`Admitted`, `domain.rs:207-212`).
6. **The `/words` figures as the text layer.** Rejected because they are line
   runs in row order, not words in reading order. Premise: `text.rs:63-96` and
   `:228-240` as they stand.

## Decision Outcome

Chosen option 1, because it pays a render once for everyone who opens the same
Fassung, asks first for the smallest level that fills the frame, and gives the
text in the agent's own reading order.

### Tiles

* **Levels.** A page is served at four levels, each a long side of the page:
  512, 1,024, 2,048 and 4,000 px. The last is the files service's
  `LONGEST_SIDE`, so it is not a doubling. At 4,000 px an A0 sheet (1,189 mm)
  shows 0.30 mm per pixel.
* **Grid.** A level is cut into 512 px squares from its top left; the tiles at
  the right and bottom edge are smaller. A tile is named by its column and row.
* **One render per level.** A level is drawn once with today's renderer, in its
  bands and under its `Room` claim, then cut into tiles, encoded and cached. The
  first view of a level costs one render; every later tile of it costs none, for
  anyone who opens the same Fassung.
* **The cache.**
  - A `moka` cache in memory, bounded by bytes, in front of the object store.
    Both are already dependencies of `apps/files/service` (`moka` 0.12,
    `object_store` 0.14). The tiles lie in the object store beside the file, as
    its thumbnail does.
  - Keyed by file id, page, level and tile. Each Fassung has its own file
    (`document_versions.file_id`), so the key is per Fassung.
  - Erased with the file: `storage/erase.rs` deletes the tiles' prefix beside
    the original, its PDF form and its thumbnail. Never keyed by content hash.
  - A page's footprint is cached too, under the same key without level and
    tile, so a second level does not measure the page again.
  - Two requests for the same level wait on one render, as `Opened` already
    shares one parse (`try_get_with`, `picture.rs:105-110`).
* **Cancelling.** A render nobody waits for any more is dropped before it takes
  its claim from the `Room`. Once it holds the claim, it runs to the end and
  fills the cache: a blocking thread cannot be stopped, and the finished level
  serves the next person.
* **The first picture.** The frame first asks for the level that fits its
  viewport at 1x, usually 512 or 1,024 px. That is a small render, so the page
  appears quickly. The level for the device's pixel ratio and the zoom then
  fills in.

### Calls

* **One call per settled view.** The app-only tool `document-view-tiles`
  `{viewing, versionId, page, level, tiles[]}` asks for the tiles a settled view
  shows. The viewing is
  [ADR-0222](0222-looking-at-a-document-through-an-outside-assistant-is-a-recorded-opening.md)'s.
* **What it answers.** The tiles that fit the per-call budget, in the order
  asked, plus that page's text layer the first time the page is asked for in
  this viewing. The frame asks again for any tile left out.
* **Marks are not in it.** The frame reads marks once per document per opening,
  then `changedSince` (ADR-0219). A page turn is then about one call, not three.
  The host spike counts the calls on a 40-page report.

### The per-call byte budget

* **Set by measurement.** The budget is the largest serialized result, base64
  included, that arrives intact on every passing host, with Claude's code
  sandbox on and off (ADR-0219's spike).
* **Until it is measured**, the design budget is 384 KiB.
* **Claude's sandbox.** Claude writes a tool result over about 150,000
  characters to its code sandbox when the sandbox is on. If that applies to a
  view's own calls, the budget falls below 150,000 characters, about 110 KiB of
  tiles before base64.
* **A text layer larger than the budget** is sent in its own calls, by lines,
  before the tiles.

### Encoding

* **The JPEG encoder does not subsample.** The `image` crate's encoder
  (`image` 0.25.10) writes the colour channels at full resolution, 4:4:4
  (`new_with_quality` sets every component's sampling to 1×1), and offers no
  setting for it; its doc comment says 4:2:2, the code does not. What hurts thin
  and coloured lines at quality 85 is ringing at edges and the coarser
  quantization of the colour channels.
* **Chosen per tile by measurement.** Each tile is encoded as JPEG and as
  lossless PNG (`Raster::png` exists, `render.rs:252-256`). The JPEG is sent
  when it is the smaller and above a quality floor; otherwise the PNG. PNG suits
  mostly white line art with few colours; JPEG suits photos and scans.
* **The JPEG quality and the floor** come from a side-by-side of 20 real sheets,
  coloured CAD sheets among them. Both are thresholds to be measured.

### The load gate

It runs before any host spike, and needs no host.

* **What runs.** The 20 densest real sheets on dev, the Schulbau sheet among
  them, at the levels 1,024, 2,048 and 4,000 px. 20 people look at once, each
  opening a sheet and zooming in, against two files pods of the prod shape
  (2 CPU, 2 GiB each, as `files.ts` sets them).
* **What it measures:**
  - p75 and p95 time to the first picture;
  - p95 tile size per level and encoding;
  - the cache's hit rate on a second pass;
  - the peak working set per pod against its 2 GiB.
* **The gate.** It fails if the p75 first picture is over 3 s, or a pod is
  killed for memory. The frame is not built until it passes.
* **Where it is kept.** Its table is written into this record before it is
  accepted.

### The text layer

* **A new reading of a page.** Its lines come in `layout::arrange` order, the
  order `read()` already uses (`lib.rs:301-311`). Each line holds its words in
  order, and each word its text and its box in page shares. Turned text carries
  its turn.
* **Words are cut at word gaps.** The 0.22 em `WORD_GAP` that today only inserts
  a space becomes a cut, not the 0.8 em figure gap.
* **Its own route**, `/v1/files/{id}/pages/{n}/text`, cached per file and page
  like the tiles. `/words` stays as it is for its current callers.
* **Where no text is**, a scan without OCR, the layer is empty and the frame
  offers only shapes.

### Normalization

One function, `normalizedText`, used by the frame and by the server's quote find
(ADR-0220), so both sides compare the same string:

* NFC;
* ligatures expanded (`ﬁ` to `fi`);
* soft hyphens dropped;
* NBSP to space, and runs of whitespace to one space;
* raised digits (`¹²³`) to digits;
* a glyph struck twice to one;
* a hyphen at a line end joined;
* case kept.

### Drawn geometry

* **Each tile answer names the box it was drawn in**: the MediaBox or CropBox,
  the page's rotation and its UserUnit. The frame places page shares, and every
  Anmerkung, by that box.
* **No widening.** Tiles are fixed by the grid, never asked as a part, so the
  24 pt widening of a narrow part (`geometry.rs:67-76`) does not arise.

### Office and DWG files

* **The first conversion may outrun a call.** A tile call for a file whose PDF
  form is not made yet starts the conversion and answers `preparing` at once; it
  does not hold the request open.
* **The frame waits visibly.** It asks again after 1, 2, 4 and 8 s, then every
  15 s, and shows „wird vorbereitet“.

### Consequences

* Good, because a level is rendered once for everyone who opens the Fassung, so
  a second person, a second visit or a pan back costs nothing.
* Good, because the first picture is the smallest level that fills the frame,
  not a sharp one.
* Good, because the text layer is the agent's own reading order, so a
  two-column report reads, selects and is read aloud in the right order.
* Good, because the tiles go with the file when it is erased, by the same path
  as its thumbnail.
* Bad, because the first view of a sharp level of a dense sheet still waits for
  a full render, and no cache helps the first person.
* Bad, because the object store holds the tiles of every level anyone looked
  at, up to 64 a page at 4,000 px, until the file is erased.
* Bad, because the server's text is not pdf.js's. The normalization narrows the
  difference; the 2 % mismatch gate below says how much remains.
* Bad, because a blocking render cannot be stopped, so a person who leaves
  mid-render still costs that render.

### Confirmation

* **The load gate's table**, written into this record before it is accepted.
  The frame is not built until its p75 first picture is 3 s or less.
* **The side-by-side** of a coloured CAD sheet, JPEG against PNG at the chosen
  quality and floor, attached to the pull request that sets them.
* **`apps/files/service` flow tests**:
  - a level is rendered once for two callers asking at once;
  - a second call for a tile of a rendered level does not render;
  - erasing the file deletes its tiles and footprints;
  - a call for an unconverted Office file answers `preparing` without waiting.
* **A fixture set** of /Rotate 90 and 270, a CropBox unlike the MediaBox, and a
  UserUnit other than 1, with existing Anmerkungen: drawn over the tiles in the
  frame, each lies within 2 px, at the 2,048 level, of where ARCHOS draws it over
  pdf.js.
* **The text layer, tested on a two-column page**: its lines read left column
  then right column, and its words carry boxes.
* **`normalizedText`'s spec**, and the mismatch rate on 50 real PDFs: each line
  pdf.js gives for a page, normalized, is found in the server's normalized
  layer. A line not found is a mismatch. The gate is 2 % or less.
* **The selection test**: 10 real two-column PDFs (specifications, expert
  reports), 50 drags across the frame's text layer, at most 2 wrong quotes. If it
  fails, option 4 returns for born-digital text PDFs under 2 MB.

## More Information

* The view that draws these tiles: ADR-0219. The text anchor that uses this
  text: ADR-0220. The viewing every tile call names, and what a tile call
  records: ADR-0222.
* Host facts, read 2026-12-11:
  [Claude, large tool results](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting#app-doesnt-render-when-tool-results-are-large),
  [Cowork's limits](https://learn.microsoft.com/microsoft-365/copilot/cowork/mcp-apps-support),
  [ext-apps#566](https://github.com/modelcontextprotocol/ext-apps/issues/566) (workers),
  [ext-apps#605](https://github.com/modelcontextprotocol/ext-apps/issues/605) (wasm),
  [vscode#331633](https://github.com/microsoft/vscode/issues/331633) (blob workers).
* Revisit when: hayro renders a part without interpreting the whole page; the
  spec allows a blob worker and `wasm-unsafe-eval` on the hosts that matter; or
  the load gate shows the object store's tiles cost more than renders do.
