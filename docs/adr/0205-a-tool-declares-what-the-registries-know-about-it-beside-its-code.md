---
status: accepted
date: 2026-12-01
decision-makers: product owner (Matthias)
consulted: Grid engineering
informed: everyone who adds or changes a tool the agent binds
---

# A tool declares what the registries know about it, beside its code

## Context and Problem Statement

Adding `present_draft` (#2133) touched about ten places by hand: the NAT registration, three lists in
`configs/config_oib_openrouter.yml` (the function entry, the chat agent's `tools:`, `execute`'s callable
`tools:`, since replaced by a refusal set in `code_tools`), `_ACTION_KEYS` in `common/tool_calls.py`, a constant and a row in `common/status_keys.py`,
`WRITE_TOOL_BASENAMES` in `common/steering.py`, `TOOL_CONTEXT_REQUIREMENTS` in `project_context.py`,
`NOT_SOURCES` in a test, `AFTER_THE_RUN` in `tools/execute/code_tools.py`, the UI's
`executed-steps.ts` and `turn-event-keys.ts`, and the per-tool row in
`test_collection_read_inventory.py`. That last one was missed: the branch went up with
`test_every_registered_tool_is_classified` red. Each list exists because of a real bug (a tool with
no status line, a tool's output counted as evidence, a write a steer did not hold, a tool the job
worker could not serve), so every guarantee had to stay; only the copies had to go.

## Decision Drivers

* Adding a tool should mean writing the tool, and nothing a reviewer has to remember.
* A missing fact must fail where the tool is written, not in a spec three folders away.
* The hot path (a status line per tool call, `is_write_call` per call) cannot import every tool
  module: loading the `nat.plugins` entry points takes about 15 s.
* No behaviour change: the tools the model sees and every status line stay byte for byte.

## Considered Options

* Keep the lists and add a test that cross-checks them. Rejected: a check per list is still a hand
  edit per list, and the check is where the miss surfaced, not where it was made.
* Discover declarations at run time by importing every tool module. Rejected because a registry read
  on the first tool call would cost the 15 s import of every plugin, and `agent` would import
  `agent_host`'s plugin through the entry points.
* **A typed declaration beside each tool, and a generated index the registries read.**

## Decision Outcome

Chosen option: a `ToolDeclaration` (`packages/agent/src/agent/common/tool_declaration.py`), passed to
`declare(...)` next to the tool's `register_function`. Every field is required, so a missing one is a
`TypeError` when the module is imported, and malformed keys are a `ValueError` there too:

| Field | What reads it |
|---|---|
| `name`, `nat_type` (None for a tool the graph builds) | the chat's tool list, the config check |
| `chat` | `ResearchAgentConfig.tools` defaults to every NAT-built chat declaration |
| `evidence`: `Source(source, records)`, `NotASource(reason)`, `ThroughMounts(reason)` | the data-source registry, `record_tools()`, the classification test |
| `corpus` or `status` | `tool_calls` (the retrieval line or the action key), `all_status_keys()`, the UI's turn-event keys |
| `step` | the UI's step chip (`thinking.stepName.<step>`) |
| `writes_project_state` | `steering.write_tool_basenames()` |
| `needs` (project, organization, person) | `project_context.tool_context_requirements()` |
| `scripts` (not callable, in the run, after the run; on a member too) | `code_tools.callable_tools` refuses `not_script_callable()`, and `after_the_run()` defers |
| `restricted` (kind and the test that proves it) | `test_collection_read_inventory.py` |
| `members` (a function group's tools, each with status, step and writes) | the same registries, by `<group>__<member>` |

`scripts/generate_tool_declarations.py` loads the plugins and writes
`packages/agent/src/agent/common/tool_declarations.json`, which the Python registries read lazily,
and `apps/workspace/shared/agent-tools.generated.ts` (`TOOL_STEP_KINDS`, `TOOL_STATUS_KEYS`), which
`executed-steps.ts` and `turn-event-keys.ts` spread. `task generate` runs it; a pre-commit hook and
`test_tool_declarations.py` fail on a stale index. The status text stays product copy in the de and
en dictionaries; `turn-events.spec.ts` and `executed-steps.spec.ts` fail on a declared key without it.

The config keeps two things a declaration cannot carry:

* the NAT `functions:` entry (`<name>: {_type: <nat_type>}`). NAT builds a component only from the
  config, four loaders read that file (the front end, the job runner, the ingest worker, and tests
  that read the YAML), and many entries carry parameters or an instance name that differs from the
  type (`web_search_tool` and `advanced_web_search_tool` are one type). Generating the entries would
  mean patching every loader. `test_every_declared_chat_tool_is_configured_under_its_name_and_type`
  fails when the entry is missing.
* `project_intake_agent.tools`: which tools the intake job uses is that agent's choice, not a property
  of the tool.

Lists of names that no agent binds today but stored turns still carry (`ris_*`,
`advanced_web_search_tool`, `emit_card` and the retired names in `executed-steps.ts`) stay where they
were, named as such.

### Confirmation

* `packages/agent/tests/common/test_tool_declarations.py`: the committed index and UI module are what
  the tools declare; a declaration without a field, or with a malformed key, fails at construction.
* `test_chat_tools_are_classified.py`, `test_tool_context_contract.py`,
  `test_collection_read_inventory.py` and `test_turn_status.py` read the declarations instead of their
  own lists; `turn-events.spec.ts` and `executed-steps.spec.ts` fail on a declared key without de or en
  text.
* The `tool-declarations` pre-commit hook regenerates the index.

### Consequences

* Good: adding a tool to an existing registering module is the tool and its declaration, the config's
  two-line function entry, and its status and step text in the de and en dictionaries. Measured with a
  dummy tool: 4 files by hand, 3 regenerated.
* Good: a tool in a new module also needs its `nat.plugins` entry point, as before (NAT discovers
  plugins only through entry points).
* Bad: the index is a generated file to commit, and a schema change of the declaration means
  regenerating it. The registries are lazy so a stale index never breaks its own regeneration.
* Neutral: a function group's member resolves only under its qualified name (`canvas__mark`), the rule
  `workspace__call` already followed.
