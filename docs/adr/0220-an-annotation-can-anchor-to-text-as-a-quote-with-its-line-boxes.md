---
status: proposed
date: 2026-12-11
decision-makers: product owner, Grid engineering
consulted: the code facts of 2026-12-11 (ADR-0219, More Information)
informed: everyone working in this repo
---

# An annotation can anchor to text, as a quote with its line boxes on one page

## Context and Problem Statement

An Anmerkung sits on a page as a point, a region, a line, a path or a polygon
(`bff/annotations/types.ts:54-62`, the same columns in
`document_annotations`). Nothing anchors to text. A report, a specification or
a letter is read sentence by sentence, and the sentence is what a person wants
to mark and ask about: „Brandabschnitt laut Gutachten S. 4, Absatz 3“. Today:

- selecting text in the document view offers copy and „Ähnliche finden“, and
  nothing else (`pdf-document-view-chrome.tsx:101-146`);
- „Fragen“ on a frame sends a region `{page, points}` and no quote
  (`canvas-bridge.ts`), so the agent re-reads the page to learn what was meant;
- `annotation-create` tells outside agents it takes a "text range"
  (`catalog/review.ts:238`); its schema has no such field;
- the files service keeps line bounds only in memory (`reader::Line`), stores
  page text without positions, and its `/words` route gives word centres
  without boxes.

The owner asked that text in a PDF can be annotated and asked about, in
ARCHOS and in the outside agent's view (ADR-0219). What the frame can do, the
app does too ([headless-first](../contributing/headless-first.md#nothing-for-the-agent-alone)).

## Decision Drivers

* **The anchor survives what the reader is.** pdf.js in the browser and hayro
  on the server extract the same page into different strings; an anchor must
  not depend on either's character count.
* **The agent reads the quote, not a box.** Asking about a sentence gives the
  model the sentence.
* **Every reader that draws a region keeps working** without knowing the new
  shape.
* **An agent can make one too**, without a browser to compute boxes, and cannot
  invent a quote the page does not hold.

## Considered Options

1. **A sixth shape, `text`: the quote with a little context, and its line boxes
   on one page** (chosen). The W3C Web Annotation `TextQuoteSelector` with a
   position, the shape `naming.md` already lists among the standard terms.
2. **Character offsets into the page text.** Rejected because the offsets
   differ between pdf.js and hayro for the same page (ligatures, hyphenation,
   reading order of columns), and between two Fassungen of one report.
3. **A region drawn around the text.** Rejected because a box does not follow
   lines that start mid-row, and it gives the agent no quote.
4. **Write a PDF `/Annot` into the file**, as the spec's pdf-server does.
   Rejected because a Fassung's file is fixed once uploaded, and an Anmerkung
   lives in the database with its people, status, replies and Fassung.

## Decision Outcome

Chosen option 1.

* **The shape.** `shape: 'text'` with:
  - `quote`, the selected text, 1–2,000 characters;
  - `prefix` and `suffix`, up to 32 characters each from either side, to tell
    two equal quotes apart;
  - `rects`, 1–60 boxes `[x, y, w, h]` in shares of the page from its top left,
    one per line run.

  `x, y, w, h` hold the boxes' union, so every reader that draws a region
  places it. A text anchor lies on one page. A selection across a page break is
  cut where the page ends, and the selection bar says so.
* **Where the boxes come from.**
  - In ARCHOS and in the frame: the browser's selection over the pdf.js text
    layer, its client rects converted to page shares.
  - From an agent that sends a quote without boxes: the server finds the quote
    in the page's lines and derives the boxes. For that the files service serves
    the lines it already holds, `GET /v1/files/{id}/pages/{n}/lines`
    (`{text, bounds}` per line, in shares).
* **What the server checks.** A quote must occur on its page. Both sides are
  normalized the same way: whitespace collapsed, a hyphen at a line end joined,
  case kept. Otherwise `annotation-create` refuses with `quote_not_on_page`.
  This holds for a person's selection too: what pdf.js shows and hayro reads
  must agree, and a mismatch is a reading bug to find, not an anchor to store.
* **The Fassung.** Bound by `versionId` as every Anmerkung is. Carried to a new
  Fassung by finding the quote, with its prefix and suffix, on the new Fassung's
  pages. A quote found once moves there. A quote found nowhere, or more than
  once without the context deciding, stays on its Fassung and says so, as a
  shape that could not be carried does.
* **At the door.** `annotation-create` takes the shape with `quote`, `prefix`,
  `suffix` and optional `rects`. `annotation-list` and `-get` return them. The
  description says "a page position or a quoted text", and says it only once
  this ships; until then the false "text range" is removed.
* **In ARCHOS.** The selection bar over text gains „Anmerkung“ and „Fragen“.
  „Fragen“ sends the quote with its page and boxes (`CanvasFocusRegion` gains
  `quote`), so the agent's turn starts from the sentence.
* **Storage.** `document_annotations` gains `quote`, `quote_prefix`,
  `quote_suffix` and `rects`, with a CHECK: `shape = 'text'` exactly when
  `quote` and `rects` are set. The migration only adds; nothing is rewritten.
* **Names.** These follow the `annotation` → `issue` rename of `naming.md`
  when it lands. The text anchor stays an anchor on a page.

### Consequences

* Good, because a person marks the sentence they mean, and the model reads it
  word for word, in ARCHOS and in their own assistant.
* Good, because the false "text range" claim at the door ends.
* Good, because every existing reader of an Anmerkung's place still draws it,
  from the union box.
* Bad, because a page whose text the two readers extract differently refuses
  its quotes until the difference is fixed, and we will find such pages.
* Bad, because a scanned page without a text layer has no text to anchor, and
  only the shapes are offered there.
* Bad, because carrying a text anchor is a search, and a sentence reworded in
  the new Fassung stays behind.

### Confirmation

* A CHECK constraint on `document_annotations`: the text fields are set exactly
  for `shape = 'text'`.
* `annotations/service.spec.ts`: a quote not on its page is refused with
  `quote_not_on_page`; a quote without boxes gets them from the page's lines; a
  hyphenated line end matches.
* `annotations/carry.spec.ts`: a quote found once moves to the new Fassung; one
  found twice, which its context decides, moves; one found nowhere stays.
* `english-only.spec.ts` and `exposure.config.spec.ts` as for every operation;
  the catalog description is checked against the schema by a spec that fails
  when a described field is absent.

## More Information

* The surface that shows this in an outside agent: ADR-0219.
* W3C Web Annotation Data Model, `TextQuoteSelector` and
  `TextPositionSelector`: <https://www.w3.org/TR/annotation-model/#text-quote-selector>.
