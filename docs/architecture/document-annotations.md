# Anmerkungen: marks on a document, the Prüfansicht, and the agent on it

An **Anmerkung** is a mark on one page of one Fassung: a point, or a drawn box (a
*Bereich*). It carries what it says, a running number, optionally a person
responsible and a date, and a thread of answers. The term is defined in
[`CONTEXT.md`](../../CONTEXT.md) under „Anmerkung“. This page covers the moving
parts.

## The data, and the rules the database holds

Migration `apps/workspace/migrations/0138_document_annotations.sql` creates two
tables, both under `secure_table` RLS.

| Table | Holds | RLS predicate |
|---|---|---|
| `document_annotations` | the mark: page, shape, normalized box, kind, body, basis, author kind, status, assignee, due date, Fassung, number | org, and the document's org |
| `document_annotation_replies` | the thread | org, and the annotation's org |

The coordinates are normalized to the page, 0 to 1 with the origin at the top
left. This is the same frame as `PageRegion` in the PDF viewer, so a mark stays
put at any zoom and on any screen.

The domain rules are CHECK constraints, not service code. A tired contributor
cannot route around them:

- Only the agent proposes.
- A mark by the agent is `open` only with a person behind it: `accepted_by` is set,
  by the person who took it over, or by the person who asked the agent for it.
- A closed mark (`resolved`, `dismissed`) says who closed it and when.
- A box stays on its page.

`scripts/rls-test-db.sh` refuses each CHECK against a real PostgreSQL, then
applies the down migration and re-applies the up migration.

Migration `0139_piloti_wakes.sql` adds what wakes the agent (below, „Events wake
the agent“):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotation_replies.addresses_agent` | the reply addresses the agent: the composer's @agent chip, never read from the text | default false |
| `document_annotations.delegated_by`, `delegated_at` | The agent is the delegate, working the mark for this person | both or neither (`…_delegation_complete`); only on an open mark (`…_delegated_while_open`) |
| `agent_wakes` | one row per event that met a wake rule: its id is the job id and the turn id (uuid5 of the event); trigger, event, the person who acted, and what it came to: `queued`, then `started` and its final word, `answered`, `stopped` or `failed` (a turn that ran), or `suppressed` and `refused` (no turn ran) | a reason exactly for `suppressed`, `refused` and `failed`; `settled_at` exactly when it left `queued`; `ended_at` exactly when it reached its final word (migration `0141_wake_ends.sql`); RLS on the org and the mark's org |

Migration `0150_annotation_mentions.sql` adds whom a text mentions (below,
„Mentioning a colleague“):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotations.mentions`, `document_annotation_replies.mentions` | whom the mark's text or the reply mentions, as the server kept them: the chat's mention shape, `[{targetId, display}]` | an array of at most ten (`MAX_MENTIONS_PER_MESSAGE`; `…_mentions_bounded`); default `[]` |

Migration `0151_annotation_carry_and_due.sql` adds what a mark carried on to
another document keeps, and an index over the rows the daily Frist reminder ranges over (below,
„A mark goes on with a new Fassung“ and „The daily Frist reminder“):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotations.carried_from_id` | the mark of the replaced document this one was carried on from; `ON DELETE SET NULL` | never the mark itself (`…_carried_from_other`); unique where set (`uniq_document_annotations_carried_from`): one source is carried once, whatever raced |
| `idx_document_annotations_due` | open marks with a Zuständige and a date, by the date (partial) | |

Migration `0152_annotation_reply_edits.sql` adds when a reply was reworded
(below, „A reply its author takes back or rewords“):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotation_replies.edited_at` | when its author last changed its text, by the database's clock (`now()` in the edit's UPDATE); null for one never changed | never before `created_at` (`…_edited_after_created`) |

Migration `0286_annotation_findings.sql` makes a mark a **finding** of a
check (below, "Findings"):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotations.finding` | what the check found here: `deviation`, `undecidable`, `met`, `not_read`; null for an ordinary annotation | a known state (`…_finding_known`); on a point or a region, never a measurement (`…_finding_on_a_place`); `not_read` only on a region (`…_not_read_is_an_area`) |
| `document_annotations.finding_group_id` | the same finding on several documents: one uuid per finding, minted for a finding that names none | set exactly on a finding (`…_finding_grouped`); `idx_document_annotations_finding_group` (partial) for "also in" |

Migration `0292_finding_set_aside.sql` lets a person set a finding aside with
a reason, so a later check does not raise it again (below, "Set aside, not
raised again" under Findings):

| Where | Holds | CHECK |
|---|---|---|
| `document_annotations.set_aside_reason`, `set_aside_note` | why a person set the finding aside (`intended`, `agreed_with_client`, `not_relevant`) and an optional line; who and when are `closed_by`, `closed_at` | a known reason (`…_set_aside_reason_known`); only on a dismissed finding (`…_set_aside_closes_a_finding`); a note of 1 to 200 characters only with a reason (`…_set_aside_note_with_reason`); `idx_document_annotations_set_aside` (partial) for the later check |
| `document_annotations.finding_subject` | what the finding is about (a room number, a door type), part of the match key | 1 to 120 characters, only on a finding (`…_subject_on_a_finding`) |

Migration `0142_piloti_changes.sql` adds the change record: every change the agent
applied to a mark or a thread, with the turn that made it. The chat card reads
it, and undo runs from it (below, „In the chat“). Each change is also one
`piloti.change.applied`, and each undo one `piloti.change.undone`, in the
organization's WorkOS audit log, where an admin reads what the agent did and for
whom ([the trail](../deployment/workos-provisioning.md#5-audit-logs-native-workos-product)).

Numbers are allocated under an advisory lock per document, so two people
setting a mark at the same moment never share a number. Status moves are
compare-and-swap on the expected status (`updateDocumentAnnotation`): a
conflicting move returns 409, and the canvas re-reads.

Every read ANDs `documentVisibleTo(reader)`, and the repository functions are
registered in `apps/workspace/bff/documents/document-visibility.spec.ts`. A held upload's
marks are as invisible as the upload.

**What a listing says about them.** Every listing row (`toListedDocuments`,
`apps/workspace/bff/documents/shelf-listing.ts`, so a project's Dateien, the Archiv and the
by-name reads alike) carries `marks: { open, proposed, forYou }`: how many of
the document's marks are open, how many are the agent's proposals nobody decided
on (both live, `isLive`, on every Fassung, and counted apart: „offen“ means the
office's own open marks wherever it is said, as Offene Punkte, the Protokoll
and the Postfach say it), and how many of the open ones have the reader as
Zuständige (`isForReader`, `apps/workspace/bff/annotations/types.ts`: the review's „Für Sie“
filter is the same predicate, so its Offen count is this number), or `null`
when none is live. `tallyLiveMarks`
(`apps/workspace/bff/annotations/repository.ts`) counts a whole page in ONE grouped query,
bounded by the page's ids, that joins `documents` behind the listing's own
`documentVisibleTo(reader)`. A proposal that names the reader is not theirs
yet: only the person who takes it over makes it so. The count comes with the
listing and is as fresh as its last read; it is not live, with one exception:
the document open in the preview. Once the pane's review has read the marks,
and whenever the reader's work there changes them, the pane hands its tally
to the row (`onMarksChanged` in `PreviewHandlers`,
`hooks/use-preview-channel.ts`, which Dateien answers with `patchFile(id, {
marks })`, and the preview host patches the open file too): the review's
`counts`, with `forYou` the review's own „Für Sie“ count (`tabCounts`), and
`null` when nothing is live, as the server sends it. Only a tally the row
does not already hold is sent, so a reader who resolves all five marks and
closes the review sees no „5 offen“ left behind. The review's `load` reads
`loading`, never `ready`, until the list of the document it is now for has
answered (`listedFor` in `use-annotation-list.ts`): a pane reused for
another document otherwise counted the last one's marks under the new id for
one render. Dateien draws it as
`OpenMarksChip` (`features/documents/components/open-marks-chip.tsx`), the
kit's `Chip`, beside the name in the list and on a card's footer, on its own
line under the size and the date (never in their place). It says it in words,
„4 offen · 2 für Sie · 12 Vorschläge“ (`openMarksShortLabel`, each part only
when it has any), not as bare numbers; the kit's `Tooltip` and the button's
name carry the whole sentence, „4 offene Anmerkungen, 2 für Sie und 12
Vorschläge von {productName}“ (`openMarksLabel`, the name adding „in „Grundriss
EG““). The review says the same in its header and the rail's count
(„2 offen · 12 Vorschläge“), its Offen tab counts the open marks and adds the
proposals it lists under them („Offen 2 · 12 Vorschläge“, `tabCounts`), and the
approve confirm names both (below). On a phone, where the list opens from a
button in the review's header, the button shows the open count and its name
says the whole sentence („Anmerkungen: 2 offene Anmerkungen und 12 Vorschläge
von {productName}“, `review.listOpen` over `openMarksLabel`). A press opens the review: the page's own URL
with `doc` and `review=1` (`reviewHrefAt(…, { withDocument: true })`), which
the shelf's `?doc=` sync and the pane already answer.

## The service and its API

`apps/workspace/bff/annotations/`:

| File | Owns |
|---|---|
| `types.ts` | the zod contract: requests, the view, the agent's internal request |
| `repository.ts` | SQL |
| `service.ts` | who may do what, and the state machine (`transition()`) |
| `client.ts` | the typed client the UI uses |
| `project-types.ts`, `project-marks.ts`, `project-repository.ts`, `project-export.ts` | a project's Offene Punkte: the query and the view, the service, the SQL, and the Protokoll (below) |

Routes:

| Route | Methods |
|---|---|
| `/api/documents/[id]/annotations` | GET, POST |
| `/[annotationId]` | GET (one mark as the caller sees it: what a room hint names), PATCH, DELETE |
| `/[annotationId]/replies` | POST |
| `/[annotationId]/replies/[replyId]` | PATCH (its author rewords it: `{body, mentions?}`, answers `{annotation}`), DELETE (its author takes it back, 204) |
| `/photos` | POST: a photo for the message the caller is writing, multipart `file` and optional `thumbnail`, answers `{photo}` (below, „A photo on an annotation or a reply“) |
| `/photos/[photoId]` | GET (`?size=thumbnail` for the small copy), DELETE (one's own photo) |
| `/api/documents/[id]/thread` | POST: the caller's own thread about the document (below) |
| `/api/projects/[id]/annotations` | GET: a project's Offene Punkte, the live marks of all its documents (below, „Offene Punkte“) |
| `/api/projects/[id]/annotations/export` | GET: their Protokoll |

A mark's create (POST), a PATCH that carries a `body`, and a reply take
`mentions`: whom the person picked in the composer's „@“ picker, as
`[{targetId, display}]` (a user id, or `agent:piloti`). A PATCH sends them only
with a `body` (400 otherwise). Every view carries the `mentions` the server
kept, on the mark and on each reply. See „Mentioning a colleague“ below.

A mark's create and a reply also take `photoIds`: photos the writer uploaded
to `/photos` and has not sent yet. Every view carries `photos`, on the mark and
on each reply, each `{id, addedBy, addedAt}`, and only when it has any.

A mark's create takes `versionId`, the Fassung on screen: the mark is stored on
it (422 `not-this-document` when it belongs to another document), and when a
newer Fassung of the same document is current, an open mark is carried on to it
at once, as `carryToCurrent` does (`carryWhenSuperseded` in
`annotation-carry.ts`). Without it, the mark goes on the current Fassung. The
create's `kind` is optional and stays `defect` (ADR-0218: the kind is no longer
asked or shown); `hint` and `question` rows keep theirs.

A mark's number is one higher than the larger of the document's highest live
Anmerkung number and its floor in `annotation_number_floors` (migration
`apps/workspace/migrations/0318_annotation_number_floors.sql`), which the
narrowing backfill writes before any row is removed, so a number named in old
minutes is never given again, and which every Fassung link and every carry
raises on the newer document to the older one's highest number (`highestAnmerkungNumber`,
`apps/workspace/bff/db/schema/document-annotations.ts`). A `change` row the
comparison writes until the contract is numbered apart, from 1,000,001
(`CHANGE_NUMBERS_FROM`, `numbersAfter` in
`apps/workspace/bff/annotations/anmerkung-numbers.ts`): it takes none of the sheet's Anmerkung numbers, and
neither the live maximum nor a floor counts it. The document's limit
(`MAX_ANNOTATIONS_PER_DOCUMENT`) counts Anmerkungen and change rows each on its
own, and the document's rows (`listDocumentAnnotations`) come back up to both
caps, the change rows after the Anmerkungen. A PATCH gives a `change` row no
kind, holder or Frist (422, `reason: 'change'`), so no reminder names its
number. A list or count of Anmerkungen ANDs `anmerkungRows()` (SQL, beside
`highestAnmerkungNumber`) or `isAnmerkung` (`types.ts`): no measurement, no
`change` row. The agent's `annotation_list` leaves `change` rows out of its list
and its open count too (`packages/agent/src/agent/tools/canvas/marks.py`), and
`annotation-list` says what such a row is.

A PATCH with `carryToCurrent: true` (and nothing but `expectedStatus` beside
it, 400 otherwise) carries an open mark to the document's current Fassung
(below, „A mark goes on with a new Fassung“): a closed or proposed mark is 422
`not-open`, a measurement 422 `measurement`, a `change` row 422 `change` (it
belongs to the change list, so neither the carry nor the Vergleichen recheck
takes one), a mark the agent works on another document's behalf 422 `delegated`,
and a colleague's move first, or a second carry, 409. A PATCH of `kind` on a
`change` row is 422 `change` as well. It answers the mark as it
now stands, which for a mark of a replaced document is the linked mark on the
replacing one (its `documentId` says which). Every view carries `carriedFrom`
and `carriedTo`: the other end of a carry, `{annotationId, documentId, number,
documentName}`, or null, named only to a reader who may open that document
(`linkedDocuments`, through `getAccessibleDocument`).

A PATCH with `undoCarry: true` (alone, like `carryToCurrent`) takes back the
move a new Fassung made on arrival (below, „On arrival“): in place the mark
returns to its Fassung and place; across, the linked mark is set `dismissed`,
closed by the person who pressed it, and the original opened again. Undo never
deletes: the dismissed copy keeps its thread, its photos and its link back
(`carry_undone`, so it no longer counts as the original's one carry, which may
be carried again). A mark no arrival moved is 422 `not-carried`, and a
colleague's move first 409. Every view carries `carryPlace` (`placed`,
`unchecked`, `sheet_gone`, or null) and `canUndoCarry`, true on every open mark
an arrival moved.

The list answers `pilotiWakes`, whether the organization lets events wake
the agent, and `canMention`, whether people can be mentioned here. A reply answers `{annotation, replyId, wake}` and a PATCH that
delegates `{annotation, wake}`, where `wake` is `none` (no rule met), `off`
(the switch is off), `queued` (the server wakes the agent) or `suppressed` (a cap
held it).

The UI and the agent are equal clients of one service (ADR-0055).

**An answer as an Anmerkung** („Als Anmerkung“, `bff/annotations/answer-annotation.ts`).
`answer-annotation-draft` reads one answer for a reader of its conversation and
a reader of the document, and answers what would be set: the answer's point
(its first paragraph of prose, at most 600 characters, ending at a sentence),
then its sources, and the first place the answer names on that document (its
letter A, from the answer's look card), or else the place its question framed
there, or none. Places are read by `apps/workspace/shared/cards/answer-places.ts`, the parser
the plan draws from too: never one on an image the answer looked at, and only
one read on the current Fassung. Every place and every count the agent lands
carries the Fassung its look read (`revision_id`); only an older card without
one falls back to the Fassung current when the answer was given, current from
when it was published, not from when its draft was uploaded (`currentFrom` of
`/revisions`). A place question's answer often names no
place, since the selected place needs no mark; the agent then keeps the frame
on the look card as an `answer` place without a letter (`place_answer_places`).
The sources name only the document itself, building law and the web: an
Anmerkung is read by everyone in the office who may open the document, and another of the
office's documents the answer cited may be one some of them cannot open. A
cited source is the document itself by its stored id (`stored_document_id`),
which an answer the agent persisted keeps too (`encodeBackendSources`,
`bff/conversations/agent-answer-metadata.ts`); an answer stored before has it
only as its `doc:id:<uuid>` document id, which the reader takes it from
(`citationFromWire`). The text holds at most 2,000 characters: the line takes
each whole label, in order, that still fits after the point, passing over one
too long for the room left, and never cuts one. The point keeps a citation mark („[2]“) only while its source is named in
that line; the mark of a source left out, or of one that did not fit, is
dropped with it (`answerBody`). Two passages cited on the same page of one
document are one label that keeps both marks (`locusNumbers`), and the
document's numbers (`citationNumbers`) hold both. The
draft also says `canSet` (the person may write the document) and `alreadySet`
(the Anmerkung the answer already is there). `answer-annotation-create` sets it
through `createAnnotation`, as the person, with the text and place the person
edited or the draft's, kind `defect` unless the person picks another, and
keeps the answer on the row (`answer_message_id`, migration 0321). It refuses,
with the reason in `details.reason`: `no_place` and `no_text` (422) when
neither the request nor the answer has one, `version_changed` (409) when the
answer's places were all read on another Fassung and the request sends no
place of its own (a place sent for the current Fassung is set), when the
`versionId` sent is no longer current, or when another Fassung became current
between the read and the insert (`insertDocumentAnnotations` reads it
under the document's lock and `requireStillCurrent` refuses, so nothing
carries the new Anmerkung afterwards), and `already_set` (409, with
`annotationId` and `number`) for a second set of one answer on one document,
which a unique index refuses whatever raced it.

**What PostHog counts.** Because every client passes the service, the product
events about marks are sent there and nowhere else: `annotation_created`
(who set it, person or the agent, its kind, open or proposed, and `from: answer`
for an answer set as one), `annotation_closed` (resolved or dismissed, by whom,
whose mark, from which status) and `annotation_carried` (in place, across, or on
arrival with its place and the comparison's verdict) and `annotation_carry_undone`.
Kinds and statuses only, never a
word of a mark or a name ([`posthog-events.md`](../observability/posthog-events.md)).

**Who may do what.** Every right is a permission on the document, asked through
the shelf's rule (`getAccessibleDocument` for the session, and for other people
`mayOpenDocument` / `mayWriteDocument` in `apps/workspace/bff/documents/may-open.ts`), never a
role name:

| Who | May |
|---|---|
| whoever may open the document (`project:view` and read in its folder; on the Bürobibliothek every member; on a file uploaded into a chat, whoever may see that chat) | read the marks and their threads, export the Protokoll, be @mentioned and be told |
| whoever may write it (`project:documents:write` or `project:edit`, and write in its folder; on the Bürobibliothek `org:office_shelf:manage`; on a file uploaded into a chat, a collaborator of that chat, whose viewers read its marks) | set a mark, answer in a thread, take over, dismiss, resolve or reopen, assign, set or clear a date, delegate to the agent, carry an open mark to the current Fassung (to a replacing document only with the right to write that one too); **be made Zuständige** (`isAssignable`), because the Zuständige answers and closes the mark |
| the author (`createdBy`, a person's own mark) | reword it („Bearbeiten“ in the card's menu; the server lets any writer change a `body`, the card offers it to the author) and delete it (`mayDeleteMark`), while nothing but its author and the agent stands on it (below) |
| the author of a reply (a person's own, `created_by`), who may still write the document | reword it and delete it, while the mark is live and the agent has not taken the reply up (below); never a colleague's reply, never the agent's (a note the agent posted for them goes by the chat card's undo) |

**What a delete would take with it.** Deleting a mark takes its thread along,
turns every inbox row anchored on it inert, leaves a hole in the numbering a
Protokoll cites, and for a carried mark cuts the link that carries the point
on. So even its author deletes a mark only while nobody but the author and
the agent has written in its thread, and while it neither went on to another
document nor came from one (`deleteRefusalOf`, `apps/workspace/bff/annotations/annotation-access.ts`;
the rule undo always kept, below, now kept for every delete). Otherwise
`DELETE` is `409` with `details.reason` `mark-discussed` or `mark-carried`.
The view says it before anyone tries: `canDelete` is false and
`deleteRefused` names why (`discussed`, `carried`) on the author's own mark,
and the card's menu shows „Löschen“ withheld with that reason under it,
with „Stattdessen erledigen“ above it while the mark is open. A resolved mark
stays in the Protokoll's record (`scope=all`); an open one is resolved.

The Zuständige picker reads who may write
(`GET /api/assignments/document/{id}/candidates?access=write`,
`listAssignmentCandidates` with `access: 'write'`), offers the reader
themselves („Mir zuweisen“), and the service checks the pick again on every
write (422 `assignee-cannot-answer`; by name for the agent, `resolveAssignee`). A
mention asks less: whoever may open the document. A held upload (ADR-0086)
narrows both rows to its uploader and the people who may review its
quarantine, as `findDocumentForSession` does for a session.

## Findings

A finding (see [`CONTEXT.md`](../../CONTEXT.md))
is an annotation with a state (`finding`) and a group (`findingGroupId`);
everything else is the mark's, so a check's results land in the review, the
project's open points, the protocol and the carry with no path of their own.
Why there is no table of its own and no copy of anything:

- **The evidence is the `basis`** every mark has (up to 300 characters, lines
  apart by a line break): the measured value with its tolerance, the printed
  figure, the row of a door list, the clause. A measured reading stays on a
  measurement mark (`reading`), which is never a finding.
- **The group is a value**, `finding_group_id`, with no attributes of its own
  and so no table. "Also in" is read, never stored: `listFindingSiblings`
  (`repository.ts`) reads the group's other marks by id, number and page, skips
  one a carry replaced, and `linkedDocuments` (`annotation-views.ts`) names
  each to a reader who may open its document (`getAccessibleDocument`), as for
  a carry's other end. The view's `alsoIn` is `[{annotationId, documentId,
  documentName, number, page}]`.
- **Which check found it** is not a column here: the comparison slice keeps
  that relation itself.

The app sets and changes a finding through the same routes as any annotation:
POST and PATCH take `finding` and `findingGroupId`
(to join the group of a mark on another document; `finding: null` makes it an
ordinary annotation again, 422 `finding-not-here` for a state its place cannot
carry), `annotation-list` and `annotation-get` answer `finding`,
`findingGroupId` and `alsoIn`. The agent's `annotation-create` and `annotation-batch-create` take `finding` and a
short `link` label (the agent's only): the BFF turns the label into the group
(`findingLinkGroupId`, `mark-values.ts`: uuid5 of the organization, the
conversation and the label), so one label in one conversation links its marks
across the documents of separate calls. The agent's findings are proposals like
every mark it finds (accept, dismiss). What an agent may change on a mark is
`agentUpdateAnnotationRequestSchema` (status, assignee, date, kind, wording),
always with a `note`; a finding's state, its group and a carry stay the person's. The states, the wire fields and the
review's filter predicate live in `finding.ts`.

**How it reads without colour.** Each state has its own stroke on the page and
its own glyph beside the pin (`finding-look.tsx`): deviation a double line
(not-equal), undecidable a dotted one (question mark), met a thin one (tick),
not read a hatched region (an eye struck through). A proposed finding keeps its
stroke; the dashed pin says it is a proposal. The list row says the state in
words beside the glyph, the evidence under the text and "also in"; the thread
card names the state and links each other mark (`revision-lines.tsx`). The
review's filter by finding (`finding-filter-bar.tsx`, shown when the document
has any) defaults to all but met, on the list and on the page alike
(`showsUnderFindingFilter`), and says how many it hides. The protocol (one
document's and the project's open points') names the state in each heading,
the `basis` as evidence and the other marks as "also in".

### Set aside, not raised again

An architect re-checks every index, so an intended deviation that came back
each time would teach them to stop reading the checks. A finding set aside with
a reason is not raised again by a later mark.

**The operations.** `POST /api/documents/[id]/annotations/[annotationId]/set-aside`
`{reason, note?}` (`annotation-set-aside`) and `DELETE` on the same path
(`annotation-set-aside-undo`), in `apps/workspace/bff/annotations/set-aside.ts`.
A proposal or an open finding not delegated to the agent can be set aside
(`not-a-finding` 422, `not-live` 409); the undo takes a proposal nobody took
over back to `proposed`, anything else to `open` (`not-set-aside` 409). Both are
compare-and-swap on the status read. A PATCH still dismisses only a proposal
(`dismissesByUpdate` in `lifecycles.ts`). The in-product agent's call is a
proposal the person accepts (ADR-0105), an outside agent runs it as the person;
`set-aside/route.spec.ts` proves the same refusal and the same result for both.
No control in the review sets a finding aside yet: its one control was on the
plan check's page, which went with plan checks (the `setFindingAside` gap in
`bff/surface-parity/parity.config.ts`).

**The match key** (`apps/workspace/bff/annotations/set-aside-match.ts`, tested
in `set-aside-match.spec.ts`). A finding about to be raised is the same as a
set-aside one when all three hold:

| Part | Same when |
|---|---|
| kind | the same finding state (`deviation`, `undecidable`, `met`, `not_read`) |
| subject | `subjectKey` equal: case, separators and leading zeros of a number do not count (`Raum 1.04` = `raum 1-4`, never `1.40`); neither names one counts as equal |
| place | the same page, and two regions overlap by half the smaller, or the centres lie within 2 % of the page, or a point lies in the region grown by 2 % |

A set-aside finding on an earlier revision (the document's `supersedes` and
history from the revision links, each read again through
`getAccessibleDocument`) is first placed on the newer sheet by the alignment
the recheck uses (`placeOnNewer` in `carry-place.ts`, the backend's
`revision-recheck`). One the alignment cannot place is not matched: it is
raised rather than lost silently.

**Where it applies.** `holdBackSetAside` runs before every finding is
inserted: `annotation-batch-create` (a count's "Mark as findings"), the agent's
and `annotation-create`, the agent's included (a recheck of the next index), which refuses a single held-back finding with 409
`set-aside-earlier` and the set-aside one in `details.notRaised`. The batch answers `notRaised`: number, page, text, reason, note, who and
when; the agent's tool result says it in one line. After marking, the count
says the same in one quiet line, "2 findings dismissed earlier were not raised
again", and "Show" lists them with their reasons
(`ui/features/documents/components/review/measure/not-raised-earlier.tsx`).

## The Prüfansicht

`features/documents/components/review/` holds the canvas. `document-review.tsx`
is the document opened full screen:

- marks drawn on the PDF pages (`review-page-layer/page-marks.tsx`);
- the open thread beside its mark (`thread-card.tsx`), on the side a whole card fits in pixels, else under the mark (`placeCard`); on a phone in a sheet from the bottom edge. On the sheet a card keeps inside the free stage, the canvas less the toolbars and chips at its foot (`review-stage.ts`): beside its mark it moves up as it grows, under its mark it gets shorter, and past the stage's height its thread scrolls inside it, never the reply field. A new line at the end of the thread (a reply, the agent at work, its answer) is scrolled into view for a reader at the end or one who just sent into it (`use-follow-end.ts`; a jump under reduced motion);
- the list (`review-panel.tsx`), where the agent's proposals lead the open marks as a group you can walk through („Durchgehen": the card says „1/3", J or „Weiter" goes on, and taking one over or dismissing it moves to the next);
- the tools, leading the viewer's own pill at the foot; on a touch screen a row of their own above it, each with its name. The first review a browser opens spells every tool out with its key (`TOOLS_INTRO_KEY`), folded after the first mark or by its ×. A tool in hand says what it does next at the top of the canvas.

Everything drawn on the page is in `--paper-ink`, never `--foreground`: the
page stays white in dark mode, and the theme's ink there is paper-white.

**A drawing has no modes.** When the drawing tape is available for the file
(`tape.available`), `useSheetScreen` (`review/sheet/use-sheet-screen.tsx`) takes
over the select tool, and nothing has to be chosen first:

- a click in a room opens its card: name (the engine's `name` from a legend, else
  the stamp), area, perimeter, „Auf dem Blatt behalten“ (`document-rooms-keep`)
  and „Zu diesem Raum fragen“ (an ask on the room's box); a printed area only is
  shown as printed, and a room whose walls do not close says so. Where the
  reading had to assume something the drawing does not settle (a cabin
  counted in, a pier left out, a wide opening read as the room's edge, the
  measurement's `judgements`), the card and the Room measurement both list it
  under "Assumed", each with the area had it gone the other way
  (`measure/room-judgements.tsx`);
- a click on a symbol (three short strokes close together in the snap targets,
  `symbolAt`) counts it with `document-measure` `count`, two corners round it:
  the card says „Tür · 6 auf diesem Blatt“, every place is marked, the `unsure`
  ones dashed in the warning colour with „Mitzählen“ / „Nicht das“. Under the
  number „Auf diesem Blatt“ lists what the page names, each kind with its places
  on the whole page (the count's `kinds`), the one counted pressed; a press
  counts that kind with `what`. „Etwas anderes zählen“ (or Zählen in the header's ⋯)
  reads the page once in the background, a `count` with no points and no `what`,
  while the person may already type; the hook keeps the kinds per document,
  version and page (`kindsOf`, `readKinds` in `use-sheet-tape.ts`), and every
  count's `kinds` refresh them. „Nur in einem
  Bereich“ lets the person draw a frame and counts again with its two corners
  and the point on the symbol; „Ganzes Blatt“ goes back. „Zählung behalten“
  keeps it as a note on the example;
- a drag measures a distance; a drag on from its end makes a line with bends, one
  that ends on the start an area (`traceDrag`), measured by the engine as the
  draft card shows it;
- the chrome is the mockup's (v1) and nothing more. The header reads ✕, the
  title, the revision menu, the changes chip, then Invite (behind its flag), the
  panel toggle and ⋯ (`document-review/sheet-more-menu.tsx`): „{productName}
  prüfen lassen“ until it was asked, Zählen, Räume (their labels on the sheet),
  Vergleichen mit (an older Fassung in the sliding compare), the export and
  the link. The pill at the
  foot reads Annotate · Measure | Ask {productName} | the pages | the scale ·
  the zoom | the key (`controls="compact"` on the viewer: no thumbnail rail, no
  search, no rotate; `ScaleControl chip` in the warning colour while the scale
  is only estimated). On a phone-wide stage the
  tools get a row of their own and the zoom steps drop out (pinch zooms). No
  strip, hint or dock says what a click does: the sheet answers the click.

Every one of these is an operation the agent runs too; the screen adds none of
its own. `/dev/sheet-review` shows it on the annotations sheet with doors,
rooms and `?scan=1` for a scan.

Keys:

| Key | Does |
|---|---|
| V / C / R / P (or A) | select, point, box, ask the agent about a box; C, R and P from the keyboard bring the crosshair (below); A is P outside measuring, where A measures a room |
| J / K | step through the marks the list shows that the sheet draws, proposals first: this Fassung's and the ghosts of an earlier one (below), not a closed mark of an earlier Fassung |
| E | the item's next step (`nextStepOf`, `lib/review-balls.ts`): take a proposal over, note a change, mark your fix done, send what you finished to who raised it, confirm what came back to you, else resolve; a decision waits with „Rückgängig“ (below) |
| ⌫ / Entf | dismiss a proposal, with the same toast; any other item you may delete asks first |
| / | cursor chat |
| Esc | backs out one layer at a time (the dialog's own Escape: an open menu or sheet takes its own first) |

**A right-click is the menu of what is under it and of the tool in hand.**
One pure rule picks its lines, `entriesAt(state, target, facts)` in
`features/documents/lib/file-view-menu.ts`, from the file view's state (the
tool and its wait, the open layers), what was pressed (the paper, a pin, a
frame, the desk around the pages, a selected passage) and what the host
offers; `review-page-layer/sheet-menu.tsx` and `sheet-menu-lines.tsx` draw it,
under a heading that names the place („Seite 1 · Zimmer 1“, „Anmerkung 4“,
„Messen“). With nothing in hand, on the paper: annotate here, measure from
here, ask („Fragen“), then what the sheet has read at that spot: the room with
its area and „Add to measurements“ once its rooms are found, „Count all
alike“ on a symbol (the same count a click starts, `spotAt` in
`use-sheet-screen.tsx`), and „Copy link to this spot“:
`?review=1&spot=<page>:<x>:<y>` opens the review scrolled there. On a pin:
open, the next step with E's name, assignee, due date, who outside the office
sees it, delegate to the agent, delete. With „Messen“ in hand the menu offers
measure from here and „Raum messen“ at the spot, „Maßstab prüfen“ and
„Messen beenden“; with points set „Fertig“, „Fläche schließen“ (greyed until
three points), take back the last point and discard; with a value standing
„Als Anmerkung“; with „Anmerkung“ in hand annotate here or cancel; with a
draft open, discard it. The line Escape would take carries „Esc“ (`back` of
the machine), so the menu and the key never disagree. The review keeps its
letters beside the lines it binds (C, M, A, ↵, E, Del: `REVIEW_MENU_KEYS` in
`document-review.tsx`); the file view binds none of them, so it shows only
Esc, ↵ and ⌫. In the file view the menu ends with „Datei ›“ (`FileSubmenu`,
`document-actions/file-submenu.tsx`), the file's own entries one step down, so a mark's
„Löschen“ never stands beside the file's. They are the same list as the head's
⋯ (`useFileMenu`, `document-view/use-file-menu.ts`);
the desk around the pages offers „Einpassen“ and that list
(`document-view/desk-menu.tsx`), and a selected passage of a text offers its
heading, „Kopieren“, „Anmerkung“, „Fragen“ and that list
(`document-view/passage-menu.tsx`). The host the file view hands its pages is
`useSheetMenuHost` (`document-view/use-sheet-menu-host.ts`). Pins that
would cover each other on screen (closer than `STACK_PX`) stand as one „3×“
that lists them (`lib/pin-stacks.ts`); zooming in parts them, and the open pin
never stacks. A pin's number of three digits widens it.

**A key's decision waits a moment.** One key is easy to hit by mistake, so E
and ⌫ do not write at once: the card and the list show the move, the toast
(„Anmerkung 4 verworfen · Rückgängig“, `review.decided.*`) offers the way
back, and the PATCH goes when the toast's five seconds are up
(`DECISION_UNDO_MS`), the page is hidden or the review goes, with the status
the mark had (`expectedStatus`). The review's toasts are its own
(`review-toaster.tsx`, `LayerToaster` in `components/ui/sonner.tsx`): mounted
inside the review's dialog, centred at the foot of the canvas above the
viewer's pill, where the cursor chat stops too. The app's toaster, top right
and outside the modal dialog, covered „Anmerkungen exportieren“, „{productName} prüfen
lassen“ and the list's filter, and its „Rückgängig“ could not be clicked. A
toast raised after the review closed goes to the app's. „Rückgängig“ lets go of it before anything
was sent, so an undone slip leaves no inbox row, no audit event and no
`piloti-decision` score; there is no inverse write, because taking a proposal
over or dismissing it has none. The deferral is the inbox archive's own
(`useUndoableArchive`); `review.decide` and `review.undoDecision` in
`use-document-review.ts` hold the decision. A click on the card's own button
is deliberate and writes at once; a change to a mark whose decision is still
held (a click, a reply's status) lets the decision go and starts from where
the mark really stands. Once its PATCH has gone out, a decision is no longer
held: the card shows it until the answer comes, and a change or „Rückgängig“
meanwhile goes to the server as it is (a status moved under it is the usual
conflict notice). A decision is sent to the document it was taken on, and its
answer is dropped if the pane has moved to another document.

**Without a mouse.** A mark tool taken up from the keyboard (its key, or its
button with Enter) puts a crosshair at the middle of the reader's view on the
page there (`KeyboardAim` in `review-page-layer.tsx`, `role="application"`
with a label that says the keys). The arrows move it a hundredth of the page,
with Shift a twentieth; Enter sets a point, or for a box holds the first
corner, the arrows draw the box out and Enter sets it. What it sets goes the
way a click goes: the draft card, or the question to the agent. A held Enter is
one press. Escape is the review's own Escape and puts the tool down. The hint
at the top reads „Klicken oder ↵ · Pfeiltasten · Esc"; while the crosshair is
out it is hidden from a screen reader, which hears the crosshair's label instead.

**The focus.** A card a key opened (J, K, Enter on a pin or a row) takes the
focus itself, not its first control, so the Enter after J does not land on
„Erledigen"; whatever had the focus gets it back when the card closes (its ×,
Escape), as it does when the crosshair or the cursor chat goes
(`focus-return.ts`). A card opened by a click leaves the focus where it was.
A composer that took a control's place, rewording a mark or a reply, gives
the focus back to the ⋯ it was opened from when it is saved or let go
(`useFocusBackOnClose`), never to the page.
A card is a `dialog` named by its header („Mangel #4"); a pin says its state
in words („Vorschlag", „erledigt"), who else has it open, and that it opens a
dialog (`aria-haspopup`; `aria-expanded` in the review, not in the file
preview, where a pin opens the review). A row, in the list or in Offene
Punkte, draws its pin for the eye only and starts with the same words
(`pinLabel`, `mark-row.tsx`): „Anmerkung 4: Mangel · Vorschlag“. The list's filter and a draft's
kinds are buttons that say which is on (`aria-pressed`), each reached by Tab.
Every control of the viewer's pill keeps its 28px target; a pill longer than
its stage scrolls, and under about 1000px of stage the tools spelled out with
their names fold to their glyphs, still named for a screen reader and with the
glyphs' tooltip (name and key).

**What a screen reader hears.** What the others do reaches it through one
polite live region of its own, there from the moment the review opens
(`review-announcer.tsx`), beside the review's few status lines (offline,
the agent's review in the header, the tool hint): what the others did to the marks,
gathered for three seconds and said as one line („{productName} hat 3 Vorschläge
gesetzt. Anna Berger: neue Anmerkung 7"), and „{productName} hat geantwortet" when a
question this reader asked is answered. Never a pointer or who came and went,
never this reader's own changes, in this tab or another. The same line twice
is said twice. The pointers and their tags are hidden from it.

A mark of an earlier Fassung is never drawn as a mark of this sheet. An OPEN one
of this same document is drawn as a **ghost** in the review, under „Offen“:
where it stood on its own Fassung, a hollow pin with a dotted ring (a box
dotted too, `CommentPin`'s `ghost`), under this sheet's own marks, and named
„Anmerkung 4: Mangel · aus Fassung 2“ for a screen reader (`isGhostMark`,
picked with the pins drawn by `drawnPins` in `lib/drawn-pins.ts`). The reader sees where it would land before carrying
it, rather than carrying it to find out. A mark of a replaced document (Index B
under another name) is never a ghost here: its sheet is another drawing, and its
place may mean nothing on this one. Selected, from its ghost or its row, its
thread opens over the sheet (not beside the ghost, whose place the current
drawing may not have), saying so in its first line, and an open one offers to go
on with the current Fassung (below); the view goes to where its ghost stands. Status moves carry the status the card showed
(`expectedStatus`), so a stale tab gets the conflict notice, never a blind
change. The list is read again when the room returns after a drop and when the
tab returns to view.

`use-document-review.ts` is the state both surfaces share: the inline layer in
the file preview, and the full-screen review. While the review is open the
inline viewer is not mounted at all: one viewer draws the document at a time.
Closing the review opens it again at the page the reader was on in the review.
It knows who reads (`review.me`) from the room's welcome, else from the page
(the shelf's `currentUserId`, passed as `viewerUserId`), else from the
session's user id the app keeps (`useChatStore`'s `currentUserId`), so
„Für Sie“, its counts and „Mir zuweisen“ work while the room is down.

**„Für Sie“** is one predicate on both surfaces (`isForReader`,
`apps/workspace/bff/annotations/types.ts`): the marks the reader is Zuständige of, and that are
the office's (the agent's proposal naming them is not theirs until somebody takes
it over). Who set a mark does not count: a mark set for a colleague is the
colleague's. The list's filter shows those under Offen and Erledigt alike, and
its Offen count is the number Dateien's chip says, „4 offen · 2 für Sie“, which
the server counts in SQL (`tallyLiveMarks`). The words are the chip's, and
`repository.integration.spec.ts` holds the SQL to the predicate on the cases
of `@/test-utils/marks-for-reader`.

**A thread with news.** A pin and its row wear a dot when the reader's
Postfach holds news anchored on the mark they have not read: a reply, the mark
closed, the agent's finished work (the informational inbox items opening a mark
reads). One bounded read per document through the inbox's typed client
(`unreadMarks`, `GET /api/inbox/unread-anchors`, the same rows
`markAnchorItemsRead` reads), said in words to a screen reader („ungelesen“).
Opening a thread with a dot reads it (`readMarkNews`) and the dot goes; a
thread without one writes nothing, since most marks a reader opens have no
news. The set is read again on the tab's
`inbox.changed` nudge, which goes out once the row is written; the room's hint
goes out before the thread's notification is, so reading on the hint would race
it. News that reaches a thread the reader has open is read as it arrives.
A row about new marks („Anna hat 15 Anmerkungen gesetzt“, below) anchors on
the newest mark only so its link opens there: its news is the document's, so
it puts no dot on that one pin (`listUnreadAnchors` and `markAnchorItemsRead`
leave out rows folded on `MARKS_SET_GROUP_ANCHOR`), and it is read while the
review of the document is open: when it opens, and on each `inbox.changed`
nudge while it stays open, so fifteen marks a colleague sets while the reader
looks at the document are read as they arrive (`watchMarksSetNews` in
`use-unread-review-marks.ts`, called by the review's open effect and let go when
it closes; `markMarksSetRead`, `POST /api/inbox/read { resourceType:
'document', resourceId, marksSet: true }`, which narrows
`markResourceItemsRead` to those rows in the types the reader may see). It
cannot loop: a read that finds nothing unread (`affected: 0`) sends no
nudge (`markMarksSetReadFor`).

**The card's own facts.** The Zuständige chip and the date chip each carry a ×
that clears them. The author's own mark has „Bearbeiten“ in the card's menu:
the composer takes the mark's place with its text and whom it mentions
(`initialBody`, `initialMentions`), so a name still standing stays mentioned
and the server tells only whom the new text adds (`newlyMentioned`); Escape or
„Abbrechen“ leaves it unchanged.

**The address of a mark.** A link names a mark as `review=1&mark=<id>`, a
place as `spot=`, and a tool as `tool=point|region|measure`
(`features/documents/lib/open-review.ts` reads them). The document view reads
a link once (`document-view/use-plan-marks.ts`): `mark` selects that mark and
brings its page to it, `spot` scrolls to the place, `tool=point|region` takes
that tool in hand and `tool=measure` the tape where measuring is offered. The
view keeps the address in step with the open card: another mark replaces
`mark`, and closing the card takes `mark`, `spot` and `tool` off while
`review=1` and `back` stay. A reload opens at the card that was open, and the
same link followed again (the bell twice) lands again. The link goes
when the document closes: the Files reconciler (`use-preview-channel.ts`)
takes it off with `doc`, or goes to `back` when the link carried one
(`readDocumentBack`). A link from another page of the app (an Offene Punkte
row, a Postfach row) carries `back`, that page's own address with its filters
(`reviewFilesHref(…, { back })`, `withReviewBack`), so the reader lands where
they left rather than in Dateien. When that page, query and all, is the entry
one step back in this tab, closing is `router.back()`: a replace left the
Postfach in history twice, and Back from it came back to it after the first.
The tab's history answers that, not the return trail: `backLandsOn` in
`apps/workspace/bff/navigation/history-step.ts` reads the entry before
`navigation.currentEntry` off the Navigation API, which sees each
`replaceState`, and compares path and query with `back` (parameters in any
order, the hash aside). Otherwise (a new tab, a shared link, a browser without
the API) the entry is replaced with `back`. `back` is only ever a path of this
app (`appReturnPath`, `apps/workspace/bff/utils/same-origin-path.ts`: no
scheme, no other origin, no `//`, no backslash or control character, under
`/app/`); anything else is dropped as if it were absent. A mark's „Link kopieren“ is the mark's own
address, not this tab's: the document on its shelf at the review (the pop-out
link, `reviewFilesHref`), else this page, with `clearReviewParams` first and
then `doc`, `review` and `mark`, so neither the tool in hand nor `back` (the
page this reader came from) goes to whoever opens it.

**The marks in the view.** The drawing layer lives in the document view, not
in a second mode (ADR-0218). The pins are live on the page
(`document-view/plan-layer.tsx`, `ReviewPageLayer` focused): a click on one
opens its thread card beside it when the view is wide, and in a sheet that
rises inside the view's own box when it is narrow (`PlanCardSheet`, never over
the conversation beside it). The draft is one text field
(`thread-card/draft-card.tsx`): the first @ names the holder and the line under
it says so, with no @ the raiser holds it (a guest's draft names no holder and
shows no line: the office reviewer takes it), the kind is stored as `defect`, and
„Setzen" sets it; Titel, Art, Frist, „Bei", the visibility and the photo are
not in it. The rail at the stage's right edge (`document-view/plan-rail.tsx`,
its words `document-view/plan-tools.tsx`) carries two words, and on touch a
third, „Fragen“; the pill at the foot keeps the pages and the zoom. While a
word is in hand its short hint follows a mouse (`HintChip`), stands over the
page bar on touch (`TouchHint`), and is a whole sentence for a screen reader
(`ArmedStatus`, all in `document-view/plan-hint.tsx`); each reads the
machine's `wait`.
„Anmerkung" takes the pin in hand, and the next click on the page sets it and
opens the draft card there. „Messen" takes the tape everywhere but a phone,
for anyone who may read the document, since it keeps nothing, on every file
with pages: a PDF, a JPG, PNG or WebP, an office file and a DXF drawing. Which
file has pages is one rule, `surfaceOf` (`apps/workspace/bff/documents/file-surface.ts`),
which the view, the tape, its snap, rooms and calibrations read. The tape reads
the pages the view shows: the file's `pdf` form, which is a PDF itself and the
file service's drawing of an office file or a DXF, and a picture as an upright
one-page PDF (`as_page` in `packages/agent/src/agent/tools/drawings/sheet_source.py`).
A file with no `pdf` form answers `no_such_form`, and the tape says the file
has no pages to read. A page whose own figures do not confirm a scale, which a
picture, a scan, an office page and a drawn DXF usually are, measures once a
person sets a scale at a known length; on a DXF the scale bar in its frame is
one. Every document its reader may write carries Anmerkungen, on
every shelf, and the tape and a wake reach Meine Ablage as they reach a
project: the tape's call names its file, so the envelope carries the owner's
own shelf for it alone (`askTapeEngine`, `apps/workspace/bff/drawing-tape/engine.ts`), and a
file's thread there draws on that shelf (ADR-0193, amendment of 2026-12-15).
Rooms are no third word: Details offer „Raum messen" (the tape in its room
mode, Messen pressed) only where the file's `contentTypes` include `drawing`,
or, where no reading says what its pages hold, where its tags or a drawing word
in its name make it one (`namedAsDrawing`: Grundriss, Schnitt, Lageplan, never a
bare „plan“), until the rooms of the Flächen work take its place. Two clicks make a length:
the resting pointer draws only a guide from the last point and never counts
toward the shape; before the second click the live length runs along that
guide (`live` in `use-sheet-tape.ts`). A measurement is no mark: its
line and value stand until the next one starts, the value beside the line, and
„Als Anmerkung" writes it as the words of an ordinary point draft
(`ReviewDraft.body`). Enter ends the tape's shape and Backspace takes a point
back (`measureKey` in `use-plan-marks.ts`). A JPG, PNG or WebP drawn as its one
page carries the same. With „Anmerkung" in hand a press that travels sets a
region draft instead of a point, which is how a touch screen frames one.

**The frame.** With no tool in hand, a mouse drag on the paper draws a frame
(`document-view/plan-frame.tsx`: `usePlanFrame` holds the offered frame,
`PlanFrameLayer` listens on each page), and „Fragen · Anmerkung" stands at its
edge in paper ink. On every PDF, a drawing too, a drag that starts on a word
selects the text, and one that starts on bare paper frames; with Alt (⌥) held
the drag frames wherever it starts. „Anmerkung" sets a
region draft there. „Fragen" hands the frame to the chat
(`features/chat/ask-frame.ts`): beside the chat it is held for the next
question, which the review's focus provider (`reviewFocusOf`, frame before draft
before selected pin) puts on the wire as `focus_region`. The send (`openAgentTurn`)
takes it, so the next question carries none, and keeps it as that question's
asked area (`features/chat/asked-area.ts`) with the Fassung it was drawn on
(`drawnOn`, the revision on screen when „Fragen" held it). The view state decides
the area after the answer on the plan (`useAskedAreaShown`, `askedAreaShown`), and
`PlanFrameLayer` draws it beside the chat: only on that Fassung, compared as an
answer's letters are (`readsOn`); beside its own answer's letters, or, until those
are on the plan, while its question is the newest in the conversation; never
beside a picked answer of another question. A new frame on any document drops it,
as the next question does; Escape drops it only on its own document (`dropHeld`).
On the page `askInDocumentConversation`
(`lib/ask-in-document.ts`) opens the person's document conversation
(`POST /api/documents/{id}/thread`), holds the frame once it has one, and moves
the view beside it; a refusal (403, no `project:chat`) is told and holds
nothing. „Fragen" is offered where the person may chat (`project:chat` among
the view's permissions), on any page of the view, PDF or picture, beside a chat
or wherever the document is filed: in a project, or on a shelf, where it starts
the personal chat about the file (`askAboutFile`) with the frame held, as the
head's „{productName} fragen“ does; a chat's own attachment asks only in its
chat. On a Fassung that is not the current one „Fragen" stays
at the frame and in the bar but asks nothing and says why (`askRefusal` of
`usePlanFrame`, the bar's refused word), and a „Fragen" in hand goes back to
select: the agent looks at and renders the
current Fassung, so its letters would stand apart from a frame drawn on an older
one. A question sent with no document in the chat's subject names the plan open
beside the chat (`canvasBeside` of `apps/workspace/shared/canvas-beside.ts`,
`beside_document_id` on the wire); settling the answer lands a place that names
no document on that plan (`_beside` in `tools/look/cards.py`), after a named
document and the focus, before the only plan a page was looked at on, and only
where this turn looked at it (an earlier turn's look counts when this turn
looked at nothing); it never narrows what the agent reads. A peek put away drops the frame it held. The composer
shows a held frame as a chip (`composer-frame-chip.tsx`). On touch the pill
carries „Fragen", which puts the review's `ask` tool in hand; its frame goes the
same way (`ReviewPageLayer`'s `onAsk`). Each frame sends
`document_frame_drawn`, with `started` saying whether it began as a drag or a
word. Enter on the offer, or on any other button in the view, presses that
button; Enter elsewhere asks. The offer stays inside its page however narrow,
above or inside the frame when it cannot go below, and when it closes the focus
goes back to the plan.
Escape steps back one thing at a time (`stepBack` of the view state), wherever
the focus is in the view: Details when they cover the plan (a narrow view) or
hold the focus (the focus goes back to the Details word), unless a scale is
being set; then the plan's open layers in their order (`fileViewOf` in
`features/documents/lib/file-view-machine.ts`): the scale being set, the draft,
the tape's points, the tool, an offered frame, the open card, the open room;
then a frame held for the chat, the frame of the question asked, and Details
standing beside the plan last. A step takes a
press only for what is drawn: a mark, room or change still selected but not on
screen (another Fassung, a page not read) takes none, so no press goes by
without a visible change. Beside the chat the view lends this chain to the
composer (`registerCanvasBeside`, `canvasStepBack`): Escape in an empty composer
runs it, past an Anmerkung draft with words in it (`StepFrom` of
`useFileView`), and is consumed only when a step was taken, the cursor stays in the
composer, and the document never
closes this way; with text in the composer, while an answer can be stopped, or
when a dialog or menu took the key first, Escape stays the composer's. In `FilePreviewDialog` the dialog asks the view first
(`DocumentViewHandle`), so Escape closes the document only when the view holds
nothing. Details lists every live mark (`AnnotationsSummary`); a row shows it
on the page, and closes the Details sheet first when the view is narrow. On a
narrow view one sheet shows at a time: a draft or an open card closes Details,
and Details opened over a card hide it, kept with what is being written, until
they close or its pin is pressed again (`covered` in `plan-layer.tsx`).
The card's sheet (`useSheetFocus`) takes the focus into the card when a key
pressed inside the view opened it, and on closing gives it back to
the pin, or to the page's well when the pin is gone. A
pin's hover card (`inline-mark-peek.tsx`, a hovering pointer only) shows the
mark's words; the click on the pin opens its card. The header shows who is in
the document with the review's own `Presence`, without following; below 384 px
of view the faces fold to the first and +n (`compact`), Details and the ask
button become their icons (the ask button goes below 320 px), the
closed-project chip keeps its icon with the full text as its label and title,
and the name truncates before any control leaves the view. On a coarse pointer
⋯, the expand and × stay 44 px.
⋯ carries „In neuem Tab öffnen" and „Link kopieren" to the document on its
page (`documentPageHref`) wherever the view stands, beside a conversation too,
and „Anmerkungen exportieren" (the Protokoll) once it has Anmerkungen. The round
starts from ⋯: „Planlauf starten" (or „Einladen" while one runs) opens the
round's own dialog with its guest links (`document-view/view-round.tsx`, the
`useRoundControls` the guest page uses), on the current Fassung and only where
the annotations read says `canInvite` (the `review-invites` flag). Inside a
running round, ⋯ also starts a meeting and writes its minutes, and a running
meeting's bar, record, header and J/K keys come from the review's own
`useMeetingInReview`, where the read says `canMeet` (the `review-meetings`
flag). The full
review screen (`DocumentReviewMode`) is the guest's page alone
(`review/guests/guest-review-page.tsx`).

**The answer on the plan** (`document-view/plan-answer.tsx`). `usePlanAnswer`
reads the shown conversation's look cards for this document through
`apps/workspace/shared/cards/answer-places.ts`, the parser the BFF's draft reads too: lettered
`answer` places on the page (never an image the answer looked at) and
`counts[].rings`, only those read on the Fassung on screen (`planRevisionOf`:
an item's or a count's `revision_id`, else the Fassung current when the answer
was given, from its `currentFrom`). The card holds at most four counts a
document and a bounded number of rings a count, and the tool's reply says only
what lands (`note_count` in `tools/look/counts.py`): nothing of rings for a
fifth count, and only that some are ringed when a list was cut (more than 200
found, or 200 to check).
The answer reads the list of Fassungen itself (`usePlanRevision`, with read
access alone), whatever the review measures: an office without the
drawing-measure entitlement, or a plan that is a page picture, letters its
plans by looking, and a colleague may have uploaded a newer Fassung since. The
Fassung on screen is the one the review opened, else the current one. Until the
list has answered, or when it failed, the plan draws nothing and moves nowhere.
It shows the newest answer or the one a letter was picked in; a new turn lets
go of the pick (`forgetAnswerPick` in `beginTurn`). `AnswerPlacesLayer` draws
letters and rings in paper ink, a ring dashed when `unsure`. The plan moves to
an answer once per document and answer (`${documentId}:${messageId}`), zoomed
to fit its places on their first page (a focus with a `box`, framed by the PDF
view's bounded `regionZoom`, which zooms out for a box larger than the view; a
later focus without a box cancels the framing still settling), and never when the view was opened at a place of
its own (a viewer target, a linked locus or a selected mark). The letters point
both ways through `features/chat/answer-on-plan.ts`: a letter in the text
(`PlaceLetterChip`, given `AnswerData.places` by `use-answer-place-links.ts`)
opens its own document beside the chat when it is not shown
(`documents/open-answer-place.ts`; a toast when it cannot, and the answer the
plan showed comes back unless a later letter was pressed; a slower open gives
way to a later letter's) and brings its place into view, at once under reduced
motion. The press decides with the plan's own rule whether the view draws the
letter (`readsOn`): its `revision_id` against the Fassung the view reports
through `showAnswersOn`, and a letter without one by its answer's time against
that Fassung's window. A press while the view beside the chat has not reported
its Fassung yet (its revision list still loading) waits on the `useAnswerOnPlan`
store for the report, at most two seconds, and then decides the same way; when
none comes, a letter with a `revision_id` opens in the dialog, since the view
draws no answer before it reports, and one without stays pointed at for a late
report to draw. A view closed during the wait makes it end without acting: the plan gets back the
answer it showed, and no dialog opens over what the person turned to. Only the newest press acts: a later one ends an earlier wait or
open, even when it gives back the answer the plan showed. For a closed document the press reads no revision list: the peek's
`/status` read answers `currentRevisionId`, and `beforeOpen` keeps the view
closed when the letter's `revision_id` is another (a letter without one opens
the view). A letter with a `revision_id` the view would not draw opens that
Fassung in the page-place dialog at its page and region instead (`PagePlaceDialog`,
held by the answer), the way a place on an earlier Fassung keeps the dialog, and
the plan keeps the answer it showed; the dialog says itself when that Fassung
cannot be read, and gives focus back to the letter when it closes: the chip the
click hands over, never `document.activeElement`, which Safari leaves on the
body or the composer since it focuses no button on a click or tap. A letter
without one that the view would not draw names no Fassung to open, so it never
opens the dialog on the current file: the plan keeps its answer and a toast says
the answer does not say which Fassung it read the place on. `openAnswerPlace`
answers why it showed nothing (`PlaceNotShown`: `revisionUnknown`, or
`notOpened` when the document did not open), and the chat words each. Once the answer is settled, a letter no card item places is plain
text, with no mark that it is drawn; a letter placed where the answer cannot
open a document (a read-only conversation) is a mark without a press. A letter pressed for one
document keeps another from fitting its answer only on its own document. A
letter on the plan lights the one in the text. „Als Anmerkung“ in
the answer's actions stands wherever the answer letters a place on a document,
and reads `answer-annotation-draft` fresh on every press, waiting out a 404
while the agent host is still storing the answer (`readFreshAnswerDraft`): no
draft is kept, so a refused one is never set again. A reader without `canSet`
is told why. An answer `alreadySet`, or set in this session, names its
Anmerkung, and the press opens the document with it selected
(`openAnswerAnnotation`, `useBroughtAnswerMark`), back on the current Fassung
first, letting go of any draft still held for the document. The Anmerkung is sought among every mark of that Fassung: one a meeting
with guests hides (an answer's Anmerkung is for the office only) is said to be
hidden and kept; only one since deleted is forgotten, and the word offers the
answer again. A press still reading when its card goes, or the shown
conversation changes, holds, opens and selects nothing, and leaves nothing
behind for the next time the document opens. Otherwise the press holds the
draft (`documents/answer-draft.ts`) and opens the document; the view
(`answer-draft-hold.ts`) goes back to the current Fassung when an older one is
on screen, then opens the DraftCard at the draft's place
with its text, or, with no place, arms the point tool and gives the held text to
the draft the next click places. A draft the person is writing there, one
with text in it (the DraftCard reports what is typed, `draft-written.ts`), is
kept against both presses, and a toast asks to place or discard it first; an
untouched empty one is replaced, and closed when the press arms the point
tool, so nothing typed in it later is lost to the click. With the point tool already in hand, a
press for an answer with no place waits for the next click again; a draft that
brings its own text meanwhile (a change annotated from the change list) is
placed as it is, the answer is let go and the tool goes back to select. An answer's own draft counts once its text
differs from the answer's, unless the press is for that same answer, which
opens it afresh. A held draft or a selection waiting for its plan is let go
when that plan's review cannot be read or the view closes (`useLetGoWithTheView`,
a microtask late, so React's second mount in Strict Mode keeps it). The draft remembers its answer, so Setzen sends
it to `answer-annotation-create` with the edited text, place and Fassung
(`createDraftedAnnotation`), and the card says each refusal in its own words
(`review.answerDraft.*`, `thread-card/answer-draft-rules.ts`). A draft refused
as `version_changed` is closed with a toast to press „Als Anmerkung“ again,
never moved to the new Fassung: its place was read on the old one. An Anmerkung from
an answer stays with the office, and guests who may open the document do not
see it: its draft offers no guest to mention and asks to share with no one, and the client refuses a `sharedWith`
rather than drop it.

### A reply its author takes back or rewords

A reply in a thread can be wrong: a typo, a wrong name after „@“, an answer
on the wrong mark. Its author has „Bearbeiten“ and „Löschen“ in the reply's
own menu (`ReplyEntry` in `thread-card/reply-entry.tsx`): the composer takes the reply's
place with its words and whom it mentions, as a mark is reworded, and a delete
is confirmed, as a mark's is (`ConfirmDialog`). An edited reply says
„bearbeitet“ beside its time (`editedAt`). Both go through
`PATCH`/`DELETE …/replies/{replyId}` (`editReply` and `deleteOwnReply` in
`apps/workspace/bff/annotations/annotation-replies.ts`, the typed client's `editReply` and
`deleteReply`), and tell the room, which re-reads.

The server refuses, and the menu is not offered:

- anyone's reply but one's own person reply (403): a colleague's words stay
  theirs, and a note the agent posted for the person goes by the chat card's undo
  (`deleteReply`, a compare-and-swap on what the agent wrote);
- a reply on a closed mark (422, `details.reason` `mark-closed`): a resolved or
  dismissed mark's thread is the record;
- a reply the agent has taken up (409, `piloti-took-it-up`): it was for the agent
  (its @agent, or an answer on the agent's own Rückfrage) and the agent wrote in the
  thread after it, or its wake (`wakeTurnId(replyId)`, enqueued in the reply's
  own transaction) is queued, running, answered or stopped. A wake a cap held,
  or one refused or failed before it answered, took nothing up. With wakes off
  the browser asked the agent itself, and only the agent's answer in the thread says
  so: the server lets a delete through in the moment between the ask and the
  answer, and the agent answers a reply that is gone. The card reads the same
  facts (`agentRepliedSince`, `pilotiWork` for the reply's author) to keep
  from offering what the server would refuse, and withholds the change too
  while this tab's own ask of the agent in that thread is thinking
  (`agentAskingIn`), which leaves that moment to another tab only. The
  refusal says so in the card, not as a colleague's move.

The write is a compare-and-swap on the words the service read
(`updateAnnotationReply`, `deleteAnnotationReply` with the body), so an edit
or a delete that raced another is a 409.

**An edit never wakes the agent.** The wake was the posting's event, decided once
(`replyTrigger`), and whether the reply addressed the agent (`addresses_agent`)
stays what it was. So an @agent is kept only when the reply already had one;
one added in an edit is not stored and stays plain text. The edit's composer
offers no @agent, and where the agent could be asked it says that an edited reply
does not reach the agent and to ask in a new reply.

**What an edit tells, and a delete takes back.** An edit keeps whom it mentions
as a new text does (`keepMentions`): the people it adds are told
(`annotation.mentioned`, quoting the new words), and the people it drops whom
nothing else on the mark names have their row turn inert
(`onMentionsWithdrawn`). The thread hears nothing new: an edit is not a reply.
Every row that still quotes the reply, found by the `replyId` a reply's rows
carry, quotes the new words and whom they mention, in place
(`onReplyEdited`, `rewriteItemPayloadsAnchoredOn`): no row resurfaces, since
nothing new happened. A delete takes back what the reply told, and only that
(`onReplyDeleted`): the mention of whoever nothing left on the mark names goes
inert, and every other `annotation.activity` and `annotation.mentioned` row
still quoting it counts one less and quotes nothing
(`retractOccurrenceAnchoredOn`), again without resurfacing. So Ben, whom
Anna's mark asks, keeps his request when Carl deletes the reply that named him
again, and a folded „2 neue Antworten“ row whose newest reply Dana deleted
still holds Carl's. A thread row that counted only the deleted reply goes
inert: its news is gone. A later reply or move writing over a row names its
own reply, or none, so that row is not touched. A `piloti.asks_you` the reply
settled stays settled.

### A photo on an annotation or a reply

Whoever writes on a drawing, or answers there, can add photos to the message
(ADR-0213): the site as it is, a sketch, a screenshot. A photo is the
message's own attachment, never a project document, and is seen by exactly who
sees the annotation: the office, and the guests in its `shared_with`.

**How a photo joins a message.** The composer uploads each photo as it is
picked, pasted or dropped (`POST …/annotations/photos`), which stores it as a
draft of its adder on the document (`annotation_photos`, `annotation_id`
null). The annotation's create or the reply then names it in `photoIds`, and
`attachOwnDraftPhotos` (`apps/workspace/bff/annotation-photos/attach.ts`) sets
`annotation_id`, and `reply_id` for a reply, in the transaction that writes the
message: an id that is not the writer's own unsent photo on this document
refuses the message (422 `not-your-draft`) instead of dropping the photo. A
message takes at most 6 photos; a person holds at most 12 unsent ones per
document, and an unsent one older than a day is removed when they add the next.

**Who reads it.** `readableAnnotationPhoto`
(`apps/workspace/bff/annotation-photos/service.ts`) is the one read check, for
the office and for a guest: a sent photo goes to every office reader of the
document (after `getAccessibleDocument` read) and to a guest of the round when
its annotation is shared with them or with `'*'`; an unsent one only to its
adder. Anyone else gets 404. The bytes answer with `nosniff`, a sandboxing CSP
and `Cache-Control: private`.

**What is admitted.** JPEG, PNG and WebP by their sniffed bytes, up to 10 MB,
and a small copy up to 256 KB (`intake.ts`). The browser turns a HEIC photo
into a JPEG and makes a photo over the limit smaller where it can
(`ui/features/documents/lib/annotation-photo.ts`); the server refuses HEIC by
name (`details.reason` `heic`), so the message says what to do. A member's
upload is admitted like any upload (ADR-0086). A guest's bytes come from
outside the office: they are scanned by ClamAV first and refused unless clean
(422 `malware`, 503 `unscanned`, ADR-0157), and the table's last CHECK holds
every guest row to `scan = 'clean'`.

**Where the bytes go.** The file service (`apps/files`): a photo and its small
copy are two files in the home of the document they are on, named by
`annotation_photos.file_id` and `thumbnail_file_id` (migration 0309). The
picture of a view is `annotation_viewpoints.snapshot_file_id`, in the same
home. Removing one's own photo and deleting the annotation or the reply forget
them by id (`discardPhotoFiles`, `forgetBlobs`); erasing the document forgets
what `blobsKeptWithDocument` (`apps/workspace/bff/files/kept-with-document.ts`)
lists for it, read before the document's row goes.

**The UI.** `ui/features/documents/components/review/photos/`: `PhotoButton`
(the image button in a composer's toolbar), `DraftPhotos` (the unsent photos
under the field, each with its ×, and why one was refused), `usePhotoDrop`
(paste and drop onto the composer), `MessagePhotos` (a sent message's photos as
168 × 78 crops) and `PhotoViewer` (one large, ← → step, Esc closes). The hook
`useAnnotationPhotos` holds a composer's photos and deletes the unsent ones
when the composer goes. `Composer` takes it as `photos` and sends `photoIds`.

### A mark goes on with a new Fassung

A mark is set on one Fassung, because a position is true of the sheet somebody
looked at. When the document gets a new Fassung, its open marks stay open and
are listed and drawn only as ghosts (above), and the people working on them are told how many to
check (`document.new_revision`, [`revisions.md`](revisions.md#notifications)).
A mark that still holds goes on with the new Fassung: „Auf aktuelle Fassung
übernehmen“ in its card's first line, for whoever may edit an open mark
(`carryToCurrent`, `apps/workspace/bff/annotations/annotation-carry.ts`). It keeps its place on the
page: a position never changes under someone who read it, so a mark that no
longer fits is resolved and set again instead.

- **Under the same name** the mark moves in place: `version_id` becomes the
  published version's, compared and swapped against the Fassung the mark was
  read on and its status (`revision` in `updateDocumentAnnotation`), so two
  people carrying it at once move it once. Its number, its thread, and every
  inbox row, wake and change record anchored on it stay whole, and it is drawn
  again. Nobody is told: the new Fassung already told them, and the room
  re-reads. The list's „4 offene Anmerkungen aus früheren Fassungen · Übernehmen“
  carries each the same way, one PATCH per mark, four at a time
  (`CARRY_AT_ONCE`, `inPool`); a mark moved in place takes its PATCH's
  answer, and nothing is read again.
- **Under another name** (Index B confirmed as replaced by Index C, `supersededBy`
  in `apps/workspace/bff/documents/revision-links.ts`; through a chain, its end, read only through
  documents the carrier may open, `apps/workspace/bff/annotations/carry.ts`: a link the shelf
  shows into a document the carrier cannot open, a closed folder, ends the walk
  at the last one they can) the mark cannot
  move. B's number is what a Protokoll and a Jour fixe named; its thread is
  anchored on B in every inbox row (`resourceId` and the group key both name B),
  wake and change record that points at it; and C has marks of its own.
  Moving the row (a new `document_id`) would cut all of that, or need every one
  of those rows rewritten. So C receives a **linked mark** instead: set on C's
  current Fassung with B's place, text, kind, Grundlage, author, Zuständige (while
  they may still answer on C) and date, under B's number unless C already gave
  it (then the next above both), `carried_from_id` pointing back. C's floor
  is B's highest number from the moment the link is made (`keepNumbersAboveReplaced`,
  from `markSuperseded` in `revision-service.ts`, for a link by hand and one
  chosen at upload), and the carry raises it again before it picks the number,
  so C's own numbers stay above B's; and B's mark is closed (`resolved`, by the carrier) in the same
  transaction (`carryAnnotationToDocument`), compared and swapped on `open` and
  on `delegated_by` being null, so a delegation that lands between the
  service's read and the close makes the carry a conflict (409), like a
  colleague's close. B's thread stays readable where
  every link expects it; C's card says „Übernommen aus „B“, Anmerkung 4“ and
  B's „Weiter in „C“ als Anmerkung 4“, each a link to the other review where
  the page addresses documents by `?doc=` (Dateien, the Bürobibliothek; over the
  chat the name stands without a link, `features/documents/lib/revision-links.ts`).
  Closing B's mark settles what it asked of people; its Zuständige is asked
  again on C's mark (`annotation.assigned_to_you`), unless they carried it
  themselves. A mark the agent works is taken back first: its running turn writes
  on B.

What the review offers is what the server would do. Each mark of a list or a
write's answer carries `carryTarget`: the document this reader's carry lands
on, named as they see it, or null where the carry would be refused or do
nothing (`carryWayOf` and `carryTargetOf`, `apps/workspace/bff/annotations/annotation-views.ts`): a
mark that is not open, a reader who may not write its document, a mark on the
current Fassung of a document nothing replaces; across, a replacing document
the reader may not write, and a mark the agent works. The target is the end of the
chain the carry walks (`replacingDocumentOf`), so when C was replaced by D in
turn, B's card names D, not the direct successor its notice names. A list read
whose chain cannot be read offers no carry rather than failing.

The review shows both sides. C's review folds B's open marks into one line,
„2 offene Anmerkungen aus „B“ · Übernehmen · {productName} prüfen lassen“
(`review-carry-groups.tsx`); unfolded, it lists them read-only (the hook reads B's list through the same typed client,
`useDocumentReview`'s `carried`, the direct predecessors from the file's
`revision` facts, at most three), each with „Auf aktuelle Fassung übernehmen“
where it has a `carryTarget` (labelled for a screen reader with its number,
„Anmerkung 4 auf aktuelle Fassung übernehmen“), „Übernehmen“ on the line for all
(the same PATCHes, four at a time, and this list and B's read ONCE after the
last, not after each: thirty marks are thirty PATCHes and two reads; a mark
that did not go leaves „Nicht alle Anmerkungen konnten übernommen werden“),
and „Fassungen vergleichen“, the comparison the inbox row opens
(`compareRevisionHref`). A list of B that could not be read stays as its group,
saying so, with „Erneut versuchen“ (`retryCarried`). In B's review an open
mark's card says „Dieses Dokument ist durch „C“ ersetzt.“ and offers
„In „D“ übernehmen“, D being its `carryTarget`. The header says
„Ersetzt durch „C““ or „Ersetzt „B““ beside the Fassung.

**{productName} prüfen lassen, was behoben ist.** Under both groups (the earlier
Fassungen' bar and „Aus Fassung „B““) the review offers to have the agent check
which of those open marks look fixed now (`review/check-fixed.ts`,
`useCheckFixed`). It is the review's own whole-document ask, the one the
header's „{productName} prüfen lassen“ runs (`review.piloti.ask` with no region,
`use-canvas-ask.ts`), with the question written for that group: the marks by
number, the Fassung they are checked against („Fassung 3“, or for B's marks C's
name), and how to answer. One turn for the group, in the person's thread about
the document (or the chat's conversation over the chat), so it streams into the
header line, is one turn at a time with every other ask, and can be stopped. The
ask carries `checkFixed` (`{documentId, annotationIds}`), which the header reads
to say „{productName} prüft, was behoben ist …“ / „{productName} hat in den Verläufen
geantwortet“ instead of counting proposals, and the group to say it is running.
Not the wake path: nothing happened on a mark that a rule could name, and a wake
per mark would be N turns, each spending the per-mark and per-person caps, for
one question.

The agent answers in each mark's thread with `annotation-reply-create` through `call_operation`,
„In Fassung 3 behoben: …“ or „Weiterhin offen: …“, naming B for B's marks (`document`, a file
name from the turn's inventory, in `id`). It changes no status: the question says so,
and `annotation_list`' description, read before any act on a mark, holds it on every path,
`agent-direct-edits` on or off (a reply's form, the status unchanged; an update only for the change
the person asked for; `packages/agent/src/agent/tools/canvas/register.py`).
Closing stays the person's: „Erledigt“ in the mark's thread, or for B's marks
„Erledigen“ on the row in C's review (`resolveCarried`, a PATCH to B's mark
with the status the row showed). B's threads are in B's room, which C's review
does not hear, so the group is read again when the check's turn ends, and each
row shows the agent's newest answer when it is the agent's. Only on request: an upload
never starts it. Observable as any canvas ask: the turn's trace, with one
`call_operation` observation of `annotation-reply-create` (and its `canvas.reply` step) per mark; the question
is the trace's input. No model call is added.

A carry is a person's edit of a mark, content activity like every other, so it
is not in the admin audit trail
([`workos-provisioning.md`](../deployment/workos-provisioning.md#5-audit-logs-native-workos-product));
the room hears it, and a carried mark names its source on the mark itself.

### On arrival

The comparison carries by itself (ADR-0218). When `compareRevisions`
(`apps/workspace/bff/drawing-reviews/changes-job.ts`) has laid every page of a newer
Fassung on the older one, `carryOnArrival` (`carry-on-arrival.ts`) moves every
open Anmerkung of the older one on, as a carry by the person the job runs for,
in place or across exactly as above. It leaves a closed mark, a change item, a
measurement, a mark on a model view, one the agent works, and one a person took
back from this Fassung before (`carry_declined_to`). The target is the end of
the chain (`replacingDocumentOf`) and its published Fassung; a person who may
not write it carries nothing.

- **Where the pin lands** (`arrivalPlace`, kept as `carry_place`): where the
  comparison placed it (`revision_comparisons.answers`, `placed`) when its page
  aligned; otherwise it keeps its share of the paired page, `unchecked`, which
  the row says as „Ort nicht nachgeprüft“; a page no newer page pairs with is
  `sheet_gone`, listed and not drawn. Only the pair the job compared places a
  pin: a mark of an earlier Fassung, or a carry that crosses a link made since,
  lands `unchecked`. A run for the points a person picked carries nothing; an
  unreadable or non-PDF pair carries everything `unchecked`.
- **„Rückgängig“** (`undoCarry`, `carry-undo.ts`): a carry can always be
  undone, and undo never deletes. In place the mark returns to `carry_before`,
  its Fassung and place before the move; across the linked mark is dismissed in
  the name of the person who pressed it, with its thread and photos, and the
  original opens again. Either way `carry_declined_to` names the Fassung it
  left, so the next comparison does not take it again.
- The comparison's verdict is counted, never shown: „sieht erledigt aus“ waits
  for its bar, and erledigt stays a person's press.

### Mentioning a colleague

The draft card and a thread's reply box are the chat's composer for mentions,
gesture for gesture (`review/composer.tsx`): „@“ opens the chat's own picker
(`MentionPicker`), a pick writes „@Anna Berger“ into the text and records whom
it means (`apps/workspace/bff/mentions/mention-text.ts`), and what is sent is
reconciled against the text at the last moment, so a name deleted while
editing mentions nobody and a name typed by hand never did. The rows are the
people who may open the document, read from the assignment candidates
(`GET /api/assignments/document/{id}/candidates`, `listAssignmentCandidates`,
`mayOpenDocument`; the Zuständige picker asks the narrower `access=write`
list), under „Können das Dokument öffnen“; a reply also offers
the agent, and its spark writes the @agent mention too. A draft does not: setting
a mark wakes nobody. A query that finds nobody says that only people who may
open the document can be mentioned. The picker ranks what it finds
(`filterMentionCandidates`): a name part that starts with the query, then a
name that contains it, then a person found only by their e-mail address; the
server's order stands among equals. Every new letter puts the selection back
on the best match, so Enter after „@Le“ mentions Lena, not Anna whose address
reads `…@lehner-architekten.at`. The chat's composer ranks alike: it is the
same picker. People are offered only where the list answers `canMention`
(`isCollaborationEnabled`, the gate of the candidates route and of
`standingMentions`): without it the composer asks for no directory, the draft's
placeholder drops „@ für Personen“, and only the agent stays where a reply may
ask it. A new mark in an open Prüfrunde still names its holder through „@“: the
picker offers the round's office people and nobody else (`reviewMentions` with
no directory). The person chosen is told as holder, as before this gate
(`annotation.assigned_to_you`, operational, not behind `collaboration`); only the
mention tells no one. „@“ offers nobody only in an office with neither
`collaboration` nor an open round. A list without the field, from an older server, means yes.

**In a review (v2)** the picker groups by who takes part
(`ui/features/documents/lib/review-mentions.ts`): „Office“ lists the office,
the round's people first with their role („drafts · becomes assignee“ while the
draft has nobody assigned yet), then the agent („replies here“); „External“
lists the round's guests with their trade, „via link“ while they have not
answered and „follows“ for a follower. With a guest on the list the picker's
foot says that an external person you mention can see the annotation, and
sending asks first (`useShareMentioned`): yes adds them to who the item is
shown to (on a reply, by updating the item), no keeps the draft. The server
keeps a guest's mention only while the item is shown to that guest of the open
round, by the name the round holds, and tells no guest through the inbox
(`newlyMentioned`): their link shows them.

The server keeps a mention only while its token stands in the text, the name is
the directory's, and the person may open the document
(`apps/workspace/bff/annotations/mentions.ts`); the agent by its product name, and only in a
reply, never in a mark's own text. Where the organization has collaboration
off (the gate the candidates route and the chat keep), a text mentions nobody
but the agent. A dropped mention
is not stored, so its „@Name“ stays plain text, and the composer, comparing
what it sent with what came back, says whom it did not tell, without a reason
it cannot know („Anna Berger wurde nicht benachrichtigt.“). It says the chat's
words for a spent mention budget, and the bound before sending more than ten
names. A list of people that failed to load says so in the picker, never as
„nobody“, and the next „@“ asks again. A pick whose name was taken out of the
text is dropped as the text changes, and when two picks share a name the
newest wins (`reconcileMentions`), so a namesake taken back is never told. A
reply that
mentions the agent addresses it, as `addressesAgent` does; an edit of a reply
keeps an @agent only where it stood, and wakes nobody (above). Mentions spend the
chat's one budget (`enforceMentionBounds`, `MENTION_LIMIT`), @agent counted
like a person as in the chat, before anything is written. A write that closes
the mark tells nobody it mentions.

A mention renders as the chat's chip (`MentionText`, through
`review/mark-body.tsx`; in the reader's Postfach too, below): the name, never the id, louder when it is the reader
(the review's `me`, below: the room's word for this tab, else the page's,
else the signed-in person the chat knows). In a line clamp (the list, the peek, the summary) the
text runs as one paragraph; the thread card keeps its line breaks.
The thread card, the list, the inline peek and the summary draw it alike. Only
a stored mention becomes a chip.

**Before a Freigabe.** The approve confirm in the rail
(`document-review-controls.tsx`, under „Freigabe und Fassungen“) names the
live marks the pane's review holds, before the signature, the agent's untaken
proposals apart from the open ones as the chip tells them: „2 offene
Anmerkungen und 12 Vorschläge von {productName} – trotzdem freigeben?“, with „Auf der Seite zeigen“ beside it
as a link in the sentence (`openMarks`, handed down from `document-view/use-document-view-state.tsx`
through `DocumentRevisions`; drawn as `Button variant="inline"`, underlined at
rest, because `link` is ink like the sentence around it and underlines only on
hover). It informs and never blocks: approving with open points
is the reviewer's call, approving without knowing about them is the mistake.
Only where the pane has a review (a PDF that is not held). A count the review
has not read yet says „Offene Anmerkungen werden noch gelesen …“, and one it
could not read says so and links to the review (`OpenMarksAtApproval`): an
unknown count never reads as none. A known zero says nothing.

## Live

Each document has a room. In it, people see each other's presence, named
cursors (spring-interpolated, about 80 ms apart) and viewports (followable),
the way a design tool shows its collaborators:

| What | How it shows | Where |
|---|---|---|
| A colleague's pointer | the arrow in their colour, their name on a tag; after 8 s at rest it quiets and the tag folds down to a dot with their initial (`CURSOR_IDLE_MS`, one timer per pointer). Under the open card, never over it. In the file preview, the arrow alone: no tag, no chat, no name on a mark or a box being drawn | `review-page-layer/peer-pointer.tsx`, `review-peer-state.ts` (`CURSOR_IDLE_MS`), `components/ui/live-cursor.tsx` |
| Cursor chat | „/" opens a field at the reader's pointer, the toolbar's button centred above the toolbars, always inside the canvas; every key shows beside it for the room as typed; Enter keeps the line 4 s, Esc takes it away. A colleague's chat keeps their name above the words. Nothing is stored | `cursor-chat.tsx` |
| The mark a colleague has open | a ring round the pin (an outline round a region) in their colour, with their first name at its top-right; „Anna +1" for several; a person whose own pointer is within 48 px of the mark is not named twice (`selectionTagged`); never the reader's own tabs, never the agent | `peerSelections`, `PeerSelection` |
| A box being dragged out | dashed in their colour, with their first name over its top-right corner; beside the box when the box is narrower than the name, so the name never lies over a pin next to it (`draftTagPlace`) | `review-page-layer/page-company.tsx`, `review-overlay-geometry.ts` |
| A colleague out of view | a chip at the edge that leads to them („Lena · Seite 2"), decided by whether their point is on screen (`peerSide`); a click jumps there; the face's tooltip names the page. Never over the open card: the card keeps out of the foot, and a row that would still lie over it steps aside (`covers`) | `Elsewhere` in `document-review.tsx` |
| The agent | its own pointer, always led by its name („{productName} · Fluchtweg · für Anna"), quieting once it is parked with nothing in hand (`agentResting`); the box it reads glows while it reads it (`look` sends the `look` op for a workspace document, from the canvas or the chat: presence and a `reading` activity) | `AgentCursor`, `tools/canvas/presence.py` `show_reading` |

A write sends an `annotations.changed` hint. A hint is a nudge to re-read, never
the state itself, so a dropped hint costs a few seconds, not a wrong list. The
tab that wrote ignores its own hint. The others read again only the marks the
hint names, each through `GET …/annotations/{id}` (a 404 takes it off the
list); a burst naming more than eight reads the list once. Only the latest read
of a mark lands: an older answer cannot bring back a mark a newer one found
gone, a list read asked since outranks it, and nothing lands once the pane
shows another document. The whole list is
read again when the room returns after a drop and when the tab returns to view.

**What a pointer re-renders.** The roster is an external store
(`useChannel`'s `roster`, read through `useSyncExternalStore`), and a peer that
did not change keeps its object. Nothing that holds the review (the file
preview, the review itself, its list) reads the roster in render: the faces and
the header read who is here by membership and page (`useRoomCompany`), each
page's company layer reads the peers on its page (`usePeersOnPage`), and the
marks are a memoised layer of their own. A pointer moving redraws its pointer.
The agent's highlights are kept once per room (`createHighlightTracker`), not per
page drawn.

A colleague's colour is their stored ink (ADR-0211). Everything drawn on the
page takes its paper ink (`paperInk`, white in both themes, as the page is): a
pin, a pointer and its tag, a selection, a box being drawn. Each of the eight is
dark enough for 4.5:1 under solid white words. The faces, the followed ring and
the chips at the edge of the view take `identityInk`, which dark mode lifts.

The transport is the shared realtime channel layer; see ADR 0110 for why it is
our own thin layer over Dragonfly rather than a library.

What a tab sends is bounded per person and per document (`apps/workspace/bff/realtime/send.ts`),
from two budgets in `apps/workspace/bff/limits/rules.js`. Motion, the pointer and the scroll,
spends `ROOM_LIMIT`; a claim, presence and the selected mark, spends
`ROOM_CLAIM_LIMIT`. A burst of motion can therefore never refuse the presence
refresh that keeps a person in everyone's roster. When the server refuses motion
(429), the tab pauses its pointer and scroll for that document for the
`Retry-After` and keeps its claims going (`features/realtime/connection.ts`).
Only the `gone` a tab says on leaving goes out as `keepalive`. Once a tab has
left the room it sends nothing more under its peer, so a late send from a timer
(the cursor chat's linger) cannot put it back in the roster as a ghost
(`features/realtime/use-channel.ts`).

## The agent on the canvas

The agent reaches marks in two ways.

**By tool.** The agent writes marks through the person's own operations: `annotation-create`
pinned as the tool `annotation_create` (ADR-0221), and `annotation-update`,
`annotation-delete`, `annotation-reply-create` and `annotation-batch-create` through
`call_operation`, each writing directly (`agentWrites: 'direct'`) and held for a steer like a
write tool (`steering.hold_for_steer`). The routes read the agent from `actingReaderIsAgent()` and
run `bff/annotations/agent-acts.ts`. Their presenter (`tools/canvas/writes.py`,
`tools/canvas/written.py`) resolves the document and a mark's number through
`annotation-list` and `document-get` on the door (`list_marks` in
`tools/canvas/calls.py`, which shapes each mark for the model) and words what
landed; `annotation_list` reads the same way. The `canvas` function group
(`packages/agent/src/agent/tools/canvas/`) keeps only the agent's presence on
`/api/internal/document-annotations`, a runtime route: `presence`, which
reads the room (`room`) without a place and makes the gestures with one: a
pointer (`point`) at `page`, `x`, `y`, a labelled frame (`highlight`) with `w`
and `h` as well; and `look` and `leave`. In a shared conversation
`annotation-list` is one of the door's audience reads (`AUDIENCE_READS` in
`bff/agent-api/read-gate.ts`): a document's Anmerkungen are what every reader of
it sees.
`look` (`packages/agent/src/agent/tools/look/`, ADR-0128), a tool of its own bound in every
context, renders the page or a box on it and makes the box glow here. The turn sends `leave` when it ends, so the agent's cursor goes with it.

- A tool may name a document (`document`, or `id` on a pinned operation: a file name from the turn's inventory, its folder path `Ordner/Name` (`/Name` at the top level), or an id); the name is resolved against the inventory, whose row carries the document's id, and only a row without one has its id read from `GET /api/internal/document-file` with the envelope echoed. A name two documents share is a question naming each folder and id, and a name the BFF finds twice (`409`, `ambiguous_name`) is the same question, never the newest of them. Without one it acts on the document open on the canvas (`focus_document_id`), then on the focus the turn decision signs, which is the conversation's *subject* when the turn names none (`decideTurn`). The server checks a named document against the asker's access and the turn's signed scope (`apps/workspace/bff/annotations/agent.ts`).
- With no document named and no subject, the tool asks which document is meant (the presence route answers a typed 422; the marks are not read at all).
- A reply, a proposal, a highlight and a labelled pointer are seen by everyone who opens the document, so a conversation that drew on a restricted folder, another project or the personal shelf may write none of them (`tools/canvas/policy.py` for the gestures, `bff/agent-api/write-gate.ts` for the marks).
- A held upload reaches no model.
- A subject in a restricted folder is admitted against the conversation first.

### What the person asks for, the agent does as they could

The product decision: there is no difference between what the agent does and what
a person does, with light reporting. When the person ASKS, the agent may do on a
document's Anmerkungen everything that person may do, under that person's own
rights, because every write runs as the asker's acting session through the person's own
route (`apps/workspace/bff/annotations/agent-acts.ts`), with the person's guards: an assignee
must be someone who may answer, a share reaches only who may see it, and a mention is told:

| Asked for | Op | Runs | Recorded as |
|---|---|---|---|
| Set a mark | `annotation-create` with `proposed: false` | `createAgentAnnotation`: born `open`, `author_kind = agent` | `created_by` and `accepted_by`/`accepted_at` = the asker |
| Resolve, reopen, dismiss a proposal, take one over, assign, set or clear a date, reword, change the kind | `annotation-update` | `updateAnnotationForAsker`, which runs `updateAnnotation` with `actor = AGENT`, then posts `note` as the agent's reply | `closed_by` / `accepted_by` = the asker |
| Delete a mark | `annotation-delete` | `deleteAnnotation`, which allows only a mark the asker set themselves, while nobody else wrote in its thread and it was not carried | nothing left |

Findings the agent makes on its own initiative, including a whole-document review
the person did not itemise, stay proposals (`annotation-create` without `proposed`). No job proposes marks
unasked any more: the notice of a new Fassung and the check of a new upload
(ADR-0130) were deleted (ADR-0218), and the marks they proposed stay. The tool descriptions
say when to use which: `proposed: false` only when the person asked for exactly that
mark; an update only when they asked for that change to that mark; a deletion
only on explicit request.

**Only where the office switched it on.** Acting is the organization's choice:
the WorkOS flag `agent-direct-edits`, an entitlement off by default, so a pilot office
starts with the agent proposing only. With it off, `agent-acts.ts`
refuses an open mark, an update and a deletion before reading or writing anything, a
403 with code `AGENT_DIRECT_EDITS_OFF` and `details.reason` `agent-direct-edits-off`; the
canvas tools turn it into a sentence (`tools/canvas/calls.py`): a mark the
person asked for is proposed instead (without `proposed: false`), and a
change or a deletion is left to the person, in the document. Reads, the room,
pointing, highlighting, replies and proposals never ask the flag.

The CHECKs of migration 0138, renamed by migration 0242, hold on every path, unchanged:

- `only_agent_proposes`: a born-open mark is not `proposed`; a person's mark never is.
- `acceptance_complete`: `accepted_by` and `accepted_at` are set together, on birth or by `transition()`.
- `agent_needs_a_person`: The agent's open or resolved mark carries `accepted_by`, the asker, because the person stood behind it by asking.
- `closing_complete`: closing goes through `transition()`, which sets `closed_by`/`closed_at` to the asker and clears them on reopening.

`apps/workspace/app/api/documents/[id]/annotations/agent.route.spec.ts` runs the
real service over a fake repository and checks the rows the agent's writes leave; `repository.integration.spec.ts` sets a born-open mark in
real PostgreSQL and finds the CHECK still refusing one with nobody behind it.

**The note.** Every change the agent makes to an existing mark posts ONE short
reply in that mark's thread, authored as the agent, from the `note` the model must
give („Erledigt: Die lichte Breite ist im Schnitt B-B mit 1,25 m kotiert.").
The service posts it in the same request as the change, so the two cannot
drift apart: a full thread refuses the change before it lands, a stale
`expectedStatus` is a 409 with no note, and a change that moved nothing posts
nothing. A mark the presenter looked up through `list` is changed only if its status
is still the one read (`expectedStatus`).

**Who is assigned.** The model never sees a user id, so `annotation-update` takes the
agent-only `assignee` as the person said it. The BFF resolves it against the
organization's directory among those who may write the document, as every
Zuständige must (`resolveAssignee`, `mayWriteDocument`): an exact name or address, then a first name or the start
of a name. None or several is a 422 naming the candidates, and the tool turns
it into a question.

**Who it says did it.** The agent's presence and replies are labelled the agent. The
person shown as `acceptedBy` or `closedBy` is the asker, which is correct: they
are accountable.

**By a box.** A person draws a box and asks the agent about it, on the canvas.

1. The canvas opens a conversation whose subject is the document, before the socket opens. The proxy only verifies a conversation that exists at upgrade time.
2. It sends the question with `focus_region` (page and normalized box) on the wire v2 `user_message`.
3. The agent looks at a server-side crop of exactly that box, from `look` with `region`. The crop is rendered from the screened Fassung, never from pixels the browser sends.
4. The answer streams into a card beside the box and can be kept as a mark.

A turn that ended is read by its outcome, never its phase alone
(`statusOf` in `use-canvas-ask.ts`): a refusal or a full queue is `declined`
(its words are the reason, never a mark to keep), a commissioned run is
`handedOff` to the chat, a cancel from elsewhere is `stopped`, and an answer
without words says the agent worked on the document instead. A question whose
server does not read its box or its thread target still goes; the canvas client
says what it went without (`onDegraded`, `canvasDegradations`), the card says
the agent answered about the whole document, and a thread answer that never
reached the thread is offered there to add by hand. Both fields travel only
while `WIRE_V2_ADDITIVE_FIELDS` is on, its default: the hello then names
them in `accepts`.

Mentioning the agent in a thread sends the same turn with `reply_in_thread`. The
prompt tells the model it was asked in that thread, and the model answers there
with `call_operation` `annotation-reply-create`: nothing is posted on its behalf. The turn runs without
restricted folders in scope, so its own research cannot keep the reply out.
Whether the browser or the server sends that turn is the next section's.

The canvas asks in the person's own thread about the document, `POST
/api/documents/{id}/thread` (`apps/workspace/bff/annotations/document-thread.ts`): its id is
uuid5 of the document and the person, created with the document as its subject
on first use, the construction `apps/workspace/bff/tasks/task-thread.ts` uses. The canvas, the
chat and a wake of the agent by the person's reply agree on it without a lookup;
the per-tab id the canvas used to keep in session storage is gone.

### Events wake the agent (ADR-0106)

People answer the agent where the work is, often with nobody's chat open. These
events wake it, and only these, by a rule people can read (ADR-0036):

| Event | Wakes the agent when | Trigger |
|---|---|---|
| A person's reply in a mark's thread | it addresses the agent (the composer's @agent mention, stored as `addresses_agent`) | `thread_mention` |
| A person's reply in a mark's thread | the mark is the agent's own `question`, still proposed or open | `thread_reply` |
| A person makes the agent the delegate on an open mark | always | `assigned` |
| A person takes over or dismisses the agent's mark | never | |
| A person rewords or deletes their reply | never: the wake was the posting's (above, „A reply its author takes back or rewords“) | |

`apps/workspace/bff/annotations/wake.ts` decides; the service enqueues the wake **in the
write's own transaction** (`insertAnnotationReply` / `updateDocumentAnnotation`
take a hook that runs in it), so a reply that rolls back leaves no wake. The
wake's id is uuid5 of the event (`wake-ids.ts`), which is its `agent_wakes`
row, its `bff_job_queue` job (`piloti_wake`) and the turn id: one event wakes
the agent at most once.

**Who it runs as.** The person whose act is the event: the replier, or the
person who delegated. The job (`apps/workspace/bff/annotations/wake-job.ts`) asks everything
again when it runs, because the queue can hold it: the person's pinned session
of today (`resolvePinnedRequesterSession`), the organization's switch, their
right to write the document, the mark, the caps. It writes the trigger into the
person's thread as a question row („Anna Berger in Anmerkung 4: „…““), resolves
the turn context for that session and thread (`apps/workspace/bff/turns/turn-context.ts`,
which refuses a spent budget), and opens the chat socket as an internal caller
with the signed envelope and `X-Chat-Mode: headless` (`apps/workspace/bff/turns/headless-turn.ts`).
The `user_message` carries `trigger`, `if_idle`, the mark's region with its
`annotation_id`, and `reply_in_thread`. The contract:
[`websocket-protocol.md`](../api/websocket-protocol.md#a-turn-an-event-woke-trigger--if_idle).

**What the socket answers.** `RUN_STARTED`: the job records `started` and
detaches, the turn persists itself, and reports how it ended (below). `busy` (another turn of that thread runs):
the job waits without spending an attempt (`notBefore`, 15 s doubling to
5 min, twelve times) and asks again under the same id. `duplicate_turn`: done.
A refusal (admission, the budget): recorded as `refused`. A wrong envelope is
retried by the queue and recorded as `failed` on the last attempt.

**Guards.** The agent's own replies never wake it. Only a person who may write
the document can reply, so only they can wake it. At most
`WAKE_MAX_PER_MARK_HOUR` wakes per mark an hour (6) and
`WAKE_MAX_PER_PERSON_DAY` per person a day (50), counted over the
`agent_wakes` rows at enqueue and again at claim. The WorkOS flag
`piloti-wakes`, an entitlement off by default. A wake held before the agent was
asked (a cap, the switch, rights lost, the mark gone, the delegation taken
back) has no trace, so it is on its row and in the audit trail as
`piloti.wake.suppressed`. One that started is `piloti.wake.started` there, and
every end, however it came, is one `piloti.wake.ended`: the turn's, or the
job's when it was refused or gave up before a turn answered, with the class of
its reason (`reasonKind`, the inbox's `variant` below)
(`apps/workspace/bff/annotations/wake-audit.ts`).

**With the switch off** the reply answers `wake: 'off'`, whichever rule met it
(an @agent, or an answer to the agent's own open Rückfrage with no @agent at
all), and the thread card asks the agent itself on exactly that answer, under the
turn id a server wake of the same reply would use (`wakeTurnId(replyId)`), so
the two could never both run. The server stays the authority: the card asks on
`off` and on nothing else. With it on the browser runs nothing, and the thread
reads the agent's work off the server. The inbox has no agent to ask, so a
Rückfrage answered from there would reach nobody: its row leads to the
Prüfansicht instead (`answerIn: 'review'`, below).

**The agent's work is the server's to say** (`apps/workspace/bff/annotations/agent-work.ts`).
Every mark's view carries `pilotiWork`, read off its newest wake, so everyone
in the room reads the same line, after a reload too:

| Newest wake | `pilotiWork.state` | The thread says |
|---|---|---|
| `queued` | `queued` | „{productName} ist dran · für Anna" |
| `started` | `working` | „{productName} antwortet … · für Anna" (a delegation says it in its chip) |
| `failed`, `refused`, for 6 h after it ended | `failed`, with `reasonKind` | why, by class (`workFailed.<class>`) |
| `suppressed`, for 10 min | `held` | that too many requests held it |
| `answered`, `stopped` | none | the answer is in the thread |

Every transition of a wake (started, ended, held at claim) tells the room
(`announceAgentWork`), so the line moves without a reload.

### How a woken turn ends

A woken turn has an end (ADR-0106, amended by ADR-0109). When the turn's
terminal is written, the chat socket posts its outcome once to
`POST /api/internal/turns/outcome`
(`apps/workspace/app/api/internal/turns/outcome/route.ts`). The BFF maps it to
the wake's final word (`wakeEndOf` in `apps/workspace/bff/turns/outcome.ts`):

- `answered` and `handed_off`: the wake is `answered`.
- `stopped` (the turn was cancelled): the wake is `stopped`.
- `refused` and `failed`, and a `RUN_ERROR` (it persists nothing): the wake is
  `failed`, with the reason.

The wake records `ended_at` when it reaches that word. A delegation is handed
back when its own turn ends, whatever the end was, and only while the mark is
still delegated by that delegation (`handBackDelegation`, a compare-and-swap on
`delegated_at`). A person who took the mark back and delegated it again in
between keeps the second delegation. A reply of the agent's never hands a mark
back.

The outcome is idempotent. A turn that is not a wake (a browser's), a
conversation that is not the wake's thread, and a wake that already ended
settle nothing, and the response says so. A wake still `queued` does end: a
turn that errors at once can report before the job has marked it started.

### Taking a delegation back stops its turn

Taking a mark back from the agent, or resolving, dismissing or deleting the mark,
is a person's change, and it ends what the delegation started
(`apps/workspace/bff/annotations/take-back.ts`, in the change's own
transaction):

- A wake still `queued` is settled `suppressed`, with the reason `taken back`,
  after the commit, so its job never starts a turn. The job checks again before
  it runs, and a delegation taken back or delegated anew since it was queued runs
  no turn.
- A wake that started gets a `piloti_wake_stop` job, queued in the same
  transaction, so a crash after the commit loses no stop. The job
  (`apps/workspace/bff/annotations/wake-stop-job.ts`) cancels the turn on the
  chat socket, as the person in the thread. The turn ends `cancelled` and
  reports `stopped` itself, so the job never writes the wake. A turn that is no
  longer running is a stop already done.
- The agent's own change in the asker's name stops nothing. When the delegation's
  own turn closes the mark, that turn is finishing, not being taken back.

Each wake a take-back (or a delete) stops is one `piloti.wake.stopped` in the
audit trail, as the person who took the mark back.

### The thread always hears back

A turn asked from a thread, whose model did not reply there itself, posts its
answer into that thread at the end, when the turn ended `answered`
(`packages/agent/src/agent/turn/annotation_reply.py`, posted by `post_fallback_reply` in
`apps/agent-host/src/agent_host/chat_turn.py`). It does so only when nothing
the agent did in that thread already spoke there, and only where everyone who
opens the document reads. The reply goes through the operation the tool uses, `annotation-reply-create` on the
agent's MCP door, as the person who asked; a thread without its document posts nothing.

### What the person hears

The inbox hears through `apps/workspace/bff/annotations/attention.ts` (ADR-0035).
An item about a mark opens the Prüfansicht at that mark (`markId` in
`apps/workspace/bff/sharing/registry.ts`):

| Item | When | For | Actionable |
|---|---|---|---|
| `piloti.work_done` | a woken turn ended `answered` | who mentioned, answered or delegated | no |
| `piloti.work_failed` | a woken turn ended `failed`, or the wake job was refused or gave up before a turn answered (a delegation, a mention or an answer) | who delegated, mentioned or answered | no |
| `piloti.asks_you` | The agent set a Rückfrage, or replied on its own open one | the mark's Zuständige, else the person its turn acted for | yes |
| `piloti.revision_checked` | The agent compared a new Fassung unasked and proposed marks on it ([ADR-0130](../adr/0130-piloti-notices-a-new-fassung.md)); anchored on the first mark. Written by nothing since ADR-0218; the rows kept still open | the person whose upload or link made the Fassung | no |
| `annotation.assigned_to_you` | a person made someone Zuständige of an open mark (setting it, changing it, taking over the agent's proposal that names one, or carrying it on to a replacing document), or the agent did for the person its turn acted for | the new Zuständige, unless they did it themselves | yes |
| `annotation.assigned_to_you`, variants `due` / `due_cleared` (`…_piloti`) | someone set, moved or cleared the date of an open mark whose Zuständige stays (a date that comes with a new Zuständige is their assignment) | the Zuständige, unless they did it, in the row they have for the mark | yes |
| `annotation.assigned_to_you`, variants `due_soon` / `overdue` | the daily reminder: the Frist is today or tomorrow, or it has passed (below) | the Zuständige, while they may open the document; once per reminder and date, the overdue one upgrading the same row | yes |
| `annotation.mentioned` | a person @mentioned someone in a mark's text (setting it, or a `body` that adds them) or in a reply | each person mentioned anew who may open the document, minus whoever wrote it, minus a Zuständige the same write made responsible (who has `annotation.assigned_to_you`) | yes |
| `annotation.activity` | a person or the agent replied in the thread | the mark's participants, minus whoever acted, minus whom the reply mentions (one row for one reply: the mention) | no |
| `annotation.activity` | someone resolved, dismissed or reopened a mark | the mark's author, unless they did it | no |
| `annotation.activity`, variants `created` / `created_piloti` | a person set a mark, the agent set marks for the person who asked for them, or a person took over the agent's proposal (`onMarksSet`; a proposal nobody took over tells nobody) | the document's people: who is Verantwortlich for it (ADR-0047) and who uploaded it, as for a new Fassung; minus whoever acted (for the agent, the person who asked or took it over), minus whom a mark already tells in its own row (its Zuständige, whom it mentions, whom the agent's Rückfrage asks) | no |

The author's `annotation.activity` row says `yours: true`: a reply or a move
on a mark they wrote answers them, so it reaches their devices as a result
(`InboxPushPolicy.yours`, on by default, like `mention.answered`), while the
thread's other participants hear it as activity (off by default). An
`annotation.mentioned` is pushed as the chat's `mention.requested` is
(requests): one rule for one gesture.

**Where it reaches them: the inbox and web push, not mail.** Every item lands
in the Postfach, and reaches the devices a person turned notifications on for
(ADR-0112, by category). The registry also states each type's mail policy
(`annotation.mentioned` and `piloti.asks_you` an hour unread,
`annotation.assigned_to_you` two hours), but no sender exists yet
(`apps/workspace/bff/inbox/delivery.ts`, ADR-0035): today nothing about a mark is mailed.
Those policies take effect the day the sender ships.

**Many rows at once are one notification.** A row folds its own occurrences
(twenty replies on one mark are one row and one push). Some news comes as one
row per mark instead: the morning's Frist reminders, „Alle übernehmen“ handing
every mark over again on the replacing document, a person handing out marks
one after another. `annotation.assigned_to_you` therefore folds its pushes per
person across marks (`fold` in its push policy, `apps/workspace/bff/push/fold.ts`): every
job of it waits `BURST_HOLD_MS` (5 s), a burst is the person's rows of the
type each within 5 s of the next (a row read meanwhile still links it), and
only the newest row's job sends, one counted notification for the rows still
news that the person may still see: „4 Anmerkungen für Sie“ over „1
überfällig, 3 heute oder morgen fällig“ (`buildFoldedPushMessage`,
`collaboration.inbox.types.annotationAssigned.pushFold`; each variant counted
under a part, `fold.parts` in the registry). That job sends even when its own
row was read before it ran: the rows before it left the telling to it. It
opens the Postfach, which lists them, and names no item; a burst of one is
told in its row's own words. Each burst's notification has its own tag, so a
later burst stands beside it. A row stamped in the milliseconds before the
newest job reads, and committed after, can start a burst of its own that
tells the earlier rows again (`apps/workspace/bff/push/fold.ts`). The inbox rows stay one
per mark.

`annotation.activity` folds the same way, so a colleague resolving fifteen of
the reader's marks one after another is one notification, „15 Neuigkeiten zu
Anmerkungen“ over „14 erledigt, 1 verworfen“, not fifteen
(`collaboration.inbox.types.annotationActivity.pushFold`; parts `reply`,
`resolved`, `dismissed`, `reopened`, and `created` for both new-mark variants,
which push as activity to whoever turned that on). Its rows reach a person
under two categories (their own mark's news as results through `yours`, a
thread they only take part in as activity), so a burst counts only the rows
the person's categories push (`readBurst` with `isPushWanted`): a newer row
they get no notification for would otherwise take the telling from the rows
before it, and nobody would tell them.

The participants are derived from the mark when something happens, never
stored as a list (`markParticipants`): its author (who set it, or for the agent's
mark who took it over or asked for it), its Zuständige, who delegated it to
the agent, every person who replied, and every person the mark's text or a reply
mentions (being asked into a thread is taking part in it). Whoever acted is left out, and for the agent that is the
person its turn acted for: on a wake, who woke it, who hears `piloti.work_done`
instead. When the agent follows up its own open Rückfrage, the Zuständige it asks
has the `piloti.asks_you` row and no second one. Every recipient of a
colleague's news must be able to open the document now, its folder included
(`mayOpenDocument`, `apps/workspace/bff/documents/may-open.ts`), the rule
that decides who may be mentioned; who may be made Zuständige must also be
able to write it (`mayWriteDocument`, above). A held upload (ADR-0086) opens
and is written there only for its uploader and the people who may review its
quarantine (`isQuarantineReviewer`), so nobody else is assigned, mentioned or
told about a document they would find missing. The note the agent writes
with a change it made for the asker tells nobody: the change told whoever it
concerns, exactly as the asker's own change would.

Each row reads as a colleague's sentence: what the agent did, to which mark in
which document, and what the reader can do now. The payload carries the
document's name (`subject`), the mark's number (`related`) and, as the excerpt,
what the mark says (the agent's question for a Rückfrage). Beside the excerpt of
an `annotation.mentioned` and of a reply's `annotation.activity` it carries
whom that text mentions (`mentions`, as the server kept them), and the row
draws them as the thread's chips (`MentionText`, the reader's own louder:
`InboxWorkspace` takes the reader's id from the page's session). Every excerpt
writes its `mentions`, `[]` where there are none, so a folded row never pairs
one quote with the last one's names. A row written before this, or a chat
mention (the chat keeps no names on the server), quotes plain text:

| Item | Title | Body |
|---|---|---|
| `piloti.work_done` | „{productName} hat Anmerkung 4 in „Grundriss EG“ für Sie bearbeitet“ | „Lesen Sie die Antwort im Verlauf der Anmerkung.“ |
| `piloti.work_failed` | „{productName} konnte Anmerkung 4 in „Grundriss EG“ nicht bearbeiten“ | why, and what to do (below) |
| `piloti.asks_you` | „{productName} hat eine Rückfrage an Sie zu Anmerkung 4 in „Grundriss EG““ | „{productName} wartet auf Ihre Antwort. Antworten Sie im Verlauf der Anmerkung.“; with `answerIn: 'review'` (below) „Antworten Sie in der Prüfansicht. Von dort erreicht Ihre Antwort {productName}.“ (`bodyInReview`) |
| `annotation.assigned_to_you` | „Miriam hat Ihnen Anmerkung 4 in „Grundriss EG“ zugewiesen“; variant `piloti`: „{productName} hat Ihnen für Miriam Anmerkung 4 in „Grundriss EG“ zugewiesen“; `due`: „Miriam hat die Frist von Anmerkung 4 in „Grundriss EG“ auf 24. Okt. 2026 gesetzt“; `due_cleared`: „… die Frist … entfernt“; `due_soon`: „Anmerkung 4 in „Grundriss EG“ ist am 18. Okt. 2026 fällig“; `overdue`: „… war am 15. Okt. 2026 fällig“ | „Sie sind dafür zuständig. Antworten Sie im Verlauf oder erledigen Sie die Anmerkung.“; with a date (`dueOn` in the payload) „Sie sind dafür zuständig, bis 24. Okt. 2026. …“; `overdue` says the Frist has passed and to agree on a new one |
| `annotation.mentioned` | „Miriam hat Sie in Anmerkung 4 in „Grundriss EG“ erwähnt“ | „Antworten Sie im Verlauf der Anmerkung.“; the excerpt is the text that mentions them |
| `annotation.activity`, variant `reply` | „Miriam hat zu Anmerkung 4 in „Grundriss EG“ geantwortet“, counted „3 neue Antworten zu Anmerkung 4 in „Grundriss EG“, zuletzt von Miriam“; the agent's reply „Neue Antwort zu Anmerkung 4 in „Grundriss EG““ | none: the newest reply is the excerpt |
| `annotation.activity`, variants `resolved` / `dismissed` / `reopened` | „Miriam hat Anmerkung 4 in „Grundriss EG“ erledigt“ / „… verworfen“ / „… wieder geöffnet“ | none |
| `annotation.activity`, variant `created` | „Miriam hat Anmerkung 4 in „Grundriss EG“ gesetzt“, counted „Miriam hat 15 Anmerkungen in „Grundriss EG“ gesetzt“; `created_piloti` „{productName} hat für Miriam …“ (Miriam asked for them, or took the agent's proposal over); a setter the directory no longer knows „{productName} hat 3 Anmerkungen …“, „Neue Anmerkungen in „Grundriss EG““ (`…NoActor`) | counted: „Die neueste ist Anmerkung 15.“; once the newest was deleted: „Eine der Anmerkungen wurde inzwischen gelöscht.“ (`bodyNoExcerpt`) |

**New marks fold per document and per who set them.** Every other row about
a mark folds on the mark; a new mark's row folds on the document and the
setter (`groupAnchor` `set:<variant>:<actor>` in `inboxGroupKey`,
`MARKS_SET_GROUP_ANCHOR`), anchored on the newest mark it tells about, so a
review of fifteen marks is one counted row whose link opens the review at the
newest. That mark wears no dot for it, and opening the document's review reads
it (above, „A thread with news“). A write of several at once
(the agent's batch) is ONE emission counting them all (`InboxEmission.occurrences`,
which the upsert adds to the stored count), so it is one row write and one
notification, not fifteen. Deleting the newest of them takes it out of the
row (`onMarkDeleted`): the row counts one less, quotes nothing and no longer
names it (no `related`), so it reads „Miriam hat 14 Anmerkungen in „Grundriss
EG“ gesetzt“ over „Eine der Anmerkungen wurde inzwischen gelöscht.“, and it
goes inert only once it counts none. Which marks a reader's row counts is not
stored, so the row is not re-anchored on the next newest: its link opens the
review with no mark selected, and deleting a mark that is not the row's anchor
leaves its count as it was. Every other row anchored on a deleted mark goes
inert.

The agent's proposals tell the document's people nothing: a proposal is nobody's
news until a person takes it over. Taking it over (`proposed → open`, or
reopening a dismissed proposal nobody stood behind, the moves that set
`accepted_by`) tells them then, as a mark the agent set for whoever took it over
(`created_piloti`, folded with the marks the agent set for them; `traceChange` in
`apps/workspace/bff/annotations/annotation-notifications.ts`), less its Zuständige, who hears
`annotation.assigned_to_you`.

`piloti.work_done` names what woke the agent as its variant; a delegation's end
(`assigned`) adds „Die Anmerkung liegt wieder bei Ihnen.“ Rows fold per mark
and their payloads merge, so every row names its variant, and a replied-to
mark is one counted row however busy its thread is (`titleRelatedMany` in
`apps/workspace/bff/inbox/item-copy.ts`). The agent's own rows wear its glyph,
drawn as a line like every other row's; a row a person caused wears that
person's face with the type's glyph in its corner.

The row acts on the mark (`anchor: 'mark'` on the type's entry in
`INBOX_TYPE_PRESENTATION`, from which the server's `MARK_ANCHORED_INBOX_TYPES`
is derived). „Zur Anmerkung“ opens the Prüfansicht at it and marks the row read;
on a row about several new marks („Anna hat 15 Anmerkungen gesetzt“,
`annotation.activity` with the variant `created` or `created_piloti` and a
count over one) it says „Zu den Anmerkungen“ (`inbox.mark.openMany`). The
link carries the Postfach's own address as `back`, and the Postfach keeps its
tab and its opened entry in that address (`tab=news|archived`, `item=<id>`,
`InboxWorkspace`), so closing the review comes back to the entry the reader left.
The row offers only what the reader can do, and the server says what that is:
every request on a mark (`annotation.assigned_to_you`, `piloti.asks_you`,
`annotation.mentioned`) carries `answerIn` (`InboxItemView`, decided in
`apps/workspace/bff/inbox/inbox-answer-places.ts` with `canWriteDocument`, once per document on the page):

| `answerIn` | When | The row offers |
|---|---|---|
| `row` | the reader may write the document | „Antworten“, which answers in the thread from the row, and on an assigned mark „Erledigen“ (`status: 'resolved'`, `expectedStatus: 'open'`, so a mark someone moved meanwhile is a `409`, not overwritten). The write waits for the undo window, as archiving a row does (`useUndoableArchive`, `ARCHIVE_UNDO_MS`): the row says „Als erledigt markiert. Rückgängig“ at once, and the PATCH goes when the window ends, the page is hidden or the row goes. „Rückgängig“ inside it lets go and sends nothing, so the request is still open and the list's re-read keeps the row; a write refused when it goes says the row's conflict (409) or failure words. The focus follows: „Rückgängig“ takes it from „Erledigen“, „Erledigen“ takes it back on an undo, and when the window ends with the write, the outcome line (`tabIndex -1`) takes it, since „Erledigen“ is not drawn again (`useFocusBackOnClose`). Under „Für mich“ the re-read after the write drops the row, outcome line and all; the list hands the focus to the row now at its place, or to the list when none is left, without scrolling, so a reader who scrolled on during the window stays where they read (`InboxList`, any row a refresh takes with the focus in it) |
| `review` | The agent's Rückfrage while events do not wake the agent (`piloti-wakes` off) | „Im Dokument beantworten“ in place of „Zur Anmerkung“: the thread card asks the agent with the answer, which a row cannot |
| null | the reader may only read the document (a mention reaches readers too), or the row is no open request | „Zur Anmerkung“ alone |

„Antworten“ opens the thread's own composer (`Composer`, `review/composer.tsx`)
in the row, gesture for gesture: Enter sends, Shift+Enter breaks the line,
Escape lets go, „@“ offers whoever may open the document, and the spark writes
@agent where the row says events wake the agent (`pilotiWakes` on the item,
`answerIn: 'row'` and the `piloti-wakes` switch on: the server answers it, as in
the thread). The reply carries whom it mentions and the @agent flag, so a
colleague asked from the Postfach is told as from the thread. Sent, the row
says so and names whom the server did not keep; a failure keeps the words in
the box and says the row's own failure. Sent or let go, the box gives the focus
back to „Antworten“ (`useFocusBackOnClose`, `review/focus-return.ts`).

Both writes go through the annotations' own client (`apps/workspace/bff/annotations/client.ts`),
the same writes the thread makes, so the settle rules above apply unchanged,
and the service checks the write again. An answer from the row that still
comes back `wake: 'off'` (a Rückfrage reached through another row) says that
the agent reads it only once asked with @agent in the Prüfansicht.

The notification offer the shell makes once as a toast
(`features/notifications/components/inbox-push-offer.tsx`) names the newest
request: a person („Anna hat Sie erwähnt …“, „Anna braucht Sie in {productName} …“),
or for `piloti.asks_you` the agent („{productName} hat eine Rückfrage an Sie …“), never
„Jemand“ for the agent's question.

Opening a mark reads its news. When a mark stays selected in the review for
`MARK_NEWS_SETTLE_MS` (`features/documents/hooks/use-unread-review-marks.ts`), the
reader's informational items anchored on it are read through
`POST /api/inbox/read { resourceType: 'document', resourceId, anchorId }`; a
mark stepped past with J/K is not, and only a mark whose dot says it has news
is read (`unread.has(id)`): a mark without one sends nothing. Requests stay
open: seeing a mark is not answering it. A read that found nothing changes
nothing, so it nudges no open inbox. A tapped
notification is read too: the service worker posts its item to the same route
before it opens the mark. The rows about new marks on the document are read
when its review opens (`marksSet: true` on the same route), not with the mark
they link to.

A failure says why. `onWakeEnded` classes the wake's stored reason with
`wakeEndReasonKind` (`apps/workspace/bff/annotations/wake-end-reason.ts`) and
stores the class as the item's `variant`; the row reads
`agentWorkFailed.variants.<class>.body`, never the stored reason, which is
English and meant for the audit trail:

| Class | Stored reasons | The body says |
|---|---|---|
| `budget` | `budget: …`, the agent's „LLM budget is exhausted“ | the usage budget is used up; whoever manages the organization raises it under Organisation → Nutzung & Budgets |
| `busy` | `gave up waiting: …`, the admission and fence refusals („send your message again in a moment“, „answers in progress“, „research jobs waiting“) | The agent did not get to it in time; ask again later |
| `access` | `rejected: auth_expired`, `rejected: conversation_mismatch`, `auth_error`, `token_expired`, `token_invalid` | The agent could not sign in on the person's behalf; ask again |
| `error` | anything else, `DEFAULT_FAILURE_REASON` included | the work broke off before there was an answer; ask again, or work on the mark yourself |

A stop makes no item, because the person stopped it; nor does a suppressed wake
(the person's own act, a rule or a cap held it). A wake the job ends without an
answer is told and handed back as a turn's end is (`wake-job.ts`), so a
delegated mark never keeps reading „{productName} arbeitet daran“ after a refusal. A
`piloti.asks_you` is resolved for everyone once any person answers in the
thread, and with `annotation.assigned_to_you` and `annotation.mentioned` for
everyone when the mark is resolved or dismissed, by a person or by the agent in
their name. An `annotation.mentioned` is resolved for its reader when they
answer in the thread: mentioning yourself tells nobody, and a colleague asked
in the same breath has not answered. A mention taken back (a `body` that no
longer names the person, or its reply deleted), with nothing else on the mark
naming them, turns their `annotation.mentioned` inert, its quote wiped
(`onMentionsWithdrawn`). Every other row still quoting a deleted reply counts
one less and quotes nothing (`onReplyDeleted`, above). A Zuständige
who is replaced, or removed, has their `annotation.assigned_to_you` resolved.
Deleting a mark turns every row about it inert, for everyone: none keeps a
link to it or a quote from it. A „15 Anmerkungen gesetzt“ row anchored on it
counts one less instead (above). Every inert write also sets the row's count
to 0, so a row revived later counts only what revived it.

A proposal the agent made (`piloti.proposal_waiting`, `apps/workspace/bff/proposals/attention.ts`)
is worded by what it changes, stored as its `variant`: a file operation by its
verb („{productName} schlägt eine Umbenennung vor“), a note („{productName} möchte sich eine
Notiz merken“), a change to the project context. Its excerpt names the files,
the note or the change, and its body says the proposal is in the chat and that
nothing changes until the person applies it.

### The daily Frist reminder

A mark handed to someone with a date used to say nothing when the date came.
Once a day the Zuständige of every open mark whose Frist is today or tomorrow
is reminded (`due_soon`), and of every mark whose Frist passed in the last
seven days (`overdue`), in the row they already have for the mark: `annotation.assigned_to_you`, folded
per mark, so the overdue reminder upgrades the earlier one and is never a
second row. Same type and same push policy as being handed the mark
(requests): it is the same request, coming due. It reaches the inbox and the
devices with notifications on, one notification per person for the morning's
reminders however many marks are due (above); the type's mail after two hours
unread waits for the ADR-0035 sender, like every other mail.

- **When.** At 06:45 in Vienna: the `frist-reminder` Hatchet task's cron names
  the zone (`CRON_TZ=Europe/Vienna 45 6 * * *`,
  `apps/workspace/bff/scheduling/tasks.ts`), so the engine keeps it on 06:45
  across daylight saving, and each run calls `enqueueDueReminders`. A day whose 06:45 run never ran is
  not caught up later; the next morning's reminder includes the overdue marks.
  A failed post retries in an hour, but never past the office's midnight: a
  retry that would fall on the next day waits for its 06:45 instead.
- **Where it runs.** The route (`enqueueDueReminders`,
  `apps/workspace/bff/annotations/due-reminders.ts`) finds the organizations with marks due
  (one grouped read under the platform scope, `listOrganizationsWithDueMarks`)
  and enqueues one `annotation_due_reminders` job per organization on the BFF
  job queue (ADR-0079), inside `withTenant` for its own lane, so one office's
  thousand marks never hold up the next office's handful. The job's id is uuid5
  of the organization and the office's day: a second post the same day (a
  restart, a second replica) adds nothing while that job is queued, running or
  dead. A finished job's row is deleted (migration 0104), so a post after it
  queues the day's job again, and the stamps (below) make that run tell nobody
  twice. When an organization's job cannot be queued (not a duplicate), the
  others are still queued and the route then fails, so the scheduler retries;
  what is already queued counts as `already`. Discovery takes at most 1000 organizations
  (`DUE_REMINDER_MAX_ORGANIZATIONS`), in an order that turns over with the day
  (a hash of the organization and the day), so the ones over the cap are a
  different set each day rather than the same tail for good; reaching the cap
  is a warning in the log. Not by the earliest Frist: discovery cannot see the
  stamps, so offices with long-overdue marks already reminded of would hold
  the head of the list every day.
- **What it reads.** A page of 100 marks per slice, by id from where the last
  slice stopped (`listDueMarksPage`): open, with a Zuständige and a date from
  seven days back through tomorrow (`dueWindowOn`, `DUE_REMINDER_OVERDUE_DAYS`),
  on an active document of the project or the Bürobibliothek that passed screening
  (`documentVisibleTo(SCREENED_ONLY)`: a held upload reminds nobody, as it
  tells nobody). Discovery reads the same window, so the first run does not
  remind of every Frist that ever passed, and an office whose only open marks
  are long overdue drops out of the daily discovery.
  `idx_document_annotations_due` holds exactly the rows the window ranges over;
  whether a read takes it is the planner's call.
- **Whom it tells.** The Zuständige, while they may open the document
  (`mayOpenDocument`, asked once per document a page holds), as every item
  about a mark is filtered.
- **Once.** The row records which reminder for which date it carries
  (`reminder: "due_soon:2026-10-18"`, `remindedFor`), and the job reads the
  rows first (`readGroupPayloads`): a second run, a retried slice or a
  restarted scheduler tells nobody twice, a date moved since is reminded of
  anew, and a read row that already says it stays read. Handing the mark to
  someone or moving its date clears the stamp (`reminder: null` in
  `onAssigneeChanged` and `onDueChanged`; the row's payload merges, so only an
  explicit null takes it off): a date moved 18→20→18, or a mark handed
  A→B→A, is reminded of again. A change the Zuständige makes themselves
  writes no row, and so leaves the stamp.
- **Observable.** Nothing calls a model, so nothing is traced to Langfuse. A
  finished job is one `annotation_due_reminders_sent` PostHog server event with
  its counts (`checked`, `due_soon`, `overdue`, `already`, `unreachable`,
  `failed`), the way the push job reports what it sent
  ([`posthog-events.md`](../observability/posthog-events.md)). A mark that could
  not be told is a warning in the log, and the next run tells it.

### The agent as the delegate

Work is assigned to people and delegated to agents (ADR-0105, the pattern
Linear ships). „An {productName} delegieren“ in the thread's menu (offered while the
switch is on, on an open mark) sets `delegated_by` and `delegated_at` and wakes
the agent; the mark keeps its assignee, and the thread shows „{productName} arbeitet
daran · für Miriam“. „Von {productName} zurücknehmen“ clears it without a wake, and stops the turn that
works it (below). The agent hands the mark back when the turn the delegation woke
ends, or when its wake was refused or gave up before a turn answered (a spent
budget, a busy thread), never by a reply of its own, and resolves it only when the person who
delegated asked for that; closing the mark ends the delegation. The agent cannot
delegate to itself.

The trace carries `turn_surface` and `focus_region_viewed`
([`docs/observability/langfuse.md`](../observability/langfuse.md)).

## In the chat

Whatever the agent did on a document in a turn comes back as one
`canvas_activity` card ([cards.md](cards.md#current-card-types)): marks
proposed (`proposed`) or set on request (`created`), changes (`changed`, each
field before and after, and the note), deletions (`deleted`) and replies. It
is the way from the chat onto the canvas and back. The card is a window onto
the change record (`agent_changes`), not a copy of it: its turn's rows are read
when the card is first seen, and again whenever one of its marks changes, so
every reader sees the same state. The card's own copy is only the fallback for
an answer older than the record. Its actions:

1. Each proposed mark carries „Übernehmen" and „Verwerfen". The answer goes
   through the same typed client the canvas uses, and is stored on the message
   per mark. Before a take-over the card reads the mark again: the API lets a
   discarded mark be opened again, so a 409 alone would not stop it reopening
   one a colleague just discarded.
2. „Im Dokument zeigen" puts the document in the peek beside the chat (the
   preview store) and writes `review=1&mark=<id>` onto the chat's own URL with
   `router.replace`. The view beside the chat opens with that mark selected
   (above, „The address of a mark"); closing or putting the document aside
   takes the params off (`MarkLinkRelease`, `components/mark-link-release.tsx`)
   and leaves the conversation where it was. On the chat the link never carries `doc`,
   because there `doc` is the subject of an ask. A copied link
   (`doc=…&review=1&mark=…`) still works: the chat opens that document
   beside it, leaves the composer alone, and drops `doc` once the document has
   closed and `review` is off. Off the chat the card goes to Dateien with
   all three params.

3. A change carries „Rückgängig“ while the record says it can be undone. The
   card reads its turn's rows from `GET /api/conversations/[id]/messages/[messageId]/changes`,
   and the button calls `POST /api/piloti-changes/[id]/undo`. The undo is a
   compare-and-swap run as the person who clicks, through the annotations
   service's own rules (`apps/workspace/bff/changes/service.ts`, the inverse
   in `apps/workspace/bff/changes/undo.ts`). It runs only while the mark is
   still as the agent left it, so a colleague's later move is never undone: the
   answer is `409 moved-on`, and the card says where the mark stands. Undoing a
   change that is already undone answers `409 already-undone` and shows who did
   it. A mark the agent set open for the asker is taken back by deleting it, which
   the person it was set for may do like their own mark (`mayDeleteMark`), but
   only while nobody but the agent has written in its thread: deleting the mark
   would delete a colleague's answer with it. A reply the agent posted for a person
   is deleted the same way, while its text is still what the agent wrote
   (`deleteReply`). Undoing a mark the agent proposed dismisses it, and that is
   scored once, as the dismissal. Taking a proposal over or dismissing one has
   no way back, as before.
   A deleted mark is set again from what the change recorded, and resolved again
   if it was; it comes back with a new number and without its thread. An answer
   older than the record keeps its own copy of the
   changes, and undo there still replays that copy after reading the mark again.

   Each decision on the agent's work also posts one `piloti-decision` score on the
   trace of the turn that produced it (`apps/workspace/bff/langfuse/decision-score.ts`;
   the catalogue is in [`langfuse.md`](../observability/langfuse.md)): a proposed
   mark taken over (`accepted`) or dismissed (`dismissed`), and an applied change
   undone (`undone`). The score says what was decided, never by whom; the
   audit trail says who: who undid it (`piloti.change.undone`), and who took
   over or dismissed a proposed mark (`piloti.mark.decided`,
   `apps/workspace/bff/annotations/mark-audit.ts`, one per mark, the live
   card's batch included, since it sends the same PATCH per mark).

## The export: Anmerkungen as a file

A review ends outside the app: as the Protokoll of a Jour fixe, or sent to the
client or a consultant. „Anmerkungen exportieren“ under the Anmerkungen in
the document's Details, and in the guest review's ⋯ menu
(`features/documents/components/review/review-export-menu.tsx`), downloads one.

`GET /api/documents/[id]/annotations/export?format=pdf|docx|md&scope=open|all&revision=current|all&includeProposals=1`
(`apps/workspace/bff/annotations/export.ts`; the query and the link in
`export-request.ts`, shared by the route and the menu). The defaults are a PDF
of the open marks.

**The Fassung narrows the record, never the work** (`selectMarks`). A mark
still open is in every Protokoll whichever Fassung it was set on, and its entry
names that Fassung: Index C arriving the day before the Jour fixe does not
answer the marks on Index B, and a default that dropped them would drop exactly
the points the meeting is for. `revision=current` leaves out what was CLOSED on
earlier Fassungen; `revision=all` takes that in too. So the menu offers the
Fassung only under „Auch erledigte“: with „Nur offene“ it would change
nothing. This was chosen over defaulting the menu to „Alle Fassungen“ whenever
an earlier Fassung has a live mark because it holds on every path (the bare
link, a copied link, any other client of the route) rather than only in the
menu, and it does not pull an earlier Fassung's closed marks into a Protokoll
nobody asked them for. The cover says what is in it: „aktuelle Fassung“ only
while nothing from an earlier one came along, else „alle Fassungen“ (open
only) or „aktuelle Fassung, dazu Offenes aus früheren Fassungen“.

**Who may have it.** Whoever may list the marks: the service reads the document
with `getAccessibleDocument(…, 'read')` and the marks through `listAnnotations`,
so a held upload, a document in a folder closed to the reader and another
organization's document are 404, as they are for the Prüfansicht.

**What it says.** A header: the document, „Fassung 3 von 5 · Stand vom …" (the
published version's number among the document's versions, and the day it was
filed), the project, the selection, when and by whom it was exported. Then one
entry per mark, by number: „Nr. 4 · Seite 2 · Mangel · offen", who set it („von
{productName} gesetzt · für Anna" for a mark the agent set that a person stands behind),
who closed it, the text, Grundlage, Zuständig, Termin, the Fassung it was set on
when that is an earlier one, and the thread (author · date: text, the agent's
replies as „{productName} · für Anna"). The agent's proposals that nobody took over are
not the office's: they are left out, or with `includeProposals=1` listed after
the marks under „Vorschläge von {productName}, nicht geprüft". Dates are on the
office's calendar (Europe/Vienna).

**How the three files are made.** The Protokoll is built once as the answer
export's `DocBlock`s and handed to the renderers that already exist: `renderDocx`
(`apps/workspace/bff/answer-export/docx.ts`), `BlocksDocument` (`apps/workspace/bff/pdf/blocks-to-pdf.tsx`,
with its cover page), and `blocksToMarkdown` in `export.ts`, the only new
writer, which escapes what a person typed so it stays text
(`apps/workspace/bff/text/markdown-escape.ts`, shared with the E-Mail-Verlauf renderer). No dependency was
added. A PDF whose layout cost passes `MAX_MARKDOWN_PDF_CHARS` is refused (422)
before react-pdf blocks the event loop; Word and Markdown have no such bound.
There is no thumbnail of the marked place: the BFF has no page rasterizer, so
an entry names its page.

**The trail.** Each export is the audit event `document.annotations.exported`
on the document: format, scope, Fassung, whether proposals were included, and
the counts, never a name or a word of the marks. A download is also the
browser's `report_exported` with `kind: 'annotations'` and the format, the
trigger of the CSAT survey the answer and the model's Raumbuch exports fire. Nothing
calls a model, so nothing is traced to Langfuse.

## The review meeting and its minutes (ADR-0212)

The export above is a file of the marks. The review meeting is the round of
ADR-0210 settled in a room, and its minutes are a record of what it decided.
Everything lives in `apps/workspace/bff/review-meetings/` (migration 0300).

**Switched off.** The meeting and its minutes sit behind the entitlement flag
`review-meetings`, and inviting people into a round behind `review-invites`
([workos-provisioning.md](../deployment/workos-provisioning.md#6-feature-flags-native-workos-product)).
Both are off until an operator targets an office: the review list answers
`canMeet` and `canInvite`, the panel and header offer neither without them, and
the routes refuse with 403. A guest's link is minted only with `review-invites`;
one already out can still be listed and withdrawn.

**Starting.** "Start meeting" in the panel's foot asks for the sheet set and who
is here (`GET …/review/meeting/proposal`: every sheet of the project with an
open round, and everyone in those rounds), then `POST …/review/meeting` with
`documentIds` and `present`. The starter is always present. A second meeting on
a sheet already walked by a running one is a 409; one left running for a day
counts as ended.

**Office only while outsiders are present.** `isOfficeOnly` (`walk.ts`) is an
item shared with no guest and neither raised nor held by one. While anyone
external is marked present (`hidesOfficeOnly`), `useReviewMeeting().shows`
leaves those items out of the sheet, the list and every count, and the server
refuses to record one. The bar counts them instead: `walkOf` gives the position
in the whole set ("2 of 7 in the set"), how many office-only items it passed
over ("2 skipped so far") and how many this sheet holds ("8 on this sheet"), and
the next sheet's first item. Who is present changes from the header
(`PATCH …/review/meeting` with `present`); `end: true` ends it.

For a reader who may hold meetings, a sheet's marks are listed only once its
meeting state is read (`settling` in `useReviewMeeting`), so none flashes on a
shared screen. Until then the review reads as loading, and the plan's tools wait
with it. The newest read that succeeds decides; the marks are listed as with no
meeting only when every read of the sheet failed. A change to the meeting
(start, who is present, end) outdates the reads still on their way when it
answers and reads the meeting again, as recording an item does. Starting,
changing and ending a meeting announce `annotations.changed` with no ids on
every sheet the meeting walks, and every other screen on those sheets reads the
meeting again; so does a screen whose room connection or tab comes back
(`useReadOnReturn`, shared with the list). Coming back to a sheet reads
its meeting state again.

**Recording.** `POST …/review/meeting/records` keeps the decision, who acts and
the due day of one item in the running meeting (one row per item and meeting,
the later replacing the earlier). Who acts and the due day go onto the item
through `updateAnnotation`, so the holder, the new assignee's inbox and the room
follow as for any assignment; recording a suggestion accepts it, and `close`
resolves the item ("Close, no change") or dismisses a suggestion. The row then
reads "Decided 4 Dec · Anna Berger fixes" until the item moves on
(`recordedLine`).

**Minutes.** `GET …/review/minutes` drafts them as they would read now:
`minutesOf` lists every live item of the round with its decision (the words
recorded, closed, discussed, raised in the meeting, or not discussed), who acts,
the due day and the status; the revision's changes (one asked for answers its
item, one nobody asked for says who noted it); the readings; the distribution
and the responses of the round. `POST …/review/minutes` saves the office copy
as a snapshot with the chosen contents and distribution (`send` records who
sent it when). `GET …/review/minutes/[minutesId]?copy=office|external` reads
saved minutes as one copy, `…/bcf` as BCF 2.1. The external copy is always
derived by `composeMinutes(…, 'external')`: no office-only item, change or
reading, and a line saying how many it left out.

**The page.** `/app/minutes/[documentId]` (`?minutes=` for saved ones,
`?view=print` for both copies side by side) renders the paper
(`features/documents/components/review/meeting/minutes-paper.tsx`) black on
white whatever the theme, pins by number on the sheet's thumbnail, a dashed
ring for an agent's suggestion; the header and the side panel are hidden in
print and each copy prints on its own A4 page.

## Offene Punkte: a project's open marks

A Jour fixe is held per project, not per document. The Prüfansicht answers
what is open on one sheet, and the Postfach what is waiting for one person;
neither answers what is open in the project. **Offene Punkte** does:
`/app/projects/[id]/files/open-points`, reached from the Dateien header beside
the Papierkorb (on a phone from its ⋯), lists the live marks of every
document of the project, grouped by document. Above them, under „Aus Chats“,
stand the open points handed over from an answer, which are on no document
(`issues` in the same response, on the first page only; ADR-0228).

**Why a page under Dateien and not a project section.** A section is a rail
entry, a palette command, a `g` shortcut and a tour stop
decision (`components/shell/project-sections.ts`). Open
points are a view of the documents, so they stand where the Papierkorb
stands: a page of the Dateien section with its own address, which a Jour fixe
can bookmark, and the Dateien tab stays lit on a phone. The rail carries no
counts but the Postfach's, so the page has no count in the navigation.

**What is listed** (`GET /api/projects/[id]/annotations`,
`listProjectAnnotations` in `apps/workspace/bff/annotations/project-marks.ts`). The project
gate first (`requireProjectAccess(…, 'project:view')`, as the Dateien listing
asks it). Then one query (`listProjectAnnotationPage`,
`project-repository.ts`) joins `documents` and narrows them exactly as the
listing does: the project's shelf, active documents only (an archived one has
left the working set), outside every folder hidden from the reader
(`getHiddenFolderIds`, the Papierkorb included) and
`documentVisibleTo(reader)` with the reader from `shelfReaderFor`, so a held
upload's marks are listed for its uploader and its reviewers and nobody else.
The function composes the predicate itself, so
`document-visibility.spec.ts` holds it without an allowlist entry.

The filters: `status` (`open` by default, `proposed`, or `all-live`),
`assignee` (`me` or a user id) and `due`: `overdue` is a Frist before today,
`soon` today through seven days ahead (`DUE_SOON_DAYS`, the week to the next
Jour fixe), both on the office's calendar as the daily reminder counts. The
page is ordered by the document's shown name, case-folded by Postgres, then
the number (`order=document`), or by Frist with the marks without one last
(`order=due`). It is keyset-paged: at most 100 rows a page, 50 by default, and
the cursor carries the last row's keys as Postgres wrote them, opaque on the
wire and refused (400) when it is not one the service wrote.

**One view.** Each row is the view a document's own list carries: the list
projection (`documentAnnotationViews` in `annotation-views.ts`, which
`listAnnotations` uses too) runs per document of the page, with what this
reader may do on that document (`canWriteDocument`, so `canEdit`,
`canDelete` and `carryTarget` are that document's), plus `documentName`. The
organization's directory is read once per page.

**The page** (`features/documents/components/open-points/`). Each row is the
review list's row (`MarkRowContent`, `review/mark-row.tsx`, which the
review's own list wears too), here a link into that document at the mark:
Dateien with `doc`, `review=1` and `mark` (`reviewFilesHref`), which the
view answers with the mark selected, and `back`, this page's address with its
filters, so closing the document returns here (above, „The address of a
mark“). Each document's heading opens that document („„{name}“ öffnen“). The filters
are „Zuständig: Alle | Für Sie“ (`isForReader`, the review's word) and „Frist: Alle | Überfällig | Bald“, kept in the
page's address (`assignee=me`, `due=overdue|soon`); a change replaces the
address with `window.history.replaceState`, which Next's App Router follows
(`useSearchParams` reads it, an `ACTION_RESTORE` with no server request),
where `router.replace` rendered the page on the server again for a filter
click, and reads the first page again through the typed client
(`listProjectAnnotations` in `client.ts`), and a later page is read at the foot
of the list (`LoadMore`). The server reads the first page for the first paint.
The list is read again, quietly, on mount (Back from a review restores the page
with the server's first page as it was, before the reader closed the marks they
went to) and when the tab returns to view (`useProjectMarks`); that read covers
as many marks as are shown, up to a page's most. A failed read says so with
„Erneut versuchen“. `/dev/open-points` previews it over fixtures.

**The Protokoll** (`GET /api/projects/[id]/annotations/export`,
`project-export.ts`). „Offene Punkte exportieren“ on the page asks only the
format: what is in the file is what the filters show. The export reads the
marks page by page through `listProjectAnnotations`, so exactly what the
reader's list shows, sorts each document's into the office's marks and
the agent's proposals with `selectMarks`, and writes each entry with the
document Protokoll's own `entryBlocks` under a heading per document; the files
come from the same `renderProtocol`. Past 1000 marks
(`PROJECT_PROTOCOL_MAX_MARKS`) it is refused (422 `too-many-marks`) rather
than cut. The download goes the document Protokoll's way (`downloadFetched`
in `apps/workspace/bff/browser-download.ts`, which `ReviewExportMenu` and the answer's Word
export use too). Each export is the audit event `project.annotations.exported`,
with the filters and the counts and never a name or a word of the marks; a
download is also the browser's `report_exported` with `kind: 'open_points'`
and the format, as the document Protokoll's is. Nothing calls a model, so
nothing is traced to Langfuse.

**Filed in the project.** „Im Projekt ablegen“ in the same menu
(`ProjectProtocolMenu`) files that Protokoll, with the filters on screen, into
the project root, the way a document's Protokoll is filed (below): the export,
then the upload door (`fileProtocol` in `protocol-filing.ts`, which takes the
export's link, so both menus share it), named „Offene Punkte – <Projekt> –
<the office's day, YYYY-MM-DD>“ (`openPoints.export.filedName`). It is offered
where the reader may upload to the root, the check the upload makes
(`canWriteFolder(…, null)`, read by the page), and the project is not closed.
The root is where every member reads, and the Protokoll quotes the marks of
every document it lists: a point on a document in a folder not every member
may read, or on an upload still held back, would reach people who may not open
that document. So the list's first page says whether the whole selection
(every page, the filters applied) touches such a document (`restricted`,
`selectionReachesRestrictedDocuments` over `getRestrictedFolderIds` and the
screening hold, one bounded read), and while it does the item stays in the
menu, withheld, with why under it („Nicht möglich: Einige Punkte stehen auf
Dokumenten, die nicht alle im Projekt öffnen dürfen …“). A filter that leaves
those documents out makes it available again. Filing the project's Protokoll
into a restricted folder instead was not taken: which folder would be
narrow enough for every document it quotes has no one answer, and the root
with this refusal is what the reader can predict.

**Filed as a document.** „Im Projekt ablegen“ in a document Protokoll's menu
(`ReviewExportMenu`) files the export, with the menu's choices, into the project
(`features/documents/lib/protocol-filing.ts`). It is offered on a project's
document, not archived and not in a closed project, to a reader who may write
the document's folder: the review's `canAnnotate`, which is
`getAccessibleDocument(…, 'write')` and so the folder's write (ADR-0088), the
right the upload asks for too. Filing sends no PostHog event: it is neither a
file taken out of the app (`report_exported`) nor a person bringing files in
(`document_uploaded`), and the server's `document.uploaded` audit event
records it.
It composes two existing doors in the browser and adds none (ADR-0055): the
export above, then the project's upload, `POST /api/documents/upload`
(`uploadDocument`), the door every person's file goes through, so the
person's rights, the folder's access per role, name screening, the quota, the
ingest and the `document.uploaded` audit event all apply as to any upload. Not the chat
draft card's „Ins Projekt ablegen“ (`POST /api/conversations/{id}/draft/file`):
that door files a text the agent wrote in a conversation's working directory
through `fileGeneratedDocument`, which marks the bytes as machine-written and
keeps them out of the index. A Protokoll is the person's record of the office's
marks; filed through the upload it is theirs, and it is read like any other
file. The file goes into the folder of the document it is about: a Protokoll of
a document in a restricted folder quotes what only that folder's readers may
read. Its name is „Anmerkungen – <document's name without extension> – <the
office's day, YYYY-MM-DD>“ (`protocolFilingStem`, Europe/Vienna); a PDF, or
Word when the export refuses the PDF as too long. A second filing on the same
day carries the same name into the same folder, and the upload door makes it the
next Fassung of the first (ADR-0054's same-name re-upload); the same bytes again
are `unchanged` and write nothing. A name another document holds under another
restriction is the upload's `name_taken` 409, said as such. The toast says
which („Abgelegt als …“, „Als neue Fassung von … abgelegt“, „liegt schon so im
Projekt“) and opens the filed document in Dateien (`documentFilesHref`). Offered
where the document is a project's (not the Bürobibliothek), the reader may manage
it, and the project is not closed (`protocolFiling`, `document-view/view-details-content.tsx`).

## Guests by link (ADR-0214)

Someone outside the office (a structural engineer, an MEP planner, the client)
comes into one sheet's review by a link, with no account. They see what is
shared with them, what they raised and what waits on them. Of any other item
they see only the change it carries, if any. Nothing office-only leaves the
server. Why it is built this way:
[ADR-0214](../adr/0214-a-guest-comes-into-one-sheets-review-by-a-link-whose-token-is-stored-only-as-a-hash.md).

The office side, for whoever may write the document:

| Method | Route | What it does |
|---|---|---|
| `GET` | `/api/documents/[id]/review/guests` | The sheet's links, newest first, with `state` (`active`, `expired`, `revoked`), end and last visit; paged by `limit` and `cursor`. Never a token |
| `POST` | `/api/documents/[id]/review/guests` | Makes a link for a guest (found again by `email`) and adds them to the open round. The answer's `url` is the whole link, this once |
| `DELETE` | `/api/documents/[id]/review/guests/[linkId]` | Withdraws a link; an open session ends with its next request |

The guest side. The door is `GET /g/<token>` (rewritten to
`/api/guest/enter/<token>`). It sets the `review_guest` cookie, scoped to
`/api/guest`, and redirects to `/g`. Every other route is a `guestApiRoute`:

| Method | Route | What it does |
|---|---|---|
| `GET` | `/api/guest/session` | Who the guest is, the one sheet, whether the round is open |
| `GET` | `/api/guest/review` | The round as the guest sees it |
| `POST` | `/api/guest/review/visit`, `/api/guest/review/response` | Records a visit; gives the guest's response to the revision |
| `GET` | `/api/guest/review/file` | The sheet's PDF |
| `GET`, `POST` | `/api/guest/review/items` | What the guest may see; raises a correction, question or note to the office |
| `GET`, `PATCH` | `/api/guest/review/items/[annotationId]` | One item; marks done, takes back, sends back or confirms |
| `POST` | `/api/guest/review/items/[annotationId]/replies` | A reply on an item the guest sees in full |
| `POST` | `/api/guest/review/items/note` | Notes changes |

The page is `app/g/page.tsx`. It renders the office's review through
`ui/features/documents/components/review/guests/`, with a fetch router
(`ui/features/documents/lib/guest-review/guest-routes.ts`) that sends the document's
review calls to the guest API and answers every other `/api` call with a 404 in
the browser.

## Marks on a building model, and BCF

The plan and its decisions: [`roadmap/bcf.md`](../roadmap/bcf.md). A mark on a
building model is the same Anmerkung as one on a drawing, with the same number,
kind, status, Zuständige, Frist, thread, inbox row and Protokoll. Only its place
differs.

**The anchor** (migration 0304). `document_annotations.anchor` is `page` or
`view`. A `view` mark is a point on page 1 (CHECK
`document_annotations_view_is_a_pin`), and page 1 is the picture of its view, so
every list, count and export that reads marks by page and box reads a model
mark without a branch. Its place is a row in `annotation_viewpoints`, shaped as
a BCF viewpoint and never changed once written. The row holds:

- a perspective or orthographic camera. A caller may leave the camera out
  when the view selects at least one element (migration 0305), and the server
  then stores the camera that frames those elements (below). A view stored
  without one before that change gets it from the backfill;
- up to 6 clipping planes;
- up to 500 selected GlobalIds;
- default visibility with up to 2000 exceptions;
- up to 16 colourings;
- a pin;
- a JPEG or PNG snapshot of at most 1500 px and 1.5 MB.

All of it is in IFC world coordinates: metres, Z up. It is never stored in the
viewer's shifted render frame, because a camera stored there lands kilometres
away in another tool. The wire is `bff/annotations/viewpoint-wire.ts`, which
the CHECKs mirror. A mark can gain views (`origin` `captured`, `imported` or
`carried`) and never loses one. The newest is the one shown, and the list
carries only its summary (`viewpoint`: selection count, a section or not, a
picture or not).

**Setting one.** `POST …/annotations` with `viewpoint` makes a view mark. The
document must be a building model (422 `not-a-model`), and the mark must be a
point on page 1 that is not a finding (`checkViewpointAnchor`). A model takes
no mark on a page, which no viewer could place (422 `model-needs-view`). A view
without a camera is framed on its selection, so every GlobalId it names must be
in the ready model (422 `unknown-elements`, `model-not-ready`). The server
gives it the camera at create time: `frameBox` (`view-frame.ts`) looks from the
south-west and above, in perspective with the viewer's 45° field, at the
standoff that keeps every corner of the selection's box on screen with the
viewer's Frame Selection slack (1.2). The box is the union of the elements'
boxes in `bim_elements.bounds` (migration 0307), which the model's reading
takes from the same geometry kernel the viewer draws with
(`bim/element-bounds.ts`). A model read before those boxes were stored
(`bim_models.bounds_read` false) gets them from its stored source the first
time a view on it is framed (`bim/model-bounds.ts`). When none of the
selected elements has a shape, the view frames the whole model, and a model
with no shape at all refuses the view (422 `nothing-to-frame`). All of this is
`placeMarkViews` (`view-place.ts`), and the viewpoint is inserted, with its
camera, in the mark's own transaction. The picture follows with
`PUT …/annotations/{annotationId}/viewpoint/snapshot`. Only whoever set the
view or the mark may add it, and only once: a second is 409. The server checks
the file type, the dimensions and the size itself (`admitSnapshot`). Reading a
view: `GET …/viewpoint` (`?id=`, `?all=1`) and `GET …/viewpoint/snapshot`; a
picture asked for by `?id=` is cached as immutable, the newest one is not. The
bytes live under `org/<org>/annotation-viewpoints/<document>/`, one object per
attempt, and are discarded with the mark.

**One door for every caller.** A person's viewer captures the camera, the
section and the picture. An agent sees no screen, so it names the elements it
found in the model and leaves the camera out. The outside agent calls
`annotation-create` with that `viewpoint`. The agent in the product calls
`annotation_create` with `elements`, which its presenter turns into the same
`viewpoint`, and the same route runs the same `placeMarkViews` and
`insertMarkViews` as the person's create. There is no
second path for the agent. Such a view is stored with the camera the server
framed and has no picture until someone sets a new view; the pin stands on the
elements' centre. A view that still has no camera (stored before the server
framed views, and not yet backfilled) opens in the viewer at the same camera:
`restoreViewpoint` (`ui/features/bim/lib/viewpoint.ts`) runs the same
`frameBox` on the same elements' boxes, so server and viewer cannot disagree.

**The backfill.** `bun run frame:camera-less-views` (from `apps/workspace`,
after `bun run build:jobs`; `workers/frame-camera-less-views.js`, run once
after the release that frames views on the server) gives every stored view
without a camera the camera `placeMarkViews` would give it
(`view-backfill.ts`). It is idempotent: a second run finds only views on a
model without shapes, and prints the counts.

**Carrying one.** A view mark carried to a new Fassung, in place or to a
replacing document, gets a new view (`origin` `carried`, `carried_from_id`)
written in the carry's own transaction: the same camera and planes, and only
the GlobalIds the new model still has (`viewpoint-carry.ts`). The earlier
picture is copied until someone sets a new one. A model still being read
refuses the carry (422 `model-not-ready`). A mark carried to a replacing
document keeps its BCF topic (`source_topic_guid`, else the earlier mark's id),
so a file that comes back finds it there, unless that document already holds
the topic.

**BCF out.** `GET /api/documents/[id]/annotations/bcf?version=2.1|3.0&scope=open|all`
(`bcf-export.ts`, the codec in `bff/bcf/`) writes one topic per view mark. A
proposed mark stays out. What each mark field becomes:

- The topic `Guid` is the mark's id, or the Guid it came in with.
- Each reply becomes a comment under its own id, or under the Guid it came in
  with, and keeps its imported author and date.
- Every view goes out oldest first, each with its picture.
- People are written as their email.
- The kind and the status are written in our words. 3.0's `extensions.xml`
  declares them.
- `Header/File` names the model's IfcProject.

Every file of a full export is validated against the buildingSMART XSDs with
libxml2's schema check, built to WebAssembly (`xmllint-wasm`, in
`bff/bcf/write.spec.ts`), so it runs the same everywhere and needs nothing
installed. 2.1 allows a field of view only
from 45 to 60 degrees, so a wider camera goes out clamped to fit, and 2.1 has
no aspect ratio, so a reader takes 16:9. Every view carries its
camera in both versions: a view not yet backfilled is framed for the file the
same way, and only a view on a model without shapes, which has no camera to
give, stays out of the file. The download is audited as
`document.annotations.bcf_exported`.

**BCF in.** `POST` on the same route takes a `.bcfzip` or `.bcf` of 2.0, 2.1 or
3.0, up to 64 MiB (`bcf-import.ts`), either as the form's `file` or as
`sourceDocumentId`, a BCF document of the model's own project
(`bcf-source.ts`). That document is read with the caller's own read right
(`getAccessibleDocument`, so a document the caller may not see is a 404), and
refused when it lies in another project or none (`other-project`), is no BCF
file (`not-bcf`) or is held by the screening (`held`). Both inputs go through
the one importer. A BCF file is a project file under the IFC models flag
(`MODEL_UPLOAD_EXTENSIONS`), by upload and as a mail attachment; dispatch
stores it without reading it (`stored`), and its preview offers the import onto
one of the project's models (`BcfFileActions`). The archive is hostile input. The reader
walks the central directory before it inflates anything, bounds the members,
their sizes and their paths, and parses the XML without a DTD. Each import is a
`bcf_imports` row, which an imported mark or reply names. A topic is matched by
its Guid against a mark's id or `source_topic_guid` (unique per document), and
then one of four things happens:

- A topic already here gains the comments it lacks, matched by comment Guid
  (`source_comment_guid`, unique per mark), and the views it lacks. It takes
  the file's resolved or dismissed only when the file changed the topic after
  our last change (its `ModifiedDate` or its newest comment, whichever is
  later). A view the file adds becomes the mark's current one. A file never
  reopens a mark: the other tool most likely never saw it closed, and whoever
  wants it open reopens it here. Otherwise, and when the status change fails,
  the import keeps ours and says so (`statusKept`). This is the round trip:
  importing our own export changes nothing, and importing it after a
  colleague's comment and a closed status adds exactly those.
- A new topic with a view becomes a mark. GlobalIds the model lacks are taken
  out of the view and counted (`missing`). A foreign word is mapped to the
  nearest of ours, and the file's own word is reported (`type`, `status`).
  The mark keeps the topic's `CreationAuthor` and `CreationDate`
  (`source_author`, `source_date`) and every word it could not take as the
  file had it (`source_words`: type, status, an assignee not in the office, an
  unreadable due date). Its opening message shows them as „Name (BCF)“ with a
  line „In the BCF file: …“; an export writes them back as the topic's author
  and date, and a carry takes them along.
- A viewpoint without a camera that selects elements is a view framed on them,
  stored with the camera the server frames; one that selects none, or none the
  model has, is no view.
- A topic without a view is skipped as `no_view`.
- A Guid twice in the file is skipped as `duplicate_in_file`.

A file brings at most 500 topics (422 `too-many-topics`) and, per topic, its
newest 10 views, each Guid once (`viewsCut`). The last view in the file is the
newest, as the export writes them, and nothing is dated after the import. A picture in the file passes `admitSnapshot` like a
captured one, or is left out (`snapshot`).

`AssignedTo` becomes the Zuständige only for a member who may write the
document. Every imported reply is the importer's, because a file can name
anyone: it keeps the original name and date (`source_author`, `source_date`)
and the thread shows them as „Name (BCF)“. The
answer lists every topic with its outcome and notes; the toast names, by
annotation number, those whose status was kept, whose assignee or due date
could not be taken, whose view lost elements, and those shortened or without
their picture, and says `otherModel` when
the file names another IfcProject than this model's. The import is audited as
`document.annotations.bcf_imported` and the PostHog event
`annotations_bcf_imported` carries its counts. The agent reaches all of this
through `annotation-viewpoint-get`, `annotation-viewpoint-snapshot-get`,
`model-marks-bcf-export` and `model-marks-bcf-import`.

## Marks on a passage of a text

A Markdown, CSV or plain text file has no page to put a pin on, so a mark on it
sits on its words. It is the same Anmerkung as one on a drawing or a model;
only its place differs.

**The anchor** (migration 0328). `anchor` `passage` holds the words as they read
on screen in `passage_exact` (1 to 2000 characters), with up to 64 characters
before and after them (`passage_prefix`, `passage_suffix`) to tell apart words
that occur twice: W3C Web Annotation's TextQuoteSelector. Like a `view` mark it
is a point on page 1 and no finding (CHECK
`document_annotations_passage_is_a_pin`), so every list, count and Postfach row
reads it without a branch; `document_annotations_passage_quoted` gives the words
to a passage mark and to no other. The wire is `bff/annotations/passage-wire.ts`.

**Setting one.** `POST …/annotations` with `passage` (`exact`, `prefix`,
`suffix`). Only a text file takes one (422 `not-a-text`), and a text file takes
no other mark (422 `text-needs-passage`, `bff/annotations/passage-place.ts`),
so the batch, which carries no passage, is refused on it as well. The agent's
`mark` sets one with `passage`, the words copied as they read, and `marks` lists
it with those words where a page mark has its place. The Protokoll heads it
„Textstelle“ and quotes the words where a page mark names its page.

**Finding the words again.** The view
(`ui/features/documents/lib/passage-anchor.ts`) compares letters and digits
only, so the same words are found however the page renders spaces, quotes or
Markdown marks, and the words an agent copied from the Markdown source are found
in the rendered page. Where they stand twice, the place whose neighbours match
the prefix and suffix best wins. The layer
(`ui/features/documents/components/document-view/passage-marks-layer.tsx`)
shades the words through the CSS Custom Highlight API (`::highlight(…)` in
`app/globals.css`) and sets the mark's `CommentPin` at their end. A click on the
words or the pin opens the thread below them. A mark whose words are gone is
named under the text and still opens.

**Selecting.** A selection of the text offers „Anmerkung“ and „Fragen“
(`passage-pill.tsx`), as the frame on a page does. „Anmerkung“ quotes the
selection, trimmed and at most 2000 characters, with 64 characters on either
side (`ui/features/documents/lib/selected-passage.ts`).

**Carrying one.** In place, a passage mark keeps its words and is found again on
the new Fassung. To a document that replaced its own, it goes only if that
document is a text file (422 `not-a-text`), with its words and no place read
from a drawing (`keptByCarry`, `bff/annotations/carry-kept.ts`). A comparison
reads pages, so nothing carries a passage mark on arrival
(`carriedOnArrival`).

**Down.** `0328_annotation_passages.down.sql` deletes every passage mark with its
thread; `scripts/rls-test-db.sh` verifies the CHECKs and the down.

## Narrowing to issues (ADR-0218)

Today a change item, a kept measurement, a kept room and a proposal are rows of
`document_annotations`; after the switch only issues are
([the migration](../design/document-workspace/anmerkungen.md#the-migration)).
This release is the expand: `revision_changes` holds every change, the number
floor keeps numbers from falling, and the backfill moves what can move.

**The backfill.** `bun run narrow:annotations` (from `apps/workspace`, after
`bun run build:jobs`; `workers/narrow-annotations.js`, `--organization <id>` for
one office first) runs `narrowAnnotations` (`narrowing-backfill.ts`):

1. It writes each document's highest number to `annotation_number_floors`.
2. It copies every change item to `revision_changes` with `from_annotation_id`,
   at 400 plus its old place, past any place the engine writes, so no rerun
   rewrites it. Where the engine's row at the item's place is the change the
   item was written from (its kind and the box the item took,
   `foundTheItem` in `narrowing-rows.ts`), it names the item on that row
   instead (`changes_linked`). A change item nobody discussed stays until the contract;
   its „set“ inbox rows go inert. A discussed one (a reply, a photo, a meeting
   record, a carry, a holder, a date, a mention, a delegation, or a share with
   named guests) becomes an open `defect` with the change's words as its text,
   accepted by the person the comparison ran for; it keeps `found_in` and drops
   `found_at`, which only a change item carries. A discussed one it cannot copy
   (its comparison is gone, or another item holds its place) stays a `change`
   row untouched (`changes_left_discussed`) until the contract decides it.
3. It adds the value of an open or proposed measurement or kept room, and of a
   closed one somebody discussed, to its text („Strecke 3,52 m“,
   „1.05 Zimmer: 13,10 m²“) in its author's language (`narrowing-rows.ts`). The
   row keeps its shape, points and reading, so this release loses nothing, and
   the text before is the start of the text after. A text with no room left
   for the value stays as it was. Turning the row into a region is the
   contract's step.
4. It leaves any row the agent is working on (a queued or started wake) for a
   later run.

It is idempotent: a second run moves nothing and counts again only the change
items it could not place (`changes_unplaced`, `changes_left_discussed`). Every
run prints its counts and sends one `annotations_migrated` per organization. It exits 1 while a row
failed or waits on a wake. The contract (deleting what nobody discussed,
dropping the change and measurement columns) is a later release the owner holds.

## Known debts

- A guest's actions (a reply, a done, a new item) reach the office live on the room and in the review, but raise no notification yet.
- A guest's "done" is sent to the raiser at once. Only the office has the separate send step.
- „Fassungen vergleichen“ compares two documents (`revision-compare-service.ts`); two versions under the same name have no visual comparison yet, so a mark of an earlier Fassung of the same document is carried with only its ghost pin to show where it stood.
- A mark carried to a replacing document starts its thread empty, so a BCF file that comes back to the new document brings the topic's earlier comments again, as new replies there.
- A BCF export holds every picture of the file in memory while it zips, and an import runs in its one request, bounded by 500 topics. A larger office file wants both as a job.
- A mark carried on to a replacing document starts a new thread there; the old one is read on the replaced document, by the link in the card. The two are not one timeline.

- The chat-hosted canvas (the review open over the chat) still asks an @agent reply in the chat's conversation, under the chat's own message id, when wakes are off; only the standalone canvas uses the reply's turn id.
- The „Woken by“ prompt block names the person the turn runs for. A woken turn has no access token, so the name comes from the signed envelope's `requester`, which the wake job mints from the pinned session (`resolvePerson`; `turn.context.user_info_for`). `author_name` on the message only attributes the turn in the transcript. A woken turn whose person WorkOS cannot name still reads „A person“.
- Which agent reply a wake wrote is derived, not stored (`apps/workspace/bff/annotations/wake-attribution.ts`): a wake of the same person on the same mark that began before the reply and had not ended before it. The thread shows it as „Geweckt durch …“ under the reply's byline.

- The canvas runs its own small turn client next to the chat's turn driver in `turn-driver.ts`. That driver should become one shared module that both use.
- A box asked about on the canvas is still this tab's: its answer lives in the tab until kept, and a reload loses the card (the conversation keeps the answer). The next step is the primitive the thread now has: an ask as a server-side request on the document (a wake with an `asked` trigger), run headless, its state on the room, the tab attaching to its turn to stream it.
- Over the chat, a canvas question whose server reads no box is not told so (`onDegraded` is the stand-alone canvas client's).
- The Python side posts to internal routes through several near-identical helpers.
- A change the agent makes and its note are two writes in one request, not one transaction (`updateAnnotationForAsker`). Every refusal the service can foresee (rights, a stale status, a full thread) comes before the change; a database failure between the two writes would still leave the change without its note.
- The change record is a third write, after the annotations service has committed the change and its note (`recordAgentChanges`, `apps/workspace/bff/changes/service.ts`). The service offers no hook into its transaction, and a failed record is logged, not thrown: the change then lands without a row, so the card cannot undo it from the record.
