# The agent surface: one MCP server for what only the agent has

Every capability a person has in the workspace is catalogued as an operation, and an
agent can do on that person's behalf, through one MCP server at `/api/mcp`, what
only the agent has: the office's workspace, the agent's domain knowledge and the agent
itself ([What the door offers](#what-the-door-offers)). This page is the long form of
[ADR-0122](../adr/0122-everything-a-person-can-do-an-agent-can-do.md): how the
server works, how to add an operation, how to connect a client, and how to set up
WorkOS. The rule for contributors, in short, is
[`../contributing/headless-first.md`](../contributing/headless-first.md).

Code: `apps/workspace/bff/agent-api/`. The route is `/api/mcp`.

The product's own agent uses the same door: it reaches the workspace only through these operations. An internal route under `app/api/internal/` is runtime plumbing (`runtime`, `ingest`, `ops`, `ingress`), registered with its kind in `app/api/internal/internal-routes.json`; there is no capability kind. A runtime route that reads a person's documents for the turn (the engines' byte locators, the canvas presence, the subject loaded at turn start) is an entry with the reason it is not a door operation, and `internal-routes.spec.ts` checks it verifies the signed request context. `packages/agent/tests/architecture/test_one_door.py` fails on an internal path the agent calls that the registry does not list. The runtime's own reads go through the door too (`read_operation` in `agent/tools/workspace/register.py`): the proposals (`proposal-create`), the marks a canvas tool reads (`annotation-list`, `document-get`), the folder descriptions `ls` shows (`project-folder-list`, `office-shelf-folder-list`) and the code runner's version status (`document-version-list`). The door keeps the whole structured answer for the in-product agent past the text cap, since its own helpers read it. The turn's focus (document, version, region) rides the signed turn decision once, defaulting to the conversation's subject document; the door reads it as `actingTurn().focus`.

## How it works

```mermaid
flowchart LR
  subgraph clients [Clients]
    ext[Claude, Cursor, ChatGPT]
    pil[the agent in a turn]
    later[Scripts, later]
  end
  ext -- OAuth 2.1 bearer token --> mcp
  pil -- signed envelope, echoed --> mcp
  later -- WorkOS API Key --> mcp
  mcp["/api/mcp"] --> principal[principal: who is calling]
  principal --> policy[policy: flag, scope, annotations]
  policy --> dispatch["dispatch: callOperation"]
  dispatch -- "runAsActingSession" --> handler[route handler]
  handler --> service[service and repository]
```

1. **The client calls `/api/mcp`.** An external agent presents a bearer token
   issued by WorkOS AuthKit. The agent, inside a turn, echoes the turn's signed
   request-context envelope. Neither can reach a route any other way.
2. **Principal.** `principal.ts` turns the credential into a principal: the
   person the call is for (the subject), the agent acting (the actor:
   `external_agent` or `piloti`) and the OAuth client, in the words of token
   exchange (RFC 8693). A token is
   checked for signature, issuer (`https://<WORKOS_AUTHKIT_DOMAIN>`) and audience
   (the MCP URL, RFC 8707). A token carries no permissions, so the person's
   membership, role and permissions are resolved on every call with
   `resolvePinnedRequesterSession` (ADR-0108). Then the request is charged one
   unit of `mcp-request` (`lib/limits/rules.js`: 600 per ten minutes, 30 per five
   seconds, per member, shared by every outside client of that person), or, for
   the agent in-product, of its own `agent-mcp-request` (1,500 per ten minutes,
   60 per five seconds, per member), so an outside client cannot spend a turn's
   budget (ADR-0221); a spent budget answers 429 with `Retry-After` before any
   tool runs. One POST carries one
   JSON-RPC message: a batch (a body that is an array, dropped from MCP in its
   2025-06-18 revision) is refused with 400 before the caller is resolved, so
   one charge cannot cover a hundred calls. When WorkOS cannot answer who is
   calling, the door answers a JSON 503 the client can retry.
3. **Policy.** `policy.ts` decides whether this call may run. An operation
   that the exposure config ([below](#the-exposure-config)) offers nobody on
   this door is an unknown name (`isOnDoor`), and one it does not offer this
   caller is hidden from it (`canSee`). The organization needs the `agent-mcp` flag
   for an external agent. The agent in-product has no
   such flag, but its writes are proposals unless the exposure config says
   `agentWrites: 'direct'`, and its reads are held to the conversation's
   audience (see below).
4. **Dispatch.** `dispatch.ts` builds a `Request` from the operation's method and
   path and calls the route's exported handler in-process, inside
   `runAsActingSession`. The handler's factory then resolves the session (now the
   acting one), checks `authz`, charges the rate limit, opens the tenant slot and
   parses the body with the route's own schema.
5. **Route handler to service.** From here the call is the call the browser makes.

The dispatcher does not loop back over HTTP. A loopback request would need a
credential every route accepts, which is a second door.

### The acting session

Route handlers learn who is asking from `getUserSession()`, which reads the
AuthKit cookie. An agent has no cookie, so `getUserSession()` has one more
answer: the session bound by `runAsActingSession` (`acting-session.ts`) to the
async execution of one call. The binding ends with the callback, so a call cannot
leak its person into the next one.

**Only `lib/agent-api/dispatch.ts` enters it**, and only with a session built by
`resolvePinnedRequesterSession`. Never call `runAsActingSession` anywhere else.

The binding also says how the call reached the route. `actingReaderIsAgent()`
is true for a call whose answer a model reads, and `actingProposalId()` names
the agent's proposal whose acceptance the call applies (set by the proposal
applier through `callOperation`'s `origin`). With it the applier sets
`ownShelfApplier` when the person accepts a card filed for their own shelf;
`actingAppliesOwnShelfProposal` admits the call to that person's shelf only for
the same user, a person's call and no door. `actingTurn()` names the turn an
agent call belongs to: its conversation, the answer it writes and the turn's
focus (the document, version and region the person has open, signed in the turn
decision, ADR-0221). A route that records how a person
decided reads them: an E-Mail-Eingang decision's `via` is `agent_proposal`,
`agent` or `app` from these, never from the body an agent writes
(`decisionActor`, `lib/inbound-mail/service.ts`), and a card may then carry no
acknowledgement or release (ADR-0137). `sender` comes only from the sender's
own filing job, never from a call (ADR-0137's amendment).

### How long a revocation takes

A token outlives the membership it was issued for, so how soon a removal bites
is how old the answers about the person may be:

| What changed | When the agent door notices |
|---|---|
| Removed from the organization, or the organization role changed | Within a minute on every door: the one membership lookup (`lookupSubjectMembership`) is at most a minute old (`MEMBERSHIP_TTL_MS`), and what the roles hold is asked of WorkOS the same way. A lookup WorkOS does not answer refuses |
| A project role or a folder's access changed | As fast as the route's own check: the project and folder decisions read WorkOS through their own caches, exactly as for a browser |
| The `agent-mcp` flag turned off | Within 30 seconds: the flag is read per call, through the flag cache (`lib/workos/feature-flags.ts`) |
| The token revoked in WorkOS | Not before it expires. The server verifies the signature and claims and does not introspect; the membership check above is what makes a revoked person's token useless |

### The person says yes or no

| Client | A read | A write |
|---|---|---|
| External agent | Runs | The client asks its user, driven by the tool annotations. On a 2026-07-28 request from a client that declares form elicitation, the door asks the person itself before a destructive write, and before deciding a proposal (`proposal-apply`, `proposal-dismiss`: `personDecides`), whatever the proposal changes (below). An operation marked `requiresPersonConfirmation` runs only on that yes, and is refused with a link for every client that cannot give it (below) |
| The agent in-product, in a conversation that is the person's alone | Runs if what it names lies in a project the person may chat in, after what it may carry is recorded on the conversation (below) | Becomes an `operation` proposal. The person accepts it (it runs as them) or dismisses it (ADR-0105). A write marked `agentWrites: 'direct'` runs, past the write gate (below) |
| The agent in-product, in a shared conversation | Runs only a document's content or a project's facts (`AUDIENCE_READS`), of the conversation's own project or one every reader may open, never of a restricted folder, recorded first; every other read is refused with a sentence the model relays | As above, refused when it names a project outside the audience's reach |

#### The person confirms in their own chat

An outside agent's destructive write (`destructiveHint`, never a read, never
the agent's), and its decision of a proposal (an operation marked
`personDecides`: `proposal-apply`, `proposal-dismiss`, ADR-0142), is put to the
person before it runs when the request is of the 2026-07-28 era and its client
declares form elicitation in the request's `_meta` capabilities
(`lib/agent-api/confirmation.ts`). A proposal is asked about because the model
never decides one for the person, and one it would apply may itself delete.
The tool answers `inputRequired` with one `elicitation/create`: a plain English
line and a form with one boolean, `confirm`. For a write the line is built from
the operation's summary and the names of the project or document it touches
(`summaryOfOperation`, `describeTargets`). For a decision it is the proposal's
own: read as the person (`getProposal`), its kind, its summary, the targets it
names and its project ("An agent connected to {productName} wants to apply this {productName}
proposal as you: an action, "Delete the document Grundriss EG.pdf"
(document-delete), on document "Grundriss EG.pdf". In project "Wohnhaus
Lindengasse"."), never the proposal's id alone. A press on the MCP Apps card is
not asked about: it is the person's (`mcp-apps.ts`). The client shows it in the person's own chat and calls again with
the answer in `inputResponses`. A yes runs the call through `runOperation`, the
path every call takes; a no, a cancel or an unchecked box is a refusal (`isError`,
`Not allowed: the person did not confirm …, so nothing was changed`, with
`structuredContent.decision: 'declined'` and the problem code `PERSON_DECLINED`),
so no client reads it as done. Either answer is an audit
event `agent.operation.decided`, actor the person, `decisionSource:
elicitation`, and a tool-call trace with `decision_source: elicitation`.

The route holds the same line a second time where the decision is one only a
person makes (ADR-0165): it calls `requirePersonDecision`
(`lib/agent-api/person-decision.ts`), which reads the yes the call carries in
its acting session. The door passes on how it got the person's answer, and the
route counts only `elicitation` and `app` (a client that declared MCP Apps),
never `app-unverified`; a person's own request reads as `app`, and so does a
proposal the person accepted. Any other agent call is refused 403
`PERSON_DECISION_REQUIRED`, so a missed `personDecides` flag or a new door cannot
run it on a model's word. The platform's approve, publish, rollback, entitlement
and home-country operations use it, and record the decision source with the
decision.

What the server can check without the person is checked before they are asked:
an operation's `checkBeforeAsking` refuses the call as an error and no question
goes out. `project-delete` compares `confirmName` with the project's name there,
with the same `projectToDelete` the route uses.

The call travels between the two rounds in `requestState`, signed with the
SDK's `createRequestStateCodec` under a key derived from
`INTERNAL_API_TOKEN` (HMAC over `grid:mcp-request-state:v1`), bound to the
organization, the person and the OAuth client, and valid for five minutes. The
SDK refuses a state that fails verification before any handler runs; the
second round must repeat the same call, or nothing runs. An answer without
that state is not an answer: the person is asked again.

What it does not change: a 2025-era request (the agent's own client among them),
the agent on any era (its writes stay proposals), a client that does not declare
elicitation, a write that is not destructive, and a deployment with no usable
internal token all take the path they took before, byte for byte. The yes runs
only what would have run without the question: visibility, the read gate, the
sensitive-operation rule and the route's own `authz` all apply to the second
round as to any call. Why a client's answer counts as the person's yes:
[ADR-0122, amendment "the person confirms in their own chat"](../adr/0122-everything-a-person-can-do-an-agent-can-do.md#amendment-the-person-confirms-in-their-own-chat).

#### A decision only the person makes

Some decisions the product promises only a person makes: a mail from outside is
filed into a project by a person, never by a model that read it. An operation
that carries such a decision is marked `requiresPersonConfirmation` in its
catalog entry, and for an outside agent it runs only on the person's yes:

| The request | A marked call |
|---|---|
| 2026-07-28, form elicitation declared, a signing key | Put to the person as above, destructive or not; runs on their yes |
| Anything else: a 2025-era request, no form elicitation (a URL-only client included), no signing key, a second round that dropped the capability | Refused, never run (`refusalWithoutThePerson` in `confirmation.ts`) |

The refusal is a tool error the agent relays: "*operation* runs only on the
person's own yes, and this client cannot ask them for it … Give the person this
link". The link is the deployment's pinned origin plus
`requiresPersonConfirmation.decideAt(input)`, the app page where the person
decides it themselves (the mail's page for one mail); without a pinned origin
there is none, as for every door link ([Links into the app](#links-into-the-app)).
The call is recorded as `decision: person_required`, status 403, in PostHog and
on the Langfuse trace, apart from the `refused` of a call the caller may not
make. A malformed call is not refused here: today's validator answers it, so
the agent fixes its input before the person is sent anywhere. The in-product agent is unaffected: its write is a
proposal, and accepting the card is the yes.

The mark sets `destructiveHint`, so a client that asks its user from the
annotations asks for it too. Mark writes only: the agent runs a read without a
card, so a marked read would reach no person on the agent's side
(`confirmation.spec.ts` checks the catalog). Only the MCP door runs catalog
writes for an outside agent; the A2A door calls the ask routes alone. Why:
[ADR-0122, amendment "a decision only the person makes"](../adr/0122-everything-a-person-can-do-an-agent-can-do.md#amendment-a-decision-only-the-person-makes).

Not built: picking a project by elicitation. Nothing in the catalog takes a
project by name, the agent reads ids from `project-list` (`nameContains`), and
the door prompts' `project` argument already completes by name
(`completion/complete`); a picker would be a resolver no operation calls.

### Reads in a conversation

A read runs as the requester, and its answer lands in a transcript everyone the
conversation is shared with reads. There is one rule for what the agent may hand
out there, [ADR-0094](../adr/0094-the-agent-searches-other-projects-as-the-conversations-audience.md)'s,
and the door follows it with the code the `cross-project-*` lookups use
(`read-gate.ts` asks, `conversation-audience.ts` decides and records, once per
read, with the audience read once per MCP request):

- **Reach is the audience's.** What the call names (`operation-targets.ts`: the
  path's `projects/[id]`, `documents/[id]`, `folders/[folderId]`,
  `conversations/[id]`, `models/[modelId]` and the like, and `projectId`,
  `documentId`, `folderId`, `conversationId` keys at any depth of the query and
  body) is resolved to where each lives. Every project other than the
  conversation's own must lie in `audienceReachAmong`
  (`lib/cross-project/audience-reach.ts`, the function `audienceReach` is built
  on): in a conversation that is the requester's alone (or not created yet),
  every project they may chat in, restricted folders they may read included;
  shared with at most ten named people, the closed projects and the active
  ones every reader may open; visible to the project or the office, or shared
  wider, the closed projects. Never a restricted folder in a shared
  conversation.
- **Recorded before it runs.** `recordCrossProjectHandOut`, the lookups' own
  record, takes the conversation's audience lock (the one every share takes),
  checks the audience is the one the read was judged for, and records the other
  projects the read touches (`conversation_source_projects`) and the restricted
  folders it may carry (`conversation_restricted_folders`), and marks the
  turn's answer, in one transaction. A conversation shared in the meantime
  records nothing, and the read is refused (`READ_REFUSALS.audienceChanged`).
  The record is judged when read, so a project closed now restricts nobody.
  The answer's id comes from the agent in `x-answer-message-id`
  (`turn_answer_message_id`), as the other internal tools send `answerMessageId`.
- **What a read may carry.** A route answers as the requester and does not say
  which folder its content came from, so a read of a whole project records
  every folder of it that restricts someone and the requester may read: over on
  purpose. A read listed in `AUDIENCE_READS` (`read-gate.ts`) says what its
  answer is: one document's content (`document-get`, `document-text-get`),
  which records the restricted folders on that document's path, the folder a
  lookup's passage of it records; or a project's facts (`project-get`,
  `project-profile-get`), which records no folder. In a solo conversation the
  conversation's own project keeps the record it always had: every folder of it
  that restricts someone and that the requester may read.
- **A shared conversation** runs only the `AUDIENCE_READS`: every other route
  answers with the requester's own view (their projects, their inbox, a member
  list's admin-only fields, their own held uploads), which is not the
  audience's. A listed read there is refused when what it names sits in a
  restricted folder, is a file still held by screening, belongs to another
  conversation, or lies outside every project. No backend read runs there, and
  no redirect or presigned link is handed on (`LINK_BEARING_OPERATIONS` are
  never listed).
- **A backend read in a turn** (`knowledge-search`, `passage-read`,
  `document-look` and the measures) is judged by the `projectId` it names, as
  any read's target, and always rides the turn's own signed envelope: named
  none, it reads the turn's project; named another, it is refused with
  `other_project`. A turn never signs a new envelope.
- **The person's own shelf** („Meine Ablage“, ADR-0193). A read that names
  `scope: personal`, a document on that shelf, or a route under
  `/api/personal-shelf/` (`servesOwnShelf`, `operation.ts`: its folders and its
  bin, `folder-list` and `folder-change` with `shelf: personal`) runs only once
  the shelf is admitted for the turn (`admitPersonalShelfRead`): in a
  conversation without a project that is the person's alone, under the turn's
  signed decision, recorded on the chat. Anywhere else it is refused with
  `READ_REFUSALS.personalShelf`; a turn without a conversation is refused it
  outright. A person's own token reaches their shelf through the `mcp` door and
  no other door reaches anyone's (`mayReachPersonalShelf`); every route names
  the caller's own shelf, never another person's (`requireShelfRead`,
  `requireShelfWrite`). A write there is a card like any other: the turn files
  it only once the shelf is admitted the same way, and the card records the
  proposer's own shelf (`ownShelfOfProposal`, `proposed_changes.own_shelf_of`,
  which a CHECK holds to the proposer, no project and a chat); anywhere else it
  is refused with `READ_REFUSALS.personalShelf` and no card is filed. Accepted
  by that person, the applier's call carries `ownShelfApplier`
  (`applierOrigin`) and files on their own shelf. Accepted by anyone else, or
  without the record, the call reaches no one's shelf, and a turn never writes
  there itself.
- **Unchanged.** A read whose answer can carry any project's content without
  naming one declares `spansProjects` in the catalog (`always`: similar
  passages, the project list, the inbox, the holds, quarantine and deletion
  queues, the download log; `unlessScoped`: the conversation and proposal lists
  without a `projectId`) and is refused in a project's conversation: it is the
  requester's view of every project, not one the reach can be checked against.
  `read-gate.spec.ts` lists every other agent read that names no place, each
  with the reason it carries no project's content. The three `cross-project-*`
  lookups span projects too, but judge their own reach and record their own
  hand-out in the route (`selfJudged` in `operation.ts`), so the gate lets them
  through in every conversation; `read-gate.spec.ts` pins that exactly these
  three carry the mark. A read naming something the
  lookup does not find (a held upload a reviewer could open, a mistyped id, a
  `resourceType` it cannot place) is refused, except the conversation's own id
  before its row exists. A read of another conversation that drew on other
  projects is refused: its record is not copied.
- **No conversation.** A person's token (an outside agent, a script) reads with the
  person's reach: nothing to judge. A turn without a conversation (a run, a headless
  turn) reads only the project it was started in: no other project, no conversation
  and no one's own shelf (`judgeTurnWithoutConversation`), and one with no project
  reads nothing that names a place.

Every refusal is an English sentence in `READ_REFUSALS`, which the model words
for the reader (see [English only](#english-only)). Not covered: in a
conversation outside any project, a spanning read still runs unrecorded, and a
later share hands its answer to the new readers.

A write is a proposal wherever it is made. In a shared conversation it is
refused when it names a project outside the audience's reach
(`proposalReachRefusal`): its card, and what the change returns, sit where every
reader reads them. In a solo conversation the confused-deputy check (the
requester may read every target) is the whole check. A write the agent makes
directly (`agentWrites: 'direct'`) passes the same two checks in `write-gate.ts`
instead of the read gate, and a canvas write everyone who opens the document
sees (`SHARED_WRITES`) is refused once the conversation recorded a restricted
folder, another project or the owner's shelf. A direct write is the person's
own call, so it needs the person's permission: since its memory notes moved
onto the door (ADR-0221 step 4), an agent can no longer write a project note
for a member who lacks `project:memory:write`, which the internal memory route
it used before never asked. The agent writes every note through
`memory-note-create` (`/api/memory/notes`), whose `scope` hands it to the
project, organization or personal path with that path's own check
(`bff/memory-notes/service.ts`). A memory route takes the fields only the agent may
send (the restriction, the judge's verdict, the salience, the provenance) only
when `actingReaderIsAgent()`, and the conversation from `actingTurn()`
(`bff/projects/agent-memory.ts`).

`read-gate.spec.ts` walks the real catalog and every backend operation with the
real judge, and fails if any read outside `AUDIENCE_READS` reaches
`callOperation`, or any read reaches `callBackendOperation`, in a shared
conversation. `read-gate.integration.spec.ts` proves the reach, the record, the
refusals, a share racing a read and the same record as `cross-project-search` for one
document against Postgres.

`annotationsOf` in `operation.ts` states every hint: `readOnlyHint`,
`destructiveHint`, `idempotentHint`, `openWorldHint`. A hint left out would
default to "destructive" in the MCP specification.

## Search mode

The server presents the catalog one way: search mode. MCP has no standard tool
search, and a client that lists 200 tools pays for them in every conversation.
A client sees `search-operations`, `describe-operation`, `call-operation` and
`report-missing-operation`; an outside agent also `proposal-get`, the tool the
agent's proposal card is drawn from, and the card's two app-only buttons a host
keeps from its model ([MCP Apps](#mcp-apps-cards-in-the-persons-own-assistant)).
The agent searches, reads one schema, calls. A search that clearly matches one
operation (its exact name, the only hit, or twice the next hit's score) carries
that operation's description and input schema as `match`, so describing it costs
no round (`clearMatch`, `discovery-search.ts`). The agent in-product binds only
`search-operations` and `call-operation` as `search_operations` and
`call_operation`, and reaches the other two by name through `call_operation`.

Tools mode (`?mode=tools`, one MCP tool per operation, about 400k characters a
client loaded in every conversation) was retired in December 2026: the catalog's
own search, schemas and code mode do its job ([ADR-0224](../adr/0224-retire-the-doors-tools-mode.md)).
The door ignores `?mode=` and serves search mode whatever it says.

So that an agent knows what to search for, the office door's server
instructions end with a list generated from the catalog: one line per domain,
naming the nouns of the operations every caller of the door sees (on the door
for outside agents and the agent in-product alike, behind no feature flag, no
sensitivity and no [code-mode tier](#the-code-mode-tier)), most-used noun first (`capabilityLines`, `door/capability-list.ts`,
nouns from `AGENT_NOUNS` in `agent-nouns.ts`). A noun only some callers see is
left out, so the list names nothing withheld from the reader.
`mcp-server.spec.ts` holds the whole instructions under 2,000 characters.

`report-missing-operation` is how an agent says "I wanted to do X and found
nothing", or that an operation it did find confused it. An optional `category`
(`missing_operation` by default, `tool_description`, `input_schema`,
`error_message`, `result_shape`, `other`) says which. It emits
`agent_operation_missing`, which carries the length of the description and the
category and never the words; the tool's own description says so. The name stays,
because the agent and clients call it by that name.

A refusal carries what the next call needs ([One flat
input](#one-flat-input-and-a-refusal-that-prints-the-call)), so a wrong guess costs
one round. A schema larger than 4,000 characters (`layered-schema.ts`; the catalog's median is
333, p95 1,040, and only `bim-model-query` and `project-profile-replace` pass
4,000) comes back from `describe-operation` as an outline: small fields whole,
each large one reduced to its type, description and field names with the
`field` path that opens it. `describe-operation` takes that optional `field`
(a dot path, array items stepped through) and returns just that subtree, layered
again if it is still large. The result carries `layered: true` and `field`.

The meta-tools are written once, `metaToolsFor` in `discovery-meta-tools.ts`, per caller:
the domain list is the office door's (never `platform`). The agent's
`search-operations` offers what its other tools do not cover and drops "Start
here", since knowledge, the law, measuring and BIM models are its own tools; its
`call-operation` says which writes come back as a proposal and lists the ones
that apply at once (`agentWrites: 'direct'`). The agent's client reads its variant from
`packages/agent/src/agent/tools/workspace/meta_tools.json`, which `meta-tools.spec.ts`
writes (`task generate`) and holds current; Python keeps no copy, hands the
model each tool's `inputSchema` with its field descriptions, and renames only
the tool names to its own (`call_operation`).

`search-operations` matches plain words, never a pattern (a regular expression
built from an agent's text would let one catastrophic pattern hold the event loop
for every tenant). Words of one letter are dropped, a query is at most 200
characters, and text with no usable word matches nothing.

Every value search offers (`searchableValues`, keyed `operation#value`, an
unmerged operation by its name) is asked for in English and in German, the
German as an architect types it, in `bff/agent-api/search-asks.json`. A hit
names the operation, never the value, so each ask wants its operation in the
first three, for the outside agent and the agent in-product wherever each
reaches the value (`search-ranking.spec.ts`). A value only the person runs (a
`sensitivity` route the agent is not offered) is asked for under `persons`, and
its search must list none of it and say that such a change matched
(`SENSITIVE_MATCH_NOTE`). A new value fails that spec until it has both asks; a
German ask that finds nothing needs its word in
`operation-search-vocabulary.json` or in the value's summary.

Three more rules shape the ranking. A `phrases` entry in the vocabulary stands for
the words it lists and its own words count for nothing („was ist neu" is the
latest activity, `project-get`, not „neu" = create). Equal scores are broken by
how many of the query's words the operation's own name holds (`nameCoverage`), so
„Grundriss messen" puts `drawing-measure` before `document-read`. A request to
change what a drawing draws (a move, delete or draw verb, a wall, door, window or
line, and a drawing or floor plan: `asksToEditADrawing`) lists no operation that
moves or edits files: `search-operations` says that no operation edits a drawing
and points at `document-look`, `drawing-measure` and `annotation-create`
(`NO_DRAWING_EDIT_NOTE`). A plain search whose better match is a code-mode-only
value says so in `next` and names `code: true` (`hiddenCodeMatchNote`);
`describe-operation` says the same on every code-mode-only value (`CODE_MODE_LINE`).
A backend validation error (FastAPI's list of issues) reaches the caller as one
plain refusal naming each field and what to send (`validationRefusalText`,
`door-problem.ts`), never the raw list.

No operation makes a PowerPoint, Word, Excel or PDF file: the agent writes it in code mode,
in the office's look. So `design-system-get` names those formats in its summary, and a
search that asks to make such a file (`asksToMakeAFile`, `discovery-search.ts`: a format
word such as PowerPoint, presentation or slides, or Word, Excel, PDF, report with a verb
of making) puts the way into `next` (`makingAFileHint`): read `design-system-get`
`view: resolved`, which answers the system's `design` slots and `readme` rules beside
its id (fonts and compiled files stay with `view: one`), then write the file in a
`script-run` script, which answers it; the agent
in-product makes it with its `execute` tool instead, and an outside agent without
`script-run` with its own tools.

What a client pays up front, measured with `tools/list` in October 2026 (about
four characters a token): 4 tools, 3.5k characters for the agent; the same for an
external agent, plus `proposal-get` and the card's two app-only tools since
ADR-0142 (5 shown to a model in an MCP Apps host).

A listed tool states only what says something: each annotation hint only where it
differs from the specification's default or applies (a read states `readOnlyHint`
and `openWorldHint`, a write `destructiveHint`, `openWorldHint` and an
`idempotentHint` that is true), and the title once (`listedAnnotations`).
`describe-operation` and the OpenAPI document state all four hints. Claude
clients defer MCP tools by default; the four meta-tools carry
`_meta["anthropic/alwaysLoad"]` so they stay loaded.

Every call answers one JSON body to a client that accepts JSON
(`createAgentDoorHandler`, `mcp-server.ts`), with one exception on the
2026-07-28 era: the handler answers `responseMode: 'auto'`, which upgrades a
call to SSE only when it sends a message before its result, and the only such
call is `agent-ask-create` with a `progressToken` ([Consulting the agent](#consulting-the-agent-and-the-a2a-door)).
The server declares no `logging`, and asking for input is a result, not a
message; `ask-calls.spec.ts` holds every other call to `application/json`. The
2025-era path (the agent's own client) is its own transport with
`enableJsonResponse`: the SDK's fallback streams whatever the handler's
`responseMode`, and refuses (406) a client that does not name both
`application/json` and `text/event-stream`, so the door serves that era itself.
The edge lets a stream through: the app route's Envoy policies give 3600 s
(`requestTimeout`, `streamIdleTimeout`), no compressor sits on it, and the SDK's
SSE headers (`Cache-Control: no-transform`, `X-Accel-Buffering: no`) keep
Next.js from compressing it, as for `/api/stream`.

Search mode was called `discovery` until October 2026. MCP's own
"discovery" is `server/discover`, so the old name said something it was not.

### One flat input, and a refusal that prints the call

Every field of an operation stands at the top of `input`, beside the value that
picks a variant and `shelf`, `ifMatch` and `idempotencyKey`:
`{ "act": "rename", "id": "…", "displayName": "Site notes" }`. Path, query
and body are the route's affair. `flat-input.ts` places each field where the
route reads it (`placeFields`), and `flat-schema.ts` shows the same form in
`describe-operation` and in a search match. The older
`{ params, query, body }` names the same call and still works, also mixed with
flat fields; a body that is a list stays in `body`. An operation whose route has
one field name in two places gives the second a name of its own in `flatNames`
(`conversation-message-add`: `messageId` for `body.id`); `flat-fields.spec.ts`
fails on a pair without one.

The input is checked before anything runs (`faultsOf`, `input-faults.ts`), for a
backend read as for a route (`backend-input.ts`). A field the operation does not
take, a field in the wrong place and a field given twice with two values are
refused, never dropped: a route's zod strips an unknown key, so the caller would
be answered as though it held. A field the route takes and the door does not show
is listed in the operation's `unshownFields`.

A refusal says in one line what is wrong and then prints the corrected call:

```
Not run: document-update act rename has no field "name"; it goes in "displayName".
Send: call-operation {"name":"document-update","input":{"act":"rename","id":"…","displayName":"Site notes"}}
```

- The printed call runs as it stands. `call-repair.ts` repairs a name, a place, a
  value (`"5"` for 5, a near choice), a retired operation name, and prints the
  result only when the same check accepts it. What it cannot decide it names and
  prints no call: a missing id comes with the call that gives it
  (`id-sources.ts`), an unknown field with no near name with the fields there are.
- No refusal carries a schema; `describe-operation` does. A call longer than
  6,000 characters, and any call of an operation whose route is `sensitivity:
  'secret'`, is described and never printed, and a secret's value is never
  repeated.
- The first words say what happened (`first-words.ts`): `Not run:` (the input),
  `Not found:`, `Not saved:` (a newer version), `Not allowed:`, `Failed on our
  side:`. The last says whether anything changed. The full text is the problem's
  `detail` too, because some clients show only `structuredContent`.
- A save against an older version says what changed since, by whom and when, and
  prints the call that saves anyway. `VERSION_GUARDS` (`version-conflict.ts`) names
  for each such write the read that says so; its spec fails for a write with a
  version and no row.

`wrong-calls.spec.ts` sends the kinds of wrong guesses measured in real chats and
runs every printed call through the same check. In the product's own agent,
`agent/common/merged_routes.py` (`in_slots`) places flat fields for the presenters
that read a call before it is sent; the model's own call goes to the door as it is.

## Core workflows

An outside agent should run the office's everyday work as well as the agent
in-product does. Each core workflow has a written minimal operation set: the
fewest operations, in order, that do it reliably. The sets live in
`CORE_WORKFLOWS` (`core-workflows.ts`), each with its goal, how an architect
asks for it in English and in German (`core-workflow-asks.json`, data beside
the English the agent reads), and per step the operation, its variant value
where it is not the default, what the step contributes and the words an agent
would type into `search-operations` to find it. A read that only gives an id,
such as `project-list`, appears once per set.

`core-workflows.spec.ts` holds each set to what an outside agent can do: every
step is offered on the office door and visible to an outside agent holding
every feature flag, its value exists and is offered to outside agents, its
words find its operation in the first three of `search-operations`, no set
names an operation and value twice or takes more than six steps, and every set
is asked for in both languages. The guide resource (`workspace://guide`)
ends with the sets, one line each, built from `CORE_WORKFLOWS` by `guideText`
(`door/index.ts`): only the sets whose every step and value the reader may run,
so an office without `review-invites` and `review-meetings` is not sent into the
review round.

| Workflow | Operations, in order |
|---|---|
| Drawing set review | `project-list`, `document-list` `view: sheets`, `document-revision-get` `view: changes`, `document-look`, `annotation-create` |
| Law question with sources | `project-list`, `law-lookup`, `passage-read` |
| File, find and read documents | `project-list`, `folder-list`, `document-upload`, `workspace-search`, `passage-read` |
| Review round with meeting and minutes | `workspace-search`, `review-change` `act: start`, `act: meeting-start`, `act: meeting-record`, `act: meeting-change`, `act: minutes-save` |
| Delegate a task | `project-list`, `task-change` `act: delegate`, `task-get` `view: runs`, `task-get` `view: run`, `task-change` `act: run-review` |
| Draft and file | `project-list`, `design-system-get` `view: resolved`, `document-upload` |
| BIM model | `project-list`, `bim-model-get` `view: list`, `bim-model-query`, `ifc-measure` |

`act: delegate` takes the four kinds of work that each have an engine of their
own (`DELEGATABLE_TASK_KINDS`, ADR-0051), the same four the person delegates
through the chat; any other work is `act: create` with a prompt and an optional
skill, as the task form in the UI makes it.

A change that removes, renames or withholds an operation or a value in a set
updates the set in the same commit; the spec fails until it does.

## English only

Everything an agent reads from this server is English, one word per concept:
operation names, summaries, descriptions, schema descriptions, the meta-tools,
the server instructions, refusals and proposal summaries (AGENTS.md, "Industry
standard first"). German is for people, through i18n, and for domain data
(document names, addresses, legal citations such as "OIB-Richtlinie 2"). The
words are in [`../glossary.md`](../glossary.md#agent-surface-and-standard-terms).

- A route that words a refusal in the person's locale (`getLocale()`) answers an
  agent in English: `dispatch.ts` runs the call with the reader `agent`
  (`ActingReader`, `acting-session.ts`), and `getLocale()` returns `en` for it.
  A person applying a proposal reads the route's words in their own language.
- The backend operations carry their own English descriptions
  (`backend-operations.ts`), layered over the fixture's: those are the agent's
  native tool descriptions, written for a German office, and stay as they are
  until the core-agent wave. Their input schemas keep the fixture's text with
  `ENGLISH_GLOSSES` applied.
- `english-only.spec.ts` reads what `initialize` and `tools/list` hand a client,
  what `describe-operation` shows of every operation and variant, the OpenAPI
  document and every string literal under
  `lib/agent-api/` and `app/api/mcp/`, and fails on a German word (an umlaut,
  a stem or a prose word of `ci/german_stems.json`). Domain data passes only
  through its `DOMAIN_DATA` list, each entry with a reason. Its Python half is
  `packages/agent/tests/tools/workspace/test_english_only.py`, for what the workspace
  tools tell the agent's model.
- Not yet: the internal routes the agent's native tools call still refuse in German
  (`AGENT_REFUSAL_LOCALE`); see ADR-0122, "Follow-ups".

## What the door offers

The rule ([ADR-0122](../adr/0122-everything-a-person-can-do-an-agent-can-do.md),
its amendment on what the door offers): a calling agent comes to
the agent for what it cannot get elsewhere. The office door offers

- **the office's workspace**: projects, documents, folders, reviews,
  annotations, tasks, conversations, people, memory, the skills the office
  writes, and access administration behind the `access` guard;
- **the agent's domain knowledge**: the legal corpus (`knowledge-search`,
  `passage-read`, `law-lookup`), BIM/IFC analysis of the office's models
  (`ifc-*`, `bim-*`), `files-browse` (list, tree, find, grep and read the office's documents by path, and a document's revisions), and the domain features that make an office
  artifact (`project-summary-generate`, `project-consistency-check`,
  `project-experience-extract`);
- **the agent itself**: `agent-ask-create`, `agent-ask-get`, `agent-ask-cancel`.

And it offers **the agent's own cards**: an outside agent's host that renders MCP
Apps draws the agent's proposal card in the person's own chat, where they apply
or discard it ([MCP Apps](#mcp-apps-cards-in-the-persons-own-assistant),
ADR-0142).

Everything else a person can do is still an operation, withheld in the
exposure config (`withheld: { category, reason }`, [below](#the-exposure-config)):

| Category | What |
|---|---|
| `external-service` | A service we only proxy or switch; the calling agent has its own (web search and its switch, the geocoder, RIS texts, WorkOS widget tokens and portal links) |
| `product-config` | How the agent itself works: settings, standing instructions, models and versions, zero data retention, LLM keys and provider mode, budgets and usage, upload screening, retention policies, curated skills on or off |
| `model-compute` | Model work the caller can do itself, whose result is no office artifact (titles, citation formatting, skill review) |
| `ui-state` | This person's own screen or device (push devices and preferences, the preference bag, read and unread marks) |
| `evidence` | Bytes kept as proof, which no model reads (a held or filed mail's original `.eml`, ADR-0137) |
| `tenant-content` | A console operation that reads what offices wrote, or changes their own state, across offices: conversations, feedback, ratings, lessons, spend per person, the kill switch, the vector reconcile. Staff use it in the console; no agent does (ADR-0160). One exception: the reads of rated turns (`RATED_TURN`, `platform-answer-feedback-*`) are on the platform door, because a vote opens the turn it rates (ADR-0160, amendment of 2026-12-02) |

A withheld operation reads as an unknown name everywhere: `tools/list`,
`search-operations` (and no hint that it exists), `describe-operation`,
`call-operation`, the A2A door, the agent's proposals and the applier of an old
one. The UI keeps every one of these settings; their routes are unchanged.

- **One rule.** `isOfferedTo(credential, name)` in `exposure.ts` reads the
  config; `canSee` (`policy.ts`) starts with it, so every listing, search,
  describe and call goes through it, `isOnDoor(name, door)` makes a name offered
  to nobody on a door an unknown one there (the applier refuses an old proposal
  of one with it), and `documentedOperations` keeps everything an outside agent
  is not offered out of the OpenAPI document.
- **To offer one again**, replace its entry in `exposure.config.ts` and say why
  in the PR. Its `sensitivity`, if it has one, applies from then on: the
  `secret` and `control` classes and their flags are kept for that reason.
- **The ratchet.** `exposure.config.spec.ts` gives every withheld entry a
  category and a reason, and the config's diff (and `tests/fixtures/exposure.json`'s)
  is the review. `agent-reachability.spec.ts` fails an offered operation on a
  product-configuration path (`CONFIG_PATH_PREFIXES`: `/api/organization/settings`,
  `/model-config`, `/llm-credentials`, `/web-search`, `/upload-screening`,
  `/budgets`, `/usage`, `/instructions`, `/api/platform/…` and others) unless
  its entry gives the `reason`, and fails an offered operation whose text names a
  withheld one.

### The platform door: a second server

The operator console (`platform` domain, `/api/platform/…`) is the platform's, not an
office's, and is on no office door, for platform staff neither. It has a second
MCP server of its own, `POST /api/platform/mcp` (ADR-0126), for platform staff.

The platform door offers the console's own operations, and of those only the
platform-public ones. MCP servers that run inside the cluster for the team
(Langfuse's, and those that follow) are on neither door: platform staff reach
them through the platform MCP gateway at `platform-mcp.<baseDomain>/<server>/mcp`,
agentgateway behind Envoy (ADR-0154,
[`../deployment/platform-mcp-gateway.md`](../deployment/platform-mcp-gateway.md)).

**Tenant content is on no door** (ADR-0160). The operator's agent (Claude
onboarding a country) runs at a vendor that is no processor of what offices
wrote. So every console operation is classified in
`bff/agent-api/exposure/platform.ts`: `PLATFORM_PUBLIC` (models, prices, the
base corpus, platform skills, limits by organization id, organization names) is
on the platform door; `tenantContent(reason)` (cross-office conversations and
their search, product feedback, ratings and their comments, lessons, flagged
turns, project names, spend per named person, and the writes that change
offices' own state: the kill switch and the vector reconcile) is `withheld`, category
`tenant-content`, on no door for anyone. Every caller of the platform door is an
outside agent, so this one rule is the whole split, read server-side by
`isOnDoor(name, 'platform')`. Staff read tenant content in the console in the browser, where the
route's `platform:*` permission decides, as before. The gateway holds the same
line per server: `tools` in `mcpServers` is `"all"` or an allowlist that
agentgateway enforces (`mcpAuthorization`), and Langfuse's route offers its
configuration tools only, because traces carry every office's turns, and
reads only for prompts and evaluators, because a write there would move them.
`exposure/platform.spec.ts` holds the door: no tenant-content operation is
listed, found, described or called there, and a pinned list and a path pattern
keep the ones known to read tenant content classified as such.

| | Office doors (`/api/mcp`, `/api/a2a`) | Platform door (`/api/platform/mcp`) |
|---|---|---|
| Offers | every domain but `platform`, the agent read tools | the `platform` domain's platform-public operations only (`platform: true` in the exposure config); tenant content on no door |
| Token audience | either office door's resource | its own resource only; neither side accepts the other's |
| Organization | any, with `agent-mcp` on | the platform organization's live membership, whichever organization the sign-in picked, with `platform-agent-mcp` on there |
| Person | a live member | a live member who is platform staff (`isPlatformStaff`) |
| The agent's credential | `/api/mcp` only | refused (403) |
| Writes | run for the person; the agent proposes | run for the operator; the route's `platform:*` permission decides |
| Telemetry `door` | `mcp`, `piloti`, `a2a` | `platform` |

It is the same server, not a copy. Both routes are `mcpDoorPost(door, label)`
(`lib/agent-api/mcp-door-route.ts`): origin check, batch refusal, the principal
with its JSON 503, one charge of the person's `mcp-request` budget, then
`createAgentDoorHandler` over the same catalog and dispatcher. The principal
carries `door: 'platform'` (`principal.ts`, `platformPrincipal`), and the
policy reads it: the principal's audience is `platform` there (`audienceOf`),
so `canSee`, search, describe and call offer what the config marks `platform`
and nothing else; an office operation named on the platform door is unknown,
and the reverse. The server names itself
`workspace-platform` and gives the console's own instructions
(`PLATFORM_MCP_INSTRUCTIONS`).

Fleet-wide writes carry `destructive: true` so the client asks the operator
before each: default models, reasoning efforts, retrieval settings, the price
list (also `idempotent: false`), the norm registry, a forced re-ingest and the
deletes. The kill switch and the vector reconcile are destructive too, and are on
no door at all (tenant content, above). None gained a `sensitivity`;
`platform-audit-portal-link` keeps its `secret` and stays hidden while the
step-up scope is not enforced. The OpenAPI document describes the console's
platform-public operations to platform staff (`documentedOperations` asks
`isRouteOnPlatform`), never the tenant-content ones.

Connecting: the server's URL is `https://<app-host>/api/platform/mcp`, and the
client must sign in **in the platform organization**. The client steps are
the office door's (below), with that URL; a short guide for operators is
[`../deployment/platform-agent-door-runbook.md`](../deployment/platform-agent-door-runbook.md).

### Onboarding a country through the door

The platform door is agent-grade for one job: an operator's agent bringing a
country's knowledge in as a reviewed data release (ADR-0165, ADR-0170). What
makes it so, and where it lives:

| Guarantee | Where |
|---|---|
| A guide the agent reads first, a resource on the platform door only, for a caller who sees its operations | `door/platform/onboarding-guide.md`, `door/platform-guide.ts` |
| Each record type's JSON Schema, the batch limit, the kit's checks | `platform-knowledge-schema-get` |
| `idempotencyKey` on **every** door write, both doors: the first answer again (a 2xx, 400, 404 or 422; a refusal of the moment is not kept), 422 for the key with other input, 503 (nothing run) when the cache cannot be read; per replica without `REDIS_URL` | `door-idempotency.ts`, around the route call in `dispatch.ts` |
| Every refusal as text with its reason, HTTP status and code; a program reads the RFC 9457 problem in `structuredContent.problem` | `door-problem.ts` |
| Per-record results and `dryRun`; problems with an RFC 6901 `pointer`, a `code` and a `hint`; the same proposal again is `unchanged` | `platform-knowledge-records-propose`, `bff/base-knowledge/platform/validate.ts` |
| The kit on a whole request, and submit only when green | `platform-knowledge-validate` |
| Citations from captures of the request, KC-6 on every quote for every proposer and record type (three words or fifteen characters, found in the capture, naming what the record claims); a pasted source checked only by someone other than its author | `platform-knowledge-citation-capture`, `bff/base-knowledge/platform/onboarding.ts`, `validate.ts`, the 0208 and 0209 triggers |
| An edition's text attached inside the draft, from a URL (fetched and read by the public-source fetcher, so no bytes travel in the tool call) or an upload; the kit refuses a manifestation naming a file the base corpus does not hold (KC-1 at `/corpusFile`), so no request is published before its text is there; a file name is one record's (`NAME_TAKEN`), carries the hash of its bytes and is never replaced, and the text is read (`text-get`) and approved only while the corpus keeps the bytes the revision names (`TEXT_CHANGED`, KC-1 on approve) | `platform-knowledge-text-import`, `platform-knowledge-text-upload`, `platform-knowledge-text-get`, `platform-knowledge-text-list`; `bff/base-knowledge/platform/texts.ts`, `text-checks.ts` |
| The person's yes for a source check (`personDecidesWhen`), approve, publish, rollback, entitlement, home country, and a platform skill's publish, edit or delete; `decideAt` for a client that cannot ask | `personDecides` + `requiresPersonConfirmation` in `catalog/platform-knowledge.ts`, `catalog/platform-skills.ts`; `requirePersonDecision` at each route |
| Four eyes with one deferral (ADR-0176): an author approves alone only with `override: {reason}`, `platform:knowledge:approve_alone` and the person's own yes, never on an agent's word; the request is marked `approval: single`, stays in the overview's `queue` until another person's review confirms or disputes it, and a disputed one is not published further (rollback stays the person's decision) | `decidePlatformChangeRequest` in `bff/base-knowledge/platform/service.ts`; the 0214 triggers; `approve-alone.integration.spec.ts` |
| A country's sources as records (ADR-0174): KC-7 on the api tier, testing hosts usable by their own request for 24 hours, `source-test`, `source-status`, a write-only key on the person's yes, monitors that open change requests (`origin: monitor`) and never publish | `catalog/platform-sources.ts`; `bff/base-knowledge/platform/sources.ts`, `source-service.ts`, `source-checks.ts`, `monitor.ts` |

A `fetched` capture is made by the api tier (`POST /v1/public-sources/capture`)
because the public-source fetcher admits only the backend roles. The measure is
`onboarding-door.integration.spec.ts`: a scripted client with no model takes AT-9
through all of it. The operator's runbook is
[`../operations/country-onboarding.md`](../operations/country-onboarding.md).

## The exposure config

`apps/workspace/bff/agent-api/exposure.config.ts` is the one place that
decides who sees each capability (ADR-0122, amendment of 2026-10-21). Every
catalog operation and every agent read tool has exactly one entry; a name that
is no operation, or an operation without an entry, does not compile (the object
`satisfies Record<OperationName | BackendOperationName, Exposure>`), and
`exposure.config.spec.ts` fails as well.

**Reading an entry.** A row states what the operation needs from the call, never
which agent calls (ADR-0225). A row with no needs is offered to every client: a
person's token (an outside agent, a script), a turn of our agent, the A2A door and
the OpenAPI document.

| Field | Values |
|---|---|
| `needs.turn` | absent for every client; `'never'`: no turn credential (an ask, the recursion lock; a decision on a proposal, since a card cannot decide a card); `'only'`: a turn credential alone (a turn's own proposal, `proposal-create`; the intake job's reads and writes, which it sends on a turn envelope with its job id until a job credential exists) |
| `office` | `false`: on no office door for any client (held mail's text and bytes, the fraud report, an app-only tool) |
| `agentWrites` | how a turn's write runs: `'propose'` (the default) or `'direct'`, with the `reason` |
| `platform` | platform staff on the platform door (ADR-0126): `true` for the `platform` domain, absent elsewhere |
| `app` | an MCP Apps view in an outside agent's host (ADR-0142): `true` on an app-only tool (`catalog/app-views.ts`), with `office: false`: a card's button, listed with `_meta.ui.visibility: ["app"]` |
| `withheld` | nobody: `{ category, reason }`: `external-service`, `product-config`, `model-compute`, `ui-state`, `evidence`, `tenant-content` (a console operation that reads what offices wrote, ADR-0160) |
| `reason` | the reviewer: why the row is not simply offered to every client |

Two needs live on the operation, not the row, and are read against the call for
every client alike. Its `sensitivity` is seen only under the grant the call
earned (`sensitiveGrant`), which a turn never holds. "The person decides"
(`personDecides`, `requiresPersonConfirmation`, a destructive write) asks the
person: a card for a turn, form elicitation for a person's token, a refusal with a
link where the client cannot ask. `exposure.config.spec.ts` keeps such a write a
proposal for a turn, never `'direct'`.

The constants in `exposure-presets.ts` name the common rows: `OFFERED` (every
client), `PLATFORM_PUBLIC` and `tenantContent` (in `exposure/platform.ts`),
`SENSITIVE` (the grant decides), `DECISION` and `ASK` (`turn: 'never'`), `TURN_ONLY`
and `HELD_MAIL`. Every client writes
a memory note, at any scope, with `memory-change` `act: create`; no row of memory is a
turn's alone, and the single-scope routes are gone from the catalog.

**What it decides, and what it does not.** Visibility only: what `tools/list`,
`search-operations`, `describe-operation`, `call-operation`, the A2A door, the
OpenAPI document and the platform door offer, all through `isOfferedTo` in
`exposure.ts`. It does not decide whether a proposal the agent filed may apply: the
applier keeps its own reasons (an ask, a decision on a proposal, a sensitive
operation, an operation off the door). A
`sensitivity` stays on the operation: whether a caller may see a sensitive one
is decided per call from the grant the call earned when its credential was
verified (`sensitiveGrant`, from the organization's opt-in flags and the token's
step-up scope), which no file can know; its entry states the ceiling.

**Changing an entry.**

1. Edit the entry, with a `reason` unless it becomes `OFFERED`.
2. `task generate` rewrites `tests/fixtures/exposure.json` (the docs' and Python's copy) and the
   workspace eval's catalog (what the agent sees).
3. A change to what a turn is offered changes what the agent does: run the workspace set
   of the answer suite before and after
   ([testing-and-verification.md](../contributing/testing-and-verification.md#the-workspace-set));
   its `uses` rows check the job got done with the native tool.

**What it holds today** (545 entries: 537 operations and variants, 8 read tools; counted from `apps/workspace/tests/fixtures/exposure.json` on 2026-12-16, which is the source when the two differ). The fixture keeps two derived columns: `external`, whether a person's token is offered the row, and `agent`, what a turn sees of it (a turn holds no sensitivity grant).

| Column | Count |
|---|---|
| `external: true` | 384 |
| `agent: true` | 364 |
| `agent: false` | 181 |
| `turn: 'never'` / `turn: 'only'` | 8 / 4 |
| `agentWrites: 'direct'` | 16 |
| `platform: true` | 78 |
| `withheld` | 76 (32 `product-config`, 19 `ui-state`, 16 `tenant-content`, 4 `external-service`, 3 `model-compute`, 2 `evidence`) |
| `app: true` | 2 (the proposal card's buttons, the fixture's `appTools`; not counted in the entries above) |

A person's token and a turn see the same office rows except 24 (and 4 that only a turn sees), each for a property
of the call: 16 sensitive rows (the grant) and 8 `turn: 'never'`. No operation is a named tool of our agent any
more: the measuring reads, `document-look`, `knowledge-search`, `passage-read`, `files-browse`, `law-lookup`,
`bim-model-query`, `cross-project-search`,
`project-get` `view: brief`, `annotation-create` and `conversation-message-change` `act: draft-file` are found by
`search_operations` and run by `call_operation` like for every client. Our agent's client keeps their status, step,
corpus, source and whether they write by the operation inside the call (`common/door_operations.py`, one table), and
refuses a call to a source the person switched off in `run_call`.

| The agent uses | Instead of |
|---|---|
| `drawing_measure` (the door's `drawing-measure`) | `document-read` `how: measure` (both behind the `drawing-measure` entitlement, ADR-0190: [Operations behind a feature flag](#operations-behind-a-feature-flag)) |

Both paths stay open for the file operations the agent also has `propose_file_change`
for (move, rename, folders, assignments: the native tool refuses a chat in no
project, where the door is the only path) and for the version operations beside
`conversation_draft_file`. A `document-version-submit` by the agent is a proposal the
person confirms: the agent never submitted for review before the door, so the door
does not hand it that power unasked. Forking a draft (`document-version-fork`) and
replacing its text (`document-version-content-replace`) run directly: a draft changes
nothing current, the route lets the agent write only a draft it made in this
conversation (`agent_own`, as for discard), and every write names the `ifMatch` it
read, so the person decides once, on filing or review. A direct write the route
refuses as another's work (`403`, `details.reason: not-agent-own`) becomes a
proposal in `runOperation`, so the agent asked to fix a person's draft still
puts a card in front of them. The rule fails closed: the in-product agent is
known by its door, not by a turn, so its call without a conversation owns no
draft.

Some native tools have no operation, so the exposure config has no entry for them:
`execute` runs the agent's own JavaScript in the code runner and keeps the files in
the conversation's working directory
([agent-code-execution.md](../design/agent-code-execution.md)). The files reach the
project only through `conversation-message-change` `act: draft-file` (the catalog operation
`conversation-draft-file`), which the agent runs through `call_operation` like any other.

An outside agent has the same code mode as `script-run` (`script-run.ts`), offered on
the office door whenever `CODE_RUNNER_URL` is set. The module runs in
the same runner, has `tools` in scope without an import, and calls each
`tools.<operation>` its source names (`operationsCalledIn`; `operations` is only for a name
built at run time) through `callOperationTool`, so each call is the call `call-operation` makes: the person's
rights, the exposure config, the read gate. A call resolves to the result's
`structuredContent`: the operation's JSON object, `{ result }` for a list or any other
value, or `{ result }` with its records for a text answer. No page size
cuts it (the call is marked `via: 'script'`, a property of the call,
not of the client); the runner's own 16 MiB per answer is the bound. Inside a script an operation the
confirmation gate would put to the person (`needsThePerson` in `confirmation.ts`: a
destructive write, a decision only the person makes) is refused with the advice to call
it on its own, because a script cannot stop for the person's yes. The run returns its
value as the printer prints it, its output and calls, and each file it wrote as an item of `content`, not of
`structuredContent`: many clients hand the model only `content`, and a file left in
`structuredContent` reached an outside agent as a name and a size. A file comes back as an
MCP `resource` item (base64 `blob`, media type from its extension, URI
`workspace://script-run/<path>`) while the run's files stay within 4 MiB of base64 in all.
A file past that is staged under the person's upload home, exactly where an upload link
puts bytes (`script-run-link.ts`), and comes back as a `resource_link` the file service
signs for an hour, with its `stagedFileId`: `document-upload` `as: file` with
`fields.stagedFileId` files it without sending it again. A file that can be neither
(the office's storage is full, the file service is down) is named with the reason and the
way to get it: file it from the script with `document-upload`, then `document-get`
`view: download`. A file a look can draw (PDF, Word, Excel, PowerPoint, PNG, JPEG) is
staged the same way even when it comes back inline, so it has a `stagedFileId` too, and the
answer says to look at it with `document-look` `run_file: <stagedFileId>`: an outside agent
checks the deck it just made, whole page or contact sheet, as our agent checks a draft. The
look reads it through `document-get` `view: run-file` (`run-file-rendition.ts`): only the
person it was staged for, only while its link lives (`isLiveUploadLink`), a Word, Excel or
PowerPoint file as its PDF from the same conversion a draft's rendition uses (`officePdf`,
`draft-rendition.ts`). A run from a person's own client has no conversation, so
a look at a draft path from one answers `NO_CONVERSATION`, which names `run_file`. Inside a chat
the turn's signed envelope names the conversation, and `/v1/internal/tools/{name}` binds it for the
call (`_turn_headers`), so the look finds the chat's drafts, with a project or without.
The text names each file (path, size, media type, and where it is, or why it was
not returned, and its `stagedFileId` where it has one) and never repeats its bytes. A run mounts the
skills its source names by path, read-only under `/workspace/skills/<name>/`, as `execute`
mounts them for the agent in-product: each named skill in the person's reach
(`resolveSkills` with the person's reach, the always-on platform skills included)
that carries files, and the skills its scripts import, within the runner's 50 MiB of input
(`script-run-skills.ts`). So a script imports a format skill's own script
(`/workspace/skills/pptx/scripts/…`) as the agent's code does. A skill with no files beside
its `SKILL.md` (an office's own) is named in the answer as left out, with why. A run
also mounts the office's design system, fonts included, read-only at `/workspace/design/`
(`script-run-design.ts`), from `resolveDesignSystem`, the resolver behind
`/api/internal/design-system` that `execute` mounts from, so a deck made through the door
looks as one made in-product; one that does not fit or cannot be read is named as left out.
The answer returns only what the script made or changed: never the mounted skills or
design system. The runner also writes no directory entries into an Office file it returns
(`apps/code-runner/src/zip.js`), which cloud services fail to open. A run
that breaks off after a call is never retried, and its answer names the calls that ran,
because a write among them may have happened; a script gives each write an
`idempotencyKey` so a second run repeats none. A person has at most two runs at a time
per pod, and cancelling the MCP request ends the run.

### The code-mode tier

A few values are rare bulk or maintenance work that has no place in a
conversation. They carry `tier: 'code'` (`AgentOperation`, `operation.ts`) and
run only from code mode. The tier sits on the route, so in a merged operation it
marks the values whose route carries it. The operation decides it, never the
caller: it is the same for every agent and every credential, and it is not an
access rule, since the person's rights are unchanged. The first values:
`document-reingest` `act: reindex-project` and `act: reingest-failed`, and
`document-list` `view: deletions`. The merged summaries and descriptions do not
name them.

What each part of the door does with one:

- `search-operations` leaves code-only values out of its ranking text and its
  domain match, and an operation whose every visible value is code-only out of
  its hits. Its input `code: true` ranks them, and so does a query that is
  exactly the operation's name or one of its routes' old names. A hit then
  carries `codeOnly: true` (the whole operation) or `codeOnlyWhen` (`"act:
  reindex-project, reingest-failed"`).
- `describe-operation` without a `variant` lists `codeOnly` (the values) and
  `runsFrom` (how to run them), and each such value's line ends "(code mode
  only)"; with one such `variant`, or for a code-only operation, it answers
  `tier: 'code'` and `runsFrom`.
- `call-operation` refuses a code-only value with `CODE_MODE_ONLY` (400) and
  points at `script-run`, unless the call is a step of a code run. The refusal
  for a retired route name (`retiredNameRefusal`) says the same.
- `workspace://catalog` lists no code-only operation and ends with a line
  pointing at `code: true`; the capability list of the server instructions
  counts no code-tier route.

A call is a step of a code run when `codeRun` is set on its `McpCallContext`.
`script-run` sets it for every call its script makes. Any client's own code
runner sets it by sending a `tools/call` with `params._meta["workspace/code-run"]:
true` (`codeRunOf`, `discovery-call.ts`). The in-product agent's `execute`
sends that marker on every door call its run makes: `tools_call_body` in
`packages/agent/src/agent/tools/workspace/client.py` adds it while a run's
proposal budget (`run_proposals_left`, set by `tools/execute/code_tools.py`) is
bound, so `execute` reaches what `script-run` reaches.

To add a value, put `tier: 'code'` on its route and add the value to
`CODE_VALUES` in `code-tier.spec.ts`. A code-tier route is never destructive,
sensitive or the person's decision. `script-run` refuses a destructive write
and a decision only the person makes, so such a value would run nowhere. The
spec checks that no code-tier route is destructive, sensitive or the person's
decision, and every door path for a person and a turn credential.

## Surface parity: canvas and chat

The exposure config says who is offered a capability; the parity registry says
where it is shown (ADR-0128). The canvas and the chat are mirrors: what a
person or the agent does on the review canvas, a reader of the chat sees done, and
the other way round. [`parity.config.ts`](../../apps/workspace/bff/surface-parity/parity.config.ts)
has one entry per capability (look, point, highlight, mark, update, delete,
reply, compare Fassungen, ask about a box, open at a place, reference a
document with `#` in the composer, show in the asker's viewer) with its `canvas`
and its `chat` form. A form is a rendering (a component, a card type, a step
kind), an `exempt` line (the surface has no meaning for it), or a `gap` that
names the slice closing it (`V<n>` of the ADR-0128 plan, or `<plan> slice <n>`
for another build spec's, as `drawing-measure slice 6`); the spec fails a gap whose card now exists, so a
closed gap does not stay written down as open.

`parity.config.spec.ts` fails when an op of `internalAnnotationRequestSchema` or
a canvas operation of the catalog has no entry, when a side has neither mirror
nor reason, or when a named component or card does not exist. It writes
`tests/fixtures/surface-parity.json`; `packages/agent/tests/tools/test_surface_parity.py`
fails when a tool of the `canvas` group, `look` or `show_in_viewer` is missing
from it, or an entry names a tool the agent is not bound to.

`show_in_viewer` is the one capability here that moves a person's screen
(ADR-0144). It is an allow-listed AG-UI frontend tool call, bound only for a
turn whose page declared it (`user_message.client_tools`), and only the asker's
live page runs it, after reading the document again in that person's session
with `document-get`, the read every door already offers. It has no route of
its own: no agent moves somebody else's screen, because the tool is the agent's
own and the page that runs it is the asker's. Regenerate it with
`task generate`.

## What deserves a tool

| Layer | What | Where |
|---|---|---|
| 1. Atomic operations | Every person-facing route method is exactly one variant of one operation ([ADR-0223](../adr/0223-every-route-method-is-one-variant-of-one-agent-operation.md)). The layer the rule is checked on | `lib/agent-api/catalog/` |
| 2. Task-shaped tools | Where an agent needs more than CRUD: retrieval, IFC, canvas | `packages/agent/src/agent/tools/`, served through the MCP in phase 2 |
| 3. Workflows and skills | "Brief me on a project"; the skills the agent follows, found and read by every agent | MCP prompts and MCP skills, `lib/agent-api/door/`; `skill-search` and `skill-get` ([below](#the-offices-skills)) |

The Python-only reads (`knowledge_search`, `read_passage`, `list_files`,
`look`, `ifc_measure`, `dxf_measure`, `law_lookup`) reach the
server in phase 2 through an internal backend endpoint, so an external agent
searches with the retrieval the agent uses. Our own agent reads the law the same
way: it calls the door's `law-lookup` through `call_operation` (one-client step 4); the
native `law_lookup` is now only the engine that endpoint runs. The measuring reads do
the same: it calls `ifc-measure`, `dxf-measure` and `drawing-measure`, and the native
tools are the engines behind the endpoint. The office's documents too: `passage-read`
and `files-browse` (which replaced `list_files`' `files-list` and keeps its folder cards,
revisions and filters as `how: "tree"`, `"revisions"` and a narrowed `"list"`, and serves the
`ls`, `glob`, `grep` and `read_file` our agent used to hold over the estate, ADR-0226).

A new workspace capability (a thing a person does) is a route and an operation.
It is not a new Python tool.

## Resources and prompts

An outside agent's client also gets what it reads before its first call, and
the workflows a person starts from it (`lib/agent-api/door/`). The prose is
Markdown beside the module, embedded by `door/docs.spec.ts`
(`task generate` regenerates `docs.generated.ts`); edit the Markdown.

| Resource | What |
|---|---|
| `workspace://guide` | How the workspace fits together, how ids flow, which operation reads what (`guide.md`), then the [core workflows](#core-workflows) built from `CORE_WORKFLOWS` |
| `workspace://glossary` | The office's German words and the catalog words they find: `glossary.md` and the search vocabulary |
| `workspace://catalog` | Every operation this caller may run, by domain, read or write, except code-only ones, with a line on how to find those ([code-mode tier](#the-code-mode-tier)); generated per caller |
| `skill://<name>/SKILL.md` and the files beside it | Every skill the person's agent may read, as MCP skills ([below](#the-offices-skills)); `skill://projects/<projectId>/<name>/…` in a project's reach |
| `ui://workspace/proposal-card` | The agent's proposal card, an MCP Apps view (`text/html;profile=mcp-app`); drawn by the host from `proposal-get`'s result ([below](#mcp-apps-cards-in-the-persons-own-assistant)) |

Prompts: `project-briefing`, `building-law-check`, `my-day` (each
`prompts/<name>.md`, its arguments its `{{placeholders}}`), and
`office-skill`, which loads one of the office's enabled skills by name through
the door, as the person (with `skill-get`; its name completes from
`skill-search`). A prompt states the goal, the constraints and what a
good answer is; it names no sequence of operations, so the agent finds them.
The agent's own client gets neither: it reads neither, and the guide names
operations its door leaves to its native tools.

### The office's skills

Every agent reads the skills the in-product agent follows: the office's, the
person's, a project's, the platform offers the office switched on and the
always-on platform skills, the format skills (`pdf`, `docx`, `xlsx`, `pptx`,
`document-design`) and `execute` among them, with the files beside each
SKILL.md. Nothing about a skill is the in-product agent's alone.

So a skill names the door's operations, never a tool only the in-product agent holds:
`document-look` (which also tiles a contact sheet) for `look`, `script-run` for `execute`, `conversation-message-change`
`act: draft-file` or `document-upload` `as: file` for `conversation_draft_file`,
`bim-model-query` for `bim_model_query`. A tool only ARCHOS's own screen has
(`present_draft`, `presence`) is named in a paragraph that
says "in ARCHOS's own chat" and gives the way for every other client beside it.
`apps/workspace/bff/skills/served-tool-names.integration.spec.ts` fails a served platform skill that
names any other tool of the agent, or shows an input as `{ params, query, body }`. A change to a platform skill's text ships as a
migration that replaces the text and writes the revision again, as `apps/workspace/migrations/0345_door_names_in_skills.sql` did.

A client that loads MCP skills gets them natively. The door serves the
`io.modelcontextprotocol/skills` extension ([SEP-2640](https://modelcontextprotocol.io/extensions/skills/overview),
the shape Claude's "skills over MCP" loads) with the SDK's own
`SkillsExtension` (`@modelcontextprotocol/server/ext/skills`) over a
`SkillSource` in `door/skills.ts`, declared in `server/discover`:

| Method | Answers |
|---|---|
| `skills/list` | One entry per skill `skill-get` `view: search` finds with an empty query (at most `SKILL_SEARCH_MAX`): `uri` `skill://<name>/SKILL.md`, `frontmatter` exactly as the served SKILL.md carries it, and `resources`, the manifest of every file with `sha256:` digest and size |
| `skills/get` | One entry by URI, through `skill-get`; `skill://projects/<projectId>/<name>/SKILL.md` reads with that project's reach, so its skill of that name wins. An unknown URI is `-32602` |
| `resources/read` | SKILL.md or any file of the manifest, through `skill-get` with `file`; text as `text`, other bytes as `blob` |

SKILL.md is rendered from the skill's name, description, metadata and body
(`serialiseSkillMd`), for every holder alike; a platform skill's other files
are the stored ones (`platform_skill_files`). Every read goes through
`readOperationBody`, so the rights are `skill-get`'s: the door offers the
extension only where it offers the guide (an outside agent's person
credential), `skill-get` is visible and the skills feature is on. The
in-product agent's turn is not offered it: it gets the same skills at turn
start and reads them with its own `read_file`.

A client without skills support, a script (`script-run`) and the in-product
agent read the same set through `skill-get`:

| Operation | Route | Answers |
|---|---|---|
| `skill-search` (`view: search`) | `GET /api/skills/search?query=&limit=` | The skills ranked by the words of the task (name, then description, then body; `operationScorer`, so German words find English ones), each with its name, description, origin, scope, metadata, `files` manifest and up to three matching body lines with their line numbers. An empty query lists them all, up to 100. `delivery` is `always` or `offer` for a platform skill and `null` otherwise. With words, `best` is the top match in full: its `body` and its `preferredCards` |
| `skill-get` (`view: one`) | `GET /api/skills/by-name/[name]?file=` | One skill by name: description, metadata, `files` and full Markdown body; with `file`, that one file (`text`, or `base64` for bytes) |

Both read every skill the person may read (`readableSkills` in
`bff/skills/service.ts`: `resolveAll`, which never filters by who asks), the always-on
platform skills included. `resolveSelectableSkills`, which leaves those out,
is the composer's "/" menu only (`view: invocable`): an always-on skill is
already loaded, so a person has nothing to pick. `view: list` is the
management list and leaves them out too, since they cannot be switched. Any
member may read; the routes are gated on the skills feature.

### Records of an answer

The text of an answer is for the model to read. No program reads it: what a program needs
to know is in the result's `_meta` under `workspace/records` (`RECORDS_META_KEY`,
`discovery-results.ts`), alike for every client, or in the result's error status. The
records are never cut at the text cap.

| Record | On | What it states |
|---|---|---|
| `sources` | an answer with passages, a `document-look` | the passages in the order the text numbers them, or the pages looked at |
| `evidence` | every answer that read something | what an answer may be checked against: a catalog read's JSON without the rows our agent wrote itself (`evidence-record.ts`), or the listing or measurement the read tool printed; at most 12,000 characters |
| `proposal` | a write put to the person | `{ id, operation, summary }` of the card |
| `read`, `reads`, `counts`, `measurements`, `data`, `collections`, `looks`, `spans`, `literal` | the backend read tools | what the read did |

A client shows its model `structuredContent` in place of the text, so a person's client
gets none ([what every answer looks like](#what-every-answer-looks-like)). A program that needs the route's JSON (our agent's intake, the reply to a
mark, memory at the start of a turn) asks with `_meta["workspace/code-run"]`, through
`ask_as_program` (`tools/workspace/client.py`). Our programs send the same flat input as
every other client.

Our agent is one such client. `note_door_answer` and `replay` (`tools/workspace/door_facts.py`,
`tools/door_records.py`) put the records in the facts of the tool call
(`common/tool_facts.py`), and the cards, the citations, the answer check and the work
report read those. `test_tool_text_is_never_parsed.py` replaces the text of every answer
with "x" and holds that they stay the same.

### What every answer looks like

One printer (`bff/agent-api/print/`) writes the text of every answer, so every client
reads the same: a person's assistant, a script's author and our own agent.

| Part | What it says | Where |
|---|---|---|
| Head | One to three lines: what this is, how many, in which order, and what holds for every row. A total is printed when the route states one | `shape.ts`, `columns.ts` |
| Body | A table for a list, `label: value` lines for a thing. A value every row shares moves to the head; empty columns and fields are left out | `table.ts`, `shape.ts` |
| Foot | The page each row opens, fields not shown, and at most three calls that follow, each valid as it stands | `index.ts`, `call.ts` |

- **Pages.** A page holds 20,000 characters, or 50,000 when the caller sets a size
  (`limit`, `excerpts`, `max_count`) and for an answer with sources. It ends between
  rows. `answerPage` at the top of `input` reads the next one; the route's own `cursor`
  is named once the last page is reached. A write is never run again to page its answer.
- **Foreign text stays text.** A name is one line of at most 300 characters with `|`
  escaped. Longer text has `> ` in front of every line. The door's own lines start
  with a capital letter and stand outside both.
- **Columns.** A general rule prints every operation under the route's own field names.
  The longest lists have chosen columns in `columns.ts`. A read without them stands in
  `print/without-chosen-columns.json`, which may only shrink.
- **Receipts.** A write prints what was done, each field from its old to its new value
  (`read-before.ts` reads it once before a change of one thing), and the call that takes it
  back (`undo.ts`), or "This cannot be undone." A started run names the call that follows it.
- **Data for programs.** `structuredContent` goes to a call that says a program reads it
  (`_meta["workspace/code-run"]`), to a signed turn, whose presenters still build cards from
  it, and to the proposal card of an MCP Apps host (`reader.ts`). Every other client gets the
  text alone, so the meta-tools declare no `outputSchema`. `describe-operation`'s `answer`
  says what a script receives.

`answer-shape.spec.ts` holds this for every operation, with a hostile name and a hostile
description.

### Icons

Icons (`lib/agent-api/icons.ts`) are small inline SVG `data:` URIs, a light and a
dark variant each, in the brand's ink: one glyph per meaning on the four
meta-tools, the resources and the prompts. The server's own icon (with title
`Piloti`, and `websiteUrl` from `configuredAppOrigin()` when the deployment pins
one) leads with the app's PNG tiles (`public/icons/icon-192.png`, `-512.png`) from
that origin, then the SVG column: a client must render only PNG and JPEG, SVG is a
SHOULD, and Claude's connector UI showed no icon for an SVG-only list. Without a
pinned origin the server lists the SVG mark alone. They add about 4 KB to a `tools/list`.

### Cache hints and trace context

The 2026-07-28 revision puts `ttlMs` and `cacheScope` on the list and read
results (`door/cache-hints.ts`): `server/discover`, `tools/list`,
`prompts/list` and `resources/templates/list` for ten minutes, the catalog
and guide resources too (they follow the person's permissions and the office's
feature flags), `resources/list` for one minute (the projects change;
`list_changed` says when), and the glossary and the onboarding guide for an
hour (they change with a deploy). All
are `private`, never for a shared cache. A tool call has no cache field in the
spec: a client still runs `project-list` each time it wants the list.

A request whose `_meta` carries a W3C `traceparent` keeps its trace id as
`client_trace_id` on the `agent-tool-call` trace, so the calls of one client
turn are found together, and `trace_linked` says so on the PostHog event. The
trace's own id stays ours: Langfuse upserts by id, so a caller-chosen one would
let a caller rename or retag any trace whose id it knows.

On the stream for `taskIds`, each ask is followed in 15-second waits, so a
client that went away stops costing reads within 15 seconds; a read that fails
ends the stream without its result, so the client listens again rather than
taking the asks for ended.

### Listening

A client of the 2026-07-28 revision that attached `workspace://project/{projectId}`
can open `subscriptions/listen` (an SSE stream) and hear
`notifications/resources/updated` for that URI when the project's overview
changes (rename, status, profile, documents), and
`notifications/resources/list_changed` when the office's projects do (created,
renamed, deleted, restored, status). The tool and prompt lists change only with
a deploy, so `tools.listChanged` and `prompts.listChanged` are advertised false.
`resources.subscribe` and `resources.listChanged` are advertised only to an
outside agent on the modern era and only where the project resource exists; a
2025-era request is stateless and cannot hold a stream, so it is told false, and
the agent's own client and the platform door are offered no stream.

- **One hook.** Every write in `projects/repository.ts` ends in
  `announceProject`, and `publishShelfChanged` (every document write on a
  project shelf) also publishes the project. Both go through
  `realtime/door-events.ts`, after the commit, never throwing.
- **Many pods.** The events travel on the hub (`realtime/hub.ts`): one topic,
  `rt:door:events`, over Dragonfly, in-process without `REDIS_URL`.
  `door/event-bus.ts` is the SDK's `ServerEventBus` over it. The handler is a
  module singleton per door (`mcpDoorPost`), so its bus is shared by every
  request of a pod.
- **Tenancy.** The SDK filters a stream only by the URIs the client names and
  checks no access. So `serveListen` (`mcp-server.ts`) cuts the named URIs to
  the projects the person can read, by the read `resources/read` makes
  (`readableProjectUris`, at most 50), before the SDK sees the request; the
  acknowledgement shows what was honored. The stream is opened inside
  `listeningAs(organizationId)`, and the bus delivers only events of that
  organization. An event without one (the SDK's `handler.notify.*`) reaches
  nobody; publish with `door-events.ts`.
- **Not covered.** Access is checked when the stream opens: a person removed
  from a project mid-stream still hears that it changed (a pointer, no content;
  the read is refused) until the stream ends. Project membership changes do not
  publish yet. The edge allows an hour of stream (`EDGE_TIMEOUT`); the client
  reconnects after.

## MCP Apps: cards in the person's own assistant

[ADR-0142](../adr/0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md).
A host that renders MCP Apps (`io.modelcontextprotocol/ui`, spec 2026-01-26:
Claude, ChatGPT, VS Code, Goose, Postman; Cursor since 2.6) draws the agent's
proposal card in the person's own chat, from a tool result, in a sandboxed
iframe the host owns. Code: `lib/agent-api/mcp-apps.ts` (the door's side),
`lib/agent-api/catalog/app-views.ts` (what is offered),
`features/mcp-apps/proposal-card/` (the view), through the SDK
`@modelcontextprotocol/ext-apps` (pinned 2.0.3).

```mermaid
sequenceDiagram
  participant M as Host's model
  participant H as Host (Claude, ChatGPT)
  participant V as Card (iframe, ui://workspace/proposal-card)
  participant D as /api/mcp
  participant R as Proposal routes
  M->>H: call proposal-get {id}
  H->>D: tools/call proposal-get
  D->>R: GET /api/proposals/[id] as the person
  D-->>H: text + structuredContent {proposal}
  H->>D: resources/read ui://workspace/proposal-card (cached)
  H->>V: ui/notifications/tool-result
  V->>H: tools/call proposal-card-apply {id} (the person's press)
  H->>D: tools/call proposal-card-apply
  D->>R: POST /api/proposals/[id]/apply as the person (authz)
  D-->>V: {proposal} decided, or {status: 403 | 409}
  V->>H: ui/update-model-context "the person decided proposal X"
```

| Piece | What | Where |
|---|---|---|
| The resource | One HTML document, the same for every office: script and styles inline, CSP declared empty (no origin to load, connect to or frame), no permission, `prefersBorder: false`. Listed in `resources/list` and read with `text/html;profile=mcp-app` | built by `scripts/build-mcp-app-views.ts` into `apps/workspace/mcp-app-views/` (`bun run build:mcp-apps`; `build` and `dev:next` run it; gitignored; copied into the image) |
| The link | `proposal-get` carries `_meta.ui.resourceUri` (and the deprecated flat `ui/resourceUri`). In `search` mode it is listed beside the meta-tools: a host links a view to a tool, and `call-operation` runs every operation | `drawsResultOf` in `APP_VIEWS` |
| The buttons | `proposal-card-apply`, `proposal-card-dismiss`: `_meta.ui.visibility: ["app"]`, not catalog operations (no search hit, `call-operation` answers unknown). Each runs the operation it names (`proposal-apply`, `proposal-dismiss`) through `executeOperation`, so the route's `authz`, rate limit and schema decide; a refusal carries `{ status, code }` | `APP_TOOLS`; exposure `app: true` |
| Who gets it | An outside agent on an office door whose client can draw it: on the 2026-07-28 era, one whose request capabilities name `io.modelcontextprotocol/ui` with `text/html;profile=mcp-app` (read off each request's `_meta` before the SDK serves it); on the 2025 era, which carries no capabilities, every outside client, as before. Not the agent (it draws its own cards and never decides a proposal), not the platform door | `declaresMcpApps`, `appHostOf`, `offersAppViews`, `isAppToolFor` |
| A model's own decision | `proposal-apply` and `proposal-dismiss` carry `personDecides`: an outside agent's call is put to the person first through elicitation, like a destructive write, on a 2026-07-28 client that declares form elicitation; elsewhere it runs as before | `confirmation.ts` |
| Telemetry | A press is `agent_operation_called` / `agent-tool-call` with `decision_source: app` from a client that declared MCP Apps, `app-unverified` from one that declared nothing (the 2025 era); either is the host's word, not a signed answer like `elicitation`. The decision is the proposal's (`piloti.proposal.decided`, the decider the person) | `telemetry.ts` |
| The view's data | `structuredContent` of `proposal-get`, called as its own tool, and of the buttons. `call-operation` answers the same host with text alone | `registerOperationTool` in `mcp-server.ts`, `runAppTool` in `mcp-apps.ts` |

**The view** draws the catalog card for the proposal's kind (`operation`,
`file_operation`, `memory`) through `A2uiCard` with the chat's own receipts;
only the transport differs (`ProposalTransport`: `tools/call` through the host,
no realtime channel). A `project_profile` proposal says to decide it in the app:
its card needs the live profile. The host's theme maps onto the agent's tokens
where the host gives a variable (`host-theme.ts`, the table in ADR-0142), and
`hostContext.locale` picks the language. The bundle leaves out the Markdown
renderer (a view draws no `Text` leaf) and every dictionary namespace but
`chat`, `common` and `nav`; it is about 1.7 MB, held under 2 MiB by
`view-build.spec.ts`.

**What the server cannot tell.** A view's `tools/call` and a model's look the
same on the wire; the host enforces visibility. The buttons grant nothing an
outside agent did not have (`proposal-apply` stays offered to it). A 2026-07-28
client that does not declare MCP Apps never sees them; a 2025-era client that
does not render MCP Apps lists them to its model as two more tools, and a call
of one is recorded `app-unverified`.

**A replayed result.** A host may replay a stored tool result. With no
realtime channel in the frame, an open card re-reads the proposal once
(`useServerProposal`), and every settled state, however the card reached it,
is told to the model in one line ("is applied; it is no longer open; do not
apply or dismiss it").

**See it.** `/dev/mcp-apps` draws the built document in five host frames with
the SDK's own `AppBridge`: host theme light and dark, no host styles, a German
host, read only; a press shows the app-only call and the context line in the
frame's log. **Test it in a real host**: the SDK's
[testing guide](https://github.com/modelcontextprotocol/ext-apps/blob/main/docs/testing-mcp-apps.md)
(`examples/basic-host` with `SERVERS='["https://<app-host>/api/mcp"]'` needs a
bearer token; Claude's custom connector is the simpler probe).

**Adding a view** (the read cards are next): an `APP_VIEWS` entry naming the
operations whose result it draws, an entry in `scripts/build-mcp-app-views.ts`,
a view under `features/mcp-apps/` drawing the catalog card through `A2uiCard`,
and, for a control, an `APP_TOOLS` entry with its `exposure.config.ts` line
(`app: true`) naming the operation it runs. Never a route of its own.

## Adding an operation

Do this in the same change that adds or changes the route. The exemplar is
`catalog/projects.ts`; copy its shape.

1. **Find the domain file** in `catalog/` (`projects`, `documents`, `folders`,
   `mail`, `review`, `conversations`, `collaboration`, `tasks`, `skills`,
   `knowledge`, `bim`, `organization`, `platform`). A new domain is a new file (its array
   `as const satisfies readonly AgentOperation[]`, so its names are a type), an
   entry in `AGENT_DOMAINS` (`operation.ts`), a spread in `catalog/index.ts` and a
   line in its `OperationName`.
2. **Share the schema.** The operation's `body` is the route's own zod schema,
   imported. If the schema is declared inside the route file, move it to a
   `lib/<area>/<x>-wire.ts` module (no `server-only`, no drizzle) and import it in
   both the route and the catalog (`lib/projects/project-wire.ts` is the
   example). Do the same for a query parsed with `parseQuery`. A second copy is
   the drift ADR-0055 exists to prevent.
3. **Write the entry.**

   ```ts
   {
     name: 'project-member-add',
     domain: 'projects',
     summary: 'Add a member to a project with a role',
     description:
       'Assigns a project role to an organization member, or an empty `roleSlug` to clear it. ' +
       '`organizationMembershipId` comes from organization-member-list, not a user id. ' +
       'Needs project:members:manage. Check the result with project-member-list.',
     method: 'POST',
     path: '/api/projects/[id]/members',
     params: projectParams,
     body: addMemberSchema,
     idempotent: true,
     load: () => import('@/app/api/projects/[id]/members/route'),
   },
   ```

4. **Describe each path segment** in `params`: one key per `[segment]`, each with
   `.describe()` saying where the id comes from (`'The project id, from project-list.'`).
5. **State the annotations** the defaults do not get right (below).
6. **Give an example** when the input is hard to get right from the schema
   alone (a patch, a placement, an upload): `examples`, one to three realistic
   inputs. They reach the agent as the input schema's JSON Schema `examples`, and
   `operation-examples.spec.ts` parses each against the operation's schemas.
7. **Say who sees it**: its entry in `exposure.config.ts`, `OFFERED` for office
   work, else the columns and a `reason` ([above](#the-exposure-config)). The
   catalog does not compile without it.
8. **Name what it touches.** If the agent may propose this write and its input
   names an entity the card should show, or the proposal should be refused for,
   that entity must be a target type: `OPERATION_TARGET_TYPES`
   (`lib/proposals/types.ts`), the path-segment or input-key tables in
   `operation-targets.ts`, and `findTargetPlace`
   (`operation-targets-repository.ts`). An entity left out is not on the card
   and `requireTargetsReadable` does not check it; only the route's own check
   applies. Separately, an operation whose answer holds projects, documents,
   task runs or conversations declares `links:`
   ([Links into the app](#links-into-the-app)).
9. **Run the gate**: `cd apps/workspace && bun run test:specs --parallel bff/agent-api/`, then
   `task generate`, which rewrites `tests/fixtures/exposure.json` and the other
   fixtures the catalog feeds; commit the diff.

### Naming

`<entity>-<verb>`, kebab-case, at most 52 characters, unique: `project-member-add`,
`document-version-approve`, `inbox-item-archive`. The verbs in use are list, get,
create, update, delete, rename, move, add, remove, search, export, start, cancel,
approve, reject, publish, submit, restore, archive, allow and release (a legal hold,
a hand-off; a held upload is allowed, never released, because "release" collides
with approval). Project mail (ADR-0137) adds `file` (put a held mail's part into
the project, „ablegen“; never "accept" or "approve", which are Freigabe's),
`dismiss` (say no to a held mail, restorable seven days; never "reject", which
is Freigabe's), `rotate` (replace an address, the old one stops at once),
`follow` / `unfollow` (a standing decision; never "subscribe", which suggests
notifications only) and `detach` (move a filed message out of its Verlauf;
never "delete": nothing is unfiled). Pick one of them before inventing another. Every person-facing route
method is exactly one variant of one operation, never two (ADR-0223).

#### An operation with variants

Where several route methods are one resource and one verb, they are one operation
with a discriminator, `view` on a read and `act` on a write, and a variant per value
(`mergeOperations`, `bff/agent-api/variants.ts`; the first are `folder-list` and
`folder-change` in `catalog/folder-operations.ts`). A variant is the route
operation as it was: it keeps its route, schemas, annotations, `sensitivity`,
`feature` and confirmation flags, and its exposure row is keyed `op#value` in
`exposure.config.ts`. A pair of project and office-shelf routes is one variant
picked by `shelf` (a project id, or `office_shelf`); where the person's own shelf
has the same route, it is the third (`personal`), and a variant without one
refuses `shelf: personal` naming the shelves it has. Every operation that targets
a shelf takes that one word, `shelf`, with the same three values (a project id
from `project-list`, `office_shelf`, `personal`): the routes with a selector in
their own input (`scope` and `projectId`, an upload's `fields`, a search's query)
declare `shelfSelector` (`operation.ts`: where the selector sits and whether it is
required), and `routeCall` (`variants.ts`) rewrites `shelf` into it
(`applyShelfWord`, `shelf-word.ts`) before the route's own checks run, so the old
form and `shelf` reach the same route with the same input. The old fields keep
answering, but `describe-operation` and the descriptions name only `shelf`; a call
that names two different shelves is refused. `knowledge-search` and `passage-read`
(backend operations flagged `shelfWord`) take it too: a project id becomes
`shelf: project` with that `projectId` before the call leaves the BFF
(`shelfWordOfSearch`), and `shelf: base` reads the shared building-law corpus
without a project, so a document a base hit names can
be opened with `passage-read`; the reader restricts its scope to the named shelf
(`restrict_scope_to_shelf`, `read_passage/tool.py`). Each backend operation states
what it `reads` (`backend-project-id.ts`). `documents`: searching, reading, browsing and looking are not
project operations, because a document lies on a shelf and a project is only one of them; `projectId` adds
that project's shelf to the conversation's files, the office shelf and the corpus, and is never asked for.
`project`: the three measuring operations work in one project and ask a person's own client for it; inside a
conversation nothing asks, because the conversation already says which project it belongs to, or that it
belongs to none. `law`: the law lookup takes no project. `passage-read` also takes the key in backticks in a hit's heading as `citation`
(read as `document` and `page` by `ReadPassageInput`), and the door refuses a
backend operation called without an input its schema requires, in plain words and
before the backend is called (`missingArguments`, `backend-operations.ts`). One refusal text
(`shelfRefusalText`) answers a missing or wrong shelf everywhere and names the
three choices and `project-list`. `variants.spec.ts` fails on a route that has a
`scope` enum with `office_shelf` and a `projectId` and no `shelfSelector`, so a new
operation cannot drift. One call runs exactly one
route; `describe-operation` with `variant` shows one branch, and a refusal points
at it. Confirmation judges the variant the input
picks, while the MCP annotation stays worst case: the value lines mark the
destructive values, and a search hit and `describe-operation` without `variant`
say `destructiveWhen` when only some are, so an agent asks before `task-change`
`act: delete` and not before a rename (`call-operation` says to run the rest).
Search finds it under the domain of any value it runs, and by the summaries and
descriptions of the values the caller may see, code-only values aside
([code-mode tier](#the-code-mode-tier)); its own summary and description
name no value withheld from an audience (`variants.spec.ts`), nor a value
behind a feature flag, whose sentence is in `valueText` ([Operations behind a
feature flag](#operations-behind-a-feature-flag)). Telemetry
records `operation` and `variant`. A route keeps its own name as its identity
(OpenAPI, stored proposals, MCP Apps), and a door call by that name still runs it.
Add a capability as a variant of an existing operation before you add an
operation: `agent-catalog-ceiling.spec.ts` holds the office door under
`AGENT_OPERATION_CEILING`, and every name starts with a noun from `AGENT_NOUNS`.
The target list: [`agent-catalog-consolidation.md`](../design/agent-catalog-consolidation.md).

`knowledge-search` with `shelf` omitted reads every shelf the call reaches: with a `projectId` the project, the office shelf and the shared corpus, without one the office shelf and the shared corpus (the signed scope the door builds, the same for every caller; `personal` only when named). `passage-read` and the other shelf reads still need a project or `shelf: base`. `backend-operations.spec.ts`.

The entity is the glossary's word: a `task` is a task definition (standing or
one-off) and a `task-run` one attempt at it; `job` names only a claim-queue item
and is never an operation's entity. The same holds on the wire (ADR-0131):
tasks live at `/api/projects/[id]/tasks` and answer `task`/`tasks`, runs at
`/api/projects/[id]/runs` and answer `run`/`runs`, a task is named by `taskId`
and a run by `runId`, and a run's status is `TASK_RUN_STATUSES`, never a
submission word. The renames of October 2026 (`job-*` to
`task-*`, `run-*` and `task-review` to `task-run-*`, `task-run-list` merged into
`project-task-run-list` as its `taskId` filter,
`document-quarantine-release*` to `document-quarantine-allow*`) are accepted under
their old names for one release (`RENAMED_OPERATIONS`, `catalog/index.ts`), for
proposals filed before and agents that remember them. A shelf is an argument,
not a prefix (ADR-0131 rule 5): the `office-shelf-document-*` twins are the
document operations with `scope: office_shelf` (`document-list`,
`document-summary-get`, `document-by-name-resolve`, `document-name-match`,
`document-revision-candidates`, `document-upload`, `document-delete`), and an
old name that stood for a scope maps to `{ to, input }`: the input is a default
under what the caller sends (`withInputDefaults`, `operation.ts`). A rename that
also renamed fields adds `rewrite`: `document-search` and
`office-shelf-document-search` (one shelf, by meaning) are `workspace-search`
over that shelf (ADR-0136), their `q`, `topK` and shelf rewritten to `text`,
`limit` and the query's `projectId` or `scope`.

A route name a merged operation absorbed (ADR-0223) is retired at the door:
call-operation, describe-operation and script-run refuse it with
`UNKNOWN_OPERATION` and name the call that replaces it, such as
`"annotation-update" is now \`issue-change\` with \`act: update\``, so a stored
skill or an outside agent's script learns the new call from the refusal
(`retiredNameRefusal`, `policy.ts`; `retired-names.spec.ts`). The pointer names
only a value the caller may see; a withheld one is an unknown name. Inside the
BFF a route keeps its name: `findVisibleOperation` still finds it, and only the
door's entry points ask `findCallableOperation`. Every caller of ours sends the
merged name: the Python agent through `merged_call` (`common/merged_routes.py`),
the chat's `call_operation` as the model sends it. PostHog's
`agent_operation_called` carries the new names from then on: an insight over the
history needs both.

### Descriptions

The description is the only guidance that reaches the model. It is at least 40
characters, in English, and says when to call the operation, what comes back,
where its ids come from and what to call next. Name the permission it needs when
that decides whether the call works. `summary` is one line, for search.

A description names only operations the door offers to the same audience
(ADR-0131, rule 8). The agent and an outside agent see different sets, so a
description offered to the agent must not name an external-only operation, and the
other way round. `description-references.spec.ts` checks both audiences against
a baseline that only shrinks. Put the pointer in an operation the audience that
can follow it is offered, or leave it to search.

### Schemas

`body`, `query` and `params` are zod and are exported to JSON Schema by
`lib/api/zod-json-schema.ts`, Zod 4's own `z.toJSONSchema` read as input (a
`.default()` field is optional), which refuses a node it cannot describe. If a
shared schema fails that (`z.custom`, `z.map`, a bare transform), extend the
exporter's `override` when the node is describable, as it does for `z.date`. Otherwise give the operation a looser `body` written for the agent
(`z.object({...}).passthrough()` with the describable fields) and a comment that
the route's schema is the gate. The route's schema is always the gate.

One convention for the version a write was made against. A route that reads the
`If-Match` header (the project profile's PUT) flags its operation `ifMatchHeader`,
and only that operation's input takes a top-level `ifMatch`, sent as the header. A
route that takes the version in its body (a document version's content, approve,
reject and request-changes) declares `ifMatch` in its body schema; the agent
sends both at the top of `input`. An `ifMatch` on any other operation is refused, never
dropped: a version check nobody makes is a lost update. A proposal keeps it, so
accepting later still refuses to overwrite a newer version.

The dispatcher validates the agent's input against the operation's schemas and
forwards the input **as the agent sent it**, never zod's parsed output: the route
parses with its own schema and is the gate, and a transform (`organization-download-log-list`
turns its days into `Date`s) would hand the route something it refuses. A
proposal stores the same original input. A call that leaves out a body whose
schema takes an empty one sends the route `{}`, which its JSON parser needs.

### Annotations

| Field | Set it when | Default |
|---|---|---|
| `readOnly: true` | A POST that only searches or computes. Read the route's service first: a row, a file, a grant or a credential is a write. Add the operation to `read-only-writes.spec.ts` with one line saying why it writes nothing | `method === 'GET'` |
| `destructive: true` | A person confirms it in a dialog: delete (to a bin or for good), revoke, allow, purge. Every variant that bins or deletes carries it, whatever its method (`variants.spec.ts`) | `method === 'DELETE'` |
| `idempotent: true` | Calling twice leaves the same state (a PUT-like PATCH) | GET, PUT, DELETE |
| `requiresPersonConfirmation: { decideAt }` | The call carries a decision the product promises only a person makes, so an outside agent's client that cannot ask the person is refused ([A decision only the person makes](#a-decision-only-the-person-makes)). `decideAt(input)` names the app page where the person decides it. Writes only; say it in the description too | absent |
| `checkBeforeAsking(session, input)` | The call can be refused for something only the server knows, such as a wrong confirmation name. Call the check the route itself makes; an `ApiError` it throws is the answer | absent |

A hard delete with no restore is still catalogued, `destructive: true`, and says
in the description that it cannot be undone. The client asks the person.

A GET is `readOnly` by default, and the agent runs a read-only operation without a
person's card (`callDecision` in `policy.ts`). So a GET route creates, mints or
stores nothing, not even on first read: a route that would make an address, a
token or a row when it is read gets a separate idempotent write for the
creation, and the GET answers "none yet". `read-only-writes.spec.ts` checks
only non-GET operations, so review is the gate for a GET.

### Bytes in and out

The dispatcher speaks JSON to an agent and the route's own encoding to the route.

**Out.** A route that answers a file (PDF, Word, a BCF zip, an Excel workbook) is catalogued like any
read, with `binaryResponse` listing its media types for OpenAPI. `dispatch.ts` reads the bytes; up
to `MAX_INLINE_BYTES` (5 MiB) the result is an MCP `resource` content item (`blob` is the base64,
`uri` is `workspace://operation/<name>/<file name or result>`) next to a one-line text summary. The
base64 never enters `structuredContent` or the printed text. Over the limit nothing is sent, and
the text names the other ways in: `passage-read` for the text in pages, `document-download` for
a time-limited link. A route that redirects (3xx with `Location`) is handed on as a
`resource_link` and never followed server-side; the link is a credential and expires.
`document-download`, `document-preview-get`, `document-thumbnail-get` and `bim-model-source-get`
answer JSON holding such a URL, so they are plain reads, and never run for the agent in a shared
conversation (`LINK_BEARING_OPERATIONS`, never in `AUDIENCE_READS`).

**An office's licensed copy** (a base-knowledge copy marked `licensed`, ADR-0159) is held apart for an
agent, never for the person (`bff/base-knowledge/door-guard.ts`, keyed on `actingReaderIsAgent`). A
copy the person cannot open is a 404 first, so no refusal says it exists. Its file, download, preview,
thumbnail, version content and version diff are refused (`LICENSED_COPY_NOT_SENT`). Any base-knowledge
copy whose text is held (`textHeldFor`: no person confirmed it, whatever its class, or licensed and
unattested) gives an agent no text and no bytes on any of these routes (`BASE_COPY_HELD`, one code), and
no search snippet. `document-text-get` gives of a confirmed, attested licensed copy at most three times its
`quoteMaxChars` per person, edition and calendar day (UTC)
(`LICENSED_QUOTE_CAP_REACHED` past that; design E19). The counter is added to atomically in the shared
cache (`incrementCounter`: INCRBY, with an expiry set once), so two calls in flight cannot both spend the
rest, and it is keyed by the edition, so a second upload of the copy does not reset it. `workspace-search`
and `passage-similar-search` keep a licensed copy's hit and page and replace its snippet with a note, so
repeated queries cannot collect the norm a snippet at a time. A licence that cannot be read is refused
(`LICENSED_COPY_UNKNOWN`) or, for a snippet, withheld. The door has no session id, so the person and the
day are its session. The person's own text pane and viewer read the copy whole.
`bff/base-knowledge/door-routes.spec.ts` holds every one of these routes through `callOperation(..., 'agent')`. The backend read tools the door forwards (`knowledge-search`, `passage-read`, `document-look`) run without a turn capture, so a licensed passage reaches an outside agent listed only (document, page, clause, a note) and a licensed page goes to no model and sends no image; `apps/agent-host/tests/test_internal_tools_licensed.py` drives the door route with the real renderers to hold it. A held mail attachment kept past its erasure for a legal hold (`erasureDeferredAt`) is read by a person
only: `mail-get` `view: held-part` refuses it to an agent (`legal_hold`).

A JSON or text answer is streamed with a cap too, `MAX_TEXT_BYTES` (5 MiB): past it nothing more
is read and the agent is told to narrow the call. The backend operations' answers are read by the
same reader (`readResponseBody`), and their refusals are normalised once, in
`callBackendOperation`, to the routes' error envelope (`{ error, code, details }`), so the agent
reads a refusal from either the same way. The tool result is the printed text, in pages
([what every answer looks like](#what-every-answer-looks-like)), which the agent's client does not cut again. A list route returns lean rows
by default (`project-list`: `view=summary`, `view=full` opts in; `bim-model-list`: each model's storeys and
totals, `detail=full` for the whole extracted summary, paged by `limit` and `cursor`) and never an embedding vector.
A ranked `knowledge-search` gives its first `DEFAULT_EXCERPTS` (6) hits their text and lists the rest by place
(clause and page) under their document; the door's own argument `excerpts` (0 to 50) sets how many carry it. The
door sends the number beside the tool's arguments (`askedExcerpts`, `backend-operations.ts`) and the backend prints
([the form](backend-deep-dive.md#the-grounding-block-a-record-and-the-text-that-renders-it-adr-0061)); the door only puts its operation names
in place of the tools', never in a line that starts with `> `. Nothing is withheld: every hit keeps its number, place
and record, and a hit listed by place is read with `passage-read`. Either service may deploy first: an older backend
ignores the number, an older door prints every text. Input that does
not fit an operation comes back with the reason and the corrected call ([above](#one-flat-input-and-a-refusal-that-prints-the-call)).

**In.** An operation says `bodyEncoding`:

| Value | The agent sends | The route receives |
|---|---|---|
| `json` (default) | the body | `application/json` |
| `multipart` | `{ files: [{ name, mimeType, contentBase64 }], fields? }` | a `FormData` with a `file` part and the `fields` as text parts, as the UI's uploader builds it |
| `raw` | `{ contentBase64 }` | those bytes as `application/octet-stream`, with `Content-Length` |

The schemas are `uploadBodySchemaWith({ ...fields })` and `rawBodySchema` in
`lib/agent-api/upload-wire.ts`: one file per call, at most 32 MiB decoded (the mail import's part
size). The route's own parsing stays the gate, so name the real form fields in `fields` and add a
`agent-upload.spec.ts` beside the route that proves the dispatcher's form passes its parser.

**A file on the caller's own disk** goes up by link instead, since no model writes out a plan of
many megabytes as base64. `document-upload` `as: link` takes `{ name, size, mimeType? }`, runs the
type, size and quota admission of an upload, and answers `put` (`PUT`, a URL, the `Content-Type`
to send), a `curl` line doing the same, a `stagedFileId` and `then`: `document-upload` `as: file`
with `fields.stagedFileId` and `name`, to which the caller adds `projectId` or `scope` and
whatever else a shelf upload takes. The URL holds an HMAC token over the organization, the person,
the staged file id, the exact size and the media type, valid fifteen minutes
(`bff/documents/upload-links.ts`). It is signed with a key of its own, an HMAC of the internal
secret under a fixed label (`uploadLinkSigningKey`), never the raw secret. Minting the link writes
its row in `upload_link_stagings` (`bff/documents/upload-link-stagings.ts`). Its route
(`PUT /api/documents/upload-links/[id]`, a `publicApiRoute` the sign-in middleware lets past) claims
that row before it stores a byte, so a link stores once: a second PUT with the same still-valid
token is `409`, also after its bytes were filed and forgotten, and a token without a row is `403`.
It streams exactly that many bytes into the file service, under the person's own upload home.
Filing them is the person's upload route, with the session: it claims the row's filing (a second
filing of the same staged copy finds nothing), reads the bytes back only from that home and runs
the same shelf write, folder access, screening and quota checks as any upload, then forgets the
staged copy; a refused filing releases its claim so the call can be repeated. Every client gets
the same answer and makes the same calls. Its exposure row states `needs: { turn: 'never' }`:
a turn has no disk to PUT from, and the URL is a credential a shared conversation must not carry.
The token stays out of logs: the edge's access log writes the path without its query
(`EDGE_ACCESS_LOG_FIELDS_WITHOUT_QUERY`, `deploy/pulumi/src/platform/gateway.ts`), the BFF's spans carry
`token=REDACTED` (`observability/otel-traces.js`), and a failed request logs only its path.
Base64 stays the way for a small file. A `script-run` file too large to return inline is staged
in the same home with its own staging row ([the exposure config](#the-exposure-config) says how).
Staged bytes never filed are forgotten by the `upload-link-sweep` Hatchet task an hour after the
link expired, with the link's row, so an abandoned upload or run file stops counting against the
office's quota.

An Outlook archive is three values of `mail-thread-change`: `act: import-start`, `import-part` (once per
part), `import-complete`. They are offered to outside agents only: the agent has no archive to
send, and a part is far past what a proposal may carry (`MAX_PROPOSED_INPUT_CHARS`).
Their routes live in the `mail` domain (`catalog/mail.ts`) with project mail's routes.

Bytes going out follow the same rule as bytes coming in: an operation answers a held
attachment's bytes (`mail-get` `view: held-part`) only after a clean scan, and never to
The agent. The originals of mail, held or filed, are bytes kept as proof and are on no door
(`withheld`, category `evidence`, ADR-0122).

### Links into the app

An agent that found a project, a document, a task run or a conversation can hand the person a
link to it, the way PostHog's MCP puts `_posthogUrl` on its rows. An operation whose answer holds
such objects declares `links: 'project' | 'document' | 'task-run' | 'conversation' | 'inbound-mail'` in its catalog
entry, and `fromOperationResult` adds `url`, the absolute page a person opens, through
`withLinks` (`lib/agent-api/links.ts`). That module is the one table from kind to page: a project
is `/app/projects/<id>`, a document and a conversation are the sharing registry's own deep links
(`describeResource(…).deepLink`, the ones the inbox opens), a task run is its block in its thread
(`chat?session=…&run=…`), or the project's task list when it never had a thread. The objects
linked are the answer itself when it is one (it has the kind's id), else the rows one level in: a
bare list, each array of a page, each wrapped object (`{ document }`, `{ run }`). Nothing deeper,
so a nested object of another kind never gets this kind's link. The project comes from the row's
own `projectId` when it has the key (null is the office shelf), else from the call: the path's
`[id]` under `/api/projects/[id]`, then `projectId` in the query or body. `document-get` answers
its `projectId` for that reason. An answer that already has `url` keeps it.

The URL is absolute, from `configuredAppOrigin()`, never the request's Host; a deployment that
pins no origin gets no `url` at all, rather than a path an agent cannot open. It is the door's
own field, not the route's: the UI navigates with its own relative paths and reads no `url` from
these routes, so ADR-0131's "fix the route" does not apply. A per-operation declaration rather
than guessing from the shape, because `{ id }` is a project in one answer and a document in the
next. The backend operations (`files-browse`, `knowledge-search`) carry no links yet.

### The AI mark on a generated answer

Article 50(2) AI Act asks that text a model generates be marked in a machine-readable way. An
operation whose answer carries such text says how much of it with `generatedContent`
(`lib/agent-api/ai-generated-meta.ts`): `generatedAt('answer')` for `agent-ask-create` and
`agent-ask-get`, `generatedAt('summary')` for `project-summary-generate`, and
`generatedRows('messages', …)` for `conversation-message-list`, whose assistant messages a model
wrote and whose people's messages it did not. `fromOperationResult` then adds
`_meta: { aiGenerated: true, digitalSourceType }`, IPTC `trainedAlgorithmicMedia` when a model
wrote all the text the answer carries and `compositeWithTrainedAlgorithmicMedia` when it carries
a person's too. Every ask path goes through that seam: the single call, the progress stream and
the tasks extension's inline result. An ask still `working`, an empty summary and a page of a
person's messages carry no mark, and a stored document read back is not marked here: it carries
its own marking (`@/lib/ai-provenance`). The A2A door marks the answer artifact the same way, in
the artifact's `metadata` (`bff/a2a/task-mapping.ts`).

The key carries no vendor prefix: MCP reserves prefixes for itself and allows a plain key, a
prefix of ours would put the product's name into a wire name (ADR-0149), and no standard key for
this exists yet. `digitalSourceType` beside it is the standard's own word.

### Operations behind a feature flag

An operation that sits behind an organization's feature flag says so in its own
entry: `feature: FEATURE_FLAGS.x` on a catalog operation (`catalog/*.ts`) or a
backend one (`backend-operations.ts`). `canSee` (`policy.ts`) checks it for every
caller, the chat agent included, against the flags of the session the call runs
as (`isFeatureEnabled`), so listing (`search-operations`, the catalog resource) and calling go through the
one check. A caller whose
organization does not hold the flag is not offered the operation; naming it in
`describe-operation` or `call-operation` gets the refusal the route gives
(`feature_disabled`, 403, `featureDisabledProblem`), never the route itself
(`withheldFeature`). The flag is no reason to shut a door: an operation behind
one is `external: true` like any other. `feature-gate.spec.ts` holds this for the
drawing operations, the `document-read` values `measure`, `rooms`, `rooms-export` and `calibrations` (without the
flag `document-read` is offered with `text`, `visual` and `model` only), the rooms operations
(`document-rooms-read`, `document-room-update`, `document-room-correction-revert`, `document-rooms-keep`)
and `drawing-measure` (the `drawing-measure` entitlement, ADR-0190).

A value of a merged operation behind a flag follows its route: the reader
without the flag is not offered it, and its description does not name it. The
operation's `description` is the text every reader shares; each value's own
sentence is in `valueText`, and describe-operation and search show it only for
the values the reader may run (`descriptionOf`, `operation.ts`).
`variants.spec.ts` keeps a value behind a flag out of the shared text. Calling
or describing such a value answers `feature_disabled` (403) naming the flag,
that a platform operator switches it on, and the values that run here
(`featureValueRefusal`, `policy.ts`), never `one of …` as for a value that does
not exist. This holds while the reader may run at least one value of the operation;
an operation every value of which is withheld stays `UNKNOWN_OPERATION`. `review-change` `act: start` needs `review-invites`, its meeting and
minutes values `review-meetings`; with neither, it runs `change` and `respond`
(`feature-gate.spec.ts`).

A backend operation that needs the turn to state a file kind names it in
`statedKinds`: `drawing-measure` sends `stated_kinds: ["pdf"]` with the call, and
`/v1/internal/tools/{name}` states it for that call (`turn_file_kinds.stating`),
as the review view's tape route does. The door checked the entitlement first.

### Sensitive operations

`sensitivity: 'access'` marks an operation that widens who may do what (sharing
grants, folder access, project roles, custom role definitions). `sensitivity:
'secret'` marks one that touches the organization's secrets (LLM provider keys)
or hands out a credential (an Admin Portal link). `sensitivity: 'control'` marks
one that turns a security or compliance control down or off: zero data
retention, upload screening, letting a held file through, lifting a legal hold,
how long the download log and a purged folder's content are kept. A sensitive
operation is always
`destructiveHint` (`annotationsOf`, reads included), is a write except for the
reads `read-only-writes.spec.ts` lists with why they return no secret, and:

- **The agent in-product never sees one** and `proposeOperation` refuses to file one
  (403): accepting a card the agent worded is not the confirmation such a change
  needs (its entry says `agent: false`, and `exposure.config.spec.ts` holds
  that). Nor does it see the person's own decisions: `proposal-apply`,
  `proposal-dismiss` and `agent-change-undo`, which the applier also refuses at
  the click (`PROPOSAL_DECISION_OPERATIONS` in `operation-applier.ts`, its own
  reason), so a card the agent worded never applies another.
- **An external agent sees one only when its organization switched the class
  on**: the entitlements `agent-mcp-access`, `agent-mcp-secrets` and
  `agent-mcp-controls`, off by
  default, read per organization when the token is verified
  (`SENSITIVE_OPT_IN_FLAGS`, `principal.ts`) and kept as the call's earned
  `sensitiveGrant` (`earnedGrant`, `sensitive-grant.ts`), which `maySeeSensitive`
  (`policy.ts`) reads alone. A turn credential earns none (ADR-0225). Rows in
  [`workos-provisioning.md`](../deployment/workos-provisioning.md).
- **And only with the step-up scope `documents:sensitive`,
  and only once `SENSITIVE_SCOPE_ENFORCED_BY_WORKOS` (`sensitive-grant.ts`) is true.** It
  is false: WorkOS does not define the scope yet, so a token carrying the string
  proves nothing. Flip it in the change that records here how the scope is
  defined and granted (on the person's step-up consent) in each WorkOS
  environment.

- **A secret is write-only.** `organization-llm-credential-create` takes the key;
  no answer carries it back, the list shows `keyHint` (the last four characters)
  and a fingerprint, and the door's telemetry carries no input.
  `secret-operations.spec.ts` runs the key operations through `runOperation` and
  the real routes and fails if the key appears in a result, a refusal or a
  telemetry event.

The catalogued ones, and their class, are the `SENSITIVE` map of
`agent-reachability.spec.ts`, which fails when an operation carries a sensitivity
the map does not give it, or none where it does. At the door they are the values
of three operations, one class each, so an office's opt-in maps to one operation
(`catalog/sensitive-operations.ts`); an old route name is refused like any other
(below). Since the
amendment most of them are withheld or on the platform door; the ones still on
the office door are every `access-change` act and `control-change`'s
`hold-release`, `quarantine-allow`, `quarantine-decide` and `thread-follow`, so
`organization-secret-change` is off it:

| Class | Operation | Values (route) |
|---|---|---|
| `access` | `access-change` | `member-add` (`project-member-add`), `member-remove` (`project-member-remove`), `grant` (`sharing-grant-add`), `grant-change` (`sharing-grant-update`), `revoke` (`sharing-grant-revoke`), `visibility` (`sharing-visibility-set`), `folder-access` (`project-folder-access-set`), `role-create`, `role-update`, `role-delete` (`organization-role-*`), `guest-invite` (`review-guest-invite`), `guest-revoke` (`review-guest-link-revoke`) |
| `control` | `control-change` | `hold-release`, `quarantine-allow` (`document-quarantine-allow`), `quarantine-decide`, `thread-follow` (`mail-thread-follow`), `zdr` (`organization-zdr-set`), `upload-screening` (`organization-upload-screening-set`), `project-upload-screening` (`project-upload-screening-set`), `confidential-release`, `deleted-folder-content`, `download-log-retention`, `web-search` (`organization-*-set`) |
| `secret` | `organization-secret-change` | `list`, `create`, `verify`, `revoke` (`organization-llm-credential-*`), `provider-mode` (`organization-llm-provider-mode-set`), `audit-portal-link` (`organization-audit-portal-link-create`); on the platform door, `platform-audit-portal-link` |

A new act that widens access, touches a credential or turns a control down is a
value of the operation of its class, with its line in `SENSITIVE` in the same
change. Its description says that the organization switches it on and that the
person confirms every call; a secret's says the key is write-only.

Applying a proposal checks again: an operation that became sensitive or hidden,
or left the door (`isOnDoor`), after the proposal was filed fails instead of
running (`operation-applier.ts`).

## Exemptions

A route that is not something a person does goes in `NOT_AN_AGENT_CAPABILITY` in
`agent-reachability.spec.ts`, keyed `METHOD /api/path` or `* /api/path`, with a
category (`external-service | product-config | model-compute | ui-state | other`)
and a reason that fits in a line. Something a person does that the door should
not offer is not an exemption: it is an operation, `withheld`
([above](#what-the-door-offers)). The accepted reasons are transport (SSE, the realtime
channel, the proxies), browser sign-in plumbing (the AuthKit callback and
redirect) and typing indicators. "Nobody would ask an agent to do that" is not a
reason; an operation costs a few lines.

A route exported through `internalApiRoute` (a service's token-guarded door: the
purger, the ingest worker's settle push) or `publicApiRoute` (health, signed images, the
protected-resource metadata) is not a person's act, and the walker skips it
(`personFacingRouteMethods`): it needs neither an operation nor an exemption,
and an exemption for it fails as matching no route. A service's webhook stays
on `internalApiRoute`; on `apiRoute` the walker would demand an operation.

## The ratchet

`agent-reachability.spec.ts` walks every `app/api/**/route.ts` and fails when:

- a route method has no operation, no exemption and no baseline entry;
- a route operation is both offered on its own and a variant, a variant of two
  operations, or a shelf pair whose two routes disagree on flags or input;
- the baseline lists a route that is now covered, exempt, or gone (it only
  shrinks);
- an operation is malformed: a duplicate or badly formed name, a short
  description, a `load` that imports a different route than `path`, params that
  disagree with the path, or a schema the JSON Schema export cannot describe;
- an offered operation sits on a product-configuration path without a reason
  in its exposure entry, an `/api/platform` operation is not the `platform`
  domain (or the reverse), or an offered operation's text names a withheld one.
- a person's route is neither a door value (its operation, or the `op#value`
  that runs it, is offered to a person's token or a turn, served by a native
  tool, or on the platform door) nor the person's alone with a reason
  (`withheld`, or `office: false`); and a route that is the person's alone is
  offered to no token and no turn, so it is the person's for every agent alike;
- a path the UI reaches through the `/api/v1` proxy (`PROXY_ROUTES` in
  `bff/proxy/v1-allowlist.ts`) has no entry with its reason in
  `PROXIED_BACKEND_PATHS`.

`exposure.config.spec.ts` holds the exposure config itself
([below](#the-exposure-config)).

The routes that predated the rule were covered one by one until none was left,
and the baseline that listed them is gone: every route now has an operation or
a stated exemption, or `agent-reachability.spec.ts` fails.

## Telemetry

Each MCP tool call is one Langfuse trace, `agent-tool-call`, holding one `TOOL`
observation `mcp.<operation>` with the operation, domain, door, decision,
status and duration as metadata (`lib/langfuse/tool-call-trace.ts`,
[`../observability/langfuse.md`](../observability/langfuse.md)). Never the input
or the answer.

And two PostHog events, sent through the collector (ADR-0119):

| Event | When | Use |
|---|---|---|
| `agent_operation_called` | Each call: operation name (null for a name no operation has: that is the agent's own text), client, status | Which operations agents use, and which fail |
| `agent_operation_missing` | An agent calls `report-missing-operation` | The backlog of operations nobody has written |

## How the agent uses it

The agent reaches the workspace through the same server, as one more client. In a
turn it echoes the turn's signed request-context envelope; the BFF resolves the
person it names and builds the pinned session. Python never signs an envelope. A
read runs when what it names lies in the conversation audience's reach ([above](#reads-in-a-conversation)).
A read of an engine in the agent host (`callBackendOperation`) inside a turn
always carries the turn's own envelope and decision, unchanged, so it keeps the
conversation's shelves; one that names another project is refused (`other_project`,
one-client step 3). Every client reads one text:
with operation names in place of the tools' (`withDoorText`), whoever calls. An operation
that answers with sources (`answersWithSources`: `law-lookup` and `passage-read`) also files
`sources` as records: each passage's `citation`, `title`,
`locus`, `page`, `versionDate` (only when the source states the version's day; a named § is read
from its own dated version, and a § picked out of a whole consolidated law takes the day of its version in force
today, `candidates.picked_versions`), `url`, ids (`documentId`, `workId`, `editionId`), the
version read (`versionId` and `versionNumber`, or `contentHash`) and quotable
`text`, built by `door_sources.py` from the engine's own grounding block; a text past one
page is paged and `sources` stays whole. `describe-operation`'s `answer` names what a script gets per operation: `{ result, sources }` for these, `{ result }` for a text only.
A question of which edition of a guideline binds in a state is answered by `law-lookup` first from the base
knowledge's binding data (`knowledge/law_lookup/edition_in_force.py`, no search), by `knowledge-get`
`view: edition-as-of` from the same bindings before a work's own edition dates (`time/bound-edition.ts`, with the law and provision in `boundBy`), and by
`project-get` `view: base` from the project's site: one source (`makes_binding` relations), three doors, one answer.
With no Land in the question it lists every Land, one line each with its edition, the law, the day since and
any provision that deviates from it; a place the turn only assumes (the office's default place, the project's site) does
not narrow that list, it is named beside it. Each Land the question names gets its edition, in the order asked, by its
whole name, its short form ("Ktn.", "Wr.") or its adjective before a law ("Kärntner BTV", "Wiener Bauordnung"); one in a
comparison ("anders als in Wien", with articles and modifiers such as "anders als die Wiener Bauordnung" or "anders als
in der Stadt Wien", the Länder joined to it by a list word in the same sentence), a name inside another word or name
("Wiener Neustadt", "Südtirol", "Kärntner Straße") or right before a company form ("Burgenland Bau GmbH", "Tirol AG",
nothing between but punctuation such as "&", a period, a dash or parentheses) leaves the site's Land; "3. OG" and "KG Villach" are a storey and a cadastral district, no company form. The
names and aliases are the source's `lookup.territory`, the short forms, adjectives, articles and other words
`configs/places/place-words.json`, read the same way as the search
(`law_lookup/territory_mentions.py`, the cases in `tests/fixtures/base-knowledge/territory_mentions.json`). One the
binding data holds no
record for on that day says so for that Land; the `jurisdiction` argument counts only when the question names no Land
(`Address.territories`). Every binding line says "with deviations (…)"
when a `deviates_from` record holds one, and each deviating provision that is a § of consolidated law comes with the
`law-lookup` call that reads its wording as of the day asked, or else the last day of the law version that line names
(`EditionBindings.law_until`, from the run's other periods); one that stands in an annex is named as one `law-lookup` does not read. `knowledge-search` asked the same question leads with the same table
before its passages (`common/binding_table.py`, `binding_lead`), so neither door answers it from whatever text ranks first.
With `as_of` the same answer is read for that day. Without it, a question about a procedure (filed, eingereicht,
anhängig, Bauansuchen, Antrag) that names its day ("im Nov. 2024", "15. Jän. 2025", "3.3.2025", "15.01.25", "Mitte
2024", "Herbst 2024", "Herbst 24", "Mai 23", "May 15, 2026", "Sep 15, 2026", "15/05/2026", "3/2026", "aus 2024", an ISO day) is read for that day, and the answer quotes the words it read the day from as written
(`law_lookup/procedure_day.py`). The day is the one nearest a procedure word in the same clause ("Bauansuchen vom …",
"am … eingereicht", "seit … anhängig", "anhängig seit …", "seit … anhängig", "Antrag auf Baubewilligung", "Baubewilligungsantrag"); a
date nearer another event ("Bescheid vom …", "Kundmachung am …") is that event's; "vor dem X" is the day before X; "bis",
"spätestens", "längstens", "höchstens" or "maximal" with X is X, said to be the latest day it can be; any other day after
"seit" or "ab" is when a law took effect ("gilt",
"gültig", "anwendbar", "anzuwenden", "maßgeblich"), while a clause saying the procedure itself is filed or pending ("…
ist anhängig", "… gilt als eingereicht", also with "wirksam" beside it) makes it the filing day, including a fronted
or law-first scope whose date modifies its participle ("Für ein seit … eingereichtes Bauansuchen gilt …", "Die OIB-RL 2
gilt für ein seit … eingereichtes Bauansuchen"); a scope phrase without such a participle, such as "… gilt seit … für
eingereichte Bauansuchen" or fronted "Für eingereichte Bauansuchen gilt … seit …", stays a day of effect, and an
adjectival edition word ("… nach der geltenden OIB-RL 2") is no effect verb of the filing clause; a year
or a month number alone ("2024", "3/2026") counts only after "aus", "vom", "im" and the
like, so a law's year ("K-BTV 2024"), a construction year ("Baujahr 24") and a gazette number ("LGBl. Nr. 3/2026") are
no date; a two-digit year is the latest that has come; a date after
"Ausgabe", "Fassung vom", a guideline ("OIB-RL 2 (April 2019)", "Richtlinie vom April 2019") or listed after one
("Ausgabe April 2019 oder Mai 2023") is an edition. A month, a season (Herbst: September to November, Winter: December
to February), a year or "Mitte 2024" is a period, read on its first day, and a season or period takes a two-digit year
too; the answer leads with the period, and with a change of edition within it names both editions, the edition up to
the change and the rule for pending procedures (`law_lookup/procedure_lines.py`). Every date not read as the day is
named with why, impossible dates ("13/2026") and dates without a year ("vom 1. März", "im Mai", "15.05", "1.3.",
"im Nov.") and a shift of a year alone ("vor 2025", "vor dem Jahr 24") included, and without a day the answer says it is today's. With `as_of`, a procedure day, a pending procedure or a transitional
rule asked, or a question about what bound before it lists the
Land's editions by period, first and last day each, then one line per change of edition on procedures pending at it
(`common/binding_periods.py`): the rule the `transition` of the `makes_binding` relation that started the new edition
holds (`keep_earlier`, `take_new`, or `no_rule` when the amending act sets none), the provision that says so, and the
`law-lookup` call that reads it as of the new edition's first day, when it is a § of consolidated law (the day
procedures are counted on can come before the provision is in force: Tirol's § 46 Abs. 4 counts 2026-07-07 and
holds from 2026-07-16). A change whose relation holds no `transition` says
the binding data holds none and prints the `law-lookup` call that reads the final and transitional provisions in the
law that made the new edition binding, by its title (`binding_table.TRANSITION_QUESTION`): today's text while that law
is in force, as of the change once it is not. A question about deviations in a Land whose binding data records none
prints, beside the binding, the call that reads the binding law for its deviations and provisos as of the day asked
(`binding_table.unrecorded_deviations`), so the answer reads the law instead of stopping at the binding record.
A Land the binding data holds no record for on that day is named as unrecorded, never as one where no edition
binds, and a question about what bound before that finds one edition says no earlier one is recorded.
Beside the table its passages are listed by place, without text, unless the call sets `excerpts`: the hits of such a
question are Punkt 0 or an impressum, and their text read as if it bore on which edition binds.
A client that knows no work id gets it from `knowledge-get` `view: works` (`time/works.ts`): the works the office reads, by
id, narrowed by `territoryId` or `q`. `view: edition-as-of` refuses a work it does not read with the closest ids
(`time/closest-ids.ts`) and that call, ready to copy in the flat form (`callText`, `call-text.ts`), and its schema says it is
asked one way only; a refusal names the flat field (`asOf`), never an empty path (`edition-as-of-door.spec.ts`).
The `law-lookup` answer names the edition, the provision that makes it binding and the day since, as far as the records
hold them, and files each such law as a source to cite (`format_edition_answer` in `law_lookup/render.py`). Its text is the
base knowledge's record and says so (`statusNote`); it has a `url` only when the record's source page is on the law source's own host.
The state in the question is read from the source record's `territory`: its `choices` and its `aliases` (English names and
abbreviations such as Vienna or NÖ), so "Vienna" resolves Wien.
A `law-lookup` text with passages says under its count whether each version printed is the one in force today
(`asked.in_force_lines`), names every asked § it does not print with the reason (`asked.unfound_lines`), and says in
one line when a later law of the name replaced the year asked for (`named_law.replaced_note`); the count counts laws,
not the version documents a § is held in. A named law is searched by its name, then without the state in it, then by
the title of the binding record that names it (`named_law.searched_titles`); a miss for a named law prints the
`law-lookup` call with the binding record's title when the question is about a binding edition.
A quote holds the norm's text only: a RIS version page is read from its `Text` block, never its record of dates and
numbers around it (`text_blocks` in the `at-ris` source record), and a footnote such as „*) Fassung LGBl.Nr. 93/2016,
67/2021" stays one line.
`agent-ask` files `answer.sources` and `answer.confidence` (`agent-asks/answer-evidence.ts`): the level and the judge's
reasons come from the stored confidence stage (`metadata.stages.confidence`), which lands seconds after the answer, so
`answer.confidencePending` is true until then, for at most two minutes. A law passage's `url` is its public address; a page of
a file links to that page in the conversation.
Our agent's client turns
those sources back into its citations (`knowledge/law_lookup/door.py`). An operation
that answers with records (`answersWithRecords`) files
what the read did, whoever calls: `reads` (the files or model
read), `measurements` (each value with provenance, tolerance, method and elements),
`read` (its outcome, the document, page and measured shape), `counts` (the places a
count found) and `data` (the engine's whole answer as JSON). A signed turn also gets
`collections` (the collections read: our agent's client admits a restricted folder's read
by them, before the model sees the answer, and withholds it otherwise) and `spans` (how the search ran, for its trace). The backend
endpoint records them while the engine runs (`agent/tools/door_records.py`); our
agent's client replays them into the turn: the activity row, the sources step, the
measurement sources, the count rings and the data `execute` reads. A look (`document-look`, `countsLooks`) is counted by the door for the call's
turn: the BFF keeps the looks spent (`look-budget.ts`) under the turn's answer
message on a turn credential, or under the person's client per 5 minutes on a token,
sends them with the call, and keeps what the endpoint answers; the endpoint runs
the look on that budget (12 looks, 4 whole pages, 3 contact sheets) and every
answer says how many are left. Each look is in the records' `looks`, which our
client turns back into the look card. An image the engine
answers with stays an `image` block, and our agent's client hands it to the model
(`ToolResult.images`, `client.py`). A licensed passage's text (ADR-0164) reaches only a call whose exposure row
says `licensedText: 'signed-turn'` (today `knowledge-search`) and whose turn
credential carries a signed turn decision that allows it
(`may.features.licensedText`); the source record then carries it in
`licensedText`, under the same quote cap, and every other call gets the withheld
note. An operation
that reads the law sources the office is entitled to (`readsKnowledgeContext`) is sent
the knowledge context the BFF resolves for the call, so every client's lookup reads
the released source record and edition ids. A
write runs only when its entry says `agentWrites: 'direct'`; any other becomes an `operation` proposal, shown as a card,
that the person accepts or dismisses (ADR-0105). The accepting person's session is
the one the operation runs in. A turn in no project files the proposal on the
organization, and the same call repeated for the same person while its proposal
is open files nothing new (0178). The proposal is filed in the person's tenant
scope, carries the turn's answer as its origin message, and is refused (404)
when the call names a project, document, folder or conversation the person may
not read: the member's agent cannot put a change to a project the member cannot
see in front of an admin who can. An input longer than
`MAX_PROPOSED_INPUT_CHARS` (20,000 characters of JSON) is refused (422). The
card names each target for its reader, by name where they may read it, shows
every input whole, and keeps „Apply“ waiting until each value shown in part has
been unfolded ([`proposed-changes.md`](proposed-changes.md#operation)). The server answers a proposed write with one line, "Waits for the person: …",
which names the change and the proposal's id;
`call_operation` shows the card from the `proposal` [record](#records-of-an-answer), which states the same
([`proposed-changes.md`](proposed-changes.md#operation)).

What the agent knows before its first call, and how it reports
([ADR-0123](../adr/0123-piloti-works-the-office-through-its-door.md)):

- **The WORKSPACE block** of each turn's context (`lib/turn-context/workspace-block.ts`):
  the asker's organization and project role, the project's name and id, whether
  the conversation is solo or shared, how many inbox items wait, the runs in
  flight, and this conversation's proposals with every status. Ids it names are
  not looked up again, and a waiting proposal is not proposed twice. On a
  question about filing or finding it closes with the office's conventions,
  counted from its projects and stated as "usually" (ADR-0129, behind
  the `office-conventions` flag).
- **The prompt's `<workspace>` facts** (`chat_static_deep.md`): queries in English,
  in the catalog's words; search (which carries the schema of a clear match),
  then call; a record is named, never cited; files and memory have their own
  native doors.
- **One way to each job.** The agent holds no tool of its own for a job an
  operation does: the reads, the office's documents included (`files-browse`,
  ADR-0226), are door operations, so the model never weighs two tools for one
  job.
- **The work report** (`kind: work`): an operations turn ends with what it
  proposed (with the proposal ids), what is blocked and on whom, and what is
  next, drawn after the prose.
- **German requests on the server.** `discovery-search.ts` ranks with
  `operationScorer` (`lib/text/operation-search.ts`): both sides folded, so a
  German query no longer breaks at its umlauts, and the office's words mapped to
  the catalog's (`operation-search-vocabulary.json`). A term matches itself and
  its inflections (the file's `inflections`), never a longer word it starts:
  „Auftraggeber" is not „Auftrag". A one-letter word ranks
  nothing and is dropped; a blank query lists everything, and text with no usable
  word in it finds nothing. When an operation the caller is not offered (one
  with a `sensitivity`) would have ranked first, the search's `next` says so
  without naming it (`SENSITIVE_MATCH_NOTE`): „Mitglied hinzufügen" then lists
  the people list, which grants no access, with that note. The prompt still
  asks for English queries, which need no vocabulary entry.
- **The text after a write.** `call_operation` reads the server's „Proposed"
  line with the proposal's id and summary after it, so the work report and the
  next turn name the same proposal. A 429, from the door or from the route an
  operation runs, reads „rate limited; call again in the next round".

The workspace set of the answer suite measures all of it
([testing-and-verification.md](../contributing/testing-and-verification.md#the-workspace-set)).
## Consulting the agent, and the A2A door

An agent can also ask the agent itself (ADR-0124,
[`../adr/0124-agents-consult-piloti-over-mcp-and-a2a.md`](../adr/0124-agents-consult-piloti-over-mcp-and-a2a.md)).
`agent-ask-create` (`catalog/consult.ts`) calls `POST /api/agent-asks`, which
runs a headless turn (ADR-0106) as the person in their own private thread, with
the trigger `agent_consult`, waits up to 40 seconds and otherwise answers
`working`. `agent-ask-get` then waits up to 40 seconds itself by default
(`waitSeconds: 0` reads the ask as it is), so a model that calls it straight
away makes one call per 40 seconds of answer rather than one per second; on
prod in November 2026 a claude.ai chat made up to nine reads an ask when the
read returned at once. The organization's `piloti-ask` switch
gates it, and the turn's budget pays for it.
An ask may name what it is about with `focus`: a document (`documentId`) and,
optionally, a place on one of its pages (`region`: `page` and an outline of
`points`, the shape a question framed in the app sends). The BFF reads the
document with the person's own rights (`bff/agent-asks/ask-focus.ts`), runs a
new conversation in the document's project when the ask names none, and refuses
with 409 a document the conversation cannot read: another project's, an own
document outside the personal side, another conversation's attachment. The turn
gets the document as its focus and the place as `focus_region`, so it sees the
place cropped in its first call as a question framed in the app does; a server
that would drop the region is refused, never asked without it. On an IFC model
the focus may name an `element` by its `globalId` instead, as „Fragen“ on a
clicked element does in the app: the turn gets it as `focus_element` and reads it
from the model first. On a text file (Markdown, CSV, plain text) it may name a
`passage` by its words, as „Fragen“ on a selection does: the turn gets it as
`focus_passage`. An element on a document that is no model, or a passage on one
that is no text, is refused with 422, and a focus naming two places with 400.
A completed answer carries `answer.sources` (`documentId`, `name`, `page`, and a
`url` that opens the cited page in the agent for the asker) and `answer.confidence`,
both as the answer's message stored them and absent where it stored none: an
answer with neither is not grounded in a document.
`answer.text` is plain Markdown (`lib/agent-asks/answer-text.ts`), for the MCP
door and the A2A door alike: the answer's directive fences, `[[card:N]]`
markers and `:project[key]` bindings go through the same projection as the copy
button (`stripDirectives`), a binding printing the project's value, and the
verifier's German labels become English ones. The stored message keeps the
dialect; the chat renders it. `conversation-message-list` gives every
assistant message's `content` through the same projection when an agent reads
it (`conversations/messages-for-agent.ts`, on `actingReaderIsAgent()`), so an
answer read back from its thread is the text `agent-ask-get` gave; before that
a door-asked answer reached the agent with a literal `[[card:1]]` naming a
card the list does not even carry without `include=metadata`. The browser
reads the same route as a person and keeps the dialect.

**The wait, on the 2026-07-28 era** (`ask-calls.ts`). The ask is the one door
call whose wait is ours; `task-run-start`, the uploads and `document-reingest`
queue work and answer at once, so they have nothing to report. A client chooses
how to wait, per call, in standard MCP:

- *Progress.* A `agent-ask-create` call carrying `_meta.progressToken` starts
  the ask without the route's wait, then reads it with `agent-ask-get` in waits
  of at most five seconds and sends `notifications/progress` between them:
  `progress` is the elapsed seconds, `total` the wait budget (`waitSeconds`,
  default 40), `message` the ask's state. The call ends with the ask as
  `agent-ask-create` would have answered it. Each read is recorded as a
  `agent-ask-get` call.
- *Tasks.* The server advertises the `io.modelcontextprotocol/tasks` extension
  (SEP-2663) in `server/discover` to a caller that runs the ask operations
  itself. A call whose own `clientCapabilities` declares it gets a
  `CreateTaskResult` (`resultType: "task"`) the moment the ask is stored, with
  the ask id as `taskId`, `ttlMs: null` (the ask lives with its conversation)
  and `pollIntervalMs` from `pollAfterSeconds`; an ask that ended at once
  (budget, a busy thread) is answered as the plain call instead. `tasks/get`
  reads the ask through `agent-ask-get`: `submitted` and `working` are
  `working`, `canceled` is `cancelled`, and every other end is `completed` with
  the tool result inline (a `failed` or `rejected` ask is a tool result, as
  today; the task status `failed` is for JSON-RPC errors). `tasks/cancel` runs
  `agent-ask-cancel` and acknowledges, also for an ask that had ended;
  `tasks/update` acknowledges, since an ask never asks back. Each runs as the
  person, so the route's own rule (the asker only) decides; an id that names
  none of theirs is `-32602`, a request that does not declare the extension
  `-32021`. The task store is the `agent_asks` table, so any replica answers
  and `Mcp-Name` routing is not needed. `tasks/get` reads the ask without
  waiting (`waitSeconds: 0`): the client paces itself by `pollIntervalMs`.
- *Task notifications* (`door/task-listen.ts`). A client that declares the
  extension can open `subscriptions/listen` with `notifications.taskIds` (at
  most 20) instead of polling. The door serves that stream itself, because the
  SDK's listen filter drops `taskIds`: it acknowledges the ids that name the
  person's own asks (others are left out of `notifications/subscriptions/acknowledged`),
  pushes each ask's `notifications/tasks` (the full task, as `tasks/get` would
  answer it, the result inline once completed) at once and again on every
  change, and ends the stream with its result once every ask ended. It follows
  each ask through `agent-ask-get` waits of 15 seconds; an end reaches the
  client within the route's 750 ms poll, a start within 15 seconds. A request that does not declare the
  extension is `-32021`. A listen that also names other filters is served for
  its `taskIds` only; the client opens a second listen for the rest. Claude's
  client polls `tasks/get` and does not listen (its docs list
  `notifications/tasks` as not used), so this serves other clients.

A client that asks for neither, and the 2025-era path, get the single call that
waits up to 40 seconds, then `agent-ask-get`'s 40-second waits.

**What a call records about its path.** `agent_operation_called` and the
`agent-tool-call` trace carry `protocol_era`, `client_tasks` (the call declared
the tasks extension), `via` (`tool`, or `tasks/get`, `tasks/cancel`,
`tasks/update`, `subscriptions/listen` for the reads the protocol made rather
than the model) and, on `agent-ask-create`, `ask_path` (`task`, `progress`,
`wait`). Without `via`, a client's `tasks/get` and a model's `agent-ask-get`
were one event, and an ask's read count could not tell which polled.

**The recursion lock.** In-product the agent only proposes writes, and
`lib/proposals/operation-applier.ts` neither files nor applies an ask, so no
turn asks the agent again. The agent does not see the three operations either
(`agent: false` in the exposure config), so it cannot name one or run `agent-ask-get`.

**The A2A door.** `POST /api/a2a` serves the same asks to agents that speak A2A
(1.0, and 0.3 without an `A2A-Version` header), through the official SDK
(`@a2a-js/sdk`). The agent card is at `/.well-known/agent-card.json`. It
authenticates with `resolvePrincipal` like this server, refuses the agent's own
credential, charges `mcp-request`, and answers every method by calling the ask
routes through `callOperation` as the person, so their gate is the gate. Its
token's audience is `/api/a2a` or the MCP door's (`acceptedAudiences` in
`mcp-config.ts`): two resources of this server (RFC 8707), each with its own
protected-resource metadata (`/.well-known/oauth-protected-resource/api/mcp` and
`…/api/a2a`, RFC 9728), each accepted with or without a trailing slash. Any
other audience is refused. The audience check is `jwtVerify`'s; the verified
token's `AuthInfo.resource` is the audience it names.

## Connecting a client

The server's URL is `https://<app-host>/api/mcp`, for example
`https://app.piloti.at/api/mcp`. Sign-in is the WorkOS sign-in the person already
uses, run as OAuth. An organization admin must turn on the `agent-mcp` feature
flag for the organization first; without it the server refuses the person's
agent.

**Claude Desktop** (custom connector): Settings, Connectors, add a custom
connector, paste the URL, sign in when the browser opens.

**Claude Code**:

```bash
claude mcp add --transport http workspace https://<app-host>/api/mcp
```

Then run `/mcp`, pick `workspace`, and sign in.

**Cursor**: in `~/.cursor/mcp.json` or the project's `.cursor/mcp.json`:

```json
{ "mcpServers": { "workspace": { "url": "https://<app-host>/api/mcp" } } }
```

Cursor opens the sign-in on first use.

A client that renders MCP Apps (Claude, ChatGPT, VS Code) shows a proposal the
agent reads with `proposal-get` as the agent's card, with Apply and Discard for the
person ([MCP Apps](#mcp-apps-cards-in-the-persons-own-assistant)). Every other
client reads the same result as text.

A client that does not support OAuth cannot connect yet. Scripts get WorkOS API
Keys later.

`GET /api/openapi` describes the same operations as an OpenAPI 3.1 document
(`openapi.ts`), for anyone who reads HTTP contracts in the standard form. Its
paths accept the app's signed-in session cookie (`securitySchemes.sessionCookie`),
not a bearer token: an agent calls the operations at `/api/mcp`. The operator
console's operations (`platform`) are in it for platform staff only; a withheld
operation is in it for nobody.

The person-facing version of this section, with the copyable address, lives in
the profile (`features/agent-connect/`) and in the user guide
[`../user-guides/connect-your-agent.md`](../user-guides/connect-your-agent.md).
Change a client's steps in both.

## WorkOS dashboard setup

Once per WorkOS environment, by a person with dashboard access. Nothing here is
applied by the deploy.

1. **Enable MCP auth** for the environment (AuthKit, Connect, MCP).
2. **Enable Client ID Metadata Documents (CIMD).** This is how current MCP
   clients register. Prefer it.
3. **Enable Dynamic Client Registration (DCR)** for older clients that predate
   CIMD.
4. **Register the MCP URL, the A2A URL and the platform door's URL as Resource
   Indicators** (RFC 8707): `https://<app-host>/api/mcp`,
   `https://<app-host>/api/a2a` and `https://<app-host>/api/platform/mcp`.
   Tokens are audience-bound to one of them. Either office door takes a token
   for either office door; the platform door takes only its own, and neither
   office door takes it. Any other audience is refused.
5. **Create the feature flags `agent-mcp` and `platform-agent-mcp`**, off by
   default, in the same environment. Turn `agent-mcp` on per organization, and
   `platform-agent-mcp` on for the platform organization only, when
   operators ask for it.
6. **Set the environment variables** on the frontend service, and add their rows
   to the deployment (they are in
   [`../deployment/environment-variables.md`](../deployment/environment-variables.md)):
   - `WORKOS_AUTHKIT_DOMAIN`: the AuthKit domain, without scheme. Unset, the
     external door answers 503 and the agent in-product still works.
   - `MCP_RESOURCE_URL`: the MCP URL, when it differs from the origin of
     `WORKOS_REDIRECT_URI` plus `/api/mcp`. The A2A and platform doors take their
     resources from its origin.

The protected-resource metadata (RFC 9728) is served by the app and names the
authorization server; a client reads it from the `WWW-Authenticate` challenge on
its first, unauthenticated call. The routes that serve it use `publicApiRoute`
and are covered by ADR-0122.

## Related

- [ADR-0122](../adr/0122-everything-a-person-can-do-an-agent-can-do.md): the decision and the options that lost.
- [ADR-0055](../adr/0055-api-first-workspace-primitives.md): one HTTP surface per primitive.
- [ADR-0105](../adr/0105-piloti-works-on-shared-objects.md) and [`proposed-changes.md`](proposed-changes.md): proposals, the person decides.
- [ADR-0142](../adr/0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md): the agent's cards as MCP Apps in the person's own assistant.
- [ADR-0108](../adr/0108-background-runs-act-as-the-person-who-commissioned-them.md): resolving the person on every call.
- [`adding-a-tool.md`](adding-a-tool.md): the Python tools, for task-shaped reasoning.
