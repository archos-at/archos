---
status: accepted
date: 2026-12-22
decision-makers: product owner, Grid engineering
consulted: sixty days of agent-door usage (PostHog `agent_operation_called`, `door = mcp`), the founders' meeting of 2026-12-02
informed: everyone working in this repo
---

# A view is built where a picture or a press says more than text

## Context and Problem Statement

[ADR-0142](0142-piloti-cards-render-in-the-persons-own-assistant-as-mcp-apps.md) put
one card, the proposal, into the person's own assistant and left the next ones open.
The door has far more operations than are worth drawing. Which of them get a view?

The idea behind it is the product owner's: apps a person operates well and any agent can
drive through MCP.

## Decision Outcome

An operation gets a view when one of these holds, and not otherwise:

1. a picture says what sentences cannot (two sheets laid over each other, a stair in section);
2. the decision is the person's, and a press is better than the model's reading of "yes";
3. the person acts on many rows, or holds something the model cannot (a file on their disk).

| View | Draws | Why |
|---|---|---|
| `proposal-card` | `proposal-get`, and now `proposal-list` | 2, 3 |
| `plan-compare` | `document-revision-compare` | 1. The two sheets aligned, as a swipe or an overlay, each change numbered on the sheet and shown before and after |
| `answer-evidence` | `agent-ask-get`, the door's most called operation | 1. The answer's drawn cards, how sure it is, each source as the page it cites. The answer's text stays the assistant's to say |
| `open-points` | `project-annotation-list` | 1, 2, 3. Each point pinned on its sheet. Accept, settle, dismiss or reopen with a note |
| `file-drop` | `project-folder-list` | 3. Files from the person's disk, dropped onto the project's folders |

### What the views added to ADR-0142

* **The file drop may connect to this app, and to nothing else.** Its bytes go from the frame
  to the signed upload link, never through the assistant. So its CSP names the app's own origin
  (`sendsFilesToTheApp`), and the upload link answers a page of any origin (`anyOrigin`): the
  token in the URL is the authorization, and the browser sends no cookie. Every other view keeps
  the empty CSP.
* **A view reads a page as a picture.** `document-get` `view: page-picture` draws one page
  (400 to 4000 pixels). It is refused for a licensed copy like every file read, and logged as a
  preview.
* **The sheet leads.** A view that speaks of a drawing draws it: `sheet-stage.tsx` holds the zoom and
  the pins for every such view, and a file with no page to draw leaves the list alone. An answer's
  source carries `storedDocumentId` for this, and each page is read with the person's own rights.
* **An answer's cards leave without the standard's own sentence.** `drawnCardsOf` keeps a
  reference's document and clause and empties its `excerpt`. The model's text says nothing of them.
* **A read is no decision.** `decisionSource` is recorded for a write alone.
* **No forms.** A host's sandbox may omit `allow-forms`, and then a submit does nothing, silently.

### Declined, and why

| Candidate | Why not |
|---|---|
| `project-list`, `knowledge-search`, `passage-read`, `law-lookup` | The model reads them to go on working. A frame per call would bury the chat |
| The IFC model in 3D | Its viewer needs workers and WebAssembly, which the sandbox blocks, and a bundle of several times these |
| Calibrating a scale by clicking | Needs snapping on the vector sheet. A wrong scale spoils every measurement after it |
| Held mail, licensed and quarantined copies | The release is a signed confirmation. A host's press is its word, not proof |
| Platform door decisions | Stay in the console (ADR-0142) |
| The review queue, releasing a version | Almost no use through the door in the sixty days. Look again when there is |
| The agent's own HTML views | A frame inside the frame, which the CSP forbids |

### Consequences

* Good: a decision on a proposal or a point is a press by the person, in the assistant they work in.
* Bad: five bundles instead of one, each with its own copy of React and the design system
  (0.9 to 2.2 MiB; a host reads a document once and caches it).
* Not settled: nobody has used these views on a deployed version. Read
  `agent_operation_called` with `decision_source: app` after a month and drop a view nobody opens.

### Confirmation

`mcp-apps.spec.ts` holds the CSP of every view, that each is linked from what it draws, and that
each button reaches the operation it names. `view-build.spec.ts` builds all of them and refuses an
external load, the PDF viewer and analytics. Each view has its behaviour spec beside it.
