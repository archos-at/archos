# Agent catalog consolidation: 460 office operations into 66

**Status:** PRs 1, 2, 4, 5, 6 and 7 of 9 built (the variant mechanism, folders, file runs, projects and
intake, review, conversations, people, memory, tasks and skills, mail, knowledge, base knowledge, the
organization, design systems and preferences). ADR-0223 decides the rule; this is the
target and the order of work.
**Related:** `apps/workspace/bff/agent-api/variants.ts`,
`apps/workspace/bff/agent-api/catalog/folder-operations.ts`,
`apps/workspace/bff/agent-api/catalog/file-run-operations.ts`,
`apps/workspace/bff/agent-api/catalog/project-operations.ts`,
`apps/workspace/bff/agent-api/agent-catalog-ceiling.spec.ts`,
[`agent-surface.md`](../architecture/agent-surface.md).

On 2026-12-15 the office door offered an agent 400 operations, one per route
method, out of 460 office operations in `tests/fixtures/exposure.json` (the
platform door is out of scope). An agent reads that catalog cold on every
conversation; most of the 400 are a second or third way into one resource
(`project-folder-list` and `office-shelf-folder-list` share a handler; the shelf
was a prefix, not an argument). The target is 66 operations, each a resource
and a verb, with the routes below them unchanged.

## How a merged operation works

- A merged operation has one discriminator and a **variant per value**: `view`
  on a read, `act` on a write (or the domain's word: `set`, `kind`, `mode`,
  `how`, `of`, `scope`). It is declared with `mergeOperations` in
  `bff/agent-api/variants.ts`; each value names the route it runs.
- **A variant is today's operation.** It keeps its route, schemas,
  `readOnly`/`destructive`, `sensitivity`, `feature`, `personDecides`,
  `requiresPersonConfirmation`, and its exposure row, keyed `op#value` in
  `exposure.config.ts`. Every per-input rule is the old static rule of that
  route, judged on the variant the input picks, not a new judgement.
- **One call runs exactly one route.** `routeCall` strips the discriminator
  (and `shelf`) and hands the rest of the input to the route. Authz,
  atomicity, idempotency and the route's audit stay per route; nothing fans out.
- **A shelf pair is one variant.** Where a project route and an office-shelf
  route do the same thing, the variant names both (`ShelfRoutes`) and the
  caller says `shelf`: a project id, which becomes `params.id`, or
  `office_shelf`, the office shelf's word on the wire and in scopes. `shelf`
  belongs to the variants that are a pair, not to the operation: one operation
  may hold both kinds, and a single-route variant refuses a `shelf`, so a caller
  never believes it named a shelf the route ignores.
- **The old names keep working.** A route keeps its name as its identity: the
  OpenAPI `operationId`, a stored proposal's `payload.operation`, MCP Apps and
  operation targets all still name it. A door call by an old name runs that
  route, under its variant's exposure row. So no alias table is generated, and
  stored proposals need no migration.
- **What each part of the door does with one:** `search-operations` lists the
  merged operation once; `describe-operation` without a `variant` lists the
  values one line each, with `variant` answers that branch's schema only;
  `call-operation` and `?mode=tools` take the discriminator at the top of
  `input`; confirmation (`operationToConfirm`) judges the variant the input
  picks, while the MCP tool annotation stays worst case (one destructive
  variant makes the tool `destructiveHint`; the value lines say `(destructive)`
  per value and a search hit names `destructiveWhen`); in tools mode the schema
  carries each value's route description and examples, since that mode has no
  `describe-operation`; search matches a domain filter against every value's
  route; a merged operation is visible if
  any variant is, and a call to a variant the principal may not use is refused
  exactly as a value that does not exist (`UNKNOWN_OPERATION`); that refusal,
  the outline's enum and the tools-mode schema name only the values the caller
  may use; `agent_operation_called` records `operation` (the
  merged name) and `variant`, for an old name too; `script-run` refuses a
  destructive variant as it refuses a destructive operation.
- **The ratchet.** `agent-catalog-ceiling.spec.ts` fails when the office door
  offers more than `AGENT_OPERATION_CEILING` operations, or a name that does not
  start with a noun from `AGENT_NOUNS`. `agent-reachability.spec.ts` checks that
  every person-facing route method is exactly one variant of one operation.

## The 66 operations

Rows 1 to 6 and 13 to 27 are built; where a built row's values differ from the plan, the row says what was built. PR 5
split rows 19, 22, 23 and 25 to 27 (rows 19b to 27b) so that every merged tool stays near 7,000 characters in
tools mode, under the 10,000 a tool may cost a client. The rest is the target; the "Absorbs" column names
every office operation once. Two owner decisions of 2026-12-16 are in it: the BIM
model reads stay their own `bim-model-get` (row 31b), and drawing calibration
(row 27) and `proposal-change` `act: create` (row 40) are offered to outside
agents, calibration with `requiresPersonConfirmation`. Nothing else is hidden
from an outside agent except browser plumbing and the intake job's own writes.

| # | Operation | Does | Input (discriminator: values) | R/W | Absorbs | Confirmation / sensitivity rule |
|---|---|---|---|---|---|---|
| 1 | `project-list` | List the projects the person can see, by address, or the office's other projects from a conversation | `{ list?: 'projects'\|'same-address'\|'other-projects' }` (not `view`: the list route's query already has a `view`) | read | 3: cross-project-projects, project-list, project-same-address-list | - |
| 2 | `project-get` | Read one project, in the view the next step needs | `{ id, view?: 'row'\|'overview'\|'record'\|'profile'\|'base'\|'findings'\|'document-roles'\|'brief'\|'intake'\|'intake-definition'\|'intake-needs' }` | read | 11: cross-project-brief, document-role-list, project-base-get, project-document-findings, project-get, project-intake-definition-get, project-intake-get, project-intake-reading-needs, project-overview-get, project-profile-get, project-record-get | - |
| 3 | `project-create` | Create a project | `{ name, ... } (unchanged)` | write | 1: project-create | - |
| 4 | `project-update` | Change one thing about a project, delete or restore it | `{ id, set: 'name'\|'status'\|'start-month'\|'site'\|'profile-patch'\|'person-add'\|'person-change'\|'person-erase'\|'base-confirm'\|'summary'\|'delete'\|'restore', ... }` | write | 12 (project-profile-replace stays its own operation: its whole-profile body alone is 9.4k of tool text, and with the other twelve it passes the 10k a tool may cost): project-base-confirm, project-delete, project-period-set, project-person-add, project-person-delete, project-person-update, project-profile-patch, project-rename, project-restore, project-site-set, project-status-set, project-summary-generate | personDecidesWhen(set=base-confirm); destructiveWhen(set in person-erase, delete) |
| 5 | `project-check` | Evaluate a project without changing it: building class, contradictions, what to clear out | `{ id, check: 'classification'\|'consistency'\|'cleanup' }` | read | 3: classification-evaluate, project-cleanup-propose, project-consistency-check | - |
| 6 | `project-intake-change` | Run the project intake: start, decide suggestions, edit buildings, finish; the intake job records and withdraws | `{ id, act: 'start'\|'decide'\|'building'\|'complete'\|'reading-record'\|'reading-withdraw' }` | write | 6: project-intake-building, project-intake-complete, project-intake-decide, project-intake-reading-record, project-intake-reading-withdraw, project-intake-start | destructiveWhen(act=building, remove); reading-* external:false (the job's id only the run holds) |
| 7 | `document-list` | List what a shelf holds: documents, counts, uploads, sheets, held, deleted | `{ projectId\|scope, view?: 'documents'\|'summary'\|'uploads'\|'upload-batch'\|'sheets'\|'quarantine'\|'deletions'\|'browse' }` | read | 8: deletion-list, document-list, document-summary-get, files-list, project-sheet-list, project-upload-list, quarantine-list, upload-batch-get | - |
| 8 | `document-get` | Read one document's row, state or a link to its bytes | `{ id, view?: 'row'\|'status'\|'download'\|'preview'\|'file'\|'thumbnail'\|'quarantine' }` | read | 7: document-download, document-file-get, document-get, document-preview-get, document-quarantine-get, document-status, document-thumbnail-get | binaryResponse only for view=file |
| 9 | `document-read` | Read or measure a document's content: a passage, a page image, its text, rooms, calibrations, a measurement | `{ id, how: 'passage'\|'look'\|'text'\|'visual'\|'model'\|'rooms'\|'rooms-export'\|'calibrations'\|'measure'(format: pdf\|dxf\|ifc)\|'measure-page' }` | read | 12: document-look, document-measure, document-model-get, document-rooms-export, document-rooms-list, document-text-get, document-visual-details-get, drawing-calibration-list, drawing-measure, dxf-measure, ifc-measure, passage-read | feature per how (rooms, calibrations, measure); passage/look/measure-page/dxf/ifc are backend variants |
| 10 | `document-upload` | Put a file on a shelf, a conversation, the base knowledge, or as the next revision/edition | `{ file, projectId\|scope\|conversationId, as?: 'file'\|'revision'\|'edition'\|'base-knowledge'\|'diagram'\|'batch-open'\|'batch-seal' }` | write | 8: base-knowledge-edition-add, base-knowledge-upload, diagram-file, document-revision-upload, document-upload, session-document-upload, upload-batch-open, upload-batch-seal | - |
| 11 | `document-update` | Change one document: rename, move, tags, archive, read again, bin, restore, role, ask to allow | `{ id, act: 'rename'\|'move'\|'tags'\|'archive'(archived: bool)\|'reingest'(scope?: document\|failed\|project, cancel?)\|'bin'\|'delete-permanently'\|'restore'\|'role'(role\|null)\|'request-allow' }` | write | 16: document-archive, document-bin, document-delete, document-ingest-cancel, document-move, document-quarantine-allow-request, document-reingest, document-rename, document-restore, document-role-clear, document-role-declare, document-tags-update, document-unarchive, organization-failed-document-reingest, project-cleanup-confirm, project-reindex | destructiveWhen(act=delete-permanently, role:null, bin with cleanup); project-wide reingest and cleanup bin dispatch by input |
| 12 | `workspace-search` | Search what the person may read: by meaning, by name, by revision, by passage, across other projects; complete a filter or export the hits | `{ mode?: 'text'\|'name'\|'name-match'\|'revision-candidates'\|'similar-passage'\|'other-projects'\|'suggest'\|'export', ... }` | read | 8: cross-project-search, document-by-name-resolve, document-name-match, document-revision-candidates, passage-similar-search, workspace-search, workspace-search-export, workspace-search-suggest | - |
| 13 | `file-run-start` | Start a server-owned run over many files of one shelf: move, copy, bin, restore or empty a bin, sort a root | `{ kind: 'move'\|'copy'\|'bin'\|'bin-entries'\|'root-sort', shelf (root-sort only), body }` | write | 6: bin-entry-run-start, document-bin-run-start, document-copy-run-start, document-move-run-start, office-shelf-root-sort-start, project-root-sort-start | destructive per variant (bin, bin-entries) |
| 14 | `file-run-get` | Follow a file run by its runId, read what a shelf root holds, or until when deleted files stay restorable | `{ kind: 'move'\|'copy'\|'bin'\|'bin-entries'\|'root-sort'\|'shelf-root'\|'bin-terms', params.runId (runs), shelf (shelf-root only) }` | read | 8: bin-entry-run-get, document-bin-run-get, document-bin-terms-get, document-copy-run-get, document-move-run-get, office-shelf-root-sort-get, project-root-sort-get, root-sort-run-get | - |
| 15 | `file-run-change` | Answer a run's name conflicts, apply or cancel a root sort, undo a run | `{ act: 'resolve-move'\|'undo-move'\|'resolve-copy'\|'undo-copy'\|'undo-bin'\|'apply-root-sort'\|'cancel-root-sort'\|'undo-root-sort', params.runId }`: one value names the act and the run's kind, so the enum holds only pairs that exist | write | 8: document-bin-run-restore, document-copy-run-resolve, document-copy-run-undo, document-move-run-resolve, document-move-run-undo, root-sort-run-apply, root-sort-run-cancel, root-sort-run-undo | - |
| 16 | `folder-list` | List a shelf's folders, or its bin | `{ shelf: projectId\|'office_shelf', view?: 'folders'\|'bin' }` | read | 4: office-shelf-folder-bin-list, office-shelf-folder-list, project-folder-bin-list, project-folder-list | - |
| 17 | `folder-change` | Create, ensure, rename/move/describe, bin, restore or purge a folder on a shelf | `{ shelf: projectId\|'office_shelf', act: 'create'\|'ensure'\|'update'\|'bin'\|'restore'\|'purge', folderId?, ... }` | write | 12: office-shelf-folder-bin-purge, office-shelf-folder-create, office-shelf-folder-delete, office-shelf-folder-ensure, office-shelf-folder-restore, office-shelf-folder-update, project-folder-bin-purge, project-folder-create, project-folder-delete, project-folder-ensure, project-folder-restore, project-folder-update | destructive per variant (bin, purge) |
| 18 | `document-version-get` | Read a document's versions (Freigabe): list, one, its text, a diff | `{ id, view?: 'list'\|'one'\|'content'\|'diff', versionId? }`, default `one`, so an old call by this name still reads one version | read | 4: document-version-content-get, document-version-diff, document-version-state-get (was document-version-get), document-version-list | - |
| 19 | `document-version-change` | Start, edit, submit, withdraw, publish or discard a draft | `{ id, versionId?, act: 'fork'\|'restore'\|'edit'\|'submit'\|'withdraw'\|'publish'\|'discard' }` | write | 7: document-version-content-replace, document-version-discard, document-version-fork, document-version-publish, document-version-restore, document-version-submit, document-version-withdraw | agentWritesWhen(act in fork, edit, withdraw, discard) = direct, else proposal |
| 19b | `document-version-decide` | The reviewer's decision on a version under review | `{ id, versionId, act: 'approve'\|'reject'\|'request-changes' }` | write | 3: document-version-approve, document-version-reject, document-version-request-changes | proposal; split from row 19 to keep each tool under the tools-mode cap |
| 20 | `document-revision-get` | Read a sheet's revisions (Fassungen), the open revision question, what changed, a visual compare | `{ id, view?: 'list'\|'one'\|'question'\|'changes'\|'compare' }`, default `one`, as row 18 | read | 5: document-revision-compare, document-revision-state-get (was document-revision-get), document-revision-list, document-revision-question-get, revision-changes-get | - |
| 21 | `document-revision-change` | Link or unlink a revision, answer the revision question, align two revisions, note changes seen | `{ id, act: 'link'\|'answer'\|'align'\|'seen' }` | write | 4: document-revision-link-set, document-revision-question-answer, revision-change-align, revision-change-note | - |
| 22 | `issue-get` | Read issues (Anmerkungen): a document's or project's list, one with its thread, a recheck, a site-photo check, an answer's draft issue | `{ id, view?: 'list'\|'project-list'\|'one'\|'recheck'\|'site-photo-check'\|'answer-draft'\|'unread-anchors' }`, default `list`; one value per route | read | 7: annotation-get, annotation-list, annotation-recheck, answer-annotation-draft, inbox-unread-anchor-list, project-annotation-list, site-photo-check-get | - |
| 22b | `issue-file-get` | Read an issue's photo or model view, or export issues as a file | `{ id, view: 'photo'\|'viewpoint'\|'viewpoint-snapshot'\|'export'\|'project-export'\|'bcf' }` | read | 6: annotation-photo-get, annotation-viewpoint-get, annotation-viewpoint-snapshot-get, document-annotations-export, model-marks-bcf-export, project-annotations-export | feature per view (viewpoint, bcf); split from row 22 to keep each tool under the tools-mode cap |
| 23 | `issue-change` | Change, resolve, set aside, remind, hand back or delete an issue; check a site photo against them | `{ id, act: 'update'\|'delete'\|'set-aside'\|'set-aside-undo'\|'remind'\|'send-done'\|'site-photo-check'\|'site-photo-decide', ... }` | write | 8: annotation-delete, annotation-remind, annotation-send-done, annotation-set-aside, annotation-set-aside-undo, annotation-update, site-photo-check, site-photo-proposal-decide | destructiveWhen(act=delete); agentWritesWhen(update, delete)=direct |
| 23a | `annotation-create` | Place one issue on a document | the route's own input | write | stays its own operation: its input alone is 7.7k characters and it is the pinned `annotation_create` (the rule `project-profile-replace` follows in PR 4) | direct |
| 23b | `issue-import` | Set many issues at once: from a list, a BCF file, or a conversation's answer | `{ id, from: 'list'\|'bcf'\|'answer' }` | write | 3: annotation-batch-create, answer-annotation-create, model-marks-bcf-import | list direct; answer agent:false |
| 24 | `issue-comment-change` | Comment in an issue's thread, reword or take back your comment, add or remove a photo | `{ documentId, annotationId, act: 'add'\|'reword'\|'take-back'\|'photo-add'\|'photo-remove' }` | write | 5: annotation-photo-delete, annotation-photo-upload, annotation-reply-create, annotation-reply-delete, annotation-reply-update | destructiveWhen(take-back, photo-remove); photo-add agent:false |
| 25 | `review-get` | Read review work: the person's queue, a drawing's review round, meeting, minutes | `{ id, view: 'queue'\|'round'\|'meeting'\|'meeting-proposal'\|'minutes-draft'\|'minutes'\|'minutes-bcf' }` | read | 7: document-review-list, drawing-review-get, review-meeting-get, review-meeting-proposal-get, review-minutes-bcf, review-minutes-draft-get, review-minutes-get | feature per view (meeting, minutes) |
| 26 | `review-change` | Run a review: start or change a round, respond, run a meeting and keep minutes | `{ id, act: 'start'\|'change'\|'respond'\|'meeting-start'\|'meeting-change'\|'meeting-record'\|'minutes-save' }` | write | 7: drawing-review-change, drawing-review-respond, drawing-review-start, review-meeting-change, review-meeting-record, review-meeting-start, review-minutes-save | respond agent:false (the person's decision); feature per act |
| 26b | `bim-check-get` | Read the BIM check register, or export it as BCF | `{ id, view?: 'list'\|'export' }`, default `list` | read | 2: bim-check-list, bim-checks-export | domain bim; split from row 25 |
| 26c | `bim-check-change` | Confirm a building rule as met for a model revision, or withdraw that | `{ id, act: 'confirm'\|'withdraw' }` | write | 2: bim-check-confirm, bim-check-withdraw | destructiveWhen(withdraw); domain bim; split from row 26 |
| 27 | `drawing-change` | Work on the rooms of a PDF drawing: read and keep rooms, correct or revert a room | `{ id, act: 'rooms-read'\|'rooms-keep'\|'room-correct'\|'room-revert' }` | write | 4: document-room-correction-revert, document-room-update, document-rooms-keep, document-rooms-read | room-correct/room-revert agent:false; feature on all |
| 27b | `drawing-calibration-change` | Set or withdraw a drawing's scale calibration | `{ id, act: 'set'\|'withdraw' }` | write | 2: drawing-calibration-set, drawing-calibration-withdraw | offered to outside agents with requiresPersonConfirmation (owner, 2026-12-16; PR 5 keeps their rows withheld, PR 7 offers them); split from row 27 |
| 28 | `mail-get` | Read project mail: the address, held mail and its parts, filed threads, originals, mail imports | `{ projectId, view: 'address'\|'held'\|'held-one'\|'held-text'\|'held-part'\|'held-original'\|'threads'\|'thread'\|'thread-original'\|'imports'\|'import' }` | read | 11: inbound-mail-address-get, inbound-mail-get, inbound-mail-list, inbound-mail-original-get, inbound-mail-part-content-get, inbound-mail-text-get, mail-import-get, mail-import-list, mail-thread-entry-original-get, mail-thread-get, mail-thread-list | held-text/held-part agent:false (HELD_MAIL); originals offered as download links |
| 29 | `inbound-mail-change` | Decide held mail (file, dismiss, restore, report) and run the project's mail address | `{ projectId, act: 'file'\|'dismiss'\|'restore'\|'report'\|'address-create'\|'address-forwards'\|'address-rotate'\|'address-delete', ... }` | write | 8: inbound-mail-address-create, inbound-mail-address-delete, inbound-mail-address-forwards-set, inbound-mail-address-rotate, inbound-mail-dismiss, inbound-mail-file, inbound-mail-report, inbound-mail-restore | requiresPersonConfirmationWhen(act in file, dismiss, report); destructiveWhen(file, dismiss, report, address-rotate, address-delete) |
| 30 | `mail-thread-change` | Move a filed mail to another thread, stop following a thread, import an Outlook archive | `{ projectId, act: 'detach'\|'unfollow'\|'import-start'\|'import-part'\|'import-complete'\|'import-cancel' }` | write | 6: mail-import-cancel, mail-import-complete, mail-import-part-upload, mail-import-start, mail-thread-entry-detach, mail-thread-unfollow | destructiveWhen(detach, unfollow, import-cancel); unfollow and import-start/part/complete agent:false |
| 31 | `bim-model-query` | Ask a structured question of a BIM model | `(unchanged)` | read | 1: bim-model-query | pinned tool bim_model_query |
| 31b | `bim-model-get` | List a project's BIM models, read one, or its source file | `{ view?: 'list'\|'one'\|'source' }` | read | 3: bim-model-get, bim-model-list, bim-model-source-get | kept apart from document-list/-get (owner, 2026-12-16) |
| 32 | `conversation-get` | Read conversations: the list, one, its messages, what an answer read or changed, its files and drafts, votes | `{ id?, view?: 'list'\|'one'\|'messages'\|'answer-trail'\|'message-changes'\|'message-export'\|'message-usage'\|'awaiting'\|'files'\|'draft'\|'draft-bytes'\|'draft-pdf'\|'votes' }` (built: a draft's format is its own value, one route each; default one) | read | 13: answer-feedback-list, conversation-answer-trail-list, conversation-awaiting-get, conversation-draft-download, conversation-draft-get, conversation-draft-rendition-get, conversation-get, conversation-list, conversation-message-changes, conversation-message-export, conversation-message-list, conversation-message-usage, session-document-list | - |
| 33 | `conversation-change` | Start, open for a document, rename or reconfigure, mark read, name, release a waiting mention, delete conversations | `{ id?, act: 'create'\|'open-for-document'\|'update'\|'mark-read'\|'generate-title'\|'release-mention'\|'delete'\|'delete-all' }` | write | 8: conversation-create, conversation-delete, conversation-delete-all, conversation-read-mark, conversation-title-generate, conversation-update, document-thread-ensure, mention-request-release | destructiveWhen(delete, delete-all, release-mention) |
| 34 | `conversation-message-change` | Store or annotate a message, vote on an answer, file or delete a draft, remove an attached file | `{ id, act: 'add'\|'update'\|'vote'\|'vote-retract'\|'draft-file'\|'draft-delete'\|'attachment-remove' }` | write | 7: answer-feedback-retract, answer-feedback-submit, conversation-draft-delete, conversation-draft-file, conversation-message-add, conversation-message-update, session-document-delete | destructiveWhen(draft-delete, attachment-remove); draft-file pinned tool, agent direct |
| 35 | `agent-ask` | Ask the agent a question (or stop it working on one) | `{ act?: 'ask'\|'cancel', question \| id }` | write | 2: agent-ask-cancel, agent-ask-create | external only (ASK, recursion lock) |
| 36 | `agent-ask-get` | Read an ask to the agent and its answer once there | `(unchanged)` | read | 1: agent-ask-get | external only |
| 37 | `feedback-get` | Read product feedback reports (own or the office's) and a report's thread with the product team | `{ view: 'mine'\|'office'\|'thread', reportId? }` | read | 3: feedback-office-report-list, feedback-report-list, feedback-thread-get | - |
| 38 | `feedback-change` | Send product feedback, or answer the product team on it | `{ act: 'report'\|'reply', reportId? }` | write | 2: feedback-report-submit, feedback-thread-reply | - |
| 39 | `proposal-get` | Read open proposed changes, or one | `{ id?, view?: 'list'\|'one' }` | read | 2: proposal-get, proposal-list | MCP App card is drawn from it: keep the name |
| 40 | `proposal-change` | File a proposal (agent), apply or dismiss it, undo a change the agent made (person) | `{ act: 'create'\|'apply'\|'dismiss'\|'undo-change', id? }` | write | 4: agent-change-undo, proposal-apply, proposal-create, proposal-dismiss | personDecidesWhen(act in apply, dismiss, undo-change); create offered to outside agents (owner, 2026-12-16) & agent direct; apply/dismiss/undo agent:false; app tools proposal-card-* run {act} |
| 41 | `people-list` | Who: a project's members, a resource's shares and assignees and their candidates, mention candidates, folder access, the organization, roles, reviewers, review guests | `{ of: 'project-members'\|'folder-access'\|'shares'\|'share-candidates'\|'assignees'\|'assignee-candidates'\|'mention-candidates'\|'organization'\|'roles'\|'reviewers'\|'review-guests', ... }` | read | 11: assignment-candidate-list, assignment-list, conversation-mention-candidate-list, document-version-reviewer-list, organization-member-list, organization-role-list, project-folder-access-get, project-member-list, review-guest-link-list, sharing-candidate-list, sharing-get | - |
| 42 | `assignment-change` | Assign a person to a conversation, document or issue, or release them | `{ resourceType, resourceId, act: 'add'\|'remove' }` | write | 2: assignment-add, assignment-remove | destructiveWhen(remove) |
| 43 | `inbox-get` | Read the person's inbox, or its badge count | `{ view?: 'list'\|'summary' }` | read | 2: inbox-list, inbox-summary-get | - |
| 44 | `inbox-change` | Archive, restore, mark read or unread inbox items, one or all | `{ act: 'archive'\|'restore'\|'archive-all'\|'restore-all'\|'mark-read'\|'mark-unread', ids? }` | write | 6: inbox-archive-all, inbox-item-archive, inbox-item-mark-read, inbox-item-mark-unread, inbox-item-restore, inbox-restore-all | all withheld ui-state today; offer, the person asks for it |
| 45 | `memory-get` | List memory notes of a project, the person or the organization | `{ scope: 'project'\|'personal'\|'organization', projectId? }` | read | 3: organization-memory-list, personal-memory-list, project-memory-list | - |
| 46 | `memory-change` | Keep a note at any scope; edit, delete or rename topics of the project's and the organization's memory; extract a closing project's experience | `{ act: 'create'\|'project-create'\|'project-update'\|'project-delete'\|'project-topic-rename'\|'organization-create'\|'organization-update'\|'organization-delete'\|'extract-experience' }` (built: one `act`, its scope in the value; 16 routes under one discriminator exceed the 13 of VARIANTS_PER_OPERATION_CEILING, so the person's own notes are 46b) | write | 9: memory-note-create, organization-memory-create, organization-memory-delete, organization-memory-update, project-experience-extract, project-memory-create, project-memory-delete, project-memory-topic-rename, project-memory-update | destructiveWhen(project-delete, organization-delete); create agent direct; project-create/organization-create external:false (the agent's memory_note) |
| 46b | `personal-memory-change` | Edit, forget, delete or clear the person's own notes and topics | `{ act: 'create'\|'update'\|'delete'\|'forget'\|'topic-rename'\|'topic-delete'\|'clear' }` | write | 7: personal-memory-clear, personal-memory-create, personal-memory-delete, personal-memory-forget, personal-memory-topic-delete, personal-memory-topic-rename, personal-memory-update | destructiveWhen(delete, forget, clear, topic-delete); forget agent direct; create external:false |
| 47 | `task-get` | Read a project's tasks and task runs | `{ projectId, view?: 'list'\|'one'\|'runs'\|'run', taskId?, runId? }` | read | 4: project-task-run-list, task-get, task-list, task-run-get | - |
| 48 | `task-change` | Delegate, create, change, delete or run a task; stop, feed, hurry or review a run | `{ projectId, act: 'delegate'\|'create'\|'update'\|'delete'\|'run'\|'run-cancel'\|'run-add-document'\|'run-write-now'\|'run-review' }` | write | 9: task-create, task-delegate, task-delete, task-run-cancel, task-run-document-add, task-run-review, task-run-start, task-run-write-now, task-update | destructiveWhen(delete, run-cancel); delegate agent direct + feature; create agent:false (TASK_CREATE) |
| 49 | `skill-get` | Find and read skills: in reach, invocable now, by task, one, the categories; critique a draft | `{ view?: 'list'\|'invocable'\|'search'\|'one'\|'categories'\|'review' }` | read | 6: skill-category-list, skill-get, skill-invocable-list, skill-list, skill-review, skill-search | search/one agent:false (SKILL_READ, the agent reads skills with read_file) |
| 50 | `skill-change` | Write, change or delete a skill or a category; switch a platform skill on or off for the office | `{ act: 'create'\|'update'\|'delete'\|'category-create'\|'category-update'\|'category-delete'\|'curated-enable' }` | write | 7: skill-category-create, skill-category-delete, skill-category-update, skill-create, skill-curated-set-enabled, skill-delete, skill-update | destructiveWhen(delete, category-delete) |
| 51 | `knowledge-search` | Search the building-law corpus and the office's knowledge, or look a law up at its official source | `{ source?: 'corpus'\|'law', query, ... }` | read | 2: knowledge-search, law-lookup | backend variants; native:knowledge_search / native:law_lookup |
| 52 | `knowledge-get` | Read about the knowledge: corpus contents and a corpus PDF, coverage, the norm register, which edition applied, citation style and formatting, a site or an address | `{ view: 'corpus'\|'corpus-document'\|'coverage'\|'norm-register'\|'edition-as-of'\|'citation-style'\|'citation-format'\|'site'\|'address' }` | read | 9: address-search, base-knowledge-edition-as-of, citation-format, citation-style-get, coverage-get, knowledge-base-get, knowledge-document-get, norm-list, site-resolve | - |
| 53 | `base-knowledge-get` | Read the office's base knowledge: entries, one, folders, norms waiting in project or office folders | `{ view?: 'list'\|'one'\|'folders'\|'project-norms'\|'folder-norms' }` | read | 5: base-knowledge-folder-list, base-knowledge-get, base-knowledge-list, office-shelf-folder-norms-list, project-norm-list | - |
| 54 | `base-knowledge-change` | Propose, confirm, change, license, check, unlist, remove or report base-knowledge entries; make a folder | `{ act: 'propose'\|'confirm'\|'update'\|'licence'\|'check'\|'unlist'\|'remove'\|'bulk'\|'report'\|'folder-create', entryId? }` | write | 10: base-knowledge-bulk, base-knowledge-check-record, base-knowledge-confirm, base-knowledge-folder-create, base-knowledge-licence-set, base-knowledge-propose, base-knowledge-remove, base-knowledge-report, base-knowledge-unlist, base-knowledge-update | personDecidesWhen(act in confirm, licence, report); destructiveWhen(remove, bulk); confirm/licence agent:false |
| 55 | `norm-sort` | Sort norms into the base knowledge: recognise them, settle the proposals, place a project's norms, decide an office folder's | `{ act: 'recognize'\|'settle'\|'place-project'\|'decide-folder' }` | write | 4: base-knowledge-recognize, base-knowledge-settle, office-shelf-folder-norms-decide, project-norm-place | personDecidesWhen(act=settle); destructiveWhen(settle); settle/decide-folder agent:false |
| 56 | `organization-get` | Read the office: countries, storage, download log, learned conventions, legal holds, usage and budgets | `{ view: 'countries'\|'storage'\|'download-log'\|'conventions'\|'holds'\|'usage'\|'usage-notice'\|'budgets' }` | read | 8: hold-list, office-conventions-list, organization-budget-get, organization-countries-get, organization-download-log-list, organization-storage-get, organization-usage-get, organization-usage-notice-get | - |
| 57 | `organization-settings-get` | Read how the agent is set up for the office: settings, standing instructions, models, upload screening and retention policies | `{ view: 'settings'\|'instructions'\|'model-config'(versions?)\|'models'\|'upload-screening'(projectId?)\|'confidential-release'\|'deleted-folder-content'\|'widget-token' }` | read | 10: organization-confidential-release-get, organization-deleted-folder-content-get, organization-instructions-get, organization-model-config-get, organization-model-config-version-list, organization-model-search, organization-settings-get, organization-upload-screening-get, project-upload-screening-get, widget-token-get | - |
| 58 | `organization-change` | Change the office's non-sensitive setup: confirm conventions, place a legal hold, budgets, settings, instructions, models | `{ act: 'conventions-decide'\|'hold-place'\|'budget-set'\|'budget-remove'\|'settings'\|'instructions'\|'model-config'\|'model-config-activate' }` | write | 8: hold-create, office-conventions-decide, organization-budget-remove, organization-budget-set, organization-instructions-set, organization-model-config-set, organization-model-config-version-activate, organization-settings-update | destructiveWhen(budget-remove) |
| 59 | `design-system-get` | Read design systems: the list, one, which a project gets; check, preview or import one without saving | `{ view?: 'list'\|'one'\|'resolved'\|'check'\|'preview'\|'import' }` | read | 6: design-system-check, design-system-get, design-system-import, design-system-list, design-system-preview, design-system-resolve | - |
| 60 | `design-system-change` | Create, change or delete a design system or its files; give a project one | `{ act: 'create'\|'update'\|'delete'\|'file-put'\|'file-delete'\|'use-for-project' }` | write | 6: design-system-create, design-system-delete, design-system-file-delete, design-system-file-put, design-system-update, project-design-system-set | destructiveWhen(delete, file-delete) |
| 61 | `preference-get` | Read the person's own settings: preferences, push, saved searches, release notes | `{ view: 'user'\|'push'\|'push-devices'\|'saved-searches'\|'release-notes'\|'release-notice'\|'release-unseen' }` | read | 7: push-device-list, push-preference-get, release-note-list, release-summary-notice-get, release-summary-unseen-get, saved-search-list, user-preference-get | - |
| 62 | `preference-change` | Change the person's own settings, push devices, saved searches, the weekly summary notice | `{ act: 'user'\|'push'\|'push-device-remove'\|'saved-search-create'\|'saved-search-update'\|'saved-search-delete'\|'release-notice'\|'release-seen' }` | write | 8: push-device-remove, push-preference-update, release-summary-notice-set, release-summary-seen-mark, saved-search-create, saved-search-delete, saved-search-update, user-preference-update | destructiveWhen(push-device-remove, saved-search-delete) |
| 63 | `access-change` | Widen or narrow who may do what: project members, shares, visibility, folder access, custom roles, review guests | `{ act: 'member-add'\|'member-remove'\|'grant'\|'grant-change'\|'revoke'\|'visibility'\|'folder-access'\|'role-create'\|'role-update'\|'role-delete'\|'guest-invite'\|'guest-revoke', ... }` | write, sensitive | 12: organization-role-create, organization-role-delete, organization-role-update, project-folder-access-set, project-member-add, project-member-remove, review-guest-invite, review-guest-link-revoke, sharing-grant-add, sharing-grant-revoke, sharing-grant-update, sharing-visibility-set | sensitivity:'access' on the whole op (every act is access); agent:false; feature on guest-invite |
| 64 | `control-change` | Turn a security or compliance control down or back: legal hold, held uploads, thread following, retention, screening, ZDR, web search | `{ act: 'hold-release'\|'quarantine-allow'\|'quarantine-decide'\|'thread-follow'\|'zdr'\|'upload-screening'(projectId?)\|'confidential-release'\|'deleted-folder-content'\|'download-log-retention'\|'web-search' }` | write, sensitive | 11: document-quarantine-allow, hold-release, mail-thread-follow, organization-confidential-release-set, organization-deleted-folder-content-set, organization-download-log-retention-set, organization-upload-screening-set, organization-web-search-set, organization-zdr-set, project-upload-screening-set, quarantine-decide | sensitivity:'control' on the whole op; agent:false |
| 65 | `organization-secret-change` | The office's secrets: list, add, check or revoke LLM provider keys, choose whose key runs, get an audit-log portal link | `{ act: 'list'\|'create'\|'verify'\|'revoke'\|'provider-mode'\|'audit-portal-link' }` | write, sensitive | 6: organization-audit-portal-link-create, organization-llm-credential-create, organization-llm-credential-list, organization-llm-credential-revoke, organization-llm-credential-verify, organization-llm-provider-mode-set | sensitivity:'secret' on the whole op (its one read, list, already counts as sensitive); key write-only; agent:false |

## Risks

1. **Search quality.** `search-operations` ranks over name, summary and
   description. A merged operation is ranked with its variants' route names in
   its name and their summaries in its summary, so a request that found an old
   route finds the operation that now holds it, and typing an old name finds it
   too. A merged description names each act in the domain's words ("bin",
   "rename", "restore", "Freigabe"), the German words a person types are in
   `operation-search-vocabulary.json`, and `search-ranking.spec.ts` holds the
   requests that must find it. Each slice runs the golden run on dev before
   and after.
2. **Hot names move.** `agent-ask-create`, `document-download`,
   `document-move`, `conversation-message-list` become variants. The old names
   keep running (above), and telemetry carries `operation` and `variant`, so
   history stays comparable.
3. **The in-product agent's named and native tools map per variant.** Pinned
   tools (`annotation_create`, `conversation_draft_file`, `cross_project_*`,
   `bim_model_query`) and native ones (`knowledge_search`, `read_file`, the
   measures) keep their names; `pinned_tools.json` gains the fixed input. A
   backend operation becomes a variant kind next to a route variant (PR 3).
4. **Code, prompts and skills that name old operations** keep working until the
   last slice moves them: the Python agent's callers, UI labels, the door guide
   and prompts, the platform prompt in Langfuse, and skills stored in the
   database, which are scanned before any route name stops answering at the door.
5. **Sensitive acts stay in three operations** (`access-change`,
   `control-change`, `organization-secret-change`), one sensitivity class each,
   so the opt-in entitlements still map one to one.
6. **A withheld variant's name could show.** Closed in PR 2: the refusal for
   an unknown value, the outline's enum and the tools-mode schema (cached per
   set of shown values) list only the variants `visibleVariants` grants the
   caller, and a withheld value is refused word for word as one that does not
   exist.

## Slicing

| PR | Content | Old ops |
|---|---|---|
| 1 | The variant mechanism, ADR-0223, the ceiling spec, `folder-list` and `folder-change` | 16 |
| 2 | `file-run-start`, `file-run-get`, `file-run-change` | 22 |
| 3 | Documents: `document-list/-get/-read/-upload/-update`, `workspace-search`; backend variant kind | 59 |
| 4 | Projects and intake: `project-*`, `project-intake-change` | 37 |
| 5 | Review: versions, revisions, `issue-*`, `review-*`, `bim-check-*`, `drawing-*`; pinned `annotation_create` stays its own operation (16 merged operations and 1 route) | 77 |
| 6 | Conversations, feedback, ask, proposals, people, assignment, inbox, memory, tasks, skills, `bim-model-get`, `bim-model-query`; pinned `conversation_draft_file`, MCP App buttons. Built: 110 routes as 20 operations (`memory-change` split in two, `inbox-change` off the door while all its acts are withheld, `bim-model-query` unchanged); ceiling 278 → 198 | 112 |
| 7 | Mail, knowledge, base knowledge, organization, design systems, preferences; offer the withheld ones. Built: 106 routes as 15 operations (`base-knowledge-decide` split from `base-knowledge-change` for the person's own statements, `confirm`, `licence` and `report`, so each stays under the tools-mode size cap; `organization-settings-get` off the door while all its views are withheld; `knowledge-search` and `law-lookup` wait for the backend variant kind of PR 3); exposure unchanged, the withheld ones still withheld; ceiling 198 → 140 | 108 |
| 8 | The sensitive trio | 29 |
| 9 | Move the Python callers, UI labels, door prompts, platform prompt and docs to the new names; scan stored skills; golden run | — |

Each slice lowers `AGENT_OPERATION_CEILING` to its new count and regenerates the
fixtures with `task generate`.
