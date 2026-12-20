---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A revision keeps its title block, and an older upload waits for a yes

## Context and Problem Statement

The round-6 drawing view names the revision on screen ("Revision 4 ▾") and
lists every revision of the sheet with the code and issue date its title block
printed (v14). It opens an older revision read-only with the review of that
time (v7), and it warns before a file whose title block reads older than the
current revision lands as the next one (v13).

The knowledge layer reads a document's title block, but only for its current
bytes: a re-upload replaces the reading. And an upload under a name the folder
already holds becomes the next version without asking. So nothing could say
what Revision 2 printed once Revision 3 came, and nothing could stop the drafter
who uploads last month's PDF by mistake.

## Decision Drivers

* One revision model: the versions of one document (ADR-0054), numbered as a
  review round names them (ADR-0210). No second history.
* A warning only where the reading is sure: no reading, no warning.
* Existing upload clients keep their behaviour.

## Decision Outcome

**A revision keeps what its title block printed.** `document_versions` gains
`title_block_code` and `title_block_issued_on` (migration 0302). The reading is
stamped on the version the first time the revisions list or an upload check
reads it while the version's `content_hash` still matches the bytes the
knowledge layer read, so it survives the upload that replaces them.

**An older upload waits for a yes.** An upload that replaces a document and
asks to be warned reads the file's text layer in the box where the page map
found the sheet's title block and compares it with the current revision's: a
lower code of the same kind is older, a higher one never; equal or
incomparable codes fall to the issue dates. Older answers `409
older_title_block` with both readings, and nothing is stored until the person
sends `olderRevision: accept`. The revisions route warns by default; the
generic upload route only when asked, so folder uploads and agents are
unchanged.

**An older revision shows its items once the next revision dealt with them.**
Its items are the ones raised on it and those still open from before when it
came. Each is open or closed as of the moment the revision after it was
replaced in turn, so "closed in Revision 3" shows on Revision 2, as the frame
draws it; for the current revision and the one before it, now.

### Confirmation

* `bff/documents/title-block-reading.spec.ts` and `revision-title-block.spec.ts`:
  the warning fires only for an older title block, never without a reading.
* `bff/documents/service.spec.ts`: an upload asked to warn stores nothing for an
  older file; `accept` and the default store it.
* `bff/documents/sheet-revision-facts.spec.ts`: which items a revision lists and
  how each stood.

### Consequences

* Good: a revision's code and date outlive its bytes being replaced.
* Good: the warning costs nothing when the sheet was never read.
* Bad: a revision replaced before anyone opened the list keeps no reading.
  Stamping when ingestion finishes would close that gap.
* Bad: an upload that continues another document by `revisionOf` is not
  checked.
