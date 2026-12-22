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

A view must also be worth an architect's look: it saves them opening the plan, the model or
the document to check what the assistant said.

| View | Draws | Why |
|---|---|---|
| `proposal-card` | `proposal-get`, and now `proposal-list` | 2, 3 |
| `plan-compare` | `document-revision-compare` | 1, 2. The two sheets aligned, as a swipe or an overlay, each change numbered on the sheet and shown before and after. A change becomes an open point on the newer sheet with one press |
| `answer-evidence` | `agent-ask-get`, the door's most called operation, and `document-find` `mode: quotes` | 1. The answer with its citations: a number opens the cited passage and its place on the page. What no source backs is named |
| `model-view` | `bim-model-query` | 1. The elements an answer counted, or that failed a check, coloured in the building; a storey opened from above, a room with its area, a press for one element's values |
| `plan-measure` | `document-measure` | 1, 2. The length, the rooms or the counted symbols drawn on the sheet. A room whose printed stamp says another area comes first, in red. One press keeps the measurement or every room on the drawing, and the server measures again before it does |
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
* **An assistant's own answer is checked, not trusted.** `document-find` `mode: quotes` takes the
  answer and the quotes it rests on, and says for each whether it stands word for word in the
  document and on which page. It compares words and calls no model; a quote that is not there is
  `absent`, a file nobody could read is `unread`. An assistant that sends no quotes shows nothing.
* **The model is drawn from its stored shape.** `bim-model-get` `view: shape` gives triangles
  the server made once from the IFC and keeps beside the document. The view needs no parser, no
  worker and no WebAssembly, which the sandbox blocks, and draws with plain WebGL2.
* **A view asks the assistant.** "Ask about this" sends the open passage, change, point or
  element into the chat as the person's message (`ui/message`). A host without that shows no button.
* **The sheet leads.** A view that speaks of a drawing draws it: `sheet-stage.tsx` holds the zoom and
  the pins for every such view, and a file with no page to draw leaves the list alone. An answer's
  source carries `storedDocumentId` for this, and each page is read with the person's own rights.
* **An answer's cards leave without the standard's own sentence.** `drawnCardsOf` keeps a
  reference's document and clause and empties its `excerpt`, and a source from a licensed copy
  carries its place and no `quote`. The model's text says nothing of them.
* **A read is no decision.** `decisionSource` is recorded for a write alone.
* **A view of a feature the office has not switched on is not offered.** Neither its tool nor the
  buttons that need the feature are listed (`findVisibleRouteOperation`).
* **No forms.** A host's sandbox may omit `allow-forms`, and then a submit does nothing, silently.

### Declined, and why

| Candidate | Why not |
|---|---|
| `project-list`, `knowledge-search`, `passage-read`, `law-lookup` | The model reads them to go on working. A frame per call would bury the chat |
| The app's own IFC viewer in a frame | It needs workers and WebAssembly, which the sandbox blocks. `model-view` answers a question about the building; editing, sections and measuring stay in ARCHOS |
| `dxf-measure` and `ifc-measure` as views of their own | Their answers carry no geometry to draw ([below](#every-operation-gone-through-once)) |
| Calibrating a scale by clicking | Needs snapping on the vector sheet. A wrong scale spoils every measurement after it |
| Held mail, licensed and quarantined copies | The release is a signed confirmation. A host's press is its word, not proof |
| Platform door decisions | Stay in the console (ADR-0142) |
| The review queue, releasing a version | Almost no use through the door in the sixty days. Look again when there is |
| The agent's own HTML views | A frame inside the frame, which the CSP forbids |

### Every operation, gone through once

The 80 operations a person's assistant is offered (`tests/fixtures/workspace/catalog.json`,
2026-12-22) against the rule above. A new operation is held against the rule, not against this list.

| Operations | Verdict |
|---|---|
| `proposal-get`, `document-revision-get` `view: compare`, `conversation-get` answers and `document-find` `mode: quotes`, `document-read` `how: measure`, `bim-model-query`, `issue-get` `view: project-list`, `folder-list` with `document-upload` | Drawn, by the seven views |
| `drawing-measure` | Its answer is text, and the model calls it several times to find its points. `plan-measure` draws the same engine's answer from `document-measure`, once |
| `drawing-change`, `annotation-create`, `issue-change` | Done by a press in `plan-measure`, `plan-compare` and `open-points` |
| `dxf-measure` | Worth a site plan with the parcel and its setbacks, but the answer carries no geometry and no DXF page has a picture. Look again when it does |
| `ifc-measure` | Answers in text, without the two places it measured between. `model-view` shows the elements; add the line when the answer carries it |
| `document-look` | Already answers with the picture itself |
| `knowledge-search`, `passage-read`, `files-browse`, `law-lookup`, `workspace-search`, `cross-project-search`, `knowledge-get`, `document-get`, `document-list`, `document-read` otherwise | Read by the model to go on working. What the answer rests on is shown once, by `answer-evidence` |
| `project-*`, `people-list`, `task-*`, `inbox-get`, `memory-*`, `personal-memory-change`, `preference-*`, `organization-*`, `skill-*`, `feedback-*`, `design-system-*`, `file-run-*`, `mail-*`, `inbound-mail-change` | A short list or one changed field. The chat says it as well, and the change is confirmed there |
| `document-version-*`, `review-*`, `document-revision-change`, `issue-import`, `issue-file-get`, `issue-comment-change`, `bim-check-*`, `base-knowledge-*`, `norm-sort` | A release, a round or a statement on law, made with the whole file open in ARCHOS. Hardly used through the door |
| `drawing-calibration-change` | Declined above |
| `document-update`, `document-reingest`, `document-upload-batch`, `folder-change`, `conversation-*`, `assignment-change`, `bim-model-get`, `proposal-change` | One act the person already named in words, or a read another view makes for itself |

### Consequences

* Good: a decision on a proposal or a point is a press by the person, in the assistant they work in.
* Bad: seven bundles instead of one, each with its own copy of React and the design system
  (0.9 to 2.4 MiB; a host reads a document once and caches it).
* Not settled: nobody has used these views on a deployed version. Read
  `agent_operation_called` with `decision_source: app` after a month and drop a view nobody opens.

### Confirmation

`mcp-apps.spec.ts` holds the CSP of every view, that each is linked from what it draws, and that
each button reaches the operation it names. `view-build.spec.ts` builds all of them and refuses an
external load, the PDF viewer and analytics. Each view has its behaviour spec beside it.
