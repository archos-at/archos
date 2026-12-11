---
status: proposed
date: 2026-12-11
decision-makers: product owner (Matthias)
consulted: Grid engineering; two independent reviews, 2026-12-11
informed: everyone working in this repo
---

# An annotation can anchor to text: a region refined by the quote it covers and that quote's line boxes

## Context and Problem Statement

An Anmerkung sits on a page as a point, a region, a line, a path or a polygon
(`bff/annotations/types.ts:27`; the CHECKs `shape_known`, `region_on_page` and
`points_for_measure_shapes` in `bff/db/schema/document-annotations.ts:156-168`).
Nothing anchors to text. A report, a specification or a letter is read sentence
by sentence, and the sentence is what a person wants to mark and ask about:
„Brandabschnitt laut Gutachten S. 4, Absatz 3“. Today (develop 754f35bbf6):

- **Selecting text** in the document view offers copy and „Ähnliche finden“, and
  nothing else (`pdf-document-view-chrome.tsx:101-146`).
- **„Fragen“** on a frame sends a region and no quote (`CanvasFocusRegion`,
  `canvas-bridge.ts:6`). The agent reads the page again to learn what was meant.
- **`annotation-create`** tells outside agents it takes a "text range"
  (`catalog/review.ts:238`), but its schema has no such field.
- **Readers that draw boxes** (`page-marks.tsx:86`, `peer-selection.tsx:30`,
  `canvas-activity.ts:208`, the agent's `canvas/marks.py:252`) and
  `mark-values.ts:34-35` know a box only for `shape: 'region'`.
- **Every door write is stored as the person's** (`authorKind: 'person'`,
  `annotations/service.ts:141`), whoever called.
- **Three paths move a mark to a newer Fassung**, and each moves a box:
  - `carriedOnArrival` and `carryOne` (`carry-on-arrival.ts:44-80`) carry every
    open mark that is not a measurement, a change or a view anchor, placed by the
    comparison (`arrivalPlace`). In place, `carryInPlace` moves the page and
    `x, y, w, h` (`carry-repository.ts:13-32`). Onto a replacing document,
    `carryAnnotationToDocument` copies a fixed list of columns
    (`repository.ts:405-434`).
  - The manual `carryToCurrent` (`annotation-carry.ts:47-90`) rebinds the
    Fassung in place without moving the box, or places the mark on a replacing
    document by `placeOnReplacement`.
  - `placeOnNewer` (`carry-place.ts:38-66`) places marks by the recheck's
    alignment, for that replacement and for set-aside matching.
- **`carryBefore`** keeps only the Fassung, the page and the box
  (`carry-wire.ts:7`), and `undoInPlace` restores those (`carry-repository.ts:43-60`).
- **Licensed text at the door.** Search hits and similar passages from a
  licensed or held copy reach an agent as `LICENSED_SNIPPET_NOTE`, and a text read
  is budgeted by `DOOR_QUOTE_FACTOR` (`bff/base-knowledge/door-guard.ts:11-16`,
  `:68-134`).
- **The export of the Anmerkungen** writes each one's heading, body, facts and
  thread (`entryBlocks`, `annotations/export.ts:193-209`).

The owner asked that text in a PDF can be annotated and asked about, in ARCHOS
and in the outside agent's view
([ADR-0219](0219-the-document-view-renders-in-the-persons-own-assistant-as-an-mcp-app.md)).
Whatever the frame can do, the app does too
([headless-first](../contributing/headless-first.md#nothing-for-the-agent-alone)).
The server's text, its reading order and the normalization both sides share are
[ADR-0221](0221-the-files-service-serves-a-page-as-cached-tiles-and-its-text-in-reading-order.md)'s.

## Decision Drivers

* **Every reader keeps working.** An Anmerkung that anchors to text still draws
  where any region draws, through readers that never heard of text.
* **The model reads the quote, not a box.** Asking about a sentence gives the
  model the sentence.
* **A person's mark is never refused** for how a machine read the page. pdf.js
  in ARCHOS and hayro on the server extract a page into different strings.
* **The page's text is the server's word.** Whatever a caller sends, only the
  server's own find says a quote is on the page.
* **A quote follows its text**, not its box, to a new Fassung, or stays.
* **Licensed text does not leave through a quote.**

## Considered Options

1. **A region refined by a quote.** The shape stays `region`, its box is the
   union, and quote columns plus the line boxes refine it. This is the W3C Web
   Annotation `refinedBy` (chosen).
2. **A sixth shape, `text`.** Rejected because three CHECKs reject it
   (`shape_known`, `region_on_page`, `points_for_measure_shapes`), and five
   readers that draw only `region` would drop it until each learned it.
3. **Character offsets into the page text.** Rejected because the offsets
   differ between pdf.js and hayro for the same page, and between two Fassungen
   of one report.
4. **A region drawn around the text, without a quote.** Rejected because the
   model gets no quote, and a box does not follow lines that start mid-row.
5. **A PDF `/Annot` written into the file.** Rejected because a Fassung's file
   is fixed once uploaded, and an Anmerkung lives in the database with its
   people, status, replies and Fassung.
6. **Carry a text anchor by its box, like any region.** Rejected because a
   reworded or reflowed paragraph moves its sentence, while the comparison and
   the recheck align sheets by geometry. Premise: `arrivalPlace` and
   `placeOnNewer` place by the page's drawing, not its text.
7. **Trust the caller's quote and boxes.** Rejected because every door write is
   stored as the person's, so a model that sends boxes would store an invented
   quote as the document's text. Premise: `authorKind: 'person'` for every door
   create (`service.ts:141`).

## Decision Outcome

Chosen option 1.

### The anchor

An Anmerkung with `shape: 'region'` may carry:

* `quote`: the selected text, 1–2,000 characters, on one page;
* `rects`: 1–60 boxes `[x, y, w, h]` in page shares, one per line run;
* `quotePrefix` and `quoteSuffix`: up to 64 characters each, from the server's
  reading order;
* `quoteFound`: whether the server found the quote on the page.

Its `x, y, w, h` are the union of its line boxes, or the region it was given when
the quote was not found. A selection across a page break is cut where the page
ends, and the selection bar says so.

### Where it comes from

* **A person** sends the quote and the boxes of their selection: in ARCHOS from
  pdf.js, in the frame from ADR-0221's text layer.
* **An agent** sends a quote and its page, without boxes, through
  `annotation-create` or its own canvas `mark`.
* **The server** looks for the quote in the page's text layer (ADR-0221), with
  `normalizedText` on both sides, and takes the boxes of a found quote from the
  same layer.

### Found or not

* **The server's own find decides `quoteFound`**, whoever writes.
* **Sent boxes are kept** only when the quote is found and the boxes cover at
  least half the area of the found occurrence's words. Otherwise the server
  stores the region the boxes span, with `quoteFound: false` and no line boxes,
  prefix or suffix.
* **Two occurrences on the page.** The prefix and suffix come from the
  occurrence the sent boxes cover. Without boxes, a quote that is not unique on
  the page is refused with `quote_ambiguous`.
* **Who may store an unfound quote.**
  - A create the model makes (`annotation-create` at the door, the agent's
    canvas `mark`) refuses it with `quote_not_on_page`.
  - A press (a selection in ARCHOS, `document-view-annotation-create` in the
    frame) stores it unverified. A model that reaches the press's tool gains
    nothing: what it stores is shown as unverified.
* **Unverified is shown.** An anchor with `quoteFound: false` is drawn with a
  dashed outline and „Text auf der Seite nicht gefunden“. The door hands it to a
  model with `quoteFound: false`, and its text calls the quote unverified.
* **Misses are counted** in an OpenTelemetry counter by the file's producer, so
  a reading difference shows up as a pattern.

### Licensed copies

* **A quote leaves as the note.** When an agent reads (`actingReaderIsAgent`),
  `annotation-list` and `annotation-get` send a text anchor's quote, prefix and
  suffix on a licensed or held copy as `LICENSED_SNIPPET_NOTE`, as search hits
  and similar passages are sent (`licensedCopiesForAgent`, `door-guard.ts:88-134`).
  No character of the copy is sent, so the `DOOR_QUOTE_FACTOR` budget is not
  drawn.
* **An agent cannot anchor a quote on a licensed copy.** Its create is refused
  as `refuseLicensedFileForAgent` refuses the file, since a found quote would
  confirm the copy's text.

### The text carry

* **A text anchor is carried only by the text carry**, never by the box carry.
* **All three paths hand it over.** `carriedOnArrival`, the manual
  `carryToCurrent` and `placeOnNewer` pass a region with a quote to the text
  carry, and place only the others as they do today.
* **What moves together**: the box, the line boxes, the quote, and the prefix and
  suffix, read again at the new occurrence.
* **Undo restores all of it.** `carryBefore` widens to keep the line boxes, the
  prefix, the suffix and `quoteFound`, and `undoInPlace` puts them back.
  `carryAnnotationToDocument` copies the quote columns into the new row.
* **What does not carry stays.** A text anchor whose quote is not found by the
  rule below stays on its Fassung, as a measurement does: `carriedOnArrival`
  passes it by, the manual carry refuses it with `quote_not_on_current`, and
  `placeOnNewer` leaves it out. One made on an older Fassung stays where it was
  made: `carryWhenSuperseded` (`annotation-carry.ts:35-45`) does not refuse the
  create. No carry code moves it by its box.

**The rule.** The text carry moves an anchor only if all of these hold:

* its quote was found on its own Fassung;
* its normalized quote is at least 16 characters long;
* on the newer Fassung, the quote occurs exactly once on the page with the same
  page number, and the anchor goes there; or, when it does not occur on that page
  at all, exactly once in the whole Fassung, and it goes there;
* its prefix or its suffix matches at that occurrence.

There is no word count, so „Brandabschnittstrennwand“ (24 characters) can carry
and „siehe Plan 3“ (12) cannot. The text carry reads the newer Fassung's text
layers from ADR-0221's cache.

### At the door

* `annotation-create` and the canvas `mark` take `quote`, and `rects` from a
  client that has them.
* `annotation-list` with `view=marks` carries the quote cut to 200 characters
  and `quoteFound`; `annotation-get` carries the quote whole.
* The false "text range" in `annotation-create`'s description is removed now.
  The quote is described when this ships.

### In ARCHOS

* The selection bar over text gains „Anmerkung“ and „Fragen“.
* „Fragen“ sends the quote with its page and boxes (`CanvasFocusRegion` gains
  `quote`), so the agent's turn starts from the sentence.
* The page marks draw the line boxes where a region has them, the union box
  where a reader does not know them, and the dashed outline when unverified.

### The export

The export writes the quote under the Anmerkung's body, marked unverified when
it was not found.

### Storage

* **Columns.** `document_annotations` gains `quote`, `quote_prefix`,
  `quote_suffix`, `quote_found` and `rects`, all nullable. The migration only
  adds.
* **One new CHECK, `document_annotations_text_anchor`**, as strict as its
  neighbours:
  - without a quote, the other four columns are null;
  - with a quote: `shape = 'region'`, `anchor = 'page'`, the quote 1–2,000
    characters, `quote_found` set, prefix and suffix at most 64 characters each;
  - when `quote_found` is true, `rects` is an array of 1–60 elements, each an
    array of four numbers in 0..1, checked by `jsonb_path_exists` as
    `points_for_measure_shapes` checks its points;
  - when `quote_found` is false, `rects`, prefix and suffix are null.
* **The union of the line boxes equals `x, y, w, h`** is checked in
  `annotations/service.ts`, not in SQL: Postgres allows no subquery in a CHECK,
  and a union over a JSON array needs one.
* The three existing CHECKs stay as they are.

### Names

The rename `annotation` → `issue` of `naming.md` moves these columns and fields
with everything else, in its own expand, switch and contract. This record lands
first and does not wait for it.

### Consequences

* Good, because a person marks the sentence they mean, and the model reads it
  word for word, in ARCHOS and in their own assistant.
* Good, because every reader that draws a region draws a text anchor without a
  change, and a reader that knows the line boxes draws them.
* Good, because only the server says a quote is on the page, and an unfound one
  is shown as unverified wherever it appears.
* Good, because a carried quote lands on its own text or stays, and undo puts
  back all of it.
* Bad, because an anchor the server did not find has no prefix or suffix and is
  never carried to a new Fassung.
* Bad, because a scanned page without a text layer has no text to anchor, so
  only the shapes are offered there.
* Bad, because a sentence reworded in the new Fassung, a quote under 16
  characters, or one that occurs twice stays behind.
* Bad, because a quote missing from its old page number makes the text carry
  read every page of the new Fassung.

### Confirmation

* **The CHECK**, proven against Postgres in `repository.integration.spec.ts`:
  a quote on a point, 61 boxes, a box outside 0..1, a 65-character prefix, a
  prefix with `quote_found` false, and boxes with `quote_found` false are each
  refused.
* **`annotations/service.spec.ts`**:
  - a quote the server finds gets `quoteFound: true` and boxes from the text
    layer, whatever the caller said;
  - sent boxes that do not cover the found occurrence store the region
    unverified;
  - a person's quote not on its page is stored unverified, without boxes;
  - the model's create refuses an unfound quote with `quote_not_on_page`, and
    one found twice without boxes with `quote_ambiguous`;
  - with two occurrences, prefix and suffix come from the one the boxes cover;
  - a quote that starts mid-line gets boxes from the text layer;
  - a hyphenated line end matches.
* **`annotations/carry.spec.ts`** runs a text anchor through `carriedOnArrival`
  (in place and onto a replacing document), the manual `carryToCurrent` (both
  ways) and `placeOnNewer`:
  - found once on the same page number, it moves with its box, line boxes,
    prefix and suffix;
  - absent from that page and found once elsewhere, it moves there;
  - found twice on that page, or absent from it and found twice elsewhere, it
    stays;
  - a 15-character quote stays;
  - an unverified anchor stays, and the manual carry refuses it with
    `quote_not_on_current`;
  - a text anchor made on an older Fassung whose quote the current one lacks is
    created and stays there;
  - undo restores the line boxes, prefix, suffix and `quoteFound`.
* **The door**: `annotation-get` and `annotation-list` on a licensed copy's text
  anchor return `LICENSED_SNIPPET_NOTE`; an agent's quote on a licensed copy is
  refused.
* **`annotations/export.spec.ts`**: the export writes the quote.
* **The page marks' spec**: an unverified anchor is drawn dashed with its
  sentence.
* **`catalog-descriptions.spec.ts`**, new: a field the description names exists
  in the schema.
* **`english-only.spec.ts` and `exposure.config.spec.ts`**, as for every
  operation.

## More Information

* The view that shows this in an outside agent: ADR-0219. The text layer, its
  reading order and `normalizedText`: ADR-0221.
* W3C Web Annotation Data Model:
  [`refinedBy`](https://www.w3.org/TR/annotation-model/#refinement-of-selection),
  [`TextQuoteSelector`](https://www.w3.org/TR/annotation-model/#text-quote-selector).
