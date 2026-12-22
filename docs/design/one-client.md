# Our agent is one client of the door

**Status:** design, 2026-12-16, revised after review. Steps 0 (#2708) to 3 are built; step 4 is built for `law_lookup`, the measuring reads (`ifc_measure`, `dxf_measure`, `drawing_measure`), `look` and `knowledge_search`, and their named tools are retired: our agent runs all six through `call_operation` like every client (no golden run, owner approved). Since ADR-0226 the estate reads are door reads too: `passage-read` and `files-browse` (which replaced `files-list`), so no row keeps a `native:` shortcut; the golden run on that move is not done.
**Related:** ADR-0225 (decides the rule), ADR-0122 (every capability is an operation), ADR-0124 (agents consult the agent),
ADR-0221 (the agent gets every capability from the MCP server), ADR-0223 (merged
operations), [`agent-surface.md`](../architecture/agent-surface.md),
[`agent-catalog-consolidation.md`](agent-catalog-consolidation.md).

## The rule

The office door (`/api/mcp`) answers every agent by the properties of the call,
never by which agent makes it. Our in-product agent is one more client
of the door and holds nothing another client cannot get.

- Writes, sensitive reads, the shared-conversation read gate and answer shaping
  follow properties of the call, stated in the exposure config.
- A decision only a person makes (approve a proposal, sharing, roles, a
  sensitive opt-in) is person-only for every agent alike.
- A stated property never widens access. Dropping a property never widens
  access for a turn credential.
- Two locks stay. No agent asks itself (`agent-ask`), keyed on the turn
  credential. Held intake mail is read only by the job credential.

## What a call carries

| Property | What it is | Where it is set | Who has it today |
|---|---|---|---|
| `credential` | `person`: a person's own token (OAuth bearer or API key). `turn`: the signed envelope of a running turn. `job`: a background job's own credential | a new field on `AgentPrincipal`, set in `principal.ts` by the function that verified the credential (`externalPrincipal`, `platformPrincipal`: `person`; `agentPrincipal`: `turn`) | `job` does not exist yet: the intake job sends a turn envelope and a `jobId` in the input |
| `confirm` | how the person says yes to a write: `card` (it becomes a proposal the person accepts in the app), `elicit` (the client asks the person in the call), or none (the write runs as the person) | from the credential: a turn has `card`; a person's token has `elicit` on a 2026-07-28 request that declares form elicitation, else none. A client may only narrow it | our agent: `card`; an outside client `elicit` or none |
| `turn` | the turn's conversation, its readers, the person's decision on shelves, the focus | only inside a signed turn credential | our agent |
| `sensitiveGrant` | the sensitive classes this call has earned: the organization's opt-in, and the step-up scope, and the scope enforced by WorkOS | computed once in `externalPrincipal` and `platformPrincipal`; a turn credential never earns one | nobody yet (`SENSITIVE_SCOPE_ENFORCED_BY_WORKOS` is false) |
| `appHost` | the client declared MCP Apps, so a press on a card is the person's | `app-host.ts`, read only for a `person` credential | outside clients that declare it |

None names a client. The draft's `writes` is now `confirm`. Its `conversation`
is now `turn`. Its `job` is a credential kind. Its `optIns` is now the earned
grant, and its `answer` is gone: every client gets one text
([Answers](#answers)).

## Confirmation: what is fixed and what is open

Fixed on `develop` by #2708. Applying or dismissing a proposal ran unasked for a
client without elicitation. Now `requirePersonDecision`
(`bff/proposals/service.ts:319`, `:352`) refuses any agent call that carries no
person's yes, and `refusalWithoutThePerson` (`confirmation.ts:135`) answers it
with a link.

Still open:

- Form elicitation is self-attested. The door believes the capability the client
  declares in `_meta` (`declaresFormElicitation`, `confirmation.ts:90`).
- A 2025-era (legacy) request gets no confirmation. `confirmationFor` runs only
  for the modern era (`mcp-server.ts:205`), so a destructive write runs on the
  client's own asking.
- Our agent's card is not a valid confirmation for a sensitive row.
  `proposeOperation` refuses to file one (`operation-proposals.ts:84`), and that
  stays.

Until these are fixed, no client chooses to have its writes proposed
([Open questions](#open-questions-answered)).

## Every place the code branches on the caller today

Counted on `develop` at 3be6b673e9 with
`grep -rnE "isAgentKind|audienceOf|callDoorOf|kindOf\(|pinnedForTurn|external_agent|AGENT_KIND" apps/workspace --include=*.ts`,
without specs and without the unrelated `kindOf` helpers (citations, geocoding,
BCF, minutes, file work, the dev stream), and on the Python side with
`grep -rn "external_agent\|is_archos\|AGENT_KIND" packages/agent/src`.
Paths are under `apps/workspace/bff/agent-api/` unless given.

`call-origin.ts` is not only telemetry. Its door label decides the own shelf,
the personal shelf, the draft writer, the cross-project lookup and the
backend's context kind (rows 8, 22, 34 to 37).

| # | Where | Branches on today | Becomes |
|---|---|---|---|
| 1 | `principal.ts:200-206`, `:222-230`, `:256-267` | sets `actor` to `external_agent` or the agent kind | sets `credential` (`person`, `turn`) and the earned `sensitiveGrant`; `actor` stays a telemetry label until row 7 is gone |
| 2 | `principal.ts:281` | a turn credential on the platform door is refused | stays: a turn credential is minted for the office door |
| 3 | `exposure.ts:14-17` `audienceOf` | actor picks the `agent` or `external` column | goes: the row's `Needs` are read against the call ([The exposure row](#the-exposure-row)) |
| 4 | `exposure.ts:30-35` `isRouteExposedTo` | one boolean per audience | `Needs` |
| 5 | `exposure.ts:52-55` `isAppToolFor` | app-only tools for the `external` audience | `appHost` on a `person` credential |
| 6 | `policy.ts:41-44` `offeredWithoutFeature` | `audienceOf` | `Needs` |
| 7 | `policy.ts:55-62` `maySeeSensitive` | `actor === 'external_agent'`, then opt-in, scope, enforcement | `sensitiveGrant` alone (step 1) |
| 8 | `policy.ts:127-131` `callDecision` | outside agent runs; our agent proposes unless the row says direct | `confirm`: `card` proposes unless the row says `direct`; `elicit` and none run |
| 9 | `conversation-audience.ts:44-52` | the read gate judges only an agent-kind actor with a conversation | a `turn` credential: with a conversation, its audience; without one, the turn's own project only (row 34) |
| 10 | `confirmation.ts:76-77` `confirmationFor` | only `external_agent` can be asked | a `person` credential |
| 11 | `confirmation.ts:135-136` `refusalWithoutThePerson` | only `external_agent` is refused with a link | `confirm` none on a `person` credential; a turn's `card` is its yes |
| 12 | `discovery-call.ts:48-55` `turnOf` | agent-kind actor with a conversation | `turn` |
| 13 | `discovery-call.ts:72-79` backend call | agent-kind actor forwards its signed turn; the door label picks `kind`; `audienceOf` picks the answer text | `turn` forwards; `credential` picks the kind; the answer argument goes (row 27) |
| 14 | `discovery-call.ts:95-98` `pinnedToolRefusal` | the `agent` audience is refused a pinned operation by name | done (step 5): no operation is a named tool of our agent, and the door refuses nobody |
| 15 | `discovery-call.ts:100-102` native refusal | agent-kind actor told to use its native tool | no row is native since ADR-0226; the refusal goes with the `shortcut` column |
| 16 | `discovery-call.ts:200-201`, `discovery-results.ts:59-64`, `:133-139` `presented` | the `agent` audience keeps `structuredContent` past the 40,000-character text cap | done: one printer for every client ([Answers](#answers)) |
| 17 | `discovery-call.ts:204-208` `isOthersWorkRefusal` | agent-kind actor turns a `not-agent-own` 403 into a proposal | `confirm: 'card'` |
| 18 | `discovery-call.ts:250-252` | the `agent` audience's write passes the write gate; others the read gate | any write on a call with a `turn` passes the write gate |
| 19 | `discovery-search.ts:31-32` | the `agent` audience does not find pinned operations | done (step 5), with row 14 |
| 20 | `discovery-meta-tools.ts:45-67` `metaToolsFor` | `inProduct` picks the writes paragraph, the search text and the flat-arguments note | the writes paragraph from `confirm`; the flat-arguments note from whether backend operations are visible; the native-tools sentence goes with step 4 |
| 21 | `app-host.ts:19-20` `offersAppViews` | `external` audience on the office door | `appHost` on a `person` credential: a claimed app host must not turn a turn's press into a person's yes |
| 22 | `mcp-apps.ts:90`, `:108` | `audienceOf` for the app tools | as row 21 |
| 23 | `door/index.ts:139-141` `offersDoorGuide` | prompts and resources only for the `external` audience | every client of the office door; our agent's client does not read them |
| 24 | `openapi.ts:205` | the document lists `external` rows | rows without `turn: 'only'` |
| 25 | `backend-operations.ts:466-469` | inside a turn, a backend read of another project is signed afresh, without the conversation | done (step 3): inside a turn a backend read always rides the turn's own envelope, defaulting to the turn's project; another project is refused with `other_project` |
| 26 | `discovery-call.ts:67` | the read gate on a backend read sees no `projectId` | done (step 3): `runBackendOperation` hands the read gate the named `projectId` (`backendReadShape`) |
| 27 | `backend-operations.ts` `callBackendOperation` | the `agent` audience got the raw body; others `withDoorText` | **done (step 4):** one text for every client, `withDoorText` whoever calls |
| 28 | `own-shelf.ts:6-16` | door `mcp` reads the own shelf; agent-kind actor only under its signed decision; `a2a` and `platform` never | a `turn` credential reads the personal shelf only under its signed decision; a `person` credential reads its own shelf; `a2a` and `platform` stay closed. **Done for its folders and bin (2026-12-16):** the eight `/api/personal-shelf` routes are `folder-list` and `folder-change` with `shelf: personal`, no longer exempt as the person's alone; the read gate admits the shelf before it lists them (`servesOwnShelf`). **Done for accepted cards (2026-12-16):** a card the turn files for the shelf records it only in the person's own chat without a project, the shelf admitted under the signed decision (`proposed_changes.own_shelf_of`, `own-shelf-proposal.ts`), and is not filed anywhere else. Accepted by that person, the applier's call carries `ownShelfApplier` (`applierOrigin`, `bff/proposals/applier-origin.ts`) and reaches their shelf (`mayReachPersonalShelf`); accepted by anyone else, without the record, on `a2a` or `platform`, or written by a turn directly, it reaches no one's |
| 29 | `script-run-offer.ts:10-12` `offersScriptRun` | never an agent-kind actor | offered on the office door to every credential; our agent's client does not register it ([Code mode](#code-mode)) |
| 30 | `mcp-door-route.ts:49` | agent-kind actor gets `agent-mcp-request`, others `mcp-request` | by `credential`: a turn's budget is the turn's, a token's is the person's |
| 31 | `call-origin.ts:11-20` `callDoorOf`, `sessionSourceOf` | actor picks `mcp`, the agent's label (`LEGACY_AGENT_KIND`), `ui`, `script` | telemetry only, once rows 8, 22, 34 to 37 read `credential` |
| 32 | `telemetry.ts:69`, `:90`, `:111` | the door label on each event | stays: a label |
| 33 | `bff/conversation-context/types.ts:70-75` `EXTERNAL_DOORS`, `kindOf` | the door name makes the context kind `external` | `credential`: a person's token carries no conversation, so its kind is `external` |
| 34 | `bff/conversation-context/types.ts:77-91`, `resolve.ts:86` | kind `external` drops the conversation and reads all; kind `headless` reads a document and project facts | stays, fed by row 33; the door's own gate (row 9) follows the same narrowing for a turn without a conversation |
| 35 | `bff/documents/draft-writer.ts:16-21` | the door label picks `outside-agent` or `agent` | `turn`: with a conversation, the agent's draft in that conversation; a `person` credential, an outside agent's draft; a turn without a conversation is refused, as today |
| 36 | `bff/documents/personal-shelf-door.ts:6-19` | `pinnedForTurn` sessions need admission; otherwise only the `mcp` door | as row 28 |
| 37 | `bff/cross-project/service.ts:60-62` | the agent's door (`LEGACY_AGENT_KIND`) without a turn is refused | a `turn` credential without a conversation is refused; a `person` credential reads with the person's reach |
| 38 | `bff/document-rooms/service.ts:245` | a turn's `retry` becomes `agent`, so it cannot force a failed page to be read again | any agent call (`actingReaderIsAgent`): an outside agent cannot force it either |
| 39 | `app/api/a2a/route.ts:35-37` | only `external_agent` may ask | stays as the `agent-ask` lock, keyed on `credential: 'turn'` |
| 40 | `bff/agent-asks/service.ts:208` `turnDoorHeaders` | forwards the caller's door to the ask's turn | stays: the Python side reads it for telemetry only (`turn_origin`, `observability/answer_finished.py`) |
| 41 | `bff/auth/pinned-session.ts:16`, `:29` `pinnedForTurn` | marks a turn's or a job's session | carries the credential kind (`turn`, `job`) the principal names |
| 42 | `operation-proposals.ts:84` | a sensitive operation is never filed as a proposal | stays: a card is not a valid confirmation for a sensitive row |
| 43 | `bff/proposals/operation-applier.ts:15-29` | the applier refuses a proposal that decides a proposal, or an ask | stays: a card cannot decide a card |
| 44 | `bff/annotations/*`, `bff/proposals/types.ts`, `bff/realtime/*`, `bff/changes/undo.ts`, `bff/review-meetings/minutes.ts`, `ui/features/**` `isAgentKind(authorKind)` | who authored a stored mark, reply or proposal | stays: authorship, set for every agent alike from `actingReaderIsAgent` (`app/api/documents/[id]/annotations/route.ts:17`) |
| 45 | `bff/inbound-mail/service.ts:47`, `:147`, `bff/base-knowledge/door-guard.ts`, `bff/bim/model-service.ts:131`, `bff/conversations/shelf-titles.ts:14` `actingReaderIsAgent` | whether a model reads the answer | stays: every agent alike |
| 46 | `packages/agent/src`: `common/agent_kind.py`, `common/workspace_records.py:28-32` | authorship of a record | stays: no branch on the caller on the Python side |

### The guard

`apps/workspace/bff/agent-api/caller-kind.spec.ts` (step 1) parses every
production source and fails on a read of a principal's `actor`, and on the
literal `'external_agent'` outside `principal.ts`, where a credential is
verified, and the platform door's test script. After step 1 nothing reads the
actor: rows 3, 7 to 13, 15, 17, 20, 28 to 31 and 39 read `credential` instead, with the
same outcome for every caller. Step 2 extended the guard (`BRANCHES_ON_THE_DOOR`)
to `callDoorOf(`, `actingDoor()` and `kindOf(` from `conversation-context`,
each allow-list entry naming its row in the table above; `audienceOf` is gone.
When the plan is done the list holds rows 1, 2, 31, 32, 39, 40 and 41.

## The exposure row

Before step 2 a row said `external: boolean, agent: boolean | 'tool' | 'native:…'`.
Since step 2 it says only what the operation needs from the call, and where our
own client keeps a shortcut:

```ts
interface Exposure {
  office?: false                 // on no office door: app-only tools, held mail, the inbound-mail report
  needs?: { turn?: 'only' | 'never' } // 'only': a turn credential alone; 'never': no turn credential
  shortcut?: 'tool' | `native:${string}` // our client's own shortcut; a native row is hidden from a turn
  agentWrites?, platform?, app?, withheld?, reason?
}
```

A row with no needs is offered to every client. Confirmation and sensitivity are
properties of the operation, not of the row, so every door reads them the same
way: `personDecides` and `requiresPersonConfirmation` ask the person (a card for
a turn, elicitation for a token), and `sensitivity` runs only under the earned
grant, which a turn never holds. `exposure.config.spec.ts` fails a row that
would let a turn write such an operation directly. `withheld` stays for what no
agent gets. `agentWrites: 'direct'` stays, read only on a turn. Cross-project
rows need nothing: a turn narrows them to its audience, and a person's token
reads with the person's reach. A job is a credential, or its rows are withheld.

Code reads a row through `rowOfferedTo(credential, row)`, `isOfferedTo`,
`isRouteOfferedOnDoor(principal, name)` and `isRouteOnPlatform`
(`apps/workspace/bff/agent-api/exposure.ts`).

## The 42 and the 13

Rows where `external` and `agent` differed in `apps/workspace/tests/fixtures/exposure.json`
before step 2 (42 outside-only, 13 for our agent only), each settled under the
rule. Step 2 implemented every settlement below except where a row says otherwise.

### The 42 outside agents have and our agent does not

| Rows | Today's reason | Settlement |
|---|---|---|
| `inbound-mail-text-get`, `inbound-mail-part-content-get` (after slice 7: `mail-get#held-text`, `mail-get#held-part`) | held mail is unconfirmed third-party content | an injection lock, not a privilege of our agent. No token and no turn reads held mail; the filing job reads it on its job credential. Outside agents lose these two rows: the PR says so and carries a release note |
| `project-member-add`, `project-member-remove`, `project-folder-access-set`, `sharing-grant-add`, `sharing-grant-update`, `sharing-grant-revoke`, `sharing-visibility-set`, `organization-role-create`, `organization-role-update`, `organization-role-delete`, `review-guest-invite`, `review-guest-link-revoke` (16 with the next row) | `sensitivity: access` | `sensitive: 'access'`, `confirm: 'person'`. A turn earns no grant, so our agent still does not see them |
| `hold-release`, `mail-thread-follow`, `document-quarantine-allow`, `quarantine-decide` | `sensitivity: control` | `sensitive: 'control'`, `confirm: 'person'`, as above |
| `proposal-change#apply`, `proposal-change#dismiss`, `proposal-change#undo-change`, `review-change#respond` | the person decides a proposal on its own card | `confirm: 'person'`, `turn: 'never'`: a card cannot decide a card. The route refuses any agent without the person's yes (#2708) |
| `mail-thread-unfollow`, `office-shelf-folder-norms-decide`, `base-knowledge-confirm`, `base-knowledge-settle`, `base-knowledge-licence-set`, `project-update#base-confirm` | a decision that is the person's | `confirm: 'person'`. A turn proposes it on a card the person accepts |
| `agent-ask-get`, `agent-ask#ask`, `agent-ask#cancel` | the recursion lock | `turn: 'never'`, keyed on the credential, not on a conversation: a headless turn has none and must not ask either |
| `mail-import-start`, `mail-import-part-upload`, `mail-import-complete` | our agent holds no Outlook archive | no needs. Our agent has no bytes to send, and a part over 20,000 characters is refused as a proposal input |
| `issue-get#answer-draft`, `issue-import#answer` | the person sets an answer as an annotation | no needs. A turn's write is a card the person accepts |
| `issue-comment-change#photo-add` | a photo comes from a person's camera | no needs, as the import rows |
| `drawing-change#room-correct`, `drawing-change#room-revert` | a person corrects a room outline | no needs. A turn's write is a card the person accepts |
| `task-change#create` | our agent hands work over with `task-delegate` | no needs |
| `skill-get#search`, `skill-get#one` | our agent reads the catalog at turn start and each skill on demand, through the door | no needs. Both read every skill the person may read, the always-on platform skills and the files beside each SKILL.md included, and answer every agent the same: nothing filters by who asks. Our agent presents them as a folder it opens with `read_file` (client-side); an outside client that loads MCP skills gets the same set natively ([the office's skills](../architecture/agent-surface.md#the-offices-skills)) |

Count: 2 + 12 + 4 + 4 + 6 + 3 + 3 + 2 + 1 + 2 + 1 + 2 = 42.

### The 10 our agent has and outside agents do not

| Rows | Today's reason | Settlement |
|---|---|---|
| `cross-project-search`, `project-list#other-projects`, `project-get#brief` | a presenter for citable sources across projects | no needs. A turn narrows them; a token reads with the person's reach (`cross-project/service.ts:67`) |
| `project-get#intake-needs`, `project-intake-change#reading-record`, `project-intake-change#reading-withdraw` | the intake job's own reads and writes | a job credential, checked by the route against the `jobId`, or withheld until that credential exists. Today the job sends a turn envelope and a `jobId` (`packages/agent/src/agent/agents/intake/client.py:100-102`) |
| `drawing-calibration-list` | outside agents would set a calibration with no card | no needs: it is a read |
| `drawing-calibration-change#set`, `drawing-calibration-change#withdraw` | as above | `confirm: 'person'`: a card for a turn, elicitation for a token, a refusal with a link without it |
| `proposal-change#create` | our agent stores its suggestion as a proposal | `turn: 'only'` until a client may choose proposed writes ([Open questions](#open-questions-answered)) |

Count: 3 + 3 + 1 + 2 + 1 = 10.

## Answers

Since step 4 a backend read answers every client with one text: `withDoorText`,
tool names renamed to operation names and `knowledge-search` hits fitted (the first
six with their passage, the rest by heading, `excerpts` for more), whoever calls
(row 27).

The shape of a result is one for every client: one printed text
([what every answer looks like](../architecture/agent-surface.md#what-every-answer-looks-like)).
The object behind it goes only to a call that says a program reads it, to an MCP Apps
card, and to a signed turn while its presenters still build cards from it. The records
of a backend read are in `_meta` under `workspace/records`
([agent-surface.md](../architecture/agent-surface.md#records-of-an-answer)). A
`script-run` call receives both in its value.

Each source in the records is a passage's `citation`, `title`, `locus`, `page`,
`versionDate`, `url`, `documentId`, `workId`, `editionId`, the version read (`versionId`
and `versionNumber`, or `contentHash`), `collection`, `shelf` and its quotable `text`
(`packages/agent/src/agent/common/door_sources.py`, built by the backend endpoint from
the engine's own grounding block). A text longer than one page goes on
with the call the answer names; the records are whole on every page.

## Code mode

`script-run` and our agent's `execute` reach operations through the same filter:
`findVisibleOperation` and `findVisibleBackendOperation` (`script-run.ts:160-169`),
and `call_operation` through the door for `execute`. Our agent's client does not
register `script-run`. The rule: what our agent's code mode reaches is exactly what
`script-run` reaches for the same credential. Today `execute` also calls the
native copies; that ends with step 4.

A script reads a skill and each file beside it with `skill-get` (`file`). Our agent's
`execute` also has the skills it was offered mounted under `/workspace/skills/`, so a format
skill's script imports by path there; `script-run` mounts none yet, which is the one
place a skill's script still serves our agent alone. Those files were read through the
door too (`skill-get` with `file`).

A script on a turn credential turns each write into a proposal. Since step 2 one
script run files at most 20 (`RUN_PROPOSAL_CAP`, `bff/agent-api/proposal-budget.ts`),
for `script-run` and `execute` alike: `execute` sends its run's id in `X-Run-Id`
and what is left in `X-Run-Proposals-Left`, the door counts per run in the shared
cache, so parallel calls count together, and refuses the 21st with
`RUN_PROPOSALS_SPENT`.

## Order

0. **Done (#2708).** Only the person applies or dismisses a proposal, for every
   agent.
1. **Credential kind and earned grant, behaviour-preserving.** `AgentPrincipal`
   gains `credential` and `sensitiveGrant` (`principal.ts`). `maySeeSensitive`
   reads the grant alone; `externalPrincipal` and `platformPrincipal` compute it
   from opt-in, scope and enforcement; `agentPrincipal` sets none. Rows 7, 9 to
   12, 21, 22, 28, 30, 36, 37 and 39 read `credential` or `turn` instead of the
   actor. Two specs are rewritten in this step:
   `policy.spec.ts:160-164` and `exposure.config.spec.ts:108-112` build an
   in-product principal that claims opt-ins and the scope, and expect nothing.
   They become: a principal from `agentPrincipal` carries no grant, and a
   principal with opt-ins and scope but no grant sees nothing. The guard spec
   lands with its allow-list.
2. **Done.** **Narrowing fixes and `Needs`.** Close the gaps the rule exposes: a turn
   without a conversation reads only its own project (row 9), an outside agent
   cannot force a room re-read (row 38), held mail leaves every token, and
   proposals per script run are capped. Then `audienceOf` and the exposure rows
   move to `Needs`, and `exposure.json` is regenerated: only the rows of the 42
   and the 13 change, each listed in the PR. The golden run on dev runs before
   and after this step.
3. **Done.** **Prerequisites of the backend reads.** The read gate judges and records a
   backend read's `projectId` (row 26). A turn credential never re-signs: a
   backend read of another project inside a turn is refused (row 25). The
   quality risks below are measured before step 4 moves a read.
4. **Backend reads through the door.** `law_lookup` first, with structured
   sources, the hop measured on dev and the golden run before and after. Then
   the other native copies, `knowledge_search` last.
   **`law_lookup` is built.** The exposure row said `shortcut: 'tool'`, so our
   agent's client bound `law-lookup` as the pinned tool `ops__law_lookup`, which
   the model saw as `law_lookup`, with the name, step (`ris`) and activity row
   (`law`) it had; it now calls the operation through `call_operation`. Its presenter (`knowledge/law_lookup/door.py`) reads the
   answer's `sources` back into the grounding block the citation pipeline
   reads, so citations, the sources step and code mode work as with the native
   tool. The native `law_lookup` is only the engine `/v1/internal/tools/law_lookup`
   runs. What the native tool knew is in the door's description and answer: how
   to ask, the section limit, where the state comes from, `as_of`, and the miss
   with its one retry, for every client. A gap the move exposed is closed for every
   client: the backend endpoint never had the knowledge context a turn reads its
   law sources from, so an operation marked `readsKnowledgeContext` is now sent
   the one the BFF resolves (`knowledgeContextForTurn`), and the lookup reads the
   released source record and the edition ids citations take their role from.
   Open: the golden run before and after, and whether the engine's `law_lookup`
   retrieval span, which now runs in the endpoint's `backend-tool-call` trace
   nested under the door call (#2730), still reaches what reads it in the turn's
   trace.
   **The measuring reads are built.** `ifc-measure`, `dxf-measure` and
   `drawing-measure` say `shortcut: 'tool'` and `answersWithRecords`, so our
   agent's `ifc_measure`, `dxf_measure` and `drawing_measure` are pinned tools of
   the same names, steps (`measure`) and activity rows (`agent/tools/measuring_rows.py`,
   shared with the engines). What the native tools wrote into the turn while
   they ran (the files read, the measurement sources, the activity row's outcome,
   document, page and measured shape, a count's rings, the result `execute` reads,
   the collections read) the backend endpoint now records and answers as
   records for every client (`agent/tools/door_records.py`), and our
   client replays it. The descriptions carry what the native descriptions taught:
   the operations, provenance, `decidable: false`, the scale states, quoting
   numbers as returned. Our client leaves `projectId` out of the schema: the door
   reads the turn's own project. Two things the door does not do that the native
   tool did: a count keeps no symbol sorting for the next count (the endpoint runs
   reading only), and the per-turn image budget does not count an `ifc_measure`
   `view`, as before.
   Measured: native on dev (Langfuse, 14 days to 2026-12-16): `ifc_measure` 5
   calls, p50 5.0 s, max 7.3 s; `drawing_measure` 50 calls, p50 0.08 s, p95
   11.9 s; `dxf_measure` none. The door's `ifc-measure` (PostHog
   `agent_operation_called`, 30 days, 35 calls, all outside agents) p50 0.15 s,
   p95 22.7 s; `dxf-measure` and `drawing-measure` none. The hop alone is open
   until our agent's calls run through the door on dev.
   **`look` is built.** `document-look` says `shortcut: 'tool'`, `answersWithRecords`
   and `countsLooks`; our agent's `look` is the pinned tool of that operation, under
   the name it had (`PINNED_TOOL_NAMES`), with its step and activity row. The image
   budget per turn is one rule in the door for every client: the BFF keys the looks
   spent by a call property (`lookBudgetKey`: a turn credential's answer message, or a
   person's token's client per hour, since the door keeps no MCP session), sends them
   to the endpoint, which runs the look on them and answers what is spent, and keeps
   that (`look-budget.ts`, `internal_tools.py`). Every answer says how many looks are
   left. The endpoint records each look for the card (the records' `looks`), and
   our client holds it and counts a region look for the turn
   (`door_records.py`, `cards.show_look`). `contact_sheet` is now an argument for every
   client: it tiles the drafts of the call's conversation, and a call in none has
   none. Not carried: the glow on the canvas while the page is read (the endpoint has
   no canvas presence), and a licensed copy's second reading (the licensed-text seam,
   below). Two looks of one turn sent at once can each read the same count; the door
   counts the later answer.
   **`passage_read` stayed native until ADR-0226.** Our agent's counterpart of
   `passage-read` was `read_file` over its mounted files, a different engine (the
   file service's page text, paths, folder cards, versions) and one of its hottest
   reads. On dev, native `read_file` (Langfuse, about 100 calls, 2026-12-15 to
   16) p50 0.02 s, p95 0.12 s; the door's `passage-read` (PostHog
   `agent_operation_called`, 30 days, 57 calls) p50 0.09 s, p95 0.92 s. ADR-0226
   moved that engine to the door instead of keeping it ours: `files-browse` runs the
   same `EstateBackend` for every agent, and `list_files`' folder cards, revisions
   and filters as its `tree`, `revisions` and narrowed `list`; our agent's `passage-read` and
   `files-browse` calls go through `call_operation`. The latency cost is not yet
   measured on dev.
   **`knowledge_search` is built, and its named tool is retired.** `knowledge-search` says no shortcut; it was `shortcut: 'tool'`,
   `answersWithSources`, `answersWithRecords` and `licensedText: 'signed-turn'`;
   our agent's `knowledge_search` is the pinned tool of that operation, with its
   step (`corpus`) and activity row (`search_row_fields`, now in
   `agent/common/search_row.py` for the engine and the client alike). The door is
   not slower (native p50 1.45 s, p95 6.4 s on dev; the door's p50 0.86 s, p95
   5.8 s). What the move needed:
   - **Licensed text (ADR-0164), option (i).** A licensed passage's text reaches
     only a call whose turn credential carries the signed turn decision that allows
     it, under the same quote cap. The turn decision now says so
     (`may.features.licensedText`, from the organization's `licensed-seam` flag,
     `featureEntitlement`). The exposure row states the property
     (`licensedText: 'signed-turn'`, `licensedTextFor`), the BFF asks for it only
     then, and the endpoint binds the licensed capture only when the door asks and
     the verified decision allows it (`_licensed`, `internal_tools.py`). The source
     record then carries the passage in `licensedText` beside the capped `text`,
     and our client files it into the turn's capture, so the answer's
     `⟦licensed:…⟧` references expand as before (`knowledge/search_door.py`). A
     person's token, and a turn without the decision, keep the withheld note: the
     same reader as before, no wider.
   - **The source record carries what the citations read:** `folderPath`,
     `contentType`, `imageIndex`, `sourceFormat`, `path`, `provenance`,
     `regions`, `version`, `project`, `licence` and `revision`
     (`door_sources.py`); a hit read back is the hit the engine wrote. The
     grounding block's `preamble`, `trailer` and `coverageGap` ride in
     `grounding`, so "no supporting passage" still comes only from the coverage
     gap (ADR-0064).
   - **The loop eval reads the turn.** The endpoint records the engine's
     `retrieve.*` spans and literal-search status (`spans`, `literal`), and our
     client emits them into the turn again. The golden run and the citation
     scores read the source registry, which the presenter fills.
   - **Every passage, as before.** Natively the model read every ranked hit's
     passage (16 by default); the door shows 6 unless asked, so our client sends
     `excerpts: 50` unless the model asks for a number itself.
5. **The shortcuts retire** (rows 14, 15, 19). **Done for `shortcut: 'tool'`:** the
   last five rows (`annotation-create`, `project-get` `view: brief`,
   `cross-project-search`, `conversation-message-change` `act: draft-file`,
   `bim-model-query`) are reached through `call_operation` like every agent.
   `common/door_operations.py` holds their status, step, source and write flag
   (`annotation-create` and `act: draft-file` count as project-state writes for
   steering), the `ops` function group and `workspace/pinned.py` are gone, and the
   memory judge is configured on the `workspace` group. Since ADR-0226 no row keeps a
   `native:` shortcut; row 15's refusal has no row left to refuse.

## Risks to our agent's answers

Each is measured before the step that causes it.

| # | Risk | Caused by | Measured how, before |
|---|---|---|---|
| 1 | The Python door client read no image blocks: it kept text and resource blobs only, while backend answers carry `image` blocks (`toMcpContent`, `backend-operations.ts`) | step 4 (`look`, `document-look`, `ifc_measure` `view`) | **Fixed:** the client keeps `image` blocks (`ToolResult.images`) and a door call answers the model text and images (`run_workspace`); `test_measuring_door.py` reads an `ifc-measure` `view` through the door and gets its image. The door counts looks per turn for every client (`look-budget.ts`). The workspace set of the answer suite is open |
| 2 | The Python client timed out at 30 s; the backend allows 120 s (`BACKEND_TOOL_TIMEOUT_MS`) | step 4 | **Fixed:** the client waits 130 s (`BACKEND_READ_TIMEOUT_SECONDS` + 10, `client.py`), and `test_law_lookup_door.py` reads the backend's value. Native `law_lookup` on dev, 150 calls, 2026-12-15 14:10 to 12-16 13:11 UTC: p50 0.10 s, p95 3.25 s, p99 6.4 s, max 6.7 s |
| 3 | The extra hop adds latency | step 4 | the door hop on dev (trace duration minus backend duration) for `law_lookup`, p50 and p95. **Partly measured:** the door's `law-lookup` end to end (PostHog `agent_operation_called`, 30 days, 11 calls, all outside agents) p50 1.91 s, p95 3.06 s, against the native full lookups (Langfuse, 47 calls over 0.5 s) p50 2.2 s, p95 6.2 s. The hop alone (door trace minus backend span) is readable in Langfuse since #2730, once our agent's calls run through it on dev |
| 4 | The 40,000-character text cap (`discovery-results.ts:25`) truncates what our agent reads today in full | step 2 (row 16) and step 4 | answers over 40,000 characters per tool, counted from Langfuse over a week |
| 5 | A fresh envelope checks a second turn budget (`TurnBudgetExhaustedError` on re-signing) | step 4 | closed by step 3: a turn never re-signs, so a backend read charges the turn's own budget (`backend-operations.spec.ts`) |
| 6 | Answer quality moves | steps 2 and 4 | the golden run on dev before and after each |

## Open questions, answered

- **Who chooses proposed writes?** The credential sets the default: a turn
  proposes, a person's token runs. A client may only narrow it. No client chooses
  `propose` until the open parts of [Confirmation](#confirmation-what-is-fixed-and-what-is-open)
  are fixed.
- **Shaped text or raw?** One text for everyone, with its sources as
  records in `_meta`. The `answer` property is dropped.

## What the code says against the draft

- `answer` was inverted: our agent gets the raw body, outside agents the door text.
- `conversation` was not enough for the read gate. A turn credential without a
  conversation passes the door's gate unjudged (`conversation-audience.ts:46`
  returns null), while the backend reads such a turn as `headless`: a document
  and project facts only (`conversation-context/types.ts:77-80`). Step 2 closes it.
- Our agent reached no backend operation through the door before step 4
  (every one was `native:`), so the raw-body branch and the turn forwarding
  (rows 13, 25, 27) first mattered with `law-lookup`. The design missed that the
  backend endpoint never had the knowledge context a turn reads its law sources
  from; step 4 sends it.
