# OIB Retrieval Evaluation Harness

The gating instrument for the retrieval programme: nothing in retrieval can be tuned before
there is something that says whether a change helped. This is that something.

## What is measured, and how far each number goes

### The dense arm's two embedders, and why both exist

`--embedder hashed` is a deterministic projection of the German analyzer's lexemes into a
512-dim unit vector. It has **no semantics at all** — it cannot connect "escape route" to
"Fluchtweg" — and its numbers exist to prove the pipeline runs end to end and that the
metric code is exercised. It is the CI path: no download, no key, no network. **A number
from the hashed embedder is never a retrieval-quality result.**

**It is not production's embedder.** Production embeds with `openai/text-embedding-3-large`
through OpenRouter. No number here is a claim about production's absolute recall, and the
runner prints that caveat above every dense line.

## The golden set

* **`calibration_pending: true` on every entry.** The labels were read out of the corpus
  page by page (each entry's `notes` names the page), but the grades have not been reviewed
  by a second Austrian building-law reader. Treat absolute values as provisional; the
  before/after deltas are what this set is for.

### The overview golden set (broad queries)

`fixtures/oib_golden_overview.json` — 30 German entries in three cohorts: `overview`
(10 broad "was weißt du über die oib N" questions carrying no usable lexical
signal), `exact-id` (10 §-refs, RL designations, filenames), `paraphrase`
(10 everyday wordings of the same intents). Labels are corpus FILES (real
`data/oib` names), scored as recall@16 (production `top_k`) + MRR by
`src/oib_retrieval/overview.py`. CI runs it as
`evals/oib-retrieval/tests/test_oib_overview_recall.py`; humans run `task be:eval:overview`.

**Two columns, and reading the wrong one is how a regression shipped.**
`recall@k` scores the deterministic channels (exact `$contains` + German sparse)
against a synthetic in-memory fixture corpus. `vector@k` scores the vector
channel, RECORDED by `task be:eval:record-vector` — real `data/oib` pages and
the golden questions embedded with production's `openai/text-embedding-3-large`,
written to `fixtures/vector_channel_recorded.json` so CI stays offline. They are
reported side by side and never fused: one is measured on the real corpus, the
other on the synthetic mirror.

## Run

Offline, no key, from the repo root:

```bash

# The chunking A/B alone (~30 s warm, ~4 min cold while the PDF cache builds)
./.venv/bin/python -m oib_retrieval.runner --structure-only

# Everything, with the CI embedder. Dense/hybrid numbers are WIRING ONLY.
./.venv/bin/python -m oib_retrieval.runner --embedder hashed

# Everything, with the real local model (downloads ~120 MB once, ~12 min CPU)
uv pip install -e "evals/oib-retrieval[dense]"
OIB_RETRIEVAL_MODEL_CACHE=~/.cache/huggingface \
  ./.venv/bin/python -m oib_retrieval.runner --embedder e5
```

The offline unit tests live in `tests/` here and are keyless, model-free and CI-safe:

```bash
./.venv/bin/python -m pytest evals/ -q
```

## The binding-rule set (`binding_rule/`)

`task be:eval:binding-rule -- --passages <dir>` runs the production
`KnowledgeSearch`, cross-encoder included, over every released text of the
Austria bundle (`apps/workspace/config/knowledge-releases`), with each site's
knowledge context built from the bundle's relations the way the BFF builds it,
its edition table included (`release.editions_held`: every edition of a work
that binds somewhere, and each commentary edition with the one it interprets),
and each special part's scope from `configs/knowledge-packs/at-scopes.json` run
on the question's building: a part the facts rule out is dropped, one they do
not settle is marked unsettled, as the chain does once the scopes are published.
`<dir>` holds the texts as the file service cuts them: the ignored
`passage_parity` test in `apps/files/passages` writes one `<name>.law.json` per
PDF (`PASSAGE_MANIFEST`, `PASSAGE_OUT`). Embeddings are cached in `.cache/`, so
a second run costs only the reranks (about $0.004 per 90 searches). It prints
hit@3, hit@6, MRR and the share of questions whose answer reached the reranked
pool, per kind; `--out` keeps every ranking. The requery judge and HyDE stay off,
so a difference between two runs is the ranking's.

## The Qdrant parity harness (`qdrant_parity/`)

```bash
task be:eval:qdrant-parity                           # needs data/oib, Qdrant, OPENROUTER_API_KEY
task be:eval:qdrant-parity -- --embedder hashed      # keyless wiring check; numbers mean nothing
task be:eval:qdrant-parity -- --variants all         # adds the ranking sweep
```

## Install

`uv sync --group dev` installs it editable (CI's path): the root `pyproject.toml` names it
in the dev group with a path source. The dense arm's model is an extra, installed on demand:

```bash
uv pip install -e "evals/oib-retrieval[dense]" # adds sentence-transformers
```
