---
status: proposed
date: 2026-12-11
decision-makers: product owner, Grid engineering
consulted: the code facts and a hostile review (GRILL-1), both of 2026-12-11
informed: everyone working in this repo
---

# An annotation can anchor to text: a region refined by the quote it covers and that quote's line boxes

## Context and Problem Statement

An Anmerkung sits on a page as a point, a region, a line, a path or a polygon
(`bff/annotations/types.ts:54-62`; the CHECKs `shape_known`, `region_on_page`
and `points_for_measure_shapes` in `bff/db/schema/document-annotations.ts`).
Nothing anchors to text. A report, a specification or a letter is read sentence
by sentence, and the sentence is what a person wants to mark and ask about:
„Brandabschnitt laut Gutachten S. 4, Absatz 3“. Today:

- **Selecting text** in the document view offers copy and „Ähnliche finden“, and
  nothing else (`pdf-document-view-chrome.tsx:101-146`).
- **„Fragen“** on a frame sends a region `{page, points}` and no quote
  (`canvas-bridge.ts`). The agent re-reads the page to learn what was meant.
- **`annotation-create`** tells outside agents it takes a "text range"
  (`catalog/review.ts:238`), but its schema has no such field.
- **The files service's `/words`** computes a box for every word and answers
  only the centre (`apps/files/reader/src/lib.rs:250`).
- **Readers that draw boxes** (`page-marks.tsx:86`, `peer-selection.tsx:30`,
  `canvas-activity.ts:208`, the agent's `marks.py:252`) and `mark-values.ts:34-35`
  know the box only for `shape: 'region'`.

The owner asked that text in a PDF can be annotated and asked about, in ARCHOS
and in the outside agent's view (ADR-0219). Whatever the frame can do, the app
does too
([headless-first](../contributing/headless-first.md#nothing-for-the-agent-alone)).

## Decision Drivers

* **Every reader keeps working.** An Anmerkung that anchors to text still draws
  where any region draws, through readers that never heard of text.
* **The model reads the quote, not a box.** Asking about a sentence gives the
  model the sentence.
* **A person's mark is never refused for how a machine read the page.** pdf.js in
  the browser and hayro on the server extract one page into different strings
  (ligatures, hyphenation, the order of columns, CAD text without ToUnicode).
* **An agent can make one too**, without a browser to compute boxes, and cannot
  anchor a quote the page does not hold.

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

## Decision Outcome

Chosen option 1.

* **The anchor.** An Anmerkung with `shape: 'region'` may carry:
  - `quote`: the selected text, 1–2,000 characters, on one page;
  - `rects`: 1–60 boxes `[x, y, w, h]` in page shares, one per line run;
  - `quotePrefix` and `quoteSuffix`: up to 64 characters each;
  - `quoteFound`: whether the server found the quote on the page.

  Its `x, y, w, h` are the union of the rects. A selection across a page break
  is cut where the page ends, and the selection bar says so.
* **Where it comes from.**
  - A person, in ARCHOS or in the frame, sends the quote and the rects the
    browser gives for the selection.
  - An agent sends a quote with its page and no rects, through
    `annotation-create` or its own `canvas__mark`.
  - The server looks for the quote in the page's words (`/words`, which now
    answers each word's box). It normalizes both sides the same way:
    whitespace collapsed, a hyphen at a line end joined, case kept.
  - The server writes `quotePrefix` and `quoteSuffix` itself, from its own
    reading order. The browser's order is never used for them.
* **When the quote is not found.**
  - **A person's** anchor is stored with `quoteFound: false` and its rects, and
    shows like any other. The miss is a reading difference to look into, not
    the person's fault. It is counted in an OpenTelemetry counter by file
    producer.
  - **An agent's** quote is refused with `quote_not_on_page`, since without the
    words there are no boxes to draw.
* **The Fassung.** Bound by `versionId` as every Anmerkung is. A text anchor is
  carried to a new Fassung when all of these hold:
  - it was found on its own Fassung;
  - the quote is at least 12 characters and two words long;
  - the quote occurs exactly once on the new Fassung, on the same page number
    if it is there, else on one page only;
  - its prefix or suffix matches there.

  It moves with the carry fields that exist (`carryPlace`, `carryBefore`,
  `carryUndone`), so it shows as moved and can be undone. Every other text
  anchor stays on its Fassung, as an uncarried shape does.
* **At the door.** `annotation-create` and `canvas__mark` take `quote` (and
  `rects` from a client that has them). `annotation-list` with `view=marks`
  carries the quote cut to 200 characters; `annotation-get` carries it whole.
  The false "text range" in the description is removed now. The quote is
  described when this ships.
* **In ARCHOS.** The selection bar over text gains „Anmerkung“ and „Fragen“.
  „Fragen“ sends the quote with its page and rects (`CanvasFocusRegion` gains
  `quote`), so the agent's turn starts from the sentence. The page marks draw
  the line boxes where a region has them, and the union box where a reader does
  not know them.
* **Storage.** `document_annotations` gains `quote`, `quote_prefix`,
  `quote_suffix`, `quote_found` and `rects`, all nullable. One new CHECK:
  `quote` is set only on `shape = 'region'`, and then `rects` and `quote_found`
  are set too. The three existing CHECKs stay as they are. The migration only
  adds.
* **Names.** The rename `annotation` → `issue` of `naming.md` moves these
  columns and fields with everything else, in its own expand, switch and
  contract. This record lands first and does not wait for it.

### Consequences

* Good, because a person marks the sentence they mean, and the model reads it
  word for word, in ARCHOS and in their own assistant.
* Good, because every reader that draws a region draws a text anchor without a
  change, and a reader that knows the line boxes draws them.
* Good, because a person's mark is never refused, and the false "text range"
  claim at the door ends now.
* Bad, because an anchor the server did not find carries no prefix or suffix
  and is never carried to a new Fassung.
* Bad, because a scanned page without a text layer has no text to anchor, so
  only the shapes are offered there.
* Bad, because a sentence reworded in the new Fassung, or a quote too short to
  be sure of, stays behind.

### Confirmation

* **The new CHECK on `document_annotations`**: a quote only on a region, and
  then with its rects and `quote_found`.
* **`annotations/service.spec.ts`**:
  - a person's quote not on its page is stored with `quoteFound: false`;
  - an agent's quote not on its page is refused with `quote_not_on_page`;
  - an agent's quote that starts mid-line gets boxes from the words;
  - a hyphenated line end matches.
* **`annotations/carry.spec.ts`** moves a text anchor in exactly these cases:
  - a quote found once on the same page number moves;
  - one found once on another page moves;
  - one found twice stays;
  - a quote of „F30“ stays;
  - a quote that was never found stays.
* **`catalog-descriptions.spec.ts`**, new: a field the description names exists
  in the schema.
* **`english-only.spec.ts` and `exposure.config.spec.ts`**, as for every
  operation.

## More Information

* The surface that shows this in an outside agent: ADR-0219.
* W3C Web Annotation Data Model:
  [`refinedBy`](https://www.w3.org/TR/annotation-model/#refinement-of-selection),
  [`TextQuoteSelector`](https://www.w3.org/TR/annotation-model/#text-quote-selector).
