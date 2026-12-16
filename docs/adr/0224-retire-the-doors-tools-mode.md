---
status: accepted
date: 2026-12-16
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# Retire the door's tools mode

Supersedes in part [ADR-0122](0122-everything-a-person-can-do-an-agent-can-do.md)
("Search and tools mode") and the tools-mode budget of
[ADR-0223](0223-every-route-method-is-one-variant-of-one-agent-operation.md).

## Context and Problem Statement

The MCP door at `/api/mcp` presented the catalog two ways. Search mode, the
default, lists four meta-tools (`search-operations`, `describe-operation`,
`call-operation`, `report-missing-operation`) and `script-run` where code mode
is offered. Tools mode, asked for with `?mode=tools`, registered one MCP tool
per operation: about 400,000 characters of tool text that a client loads in
every conversation, held under a ratchet in `mcp-server.spec.ts` (410,000 in
all, 10,000 a tool) that every new operation spent from.

What it gave a client is covered another way: merged operations (ADR-0223) cut the
catalog an agent chooses among to about 200 names, a search that clearly
matches one operation carries its schema in the same answer, and code mode
(`script-run`) runs several operations in one call. Yet every catalog change
was still measured against a budget for a mode nobody used, and the door kept
a second input guide, a second schema shape for each merged operation and a
`mode` field in its telemetry for it.

The one thing tools mode did that search mode did not: a client saw, in its
tool list, what the workspace can do. An agent that does not know a capability
exists never searches for it.

## Decision Drivers

* What a client loads before its first question is paid in every conversation.
* An agent must learn what it can do in the workspace without a search it does
  not know to make.
* Nothing a client sends today may start to fail.
* What a door tells one caller must name nothing withheld from another.

## Considered Options

* Keep tools mode, and keep its budget.
* Retire tools mode; the door's instructions carry a generated list of what an
  agent can work on.
* Retire tools mode and nothing else.

## Decision Outcome

Chosen option: "Retire tools mode; the door's instructions carry a generated
list", because it drops the cost nobody used and keeps the one thing tools mode
gave a client.

- The door serves search mode only. A request with `?mode=` (any value,
  `tools` included) is served as search mode; nothing is refused.
- Both doors, the office door and the platform door, serve search mode only.
  A platform client that called an operation by its own tool name calls it
  through `call-operation` instead.
- `registerOperationTools`, the `McpMode` type, `resolveMode`, the tool-schema
  input guide and the per-tool schema of a merged operation go. `proposal-get`
  stays a tool of its own, because an MCP Apps host links the proposal card to
  a tool.
- `agent_operation_called`, `agent_operation_missing` and the
  `agent-tool-call` Langfuse trace no longer carry `mode`: it could only say
  `search`.
- The office door's instructions end with a list built from the catalog when
  the server module loads: one line per domain, naming the nouns
  (`AGENT_NOUNS`) of the operations every caller of the door sees, an outside
  agent and the agent in-product alike, behind no feature flag and no
  sensitivity (`capabilityLines`, `bff/agent-api/door/capability-list.ts`). A
  noun only some callers see is left out. The platform door keeps its own
  instructions.
- `mcp-server.spec.ts` holds the whole office instructions under 2,000
  characters.

### Consequences

* Good, because no client can load 400k characters of tools from this door, and
  a new operation is measured by the catalog ceiling alone.
* Good, because a client that still asks for `?mode=tools` keeps working, with
  the four meta-tools.
* Good, because the list is data the catalog already has; it moves with the
  catalog and has no prose to go stale.
* Bad, because a client that relied on one tool per operation now searches
  first.
* Bad, because the list names nouns, not acts: it says the workspace has
  saved searches, not what one can do with them. `search-operations` says that.
* Bad, because a PostHog insight or Langfuse view over `mode` sees the field
  stop on the day this ships.

### Confirmation

* `apps/workspace/app/api/mcp/route.spec.ts`: a request with `?mode=tools`
  lists the same tools as one without.
* `apps/workspace/bff/agent-api/mcp-server.spec.ts`: the instructions carry
  every generated line, name no platform domain, and stay under 2,000
  characters.
* `apps/workspace/bff/agent-api/english-only.spec.ts`: the instructions, and
  everything `describe-operation` shows of every operation and variant, are
  English.

## Pros and Cons of the Options

### Keep tools mode, and keep its budget

* Good, because a client that wants every tool listed can have it.
* Bad, because every operation is still written against a budget no caller
  draws on, and the door keeps two input guides and two schema shapes.

### Retire tools mode and nothing else

* Good, because it is the smallest change.
* Bad, because an agent learns what the workspace can do only by searching for
  it, and does not search for what it does not suspect is there.

## More Information

Revisit if a client asks for a tool per operation again: a few named tools for
the most used reads, each with `_meta["anthropic/alwaysLoad"]`, would cost a
fraction of what tools mode did.
