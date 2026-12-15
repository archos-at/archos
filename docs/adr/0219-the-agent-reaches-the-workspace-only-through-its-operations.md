---
status: proposed
date: 2026-12-15
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# The agent reaches the workspace only through its operations, and `/api/internal` is left to the runtime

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

The parallel paths also cost every change. The catalog holds 522 operations.
About 30 hand-written lists name operations or tools, among them
`BACKEND_OPERATIONS`, `BACKEND_READ_TOOLS`, `AGENT_ONLY`, the `SENSITIVE` list
of `agent-reachability.spec.ts` and the expected native map of
`test_exposure_config.py`. Adding one capability that the agent also does
natively takes 10 to 14 hand-edited files and 5 or 6 regenerated ones.

## Decision Drivers

* Two doors drift (ADR-0122). A guard true at the route and missing at the
  internal route makes the agent's path look checked when it is not.
* The model keeps named, typed tools. ADR-0123 measured 6 of 30 runs done
  through the four meta-tools alone, and production shows 8 calls of
  `workspace__call` a month against thousands of direct tool calls.
* Behaviour stays as the product owner decided it. Which agent writes run
  directly is already settled. This record moves those rules, it does not
  change them.
* A contributor adding a capability writes it once.

## Considered Options

1. Do nothing. Keep the `native:` mapping and the `owed` list in
   `agent-native-parity.spec.ts`.
2. Drop the native tools. The agent uses the four meta-tools for everything.
3. Make code mode the door. The agent gets one `execute` tool, and scripts
   call typed operations.
4. A tool is a binding of an operation. The model sees a named, typed tool
   declared in Python. Its call runs the operation through `callOperation`.
   The door learns the three things the internal routes know today: the
   write rule, the focus and the conversation.

## Decision Outcome

Chosen option: 4, because it keeps the tool shape the model does well with and
removes the second path to the workspace. It moves no product decision.

* **The operation is the capability.** A tool binds one or more operations.
  The exposure entry says so with `agent: { tool: '<tool>' }` in place of
  `native:<tool>`. `isExposedTo('agent', …)` offers a bound operation to that
  tool's calls and keeps it out of `workspace__search`, so the model never
  weighs two tools for one act.
* **The write rule lives on the operation.** The exposure entry takes
  `agentWrites: 'propose' | 'direct'`, with `propose` as the default.
  `callDecision` reads it, together with the organization's
  `agent-direct-edits` flag where the entry names it. The first values are
  today's behaviour: the annotation create, update, delete and reply,
  project and personal memory create, personal memory forget, task delegation
  and draft filing are `direct`. Everything else proposes.
* **An agent act with no person operation becomes one.** `delegateTask`,
  forgetting a memory by its content, project lookup across projects and the
  intake reading's writes get a route and an operation. Each is offered to
  people where a person can do it, and withheld (`withheld`, with its
  category) where not. Nothing is for the agent alone (`headless-first.md`).
* **The door knows the turn.** The turn decision carries the focus: the
  document, version and region. For the agent, `callBackendOperation` passes
  the turn's own envelope through instead of signing a new one.
* **Python keeps what is the model's.** The tool's description and schema,
  its cards, status step, grounding (`GroundingMiddleware`, `SourceRegistry`)
  and kept results for `execute` stay in the tool. The tool reads the
  operation's structured result. One client, `tools/workspace/client.py`,
  carries every call to `/api/mcp`, with the turn's envelope and decision.
* **`/api/internal` is the runtime's.** What stays there is turn machinery,
  ingest, operations jobs and ingress. A capability route there is a defect.

Code mode changes nothing in this record. A script calls the bound tools as it
does today, and through them the operations.

### Consequences

* Good, because a person's guards run on the agent's acts. Marks get the
  assignee, share and mention checks. Memory gets the session and project
  access check that `createProjectMemoryItemForProject` skips.
* Good, because 16 routes and about 18 agent-only service functions go. The
  backend read registries (`BACKEND_OPERATIONS`, `BACKEND_READ_TOOLS`,
  `backend-tools.schema.json` and a second description per read) become one
  list generated from the tool declarations.
* Good, because a new capability is a route, an operation, its exposure entry
  and, only if the chat binds it, a tool. The tool needs no route of its own.
* Bad, because every bound tool is rewritten against its operation's result
  shape. The canvas group is the largest, with eight ops on one internal route.
* Bad, because some agent acts will now be refused where the internal route
  let them through. Memory written in a project the asker cannot open is one
  such act. The workspace set and the canvas rows of the answer suite must run
  before and after each tool moves.
* Bad, because the agent's calls count against the asker's `mcp-request`
  budget: 600 per ten minutes, shared with their outside clients. At today's
  volume that is far from the limit. A 50-call `execute` run is the case to
  watch.
* Bad, because the agent's marks, once they go through `createAnnotation`,
  send mentions and wakes. That is a visible change, and the canvas rows have
  to cover it.

### Confirmation

* `internal-routes.spec.ts` (new) lists every route under `app/api/internal/`
  with a category: `runtime`, `ingest`, `ops` or `ingress`. A route without
  one fails. The temporary category `capability` starts at 16 and may only
  shrink.
* Every route in that list either verifies the signed envelope or names why it
  needs none (a cron job, a worker, the purger). A route that takes the office
  from its body fails.
* `agent-native-parity.spec.ts` checks every tool the agent binds in any graph,
  the intake agent included, not only those with a step kind. Each binds
  operations or is runtime-only. `owed` is gone.
* A Python test fails a tool whose client posts to a capability route under
  `/api/internal/`.

## Pros and Cons of the Options

### Do nothing

* Good, because nothing moves.
* Bad, because the drift grows with every tool: 16 capability routes, 7 of
  them writing past the door's rule, and the security gaps above stay open.

### Meta-tools only

* Good, because every caller uses one door.
* Bad, because the model does the work far worse without named tools. ADR-0123
  measured 6 of 30 rows done (`gpt-6-luna`, medium effort, 2026-10-21), and
  `workspace__call` runs 8 times a month on prod. If a later model completes
  the workspace set through the meta-tools as well as through bound tools,
  this premise is gone.

### Code mode as the door

* Good, because one `execute` tool replaces many, and a script takes many
  calls in one round.
* Bad, because the runner allows a run 32 tool names and 50 calls
  (`apps/code-runner/src/tools/host.js`). The 203 operations the agent is
  offered come to about 179k characters as typed tools (the `tools` mode
  measure in `agent-surface.md`). A one-call act would pay for a run. `execute` ran 151
  times in 30 days against thousands of direct calls. Code mode is how a turn
  calls tools, not where the tools reach. It gains from this record and
  replaces nothing.

## More Information

**Order of work.** Each step is one change that can ship.

1. Now, apart from this record: verify the envelope on `memory`, `bim/query`,
   `bim/source`, `document-versions/[id]/content`, `document-pages` and
   `conversations/[id]/restricted-use`. `folder-cards` serves a background
   worker with no turn, and keeps the office in its body with that reason. Remove
   `agent/knowledge/permit_records_client.py`, which posts to a route that
   does not exist. Correct the `TASK` reason in `exposure-presets.ts`, which
   says the person confirms a task on its card, when `create_task` queues the
   run at once.
2. The door learns the turn: focus in the turn decision, and the envelope
   passed through `callBackendOperation`.
3. `agent: { tool }` and `agentWrites` in the exposure config, with today's
   values.
4. The tools move, one change each, each deleting its internal route and
   agent service: `remember`, then the canvas group, `create_task`,
   `file_draft`, `ifc_query` and `ifc_measure`, `project_lookup`, the estate
   tree and document reads, and last the intake agent.
5. The registries collapse: backend reads from the declarations, the native
   map in `test_exposure_config.py` and the `SENSITIVE` list of
   `agent-reachability.spec.ts` derived from the operations.

**Separate decisions, not in this record.** Each needs its own record:

* Retiring A2A and `tools` mode, which had no calls on prod in 90 days.
* A credential for callers with no person in the loop: the WorkOS API keys
  that `agent-surface.md` says come "later".
* Typed operations inside `execute`.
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
in principle be offered, or when a bound tool's call through the door adds
latency a turn notices. Measure the `execute.run` step and the turn span
before and after step 4.
