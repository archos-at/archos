---
status: accepted
date: 2026-12-15
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# The agent gets every workspace capability from our MCP server, and keeps only its own mechanics as native tools

## Context and Problem Statement

ADR-0122 made every capability an operation and every agent a client of one
dispatcher. For outside agents that holds. `/api/mcp`, `/api/platform/mcp`,
`/api/a2a` and the MCP Apps buttons all end in `callOperation`
(`bff/agent-api/mcp-door-route.ts`, `dispatch.ts`), inside
`runAsActingSession`, at the route handler a person's browser calls.

The agent in the product does not. It reaches the workspace through 39 bound
tools. Fifteen of them are marked `native:<tool>` in `exposure.config.ts`,
"a cheaper binding of that operation". None of them calls that operation.
They call `/api/internal/*` with the internal token. Counted on 2026-12-15:

| | Routes |
|---|---|
| Routes under `app/api/internal/` | 58 |
| Runtime: turn context, stages, spans, usage, settings, signing, ingest, ops jobs, ingress | 42 |
| Capabilities a person also has | 16 |
| ...of which write directly, where the door would propose | 7: `document-annotations`, `document-versions`, `memory`, `personal-memory`, `personal-memory/forget`, `tasks`, `project-intake` |
| ...of which run a service of their own beside the person's | 10, and 3 more wrap the person's core in an agent wrapper |

So the agent has a second door, and it drifts as ADR-0122 said two doors
would. Two examples:

* The agent's marks go through `insertAgentMarks` (`bff/annotations/service.ts`),
  not `createAnnotation`. A person's mark runs `requireAssignable`,
  `requireShareable` and `keepMentions`. The agent's runs none of them.
* `/api/internal/memory` writes project and office memory for the
  organization or project named in the body. It checks no envelope and no
  session, only the internal token. `bim/query`, `bim/source`,
  `document-versions/[id]/content`, `document-pages`, `folder-cards` and
  `conversations/[id]/restricted-use` also take the office from the body or
  the query.

The door cannot stand in for these routes today, for four reasons:

1. `isExposedTo('agent', name)` (`exposure.ts`) is true only for `agent: true`.
   A `native:<tool>` operation answers "do this with your own tool" to the
   agent.
2. `callDecision` (`policy.ts`) proposes every write from the agent. The
   native tools carry write rules the product owner already decided: the
   `agent-direct-edits` flag for marks, direct replies, `remember`,
   `create_task`, and `file_draft`.
3. `callBackendOperation` (`backend-operations.ts`) signs a fresh envelope with
   no `conversationId`. A read through it loses the conversation's shelves,
   restricted folders and grounding.
4. The turn decision does not carry the document the person has open, or the
   version and region (`turn/payload.extract_turn_inputs`). The BFF can only
   find the conversation's subject (`resolveAgentDocument`).

Production usage, from PostHog (`prod_events`, `agent_tool_events`):

* The door had 2,516 operation calls in the 90 days to 2026-12-15, from 3
  organizations. All of them were in `search` mode. `tools` mode and A2A had
  none, and the platform door has no calls recorded on prod.
* In the 30 days to 2026-12-15 the agent ran `workspace__call` 8 times,
  against `read_file` 893, `knowledge_search` 645, `grep` 558, `list_files`
  371, `look` 337 and `execute` 151.

The agent's work goes almost entirely around the door.

Grouped by what each tool is, the agent's 4,370 tool calls in those 30 days:

| Group | Calls | Tools |
|---|---|---|
| The agent's own mechanics | about 2,380 | `read_file`, `grep`, `glob`, `ls`, `execute`, the drafts, `ask_user`, the views and cards, web search |
| Reads whose engine runs in the agent host | about 1,740 | `knowledge_search`, `list_files`, `look`, `law_lookup`, `drawing_measure`, `ifc_measure`, `read_document` |
| Capabilities the BFF runs | about 250 | the canvas group, `remember`, `create_task`, `file_draft`, `project_lookup`, `ifc_query`, the intake tools, `workspace__*` |

The last group is 6 % of the calls and carries most of the duplicate code:
about 5,000 lines of Python clients and tools, the 16 internal routes and their
agent services.

The parallel paths also cost every change. The catalog holds 522 operations.
About 30 hand-written lists name operations or tools, among them
`BACKEND_OPERATIONS`, `BACKEND_READ_TOOLS`, `AGENT_ONLY`, the `SENSITIVE` list
of `agent-reachability.spec.ts` and the expected native map of
`test_exposure_config.py`. Adding one capability that the agent also does
natively takes 10 to 14 hand-edited files and 5 or 6 regenerated ones.

## Decision Drivers

* Two doors drift (ADR-0122). A guard true at the route and missing at the
  internal route makes the agent's path look checked when it is not.
* One rule a contributor can hold in their head: a capability is an
  operation, and every agent, ours included, gets it from our MCP server.
* The model keeps named, typed tools. ADR-0123 measured 6 of 30 runs done
  through the four search meta-tools alone, so the agent is served named
  tools, not search.
* Behaviour stays as the product owner decided it. Which agent writes run
  directly is already settled. This record moves those rules, it does not
  change them.

## Considered Options

1. Do nothing. Keep the `native:` mapping and the `owed` list in
   `agent-native-parity.spec.ts`.
2. Drop the native tools. The agent uses the four search meta-tools for
   everything.
3. Make code mode the door. The agent gets one `execute` tool, and scripts
   call typed operations.
4. Hand-written Python bindings: each native tool keeps its Python code but
   calls its operation through `callOperation`.
5. Catalog operations come from the MCP server; reads whose engine runs in the
   agent host stay native.
6. Every capability comes from the MCP server as a named tool. Native tools
   are only the agent's own mechanics.

## Decision Outcome

Chosen option: 6, because it leaves one path from any agent to any capability
and one place a capability is described, and it deletes the agent's copy of
both. It moves no product decision.

* **The rule.** A tool the agent binds is one of two things. Either it is a
  catalog operation, which our MCP server serves to the agent's MCP client as a
  named tool. Or it is the agent's own mechanics, in a closed list: the
  filesystem verbs and the drafts (`ls`, `read_file`, `glob`, `grep`,
  `write_file`, `edit_file`), `execute`, `ask_user`, `show_in_viewer`, the
  views and cards (`show_view`, `view_guide`, `present_draft`,
  `surface_documents`, the canvas presence of `room`, `point`, `highlight`),
  and web search. Nothing else is written as a Python tool.
* **Named tools, not search.** The agent's MCP client lists a pinned set of
  operations as tools, the way `tools` mode lists them, and keeps
  `workspace__search` for the rest. The pinned set is an exposure field
  (`agent: 'tool'`), so which operations the model sees by name is one review
  line, not a Python module.
* **The engines stay where they run.** Retrieval, IFC, drawings, look and law
  keep running in the agent host as the handlers of their operations
  (`BACKEND_OPERATIONS`). The agent reaches them through the door like an
  outside agent. Each has one description and one input contract: the chat
  contract and the door contract of `knowledge_search`, `list_files` and
  `look` merge into one.
* **The filesystem keeps its shape, not its backend.** `ls`, `read_file`,
  `glob` and `grep` stay the agent's verbs (ADR-0133). What they read of the
  office's documents comes through `files-list`, `passage-read` and the
  document operations, not through `estate-tree` and `document-file`.
* **One presenter step in Python.** What a native tool did with its result
  becomes one step keyed by operation name: the card it draws, the sources it
  registers (`GroundingMiddleware` reads the declaration of the operation, not
  of a tool), the result it keeps for `execute`, its status line. Most
  operations have none.
* **The door learns the turn and leaves the agent's text alone.**
  * `agentWrites: 'propose' | 'direct'` on the exposure entry, read by
    `callDecision`, seeded with today's direct writes.
  * The focus (document, version, region) in the turn decision.
  * The turn's envelope passed through `callBackendOperation` instead of a new
    one without the conversation.
  * Passage blocks, licensed references (ADR-0164) and passage ids
    (ADR-0208) reach the agent unclipped and unrewritten.
  * Image results keep the turn's view budget, not one image per call.
* **An agent act with no person operation becomes one.** `delegateTask`,
  forgetting a memory by its content, project lookup across projects and the
  intake reading's writes get a route and an operation, offered to people
  where a person can do it and withheld otherwise.
* **`/api/internal` is the runtime's.** Turn machinery, ingest, operations jobs
  and ingress stay. A capability route there is a defect. `design-system`,
  which gives `execute` its compiled design input (keyed on the envelope's
  project and locale, cached by ETag), counts as runtime until the door
  learns the turn. After that, `execute` reads it through
  `design-system-resolve`, which runs the same `resolveLocalisedDesignSystem`,
  and the route goes.

### Consequences

* Good, because one policy runs on every agent's every call: the read gate,
  the conversation audience, exposure, rate limit and `agent_operation_called`
  telemetry, which today see 8 of the agent's calls a month.
* Good, because a person's guards run on the agent's acts. Marks get the
  assignee, share and mention checks. Memory gets the session and project
  access check that `createProjectMemoryItemForProject` skips.
* Good, because the code that goes is large: the Python clients and tools of
  the canvas group, cross-project lookup, memory, tasks, filing and the
  intake client (about 5,000 lines), the 16 internal capability routes, about
  18 agent-only services, the second description of each door read, and the
  `native:` map with its Python twin.
* Good, because a new capability is a route, an operation and its exposure
  entry. The agent has it the moment the entry offers it.
* Bad, because the most-used reads gain two hops: the agent host to the BFF
  and back into the agent host. `knowledge_search` (645 calls in 30 days),
  `list_files` (371) and `look` (337) move last, after the hop is measured.
* Bad, because every one of the agent's calls now counts against the asker's
  `mcp-request` budget, 600 per ten minutes, shared with their outside
  clients. A 50-call `execute` run fits; several in a row may not. The agent's
  calls get their own budget or a higher one before the reads move.
* Bad, because one contract per read means one of today's two loses. Merging
  `knowledge_search`'s chat contract (650 tokens) and door contract (1,450)
  either grows the agent's prefix or drops features outside agents use.
  `test_static_prefix_size.py` decides it.
* Bad, because the door's descriptions become the model's tool text. The
  workspace, canvas and research sets of the answer suite run before and
  after each group moves.
* Bad, because the agent's marks, once they go through `createAnnotation`,
  send mentions and wakes. That is a visible change, and the canvas rows have
  to cover it.

### Confirmation

* `agent-native-parity.spec.ts` becomes the mechanics list: every tool the
  agent binds, in every graph including intake, is served by its MCP client or
  stands in `MECHANICS` with its reason. A new native tool outside that list
  fails. `owed` and the `native:` value are gone.
* `internal-routes.spec.ts` (new) lists every route under `app/api/internal/`
  with a category: `runtime`, `ingest`, `ops` or `ingress`. A route without one
  fails. The temporary category `capability` starts at 16 and may only shrink.
* Every route in that list either verifies the signed envelope or names why it
  needs none (a cron job, a worker, the purger). A route that takes the office
  from its body without a reason fails.
* A Python test fails a tool whose client posts to a capability route under
  `/api/internal/`.

## Pros and Cons of the Options

### Do nothing

* Bad, because the drift grows with every tool: 16 capability routes, 7 of
  them writing past the door's rule, and the security gaps above stay open.

### Search meta-tools only

* Good, because it is the least code of all.
* Bad, because the model does the work far worse without named tools. ADR-0123
  measured 6 of 30 rows done (`gpt-6-luna`, medium effort, 2026-10-21), and
  `workspace__call` runs 8 times a month on prod. Option 6 serves the same
  operations as named tools instead. If a later model completes the workspace
  set through search as well as through named tools, the pinned set can go.

### Code mode as the door

* Bad, because the runner allows a run 32 tool names and 50 calls
  (`apps/code-runner/src/tools/host.js`), the 203 operations the agent is
  offered come to about 179k characters as typed tools, and `execute` ran 151
  times in 30 days. Code mode is how a turn calls tools, not where they reach.
  Under option 6 a script calls the served tools as it calls any other.

### Hand-written Python bindings

* Good, because the model-facing text stays exactly as tuned.
* Bad, because every capability keeps a Python module beside its operation,
  with its own description, and the bindings drift from the operation the way
  the internal routes drifted from the person's routes.

### Catalog from MCP, engine reads native

* Good, because the hottest reads keep zero extra hops.
* Bad, because reads keep two paths, two descriptions and two policies: the
  read gate, the conversation audience and the telemetry run only on the door
  path. The premise is latency, which has not been measured. The agent host
  to BFF hop adds an unknown amount to a turn whose tools take 1.3 s of a
  31.3 s median (`agent-tool-surface.md` §1, September 2026). If the measured
  hop makes a turn noticeably slower, this option comes back for those reads
  only.

## More Information

**Order of work.** Each step is one change that can ship.

1. Now, apart from this record: verify the envelope on `memory`, `bim/query`,
   `bim/source`, `document-versions/[id]/content`, `document-pages` and
   `conversations/[id]/restricted-use`. `folder-cards` serves a background
   worker with no turn, and keeps the office in its body with that reason.
   Remove `agent/knowledge/permit_records_client.py`, which posts to a route
   that does not exist. Correct the `TASK` reason in `exposure-presets.ts`,
   which says the person confirms a task on its card, when `create_task`
   queues the run at once.
2. The door learns the turn: `agentWrites`, focus in the turn decision, the
   envelope passed through `callBackendOperation`, the agent's text left
   whole, the image budget per turn.
3. The agent's MCP client serves the pinned set as named tools, with the
   presenter step. The agent's calls get their own `mcp-request` budget.
4. The capabilities the BFF runs move, one change each, each deleting its
   Python tool, internal route and agent service: `remember`, the canvas
   group, `create_task`, `file_draft`, `project_lookup`, `ifc_query`, the
   intake tools.
5. Measure the hop on dev with `law_lookup` and `ifc_measure`, then move the
   engine reads: `law_lookup`, `ifc_measure`, `dxf_measure`, `drawing_measure`,
   `look`, `list_files`, `knowledge_search` last. The filesystem verbs read
   through the operations.
6. The registries collapse: `BACKEND_READ_TOOLS` and the internal tools route
   remain only as the door's handler path; the `native:` map, its Python twin,
   `AGENT_ONLY` and the second door descriptions go.

**Separate decisions, not in this record.** Each needs its own record:

* Retiring A2A and the public `tools` mode, which had no calls on prod in 90
  days.
* A credential for callers with no person in the loop: the WorkOS API keys
  that `agent-surface.md` says come "later".
* Regrouping `bff/agent-api/`, which holds 161 files, most of them flat at the
  top level.

**Docs that disagree with the code today**, to be corrected with step 1:

* `agent-surface.md` gives exposure counts of 371 entries; there are 530.
* It names `shallow_research_agent.tools`, which the config no longer has.
* `agent-tool-surface.md` says the chat binds 32 tools; it binds up to 39.
* It says "seven" door reads (there are 8) and "one description" for them (the
  code keeps two).
* The parity section lists 12 capabilities; there are 30.
* `agent-code-execution.md` says prod runs no code runner;
  `Pulumi.prod.yaml` turns it on.

**Revisit when** an agent act cannot be stated as an operation a person could
in principle be offered, or when the measured hop of step 5 makes a turn
noticeably slower for the engine reads.
