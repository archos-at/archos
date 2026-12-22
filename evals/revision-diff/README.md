# Änderungen eval: what changed between two Fassungen

Measures how well each of today's three engines finds what changed between two Fassungen of a drawing. It
also measures how each answers the Anmerkungen asked on the older one. The bars and the reason are in
`aenderungen.md`, "Proof"; this
is the baseline the one Änderungen engine has to beat. No engine is changed here.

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

## Tests

An engine that gets better is re-recorded with `score --record fixtures/recorded`.
