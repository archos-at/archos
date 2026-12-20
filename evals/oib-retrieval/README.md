# OIB Retrieval Evaluation Harness

The gating instrument for the retrieval programme: nothing in retrieval can be tuned before
there is something that says whether a change helped. This is that something.

It exists to be **honest before it is impressive**. Each section below states what it
measures, what it does not, and how far the number may be carried.

## What is measured, and how far each number goes

| # | Measurement | Needs a key? | What it is worth |
|---|-------------|--------------|------------------|
| 1 | **Structural retrievability** — what fraction of the 946 indexed Punkte survive each chunking strategy as a citable unit | no | **Fully real, absolute.** No model of any kind is involved. It is a property of the corpus and the chunker, and it decides whether a citation can ever be precise. |
| 2 | **Lexical-channel recall** — recall@k / nDCG@k / MRR through `agent.common.german_text` over the real corpus | no | **Real for the shipped analyzer.** German numbers are that channel's recall. English numbers are real too, and near zero: the channel is monolingual *by construction* (see that module's docstring). |
| 3 | **Dense channel** — `--embedder hashed` or `--embedder e5` | no | `hashed`: **wiring only**, see below. `e5`: **real but relative only**, see below. |
| 4 | **Hybrid** — dense fused with lexical through the production `reciprocal_rank_fusion` and `_merge_results` | no | Inherits the dense arm's caveat; the *delta* against dense-alone is the number the fusion work is judged on. |

### The dense arm's two embedders, and why both exist

`--embedder hashed` is a deterministic projection of the German analyzer's lexemes into a
512-dim unit vector. It has **no semantics at all** — it cannot connect "escape route" to
"Fluchtweg" — and its numbers exist to prove the pipeline runs end to end and that the
metric code is exercised. It is the CI path: no download, no key, no network. **A number
from the hashed embedder is never a retrieval-quality result.**

`--embedder e5` runs `intfloat/multilingual-e5-small` (384-dim) locally, with the
`query: ` / `passage: ` prefixes the model requires. This is a **real measurement of that
model**. It is a legitimate instrument for the *relative* comparisons this harness exists
for — page-cut vs Punkt-cut chunking, German vs English, dense vs hybrid — because both
sides of each comparison see the same model, so the difference is a property of the corpus,
the chunking or the query language.

**It is not production's embedder.** Production embeds with `openai/text-embedding-3-large`
through OpenRouter. No number here is a claim about production's absolute recall, and the
runner prints that caveat above every dense line.

One asymmetry the e5 arm introduces and the runner quantifies per arm: e5 accepts 512
tokens, while the page-cut chunks are built for a 1024-token budget, so a large share of
them are truncated before embedding and their tail is invisible to the model. The Punkt-cut
chunks are mostly short enough not to be. **That handicaps the page arm under this model in
a way production's 8191-token embedder would not**, so the e5 chunking A/B overstates the
Punkt arm's margin by an amount the printed truncation share bounds. The structural table
(section 1) carries the same conclusion with no model involved at all, which is why it, not
the dense A/B, is the load-bearing evidence for the chunking change.

### What is NOT measured here, at all

* **Production's retrieval quality.** That needs `OPENROUTER_API_KEY` / `EMBED_API_KEY`
  and a populated Chroma collection. Everything here runs against a freshly built in-memory
  index.
* **Chroma's approximate-nearest-neighbour recall.** The dense arm here is exact brute-force
  cosine. Production's HNSW loses a little more; how much is not measured and is not
  claimed to be zero.
* **Reranking.** `rerank_llm` / `reranker_provider` sit downstream of everything measured
  here and need a key.
* **Postgres `ts_rank`.** The lexical arm runs `german_text`'s SQLite-path analyzer
  (`analyze`, i.e. fold + tokenize + the Python stemmer). On Postgres the real Snowball
  stemmer runs and `ts_rank` orders the hits. The lexeme *selection* is identical (the same
  `select_terms` document-frequency ceiling, and `tsquery_for` builds the exact string
  Postgres would be handed); the ranking within the matched set is not.
* **Answer quality.** Retrieval can be perfect and the answer still wrong. The runtime evaluator
  in `evaluator.py` scores the *citations an answer wrote*, which is the other half, and it
  needs a real workflow run.

## The golden set

`fixtures/oib_retrieval_golden.json` — 52 entries covering 25 information needs.

* **Labels are Punkte, not chunks.** Each entry names `(richtlinie, punkt, grade)`; the
  loader expands those into the `(file_name, page)` units retrieval returns, through the
  committed `fixtures/clause_index.json`. This is why the same golden file scores both
  chunking arms without relabelling.
* **Grades are 3 / 2 / 1**: 3 = this Punkt states the answer; 2 = the answer is wrong or
  incomplete without it; 1 = context an expert would want beside it. nDCG uses the
  exponential gain `2**grade - 1`.
* **Questions come from the repo's own taxonomy**, not invented: `contracts/cards/schemas.json`
  card descriptions name a question class *and* its Richtlinie, `packages/agent/src/agent/cards/card_examples.py`
  `CARD_EXAMPLES` carries Punkt-level references, `apps/workspace/bff/project-profile/intake-definition.ts`
  supplies the intake vocabulary, and `configs/norms/at/registry.yml` marks what is corpus
  and what is a RIS pointer. Every entry's `provenance` names which.
* **Every German question has an English sibling with IDENTICAL qrels.** The requirement is
  that English perform as well as German; identical expected output means any measured gap
  is a retrieval defect and cannot be argued away as a labelling artefact. The English
  wordings are how a fire engineer would ask, not word-for-word translations. The loader
  refuses to run if a pair's qrels ever diverge.
* **Should-refuse cases** (`relevant: []`) ask things the corpus provably does not contain
  (tax law; Vienna's Bauordnung setback; the Garagengesetz parking count — all RIS pointers
  in `registry.yml`, not corpus). They are scored on `fill_rate`: a value of 1.0 means the
  retriever fills `top_k` regardless, i.e. there is no abstention path and the answer
  generator is handed confident-looking irrelevant context. That is the highest-consequence
  failure mode in a legal product and it is invisible to recall and nDCG, which are 0.0
  either way.
* **Forbidden-hit rule.** `aenderungen_*` are change logs describing what moved between
  editions; their sentences read exactly like requirements, so a hit there is a wrong answer
  wearing a correct-looking citation. `forbidden_rate` is reported on the **unfiltered**
  ranking on purpose — production leaves change documents (`doc_class` `oib_amendment`) out
  of a rule question at query time, so with that filter applied the rate is structurally
  zero and would tell nobody whether every change document is still classed as one.
* **German morphology variants** of one need (`Fluchtwegbreite` / `Breite des Fluchtwegs` /
  `nutzbare Breite`) carry identical qrels. `german_text` documents that neither backend
  splits closed compounds; these three wordings turn that documented limitation into a
  measured spread. They are excluded from the language-parity aggregate so a wording effect
  is never reported as a language effect.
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

Baseline (2026-09-03):

| cohort | `recall@k` (deterministic) | `vector@k` (recorded) |
|---|---|---|
| overview | 0.150 | **0.933** |
| exact-id | 0.700 | **1.000** |
| paraphrase | 1.000 | **1.000** |

The overview cohort is unserved *by the deterministic channels* and answered by
the vector channel. It is **not** a "vector-only failure class" — that was an
assumption, and when it was finally measured it turned out to be backwards. The
same measurement retires the "literal filenames score ~0 until a filename-aware
lookup exists" gap: the filename is in the embedded text on purpose
(`EMBED_EXCLUDED_METADATA_KEYS` keeps `file_name` because "those are what users
actually ask by"), so the vector channel already serves them.

Two guards exist because recall alone could not catch what happened here. A
change once widened the exact channel to a term matching most of the corpus and
read as overview 0.150 → 0.583. The six "oib N" questions had produced ONE
ranking between them, so the "lift" was only where each question's labels fell
in it, and reordering the fixture moved it to 0.750.

* the overview `recall@k` assert is a **ceiling**, not a floor. A lift there is
  a claim to be argued, not a pass.
* **distinguishability**: the six "oib N" questions must not share one ranking.
  One ranking for many questions means the corpus was returned, not searched.

Re-record the vector fixture when the embedding model, the corpus or the
questions change. The golden test pins the recorded model against the deployed
one, so a stale fixture fails CI rather than scoring the wrong embedder.

Item 14 (HyDE-as-channel, experiment, default off) is measured here as
`overview.run(..., hyde_drafter=...)`: for the identifier-free queries the
draft is ranked through the draft's deterministic channels and fused beside
the original via the production RRF. Measured 2026-09-03 with no draft model
in the loop (fail-open): on is byte-identical to off on all three cohorts —
no lift, no regression — so the channel stays off. A lift claim needs
RECORDED drafts from the real draft model (never hand-written passages);
`evals/oib-retrieval/tests/test_oib_hyde.py` pins the gating, the fail-open identity,
and the fusion order. See that module's docstring for what the on-mode can
and cannot measure (no dense arm offline).

## Layout

| Path | Purpose |
|------|---------|
| `src/oib_retrieval/metrics.py` | PURE. `recall_at_k`, `precision_at_k`, `ndcg_at_k`, `mrr`, `forbidden_rate`, `fill_rate`. No agent runtime, no chroma, no network, no I/O. |
| `src/oib_retrieval/qrels.py` | PURE. Golden schema, loader, and the Punkt → `(file_name, page)` expansion. Strict: an unresolvable label raises. |
| `src/oib_retrieval/corpus.py` | Extraction (via the production `_extract_text_from_pdf`) and the two chunking arms; reads production's `top_k` / diversity cap / exclusion list from `configs/config_oib_openrouter.yml`. |
| `src/oib_retrieval/structure.py` | The structural before/after. |
| `src/oib_retrieval/lexical.py` | In-memory inverted index built from `agent.common.german_text`. |
| `src/oib_retrieval/dense.py` | `HashedEmbedder` (CI) and `E5Embedder` (gated), plus exact cosine search. |
| `src/oib_retrieval/citations.py` | PURE. Parses `file.pdf, p.N` out of an answer. |
| `src/oib_retrieval/runner.py` | Drives everything and prints the report. |
| `src/oib_retrieval/evaluator.py` | Agent-runtime `EvaluatorInfo` wrapper (citation scoring). |
| `src/oib_retrieval/register.py` | Plugin entry point (see `pyproject.toml`'s `[project.entry-points."nat.plugins"]`). |
| `fixtures/clause_index.json` | Ground truth: 946 Punkte across 12 Richtlinien. **Committed; never regenerated by this harness** — a ground truth that moves with the thing it measures is not one. |
| `fixtures/oib_retrieval_golden.json` | The 52 golden entries. |
| `src/oib_retrieval/qdrant_parity/` | The Qdrant retrieval gates and the ranking sweep (`task be:eval:qdrant-parity`). See below. |
| `src/oib_retrieval/binding_rule/` | The binding-rule set's search over the released texts (`task be:eval:binding-rule`). See below. |
| `fixtures/binding_rule_questions.json` | Its questions, the clause that answers each per site, and the invented project documents. |
| `fixtures/qdrant_lexical_hard_cases.json` | The G1b hard cases (`§`, Punkt numbers, ALLCAPS codes, compounds, ß/umlaut), each with a regex oracle over the chunk text. |
| `.cache/` | Extracted-page cache and the parity run's embedding cache (gitignored, regeneratable). |

Fixtures live in `fixtures/`, not `data/`, because `evals/*/data/` is
gitignored for large downloaded datasets.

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

The structural arm is also the **regression gate** CI runs on every change to the
chunker, the German analyzer, the harness or the corpus (`task be:eval:retrieval`,
the `retrieval-eval` job): `--fail-below 95` fails the build when the Punkt arm's
citable-unit share drops under 95%. The measured baseline on the current corpus is
98.3% (`punkt` arm, 744 of 744 located leaf Punkte), against 5.2% for page cutting.

The offline unit tests live in `tests/` here and are keyless, model-free and CI-safe:

```bash
./.venv/bin/python -m pytest evals/ -q
```

## The binding-rule set (`binding_rule/`)

Does a plain question ("Fluchtweglänge GK 4", "Mindesthöhe Geländer Balkon")
return the clause that binds at the site, or a note, another edition or a
special part instead? `fixtures/binding_rule_questions.json` holds 72 questions,
each asked at a site where the April 2019 guidelines bind (AT-6) and one where
the May 2023 ones do (AT-9, guideline 6 of 2025): rules, questions that name a
special part (OIB-RL 2.1 to 2.3, `special_part`), definitions, explicit
questions about the Erläuterungen, "why" questions only the notes answer,
questions naming another edition, questions about invented project
documents that sit in the same search, and questions about what changed between
editions ([below](#change-questions)). A label is `<edition key>#<clause id>`; a
question's `building` gives the project's facts (`escape_level_m`, `uses`).

The measurements below were recorded across earlier ranking iterations; the
current code keeps the binding-editions second search and `binding_editions_first`
only, and the query-driven scope, change-question, note-rule and special-use
helpers named in the history have been removed.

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

Measured on 2026-12-17, `top_k` 16, before and after the base collection was
searched a second time inside the binding editions and their notes and the
binding edition's text was put ahead of the editions beside it ("returned" is
the share whose answer is among the 16 hits):

| questions | n | returned | hit@3 | hit@6 | MRR |
|---|---|---|---|---|---|
| rule | 48 | 0.90 → 0.98 | 0.58 → 0.79 | 0.79 → 0.79 | 0.433 → 0.599 |
| definition | 8 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.875 → 0.938 |
| notes | 10 | 1.00 → 1.00 | 0.70 → 1.00 | 1.00 → 1.00 | 0.487 → 0.700 |
| reason | 6 | 1.00 → 1.00 | 0.33 → 0.83 | 1.00 → 1.00 | 0.264 → 0.431 |
| other edition | 2 | 0.50 → 0.50 | 0.50 → 0.50 | 0.50 → 0.50 | 0.250 → 0.250 |
| project | 16 | 1.00 → 1.00 | 0.88 → 1.00 | 1.00 → 1.00 | 0.900 → 0.938 |

The reordering alone reached rule hit@6 0.85 but returned the rule for 45 of 48
questions; the second search returns it for 47 and moves three escape-route
answers from rank 5 or 6 to rank 8 or 10. Searching the binding editions without
their notes returned all 48 but pushed the notes of the binding edition out of
the pool (notes 0.90, reason 0.83 returned), so the notes are searched with them.

Measured on 2026-12-18 with the scopes, `top_k` 16, before and after a special
part whose scope the building does not settle went behind the general part, its
notes with it, kept its best passage at the end of the hits, and the binding
rule came just before its own note:

| questions | n | returned | hit@3 | hit@6 | MRR |
|---|---|---|---|---|---|
| rule | 56 | 0.93 → 0.96 | 0.68 → 0.80 | 0.68 → 0.96 | 0.521 → 0.643 |
| special part | 10 | 0.70 → 0.80 | 0.70 → 0.50 | 0.70 → 0.50 | 0.283 → 0.474 |
| definition | 8 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.938 → 0.938 |
| notes | 10 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.700 → 0.800 |
| reason | 6 | 1.00 → 1.00 | 0.83 → 0.83 | 1.00 → 1.00 | 0.431 → 0.431 |
| other edition | 2 | 0.50 → 0.50 | 0.50 → 0.50 | 0.50 → 0.50 | 0.250 → 0.250 |
| project | 16 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.938 → 0.938 |

"Fluchtweglänge GK 4" moved from rank 13 (2019) and absent (2023) to rank 1 and
2; "Wie lang darf ein Fluchtweg sein?" from 13 to 4. What it still misses:
"Fluchtweglänge Hochhaus" names OIB-RL 2.3 only by the word people use for its
buildings, which went from rank 2 and 3 to 12 and 11. With "Hochhaus" as the 2.3
editions' `scopeTerms` (quoted from the Erläuterungen zu OIB-RL 4, 2023: "Bei
Hochhäusern …"), measured 2026-12-18 with the change questions in the run, it is
at rank 1 and 2, special part hit@3 is 0.70 and MRR 0.590, and every other row
keeps its hit@3 and hit@6. "Fluchtweglänge
Gebäudeklasse 4" did not bring OIB-RL 2 Punkt 5.1.1 into the pool at all.

Measured on 2026-12-19 with the scopes and the change questions, `top_k` 16,
before and after the pool got the binding sub-clause each note in it explains
and the opening sub-clause of a Punkt two of whose sub-clauses are there
(`search/note_rules.py`), and a heading or a list of table captions with no
text went behind every passage with text:

| questions | n | returned | hit@3 | hit@6 | MRR |
|---|---|---|---|---|---|
| rule | 62 | 0.97 → 1.00 | 0.82 → 0.97 | 0.97 → 1.00 | 0.670 → 0.718 |
| special part | 10 | 0.80 → 0.90 | 0.70 → 0.70 | 0.70 → 0.80 | 0.590 → 0.625 |
| definition | 8 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.938 → 0.938 |
| notes | 10 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.800 → 0.800 |
| reason | 6 | 1.00 → 1.00 | 0.83 → 0.67 | 1.00 → 1.00 | 0.431 → 0.333 |
| other edition | 2 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 1.000 → 1.000 |
| project | 16 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 0.938 → 0.938 |
| change | 26 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 1.000 → 1.000 |

"Fluchtweglänge Gebäudeklasse 4" went from absent to rank 3 at both sites,
behind 5.1.4 and with 5.1.1 to 5.1.5 in the top 8. The other escape-route
questions moved from rank 3 to 6 to rank 2. What it costs: an opening or a
fetched rule stands between the first hit and the next answer, so "lichte
Breite Wohnungseingangstür", two "why" questions and "Fluchtweglänge Hochhaus"
(2023) lose one or two ranks, and "Fluchtweglänge" asked for a building whose
escape level puts it under OIB-RL 2.3 (2019) drops from rank 16 out of the hits. Without the scopes, as on a deployment where they
are not published, the question still finds OIB-RL 2.3 4.1.x first, with 5.1.1
at rank 9 instead of absent.

Measured on 2026-12-19 with the scopes, `top_k` 16, before and after the text
parts of a cut clause joined its best-ranked part, a rule the per-document cap
dropped went back just before its note, and a clause named by number came
first: every hit@3 and hit@6 stays, and rule MRR stays at 0.718. Project MRR
goes 0.938 → 0.917, because the RL 6 4.4.1 table hit brings its sentence in
"U-Wert der Außenwand laut Bauteilkatalog" (2 → 3). "Fluchtweglänge" for a
building under OIB-RL 2.3 (2023) loses its answer from rank 14 (special part
returned 1.00 → 0.90, MRR 0.632 → 0.625). The labels name one passage per
question, so what the change is for is counted apart, over the 131 questions
that do not ask for the notes: a note in the hits with the text of its rule
nowhere above it (a rule that is only a bare heading, such as RL 4 4.2, is
not counted), 105 times in 64 questions before and 13 times in 8 after (top
6: 7 in 2, then 6 in 1); without the scopes 83 in 48, then 15 in 7 (top 6: 7
in 2, then 8 in 2). Without the scopes every row keeps its hit@3 and hit@6
too, and the scopes alone take rule hit@3 from 0.74 to 0.97 and MRR from
0.626 to 0.718, on develop and on this change alike.

With the change questions below in the same run (2026-12-18), every one of these
rows keeps its rank, the three rule questions about "Änderungen an bestehenden
Gebäuden" find their rule at rank 1 or 2 (rule hit@3 0.82, MRR 0.670 over 62),
change hit@3 is 1.00 (MRR 0.910), and no change document ranks above an answer.

### Change questions

The set also asks 13 questions about what changed in an OIB-Richtlinie between
editions (kind `change`, RL 1 to 6, the 2.x parts and the Begriffsbestimmungen;
one in English, one naming no year), each at both sites, and three rule
questions that say "Änderungen an bestehenden Gebäuden" without asking about an
edition. The change documents of `change_documents` (the `aenderungen_*` texts
as the file service cut them, without an edition) sit in the same search. A
change question's answer is any passage of the change document of the
Richtlinie it names, scored by document (`<file name>#`). The last column,
"change document above", is the share of the other questions whose first
change-document passage ranks above their answer, or comes back without it.

Measured on 2026-12-17, `top_k` 16, before (production leaving every
`aenderungen_*` file out by name), with the change documents searched like any
other text, and after (`search/edition_changes.py`: left out of a rule
question; a change question reads them, searches them on their own and within
the change documents of the Richtlinie it names, and puts those first):

| questions | n | change hit@3: before / open / after | MRR: before / open / after | change document above: before / open / after |
|---|---|---|---|---|
| change | 26 | 0.00 / 0.04 / 1.00 | 0.000 / 0.042 / 0.910 | – |
| rule | 54 | – | 0.607 / 0.568 / 0.607 | 0.00 / 0.26 / 0.00 |
| notes | 10 | – | 0.700 / 0.683 / 0.700 | 0.00 / 0.10 / 0.00 |
| reason | 6 | – | 0.431 / 0.347 / 0.431 | 0.00 / 0.67 / 0.00 |
| project | 16 | – | 0.938 / 0.917 / 0.938 | 0.00 / 0.12 / 0.00 |

Searched like any other text, the change documents of the Begriffsbestimmungen
and the Zitierte Normen answered most change questions, and a change document
came above the rule for a quarter of the rule questions; that is why the
question decides. Its word list reads every question of the set the way
their kind says (`test_binding_rule_set.py`). The change documents print their
changes in colour. The file service keeps those colours as `change_marks` on each
passage, and a quote shows them as `[+…+]` (content) and `[~…~]` (editorial);
a table keeps them cell by cell, and deleted text is not in the list at all
([how](../../docs/technical-reference/document-ingestion.md#how-a-read-is-cut-into-passages)).
A change answer leads with a line that says what the change list is
(`edition_changes.changes_lead`): for a named Richtlinie its own change list
(ahead of its Leitfaden's, unless the question names the Leitfaden), what its
marks mean and the `passage-read` call with `changes: true` that returns only
them; for a question naming none, the change lists found and the call that
narrows to one. Each change document's line reads `a change list against
Ausgabe April 2019, not law`. A list read before the marks were kept says
instead that the PDF marks its changes in blue and green and that the marks
are not in this text, and its lead gives the family search that sets both
editions' outlines side by side.

The last three columns of the table read the marks and the titles: the share
of the first six hits that are change-list passages with a content mark, the
share that are change-list passages read for marks and holding none
(unchanged text), and, of the questions that name an OIB-Richtlinie, the
share whose hits hold a base passage of a document whose title names only
other Richtlinien. The marks come from the cut (`passage_parity` writes each
passage's `changes`), the titles from the release bundle's `displayTitle`,
the way the metadata store gives them in production.

Measured on 2026-12-19, `top_k` 16, the change documents cut with their marks,
before and after a change question fetched every marked passage of its
Richtlinie's change list and dropped the unchanged ones, a question naming a
Richtlinie left out the passages of the others (`search/guideline_scope.py`),
and a question naming a work and the year of one of its editions searched
that edition and put it first (`binding_edition.named_editions`):

| questions | n | hit@3 | MRR | content-marked in top 6 | unmarked in top 6 | another guideline |
|---|---|---|---|---|---|---|
| change | 26 | 1.00 → 1.00 | 0.955 → 1.000 | 0.11 → 0.81 | 0.53 → 0.00 | 0.79 → 0.00 |
| rule | 62 | 0.82 → 0.82 | 0.670 → 0.670 | 0.00 → 0.00 | 0.00 → 0.00 | 1.00 → 0.00 (2) |
| special part | 10 | 0.70 → 0.70 | 0.600 → 0.606 | – | – | 0.00 → 0.00 (2) |
| notes | 10 | 1.00 → 1.00 | 0.800 → 0.800 | – | – | 1.00 → 0.00 (4) |
| other edition | 2 | 0.50 → 1.00 | 0.250 → 1.000 | – | – | 0.50 → 0.00 (2) |

The number in brackets is how many questions of that row name a Richtlinie. A "–" is not measured: the row has no change list read for marks, or no
question naming a Richtlinie, or a run without the titles; it is never counted as 0.
Every other answer keeps its rank, definitions, reasons and project questions
included. "Welche Begriffsbestimmungen der OIB-Richtlinien wurden 2023
geändert?" moved from rank 2 and 3 to 1 once each change list was fetched on
its own and read in order. The pool is not deterministic at its edge: runs of
the same code put "Fluchtweglänge OIB-RL 2.3" at rank 2 or 3, as one passage
at the cut-off (OIB-RL 2.3 Punkt 3.1.2 or OIB-RL 2 Punkt 5) enters the rerank
or not. The two other-edition questions name an edition that does not bind at the
site: "Fluchtweglänge OIB-Richtlinie 2 Ausgabe 2023" at a 2019 site came back
without its answer and now has it at rank 1, "Geländerhöhe OIB-Richtlinie 4
Ausgabe 2019" at a 2023 site moved from rank 2 to 1. A change list with fewer
than six content marks fills the rest with its editorial ones (OIB-RL 1 marks
none in content, its Leitfaden 18), so the share stays below 1. Before, the
RL 2 change answer held the Erläuterungen zu OIB-RL 1 and 6 among its hits.

Measured again on 2026-12-19, once the site context carried the BFF's edition
table, before and after a named edition was also looked up there and the work
the question names best won (`binding_edition.named_editions`). The third
other-edition question, "OIB-Richtlinie 2 Erläuterungen Ausgabe April 2019
Fluchtweg" in Wien, names a commentary that has no use there; its "Zu Punkt
5.1.1" was not among the hits and is now at rank 1:

| questions | n | hit@3 | MRR |
|---|---|---|---|
| other edition | 3 | 0.67 → 1.00 | 0.667 → 1.000 |

Every other row stays, special part within the noise named above.

## The Qdrant parity harness (`qdrant_parity/`)

The retrieval gates of
[design doc §10](../../docs/architecture/qdrant-retrieval-design.md#10-spike-gates-before-anything-is-built),
re-runnable after any change to ranking, the BM25 input or the collection shape.
Unlike everything above, it runs the store, not a model of it: the Punkt-arm corpus
is embedded once with the production embedder (through `make_embed_model`, cached),
written into Qdrant through the vector store's own `write_chunks`, and read through
`LlamaIndexRetriever._retrieve_sync` and `_find_text_sync`, with the query vectors
pre-cached so no embedding sits inside a timed call.

Chroma left the stack in one change (ADR-0115), so its path cannot be run again.
Every section that once compared against it prints the Chroma path's numbers from
the final gate run beside Qdrant's (`qdrant_parity/baseline.py`, sourced from the
gate report). They describe the production-embedder run on this corpus; the report
says so when a run is not that one.

| Section | Measures, against | Gate |
|---|---|---|
| Lexical, golden + hard cases | Qdrant server BM25 alone, against the Postgres German mirror's recorded numbers | G1b |
| Exact mode | Qdrant `find_text` against a full regex scan of the corpus (what Chroma's `$regex` was), and the phrase index alone (Q3) | G1b |
| Hybrid | the full per-collection retrieval at depth 60, golden + overview + hard cases, against the Chroma path's recorded numbers | context for G1 |
| Latency | the same calls, timed over `--rounds` passes | G2 |
| Dimension | exact cosine at 3072 vs 1024 (truncated, renormalised), and Qdrant HNSW float vs TurboQuant 4-bit at both | G6 |
| Ranking sweep (`--variants`) | every `search.Ranking` variant on the same collection, per question, against a baseline measured first and last | none; adoption is a person's call |

```bash
task be:eval:qdrant-parity                           # needs data/oib, Qdrant, OPENROUTER_API_KEY
task be:eval:qdrant-parity -- --embedder hashed      # keyless wiring check; numbers mean nothing
task be:eval:qdrant-parity -- --variants all         # adds the ranking sweep
```

Its own tests: `evals/oib-retrieval/tests/test_qdrant_parity.py` (offline: fixture, scores,
gate bounds, the reference numbers against the gate report, the regex scan) and
`packages/knowledge-layer/tests/test_qdrant_parity_harness.py` (the whole run on a
synthetic corpus against `QDRANT_TEST_URL`, which CI provides). The last run's
numbers: [`docs/audit/qdrant-gates-2026-10.md`](../../docs/audit/qdrant-gates-2026-10.md).

## Install

`uv sync --group dev` installs it editable (CI's path): the root `pyproject.toml` names it
in the dev group with a path source. The dense arm's model is an extra, installed on demand:

```bash
uv pip install -e "evals/oib-retrieval[dense]" # adds sentence-transformers
```

It is a path source, deliberately **not** a `[tool.uv.workspace]` member. That was tried
and reverted, on measurement: `uv` locks every extra a workspace member declares, so it
pulled `torch`, `transformers` and the NVIDIA CUDA wheels into `uv.lock` (+400 lines) and
**downgraded `tokenizers` 0.23.1 → 0.22.2 for the whole workspace**, including the
deployed backend. A path source locks only what the dev group asks for, and the backend
image's `uv sync --all-packages` never needs `evals/` in its build context.

### The runtime evaluator is registered but not yet driven by a config

`register.py` / `evaluator.py` expose `oib_retrieval_citation_evaluator` through the
`nat.plugins` entry point, and it is unit-covered offline. There is deliberately **no**
`configs/config_oib_retrieval_eval.yml` yet: `nat eval` needs a dataset in its own
`{question, expected_output}` shape plus a workflow to run, and both need
`OPENROUTER_API_KEY`. Writing a config that cannot be executed here would be a file that
looks wired and is not. To wire it:

1. export `fixtures/oib_retrieval_golden.json` to an agent-runtime eval dataset — one row per entry
   with `input` = `question` and `expected_output` = `{"relevant": [...]}` (the evaluator
   reads exactly that key);
2. write a `nat eval` config that runs `chat_deepresearcher_agent` (the deleted
   `oib_compliance` suite's `config_oib_compliance_eval.yml` in git history is a worked
   example), point `eval.general.dataset` at the export and name
   `oib_retrieval_citation_evaluator` as its evaluator;
3. run it with a key.

## How to read a regression

* **Structural numbers moving** means the chunker changed. Nothing else can move them.
* **Lexical recall moving with structure unchanged** means `german_text` changed — the
  stemmer, the tokenizer or the document-frequency ceiling.
* **Dense moving with the same embedder flag** means the chunk text changed (breadcrumbs,
  metadata prefixes, furniture stripping).
* **The de/en delta widening** is the language-parity requirement regressing. It cannot be a
  labelling artefact: the siblings' qrels are asserted identical on every run.
* **`fill_rate` on the should-refuse cases at 1.0** is not a regression — it is the standing
  state of the system, and it will stay 1.0 until something is built that can abstain.
  The coverage signal `knowledge_search` has (the live decider reads the pool after the
  requery round and, on a complete "no", adds a `Coverage: insufficient` line) states the
  gap without shrinking the pool, so this number stays 1.0 by design; the answer suite is
  where the abstention shows.
