---
status: accepted
date: 2026-12-16
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# Every route method is one variant of one agent operation

Amends [ADR-0122](0122-everything-a-person-can-do-an-agent-can-do.md) ("What
deserves a tool", layer 1) and [ADR-0131](0131-the-agent-api-speaks-one-dialect.md)
(rule 5). The target and the order of work:
[`agent-catalog-consolidation.md`](../design/agent-catalog-consolidation.md).

## Context and Problem Statement

ADR-0122 made the agent's catalog "one operation per route method", so that
"everything a person can do, an agent can do" could be checked route by route.
It was, and the catalog grew with the routes: on 2026-12-15 the office door
offered 400 operations, out of 460 office operations in
`apps/workspace/tests/fixtures/exposure.json`. An agent reads that catalog cold
on every conversation. Most of it is a second or third way into one resource:
`project-folder-list` and `office-shelf-folder-list` share a handler, and
ADR-0131 already called the fourteen shelf twins a fault ("the shelf is a
prefix, not an argument") without a way to fix it in the catalog. The product
owner asked for about fifty operations, and for a rule that keeps the count
from growing back.

## Decision Drivers

* The "everything a person can do" check must stay per route method: it is
  the only thing that finds a missing capability.
* Authz, atomicity, idempotency, confirmation and the audit trail are a
  route's; a smaller catalog must not merge any of them.
* Callers that name a route today (the Python agent, the UI, stored proposals,
  OpenAPI clients, MCP Apps) must keep working while the catalog moves.
* The count needs a ratchet, or it grows back one reasonable operation at a time.

## Considered Options

* Keep one operation per route method, and shrink descriptions instead.
* Merge routes: one new route per resource that branches inside.
* An operation with variants: one door operation, a discriminator, and each
  value naming exactly one existing route.

## Decision Outcome

Chosen option: "An operation with variants", because it shrinks what an agent
reads without touching a route. The rule becomes: **every person-facing route
method is exactly one variant of one agent operation.** A route operation that
belongs to no merged operation is its own single variant.

- A merged operation is declared with `mergeOperations`
  (`apps/workspace/bff/agent-api/variants.ts`); its discriminator is `view` on a
  read and `act` on a write, or the domain's word where it reads better.
- A variant is the route operation as it was: route, schemas, annotations,
  `sensitivity`, `feature`, `personDecides`, `requiresPersonConfirmation`, and
  its exposure row keyed `op#value`. A project and office-shelf pair is one
  variant picked by `shelf` (a project id or `office_shelf`), which closes
  ADR-0131 rule 5 at the door.
- One call runs exactly one route. Confirmation and the read gate judge the
  variant the input picks; the MCP annotation is the worst case of the variants.
- A route keeps its name as its identity (OpenAPI `operationId`, stored
  proposals, MCP Apps, operation targets), and a door call by that name still
  runs it, under its variant's exposure row.
- The office door's count of offered operations stays under
  `AGENT_OPERATION_CEILING`, and every name starts with a noun from
  `AGENT_NOUNS`. A new capability is a variant of an existing operation; a new
  operation, or a new noun, needs the product owner's OK beside the number.

Two owner decisions of 2026-12-16 shape the target: the BIM model reads stay
their own `bim-model-get` (66 operations in all), and drawing calibration and
`proposal-change` `act: create` are offered to outside agents, calibration with
`requiresPersonConfirmation`. Nothing else is hidden from an outside agent but
browser plumbing and the intake job's own writes.

### Consequences

* Good, because an agent reads 2 folder operations where it read 16, and 66
  where it read 400 once the slices land, with every route and its checks unchanged.
* Good, because the check stays per route method, and now also catches a route
  offered twice (as itself and as a variant).
* Good, because no caller breaks: old names still run, and telemetry records
  `operation` and `variant` for them, so history stays comparable.
* Bad, because two names reach one route until the last slice moves the
  callers, and the door must refuse a variant the principal may not use as it
  refuses an unknown operation, or a merged name would reveal a withheld act.
* Bad, because a merged operation's tool schema in `?mode=tools` is a union of
  its variants. The tools-mode budget moved from an average per tool, which a
  merge raises, to a total, which it lowers (`mcp-server.spec.ts`).
  Superseded in part by [ADR-0224](0224-retire-the-doors-tools-mode.md)
  (2026-12-16): tools mode and its budget are retired.
* Bad, because search ranks a merged operation by one summary and description;
  each act must be named there in the domain's words, and
  `search-ranking.spec.ts` holds the requests that must find it.

### Confirmation

* `apps/workspace/bff/agent-api/agent-reachability.spec.ts`, "every
  person-facing route method is exactly one variant of one agent operation":
  a route is a door operation or a variant, never both; a variant's routes are
  catalog operations; a shelf pair agrees on flags, params and body.
* `apps/workspace/bff/agent-api/agent-catalog-ceiling.spec.ts`: the office
  door's offered count stays under `AGENT_OPERATION_CEILING`, and every name
  starts with a noun from `AGENT_NOUNS` (no unused noun either).
* `apps/workspace/bff/agent-api/variants.spec.ts`, `confirmation.spec.ts`,
  `discovery.spec.ts`, `telemetry.spec.ts`: one call runs one route,
  confirmation per variant, a withheld variant refused as unknown, telemetry
  per variant.

## Pros and Cons of the Options

### Keep one operation per route method

* Good, because nothing changes.
* Bad, because descriptions were already trimmed against the tools-mode budget
  (`docs/contributing/gotchas.md`) and the count still rose with every route;
  the cost is the number of names an agent chooses among, not their length.

### Merge routes

* Good, because the API and the door would match one to one.
* Bad, because one route would branch over authz, idempotency and audit for
  acts that today each have their own, and the UI would move with it. That
  holds while the routes are per act, as ADR-0131 made them.

## More Information

Revisit if an agent's measured choice of operation gets worse with fewer names
(the golden run per slice), or if a variant needs input that no single route
takes: that is a new route first, then its variant.
