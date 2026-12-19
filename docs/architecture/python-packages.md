# The libraries under `packages/`

What lives in `packages/`, how each family is installed and tested, and the
producer rules the retrieval plugins follow. The short, act-on-it form is
[`packages/AGENTS.md`](../../packages/AGENTS.md).

## Three families

- **The IFC engine**, `ifc-spatial-py`: the spatial engine over IFC on
  IfcOpenShell, and the one engine. The agent reaches it through
  `packages/agent/src/agent/knowledge/ifc_spatial_client.py` (ADR-0045). It sits
  outside the root uv workspace with its own `uv.lock`, so IfcOpenShell stays out
  of the root lock.
- **The Python packages of the root uv workspace**: `agent`, `knowledge-layer`,
  `public-sources`, `ris-adapter`, `tavily-web-search`.
- **`brand/`**, the shared corporate design. Neither of the above; its
  [`README.md`](../../packages/brand/README.md) is the reference.

## `brand/`

`tokens.json` is the source. `build-tokens.mjs` renders `dist/`, and `sync.mjs`
writes committed copies into `apps/website` and `apps/workspace`, each only its
layer: a token with `"scope": "app"` reaches the workspace only. `--check` fails
on drift and on a file a copy should not hold. `sync.mjs` also writes
`identity.json` into `packages/agent/src/agent/common/` and the product's name
into the literal copies `name-copies.mjs` lists (ADR-0149). The brand rules a
machine can hold run in `scripts/check_brand_rules.mjs`. Brand strings live in
`identity.json` only, the React components in `react/`, AuthKit's stylesheet in
`authkit/` (pasted into WorkOS branding per environment). `mark.svg` and
`build-brand-assets.mjs` render the icons into both apps with `apps/website`'s
sharp; `email-signatures.mjs` writes the founders' signatures from
`identity.json`; `art/riso/` is the riso print kit whose committed outputs are
the app's vignettes.

## The IFC engine

A TypeScript twin, `ifc-spatial`, was deleted on 2026-11-04: it answered nothing
in the product and only cross-checked this engine, and two engines are two
definitions of every operator. The reference numbers it produced stay in
`ifc-spatial-py/tests/test_parity.py` as frozen regressions; its fixtures live in
`ifc-spatial-py/tests/fixtures/`.

**The gate.** CI runs the suite in the `packages` job of
[`ci.yml`](../../.github/workflows/ci.yml), behind a `packages/ifc-spatial-py/**`
paths filter; `CI OK` requires the job. It is its own job because the package's
own `uv.lock` means the backend tier's install cannot run it.

```bash
task pkg:install    # its toolchain; `task setup` does this too
task pkg:test       # pkg:test:py (636 tests, 1m40s on four workers, measured 2026-10-22), then infra:test
```

`task verify` does not run it: it is a per-commit tax on a directory most changes
never touch, and CI pays it on the commits that earn it. The task syncs with
`--all-extras`, not `--extra dev`: pytest is the `dev` extra, and the suite also
collects `test_ids_export.py`, which needs `ifctester` from the `ids` extra. Plain
`uv run pytest` installs neither.

**Measurements.** Every answer goes through `ifc_spatial.envelope`: a provenance
(`declared`, `computed`, `inferred`, `undecidable`), a tolerance and a method on
every measurement, elements by GlobalId, a German `missing.what` and `remedy` on
every refusal, and an exception, never an undecidable, for a GlobalId the file
does not contain. A measurement without provenance is a number the agent cannot
defend, and it is not a citable source.

**Dependencies.** The `shapely>=2.1` floor in `ifc-spatial-py/pyproject.toml` is
for the test suite's GEOS cross-checks, not for the operators (the comment above
the pin names the two functions). `ifc-spatial-py/COVERAGE.md` and `CORPUS.md`
record what the engine actually covers, which is less than the operator list
suggests.

## The Python packages

`agent` (`packages/agent/src/agent`, distribution `agent`) has its suite in
`packages/agent/tests`, which runs in the core suite (`be:test`, with the coverage
gate) beside `tests/`, not in `be:test:sources`; `tests/test_python_packages.py`
knows that.

`knowledge-layer` (ingestion and retrieval), `ris-adapter` (the legal adapter)
and `tavily-web-search` (web search) are agent-runtime plugins. `public-sources`
(legal and geodata sources as configured records over protocol access types and
format engines, ADR-0162) is a library and the sandboxed fetcher, no plugin. A new
country's source is a record under `configs/sources/`, not a package. Each is its
own uv workspace member with its own `pyproject.toml` and tests, installed into
the shared venv.

### Running their tests

`task be:test:sources` runs them, and CI's Backend suites job runs the same task.
Each package is named in three places, because `packages/` also holds the IFC
package, which no glob may catch: the root `pyproject.toml`'s
`[tool.uv.workspace]` members and pytest `testpaths`, and `PY_PACKAGES` in
`taskfiles/backend.yml`. `tests/test_python_packages.py` fails a package listed in
one and not the others. A new package then needs `uv sync --group dev`.

No package carries a `tests/__init__.py`. With one, pytest names its conftest
`tests.conftest`, the same name as the repo's own `tests/` suite, and a run over
both aborts with "Plugin already registered under a different name". A helper a
test needs from another file lives in the package's support package,
`<package>/testing/<package>_testing/`, which pytest's `pythonpath` lists, and is
imported by that name (`from ris_adapter_testing.lookup import LookupHarness`).
`tests/test_test_imports.py` fails a dotted path through a `tests` directory,
because a hyphenated `packages/<distribution>/` has no dotted path. A conftest
only registers fixtures, imported from there.

The run is parallel (`--dist loadfile`), so a test may not write into the
repository or share state with a test in another file;
`test_qdrant_import_boundary.py` plants its offenders under `tmp_path` for that
reason. The Qdrant fixtures and their cost (one payload index per indexed field,
about 300 MiB of storage per empty collection, CI's tmpfs full at about 27
collections) are documented in
`packages/knowledge-layer/testing/knowledge_layer_testing/vector_store.py`, and
`test_vector_store_test_pairs.py` holds one module's pair per process. A test
asserts what our code sends and gets back, not what Qdrant does on its own.
Locally, a run without `QDRANT_TEST_URL` skips them (on CI it fails); a Qdrant
1.19 release binary on port 6333 is enough.

### Registering a plugin

`@register_function` with a `FunctionBaseConfig` subclass, plus a `nat.plugins`
entry point in the package's own `pyproject.toml`, one per module that registers
a tool. A tool on an optional dependency (ifcopenshell, shapely) gets an entry
point of its own rather than importing from a neighbour's `register`, or one
missing extra takes the whole plugin down; `bim_measure` is the worked example.
A tool the UI can toggle is in the `data_sources` registry in
`configs/config_oib_openrouter.yml` (entry shape `DataSourceEntry` in
`agent/common/data_source_registry.py`). A third-party key is read from the tool's
config when the tool is built, so a deployment that does not use the plugin can
still import it. The telemetry `_type`s the shipped YAML names have an entry
point of their own (`packages/agent/pyproject.toml`): when they rode in on
another package's import, `load_config` in a clean interpreter raised
ValidationError and the pod went into CrashLoopBackOff.

### Why a pin is what it is

A dependency line whose bound is not the ordinary floor, with the reason. Move
a pin only with its reason in mind, and change this table with it.

| Package | Pin | Why |
|---|---|---|
| `packages/agent` | `requires-python >=3.14.1` | uv lets a pre-release satisfy `>=3.14`, and on 3.14.0rc2 pydantic passes `typing._eval_type` a keyword that landed after rc2, so every backend test died at import |
| `packages/agent` | `nvidia-nat-langchain[openai]` | every LLM runs as `_type: openai`; `[langchain]` on the meta package is `[all]`, nine provider stacks we never import |
| `packages/agent` | `deepagents` exact, `langchain-modal` with it | every 0.7 patch changed a default, a tool's output or a builder we call; bump on purpose and run `packages/agent/tests/test_deepagents_contract.py` (langchain-modal 0.0.7 needs deepagents >=0.7.32,<0.8) |
| `packages/agent` | `langchain-openai>=1.6.6` | below 1.6.6 a streamed Responses call drops the model's encrypted reasoning items, so every tool round thinks from scratch and nothing fails (a0ec99d2) |
| `packages/agent` | `posthog>=7.59` | 7.59 reads `POSTHOG_RELEASE_ID`, which links an exception to its release |
| `packages/agent` | `py3langid` | a 4 MB pure-Python wheel with its model inside; lingua's wheel is 160 MB and fast-langdetect downloads its model at run time |
| `packages/knowledge-layer` | `regex` direct | `match="regex"` runs a person's pattern under a match timeout, which `re` has not; it was only a transitive of tiktoken |
| `packages/knowledge-layer` | `qdrant-client`, not `llama-index-vector-stores-qdrant` | the llama-index store uses none of the Query API (prefetch, server fusion, `group_by`, server-side BM25) |
| `packages/ifc-spatial-py` | `ifcopenshell` and `ifctester` exact, equal to `uv.lock` | the agent image installs with `uv pip install -e`, which reads this line and never the lock; a range shipped 0.9.0.post1 untested, on which `select_ray` returns a bare SWIG pointer and `clearHeight` raises AttributeError. `ifctester` declares no bound on IfcOpenShell |
| `packages/ifc-spatial-py` | `shapely>=2.1.0` | for the suite: `minimum_rotated_rectangle` and `maximum_inscribed_circle`, the GEOS functions the hand-rolled geometry is cross-checked against, arrived in 2.1.0 |
| `packages/ifc-spatial-py` | `pillow>=10.1`, not cairosvg | `render.plan` needs a raster for the model; cairosvg pulls native cairo and pango into the image, and 10.1 brought `ImageFont.load_default(size=…)`, which removes the system-font dependency |
| `apps/agent-host` | `PyJWT[crypto]>=2.15.1` | the extra is `crypto` (a `cryptography` extra installs nothing); 2.15.1 is the first release clear of the September 2026 advisories |
| `apps/agent-host` | `libpff-python==20260926` | the only reader of ANSI, Unicode and OST archives from a file object; this release is the first with cp314 wheels, so no compiler reaches the image. LGPL-3.0-or-later, used unmodified |
| `apps/agent-host` | `ezdxf` without its PDF backend | that backend needs PyMuPDF, which is AGPL; matplotlib writes the PDF |
| `apps/agent-host` | `mail-parser-reply` exact | its reply and signature rules are what the mail review shows |
| `evals/oib-retrieval` | `dense` and `record` extras | the CI path uses the hashed embedder and a recorded fixture, never a model download or a network call |

### Returning evidence

A producer builds `GroundingHit` records and calls `render_grounding_block`
(`agent/common/grounding_block.py`, ADR-0061). It never writes a document or passage line
itself. Text from outside that a producer prints in its preamble or trailer (a contents
list, a matching line, a file name) goes through `quote()` or `named()`
(`agent/common/quoted_lines.py`): a quoted line starts with `> `, a name stands in double
quotes on one line, and that is what keeps an instruction inside a document or a filed mail
from reading as the door's. A call printed for the reader is built with `door_call()`
(`agent/common/door_calls.py`). Code that looks for a passage's number in rendered text uses
`passage_labels()`. The renderer files the records under the bytes it returns, and
`extract_sources_from_tool_result` reads them back; the printed text alone gives no source.

**A document is stated once.** All its passages stand under one line with its id, title and
facts (where the edition binds, path, document type, version, project), each as `[N] place`
over its quoted text, and the hits without text in one line by place. The text prints no
score, no citation key and no collection: they ride on the record. The one exception is a
collection with limited readers, whose name is how `agent/knowledge/restricted_use.py`
withholds a passage it only has as text. The form in full:
[`backend-deep-dive.md`](backend-deep-dive.md#the-grounding-block-a-record-and-the-text-that-renders-it-adr-0061).

**The family overview.** A query that names a Richtlinie and nothing else returns
the whole family, and nothing else: `norm_registry.family_query_number` detects it,
`read_passage.family_overview` reads one edition of each part the corpus holds (the
one binding at the site or the office's default place, else the newest), and
`ranked_search.RankedSearch` renders their Punkt 0 passages as the only hits, with
no ranked tail and no folders. The trailer (`read_passage.family_lines`) gives each
part's contents to the last Punkt, one `Other edition:` line per other edition
(the Punkte it adds, drops or renumbers by title, then the sub-Punkte under the Punkte
both keep, new, gone, renamed or renumbered, Punkt 0 in the words that differ or else the
call that reads it, the page count against the shown one, what its change list marks new
and changed at every depth when it has one read for marks, and where it binds), and the Erläuterungen, Leitfaden and Änderungen once
under `Read with it`, each by id and title. One dotted number ("OIB 2.2") narrows it to
that part (`family_query_part`), with its own companions, the family's Leitfaden only
when that part's Punkt 0 names one, and a call for the other parts. Every place a note calls an edition binding names its law
(`binding in Wien through WBTV`), from the knowledge context's bindings, which carry
the law's designation. The requery judge does not run on a query whose overview
was built (`search_input["requery_skipped"] = "family"`); a family the corpus
lacks is judged as usual. Membership is derived from what is indexed, never listed.

**The coverage gap.** A ranked search the requery judge found insufficient is
re-read by the `jev` decider after the requery round (`requery.judge_coverage`). A
complete "no" adds a `Coverage: insufficient — …` line
(`GroundingBlock.coverage_gap`) and keeps the pool whole (ADR-0064: a decision
never withholds a passage); anything less claims nothing. A producer says
"insufficient" through that field, never as its own text: the line also says what
it means (`COVERAGE_GAP_LABEL`, `COVERAGE_GAP_NOTE`), which the system prompt no
longer does. The full walk-through is in
[`backend-deep-dive.md`](backend-deep-dive.md#agentic-retrieval-quality-package-adr-0039).
