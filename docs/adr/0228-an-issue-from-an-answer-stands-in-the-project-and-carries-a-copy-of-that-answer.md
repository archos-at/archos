---
status: proposed
date: 2026-12-22
decision-makers: Platform
consulted:
informed: everyone who works on issues, chats and the project start
---

# An issue from an answer stands in the project and carries a copy of that answer

## Context and Problem Statement

An issue ([`CONTEXT.md`](../../CONTEXT.md)) existed only on a page of a
document. „Als Anmerkung“ turned an answer into one, but only where the answer
named a place on a document. Most answers name none, so their findings were
written down somewhere else. Two questions had to be answered: where such an
issue is stored, and what a colleague may read of a chat that is private.

## Considered Options

For the store:

1. Make `document_id`, the page and the point of `document_annotations` optional.
2. A table of its own, `project_issues`.
3. File the answer as a document and annotate that.

For the answer:

A. Read it live from the chat, past the policy that hides private chats.
B. Share the whole chat with the assignee.
C. Keep a copy of the one answer with the issue.

## Decision Outcome

**Option 2 and option C.**

- `project_issues` holds the issues that stand on no document. Every read of
  `document_annotations` joins the document to decide who may see the row, so a
  row without one would need a second rule in each of them. A query that forgot
  it would leak or lose the row.
- The issue keeps the answer's text, citations and cards. Migration 0322 hides a
  private chat's messages from colleagues in the database, and that stays so.
  The person hands over one answer; the dialog says so. The link into the chat
  is given only to a reader who may open the chat.
- An answer is refused where making its chat visible to the project would be
  (`assertMayWidenConversation`): restricted folders, other projects, somebody's
  own shelf.
- To hand over, a person needs `project:documents:write` or `project:edit` in
  the project and at least the collaborator role in the chat. The assignee needs
  the same project right, as on a document.

- The handover checks what the whole project may see on that day. A folder
  restricted later is checked again on every read: a reader who may not open the
  folder of a cited project file gets the point without the answer
  (`answerWithheld`). Two limits are accepted. The point's own text stays, as an
  annotation's does. A restricted file the answer used without citing it, or one
  in another project restricted since, is not noticed.

### Consequences

- Good: handed-over answers appear in Offene Punkte, the project start, the
  inbox, the reminders and the export, and the agent has the same operations.
- Bad: issues live in two tables until the rename in
  [`naming.md`](../contributing/naming.md#terms-under-review) joins them. The
  new one has no comment thread, no photos, no BCF export and no delegation to
  the agent. Joining them is the place to add these, not this table.
- Bad: the copy does not follow the chat. Deleting the chat leaves the copy with
  the issue, as it leaves the text of an annotation set from an answer.

### Confirmation

- `bff/project-issues/service.spec.ts`: a person without access to the project
  gets neither the point nor the answer, a reader who may not open the chat gets
  no way into it, and every refusal above stores nothing.
- `bff/project-issues/repository.integration.spec.ts` (`task db:test:rls`): the
  colleague reads the copy while the private chat's messages stay hidden, and
  another office reads nothing.
- `agent-reachability.spec.ts`: each route has its operation.

## A proposal, not built: who checked an answer, and when

Harvey shows who reviewed an answer. Here a resolved issue already says who
settled the matter and when, and the answer stands beside it. A mark on the
answer itself („Geprüft von …“) is a statement someone may rely on, so it needs
an owner's decision first: who may give it, whether it lapses when a source gets
a new revision, and whether it is printed in an export. Suggested first step:
show on the answer the issue it became, with its status and who closed it.
