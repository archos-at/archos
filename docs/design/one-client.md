# ARCHOS is one client of the door

**Status:** design, 2026-12-16. Nothing built yet.
**Related:** ADR-0122 (every capability is an operation), ADR-0221 (the agent
gets every capability from the MCP server), ADR-0223 (merged operations),
`docs/design/agent-catalog-consolidation.md`.

## The rule

The office door (`/api/mcp`) answers every agent by the properties of the call,
never by which agent makes it. The ARCHOS agent is the best client of the door
and holds nothing another client cannot get.

## What a call can carry

| Property | Where it comes from | Who has it today |
|---|---|---|
| `person` | the signed-in member the call acts for | every call |
| `confirm` | how the person says yes to a write before it runs: `card` (a proposal the person accepts in ARCHOS), `elicit` (the MCP client asks the person in the call, `elicitation` capability), or none | ARCHOS `card`; an MCP client that declares elicitation `elicit` |
| `writes` | `run` (the write happens as the person) or `propose` (it becomes a proposal the person decides) | ARCHOS `propose` except the direct writes; outside agents `run` |
| `conversation` | a signed turn: the conversation id, its readers and the person's decision on shelves | ARCHOS only |
| `job` | a background job's credential (the intake run) | the intake job only |
| `optIns` | the sensitive classes the organization opted into, and the scope the token holds | outside agents only |
| `answer` | `chat` (text shaped for a model: fitted hits, no contact sheet) or `raw` | ARCHOS `chat`, outside agents `raw` |

Each is a fact about the call a client can state or earn. None names a client.

## Every place the server branches on the caller today

Counted on `develop` at 6a4ef44af4 (`grep -rn "actor" bff/agent-api`).

| Where | Today | Becomes |
|---|---|---|
| `exposure.ts` `audienceOf` | `agent` or `external` picks the exposure column | the exposure row states the properties an operation needs (below) |
| `policy.ts` `callDecision` | outside agent: run; ARCHOS: propose unless the row says direct | `writes`: `propose` proposes unless the row says direct; `run` runs |
| `policy.ts` `maySeeSensitive` | outside agent with opt-in and scope | `optIns` alone; ARCHOS holds no scope, so it answers the same |
| `conversation-audience.ts` `conversationAudienceOf` | ARCHOS with a conversation id | any call with a `conversation` |
| `backend-operations.ts` answer text | ARCHOS raw body, others door text | `answer` |
| `confirmation.ts` `confirmationFor`, `refusalWithoutThePerson` | outside agents elicit | `confirm: elicit` |
| `discovery-meta-tools.ts` `metaToolsFor` | the writes paragraph per client | written from `writes` |
| `discovery-call.ts` native redirect, signed turn, 403 rewrite | ARCHOS | native redirect goes when the native copies go (goal 2.2); signed turn is `conversation`; the 403 rewrite follows `conversation` |
| `own-shelf.ts` | MCP reads its own shelf; ARCHOS only when the decision allows | `conversation` narrows the shelf; without one the person's own reach |
| `script-run.ts` `offersScriptRun` | never ARCHOS | every client of the office door; ARCHOS's `execute` calls the same runner with the same reach (goal 2.6) |
| `mcp-door-route.ts` rate limit | ARCHOS a higher limit | by credential: an internal turn credential or a token |
| `call-origin.ts` | `mcp`, `piloti`, `ui` labels | stays: a label for telemetry, not a branch in behaviour |

## The exposure row

Today a row says `external: boolean, agent: boolean | 'tool' | 'native:…'`.
It becomes what the operation needs from the call:

```ts
type Needs = {
  confirm?: 'person'        // a decision: runs only on the person's own yes, for every client
  conversation?: true       // reads across projects within the conversation's readers
  job?: true                // only the job holding the credential
  sensitive?: Sensitivity   // needs that opt-in
  propose?: true            // only a client whose writes are proposed (proposal-create, calibration)
}
```

A row with no needs is offered to every client. `withheld` stays for what no
agent gets (product configuration, the platform's own).

## The 13 and the 42

Settled by the rule (goal 2.5):

* cross-project reads: `conversation` (reach follows the conversation's readers).
* superseded memory rows: deleted (memory-change `create` holds them).
* `proposal-create`, calibration: `propose`; open to any client that chooses
  proposed writes.
* intake reading: `job`.
* `agent-ask`: an agent does not ask itself, so a call with a `conversation`
  of its own does not see it. This is the one rule that looks at the caller;
  it is a fact of the call (the turn is already an ask).
* room corrections, issue photos, task creation, skill reading: no needs, so
  ARCHOS gets them.
* person-only DECISION and SENSITIVE rows: `confirm: 'person'` or `sensitive`,
  the same for every client.

## Order

1. Behaviour-preserving: `maySeeSensitive`, `conversationAudienceOf`,
   `confirmationFor` read properties instead of the actor. Specs unchanged.
2. The principal carries the properties; `audienceOf` and the exposure rows
   move to `Needs`. `exposure.json` regenerated: only the rows of the 13 and
   the 42 change, each listed in the PR.
3. `law_lookup` through the door with structured sources, the hop measured on
   dev, the golden run before and after; then the other native copies,
   `knowledge_search` last.
4. The shortcuts retire after the golden run shows search and descriptions do
   their job.

## Open questions

* Does `writes: propose` belong to the client (it asks for it) or to the
  person (an office setting)? Proposing is how ARCHOS stays safe while a person
  watches; an outside agent may want the same.
* `answer: chat` shapes text for a model. Should every client get the shaped
  text, with `raw` on request?
