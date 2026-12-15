# Project Memory — Design Spec

> A durable, evolving, agent-authored **and** user-curated knowledge layer scoped
> to a single project, so the agent gets measurably smarter about *that* project over
> time. This is the "AGENTS.md for a project" idea, designed as a real system.
> Status: built and in use. The table, the memory operations the agent calls, the digest, the
> reflection stage, restricted memory and the panel all run; each section says
> what exists and what is still open. Sections 5, 8 and 10 are the original
> sketch, kept for the reasoning and marked where the build went another way.
> Personal memory and temporary conversations (ADR-0180) are in the first
> section below.

## North star: three shelves

The star. A person tells the agent something once and never wonders who will read
it. Every note sits on one of three shelves, and the shelf says who reads it:

| Shelf | Who reads it | How a note gets there |
|---|---|---|
| Mine | Only the person. No colleague, no administrator of the office | The agent keeps it, or the person writes it |
| Project | The project's members | The agent keeps it, or a member writes it |
| Office | Everyone in the office | A person adds it. The agent proposes it as a card and does not write it alone (`ALLOW_AGENT_ORG_MEMORY` unset, the default) |

Four things hold on every shelf:

- A note's home is chosen by what the note is about, never by where the chat
  happened. "I want short answers" said in a project chat is about the person
  and goes to Mine.
- A temporary conversation keeps nothing, on any shelf. It still reads what is
  already known.
- Every save is visible on the answer that caused it, with the shelf and who
  reads that shelf.
- Every save can be taken back from where it is shown.

The decision record is
[ADR-0180](../adr/0180-personal-memory-is-its-own-table-keyed-to-the-person.md).
The code names are in the glossary: personal memory (Mine), project memory,
organization memory (Office).

### The slices

**Built.**

- The personal store. `personal_memory` is a table of its own with row-level
  security on the person (migration 0229), so a colleague's or an
  administrator's query matches no row. Two kinds, `preference` and `profile`.
  The person's routes are `/api/user/memory` and `/api/user/memory/[itemId]`,
  with the operations `personal-memory-*`. Code: `apps/workspace/bff/personal-memory/`.
- Sorting in the agent. The model writes a note about the person with the
  operation `memory-note-create` with `scope: personal`, and the reflection stage says for each
  finding whether it is about the person or the project
  (`packages/agent/src/agent/memory/`). A finding about the person goes to
  personal memory through that operation over the MCP door, where the BFF
  takes the owner from the turn's signed envelope. Without an envelope nothing
  is written. It is never moved to the project.
- What a turn is given. The turn context carries the asker's block
  (`PERSONAL_MEMORY v1`, at most 20 notes and 1,500 characters, pinned first,
  then newest) only when the asker alone reads the answer: a turn without a
  conversation, or a conversation that is private, theirs and granted to
  nobody else. In a shared conversation it is null, because other people read
  the answer. The block is rendered into the chat prompt only, never into the
  context the clarifier and deep research receive.
- The temporary refusal. `conversations.temporary` (migration 0230) is set by
  the conversation's owner on create or with `PATCH /api/conversations/{id}`.
  The memory routes refuse an agent write from a temporary conversation with
  403 `TEMPORARY_CONVERSATION`. The turn context reports the flag, and the
  agent then refuses its memory operations before calling them and skips the
  reflection stage.
  Accepting a memory proposal made in a temporary conversation is refused
  with the same 403 and the proposal stays open (`applyMemory`). A research
  run submitted from a temporary conversation is told so
  (`temporary_conversation` on its `usage_context`) and skips its reflection.
- The screens. The person's own notes are at `/app/memory`
  (`apps/workspace/ui/features/personal-memory/`), with „Alle Notizen
  entfernen“ (`DELETE /api/user/memory`, operation `personal-memory-clear`).
  The switch that makes a conversation temporary is `TemporaryChatToggle`
  (`apps/workspace/ui/features/chat/components/conversation-privacy/`).
- Every save on the answer, with who reads it and a way to take it back
  (`MemoryNotedChip`). Two paths feed it:
  - Project and office notes ride the `memory_reflection` frame, which the
    browser stores on the answer's message: the notes the agent's memory
    operations created during the answer (`provenance: "agent"`, at most six)
    and the ones reflection created after it. A note the BFF only refreshed is
    left off (`created: false` from `memory-note-create`).
  - A personal note is never on the message, which everyone in the
    conversation reads. The agent stores it with the answer's message id
    (`personal_memory.source_message_id`, migration 0231), and the owner's
    browser reads its own notes of the conversation
    (`GET /api/user/memory?sourceConversationId=…`, once per conversation,
    `ui/features/chat/stores/turn-notes-store.ts`) and shows each under the
    answer with that id. Row-level security answers nobody else.

  Each row names its audience. A personal or office note is removed on its
  own item route. A project note offers the action only when
  `GET /api/projects/{id}/memory` answered `canWrite`
  (`project:memory:write` or `project:edit`). A note that replaced an older one links to the
  memory page and offers no removal, because removing it would not bring the
  old one back.

**Next.**

- A save in a turn whose stage did not run. With the office's
  `memory-reflection` flag off, or no model resolved for the stage, the stage
  ends as `disabled` before its handler, so a note the agent wrote
  in that turn shows on no answer. It is in the memory panel.
- Running `task be:eval:memory-shelves` against a model. The eval exists and
  measures how often a note about a person reaches a shelf other people read
  ([what it measures](../contributing/testing-and-verification.md#the-memory-shelves-eval)).
  It has no result yet: the provider account in the build environment had no
  credit on 2026-11-11.
- The other gaps ADR-0180 lists under Confirmation: a personal finding on a
  research run, a run whose conversation becomes temporary after its submit,
  the browser-written memory card and the browser-written frame, a project
  write that names no conversation, and erasing a person's notes when they
  leave, which needs a WorkOS webhook route first.

**Later.**

- Topics. Notes grouped into named topics, with an index that is always in
  the prompt and topics opened on demand, the way Claude Code's auto memory
  and the Claude apps do it. This replaces "the newest 20" once a person holds
  more than fit.
- Indexing project and office notes into the existing Qdrant stack, only if a
  topic outgrows what a turn can carry. Recall runs today inside the digest
  query over the row's own vector (§3.6).

## 0. The one-sentence goal

Every conversation about a project should start from everything the agent has already
learned about that project — not from zero — while never letting unverified
"memory" masquerade as legal fact.

## 1. Where memory sits (the knowledge layers)

The agent already has four knowledge layers. Memory is the missing fifth.

| Layer | Nature | Scope | Persists across chats? | Source of truth for |
|---|---|---|---|---|
| **Intake profile** | Structured facts/goals/unknowns | Project | Yes | Hard project facts (Gebäudeklasse, Nutzung…) |
| **Conversation history** | Raw messages | Conversation | **No** (siloed per chat) | The current dialog |
| **Uploaded documents (RAG)** | Chunked text, embedded | Project (`proj_*`) | Yes | The user's own files |
| **OIB corpus (RAG)** | Chunked Richtlinien | Global (`base_corpus`) | Yes | The law |
| **→ Project Memory (NEW)** | Curated, evolving findings | Project | **Yes** | What the agent has *learned/decided* about the project |

The gap memory fills: today, anything the agent figures out in conversation #3
(e.g. "this project triggers OIB 2.3 because of the underground garage", "the
client decided to pursue the Fluchttunnel option", "open question: is the
Aufzug a Feuerwehraufzug?") vanishes when conversation #4 starts. Memory makes
that knowledge durable and injected.

### Boundaries (avoid overlap)
- **Profile = structured & confirmed. Memory = unstructured & accreted.** They
  are complementary. High-confidence memory items can *graduate* into structured
  profile facts (§6) rather than living in both places.
- **Memory is not RAG-over-documents.** It's the agent's own notes, not the user's files.
- **Memory is not conversation history.** It's a distilled, deduped digest, not a transcript.

## 2. What a memory item is (data model)

Itemized rows, **not** one appendable blob. Rows are what make dedup, provenance,
status, retrieval-ranking, and graduation possible — an append-only text doc
degrades into contradictory noise within a dozen turns.

```
project_memory
  id                uuid  pk
  project_id        uuid  fk → projects(id)      -- scope
  organization_id   uuid                          -- denormalized tenancy (matches every other table)
  kind              enum  decision | constraint | open_question
                          | derived_fact | preference
                    -- sharp on purpose: the taxonomy IS a quality filter. If a
                    -- finding fits none of these five, it isn't worth remembering.
                    -- decision      = a choice the user/client made for this project
                    -- constraint    = a requirement imposed on this project (the compliance meat)
                    -- open_question = unresolved, needs follow-up
                    -- derived_fact  = a concluded property of the project (graduation candidate)
                    -- preference    = how the user wants the agent to work on this project
  content           text                          -- ONE concise finding, self-contained
  status            enum  proposed | active | superseded | dismissed
  confidence        enum  low | medium | high
  verification      enum  unverified | source_grounded | user_confirmed
  provenance_type   enum  agent | user | distillation | profile_graduation
  source_conversation_id  uuid  null
  source_message_id       uuid  null
  source_document_id      uuid  null              -- when grounded in an uploaded doc
  supersedes_id     uuid  null  fk → project_memory(id)   -- updates, not appends
  restricted_folder_ids uuid[] null               -- ADR-0088: the source folders it depends on;
                                                  -- NULL = open (§3.6, migration 0113)
  salience          real  default 0.5             -- retrieval/budget ranking
  pinned            bool  default false           -- always-inject core memory
  embedding_synced  bool  default false           -- has it been pushed to the vector store
  created_by        text  null                    -- user id when provenance=user
  last_referenced_at timestamptz null             -- for decay
  created_at        timestamptz
  updated_at        timestamptz
```

Postgres is the **system of record** (provenance, status, relationships — things a
vector store is bad at). The vector store is a derived index (§5).

## 3. Lifecycle — the hard 80% is quality, not storage

```
        CAPTURE                CONSOLIDATE            SERVE                 MAINTAIN
   agent memory write    →  dedup vs existing   →  per-query RAG recall  →  decay (last_referenced)
   end-of-chat distill    →  contradiction check →  + pinned core digest  →  supersede stale items
   user manual add/pin    →  merge or supersede  →  budget-limited        →  periodic re-summarize
   profile graduation     →  embed (async)                                →  archive superseded
```

### 3.1 Capture — how items are created
1. **Agent operation `memory-note-create` (`scope` project, organization or personal)** — the model calls it mid-turn
   when it learns something durable and project-specific. Primary path. Needs a
   tight prompt policy (§6) so it records signal, not chatter.
2. **Async post-answer reflection** (implemented) — a background stage in the
   post-processing phase that catches what the in-turn tool missed. See §3.5.
3. **User manual add / pin** — from the Project Memory panel (§7).
4. **Profile graduation, inverse** — accepting a `ProjectProfilePatchCard` can also
   drop a `derived_fact` memory item for provenance.

### 3.2 Consolidate — the anti-drift gate (runs on every write)
Before persisting a new item:
- Embed it, find the top-k most similar existing active items.
- If a near-duplicate exists → **update in place** (bump confidence/last_referenced), don't add.
- If it **contradicts** an existing item → LLM adjudication: mark the older one
  `superseded` (linked via `supersedes_id`) or flag for user review if both are
  user-confirmed. **Never silently overwrite a `user_confirmed` item.**
- This is the single most important component. Skip it and memory rots.

**Built (2026-07-31), without embeddings.** Contradiction handling arrives via two
detectors, both in `createProjectMemoryItem`:
1. **Polarity split on the paraphrase match.** A correction is token-wise nearly
   identical to the claim it corrects ("… is not applicable" vs "… is applicable"
   score 0.91 Jaccard), so it landed in the *merge* branch — and a merge keeps the
   OLD content, refreshing only confidence and timestamps. Corrections were being
   silently discarded while the stale row came back looking freshly confirmed.
   Matches are now classified by `assertionRelation`
   (`bff/knowledge/consolidation.ts`), because polarity alone let "Die Attika ist
   1,10 m hoch" → "1,20 m hoch" merge: a near-duplicate whose numbers (as an
   ordered sequence, German decimal comma read as a value), comparison marks
   (`≤ ≥ < > ≠ ±`), negation or boolean words differ, or which swaps a word of
   a lexically near sentence ("in Lärche" → "in Eiche"), is `corrected` and
   supersedes; one that adds nothing the held note does not say is `same` and
   merges; a rewording only the vector matched, or one that only adds words, is
   `restated` and merges too. Not covered: the same words and numbers in
   another order ("A vor B" / "B vor A"), a correction that only adds a word
   with no number ("Bauteil B" → "Bauteil B und C"), and a correction that
   shares too few tokens to be matched at all (that is the explicit target
   below). An exact
   normalized duplicate that is a correction (`≤ 40 m` vs `≥ 40 m` fold alike
   in the 0010 index) takes the new text in place on an agent's note; on a
   human-curated one the correction cannot be inserted beside it (the index)
   and is dropped.
2. **An explicit target.** The writer may quote the entry it overturns verbatim
   (`supersedesContent`); the quote is resolved against active items in scope
   (exact normalized match, else ≥ 0.7 Jaccard) and ignored when nothing matches
   — never guessed at. This covers corrections phrased too differently for (1).

Either way the replacement insert and the `superseded` marking run in ONE
transaction, so memory is never left with two live contradictory entries nor with
a fact silently deleted. The `user_confirmed` rule is honoured and widened: an
agent may not retire a pinned, `user_confirmed`, or user-authored entry at all —
the correction is still recorded, both stay active, and the user resolves it in
the panel. Still outstanding from this section: embedding-based similarity (so
semantically-distant contradictions are caught without a quote) and LLM
adjudication of genuine two-sided conflicts.

**An edited note is matched by what it says now.** `updateProjectMemoryItem`
drops the vector in the statement that changes the text or kind and embeds the
new text right after (`bff/projects/memory-embedding.ts`); a vector is only ever
stored while the row still holds the text it was computed from (`content` in the
UPDATE's WHERE), so the digest's backfill cannot write an old text's vector over
an edit. An edit whose text another active note of the shelf already says is a
409, not an unhandled unique violation.

**A note holds no secret, whichever door it came through.** The single writer of
each store (`createProjectMemoryItem` / `updateProjectMemoryItem`, and the
personal service) refuses, after the office's mask, a password, access code, API
key, account or identity number (400, naming the kind, never the value, and
`details: { reason: 'note_refused', kind }` so both memory panels say why in the
person's language, `bff/knowledge/note-refusal.ts`), and on
the shared shelves also an agent's e-mail address or phone number
(`bff/knowledge/note-content-guard.ts`). The agent's twin
(`agent.knowledge.memory_content_guard`) refuses the same before its round trip;
both are held to `tests/fixtures/memory_note_guard_cases.json`.

**Status moves are declared** (ADR-0179): `PROJECT_MEMORY_LIFECYCLE` in
`bff/projects/memory-vocabulary.ts` (`active` → `superseded` | `dismissed`, both
→ `active` by restore), and every writer's WHERE reads it
(`bff/projects/memory-status.ts`); any other move is a 409 `invalid-transition`.

**Consolidation never crosses a restriction** (§3.6). Every pass — exact
duplicate, semantic and lexical paraphrase, the named supersede target — only
considers rows with exactly the same `restricted_folder_ids` (stored sorted and
de-duplicated, so equal restrictions are equal arrays). An open note never
merges into, supersedes or is retired by a restricted one, and neither do two
restricted notes with different collections: either would make a fact appear
for, or vanish from, people the other row is not shown to. The 0010 dedup index
carries the restriction since 0112, so an open and a restricted note with the
same text can both be live.

### 3.3 Serve — how it reaches the agent (two channels)
- **Always-on "core memory" digest**: pinned items plus the ones recalled for
  the turn's question, compacted to a small budget. This is the layer where the agent always knows the essentials. It was designed as a handshake header,
  `x-project-memory`, and ADR-0077 moved it: a signed-in chat turn calls
  `POST /api/internal/turn-context` at turn setup and reads the digest from
  `projectMemory` in the response
  (`packages/agent/src/agent/turn/context_client.py`). A turn whose signed
  scope holds restricted-folder collections also calls
  `GET /api/internal/memory/digest` and takes that digest (§3.6). The header
  is left in two places: the handshake of a deployment where nobody signs in,
  and the job worker, which fetches the digest over HTTP and writes it into
  its own request state.
- **Where the digest reaches the model (ADR-0204).** The chat agent gets it in two
  halves from one call (`buildMemoryDigests`): the standing notes, ranked without the
  question and without recall reinforcement, sit in the conversation head as
  `/context/project/memory.md` and `/context/office/memory.md` and change only when a
  note does; the notes the question ranks beyond them, picked by id, come in that
  turn's `<turn_context>`. A restricted note is never standing. A note written in a
  turn reaches the model at the start of the next turn as a `<context_update>`.
- **Per-query recall (RAG)**: designed as a dedicated vector namespace
  (`mem_<project>`) reached through the turn's signed scope. Not built.
  Recall runs inside the digest query over the row's own vector (§3.6).

Injection format tags each item so the model treats it correctly, e.g.:
`[decision · user-confirmed] Client chose the Fluchttunnel option (conv #3).`
`[open_question · unverified] Is the Aufzug a Feuerwehraufzug?`

**Precedence — memory never outranks the live turn.** The digest is concatenated
into `project_context` (`compose_project_context`), whose answering prompt tells
the model to treat confirmed facts as *binding constraints it must never
contradict*. That rule is meant for the intake profile; inherited by agent-authored
`unverified` notes it turns stale memory into something the agent defends. The
answering prompt therefore carves `PROJECT_MEMORY` out explicitly, in a
legend `prompts/system.j2` renders beside the Project Context only when the
block is there (since 2026-10; it was in the static prompt before, paid on
every turn without memory): prior notes, not confirmed facts and not law;
`user_confirmed` alone carries a confirmed fact's weight; entries run newest
first; the current conversation always wins; and a memory entry is never a
citable source for a legal requirement.

**What the project decided about the agent's proposals travels with the
digest.** A `project_profile_patch`, `memory_proposal` or
`file_operation_proposal` card is a proposal, and a person's Accept or Reject of
it used to be read by nothing the agent could see, so a declined patch came
back next turn. Since ADR-0105 such a card carries a `proposal_id` and its
decision is a row of `proposed_changes`
([`proposed-changes.md`](proposed-changes.md)): the server applies a note or a
patch in the deciding person's session and records who decided and when, and the
browser saves nothing. `apps/workspace/bff/projects/proposal-decisions.ts` renders the most
recent verdicts as a bounded `PROPOSAL_DECISIONS v1` block (≤10 lines / ≤900
chars, newest first) that is appended to the digest wherever it is built: the
turn context and the live digest route. It has two sources: the server rows
(`proposal-decision-rows.ts`), described from what was applied and never from a
card's preview, and, for a card without a `proposal_id` (an answer older than
server proposals, or one the agent could not store), the browser's recorded
decision (`cardInteractions`, ADR-0030), in the card's own words. A card with a
`proposal_id` is stated once, from its row. The memory header cap is sized for
both blocks (`MEMORY_HEADER_MAX_CHARS`), and `<project_record>` explains the
block once, next to PROJECT_MEMORY: accepted means already in place, declined
means not raised again without new evidence.

### 3.4 Maintain — keep it small and fresh
- `last_referenced_at` + salience decay → low-value items sink out of the digest.
- Reinforcement (`recall_count`, `last_referenced_at`) fires only on a build ranked against a question; the query-less handshake build reinforces nothing, so recency cannot reinforce recency.
- A finding that contradicts a pinned, user-confirmed or user-written note is inserted beside it with `conflicts_with_id` naming that note (migration 0076); a person resolves the pair in the panel.
- Superseded/dismissed items are archived (kept for provenance, excluded from serve).
- Periodic re-summarization collapses many small related items into one.

### 3.5 Async post-answer reflection (the post-processing phase)
The in-turn memory operations depend on the answering agent pausing mid-flow to
record a finding — which a busy answer often skips. The **reflection stage** is
the safety net. It is a post-answer stage
(`packages/agent/src/agent/stages/memory_reflection.py`, which declares when it
runs; the pass itself is `run_memory_reflection` in `memory/reflection.py`) and
runs **after the answer is already returned**, so it never adds latency to the
reply.

Flow (fire-and-forget background task on the event loop):
1. The entrypoint captures the turn (query + answer), the project/organization
   ids, and the memory digest the turn was shown **while the request
   context is live**, then schedules the task and returns the response.
2. The task prompts a small reflection LLM (`memory_reflection_llm`) with the
   exchange **and the existing memory digest**, asking for any NEW durable
   finding not already present — the dedup instruction happens against the digest
   in-prompt (the §3.2 embed-based consolidation still applies at write time).
3. Each qualifying finding is validated (kind/scope/confidence vocab, one concise
   sentence, scope has a writable target) and written through the same
   operation over the MCP door the model calls, as the person — `app` stays
   single-writer; the backend never touches its database.

Guarantees: **never blocks the answer**, **never crashes the turn** (every path
is caught and logged), **opt-in** (unset `memory_reflection_llm` → the scheduler
is a no-op with zero extra LLM cost), and **context-free execution** (all values
are passed explicitly, so the task is safe after the request context is torn
down).

Enablement (two gates):
- **Capability** — the config key `memory_reflection_llm` must point at an LLM,
  or the stage is compiled out entirely (unset by default historically; now set
  to `card_llm` in `config_oib_openrouter.yml`).
- **Runtime** — each turn is gated by `isMemoryReflectionEnabled`
  (`apps/workspace/bff/workos/feature-flags.ts`), evaluated by the BFF at the
  WS upgrade and forwarded to the backend as the
  `x-feature-memory-reflection` header (fail-closed: absent header → off).
  The per-org `memory-reflection` **WorkOS feature flag** is the source of
  truth, with no env fallback. It is a rollout flag, so a deployment where
  nobody signs in (`REQUIRE_AUTH` not `true`) runs reflection for every turn.

Safety limits (see [memory-reflection-audit.md](./memory-reflection-audit.md)):
- **Project scope only** — the autonomous stage never writes `organization`-scoped
  memory (org-wide writes poison every project in the tenant and have no
  write-time authorization gate, so they stay a deliberate human action). It
  requires a `project_id`; an org-only conversation is skipped.
- **Substantive answers only** — meta/error/insufficiency and deep-research
  job-stub turns are skipped (nothing durable to record).
- **Restricted memory from a restricted turn** (ADR-0087, §3.6) — a turn whose
  signed scope holds a restricted folder's collection (`<project collection>_r<12 hex>`)
  still reflects; each finding is written as restricted memory when it depends
  on restricted content, through the same decision the memory presenters use.
  A deep-research run's reflection still skips when its scope holds one (it
  never does: research scopes carry no restricted collection).
- **Digest de-duplication** — a finding already present in the shown digest is
  dropped. This is a soft guard, not the §3.2 consolidation gate (still a
  follow-up), so it does not catch semantic paraphrase or items outside the
  bounded digest.
- **Corrections are exempt from that guard, on purpose.** "Don't restate what is
  already in memory" reads as "this topic is covered, skip it" precisely when a
  turn *overturns* an entry, which is the one case memory must not miss. The
  prompt therefore separates the two explicitly: restatements are barred,
  corrections are the highest-value thing the stage records, and it is told to
  write what holds NOW plus the fact that changed it. (The substring digest
  guard does not block them — a negated finding is not a substring of the entry
  it negates.)
- **Reflection can retire what it corrects**, not only append. Each finding
  carries a `supersedes` field (part of the strict structured-output contract, so
  the model has a sanctioned way to return one): the verbatim content of the entry
  it replaces, copied from the digest it was shown. `_finding_from_entry` honours
  it ONLY when it matches one COMPLETE entry of the shown digest (normalized
  equality against the parsed entry contents, not a substring test — a truncated
  quote like "Client chose a flat" for "Client chose a flat roof" would otherwise
  still resolve through the ≥ 0.7 Jaccard fallback). A hallucinated, paraphrased
  or truncated quote is dropped and the finding recorded as an ordinary new item,
  so a fabricated quote can never archive a real row. The in-turn
  `memory-note-create` takes the same argument (`supersedesContent`). Resolution, the human-curation guard, and the atomic
  swap all live in the single writer (§3.2).
- **PII/secret filter** (audit finding S4, closed) — a finding whose content
  matches a coarse PII/secret shape (email, phone, IBAN, SSN-shaped digits,
  password/API-key/government-ID keywords) is dropped entirely rather than
  persisted. This is a denylist, not a privacy guarantee — it catches the
  common shapes, not every possible personal fact.

User-informing: both in-turn and reflection writes show under the answer of the
turn that made them, as a chip that counts them (a reusable `Chip` primitive +
`MemoryNotedChip`). The chip reads the `memory_reflection` frame stored on the
answer's message, which lists the tool's notes (`provenance: "agent"`) ahead of
reflection's, and labels the two apart. It no longer polls
`GET /api/projects/{id}/memory?conversationId=…` for its content; it asks that
route once, when opened, whether the reader may remove the project's notes
(`canWrite`). What feeds the chip, and where a personal note comes from, is
under [the slices](#the-slices).

De-duplication: `createProjectMemoryItem` runs a three-pass write-time check on
every write (both the tool and this stage) — a normalized-equal active item is
refreshed in place instead of duplicated; a **restatement** the embedder scores
at cosine ≥ 0.9 (any kind: one fact filed as `constraint` and as `derived_fact`
is one row) or a same-kind **paraphrase** (token Jaccard ≥ 0.8 over a bounded
candidate scan) merges the same way **unless it asserts the opposite**, in which
case it supersedes rather than merges (§3.2); and an entry the caller quotes as
superseded is retired even when the finding itself merges. Within one turn the
reflection stage also sees what the model already wrote, so the two
writers never file the same fact twice —
backed by two partial UNIQUE indexes on normalized content (migration
`0010_project_memory_dedup.sql`) that close the race window. This is a
pragmatic slice of the §3.2 gate; embed-based consolidation remains a follow-up.
See [memory-reflection-audit.md](./memory-reflection-audit.md).

### 3.6 Restricted memory (ADR-0087, ADR-0088)
"Restricted shouldn't feel like amnesia, it should feel like a first thought"
(product owner, 2026-10-02). A turn whose scope holds restricted-folder
collections `R` it may draw on remembers as any other turn does; what it writes
carries the source FOLDERS it depends on (`restricted_folder_ids`, migration
0112; the agent decides in collections and the BFF maps each to its folder),
and only a session that may read **all** of them now is served it or shown it.

**Deciding the restriction** — one module, `agent/memory/restriction.py`.
The memory presenters and the reflection stage both call `restriction_decisions`,
which returns each memory's restriction together with the judge's verdict when
the judge was asked; the writers send the verdict with every write, stored or
refused (see "Auditing the judge" below):
1. `R` empty → open.
2. The turn cited or read sources from collections in `R` (its captures, its
   cited and read-uncited sources, and the conversation's citation registry,
   whose passages are in the history) → restricted to those.
3. Restricted documents the turn could list but did not read — the inventory
   block and `list_files` both show their summaries — go to a **model judge**:
   the memory text plus those documents' name and summary; it names the
   documents the memory draws on (strict JSON, one verdict per note), and
   their collections are added. The judge runs on the memory-reflection model
   (`memory_reflection_llm`; the tool's `judge_llm`, both `card_llm`), with the
   org's override and credential, bounded at 12 s, one call per batch.
   Restricted MEMORY the conversation was shown is judged too — this turn's
   digest `restricted` lines, what the turn already stored as restricted, and
   the restricted lines EARLIER turns were shown — and a memory drawing on one
   is restricted to the restricted collections of the scope that line was shown
   under (a digest line does not say which collections it carries). Without it,
   a paraphrase of a restricted note would be filed as open memory.
4. **Copies need no judge.** Before the judge is asked, and whatever it
   answers, a memory whose text substantially reproduces a restricted line is
   restricted to that line's collections (`restriction.reproduces`). Both are
   normalized (Unicode form, case, punctuation, spacing); it is a copy when one
   contains the other and the contained side has at least three significant
   tokens, or when the memory repeats at least 60 % of the line's significant
   tokens and at least three of them. Significant: three letters or longer, or
   holding a digit, and not a German or English function word. Measured against
   the line, so a reordered copy („Mit Büro Müller vereinbart: Statik-Honorar
   48.000 € netto" against its 7-token line) matches and a different fact about
   the same people („Die Statik prüft Büro Müller", 3 of 7) is left to the judge.
5. **Fail closed**: no judge model, a timeout, an error, an unparseable or
   partial reply, more than 150 unread restricted entries, or an unknown
   inventory → restricted to every restricted collection of the evidence.

**Auditing the judge.** The writer sends the verdict with the write
(`restrictionJudge` on the agent's project or organization note: `drawn`, `none` or
`failed`, the collections the judge was shown and the ones it named). The BFF
records it as `project.memory.restriction_judged`, acted by
`system:memory_judge` (`apps/workspace/bff/projects/memory-judge-audit.ts`): the note by id,
its folders, never its text, `outcome: stored`. A "none" is what leaves a note
open, so it is the verdict the trail exists for. That includes an
`memory-note-create` with `scope: organization` that the deployment refuses
(`ALLOW_AGENT_ORG_MEMORY` unset, the default): no item exists, but the
"none" decided that the agent offers the finding as a card that writes it
open, organization-wide at the widest: a `memory` proposal the accepting
person's session applies on the server (ADR-0105,
[`proposed-changes.md`](proposed-changes.md)), after the same cross-project and
confinement checks the agent's own door makes. The BFF records that verdict against
the organization (`outcome: refused`) before it refuses, when the organization
is one it knows. Only that refusal (`ORG_MEMORY_DISABLED`) offers the card
(`_shared_refusal` in `memory/presenting.py`): an organization write that failed otherwise (a 500, a
timeout) reached no audit, so it gets the honest "not saved" and no card that
would write the finding open past the trail. A failure to assemble the audit line never fails the write. A note that ends up restricted also keeps the verdict
(`restriction_judge`, migration 0118) and the panel's lock says a model helped
decide („von KI mitbestimmt"); an open note never does (CHECK), because its
readers may not know a restricted folder exists.

**What earlier turns were shown** — `agent/memory/shown_notes.py`. The
digest is re-ranked per turn and capped at 1,800 characters, so a restricted
note can leave the prompt while what it said stays in the history. Every turn
with restricted collections in its signed scope adds its digest's `restricted`
lines and its restricted writes to a per-conversation record, each line with
those collections, beside the citation registry in the shared cache (key
`restricted-notes:<conversation>`, 30 days). The next turn loads it during
setup, binds it for the memory presenters and hands it to the reflection stage.
Its collections count as restricted scope even in a turn that no longer has
them in its signed scope. The record keeps 150 lines; a line that falls out
moves its collections to `overflowed`, and every later memory of the
conversation is restricted to those, so the bound fails closed. A record lost
to the cache (eviction, outage, past 30 days) is evidence lost: the decision
then rests on this turn's digest and the citation registry, as before.

Organization scope that depends on restricted content is filed as restricted
memory of the turn's project (org memory reaches every project); the BFF
refuses a restricted organization write, and the 0112 CHECK backs it. A
restricted finding never becomes a `memory_proposal` card: accepting a card is
an open write by the user's own session.

**Writing** — the agent's project note takes `restrictedCollections`;
`createProjectMemoryItemForProject` maps each to the folder whose collection it
is (`sourceFoldersOfCollections` in `apps/workspace/bff/authz/folder-access.ts`) and refuses
(400) a name no folder of the project answers to, rather than store a note
nobody could be served.

**Serving** — every reader passes the folders it may read NOW
(`readableFolderIdsFor`, tombstones of deleted folders included, judged by
`effectiveFolderLevel`), and the default is the folders every member may read:
- the live per-turn digest (`/api/internal/memory/digest`): an interactive chat
  turn sends the restricted collections it may draw on
  (`restrictedCollections`), its conversation and its signed asker (`userId`).
  A restricted note is then served when the asker may read every one of its
  folders, AND the conversation admits them against everyone it is shared with
  (`admitSourceFolders`): a restricted note in the prompt is use of its
  folders, recorded in `conversation_restricted_folders` (with the turn's
  `answerMessageId` marked in the same transaction, ADR-0093), and the response's
  `restrictedFoldersServed` tells the agent the conversation is confined. Deep
  research, scheduled runs and the job worker send none and get open notes,
  including those whose folders every member may read again;
- the Project Memory panel and its routes (`getProjectMemory`, edit, delete):
  the session's readable folders (admins: every folder). A note the session may
  not see is absent — not counted, and an edit or delete by id is a 404. A
  reader who may see it sees a lock naming the folders;
- the digest marks a restricted line `restricted`;
- `PROPOSAL_DECISIONS` leaves out every conversation that recorded a restricted
  folder (`conversation_restricted_folders`) or drew on another project still
  restricting its readers: the block is project-wide and a proposal's words can
  carry what a restricted folder said. The server rows and the browser-recorded
  decisions share one predicate (`conversationOpenToProjectReaders`), and a
  proposal row with no origin conversation is left out, since there is nothing
  to check it against. Accepting a memory proposal from such a conversation is
  refused too (`applyMemory`), so a click is not a way around the memory door.

A folder later opened to every member opens its notes; a folder narrowed shows
them to fewer people; a deleted folder's tombstone keeps answering with the
access it had (ADR-0088). Nothing is rewritten when access changes. The per-query `mem_<project>` namespace of §3.3 is not built;
recall runs inside the digest query over the row's own vector, under the same
filter. Whoever builds that namespace must keep restricted notes out of it or
filter them the same way.

## 4. Provenance & trust — non-negotiable for a compliance product

An agent that "remembers" a wrong legal claim and repeats it as fact is a
liability, so trust is a first-class field, not an afterthought:
- Every item carries `provenance`, `verification`, and `confidence`, surfaced in
  the injection format so the model hedges appropriately.
- **Unverified memory can never be cited as legal basis.** Legal claims must still
  ground in the OIB corpus / `get_verified_sources` (the existing citation
  verification path). Memory can say "we previously discussed X"; it cannot become
  the citation.
- `user_confirmed` items outrank agent-authored ones and outrank each other by recency.
- The user can always see, edit, correct, or delete (§7) — human override is the backstop.

## 5. Architecture & data flow

This is the original sketch. Three things were built differently. The agent
writes through the person's memory operations over the MCP door, not a backend
`/v1/projects/{id}/memory` route. The digest reaches a signed-in turn through
`POST /api/internal/turn-context`, not a handshake header (§3.3, ADR-0077).
The `mem_<project>` namespace and `common/agent_base.py` do not exist.

```
 Agent turn
   │  calls remember(...)                        User edits in panel
   ▼                                                     │
 Backend /v1/projects/{id}/memory (write)  ◄─────────────┘  (BFF /api/projects/[id]/memory)
   │  1. consolidate (dedup/contradiction)
   │  2. upsert row in Postgres (system of record)
   │  3. enqueue async embed → vector namespace mem_<project>
   ▼
 Serve on next turn:
   server.js WS upgrade → /api/websocket-scope returns:
       • project_context header (existing)
       • project_memory CORE DIGEST header (new)        ← always-on
       • collection scope now includes mem_<project>    ← per-query recall
   → project_context.py reads both headers, merges into agent context
```

- Reuses the working RAG scoping and the existing header-injection seam.
- The consolidation LLM call reuses an existing lightweight LLM handle (same
  pattern as summary/card generation) — no new model wiring.
- **Ties into the DRY base-agent work**: memory-read (digest + recall) is a
  cross-cutting concern every agent needs identically → it belongs in the shared
  `common/agent_base.py`. This is another reason to do the base-agent refactor
  first: memory injection should be written once, not five times.

## 6. Agent integration

- **Tools**: `remember(kind, content, confidence)` always; `recall(query)` optional
  (only if we don't auto-inject via RAG — auto-inject is preferred, so `recall`
  is a Phase-2 nice-to-have).
- **Prompt policy — what to remember** (must be explicit or it records noise):
  - DO: durable, project-specific, non-obvious conclusions; decisions; constraints;
    open questions; user preferences for this project.
  - DON'T: general OIB knowledge (that's the corpus), transient turn state,
    anything already in the structured profile, restatements of the user's message.
- **Graduation**: when a `derived_fact` reaches `high` + `user_confirmed`, propose a
  `ProjectProfilePatchCard` to move it into the structured profile. Memory feeds
  the profile; they're not rivals.

## 7. Observability & management — silent capture, fully observable

**Decision (locked): capture is SILENT but OBSERVABLE.** The agent writes memory
autonomously — no confirm-gate interrupts the conversation and there is no inline
"approve this finding?" card. Instead, memory is observable two ways:

**(a) Live, in traces.** Every `remember(...)` call is emitted as an intermediate
trace event on the WS stream (same channel as tool calls / thinking steps) and as
an observability span (`packages/agent/src/agent/observability`). So you *watch* memory form
in the trace/Thinking view in real time — you just aren't asked to approve it.

**(b) Managed in the Project Overview.** The overview page gains a "What the agent knows
about this project" section (not a separate destination — it lives where the
profile/standards panels already are). Grouped by `kind`, each item shows content,
provenance (linked conversation), confidence, and status. Actions per item:
**confirm** (→ user_confirmed), **edit**, **delete/dismiss**, **pin** (→ always-inject),
**promote to profile fact**.

Because capture is silent (no write-time human veto), the guardrails shift to
**serve-time + post-hoc**: confidence/provenance tagging in the injection (§4), the
never-cite-unverified rule, and the overview's edit/delete/correct as the human
backstop. This keeps the "gets smarter automatically" value without a nagging
approval loop, while never letting silent memory harden into unchallenged fact.

## 8. Phasing (build the tree in rings, each shippable)

- **Phase 1 — Foundation & visibility (MVP).** Table + system-of-record, BFF CRUD
  API, the Project Memory panel (view/add/edit/delete/pin/confirm), the `remember`
  tool, and always-on **core digest** injection (top-N pinned/recent, bounded — no
  RAG yet). Deterministic, small, immediately visible. Ship this first.
- **Phase 2 — Retrieval & anti-drift.** Embed items into `mem_<project>`, per-query
  recall via collection scope, and the consolidation gate (dedup + contradiction).
- **Phase 3 — Autonomy & hygiene.** End-of-conversation distillation, salience
  decay/rotation, re-summarization, graduation into profile facts + `MemoryUpdateCard`.
- **Phase 4 — Cross-project (optional, later).** Org-level patterns ("you usually
  do X for Wohnbau") — only after single-project memory is proven and trusted.

## 9. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Memory poisoning (a wrong finding persists) | provenance + confidence gating + user edit/delete + never-cite-unverified |
| Context bloat as memory grows | RAG recall + digest budget + decay/rotation |
| Contradiction with the profile | precedence: user-confirmed profile > agent memory; graduation instead of duplication |
| Silent overwrite of good info | supersede-with-link, never hard-overwrite; protect `user_confirmed` |
| Tenancy leak | `organization_id` scoping + `requireProjectAccess`, same as every table |
| Embedding latency on write | async embed queue; digest works without it |
| Agent records noise | tight prompt policy + consolidation dedup + user pruning |

## 10. Interfaces (sketch)

As sketched before the build. The routes that exist are in
[`docs/api/bff-routes.md`](../api/bff-routes.md); §5 says where the build
differs.

- **DB**: `project_memory` table (§2) + a Drizzle migration; embed index namespace `mem_<project>`.
- **Tool schema**: `remember(kind: enum, content: string, confidence: enum) -> {id}`.
- **BFF**: `GET/POST/PATCH/DELETE /api/projects/[id]/memory` (auth + `requireProjectAccess`).
- **Backend**: `POST /v1/projects/{id}/memory` (consolidate + persist + enqueue embed);
  `project_context.py` reads `x-project-memory` and merges into the injected context.
- **Serve**: extend `/api/websocket-scope` + `server.js` to emit the digest header and
  add `mem_<project>` to the collection scope.

## 11. Decisions (all LOCKED)

1. Itemized rows vs one doc → **itemized** (enables everything in §3).
2. Always-inject vs RAG-retrieve → **both eventually**, but **Phase 1 is digest-only**; RAG recall is Phase 2 when volume outgrows the digest budget.
3. Capture: agent-tool vs end-of-chat distillation → **tool + user add first**; distillation in Phase 3.
4. Embedding home: reuse `proj_*` vs dedicated `mem_<project>` → **dedicated namespace** (tune memory vs document recall independently; keep provenance clean).
5. Autonomy → **silent capture, fully observable** (§7): agent writes autonomously with no confirm-gate; every write is visible live in traces and managed post-hoc in the Project Overview. Guardrails move to serve-time tagging + never-cite-unverified + overview edit/delete.
6. Taxonomy → **5 sharp kinds** (`decision | constraint | open_question | derived_fact | preference`); `observation` dropped as a noise bucket. The taxonomy itself is a quality filter.
7. Graduation into the structured profile → **propose, never auto-apply**. Memory capture is silent, but crossing into the higher-trust profile (which drives compliance logic) goes through the existing `ProjectProfilePatchCard` accept flow.
8. Sequencing vs the base-agent refactor → **do the base-agent refactor first** so memory-read lives in one shared place.

## 12. Topics (ADR-0180 amendment, 2026-11-12)

A note may carry a topic: a short text that says what it is about ("Brandschutz",
"Stellplätze"), and the shelf shows its notes as folders by topic. A topic is a
nullable column on `project_memory`, not a table of its own, so it has no rows to
share or secure: the note's row-level security covers it, and a topic a reader
cannot see is not listed to them. The decision and its reasons are in
[ADR-0180](../adr/0180-personal-memory-is-its-own-table-keyed-to-the-person.md#amendment-2026-11-12-topics).

- **Counts come from the notes the reader sees.** The list's `topics` is counted in
  TypeScript over the notes the reader may see on the whole shelf, never in SQL over
  the table, so a restricted note's topic does not reveal the note (ADR-0087).
- **The team shelf renames, merges and ungroups a topic, but does not remove one.**
  A team's notes are removed one by one, as before. The personal shelf can remove a
  topic with all its notes. The organization (office) shelf has no topic rename or
  removal route: there is no office `…/memory/topics` route. A note's topic is set
  per note on create and update (`app/api/organization/memory`), and the office list
  counts its topics the same way (`officeTopicsOf` in
  `bff/projects/office-memory-topics.ts`). A project topic rename leaves office notes
  alone.
- **The digest shows topics.** Each printed note carries its topic as the first tag
  of its line, and the digest opens with a bounded index: the project shelf's open
  topics (its notes and the office's open notes), plus the topics of the restricted
  notes the turn admitted and printed. At most 20 named, the rest counted and said
  so. A restricted note that is not admitted names no topic. Lines keep recall
  order; they are not grouped into sections. A shelf with no topic prints exactly
  as before.
- **Not done.** A topic cannot be ordered or coloured by hand, and one name on the
  personal and the project shelf is two topics.


## 13. The agent-side writers (`packages/agent/src/agent/memory`)

Two agent-side writers of durable findings, a project's and a person's: the
in-turn memory operations and the post-answer reflection pass
(`memory/reflection.py`, its system prompt in `memory/reflection_prompt.py`), plus
the one decision both make about restricted folders (`memory/restriction.py`).
The model writes every note with one pinned tool, `ops__memory_note_create`
(the operation `memory-note-create`, `POST /api/memory/notes`), whose `scope`
(`personal`, `project`, `organization`) decides who reads it; the route hands the
note to the project, organization or personal path those three operations
always ran (`bff/memory-notes/service.ts`), each with its own permission check.
`memory/scoped_notes.py` dispatches the call to the presenter of its scope in
`memory/presenting.py`, which refuses, restricts and words the answer, and
remembers the scope asked for, so an organization note kept in the project says
so. `personal-memory-forget` runs through `workspace__call`. The three single-scope
operations stay in the catalog for outside agents; for the agent they are
`native:ops__memory_note_create`. Reflection writes through `memory-note-create`
too (`memory/notes.py`). `knowledge/project_memory.py` keeps the
turn's memory log; `stages/memory_reflection.py` declares when the stage runs. The
short form is [`memory/AGENTS.md`](../../packages/agent/src/agent/memory/AGENTS.md).

### Invariants

**The backend never writes the app database.** Every write is the person's own
operation over the MCP door, signed with the turn's envelope, so `app` stays
single-writer (ADR-0003) and the agent needs the permission the person's route
needs (`project:memory:write` for a project note, ADR-0221). The route takes the
conversation and the answer id from the acting turn, never from the body, and
accepts the agent's fields (`supersedesContent`, `restrictedCollections`,
`restrictionJudge`, `salience`, `provenanceType`) only from the agent
(`bff/projects/agent-memory.ts`). Without a signed envelope nothing is written.

**Reflection never writes organization scope.** The model may choose
`scope: organization`; reflection never does. A wrong
firm-wide finding poisons every project in the org, and no human saw this one.

**A finding about the person goes to personal memory, never to the project's
(ADR-0180).** The model writes it with `memory-note-create` and `scope: personal`; reflection
as `about: person`. Both write over the door with the turn's signed envelope
(the BFF takes the owner from it), and without an envelope the finding is
dropped, not moved to the project. A reflection
`preference` with no usable `about` is dropped: a personal note on the team's
shelf is the harm, a lost note is not. A personal note is never restricted
memory, never a proposal card, and never on the stage's frame, which is stored
on a message other people read. Project and organization writes keep the whole
personal-data denylist (`looks_like_personal_data`); personal writes keep its
secret half (`looks_like_secret`).

**A personal note is corrected or dropped by removing it, never by a note that
contradicts it.** The model removes the note it quotes from the turn's
`PERSONAL_MEMORY` block with `personal-memory-forget` and then writes the new
one; reflection supersedes only a whole note of the block it was shown, through
`forget_personal_memory_item` (`memory/notes.py`). The operation
(`POST /api/user/memory/forget`) matches the quote by `content_key` and guesses
at nothing. The replacement is written only once the old note is gone: when the
operation answers `not_found` or `curated` (a note the person wrote or pinned,
theirs to remove in the panel) reflection writes nothing, and the presenter
tells the model to write nothing, because an "undo" that lands as "no longer X"
beside "X" is the bug this rule closes. A removal keeps nothing new, so it is
allowed in a temporary conversation.

**The stage's frame lists the turn's shared notes, and only those.** The
`memory_reflection` frame carries the project and organization notes the
agent's memory operations created during the answer (`provenance: "agent"`, at most
`MAX_NOTED_ITEMS`, first) and the ones reflection created after it. An item may
add `scope: "organization"`, `supersedes` and `restricted: true`; each is absent
for its default, so build an item with `TurnMemoryNote.frame_item`. A note the
BFF only refreshed (`created: false`) is left off, because the chip's remove
action would delete a note this turn did not write. The stage's gate proceeds
for a turn with in-turn notes even where reflection is declined, and the handler
then reports them without a model call. The frame reaches the message two
ways that converge: through the browser that receives it, and through the
stage itself (`stages/durable_frame.py`, `PATCH /api/internal/conversations/{id}/messages/{answerId}/stages`,
signed with the turn's envelope), so a note saved after the reader left still
shows under its answer. `sanitizeStages` in
`apps/workspace/bff/conversations/message-stages.ts` bounds both. It is a
notice of the write and never the record of it: the durable write may give up
(the answer row never appears), and the note is stored regardless.

**The turn's memory log is where a write becomes a note of the turn.**
`record_note_write` in `knowledge/project_memory.py` reads the route's answer
after every shared write (the presenters and `memory/notes.py` call it):
`created` decides between `notes` and `refreshed`, and `supersededId` decides
whether the note counts as a replacement. the conversation workflow (`conversation_register.py`) hands the log's
notes (`turn/registries.py`) to the stage as `TurnFacts.noted_this_turn`; reflection writes under a
log of its own (`_reflected_items`).

**A note is tied to its answer by the answer message id.** That id is
`turn.response.answer_message_id`, a `uuid5` over the conversation and the user
message that opened the turn. The chat agent binds it on the memory log, the
reflection stage derives it again, and the browser holds it as the answer's
message id. Every write over the door sends it with the call, the acting turn
carries it, and the personal route stores it as `sourceMessageId`; the owner's
browser reads its own
notes of the conversation and shows each under the answer with that id. The
signed envelope names the conversation and no turn, so the BFF cannot check the
id. It only chooses under which of the owner's own answers their own note shows.
Off the chat socket (a research run) there is no id and the note belongs to no
answer.

**A temporary conversation keeps nothing (ADR-0180).** The flag arrives with
the turn context. The presenters read it off the turn's memory log
(`turn_is_temporary`) and answer without calling the door; the stage's gate
skips with `temporary_conversation`. The BFF refuses the write too
(`TEMPORARY_CONVERSATION`), and that refusal maps to the same answer to the model.

**A memory from a turn with restricted folders in scope is decided in
`restriction.py`, and nowhere else.** Both writers call
`restriction_decisions` (the restriction `decide_restrictions` returns, plus the
judge's verdict, sent with the write so the BFF audits it); every failure
restricts to all of the scope's restricted collections. A
restricted finding is project memory (never organization) and never a
`memory_proposal` card, because accepting a card writes open memory
(ADR-0087, §3.6 above). Its evidence
includes the restricted digest lines EARLIER turns were shown
(`shown_notes.py`, recorded per conversation by `turn/registries.py`): a new
reader of restricted evidence reads that record too, or a note that left the
re-ranked digest is filed open.

**A note may carry a topic, the subject it is filed under on its shelf.** The
agent reuses a topic the shelf already shows, the client drops one longer than
40 characters (`memory_topic`), and the server normalizes it against the shelf's
topics, so a spelling in another case lands in the existing topic.

**A supersede must quote one COMPLETE entry of the digest the model was
shown.** The BFF resolves supersedes fuzzily (≥0.7 Jaccard, `SUPERSEDE_MATCH_THRESHOLD` in `bff/projects/memory-matching.ts`), so a
truncated or paraphrased quote would retire an entry nobody named. Reflection
drops the quote and keeps the finding.

### What each change needs

| When you | You must | What fails you |
|---|---|---|
| Add a reason a finding is dropped | Drop it in `_finding_from_entry`, before the `MAX_NEW_ITEMS` slice | A rejected finding eats a slot, and the pass records fewer than it found |
| Change what a memory presenter returns to the model | Say plainly whether the item was saved, where, and who can read it; a card shown is not a write | The model tells the reader it remembered something that was never stored |
| Add a field to a frame item | Add it to `TurnMemoryNote.frame_item`, `MemoryReflectionItem` and `sanitizeMemoryReflectionStage` (`message-stages.ts`), as a closed value that is absent for its default | The BFF drops a key it does not know, so the chip never sees the field and nothing reports it. `packages/agent/tests/stages/test_memory_reflection_stage.py`, `message-stages.spec.ts` |
| Add a writer of project or organization memory | Write through `insert_memory_item` (`memory/notes.py`) or a memory presenter under a bound memory log, so `record_note_write` enters the note | The note is stored and shows under no answer |
| Change the reflection prompt, a memory operation's description or `agentBody`, or the personal-data filter | Run `task be:eval:memory-shelves` before and after ([what it measures](../contributing/testing-and-verification.md#the-memory-shelves-eval)) | Nothing in CI: it needs a provider key. Review |
| Change the reflection prompt or schema | Run `packages/agent/tests/memory/test_reflection.py`; the prompt and `_ReflectionFinding` must name the same fields | The pass parses nothing and silently records zero findings |
| Word what a note says (a memory operation's `content`, the reflection prompt) | A personal note carries no name and no third person: its only reader is the person, so it states the preference or role itself („Maße immer in Zentimetern.“), in the person's language. A state of the workspace or the conversation (no federal state set, a source unavailable) is never a finding | `test_reflection.py` (`TestReflectionSystemPrompt`); review for the tool text |
