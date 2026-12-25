# Änderungen eval: what changed between two Fassungen

Measures how well each engine finds what changed between two Fassungen of a drawing. It
also measures how each answers the Anmerkungen asked on the older one. The retired engines (`e1`,
`e3`) are the recorded baseline the one engine, `e4`, has to beat.

## The pairs

Office plans never enter the repository. `office_pairs.SOURCES` and `real_pairs.OFFICE` name each one by its dev
document id and the file name expected in the sources folder. To build them:

1. For each id, call `document-download` through the dev workspace MCP.
2. Save the file under the expected name in a folder outside the checkout.
3. Run `build-office` against that folder.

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
| `e3-notice` | the retired revision notice (flag `revision-suggestions`): the marks it proposed on the newer Fassung | dev, recorded the same way |
| `e4-revision-changes` | `revision_changes.compare`, the one engine of ADR-0218, called once with the pair's marks: its changes, its declared title block, its answers | in process |

To record a dev run:

1. Give each pair a project of its own: every generator pair is `A-EG-101`, so pairs sharing a project answer each
   other's changes.
2. Put both Fassungen there: `file-run-start` with `kind: copy` copies a document already on dev byte for byte, and
   `document-upload` adds a new one.
3. Link them with `document-revision-link-set` on the newer (`older`, `linked: true`).
4. Call `document-revision-compare` per page and read the cost of the pair's observations in dev Langfuse.
5. Write one raw file per pair, then run `runner record-dev`.

An engine that gets better is re-recorded with `score --record fixtures/recorded`.
