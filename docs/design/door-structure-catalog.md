# Every answer of the door, operation by operation

**Status:** proposal, 2026-12-17. Nothing here is built. The grammar and the reasons are in [`door-structure.md`](door-structure.md).

The left column is an operation of today with its variants, the second the call that replaces it. Shapes: **table** (rows under one
header), **record** (one thing as lines), **passages** (quoted text under its document), **text** (one thing's own content), **tree**,
**receipt** (what a write did), **file** (a link that lives ten minutes), **picture**. "On request" is what `full`, `columns`, `as` or
a further part of the ref brings. Every table starts with `ref` unless the row is not a thing; the column is not repeated below.

Three rules hold for all rows, so they are not repeated either. A record and a table leave out empty fields. Ids of our own stores,
hashes, scores and upload times come only with `full`. A receipt ends with its undo or with "This cannot be undone."

## Projects

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `cross-project-search` | `cross-project-search` | passages | project, document, quoted text, why that project is comparable | more texts |
| `project-list`: projects | `list` projects | table | name, address, status when not all alike, created | phase, class, people, documents |
| `project-list`: same-address | `list` projects, `where` address | table | name, address, status | |
| `project-list`: other-projects | `list` projects, `where` readable false | table | name, who to ask | |
| `project-get`: row, overview | `open` project | record | name, status, address, facts with their source, counts of documents, issues and tasks, what is missing | the rest with `full` |
| `project-get`: profile | `open` project `#facts` | table | fact, value, from | evidence quotes |
| `project-get`: record | `open` project `#record` | record | parties, dates, contract facts | sources |
| `project-get`: intake, intake-definition, intake-needs | `open` project `#intake` | record | state, open questions, suggestions with their source | the form's definition |
| `project-get`: base | `open` project `#law` | table | edition, where it binds, since when, through which law | superseded editions |
| `project-get`: findings | `open` project `#findings` | table | what contradicts what, the two values, the two sources | settled ones |
| `project-get`: document-roles | `open` project `#roles` | table | role, document, set by | empty roles |
| `project-get`: brief | `open` project `#brief` | text | the brief | |
| `project-check`: classification | `project-check` class | record | result, the rule, the facts used, the facts missing | every step |
| `project-check`: consistency, cleanup | `project-check` consistency, cleanup | table | finding, places | |
| `project-create` | `project-create` | receipt | ref, name, page link | |
| `project-update`: name, status, start-month, site, profile-patch, summary, person-add, person-change, base-confirm, restore | `project-change`, one field each | receipt | each field, old to new; for the site also which law now applies | |
| `project-update`: person-erase, delete | `delete` with the person's or the project's ref | receipt | what goes with it, in counts | |
| `project-profile-replace` | `project-change` with `facts` and `version` | receipt | facts set, changed, removed | |
| `project-intake-change`: start, decide, complete, reading-record, reading-withdraw | `project-intake-change` | receipt | what was decided, what is still open | |
| `project-intake-change`: building | `project-intake-change` adds, `delete` removes | receipt | building and its facts in counts | |

## Documents

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `workspace-search` | `search` | table | name, project, where it matched, the matching words | kinds, status, dates |
| `document-find`: name, name-match, similar-passage | `search`, `in` a place | table | name, folder, added | score |
| `document-find`: revision-candidates, suggest | `list` documents, `where` like a ref | table | name, why it may be the same plan | |
| `document-find`: export | `list` documents, then `open` `as` xlsx | file | link | |
| `document-list`: documents | `list` documents | table | name, type, folder, added, one line about it | plan number, revision, storey, status, size, people |
| `document-list`: summary | head line of `list` documents | table | count by type | |
| `document-list`: sheets | `list` sheets | table | number, title, storey, scale, document | stamp fields |
| `document-list`: uploads, upload-batch | `list` uploads | table | file, state, reason when it failed | batch |
| `document-list`: quarantine, deletions | `list` bin | table | name, why, until when | |
| `document-get`: row, status | `open` document | record, then its text | name, type, project, folder, revision, read or not and why not, pages | all fields |
| `document-get`: download, preview, file, quarantine, run-file | `open` document `as` file or preview | file | link, type, size | |
| `document-read`: text | `open` document, `#p13` or `#5.1.5` | passages | page, chapter, quoted text | |
| `document-read`: visual | `document-look` | picture | picture and what is on it | |
| `document-read`: model, rooms | `list` rooms, `in` the document | table | number, name, storey, area | all values |
| `document-read`: rooms-export | `list` rooms, then `open` `as` xlsx | file | link | |
| `document-read`: calibrations, measure | `drawing-measure` | record | value, unit, from which scale | every point |
| `document-look` | `document-look` | picture | picture, page, quoted text on it | boxes |
| `document-reingest`: reingest, cancel, reindex-project, reingest-failed | `document-change` `reread` | receipt | how many are being read again, what was refused | |
| `document-update`: rename, tags, archive, unarchive, restore, role, role-clear, request-allow, cleanup | `document-change` | receipt | each field, old to new | |
| `document-update`: move | `files-move` | receipt | old and new folder | |
| `document-update`: bin, delete-permanently | `delete` | receipt | binned until when, or gone | |
| `document-upload`: file, conversation, revision, draft, diagram, base-knowledge, edition, link | `document-upload`, `as` | receipt | ref, name, being read; for a revision, what it replaces | |
| `document-upload-batch`: open, seal | `document-upload` with several files | receipt | taken, refused with reason | |
| `files-browse`: tree, list, glob | `files-browse` | tree | names, document dates, replaced revisions, counts | what each folder is about |
| `files-browse`: grep, read | `files-browse` grep, `open` | passages | place and quoted line | lines around it |
| `files-browse`: revisions | `list` revisions | table | revision, date, what replaces what, how we know | |
| `document-revision-get`: list, one, question | `list` revisions, `open` revision | table, record | revision, date, state, open question | |
| `document-revision-get`: changes, compare | `revision-compare` | table | place, before, after | pictures side by side |
| `document-revision-change`: link, answer, align, seen | `revision-change` | receipt | which document now follows which | |
| `document-version-get`: list, one, content, diff | `list` versions, `open` version, `revision-compare` | table, text | number, state, by, when | |
| `document-version-change`: fork, restore, edit, submit, withdraw, publish, discard | `version-change` | receipt | old and new state, who is asked now | |
| `document-version-decide`: approve, reject, request-changes | `version-decide` | receipt | the decision, who hears of it | |
| `drawing-measure` | `drawing-measure` | record | value, unit, scale used and who set it | points |
| `drawing-change`: rooms-keep, room-correct, room-revert | `drawing-change` | receipt | room, old to new | |
| `drawing-change`: rooms-read (a read today filed under a write) | `list` rooms | table | number, name, storey, area | |
| `drawing-calibration-change`: set, withdraw | `drawing-change` | receipt | scale, page | |
| `dxf-measure` | `dxf-measure` | record or table | value, unit, layer | entities |

## Folders

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `folder-list`: folders, bin | `files-browse`, `list` bin | tree, table | name, documents in it | who can open it |
| `folder-change`: create, ensure, update, restore | `folder-change` | receipt | paths created, paths that existed, with refs | |
| `folder-change`: bin, purge | `delete` | receipt | folders and documents in counts | |
| `file-run-start`: move, copy, root-sort | `files-move` | receipt with counts | done, refused with why, still running | each item |
| `file-run-start`: bin, bin-entries | `delete` | receipt with counts | the same | |
| `file-run-change`: undo-move, undo-copy, undo-bin, undo-root-sort | `undo` | receipt | what is back where | |
| `file-run-change`: resolve-move, resolve-copy, apply-root-sort, cancel-root-sort | `files-move` with the change's ref | receipt with counts | what was settled | |
| `file-run-get`: move, copy, bin, bin-entries, root-sort, shelf-root, bin-terms | `open` change | receipt with counts | the same as when it ran | |

## Mail

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `mail-get`: address | `open` project `#mail` | record | address, last mail, held, who forwards | |
| `mail-get`: held, held-one | `list` mail `where` held, `open` mail | table, text | from, subject, date, why held; the mail is quoted | |
| `mail-get`: threads, thread | `list` mail, `open` mail | table, text | subject, people, last mail, files | headers |
| `mail-get`: imports, import | `list` mail `where` imports | table | file, state, mails read | |
| `inbound-mail-change`: file, dismiss, restore, address-create, address-forwards, address-rotate | `mail-change` | receipt | where the mail went; for an address, old and new | |
| `inbound-mail-change`: address-delete | `delete` | receipt | mails no longer arrive there | |
| `mail-thread-change`: detach, unfollow, import-start, import-part, import-complete, import-cancel | `mail-change` | receipt | thread or import and its state | |

## Review

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `annotation-create` | `annotation-create` | receipt | ref, kind, place, words | |
| `issue-get`: list, project-list | `list` issues | table | words, kind, place, assigned, due, by | status when all are open, replies |
| `issue-get`: one, recheck, site-photo-check, answer-draft | `open` issue | record | words, place, state, replies, photos, what a check found | history |
| `issue-file-get`: photo, viewpoint, viewpoint-snapshot | `open` issue `as` preview | picture | picture | |
| `issue-file-get`: export, project-export, bcf | `open` issue or project `as` pdf or bcf | file | link | |
| `issue-change`: update, set-aside, remind, send-done, site-photo-check, site-photo-decide | `issue-change` | receipt | each field, old to new; who was told | |
| `issue-change`: set-aside-undo | `undo` | receipt | | |
| `issue-change`: delete | `delete` | receipt | | |
| `issue-comment-change`: add, reword, photo-add | `issue-change` `comment`, `photo` | receipt | the comment, quoted | |
| `issue-comment-change`: take-back, photo-remove | `delete` | receipt | | |
| `issue-import`: list, bcf, answer | `issue-import` | receipt with counts | made, refused with why | each row |
| `review-get`: queue | `list` reviews | table | document, version, by whom, since | |
| `review-get`: round, meeting, meeting-proposal, minutes-draft, minutes | `open` review or meeting | record, text | people, documents, decisions, open issues | |
| `review-get`: minutes-bcf | `open` meeting `as` bcf | file | link | |
| `review-change`: start, change, meeting-start, meeting-change, meeting-record, minutes-save | `review-change` | receipt | round or meeting and its state; who was told | |

## Conversations

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `agent-ask` | `agent-ask` | text | the answer, its sources with refs, or the ref to wait on | |
| `agent-ask-get` | `open` conversation | text | the same | |
| `conversation-get`: list, awaiting | `list` conversations | table | title, project, who can read it, last active | people |
| `conversation-get`: one, messages | `open` conversation, `#m12` | text | who, when, quoted words | |
| `conversation-get`: answer-trail | `open` conversation `#m12/sources` | table | source, page, where used | every search |
| `conversation-get`: message-changes, votes | `open` message with `full` | record | changes, votes | |
| `conversation-get`: files, draft | `list` files, `open` file | table, text | name, made by, size | |
| `conversation-get`: draft-bytes, draft-pdf, message-export | `open` `as` file, pdf or docx | file | link | |
| `conversation-change`: create, open-for-document, update, release-mention | `conversation-change` | receipt | title, who can read it | |
| `conversation-change`: delete, delete-all | `delete` | receipt with counts | | |
| `conversation-message-change`: add, update, vote, draft-file | `message-change` | receipt | the words, quoted; who was mentioned | |
| `conversation-message-change`: vote-retract | `undo` | receipt | | |
| `conversation-message-change`: draft-delete, attachment-remove | `delete` | receipt | | |
| `feedback-get`: mine, office, thread | `list` feedback, `open` feedback | table, text | words, state, last reply | |
| `feedback-change`: report, reply | `feedback-change` | receipt | the words, quoted | |

## Collaboration

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `inbox-get`: list, summary | `list` inbox | table | what happened, about which thing, project, unread, when | who did it, words |
| `people-list`: project-members, folder-access, shares, share-candidates, assignees, assignee-candidates, mention-candidates, organization, roles, reviewers, review-guests | `list` people, `in` a thing, `where` can | table | name, role, may do what | mail address, since |
| `assignment-change`: add, remove | `document-change` `assigned` | receipt | who was, who is; who was told | |
| `memory-get`: project, personal, organization | `list` memory | table | words, topic, kind, confirmed or not, when | from which conversation |
| `memory-change`: create, project-update, project-topic-rename, organization-update, extract-experience | `memory-change` | receipt | words, quoted; old words when changed | |
| `memory-change`: project-delete, organization-delete | `delete` | receipt | | |
| `personal-memory-change`: update, topic-rename | `memory-change` | receipt | old to new | |
| `personal-memory-change`: delete, forget, topic-delete, clear | `delete` | receipt with counts | | |
| `proposal-get`: list | `list` proposals | table | what, on which thing, by, since | |
| `proposal-get`: one | `proposal-get` (a tool of its own: hosts link the card to it) | record | what would change, old to new | |
| `proposal-change`: create | `proposal-change` | receipt | "Waits for the person", ref | |

## Tasks

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `task-get`: list, runs | `list` tasks, `list` runs | table | title, state, assigned, due; for runs also what came out | |
| `task-get`: one, run | `open` task, `open` run | record | goal, state, steps left, documents, result | every step |
| `task-change`: delegate, create, update, run, run-cancel, run-add-document, run-write-now, run-review | `task-change` | receipt | state, old to new; who works on it now | |
| `task-change`: delete | `delete` | receipt | | |

## Skills

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `skill-get`: list, invocable, search | `list` skills | table | name, by, for what in one line | category, changed |
| `skill-get`: one | `open` skill | text | the skill itself | its files |
| `skill-get`: categories | `list` skills, columns category | table | category | |
| `skill-change`: create, update, category-create, category-update | `skill-change` | receipt | name, version | |
| `skill-change`: delete, category-delete | `delete` | receipt | | |

## Knowledge

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `knowledge-search` | `knowledge-search` | passages | by document: edition, where it binds; six texts, the rest as places | up to 50 texts |
| `passage-read` | `open` document `#p13` or `#5.1.5` | passages | page in reading order, quoted | pages around it |
| `law-lookup` | `law-lookup` | passages | law, paragraph, which text it is, as of when | other editions |
| `knowledge-get`: corpus | `list` base-knowledge | table | document, edition, area, state | |
| `knowledge-get`: corpus-document | `open` document | record | edition, where it binds, pages | |
| `knowledge-get`: coverage | `list` coverage | table | area, what is held, what is missing | |
| `knowledge-get`: norm-register, edition-as-of | `list` norms, `where` as-of | table | norm, edition, binding since, through which law | |
| `knowledge-get`: citation-style | `open` office `#citation-style` | text | the rule and one example | |
| `knowledge-get`: site | `search` an address | record | land, law that applies | |
| `base-knowledge-get`: list, one | `list` base-knowledge, `open` | table, record | title, licence, state | |
| `base-knowledge-get`: folders, project-norms, folder-norms | `list` norms, `in` a place | table | norm, edition, where it is filed | |
| `base-knowledge-change`: propose, update, check, bulk, folder-create | `base-knowledge-change` | receipt with counts | entry, old to new | |
| `base-knowledge-change`: unlist, remove | `delete` | receipt | | |
| `base-knowledge-decide`: confirm, licence, report | `base-knowledge-decide` | receipt | the decision | |
| `norm-sort`: recognize, settle, place-project, decide-folder | `norm-sort` | receipt with counts | what was recognised, what waits for a person | |

## BIM

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `bim-model-get`: list, one | `list` models, `open` model | table, record | name, schema, elements; storeys with their height | totals by type |
| `bim-model-get`: source | `open` model `as` file | file | link | |
| `bim-model-query` (overview, health, types, properties, elements, element, schedule, takeoff, aggregate, profile, compliance, compliance-diff, compare) | `bim-query` | table | the asked values, units in the head, what could not be counted and why | `element` refs, every property |
| `bim-check-get`: list, export | `list` checks, `open` `as` bcf | table, file | rule, result, elements | |
| `bim-check-change`: confirm, withdraw | `bim-check-change` | receipt | check, old to new state | |
| `ifc-measure` | `ifc-measure` | record or table | value, unit, between which elements | points |

## Organization

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `organization-get`: countries | `list` countries | table | country, what is held | |
| `organization-get`: storage | `list` storage | table | where, documents, MB | |
| `organization-get`: download-log | `list` downloads | table | file, who, when | |
| `organization-get`: conventions | `open` office `#conventions` | table | rule, value, decided by | |
| `organization-get`: holds | `list` holds | table | what, why, since | |
| `organization-change`: conventions-decide, hold-place | `organization-change` | receipt | old to new | |
| `design-system-get`: list | `list` design-systems | table | name, belongs to, changed | |
| `design-system-get`: resolved, one | `open` design-system | record | colours, fonts, files | values in full |
| `design-system-get`: check, preview, import | `open` design-system `#check`, `as` preview | table, picture | finding, place | |
| `design-system-change`: create, update, file-put, use-for-project | `design-system-change` | receipt | old to new | |
| `design-system-change`: file-delete, delete | `delete` | receipt | | |
| `preference-get`: saved-searches | `list` saved-searches | table | name, words, place | |
| `preference-get`: release-notes | `open` release-notes `#2026-W50` | text | one week, ten lines | every entry |
| `preference-change`: saved-search-create, saved-search-update | `preference-change` | receipt | old to new | |
| `preference-change`: saved-search-delete | `delete` | receipt | | |

## Tools beside the catalog

| Today | Tomorrow | Shape | Shown by default | On request |
|---|---|---|---|---|
| `script-run` | `script-run` (reads), `script-change` (also writes) | text or table | what the script returned, reads by count, what failed | printed lines |
| `report-missing-operation` | `report` | receipt | the report's ref | |
| `search-operations`, `describe-operation`, `call-operation` | gone | | | |
| none | `undo`, `delete`, `list` changes | receipt, table | see [`door-structure.md`](door-structure.md#receipts-and-undo) | |
