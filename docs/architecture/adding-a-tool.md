# Adding a tool or a data source

A tool is a function the agent can call, registered with the agent runtime (NeMo Agent Toolkit, a third-party library). A data source
is a tool, or a group of tools, that also appears as a toggle in the UI because
it is listed in the `data_source_registry`. Everything below applies to both;
the last sections are only for a data source.

Before adding one, read the principles in
[agent-tool-surface.md](agent-tool-surface.md#1-principles). The agent binds about
twenty tools, and every one is paid for on every call: consolidate what a
person thinks of as one act, and prefer extending an existing tool to adding a
second one beside it.

## A tool does not read intent

The model owns intent, ambiguity and wording. A tool owns authoritative access and deterministic work the model cannot do itself. So a tool takes explicit, typed arguments and never parses a question:

- **No natural-language understanding in a tool.** Never regex a query or instruction for a Land, date, section, year, intent or comparison, and never call a model to choose structured arguments, plan a search for a field, or choose an answer. Normal retrieval over the raw query — embeddings, lexical or hybrid search, reranking, requery, HyDE and query expansion — is allowed: it ranks or widens passages and returns no structured field. Put structured fields in the schema, as enums, lists or canonical ids where the domain allows, and let the model fill them.
- **One validated value, or a refusal naming the candidates.** Resolve a name, alias or id against its source record; an unknown or ambiguous value returns every accepted candidate. Never fall back to guessing from surrounding prose.
- **Defaults come from signed context, not prose.** The project's site, office default, turn's edition binding and session shelf arrive with the call. An explicit argument overrides them; absence has one documented default.
- **Return evidence and deterministic results, never prose conclusions.** Cite verbatim passages, structured records, spans, values and marked flags the model can open. The model judges equivalence, relevance and wording; a tool that says "rewritten" or "drops" has made a judgment it cannot ground.
- **The answer says what the tool provides that the model does not.** If a proposed field or behaviour is only a second guess at the person's intent, leave it out; the model already has the intent in context.

## Where it lives

| It | Put it in | Entry point in |
|---|---|---|
| Retrieves evidence from a corpus or an external service | a Python package under `packages/` ([`packages/AGENTS.md`](../../packages/AGENTS.md#the-python-packages-agent-knowledge-layer-public-sources-ris-adapter-tavily-web-search)) | the package's own `pyproject.toml` |
| Acts on the user's workspace (files, drafts, the model) | `packages/agent/src/agent/tools/` ([its `AGENTS.md`](../../packages/agent/src/agent/tools/AGENTS.md)) | the root `pyproject.toml` |

Copy the closest existing package rather than inventing a shape:
`packages/tavily-web-search/` is the minimal one, `packages/ris-adapter/` has a
client, a cache and tests for each layer.

## A Python package under `packages/`

```text
packages/my-tool/
  pyproject.toml
  README.md
  src/
    __init__.py
    register.py     # the config class and the plugin registration
    client.py       # the implementation, free of runtime imports
  tests/
    conftest.py
    test_client.py
```

No `tests/__init__.py`: with one, pytest names the conftest `tests.conftest`,
the same module as the repo's own suite, and a run over both aborts.

`pyproject.toml` maps the package onto `src/` and declares the entry point the runtime
discovers it by. Without the entry point nothing reports a problem; the tool
just never exists.

```toml
[tool.setuptools]
packages = ["my_tool"]
package-dir = {"my_tool" = "src"}

[project]
name = "my-tool"
requires-python = ">=3.14,<3.15"

[project.entry-points."nat.plugins"]
my_tool = "my_tool.register"
```

List the package in the root `pyproject.toml` (`[tool.uv.workspace]` members and
pytest `testpaths`) and in `PY_PACKAGES` in `taskfiles/backend.yml`; nothing
globs `packages/*`, because the IFC packages there must stay out of this
workspace, and `tests/test_python_packages.py` fails until all three agree.
Then `uv sync --group dev` installs it into the shared venv. Use the venv's interpreter
(`.venv/bin/pytest`), not `uv run`, which resolves an environment without the
workspace packages.

## The registration

`register.py` defines a `FunctionBaseConfig` subclass whose `name=` becomes the
YAML `_type`, and an async `@register_function` that yields a `FunctionInfo`.
`packages/tavily-web-search/src/tavily_web_search/register.py` is the worked example.

- **The description is the contract.** The function's docstring becomes the
  description the model reads; a docstring `Args:` section never reaches it.
  Say what the tool does, when to call it and what it returns, and put
  parameter guidance in the description or in the schema (a `Literal` for fixed
  values). A rule about how the tool is used goes here too, not in the prompt
  (ADR-0060).
- **Secrets come from config or the environment at registration time**, never
  from a module-level `os.environ` read at import, which fails the plugin's
  import on a deployment that does not use it. When the key is missing, yield a
  stub that returns a clear error string rather than raising.
- **Never raise from the tool.** Return the failure as text the model can act
  on, naming the next call where there is one.
- **Evidence goes through the grounding block.** A tool whose results an answer
  may cite builds `GroundingHit` records and calls `render_grounding_block`
  (`packages/agent/src/agent/common/grounding_block.py`, ADR-0061). It never writes
  document or passage lines itself, and any other text from outside goes through `quote()` or
  `named()` (`packages/agent/src/agent/common/quoted_lines.py`).
- A new kind of evidence is a `SourceKind`, added in
  `packages/agent/src/agent/common/source_kinds.py` only; the `vocabularies` hook
  generates the UI's copy (the rule in
  [`code-conventions.md`](../contributing/code-conventions.md#rules-that-span-services)).

## Binding it to an agent

Add an instance under `functions:` in `configs/config_oib_openrouter.yml`, then
name that instance in the `tools:` list of each agent that should have it:

```yaml
functions:
  my_tool_instance:
    _type: my_tool        # the config class's name=
    max_results: 10

  shallow_research_agent:  # the agent
    tools:
      - my_tool_instance

  deep_research_agent:
    tools:
      - my_tool_instance
```

Both agents pin an explicit `tools:` list, so a tool missing from it is not
bound, data source or not. Inheriting every registry tool happens only when an
agent's list is empty, and neither shipped agent's is.

## Making it a data source

Add an entry to `data_sources.sources` in the same config. The fields are
`DataSourceEntry` in `packages/agent/src/agent/common/data_source_registry.py`:

```yaml
functions:
  data_sources:
    _type: data_source_registry
    sources:
      - id: my_source
        name: "My Source"
        description: "What it retrieves."
        default_enabled: true
        tools:
          - my_tool_instance
```

- `GET /v1/data_sources` serves the list and the UI renders the toggles from it;
  no frontend change is needed for a plain source.
- List every tool name a result can arrive under. `get_source_id_for_tool` maps
  a result back to its source, and a result it cannot map is never captured as
  a citable source.
- `always_on: true` keeps the source on in every conversation: a selection that
  leaves it out switches only the other sources off. The project's documents
  (`knowledge_layer`) are such a source, because the UI shows them as always on
  and a list that missed them silently stopped a project chat from reading its
  own files (#1748). `unavailable_source_ids` in
  `packages/agent/src/agent/common/data_sources.py` is the one place that decides
  what a conversation has, for the chat's refusal and a run's tool list alike
  (`packages/agent/tests/common/test_project_knowledge_always_on.py`).
- A conversation that switches the source off does not unbind the tool on
  the agent: the call is refused with one sentence the model can repeat, so the
  tool payload and its prompt-cache shard stay the same
  (`packages/agent/src/agent/common/data_sources.py`). Deep research drops the tool
  instead, because its workers have no point at which to refuse.

## Verifying it

```bash
.venv/bin/pytest packages/my-tool/tests -q  # the package
task be:test:sources                       # every Python package, as CI runs it
task be:lint
```

Unit-test the client with mocked I/O, and cover both the configured path and
the missing-key stub. Then run the agent on a question that needs the tool. A
new retrieval tool changes what shapes an answer, so the answer suite runs
before and after (the obligation in [`obligations.md`](../contributing/obligations.md));
the rest of the bar is the
[definition of done](../contributing/definition-of-done.md).
