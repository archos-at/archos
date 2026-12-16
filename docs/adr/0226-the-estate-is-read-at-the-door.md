---
status: accepted
date: 2026-12-16
decision-makers: product owner
consulted: engineering
informed: everyone working on the agent's tools, the knowledge layer and the agent door
---

# The office's documents are read at the door: `files-browse`

Changes part of [ADR-0133](0133-piloti-reads-the-estate-through-standard-filesystem-tools.md)
(the estate is read through `ls`, `glob`, `grep` and `read_file`) and carries out
[ADR-0225](0225-our-agent-is-one-client-of-the-door.md) (our agent is one client of the
door) for the last reads it still held for itself. As built:
[`agent-filesystem.md`](../architecture/agent-filesystem.md#as-built).

## Context and Problem Statement

ADR-0133 gave our agent four standard verbs over the office's documents: `ls`,
`glob`, `grep` and `read_file` on the mounts `/project/`, `/office/`, `/chat/` and
`/law/`. They worked well, and they were our agent's alone. An outside agent saw
the same documents only through `knowledge-search`, `passage-read` and
`files-list`: it could not list a folder by path, find files by a name pattern,
grep a word with its count and pages, or read a page by path. Our agent also held
`list_files` and `read_passage` as tools of its own, so the door hid `files-list`
and `passage-read` from it.

The product rule is that every agent can do what our agent does, and our agent has
nothing only it can do. The four verbs broke it.

## Decision Drivers

* An outside agent reaches the office's documents with the same verbs, scope,
  privacy and citations as our agent.
* Our agent keeps the standard verbs for its own working files, where coding
  models already know them.
* The door offers no more operations than its ceiling allows (84).
* Our agent's answers may not get worse: same rows, same sources, same grounding.

## Considered Options

* Four backend operations, one per verb (`files-list`, `files-glob`, `files-grep`,
  `files-read`).
* One backend operation with a value that picks the verb: `files-browse` with
  `how: list | tree | revisions | glob | grep | read`.
* Keep the verbs on our agent and offer outside agents nothing new.

## Decision Outcome

Chosen option: "One backend operation with a value that picks the verb", because it
adds the verbs at the cost of one operation, replaces `files-list` so the ceiling
holds, and keeps one description an agent reads once. Nothing `files-list` did is
lost: its folder cards, its revisions and its filtered listing are values of
`files-browse` too.

- `files-browse` runs the same `EstateBackend` our agent ran, with the same scope:
  `projectId` names the project whose documents `/project/` holds, and without it
  the office shelf, the conversation's files and the shared building-law corpus
  are read. A restricted path reads exactly like a miss.
- `how` picks the verb, and each verb's arguments sit beside it: `path` and `depth`
  for `list`; `path`, `depth` and `shelf` for `tree`, a card per folder with counts,
  document types, pages, dates and the current revision; `path` (the document) and
  `compare_to` for `revisions`; `pattern` and `path` for `glob`; `pattern`, `path`, `glob`,
  `output_mode`, `mode`, `stemmed`, `context` and `max_count` for `grep`; `path`,
  `pages`, `clause`, `offset` and `limit` for `read`. A read and a `content` grep
  answer with the grounding block, `structuredContent.sources` and the same
  Herleitung rows.
- `list` narrowed by `shelf`, `name_contains`, `doc_class`, `added_since`, `topic`,
  `sort` or `offset`, or given a folder that is no mount path, is `files-list`'s
  listing, on every shelf `files-list` reached, `base` without a project. `tree`,
  `revisions` and that listing run `list_files`' code; a plain `list` of a mount path
  runs the estate's `ls`. `agent/common/door_operations.py` decides which, for the
  server and for our agent's records alike.
- The name: `files` is the noun the agent catalog already uses for documents
  addressed as files by path (`files-list`), and `browse` is the plain verb for
  working through them; `estate` is our word, not the person's. `how` is the
  value word `document-read` already uses for "how to read it". `list` and
  `read` are plain words; `glob` and `grep` are the names every coding agent knows.
- Our agent reaches it like every agent, through `call_operation`. Its own `ls`,
  `glob`, `grep`, `read_file`, `write_file` and `edit_file` reach only its own
  folders (drafts, skills, context files, offloaded results, the history); an
  office path is refused with a notice that names `files-browse`.
- `passage-read` is a door read for our agent too. No operation is held back from
  a turn for a tool our agent binds.
- `files-list` leaves the door. The old name answers as `files-browse` until the
  December 2026 release ends, and its input is carried over: `view: "tree"` is
  `how: "tree"`, `revisions_of` is `how: "revisions"`, a listing with or without
  filters is the filtered `list` (`policy.ts`, `backendInputOf`). `list_files`
  stays a function of the intake agent.

### Consequences

* Good, because an outside agent can list, find, grep and read the office's
  documents by path, with the citations our agent gets.
* Good, because our agent holds no read another client cannot make, and one
  description of the verbs serves every agent.
* Good, because the door's operation count does not rise.
* Bad, because our agent's reads of the estate take the door's hop, and the
  model now writes the verb as a value (`how: "grep"`) instead of a tool name.
  Until the golden run measures it, answers that leaned on the four verbs are at
  risk.
* Bad, because `list` means two listings: a mount path's folder, or the filtered
  file listing once a filter is given. The description says which input picks
  which.

### Confirmation

* `apps/workspace/bff/agent-api/search-ranking.spec.ts` with
  `search-asks.json`: every ask for `files-browse`, in English and German, finds it
  in the first three, for an outside agent and for ours.
* `packages/agent/tests/common/test_door_operations.py`: each value resolves to the
  verb the estate logic keys on, with the same source and corpus; `tree`,
  `revisions` and a narrowed `list` resolve to `list_files` with its arguments.
* `tests/knowledge_layer_tests/test_files_browse_values.py`: those values run the
  file listing, a plain `list` the estate's.
* `apps/workspace/bff/agent-api/policy.spec.ts`: an old `files-list` input reaches the
  value that does the same.
* `tests/test_north_star_rows.py`: the orientation rows ask for `files_browse` with
  `how: tree`.
* `tests/knowledge_layer_tests/test_estate_read.py`: a guessed restricted path reads
  exactly like a miss.
* `apps/workspace/bff/agent-api/agent-native-parity.spec.ts`: no tool of our agent
  is excused for the estate.
* The golden run on dev before and after this change.

## Pros and Cons of the Options

### Four backend operations, one per verb

* Good, because each operation's input is small.
* Bad, because it adds three operations past a ceiling the door already meets,
  and four descriptions repeat the same mounts, scope and citations.

### Keep the verbs on our agent

* Good, because nothing changes for our agent's answers.
* Bad, because our agent keeps a capability no other agent has, which ADR-0225
  rules out.

## More Information

Revisit if the golden run shows our agent reads the estate worse through the door
than through its own verbs: then the description and the search wording change
first, and binding the verbs again is the last resort. The library code that served
the verbs as our agent's own tools (`DocumentFilesystem`'s estate overrides,
`filesystem_tools`) and the door's `shortcut` column are kept until that run, then
retired.
