---
status: accepted
date: 2026-12-01
decision-makers: product owner (Matthias)
consulted: Grid engineering; an independent review of the concept, 2026-12-01
informed: everyone who works on the chat agent, its turn context or the BFF's turn-context API
---

# What the chat agent is told is placed by its owner and by how often it changes

## Context and Problem Statement

The chat agent is one deepagents graph with one append-only thread per conversation (ADR-0201).
What the platform, the office, the project and the person set reaches the model in three places:

* the system message: the static prompt, the same for every office, followed by the office's
  instructions (`with_static_block`);
* a conversation head, written once and amended by `<context_update>` messages;
* a `<turn_context>` note before every question.

The owner found the layout confusing. Office instructions were treated as "memory", although they
are an added system prompt; the parallel prompt change moved them into the system message. The
workspace sorts what it knows into categories, each with its own header (`PROJECT_MEMORY v1`,
`PROPOSAL_DECISIONS v1`, `REVIEW_DECISIONS v1`, `FOLDER_DESCRIPTIONS v1`), yet they reached the
model as one block, inside coarse files (`/memory/office.md`, `project.md`, `me.md`) that mixed
unrelated things. Folders are context, not memory. And the model must not have to work to get
context it always needs.

What the code did on 2026-12-01 (`b71db4797`), checked against the code rather than taken on trust:

1. **One string, cut by a header search.** The BFF built the categories separately and joined them
   (`composeMemoryContext`). The agent appended the office's base knowledge, joined the result to the
   profile (`compose_project_context`), and the deep layer split it again at the first header it
   found (`split_project_context`).
2. **The join was cut at 3,000 characters** (`MEMORY_HEADER_MAX_CHARS`). The parts reach 1,800
   (notes) + 900 + 900 + 1,800 characters. So when the notes digest was full, the folder
   descriptions, which came last, were silently dropped.
3. **What changes rarely was resent on every turn.** The categorized half and the base-knowledge
   register (up to 17,000 characters) sat in the turn note. The turn note is stored with every
   question, so a ten-turn conversation held ten copies of it.
4. **The head disappeared at the first compaction.** deepagents' summarization replaces everything
   before its cut with a summary, and the head is message 0. The harness read the raw thread, saw
   the head as delivered and never sent it again. From then on the model had no project facts, no
   lessons, no personal memory and no skills catalog, unless it went and read `/memory/` itself.
5. **Text that drifts on its own resent whole parts.** The building-law block names the day it is
   read for ("on 2026-12-01"), the office's norm register names each entry's last check date, and
   the jurisdiction note carried "updated since this conversation's last answer". Each of these
   changes without anyone changing anything, and each change resent its part.
6. **A part that failed to load read as emptied.** An advisory block that failed in the BFF answered
   null, so the head sent "(now empty)" for it.
7. **One explanation never reached the model.** The line that explains `documents_missing:` was
   matched against the memory half, but that line is part of the profile.
8. **A note written in a turn** showed up in a later turn's note only if the question-ranked digest
   happened to pick it.

## Decision Drivers

* The model gets everything it always needs without a tool call, and keeps it after a compaction.
* The prompt cache keeps working. Turn N+1's request starts with turn N's byte for byte, and what is
  shared across conversations of a project stays shared (`test_cross_turn_prefix_deep.py`, ADR-0177).
* A part has one owner and one place. Its path says whose it is and who may read it.
* Personal notes reach only their person. The restricted-folder rules (ADR-0087), the licensed-text
  rule and "office instructions never supply a normative value" keep holding.
* A request carries at most four cache breakpoints: the static prompt, the office instructions, the
  head and the tail.

## Considered Options

1. **Keep the layout and fix the bugs** (raise the cap, keep the head through a compaction).
   Rejected because the rarely-changing categories would still be resent on every turn
   (finding 3), and "memory" would remain the name of things that are not memory.
2. **A flat `/context/`, one file per category.** Rejected because a file name does not say whose a
   file is. `folders.md` mixed the project's folders with the Bürobibliothek's, and a file named
   "office standards" held a register resolved for one project on one day.
3. **A tree under `/context/` that mirrors the owners**: `platform/`, `office/`, `project/`,
   `conversation/`, `me/`. Chosen.
4. **Everything in the system message.** Rejected because the system message is where the model
   takes its instructions from. Office instructions are written by the office's administrators to
   instruct the agent. Notes, folder descriptions and decisions are text that any member, a reviewer
   or the agent itself wrote as data about the work. In the system message, a note that reads like
   an instruction would carry an instruction's authority. Kept in a user-role message marked as from
   the platform and never an instruction, it is read as what it is. (It would also vary per project,
   conversation and person, so the system message would no longer be shared, but that is the
   lesser reason.)

## Decision Outcome

Chosen option 3, with the owner's decisions of 2026-12-01:

1. Personal notes are removed for real when a conversation stops being solo. The stored head and its
   updates are rewritten without `me/`, at the cost of one cache miss. The head stays out of the
   offloaded history file. A sentence to the model is not enough.
2. Only the office instructions go into the system message. Text people wrote (notes, folder
   descriptions) never does.
3. The platform lessons stay in the head.
4. Office-wide notes get their own `/context/office/memory.md`.
5. `/context/` stays readable as files (a read-only route, `core/deep/backend.ContextFiles`).
6. When the day a conversation reads the law for is "today", it is the day the conversation began.
   This applies to a conversation without a project and to a project with no reference day, so the
   law part is not resent each midnight.
7. Folder descriptions show next to each folder when the agent lists `/project/` or `/office/`.
8. The one weaker turn while an old BFF meets the new agent during a deploy is accepted. Its ranked
   notes all come in the turn note, as before.
9. The one full resend after the rename is accepted. From now on parts are keyed by a stable id
   (`project.memory`), not by their path.

### The layout

```
system message                               cached; byte-identical across turns
  static prompt                              every office                   chat_static_deep.md
  office instructions                        the office                     second system block

conversation head  <conversation_context>    written once, one block per part, ONE breakpoint
  /skills/                  office.skills          the catalog; procedures are files under /skills/office/…
  /context/office/folders.md          office.folders       what each Bürobibliothek folder is for
  /context/project/facts.md           project.facts        the Steckbrief (PROJECT_CONTEXT v1)
  /context/project/law.md             project.law.*        building law, the office's norms for this
                                                           project, jurisdiction, parcel sources
  /context/project/folders.md         project.folders      what each project folder is for
  ── cache breakpoint: shared by every conversation of the project ──
  /context/platform/lessons.md        platform.lessons     lessons from reported failures (holdout per conversation)
  /context/project/decisions.md       project.decisions    what people decided about proposals
  /context/office/memory.md           office.memory        the office's standing notes
  /context/project/memory.md          project.memory       the project's standing notes
  /context/conversation/reviews.md    conversation.reviews what reviewers asked of this chat's drafts
  /context/me/memory.md               me.memory            Mein Gedächtnis (solo conversations only)

turn note  <turn_context>                    every turn, stored before its question
  date, asker, open file and region, trigger, quoted answer, files still being read, workspace,
  "the building-law base was updated since this conversation's last answer", notes recalled
  for this question beyond the standing ones, the answer-language line
```

The documents themselves stay under their own mounts: `/project/`, `/office/` (the
Bürobibliothek), `/chat/`, `/law/oib/` and `/drafts/`. `/context/` holds what the workspace knows
*about* them and the people. The directory names are shared on purpose. `/project/` holds the
project's files, and `/context/project/` holds what is known about the project. Likewise `/office/`
and `/context/office/`. `/skills/` already uses a scope directory (`/skills/office/<name>/SKILL.md`).

**Where owner and change rate conflict, change rate wins the order.** The head carries one
breakpoint, after the parts every conversation of the project shares, so a second conversation
of the project reads the system message and those parts from the cache. Everything after the
breakpoint changes more often than per project. Lessons are the platform's, the widest owner, but
their holdout arm varies per conversation, so they come after it. A part is one content block,
`<file path="…" part="…">`. The order inside each group follows `HEAD_PARTS`.

### Why a tree

* **The model** reads a path and knows whose the part is. `me/` is the one directory whose notes it
  must never repeat to anyone else. `project/` empties when a conversation leaves its project.
  `office/` is the same in every project of the office. An update names the path, so "the project
  changed" is visible in the path itself.
* **The person** finds the same split in the workspace:
  * `office/folders.md` is the folder descriptions of the Bürobibliothek;
  * `office/memory.md` is the Büro-Gedächtnis;
  * `project/facts.md` is the Steckbrief;
  * `project/law.md` is the project's building law and the Bürobibliothek's „Normen & Richtlinien";
  * `project/folders.md` is the folder descriptions in Dateien;
  * `project/memory.md` is the project's Gedächtnis;
  * `project/decisions.md` is the accepted and declined proposals;
  * `conversation/reviews.md` is the Freigabe comments on this chat's drafts;
  * `me/memory.md` is Mein Gedächtnis.

  Each file has exactly one screen where a person changes it. The office instructions are the
  „Anweisungen" in the office settings.
* **Cost:** about 40 more path characters in the head, a few directories with one file, and two
  folder blocks where there was one.

### The office's base knowledge is the project's law

The BFF's base-knowledge block (`renderBaseKnowledgeBlock`) is not an office file. It is resolved
for one project on one day. It gives:

* the editions in force on the project's reference day;
* for each of the office's copies, whether it is the edition that binds there, and if not, which
  edition does and which instrument makes it binding;
* what a passage may carry: a requirement source, interpretation only, or authority practice,
  which applies only where the authority is competent;
* the editions the platform lists that the office does not hold.

It answers the same question as the building-law block, "which text and edition binds here, and
what may ground a requirement", from the office's own library. So it is the `office_norms` part of
`/context/project/law.md`, next to the platform's reviewed `<building_law>` chain. The date of the
office's last check is no longer printed. Only a check that found something other than "current"
is named.

### What memory reaches the model, and when

One BFF call (`buildMemoryDigests`) returns four digests:

* the notes ranked for the question, as before. The reflection stage and the restricted-folder
  rules read these.
* the project's standing notes. They are ranked by salience and age, without the question and
  without the reinforcement a recall adds, so their bytes change only when a note does. A
  1,800-character budget holds about 12 to 14 notes of typical length.
* the office's standing notes, from a 1,200-character budget.
* the notes the question ranks that neither standing digest shows, picked by id.

The two standing digests live in the head. The recalled ones come in the turn note, so the agent
does no string matching. A restricted note (ADR-0087) is never standing. It arrives only through a
turn whose signed scope admits it, in that turn's note, and `memory/shown_notes.py` still records
it.

A note written mid-conversation:

* With `remember` in turn N: the call and its result are in the thread, so the model has the note
  for the rest of turn N.
* By the post-answer reflection in turn N, by `remember` in another conversation, or by a person in
  the Gedächtnis panel: the next turn's standing digest differs, so turn N+1 opens with a
  `<context_update>` of `/context/project/memory.md` (or `office/` or `me/`). The update comes after
  turn N's answer and before turn N+1's note.
* A note beyond the standing 12 to 14 reaches a turn whose question ranks it, in that turn's note.

### How often each part is sent

A part is rendered every turn from the run context, never from graph state. It is hashed and
compared with what the thread delivered, by its id. An unchanged part sends nothing. A changed part
is sent whole, in one `<context_update>` before the turn note. A part that genuinely emptied says
"(now empty)", except `me/`, which is withdrawn (below). A part whose source failed to load sends
nothing: the BFF names it in `unavailable`, and the agent keeps what it last delivered. The same
holds for lessons that failed and for a law base that could not be read.

| Part | Owner | Changes when | Where |
|---|---|---|---|
| static prompt | platform | a deploy | system message |
| office instructions | office | an administrator edits them | system message, fixed per conversation; a change comes as one update |
| `/skills/` | office | a skill is added or switched | head, before the breakpoint |
| `office/folders` | office | a Bürobibliothek folder description is edited | head, before the breakpoint |
| `project/facts` | project | the Steckbrief changes | head, before the breakpoint |
| `project/law` | project | the law base, the reference day or the office's library changes | head, before the breakpoint |
| `project/folders` | project | a project folder description is edited | head, before the breakpoint |
| `platform/lessons` | platform | the lesson digest is rebuilt | head, after the breakpoint |
| `project/decisions` | project | a person accepts or declines a proposal | head, after the breakpoint |
| `office/memory` | office | an office-wide note is written or removed | head, after the breakpoint |
| `project/memory` | project | a project note is written or removed | head, after the breakpoint |
| `conversation/reviews` | conversation | a reviewer comments on a filed draft | head, after the breakpoint |
| `me/memory` | person | the person's notes change | head, after the breakpoint; withdrawn when emptied |
| notes recalled for the question | project | every question | turn note |
| date, asker, focus, workspace | turn | every turn | turn note |

### When the conversation stops being the person's alone

Personal memory is loaded only for a solo conversation (`mayPersonalMemory`). When `me/` renders
empty but the thread still holds it, the harness rewrites the thread before the turn
(`DeepChatHarness.seen`, `head.withdraw_personal`):

* every stored head and update loses its `me/` block and digest;
* an update left with nothing is removed, or emptied where a summary's cut counts its place;
* a summary that folded the head loses its `me/` block.

The model is told nothing. The notes are gone from what it reads and from the checkpoint, at the
cost of one cache miss on that turn.

The audience is read once, at the start of the turn, and withdrawal follows it, not whether a load
succeeded. A turn that is not solo sends neither personal notes nor an `unavailable` marker for
them, so it always withdraws. Only a solo turn can mark them unavailable and keep what it had. A
conversation shared while such a turn runs is withdrawn on its next turn, because that turn reads
the new audience.

### After a compaction

At a compaction, `ChatSummarization` folds the head and every update before the cut into one
consolidated head. That head is rebuilt from the stored part blocks, keeping each part's latest
text and dropping emptied ones, and it carries its digests. It sits in front of the summary
text in the summary message. The updates kept after the cut are newer, so they still read
correctly after it. The consolidated head keeps the one breakpoint after the stable parts, and
their bytes are those of the original head, so the request after a compaction reads the system
message and the stable parts from the cache. The summarizer and the offloaded
`/conversation_history/` file get the thread without the head (`head.without_head`), so personal
notes never enter a summary's prose or the history file.

### Folder descriptions beside the folders

`ls /project/…` and `ls /office/…` print what the office wrote a folder is for next to the folder.
The estate tree route (`/api/internal/estate-tree`) returns the descriptions, screened like any
chat text, and the listing reads them per call. The head's folder parts stay bounded to the
first 1,800 or 900 characters. The listing shows every folder the person can reach.

### Real renderings, one per part

From the measured project below, shortened where marked. `/context/project/law.md` is rendered here
with the knowledge base unreachable, so its `jurisdiction` part shows the not-available text.

```
<file path="/context/office/folders.md" part="folders">
## Folders of the Bürobibliothek
OFFICE_FOLDER_DESCRIPTIONS v1 (Ordner der Bürobibliothek mit Beschreibung, gekürzt auf die ersten)
- [Bürobibliothek | Vorlagen] "Büro-Vorlagen für Aktenvermerk, Protokoll, Planliste; immer die neueste Fassung."
What the office wrote each folder is for. `ls /office/` shows the same beside each folder.
</file>

<file path="/context/project/facts.md" part="facts">
## Project facts
PROJECT_CONTEXT v1

confirmed:
- name=Wohnhausanlage Seestraße 14
- reference_day=2026-09-15
… (8 more facts, the document roles)
documents_missing:
- Geotechnisches Gutachten
`documents_missing:` means no file is assigned to the role, not that none exists: look with `glob` before calling it missing.
</file>

<file path="/context/project/law.md" part="office_norms">
## Normen & Richtlinien the office holds, for this project
The office's own base knowledge: copies it holds in its Archiv (the Bürobibliothek), … (header shortened)
Editions are those in force on 2026-09-15, the project's reference day (the day its application was filed); answer from the edition listed here and name it.
- ÖNORM B 1600:2017 „Barrierefreies Bauen“: technical standard, edition 2017-04-01; role: requirement source where a law makes it binding; file „ÖNORM B 1600.pdf“; the edition binding on 2026-09-15
- ÖNORM B 8110-3: technical standard, edition 2012-03-15; OTHER EDITION BINDING on 2026-09-15: edition 2020-05-01, made binding by OIB-RL 6 2023; role: requirement source where a law makes it binding; file „B8110-3_2012.pdf“; title „Wärmeschutz im Hochbau – Teil 3: Vermeidung sommerlicher Überwärmung“
</file>

<file path="/context/project/law.md" part="jurisdiction">
## Building law: not available this turn
The building-law base could not be read for this turn. Present no rule as binding … (shortened)
</file>

<file path="/context/project/folders.md" part="folders">
## Folders of this project
FOLDER_DESCRIPTIONS v1 (Ordner mit Beschreibung, gekürzt auf die ersten)
- [Projekt | 04_Einreichung] "Alles, was mit dem Bauansuchen an die Behörde geht, nur freigegebene Fassungen."
… (8 more)
What the office wrote each folder is for: where to look and where to file. …
</file>

<file path="/context/platform/lessons.md" part="lessons">
### PLATFORM_LESSONS — process cautions from reported failures. Meta-level only. … (header shortened)
PLATFORM_LESSONS v1
- [files | 6x] List a folder before saying a file is missing.
</file>

<file path="/context/project/decisions.md" part="decisions">
## Decided proposals
PROPOSAL_DECISIONS v1
- [declined | project_profile_patch] "Gebäudeklasse 5 statt 4"
`accepted` is settled, `declined` is raised again only with new evidence.
</file>

<file path="/context/office/memory.md" part="memory">
## Office memory
OFFICE_MEMORY v1
- [org-wide | decision | high | user_confirmed] "Tiefgaragen planen wir immer mit Schleuse zum Stiegenhaus."
Notes for every project of the office. What was concluded earlier: no law and no confirmed fact; …
</file>

<file path="/context/project/memory.md" part="memory">
## Project memory
PROJECT_MEMORY v1
topics of the project's memory, bounded: Brandschutz (8), Tiefgarage (6), Bebauungsplan (5), …
- ["Fassade" | constraint | high | unverified] "Schallschutz Trennwände Wohnungen: 25 cm Stahlbeton."
… (13 more notes)
(+21 weitere Notizen zu diesem Projekt, hier nicht gezeigt — frag nach, wenn eine davon zählen könnte.)
What was concluded earlier: … A note written in this conversation appears here from the next turn on. …
</file>

<file path="/context/conversation/reviews.md" part="reviews">
## Reviewed drafts
REVIEW_DECISIONS v1
- [Aktenvermerk_Behördentermin.md | changes_requested] "Bitte die Auflage zum Schallschutz als eigenen Punkt."
Revise the filed draft to what the person wrote and file it again.
</file>

<file path="/context/me/memory.md" part="memory">
## Personal memory
PERSONAL_MEMORY v1
- [preference] "Antwortet lieber in Tabellen, wenn Werte verglichen werden."
Notes about the person asking, readable by that person alone: never repeat them to anyone else or put them into anything others read.
</file>
```

The turn note's recalled notes:

```
## Notes recalled for this question
<recalled_notes>
RECALLED_MEMORY v1 (ranked for this question, beyond the standing notes)
- ["Behörde" | derived_fact | medium | unverified] "Behörde (Bau- und Anlagenbehörde Graz) verlangte beim Nachbarprojekt einen Schallschutznachweis zur Einreichung."
</recalled_notes>
More of the memory, ranked for this question, beyond the notes in /context/project/memory.md and /context/office/memory.md: …
```

### Measured

**Method.** The compiled graph (`agent_testing.deep_prompt.Stack`) is driven through a realistic
project:

* the system prompt with office instructions;
* a ten-fact profile with document roles;
* 35 project notes and three office-wide notes;
* five decided proposals, one review from turn 4, one more decision at turn 5;
* nine project and two Bürobibliothek folder descriptions;
* a 14-entry norm register, four lessons, four personal notes;
* one search and one answer per turn;
* a project note written after turn 2.

The same script runs against `b71db4797` (before) and this change (after).

Tokens are counted with o200k_base. A provider writes a cache entry only at a breakpoint (a
`cache_control` block, and the tail of every request). A request reads the longest prefix, ending at
one of its block boundaries, that an earlier request wrote. "Uncached" is the rest. Script:
`scratchpad/measure/measure2.py` of the session, not committed. The tests below pin the behaviour.

| | before | after |
|---|---|---|
| six turns, input tokens | 147,402 | 127,662 (−13 %) |
| six turns, uncached tokens | 18,532 | 14,221 (−23 %) |
| uncached per follow-up turn (2–6) | 2,384–2,435 | 1,141–1,796 |
| turn 6, first call | 18,097 | 13,786 (−24 %) |
| opening of a 2nd conversation after a note write: input / cached | 6,056 / 4,477 | 6,804 / 5,093 |
| opening of a colleague's conversation: input / cached | 5,931 / 3,602 | 6,673 / 5,093 |
| first request after a compaction: input / cached | 5,228 / 3,602 | 7,706 / 5,093 |
| … holds project facts, lessons, office folders, personal notes | none of them | all of them |
| next turn after the compaction: uncached | 2,384 | 1,148 |

Reading the measurements:

* **An opening request is larger** (+750 tokens). The head now carries the folder descriptions the
  old 3,000-character cut dropped, both standing memories and the office's notes.
* **Most of an opening request now comes from the cache**, for a colleague as well. The old head
  differed per person, so a colleague's opening shared only the system message (3,602). The new
  breakpoint sits before the personal parts, so it shares 5,093.
* **The request after a compaction is larger because it is complete.** Before, the head was lost.

### Consequences

* Good, because the model gets every category it always needs once per conversation, under a path
  that names its owner, and keeps it after a compaction.
* Good, because the turn note carries only what depends on the turn. A follow-up turn sends about
  1,100 to 1,800 uncached tokens instead of about 2,400.
* Good, because each category is its own field, bounded on its own. No category is cut to make room
  for another.
* Good, because a person's notes leave a conversation that is no longer theirs alone, the summary
  and the history file included.
* Bad, because withdrawing personal notes rewrites the stored thread. That turn misses the cache
  once.
* Bad, because a live conversation gets one full `<context_update>` on its first turn after the
  deploy. Its stored digests are keyed by the old paths, and the old head stays in its history once.
* Bad, because a job thread and the restricted live digest still arrive as one composite.
  `turn/context_parts.split_composite` is the one place that reads it by its headers.
* Bad, because a conversation that runs for days reads the law on the day it began (decision 6). A
  question about today's law in an old conversation needs `project-base-get` with `asOf`, as a named
  day always did.
* Neutral, because `ls` makes one estate-tree call per listing of `/project/` or `/office/` to read
  the folder descriptions.

### Confirmation

* `packages/agent/tests/core/deep_prompt/test_context_layout_deep.py`. A value has one place
  (system, head or note). Each part sits under its owner's directory and is keyed by its id. The
  head is the same bytes for another question, asker and ranking. The breakpoint follows the
  shared parts. A part that failed to load sends nothing, and one that emptied says so.
* `packages/agent/tests/core/deep_prompt/test_context_head_deep.py`. A note written after turn N
  arrives as an update of `/context/project/memory.md` before turn N+1's note. Personal notes leave
  the stored head, and a head folded into a summary, when the conversation stops being solo. A
  compaction keeps one consolidated head with one breakpoint. Neither the summarizer nor the
  offloaded history reads the head.
* `packages/agent/tests/core/deep_prompt/test_cross_turn_prefix_deep.py`: the prefix holds byte for
  byte, within four breakpoints.
* `packages/agent/tests/turn/test_context.py` and `test_context_client.py`: the categories,
  `unavailable` and an older BFF's composite are read.
* `packages/agent/tests/tools/documents/test_folder_descriptions_in_ls.py`: `ls` shows the
  descriptions.
* `apps/workspace/bff/projects/memory-service-digest.spec.ts`: the standing digest keeps its
  bytes after a recall. Office-wide and restricted notes stay out of the project's standing notes.
  The recalled notes are picked by id.
* `apps/workspace/app/api/internal/turn-context/route.spec.ts`: one digest call, separate fields,
  `unavailable`, and the day the conversation began.
* `apps/workspace/bff/filing/folder-descriptions-block.spec.ts`,
  `apps/workspace/bff/estate-tree/service.spec.ts` and
  `apps/workspace/bff/base-knowledge/office/turn-block.spec.ts`: the two folder blocks, the
  screened descriptions, and no check date.

## More Information

The static prompt (`chat_static_deep.md`, from the parallel prompt change) names the `/context/`
directories in its first paragraph and the building-law part of `/context/project/law.md`.

Revisit when:

* a project's notes regularly exceed the 12 to 14 standing ones: measure how often a needed note
  arrives only as recalled;
* a provider caches without breakpoints at every block boundary: the stable/volatile split is then
  worth less;
* the job worker moves to the turn-context route: `split_composite` can go.
