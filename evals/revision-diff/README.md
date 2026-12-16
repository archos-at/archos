# Änderungen eval: what changed between two Fassungen

Measures how well each of today's three engines finds what changed between two Fassungen of a drawing. It
also measures how each answers the Anmerkungen asked on the older one. The bars and the reason are in
[`aenderungen.md`, "Proof"](../../docs/design/document-workspace/aenderungen.md#proof); this
is the baseline the one Änderungen engine has to beat. No engine is changed here.

## The pairs

Each pair is a folder holding `older.pdf`, `newer.pdf` and `truth.json`. The truth file lists every true
change:
- its kind: moved, value changed, added or removed;
- its place on each page, as shares (x right, y down);
- its guard: fire rating, level, dimension or none.

`truth.json` also lists the Anmerkungen asked on the older Fassung, each with its true verdict: done, not
done, or look.

| Set | Where | Made how | Labelled |
|---|---|---|---|
| committed, `g*` and `n*` | `fixtures/committed/` | Our generator's ground floor (`tests/fixtures/drawing_sheets/generate_fixture.py`, dev document `1ff98258`), with one controlled change written into a copy, or re-exported with none (`n*`: reordered, split lines, shifted 3 mm, recropped, all at once) | written: the place is what the edit wrote |
| committed, `r01` | `fixtures/committed/` | The generator's Index B → C, the two documents on dev (`7186991c` → `1ff98258`), byte for byte | by hand |
| office, `basement-*` and `archicad-*` | outside the repository | Two office plans on dev, changes written into a copy the same way: `fde360e2` (1:50 basement, A1) and `b6626f46` (ArchiCAD, 3 pages, 1:100) | written |
| office, `r02`–`r04` | outside the repository | Pairs already on dev: a QA floor plan B → C, an office elevation with a markup added, and an office section uploaded twice | by hand |

An edit works on pdfium's page objects, the object model the plan's own writer filled. A moved wall is its
path objects translated, a changed dimension is its text object given new text, an added door swing is a new
path. Both Fassungen of a pair are written by `edits.Plan.save`, so the edit is the only difference between
them, never pdfium's way of writing a content stream.

Office plans never enter the repository. `office_pairs.SOURCES` and `real_pairs.OFFICE` name each one by its dev
document id and the file name expected in the sources folder. To build them:

1. For each id, call `document-download` through the dev workspace MCP.
2. Save the file under the expected name in a folder outside the checkout.
3. Run `build-office` against that folder.

Editing a plan whose pages draw from several content streams needs `pikepdf`, which is in the dev group of the
lock. pdfium writes such pages itself, so every edited Fassung goes through it.

```bash
cd evals/revision-diff && export PYTHONPATH=src:../../packages/agent/src
python -m revision_diff_eval.runner build-committed                      # rewrites fixtures/committed
python -m revision_diff_eval.runner build-office --sources ~/revision-eval-data/sources --out ~/revision-eval-data/pairs
python -m revision_diff_eval.runner score                                # the committed set, all engines
python -m revision_diff_eval.runner score --pairs ~/revision-eval-data/pairs --recorded ~/revision-eval-data/recorded --details
```

## The engines, and where each runs

| Engine | What runs | Where |
|---|---|---|
| `e1-change-items` | the retired `revision_items.revision_items`, called twice: without marks for the items a sheet shows unasked, with the pair's marks for the answers | recorded in `fixtures/recorded/`; its code and route went with the storage of ADR-0218 |
| `e2-geometry` | `revision_geometry.compare_pages` per page: the regions and moves `/revision-compare` shows before its model ranks them | in process |
| `e2-compare` | the deployed `document-revision-compare`, with the triage `decide.revision:triage` and the vision fallback `revision-visual-compare` | dev, recorded in `fixtures/recorded/raw/` |
| `e3-notice` | the deployed revision notice (ADR-0130, flag `revision-suggestions`): the marks it proposed on the newer Fassung | dev, recorded the same way |
| `e4-revision-changes` | `revision_changes.compare`, the one engine of ADR-0218, called once with the pair's marks: its changes, its declared title block, its answers | in process |

To record a dev run:

1. Give each pair a project of its own. The notice compares the newer Fassung with every document in the project
   that carries the same drawing number, and every generator pair is `A-EG-101`, so pairs sharing a project
   answer each other's changes.
2. Put both Fassungen there: `file-run-start` with `kind: copy` copies a document already on dev byte for byte, and
   `document-upload` adds a new one.
3. Link them with `document-revision-link-set` on the newer (`older`, `linked: true`). The link queues the
   notice, due 120 s later.
4. Once the notice has finished, read `annotation-list` on the newer Fassung. It is due after
   `REVISION_NOTICE_DELAY_SECONDS` (120 on dev, up to 3600) and linking does not wait for it, so confirm its
   outcome first: a Langfuse trace it caused, or its job's result in the queue (`ran`, or `skipped` with the
   reason). Write `notice_ran: true`, or `notice_skipped` with the reason.
5. Then call `document-revision-compare` per page, so its model calls do not overlap the notice's in Langfuse.
6. Read the cost of the pair's observations in dev Langfuse. Mark each observation the notice caused
   `caused_by: notice`.
7. Write one raw file per pair, then run `runner record-dev`.

A notice that ran and left nothing on a linked pair answered "nothing changed" and is scored that way. A pair the
notice was never due on is "not run", with its reason, and so is one whose outcome was not recorded: its changes
are left out of that engine's counts, and the pages are named. The six notice runs recorded so far carry no
outcome, so `e3-notice` measures nothing yet. A pair is never due when its two documents are not linked as
Fassungen or sit on two shelves.

## What is measured

- **Changes found.** A reported place finds a change when it meets the change's place, grown by 5 mm on paper,
  on the same page. A guarded change alters a fire rating, a level or a dimension's value; a
  dimension that only moves with its element is a move.
- **Placed.** A change counts as placed when a place that found it lies inside the change, grown by 10 mm. A
  box around half the sheet finds everything and places nothing. The bar is 90 % of what was found.
- **False changes.** A reported place that finds no change. Counted per sheet, and on the unchanged re-exports
  separately.
- **Counted twice.** A change that two or more reported places list. A place lists the true change nearest to it
  among those it finds, so two neighbouring changes listed once each count once each. The bar is 0: one change is
  one row.
- **Redrawn.** `g10-redrawn` moves every line of the building and leaves its texts, so most of the page changed. Its
  truth lists no change and names the page redrawn; an engine scores right on it only when it lists nothing there.
- **Guard named.** Only engines 1 and 4 name a guard on what they report.
- **Verdicts.** Engine 1's and engine 4's answer to each asked mark: `changed_here` and `drawn_elsewhere` count as done,
  `no_change_here` as not done, and `not_found` is wrong. Only engines 1 and 4 answer marks. Engine 4 answers
  nothing on a page it finds redrawn, which leaves each mark there for the person: look.
- **Pages failed.** A page that did not align, with its reason. A vision fallback with no reason counts as a
  silent failure.
- **Title-block lines.** A changed title-block line is scored on its own row. The workspace lists it under „Im
  Planindex vermerkt“, so it is not one of the drawn changes; engine 4 reports it as its declared block.
- **Seconds per page and model cost per pair.** Cost comes from the Langfuse generations of the pair.

## Tests

`tests/` checks four things in CI:
- the scoring;
- that the committed pairs are exactly what the build writes today;
- that engine 1 and engine 2's geometry do no worse on the committed set than their recorded reports in
  `fixtures/recorded/`;
- that every pair recorded from dev is a committed pair, one of them a null pair, and scores.

An engine that gets better is re-recorded with `score --record fixtures/recorded`.
