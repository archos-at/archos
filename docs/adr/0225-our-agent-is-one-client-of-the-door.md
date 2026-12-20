---
status: accepted
date: 2026-12-16
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# Our agent is one client of the door

Builds on [ADR-0221](0221-the-agent-gets-every-capability-from-our-mcp-server.md)
(the agent gets every capability from our MCP server) and
[ADR-0223](0223-every-route-method-is-one-variant-of-one-agent-operation.md)
(merged operations). The design, with every branch it removes:
[`one-client.md`](../design/one-client.md).

## Context and Problem Statement

The office door (`/api/mcp`) serves two kinds of agent: our in-product agent,
running a turn in a conversation, and any outside agent a person connects with
their own token. The exposure config gives each operation two columns,
`external` and `agent`, and the code reads which kind of agent is calling in 46
places: which rows it sees, whether a write runs or becomes a proposal, whether
the read gate judges it, what text it gets back, whether code mode is offered.

So the two kinds drifted apart. 42 rows were offered only to outside agents and
13 only to ours, each for a reason that once made sense, none for a reason a
person could check against a rule. An outside agent could not run the workflows
our agent runs, and our agent held reads and writes no other client could earn.
ARCHOS is the toolbox for architects' agents; its own agent should be the best
client of that toolbox, with nothing only it can do.

## Decision Drivers

* Every agent can do what a person can do in ARCHOS, through the same
  operations.
* A decision only a person makes stays the person's, for every agent alike.
* No change may widen what a credential reaches by accident.
* Our agent's answers may not get worse.

## Considered Options

* Keep two audiences, and settle each differing row by hand.
* Answer every call by properties of the call, stated in the exposure config.
* Give our agent an outside agent's token, and retire the turn credential.

## Decision Outcome

Chosen option: "Answer every call by properties of the call", because it keeps
what a turn knows (its conversation and who reads it) and drops only the
question of who the agent is.

- No server code branches on which agent calls. Writes, sensitive reads, the
  shared-conversation read gate and answer shaping follow what the call carries:
  its `credential` (`person`, `turn`, `job`), how the person confirms
  (`confirm`: a card for a turn, elicitation for a token), the `turn` it runs in,
  the sensitive classes it has earned (`sensitiveGrant`), and whether its client
  hosts MCP Apps (`appHost`).
- An exposure row states what an operation needs from the call (`confirm`,
  `sensitive`, `turn: 'only' | 'never'`), not which agent may call it. A row
  with no needs is offered to every client.
- A stated property never widens access, and dropping one never widens access
  for a turn credential. A turn earns no sensitive grant.
- Person-only decisions (deciding a proposal, sharing, roles, a sensitive
  opt-in) are person-only for every agent. Built first, in #2708.
- Two locks stay: no agent asks itself (`agent-ask`, keyed on the turn
  credential), and held intake mail is read only on the job credential.
- Every client gets one answer text. What the text was made from (its sources,
  reads and measurements) rides in the result's `_meta` under
  `workspace/records`, never in `structuredContent`: clients show the model
  `structuredContent` in place of the text, so it read every passage twice, as
  escaped JSON. A `script-run` call gets the same records in its value. The
  collections read and the retrieval spans go to a signed turn only.
  **Amendment, 2026-12-17:** this holds for every operation, not only the read
  tools. One printer writes the text, and `structuredContent` goes only to a call
  that says a program reads it, to an MCP Apps card, and to a signed turn until
  its last presenters read records instead
  ([what every answer looks like](../architecture/agent-surface.md#what-every-answer-looks-like)).
- Our agent's code mode reaches exactly what `script-run` reaches for the same
  credential.
- Our agent's own copies of door reads (knowledge search, law lookup, look,
  the measures, passage read) move to the door, law lookup first and knowledge
  search last. A named shortcut retires only after the golden run shows the door
  does its job.

The order, each step behaviour-preserving or measured before and after, is in
the design: credential and earned grant, narrowing fixes and `Needs`, the
backend-read prerequisites, backend reads through the door, the shortcuts.

### Consequences

* Good, because an outside agent can run every core workflow our agent runs,
  and our agent holds nothing another client cannot earn.
* Good, because each differing row is settled by the rule, and the 42 and the
  13 are listed with their settlement in the design.
* Good, because one allow-list spec (`caller-kind.spec.ts`) fails on a new read
  of the caller's kind, and the list only shrinks.
* Bad, because outside agents lose the two held-mail reads: held mail is
  unconfirmed third-party content, and only the filing job reads it. That
  change ships with a release note.
* Bad, because moving our agent's reads to the door adds a hop, and its
  answers are at risk until each move is measured (six risks, in the design).
* Neutral, because `actor` stays as a telemetry label until the last branch on
  it is gone.

### Confirmation

* `apps/workspace/bff/agent-api/caller-kind.spec.ts` (step 1): no read of the
  caller's kind outside its allow-list, each entry naming its row in the design.
* `apps/workspace/bff/agent-api/exposure.config.spec.ts`: a turn principal
  carries no sensitive grant and sees no sensitive row.
* `apps/workspace/tests/fixtures/exposure.json`: when step 2 lands, only the
  rows of the 42 and the 13 change.
* The golden run on dev before and after steps 2 and 4.

## Pros and Cons of the Options

### Keep two audiences, and settle each differing row by hand

* Good, because it changes the least code.
* Bad, because the next row differs again for a reason nobody can check, and
  the 46 branches stay.

### Give our agent an outside agent's token, and retire the turn credential

* Good, because there would be one kind of credential.
* Bad, because a token knows no conversation: the read gate could no longer
  narrow a turn to what the conversation's readers may see, and a write could no
  longer become a card in that conversation.

## More Information

Revisit if a client asks to choose proposed writes for itself: that waits until
form elicitation is no longer self-attested and a 2025-era request is confirmed
too ([Confirmation](../design/one-client.md#confirmation-what-is-fixed-and-what-is-open)).
