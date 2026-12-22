# The connection to the CAD program

How the agent reads, shows, checks and changes the model a person has open in
Archicad. Why it is built this way: [ADR-0228](../adr/0228-the-cad-program-is-reached-through-a-connector-that-dials-out.md).

## The parts

```
the person's machine                                 the workspace
┌──────────────────────────────────────────┐
│ Archicad 25–30                           │
│  ├─ our add-on: a palette that shows ────┼──────►  the application, as in a browser
│  └─ Tapir add-on (official)              │
│        ▲ local port                      │
│  tapir-archicad-mcp (official)           │
│        ▲ stdio                           │
│  connector ──────────────── HTTPS out ───┼──────►  /api/cad/connector/*
└──────────────────────────────────────────┘                  │
                                                      Postgres: cad_calls
                                                              ▲
                                    the agent's door and the pages of a project
```

| Part | Where | It |
|---|---|---|
| Add-on | [`apps/archicad-addon`](../../apps/archicad-addon/README.md) | shows the palette, starts the connector and keeps it running |
| Connector | [`apps/cad-connector`](../../apps/cad-connector/README.md) | asks for calls, runs them through Tapir's MCP server, answers |
| Backend | `apps/workspace/bff/cad` | keeps machines, calls and changes |
| Operations | `apps/workspace/bff/agent-api/catalog/cad.ts` | `cad-read` and `cad-change`, for every agent |
| Wire | [`contracts/cad-connector.json`](../../contracts/cad-connector.json) | every message between connector and workspace |
| Local wire | [`contracts/cad-addon-pipe.json`](../../contracts/cad-addon-pipe.json) | every message between add-on and connector |

## Connecting a machine

A signed-in person asks for a code (`POST /api/cad/connection`). It works once and
for ten minutes. In the palette the page hands it to the add-on; elsewhere the
person types it. The connector exchanges it for a token at
`/api/cad/connector/enroll`. The row holds a selector to find the credential by and a
hash to check it, one credential at a time, so the code is gone once the token
exists. Deleting the machine ends it at the next request.

`/api/cad/connector/*` has no person's session: `proxy.ts` lets it through and
`requireDevice` checks the token. The database decides who the machine speaks for.

## One call

1. `ask.ts` writes a row to `cad_calls` and wakes the machine's topic.
2. The connector's open `sync` request claims the row and answers it to the connector.
   Without a wake-up the wait looks again every three seconds.
3. The connector runs it and posts `result`. Whoever waited takes the answer, and
   that deletes the row.

The connector says `busy` from receiving a call until its result was accepted.
When it asks for work without being busy, a call still marked as running was lost
and is settled as failed. When whoever asked stops waiting, the question is
deleted, so a late answer finds nobody and is not stored.

`cad-call-sweep` (`sweep.ts`, every minute) releases what nobody finished: a call past
its time, and the change and the exported file it carried. A row that holds a file
stays until the file is deleted, also when its machine is already gone.

## A change

| State | Means | Next |
|---|---|---|
| `previewed` | Archicad ran it and rolled it back; the values before and after are on the row | apply, or nothing |
| `applying` | handed to the machine once | |
| `applied` | written as one undo step and read back | |
| `refused` | nothing was written; the reason is on the row, `drift` when the model had moved on | preview again |
| `unknown` | the connection broke while it was writing | read the values; it is never sent again |

The state is written as the answer arrives, whether or not anybody still waits.

An apply whose machine never comes back turns `unknown` after about five minutes.

## What the agent knows without asking

Each turn in a project says which model the asker has open and how many elements are
selected (`openModelsForTurn`, in the workspace block), so „diese Tür“ needs no
explanation. A shared conversation does not say it: the model is the asker's own.

## Checking and filing the open model

Both export the model as IFC on the machine and send it up. `export-service.ts` then
runs the rules of `bff/bim` over it, or files it as the next revision of the file
with its name. A large model outlasts the request: the answer is then `running` with
a `callId`, the work goes on as the person who asked, and `cad-read view: work`
says how it went. A check keeps the report, never the model.

## Adding something the agent can do in the model

- **A command Tapir already has** needs nothing here. `cad-read view: commands` finds
  it, provided the connector's list marks it as a read or as a change.
- **A new kind of call** is a name in `CAD_CALL_KINDS` with its input schema
  (`bff/cad/wire.ts`), an example in the contract, a handler in the connector, and a
  view of `cad-read` or an act of `cad-change`.
- **Another CAD program** is a connector that speaks the contract.

## Running it without Archicad

The connector's `simulator/` answers like Archicad 25 and 30 with Tapir, checked
against Tapir's own schemas. Its README has the commands.

Limits: `CAD_*` in `bff/limits/catalog.ts`. Flag: `cad-connector`
([`workos-provisioning.md`](../deployment/workos-provisioning.md)).
