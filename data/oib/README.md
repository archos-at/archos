# A local copy of the OIB corpus, for the evals and tests

The running platform does not read this directory. Its base corpus lives in
object storage and is uploaded through the platform-admin UI (or
`scripts/upload_oib_corpus.py data/oib`, which sends every PDF in a directory
through the same admin route); see
[`docs/technical-reference/oib-sync.md`](../../docs/technical-reference/oib-sync.md).

What reads `data/oib` is the offline tooling: the retrieval benchmarks
(`evals/oib-retrieval`), the answer-suite census and the filename
tests in `packages/agent/tests/common/test_norm_registry.py`. They need the
Richtlinien PDFs on disk, and the corpus is licensed material that belongs to
whoever operates the platform, so this directory ships **empty**: 71 MB of
binaries in git made every clone pay for documents that change once a year.
Put the PDFs here yourself; those tests skip when there are none.
Every URL is the publisher's own, under `https://www.oib.or.at/wp-content/uploads/`: the 2019 and 2015
editions, RL 6 2025 and RL 1 2019 at its root, and the Mai 2023 editions in `richtlinien/richtlinie_2023/`
(RL 1 2023 and RL 5 2023 also sit at the root, RL 1 as `oib-rl_1_ausgabe_mai_2023_0.pdf`). The platform's
released source record `at-oib` (`access.documents`) lists them; check each file's sha256 against the platform's text of that
manifestation before you measure with it.

`*.pdf` here is gitignored. Do not commit the corpus back.

The filename convention matters: `oib_doc_class` in
`packages/agent/src/agent/common/norm_registry.py` derives a document's class from its
prefix, and `oib_family_member` and `guess_display_title` read the Richtlinie
number from it. Keep the names exactly as oib.or.at publishes them, which is not
one spelling:

| Document | Most parts (2023) | OIB-RL 2.2 |
|---|---|---|
| Richtlinie | `oib-rl_2.1_ausgabe_mai_2023.pdf` | `oib-richtlinie_2.2_ausgabe_mai_2023.pdf` |
| Erläuterungen | `erlaeuterungen_oib-rl_2.1_…` | `erlaeuterungen-zu-oib-richtlinie_2.2_…` |
| Änderungen | `aenderungen_oib-rl_2.1_…` | `aenderungen_oib-richtlinie_2.2_…` |

The other editions a Land still binds keep oib.or.at's names too, which follow
neither column:

| Edition | Published name |
|---|---|
| Ausgabe April 2019 | `oib-rl-2.1-brandschutz-bei-betriebsbauten-2019.pdf` (and RL 2–6 alike); RL 1 is `richtlinie_1_12.04.19_0.pdf` |
| Ausgabe September 2025 | `oib-rl_6_september_2025.pdf` |
| Ausgabe März 2015 | `oib-rl-6-energieeinsparung-und-waermeschutz-2015.pdf` |

`canonical_oib_file_name` (`agent/common/oib_file_names.py`) maps every spelling
onto one before parsing; each of these eleven is a manifestation's `corpusFile`
in `configs/knowledge-packs/at.json`. Tying a passage to its edition by its
file's name is the bridge until retrieval reads the edition from the chunk's
`edition_id`. The
Änderungen documents are change documents (`oib_amendment`, from their name in
`guess_doc_class`): a rule question leaves them out and a question about what
changed between editions brings them first (`knowledge_layer/search/edition_changes.py`).
A new published spelling of one needs `guess_doc_class` to class it as one;
`TestPublishedOibFilenames` in `packages/agent/tests/common/test_norm_registry.py`
checks every name it lists.
