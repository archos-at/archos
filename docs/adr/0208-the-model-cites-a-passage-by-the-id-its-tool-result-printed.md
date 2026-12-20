---
status: accepted
date: 2026-12-03
decision-makers: product owner
consulted: Grid engineering
informed: everyone who touches citations, the answer form or a tool that returns passages
---

# The model cites a passage by the id its tool result printed

## Context and Problem Statement

The model cited inline as `[N]` and closed the answer with a sources list it wrote itself. The
pipeline then read each line back as text (`resolve_source_line`: a URL, a file name, a title, a
`name.ext, p.X`) and bound it to a registry entry, which is a file and a page, never a passage. A
title shared by two editions bound to neither, two passages on one page bound to the same entry, and
a tool numbered its passages per call (`--- Result 1 ---`), so no number meant the same passage twice
in a turn. When the model wrote no list, `writer_numbering` guessed.

## Decision Drivers

* A citation names the passage the statement rests on, not a page that holds it.
* The model should copy a short token, not restate a source it can misspell.
* Stored answers, older threads and a model that drifts back to the old form must still resolve.
* A follow-up turn reads earlier answers as the reader saw them: numbers and a list.

## Considered Options

* Keep the written list and harden the text matcher. Rejected: an ambiguous title stays ambiguous.
* A content hash as the id. Rejected: longer tokens, which models copy less reliably than a counter.
* **A counter the registry keeps, printed on every passage, cited inline, numbered by code.**

## Decision Outcome

Chosen option: the `SourceRegistry` gives every passage a tool result shows the model an id,
`S` and a counter (`add_passage`, in the grounding middleware), unique in the conversation's registry
and the same when the passage is read again. The result prints it where the per-call number stood
(`### [S7] …`, until 2026-12-17 `--- [S7] ---`), before a web record, or in a closing `Cite by id:` line (`citations/passage_ids.py`).
The model writes the id inline and no list. `verify_citations` binds each id to its passage first,
numbers the ids by first appearance, drops an unknown id, and renders the list from the registry;
every later step (dedupe, the locus check, URL vetting, renumbering, the quote patch, the metadata) is
the one an old answer goes through. The id survives the registry's cache.

The stored answer keeps the rendered list: the next turn's history and every reader that still parses
the text see numbers and a list, never an id, while the display reads `metadata.citations.sources`.

### Consequences

* Good, because two passages on one page and two editions of one title are two citations.
* Good, because the old form still resolves: an answer without ids takes the text path unchanged.
* Bad, because a tool result the labeller cannot map gets a closing line, a few tokens more.
* Neutral: an opaque tool result (`source_type` `tool_result`) gets no id; it was never a passage.

### Confirmation

`tests/citations/test_passage_ids.py` and `tests/core/deep/test_passage_id_citations.py`; the scores
`citation-form` and `citation-ids-unknown` show drift in Langfuse; the AT golden run before and after.
