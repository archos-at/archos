# Änderungen, end to end

Status: proposed, 2026-12-10. The decisions it needs are collected in
[`document-workspace.md`](../document-workspace.md#open-for-the-owner).

Scope: what a new Fassung did, from its arrival to the moment everyone who has
to know has seen it and every asked Anmerkung has moved on. Written
2026-12-10 against `develop` plus the design doc (`5799df3d72`), PR #2428
(`origin/test/revision-diff-eval`, read, not checked out) and PR #2426 (not
merged, treated as merged: Abgleich and the room schedule check are gone).

Paths are repo-relative. "e1/e2/e3" are PR #2428's engines: e1 the change
items (`revision_items`), e2 the on-demand compare (`revision_geometry` plus the
model triage), e3 the vision notice (ADR-0130).

---

## 1. Jobs, ranked by value

Customers hardly use the review: 3 review clicks in Production in 60 days
(given), and in `customer_events` for the 90 days to 2026-12-10 there were 0
`revision_compared`, 0 `annotation_carried`, 2 Anmerkungen a person set, 1
closed and 1 reopened by a person, against 1,726 `document_uploaded`. So the
ranking is for the **first use**. A job that needs Anmerkungen to exist before
it pays off ranks below one that pays off on the first upload of an Index C.

| # | Job (the architect's words) | Who, where | Why this rank: evidence |
|---|---|---|---|
| 1 | „Index C ist da. Was hat sich geändert, das mich betrifft: Brandschutz, Höhen, Maße?“ | Project lead or reviewer, at the desk, first thing after the upload | Needs nothing prepared. The guarded changes (fire rating, level, dimension) are the ones a missed change costs money for. The geometry already finds 15/15 and 8/8 guarded changes on the two sets (#2428). Today the person is told about a new Fassung with an excerpt of a *text* summary, which read „Keine inhaltliche Änderung aus den Zusammenfassungen erkennbar“ on every generator pair except r01 (#2428 body), while the geometry found the changes. |
| 2 | „Haben sie gemacht, worum ich gebeten habe?“ | Whoever raised Anmerkungen on Index B | The round of ADR-0210. Two verdict engines exist and neither reaches the person well (§2.5). Pays off only once Anmerkungen exist, so it is #2 for the first use and #1 after it. |
| 3 | „Stimmt der Planindex? Ist alles drin, was geändert ist, und ist alles geändert, was drin steht?“ | Project lead before passing a set on to the client, the authority or the builder | The Planindex is what the office signs. Nothing reads its lines today: `title-block-reading.ts:160-166` keeps `code` and `issuedOn`, and the files service keeps `document_number`, `revision`, `revision_date`, `scale`, `title` (`apps/files/service/src/read/understanding/title_block.rs:15-26`). The diff already holds the new table lines as added text in the head (`revision_head.py:93-105`) and drops them (`revision_items.py:232,250`). |
| 4 | „Ich will meine Anmerkungen nicht neu setzen.“ | Raiser and drafter | Carry is one press per Anmerkung today (`annotation-carry.ts:26`), lands where the recheck finds it across names and at the old place under the same name, and ignores the stored answer (§2.5). 0 carries by customers in 90 days. |
| 5 | „Welche Fassung ist die aktuelle, und ist das wirklich die nächste von diesem Plan?“ | Everyone; the consultant's set that came by mail | Without a link nothing is compared: the change items are queued only on an announcement (`revision-notify.ts:160-167`), which needs a confirmed link for a new file name. VISION: „One current revision, set by a person“. |
| 6 | „Draußen auf der Baustelle: gilt mein Ausdruck noch?“ | Site manager or architect with a tablet and a printed Index B, looking at Index D | Needs a comparison against any earlier Fassung, not only the one before. Today the change items compare only adjacent pairs; the compare view takes any `older` but stores nothing. |
| 7 | „Stimmt das noch mit dem Brandschutzkonzept?“ | The architect on a guarded change | A question about one change against another document. That is the cross-document check's real job (§3.12), asked on one fact rather than run unasked on every upload. |

What the person expects to be true when this is done: **within minutes of a
new Fassung, the people who have to know are told what changed in numbers they
can trust. One tab shows each change once, guarded ones first. Every asked
Anmerkung is on the new Fassung with a verdict a colleague would give. The
Planindex is held against the drawing. Nothing in it needs explaining.**

---

## 2. Today

### 2.1 The moment a Fassung arrives

| Path | What is stored | Linked? | Compared on arrival? |
|---|---|---|---|
| Same name, same folder, „Ersetzen“ | a new `document_versions` row (ADR-0054) | Yes, by being one document | Change items, against the version before (`changes-job.ts:128-130`). Vision notice: never (`revision-notify.ts:152-159`, `sameDocument ? null`) |
| New name, upload dialog ticked „Als neue Fassung von X ablegen“ | two `documents` rows; `superseded_by` on the older row in the knowledge layer (`document_metadata_store.py`) | Yes, once the push settles (`linkChosenRevision`) | Change items, and the vision notice if `revision-suggestions` is on |
| New name, not ticked: a mail's attachment, a consultant's set, a folder upload | two rows, a `revision_suggestion` at most (after-read judge, title block, name grammar, sheet match; `revisions.md` "Detection") | No, until a person answers „Ist das eine neuere Fassung von …?“ in the preview | **Nothing**, until that answer |
| `document-revision-upload` (`catalog/sheet-revisions.ts:40`) | a version, warned when the title block reads older (`isOlderTitleBlock`, `title-block-reading.ts:169`) | Yes | Change items |
| A JPG, PNG or WebP page (PR #2424 opens it like a PDF) | a version | Yes | Change items answer `not_a_drawing` (`changes-job.ts:205-207`) |

### 2.2 How Fassungen are linked, and what is wrong with it

- **Two models of one idea.** Same-name versions live in the BFF
  (`document_versions`); a cross-name link lives in the knowledge layer's
  `document_metadata.superseded_by`. ADR-0104 (accepted 2026-10-13) makes both
  rows of one timeline. That part is not built (`revisions.md:17-21`,
  ADR-0104 amendment).
- **Two numberings.** The drawing review numbers a revision by
  `version_number` of one document and counts a cross-name link as no revision
  (`revisions.md:873-878`). The change job numbers a cross-name pair as
  `earlierDocumentIds.length + 1` (`changes-job.ts:148`). The same sheet can
  be „Fassung 2“ in one place and „Revision 1“ in the other.
- **Nothing is compared until a person links.** A suggestion with
  `basis: title_block` (same `document_number`, higher Index) is a fact the
  sheets print. It still waits for a click in a preview that customers do not
  open, and it buys no comparison meanwhile. The BFF already reads the
  suggestion at settle (`RevisionLinkNames.suggestion`,
  `revision-links.ts:34`) and uses only `supersedes`
  (`revision-notify.ts:290-319`).
- **The agent cannot see a stored suggestion** („A stored suggestion is advice
  to a person and is not shown to the agent's model“, `revisions.md:596`).
  `document-revision-candidates` works on names *before* an upload
  (`catalog/review.ts:494`). No operation reads the suggestion of a document
  that exists, which breaks "nothing for the agent alone" the other way round.
- **Page n meets page n.** `revision_items` pairs pages by index up to
  `MAX_PAGES = 12` (`revision_items.py:30,266-269`). One sheet inserted into a
  set shifts every pair after it (`revisions.md:953-955`). The per-page drawing
  number already exists for the newer document (`document_page_map.drawing_number`,
  `revision_index`). It is keyed by document and page, so a same-name
  re-upload overwrites the older Fassung's map.
- **One title block per document** (`revisions.md:981-983`). A 24-sheet set
  has one number and one Index.

**The contamination bug is the cross-document check, not the vision notice.**
#2428 found "the notice compares a newer Fassung against every document with
the same drawing number" and scored it on e3. The code says otherwise:

- The notice compares only its payload's pair: `changedRevisionPages(session,
  newer.id, older.id)` and `compareRevisionPage(…, payload.newerId,
  payload.olderId, …)` (`revision-notice/job.ts:149,48-54`). It cannot reach a
  third document.
- The document check is queued for every first upload in a project
  (`revision-notify.ts:357-358`) behind the same flag (`document-check/queue.ts:37`,
  `FEATURE_FLAGS.agentNotices` = `revision-suggestions`, `feature-flags.ts:24`).
  Its instruction says "Check it against the project's other documents …
  Compare with the newest Fassung of each document" (`document-check/check.ts:23-25`).
  Same-number documents that are not linked are each "the newest Fassung" of a
  document of their own.
- Dev Langfuse, trace `79ce1f84edc45199bed04cbb7cc7f6cd` (2026-12-10
  11:59Z, `turn_trigger: new_document`): the check of
  `g05-door-swing-added_Index_B.pdf` read `g01-dimension_Index_B.pdf.md`,
  `g02-fire-rating_Index_B.pdf.md`, `g04-wall-moved_Index_B.pdf.md` and others,
  then proposed via `canvas__mark` „Das linke Teilmaß der unteren Maßkette ist
  hier mit „4,06“ angegeben, im Vergleichsdokument mit „4,31““: g01's written
  change, raised as a contradiction on g05. Six generations on
  `openai/gpt-6.1-terra`, $0.0746. It also read `/skills/plan-checks/SKILL.md`,
  which #2426 deletes.
- The eval counts every agent `hint` as the notice's
  (`dev_runs._by_agent`: `authorKind == "agent" and kind == "hint"`,
  `dev_runs.py:66-67`), so it cannot tell the two apart.

So the real fault: **an unlinked earlier Fassung reads as another document, and
the check reports the revision's own changes as contradictions between
documents.** It reaches customers wherever an office uploads Index C under a
new name without ticking the link. With `revision-suggestions` ON for every
organization in Production since 2026-11-30
(`docs/deployment/workos-provisioning.md:562`), that is any office.

### 2.3 How the person learns of it

- **Inbox:** `document.new_revision`, one row per recipient
  (`revision-notify.ts:230-246`). Recipients: assignees and uploaders of the
  older document and everyone on an open Anmerkung it leaves behind, minus the
  actor (`revisionRecipients`, `:96-109`). Title „{actor} hat eine neue Fassung
  von „{subject}“ hochgeladen“, body „{marks} offene Anmerkungen aus Fassung
  {revision} prüfen“ or the first line of the **text** change summary
  (`:228`, `firstSummaryLine`). It is written at settle, **before** the change
  job has run, so it can never say what changed on the drawing. Its action
  „Fassungen vergleichen“ opens the on-demand compare view
  (`revision-compare-link.ts`), not the change list.
- **Mail and push:** `document.new_revision` is `email: IN_APP_ONLY`, push
  `activity`/`low` (`inbox/registry.ts:180-187`). A fire-rating change reaches
  nobody who does not open the app.
- **The notice's row** `agent.revision_checked` goes to the uploader, who
  already knows (`revision-notice/leave.ts`, `registry.ts:212-219`): „{productName}
  hat die neue Fassung „{subject}“ verglichen · Vorschläge am Dokument, noch
  nicht übernommen.“
- **In an open document:** the document room carries only
  `onAnnotationsChanged` (`use-document-room.ts:351`). A Fassung arriving while
  someone reads the older one is not signalled there.

### 2.4 The three engines, side by side

| | e1 change items | e2 on-demand compare | e3 vision notice |
|---|---|---|---|
| Code | `revision_items.py` via `drawing-reviews/changes-job.ts` | `routes/revision_compare.py` → `revision_geometry.compare_pages` + `revision_triage` | `revision-notice/job.ts` → the same route with `purpose: notice` |
| Trigger | every announced pair, same name and cross name (`revision-notify.ts:160-167`) | a click on „Vergleichen“, the inbox action, the agent | a cross-name announcement, flag `revision-suggestions` |
| Pages | all shared, ≤ 12 (`revision_items.py:30`) | one per call | ≤ 3, chosen by the chunk-text diff (`notice.ts:16-26`, `maxNoticePages`) |
| Places | ≤ 40 per page (`sheet_diff.py:28`, smallest dropped by `figures*20 + mm`, `:508-514`); below 4 mm of linework without text dropped (`:26,482`) | ≤ 12 regions shown (`revision_geometry.py:16,371`), the rest counted | ≤ 12 boxes per page, ≤ 20 proposals (`MAX_PROPOSALS_PER_CALL`) |
| Title block | split off and **dropped** (`revision_items.py:232,250`) | one region „Title block changed: index B → C“ (`revision_geometry.py:361-363`) | whatever the picture shows |
| PDF ink markups | **not read** | read (`new_marks`, `revision_geometry.py:290-305`) | whatever the picture shows |
| Guards | regex: fire rating, level, dimension (`revision_items.py:55,122-131`) | none | none |
| Asked Anmerkungen | geometry only: `changed_here`, `no_change_here`, `drawn_elsewhere`, `not_found` (`:157-179`); the note's text is sent and not used | a separate recheck with the decision model: `fixed`, `still`, `changed`, `gone` at 2/3 (`revision_recheck.py:26,29-48`), `placed` | none |
| Model | none | decision model: kind and `matters` per place (`revision_triage.py:16-37`), $0.0001 per pair | vision model per page |
| Scan | page `failed: scanned` (`revision_items.py:214-220`) | vision fallback | vision |
| Stores | `revision_comparisons` per page, items as `document_annotations` of `kind = 'change'` | nothing | proposed `hint` Anmerkungen, a thread message, an inbox row |
| Observed | no trace, no score, no PostHog event (no `markEvent` in `drawing-reviews/`) | `revision-visual-compare`, `revision:triage` decisions | `revision-notice` score |
| #2428, committed set | 15/15, guarded 7/7, title block 0/1, guard named 7/7, verdicts 29/30, 0 false | 15/15 (geometry), title block 1/1, no guard, no verdict | **0/7**, guarded 0/4 |
| #2428, office set | 24/25 (misses r03's ink markup), guarded 8/8, title block 0/1, guard named **6/8**, verdicts 39/41, 0.47 s/page | 25/25, title block 1/1, **7.39 s/page** | 6/6 on the one pair it ran |

e2's geometry finds a superset of e1's places: the two misses of e1 are
exactly what `compare_pages` adds and `page_items` leaves out, the head and
`new_marks`. e1 alone names guards and answers marks. **The one engine is e1's
pipeline with e2's two extra readers, and the recheck's model question on the
places where geometry says "changed".**

### 2.5 What is broken or missing, by place

| Where | What |
|---|---|
| `ui/features/documents/lib/revision-changes.ts:14` | One failed page makes the whole pair `failed`; `carriedMeta` then returns no verdict for any Anmerkung (`:76-77`), including those on pages that aligned. "One page that fails never fails the others" does not hold. |
| `ui/…/review/ball-row.tsx:131` | `<CarriedMetaLine meta={carried} />` without `onPlaceAgain`: „Neu platzieren“ never shows. |
| `drawing-reviews/changes-job.ts:74` → `revision_comparisons.answers[].placed` | Stored; nothing reads it. Carry across names asks the recheck again (`annotations/carry-place.ts:47`), a second geometry pass with its own model calls. Carry under the same name keeps the old x/y (`annotation-carry.ts:46-57`), so a pin stays on the wall the door left. |
| `revision-changes.ts:25` | The verdict shows as a meta line. It neither orders nor groups the list, and it moves no ball. |
| `revision_items.py:177` | `changed_here` means "a difference touches the 2 % box around the pin" (`revision_recheck.py:24,61-64`). It cannot tell "done as asked" from "changed, but something else". The eval counts it as `done` (`engines.py: ANSWERED`), so all 3 verdict misses are truth `look`. |
| `revision_items.py:232,250,253` | The title block is counted in `differences` and never listed: e1 0/1 on both sets. |
| `revision_items.py` (no `new_marks`) | A freehand ink markup in the PDF is missed (r03). |
| `docs/architecture/revisions.md:749-750` | Says „At most 12 pages and 60 changes per page“. The cap is `MAX_CHANGES = 40` (`sheet_diff.py:28`); `MAX_AREA = 60` (`revision_items.py:31`) is the length of an area name. |
| `changes-job.ts:235-238` | At 500 Anmerkungen per document (`annotations/types.ts:39`) a page writes no change items, logged with `console.warn` only. The panel shows nothing. |
| `use-revision-changes.ts:11-12,50-59` | `pending` is polled 24 × 5 s, then not again. A bulk-queued job that writes only failed pages emits no annotation event, so the panel stays „Wird mit Fassung … verglichen …“ until reload. |
| `revision-notice/job.ts:149-151` | The notice's pages come from the chunk-text diff, which cannot see a moved wall. #2428's notice was silent on every generator pair. |
| `revision-notice/notice.ts:114-138` | Each box is a proposed `hint` Anmerkung, an issue in triage. ADR-0218: a change is not an issue. |
| `document-check/check.ts:23-25` | The contamination above. |
| `bff/annotations/service.ts:411-415` | Accepting a proposal emits no PostHog event: `markEvent` fires only on close or reopen. It is audited and scored `piloti-decision` in Langfuse (`annotation-events.ts:55-66`), so acceptance is countable there, not in PostHog. | <!-- brand-history -->
| `evals/revision-diff/src/revision_diff_eval/generator_pairs.py:18` (#2428) | Loads `tests/fixtures/plan_checks/generate_fixture.py`, which #2426 renames to `tests/fixtures/drawing_sheets/` (`pr2426.diff:15477-15480`). Whichever merges second breaks the eval's build. |
| Mockup `aenderungen.html` | Shows „Raumbuch 13,50 ✓“; the room schedule check is deleted. Its verdict words („Noch nicht da“, „Sieht erledigt aus“) differ from the design doc („Eingearbeitet“, „Hier nichts geändert“). Settled in §3.5. |

### 2.6 Data

| Fact | Value | Source |
|---|---|---|
| Review clicks, Production, 60 days | 3 | given (PostHog 269895) |
| Agent `hint` proposals, 90 days | 97 on ~50 documents in 4 offices, 0 dismissed | given; a query on `customer_events` agrees: `annotation_created` `hint` 56 `author_kind=piloti` + 41 `agent` | <!-- brand-history -->
| Person-set Anmerkungen, 90 days | 2 hints; 1 closed, 1 reopened | `customer_events`, queried 2026-12-10 |
| `revision_compared` (compare view opened), 90 days | 0 | same |
| `annotation_carried`, 90 days | 0 | same |
| `document_uploaded` by customers, 90 days | 1,726 | same |
| Change items written in Production | not observable: the job emits no event | §2.5 |
| How many of the 97 hints the notice wrote versus the document check | unknown | Verify with a read-only Production query: bodies that start „Geändert gegenüber“ (`i18n/dictionaries/de/plan-checks.ts:209-210`) are the notice's, the rest the check's |
| One document check | $0.0746, 6 generations | dev trace above |
| Triage per pair | $0.0001 | #2428 |

---

## 3. Design

### 3.1 The object

An **Änderung** is one place where a Fassung differs from an earlier one: its
box on both pages, what it is (added, removed, changed, moved), what printed
values changed („REI 60“ → „REI 30“), its guard, the area it lies in, and who
has seen it. It is never an issue and never has an assignee. It ends when each
person has seen it, or when someone turns it into an Anmerkung.

It belongs to a **pair**: a newer Fassung against one earlier Fassung of the
same sheet. By default that is the one before. Any earlier one can be chosen,
and that choice is stored as a pair of its own (job 6).

Every Änderung of a pair answers exactly one of the three questions, so the
three sections partition the list and nothing is said twice:

1. **Angefragt**: it lies at an Anmerkung that was open on the earlier
   Fassung. It is shown as that Anmerkung's evidence.
2. **Im Planindex vermerkt**: a line of the title block's revision table names it.
3. **Ohne Anfrage**: everything else.

### 3.2 The engine: one pipeline, two triggers

One BFF job, `revision_changes`, runs per pair. One backend route,
`POST /v1/revision-changes`, replaces `/v1/revision-items`, runs per slice of
up to 12 page pairs, and is a pure function of two PDFs, the asked
Anmerkungen and any picked points. The geometry has no model. The model runs
after it, only where the geometry leaves a question open.

**On arrival** (the job, `bulk` priority, as the person whose upload or link
made the Fassung, as today):

| Step | What | Model | Code it grows from |
|---|---|---|---|
| 1. Pair the sheets | Read the drawing number and Index printed on each page of both files (PDF text in the title-block box, as `revision_head`/`title_block` already parse). Pair by drawing number. Where none prints: by page order when the counts match and each pair shares at least half of the texts printed once; else by the best shared-text match. Left over: „Blatt neu“ (newer only) and „Blatt entfallen“ (older only). | No | `revision_items._page`, `sheet_diff._shared_anchors` |
| 2. Lay on each other | Per page pair: scan or too few lines → step 7. Else align by texts printed once, else the same page frame, else two points a person picked. Failure reasons as today. | No | `sheet_diff.align`, `align_by_points` |
| 3. Diff | Raster and figure diff, moves, **PDF ink markups** (`new_marks`), the **head** split off as the declared block, never dropped. `too_different` (35 %) stays: past it the page is "eher neu gezeichnet". | No | `sheet_diff.compare`, `revision_geometry.new_marks`, `revision_head.split` |
| 4. Classify | Guard by the printed values (regex as today; `opening_size` counts as Maß). Area from the nearest area name. Kind. A markup is its own kind „Handnotiz im PDF“. | No | `revision_items.guard_of`, `area_of` |
| 5. Word it | Where the figures give before and after, the words are the existing rule („{area}: {after}, war {before}“, `files.ts` `changeItem`). For linework without text, the decision model's `kind` (layout, opening, equipment, graphics, label, sheet) and `matters`, from the two crops, give the noun: „Wand“, „Tür oder Fenster“, „Ausstattung“, „nur Darstellung“. The model **never** hides a change, never sets or clears a guard, and never words a printed value. | Decision model, one call per unworded change, slot `revision:triage` | `revision_triage.py` |
| 6. Answer the asked | Geometry places each open Anmerkung of the earlier Fassung (`changed_here`, `no_change_here`, `drawn_elsewhere`, `not_found`, with `placed`). Where it says changed here or moved, the decision model asks the recheck's question (`fixed`, `still`, `changed`, `gone`, at 2/3) on the two crops with the note's text. Where geometry lost the place, the model picks among crops as today (`revision_place.py`). The verdict is the table in §3.5. | Decision model, slot `revision:verdict` | `revision_items.answered`, `revision_recheck` |
| 7. Scan | Slice 1: no list. The overlay is aligned by page frame and says so; asked Anmerkungen show „nicht geprüft“. Slice 2, only after a scan set is measured (§7): the vision compare, each place marked „aus dem Bild gelesen“, no guard, never bulk-seen. | Slice 2: vision, `revision-visual-compare` | `revision_compare.py` |
| 8. Read the Planindex | The head's added texts, grouped into rows by baseline, become Vermerke `{index, date, text}`. A row printed as SHX linework is unread and says so. Each Vermerk is matched to changes of the set: one decision whose options are this sheet's changes (crops), „auf einem anderen Blatt“ and „im Plan nicht gefunden“. | Decision model, slot `revision:declared` | `revision_head._labelled_index`, `title_block.revision_index_in` |
| 9. Keep | Store the pair, the pages, the changes, the answers and the Vermerke (§4). Number the changes 1…n per pair in page, then reading order. | No | `revision_comparisons` |
| 10. Carry | Every open asked Anmerkung moves to the newer Fassung by its verdict (§3.5), as a carry by the job's person, audited, with undo. | No | `carryToCurrent` |
| 11. Tell | One inbox row per recipient, **after** step 9, carrying the numbers (§3.4). | No | `notifyNewRevision` |

**On demand**, all writing to the same tables:

- **Against another earlier Fassung** (job 6): the header's „gegenüber Index B ▾“
  picks any earlier Fassung of the chain. The pair runs the same pipeline
  without steps 10 and 11 and is stored, so the second person who asks gets
  it at once.
- **An zwei Achspunkten ausrichten**: one page again, as today (`releasePickedPages`).
- **Neu vergleichen**: after an engine version change. Changes are matched to
  the earlier run by box overlap, so their numbers and seen state survive.
- **A consultant's plan laid on ours** (the Durchbruchsplan,
  `sheet_openings.py`): not an Änderung, since it is not a Fassung of this
  sheet. It keeps its operation `document-revision-compare` and stores nothing.
  No new UI in this slice (decision 9).

**Compare before asking to link.** When a document settles with a
`revision_suggestion` whose basis is `title_block`, `name` or `sheet` and no
link (`revision-notify.ts:290-297` already reads it), the job runs on the
suggested pair with `link_state = 'suggested'`: no carry, no inbox for anyone
but the uploader. The confirmation question then carries its evidence (§3.3).

**Caps.**

| Today | Design | Why |
|---|---|---|
| 40 places per page in `sheet_diff` (`:28`), smallest cut | No list cap below a sanity bound of 400 per page. Past 40 the list groups by area, past 35 % changed the page reads „eher neu gezeichnet“ | The 40 protected the per-document limit of 500 Anmerkungen. Changes leave `document_annotations`, so that reason goes. A cut list is a silent miss. |
| 12 pages (`revision_items.py:30`) | All pages, in slices of 12 per backend call, each slice a job step | A consultant's TGA set has 24 to 60 sheets (assumption: verify on the dev office plans and pilot sets). At e1's 0.47 s/page, 60 pages is about 30 s. Slices keep the 120 s backend timeout (`revision-items-backend.ts:9`) per slice. |
| 12 regions per compare call (`revision_geometry.py:16`) | Gone with the compare view reading stored changes | |
| 3 pages, 20 proposals (notice) | Gone with the notice | |
| `MIN_CHANGE_MM = 4.0` (`sheet_diff.py:26`) | Kept until the eval says otherwise. Add small-symbol cases (a socket, a smoke detector, a floor drain, about 3 to 6 mm on paper at 1:100) to measure it | No data either way today |
| Detection floor 1 mm on paper (`TOLERANCE_CELLS × CELL_MM`) | Kept and said: „erkennt Verschiebungen ab 10 cm“ (existing copy) | A 5 cm wall shift at 1:100 is invisible as linework and is found only when its dimension string changes. That is why the dimension guard matters. |

**Speed.** A pair of up to 12 pages is ready within 3 minutes of the newer
Fassung becoming readable (p95). The 500k-segment Schulbau sheets on dev
(`b231ea72`, `134b2ac2`) are the stress case. If a page runs past 45 s it
fails as `too_heavy` with that reason. It never fails silently.

### 3.3 Linking Fassungen in the design

The stand stays: a person sets the current Fassung. What changes is that the
question arrives with its evidence and at the place the person already is.

- **Upload dialog**: unchanged („Als neue Fassung von „A-101_B.pdf“ ablegen“).
- **A suggestion with a printed basis** (same drawing number, higher Index; or
  a name series): the Änderungen tab appears on the newer document with the
  question at its head, above the comparison it already ran:

  > Ist „A-101_C.pdf“ die nächste Fassung von „A-101_B.pdf“?
  > Gleiche Plannummer A-101, Index B → C. 3 Änderungen, 1 an einer Brandschutzklasse.
  > **[Ja, als Fassung verknüpfen]** [Nein, eigenes Dokument]

  Ja: `document-revision-link-set`, then carry and tell (§3.2 steps 10 to 11).
  Nein: the existing dismissal; the suggested pair is deleted.
- **The inbox** for the uploader of an unconfirmed suggestion: „Neue Fassung
  erkannt: „A-101_C.pdf“ · Index B → C · bestätigen“.
- **A set:** a consultant's 24-sheet PDF against the earlier set pairs sheet by
  sheet (§3.2 step 1). The question is asked once per set, not per sheet
  (VISION: „a confirmation for each of fifty documents“ is refused).
- **The document check** never reads a document that is a Fassung of the one
  it checks, linked or suggested (§3.12; moot if it is switched off).
- **The agent** reads the suggestion through a new `revision-suggestion-get`
  and answers it with `document-revision-link-set` (asking the person first,
  as every write).

### 3.4 How the person learns of it

**Who.** As today (`revisionRecipients`), minus the actor, cut to those who may
open both. Each row is written after the comparison, so it can say what it
found. If the comparison has not finished within 10 minutes, the row is
written without numbers and says so.

**Inbox row** (`document.new_revision`, payload extended):

| Case | Title | Body |
|---|---|---|
| Asked Anmerkungen of the recipient | „Anna Berger hat Index C von „A-101 Grundriss EG“ hochgeladen“ | „1 von 2 Ihrer Anmerkungen sieht erledigt aus · 3 Änderungen ohne Anfrage, 1 an einer Brandschutzklasse“ |
| No asked Anmerkungen | same | „3 Änderungen, 1 an einer Brandschutzklasse · Planindex: 1 Vermerk nicht gefunden“ |
| Nothing changed | same | „Keine Änderung gegenüber Index B gefunden“ |
| Not compared (scan, image, all pages failed) | same | „Nicht verglichen: Index C ist ein Scan. Überlagerung zum Ansehen.“ |
| Comparison still running at 10 min | same | „Wird noch verglichen“ |

Action: **„Änderungen ansehen“**, which opens the document workspace on the
Änderungen tab (`?doc=<newer>&tab=changes`), page in „Überlagert“, nothing
selected.

**Mail.** Only two cases, sent if the row is unread after 60 minutes, as
`agent.work_failed` does (`registry.ts:196-202`):

1. a guarded change („Index C von „A-101 Grundriss EG“: 1 Änderung an einer
   Brandschutzklasse“);
2. an Anmerkung of the recipient got a verdict („Ihre Anmerkung 3 „Tür Bad 90 cm“
   sieht in Index C erledigt aus“).

Push for both: `requests`/`normal`; otherwise `activity`/`low` as now.

**In the file list.** Beside „3 Fassungen“, quietly: „Index C · 3 Änderungen“,
and „1 Brandschutz“ while the reader has not seen it. This is how a person
who never opened a review meets the feature the first time („Seen, not hidden“,
`headless-first.md`).

**While the document is open.** A new room event `revision_arrived` shows a bar
on the page: „Index D ist da · von Anna Berger, gerade eben · **Zu Index D**“.
The view stays on what the person is reading until they press it.

### 3.5 The tab

The tab appears once an earlier Fassung exists, linked or suggested. Its count
is what waits on the reader: unseen changes plus asked Anmerkungen whose
verdict is theirs to act on.

**Head:**

> **Index C gegenüber Index B ▾** · von Anna Berger, heute 09:12
> 1 von 2 Anmerkungen sieht erledigt aus · 3 Änderungen ohne Anfrage · 1 Vermerk nicht gefunden

The names are the title-block Index where read (`document_versions.title_block_code`),
else „Fassung 4 gegenüber Fassung 3“. A set adds: „24 Blätter · 7 geändert ·
1 neu · 1 entfallen“, with a page strip of counts per sheet.

**Angefragt · 1 von 2 sieht erledigt aus**

One row per Anmerkung that was open on the earlier Fassung: its number, its
first line, its verdict with the evidence after a dot, who holds it, and the
actions. The verdict comes from geometry and, where it says changed, the model:

| Geometry | Model (≥ 2/3) | Verdict chip | Evidence after the dot | Ball |
|---|---|---|---|---|
| changed here or moved | `fixed` | **„Sieht erledigt aus“** | the change's words: „jetzt 90 cm, vorher 80 cm“ | to the raiser, „bestätigen“ (like `looksFixedOnPhoto`) |
| moved | `fixed` | **„Anderswo geändert“** | „Tür 1,10 m nach Osten, Pin mitgenommen“ | to the raiser |
| no change here | — | **„Hier nichts geändert“** | if the drafter marked it done: „Anna: erledigt · im Plan hier nichts geändert“ (warning ink) | unchanged; to the drafter if they claimed done |
| changed here | `still`, `changed`, `gone`, or below 2/3 | **„Bitte ansehen“** | „hier geändert, anders als angefragt?“ | to the raiser |
| not found | — | **„Bitte ansehen“** | „Stelle in Index C nicht gefunden · **Neu platzieren**“ | to the raiser |
| page not aligned or a scan | — | **„Nicht geprüft“** | „Seite 3 nicht ausgerichtet“ | unchanged |

Actions on the row: **„Erledigt“** (resolves it on the new Fassung),
**„Zurück an Anna“** (sends it back with the verdict as the reply's first line),
**„Ansehen“** (selects it: the page shows before and after). The model's
verdict never resolves anything. The person presses „Erledigt“.

The words „Sieht erledigt aus“ are the site photo's („Looks fixed“, CONTEXT,
`sitePhoto.proposal.looksFixed`), so one product says one thing for one kind
of reading. „Eingearbeitet“ claims what only the raiser can say (decision 2).

**Ohne Anfrage · 3**

- **Guarded first, each alone:** „Wand Küche/Bad: REI 60 → REI 30“ with the tag
  „Brandschutz“; „OK FFB +3,12 → +3,05“ with „Höhenkote“; „2,30, war 1,20“
  with „Maß“. They are never seen by group.
- **The rest by area when more than 8:** „Whg 4 · 6 Änderungen“, folded, with
  „Alle gesehen“.
- **„Nur Darstellung · 9“** last, folded: the model's `graphics`/`sheet` kind
  with `matters` below 0.2. They are counted and shown, never hidden.
- **Each row:** the change number in the change's marker, the words, the area,
  the faces of office members who have seen it (a guest sees only their own),
  and **„Gesehen“** and **„Anmerkung setzen“**. „{productName} fragen“ is in the
  selection bar.
- **„Alle gesehen“ on a group with a guarded change** reads „Alle gesehen
  (ohne 1 Brandschutz-Änderung)“. That is the existing `noteAllGuarded` rule,
  said on the button itself.

**Im Planindex vermerkt · 1 von 2 gefunden**

One row per Vermerk of the newer Index, quoting the sheet:

- „C · 05.12.2026 · „Tür Bad verbreitert““ → **gefunden** · „Änderung 2“
  (selects it; the change keeps its seen state and its guard).
- „C · 05.12.2026 · „Schacht Küche ergänzt““ → **im Plan nicht gefunden**
  (warning ink). This is the honesty check of job 3.
- No new row for Index C while changes exist: „Im Planindex steht für Index C
  kein Vermerk.“
- Not readable as text: „Planindex nicht als Text gedruckt, nicht gelesen.“

**Footer, quiet:** „Verglichen: Linien und Text · erkennt Verschiebungen ab
10 cm · Strichstärken, Farben und Bilder nicht verglichen“, from the
comparison row (`detectsFrom`, `revision-changes.ts:138-143`).

### 3.6 The page

- **„Index B | Überlagert | Index C“** above the page; „Wischen“ beside it. The
  key under the page names the inks by the Fassungen: „nur in Index B“, „nur
  in Index C“.
- **Hold B** (desk) shows the earlier page in place: „Halten: Index B“. On a
  tablet, press and hold the „Index B“ segment; the hint reads „Gedrückt
  halten zeigt Index B“.
- **Each change** has a numbered marker in the newer ink, a shape distinct from
  the Anmerkung pin. A change the reader has seen turns to an outline. A
  moved piece draws its old place dashed with an arrow (`ChangeBeforeOutline`).
- **Select, then act.** A click on a change selects it, and the panel scrolls
  to its row. The bar at the selection offers: **„Vorher · Nachher“** (two crops
  side by side at the change, labelled „Index B“, „Index C“), **„Gesehen“**,
  **„Anmerkung setzen“**, **„{productName} fragen“**. On a selected asked
  Anmerkung the bar offers „Erledigt“, „Zurück an Anna“, „Vorher · Nachher“.
- **„Anmerkung setzen“ from a change** opens the composer at the change's box
  on the newer Fassung. The first line is the change („Wand Küche/Bad: REI 60
  → REI 30 · Änderung 3, Index C“), `about_change_id`, and the
  assignee is preset to the uploader of the Fassung and changeable. The
  change row then shows „→ Anmerkung 7“ and counts as seen by its setter.

### 3.7 Every state

| State | Tab and page say | Why it is honest |
|---|---|---|
| No earlier Fassung | No tab | The tab exists only when it has something |
| Suggested, not linked | The question of §3.3 above the comparison; no verdicts, no carry | Nothing becomes the office's record without a person |
| Comparing | „Wird mit Index B verglichen · Seite 3 von 12“; pages appear as they finish (a room event per slice, not a 2-minute poll) | A wait is named with its progress |
| Nothing changed | „Keine Änderung gegenüber Index B gefunden.“ + the footer | Absence is reported as absence, with what was compared |
| Only the title block changed | „Nur Index und Datum im Schriftfeld geändert“ + the Vermerke | A re-issue is common and is not a change to the drawing |
| Partial: some pages failed | Each failed page in the page strip with its reason and „An zwei Achspunkten ausrichten“; the aligned pages stand with their lists and verdicts | One page never fails the others (fixes `revision-changes.ts:14`) |
| All pages failed | Overlay by page frame with „Ausrichtung unsicher“; the asked Anmerkungen listed „Nicht geprüft“ for a look by eye | The design doc's rule, kept |
| Page too different (> 35 %) | „Seite 2 ist zu 48 % anders: eher neu gezeichnet als geändert. Überlagert zum Ansehen.“ | Existing `too_different` words, plus what to do |
| Scan | „Index C ist ein Scan. Nach Blattrand überlagert, Linien nicht verglichen.“ (slice 1) | Says what was not checked |
| Image page (JPG, PNG, WebP) | Same as a scan, aligned by the image frame | The same truth |
| Many pages (a set) | Page strip with counts; „Blatt neu“, „Blatt entfallen“; the summary counts across the set | Sheets paired by number, not by position |
| Many changes on a page | Grouped by area past 40, no cap on the list | A cut list is a silent miss |
| Many people | Faces of who has seen each change; the summary counts the reader's own | „Gesehen“ is per person (ADR-0218) |
| A guest of the round | Sees the pair's changes and Vermerke, their own „Gesehen“, and may set an Anmerkung (guests raise items, ADR-0210). No faces of office members | Nothing office-only reaches a guest (ADR-0210) |
| A viewer without write | Sees everything; „Gesehen“ yes (a record of their own); no „Anmerkung setzen“ button | Buttons only for what the reader may do |
| A newer Fassung arrives while open | The bar „Index D ist da … Zu Index D“ | A position never changes under someone reading |
| Tablet on site | Panel as bottom sheet; „gegenüber Index B ▾“ picks the printed one; hold the segment to peek | Job 6 |
| Restricted folder or licensed copy | Geometry runs (no model); words from rules only; verdicts geometric, „sieht erledigt aus“ never said; footer „ohne {productName}-Auswertung: Ordner mit eingeschränktem Zugriff“ | ADR-0087, ADR-0064: no model on these |

### 3.8 How each behaviour explains itself

| Behaviour | What makes it explain itself |
|---|---|
| The three questions | The summary line names them with numbers, in the order of the sections below it |
| A verdict | Colleague's words, then the evidence after a dot („jetzt 90 cm, vorher 80 cm“) |
| A guard | The domain's word as a tag on the row („Brandschutz“, „Höhenkote“, „Maß“), and the row stands alone at the top |
| Why a group can't all be seen at once | The button says it: „Alle gesehen (ohne 1 Brandschutz-Änderung)“ |
| The overlay | The key under the page names each ink by its Fassung |
| Hold to peek | The segment's own label („Halten: Index B“ / „Gedrückt halten zeigt Index B“) |
| A failed page | Its reason in plain words and the one action that helps (existing copy, `files.ts` `failed.reasons`) |
| What the comparison cannot see | The footer, always there |
| A Vermerk | Quotes the sheet's own words in „…“ and says „gefunden“ or „im Plan nicht gefunden“ |
| A change turned into an Anmerkung | „→ Anmerkung 7“ on the row; the Anmerkung's first line names the change |
| Linking | The question carries the evidence that answers it |

### 3.9 Connections to the other objects

| From | To | How |
|---|---|---|
| Änderung | Anmerkung | „Anmerkung setzen“ (`about`), shown as „→ Anmerkung 7“ |
| Änderung | Anmerkung of the earlier Fassung | the verdict; the change is the Anmerkung's evidence under Angefragt |
| Änderung | Raum | a room whose outline a change touches says „Wände geändert · Änderung 1“; Räume stores `change_id` and re-applies corrections only where no change touches |
| Änderung | Maß | a Maß whose points a change touches says „geändert · Änderung 1“ and offers „Neu messen“; a count offers „Neu zählen“ |
| Änderung | the agent | „{productName} fragen“ on the selection: the thread knows the change's before, after, guard, both crops and the pair |

Each module reads its own rows. Räume and Maße learn of changes through one
function of the Änderungen module, `changesTouching(pairId, page, box)`, never
by reading `revision_changes`.

### 3.10 What retires, in order, and the evidence each needs

| # | Retires | Evidence needed | Have it today? |
|---|---|---|---|
| 1 | The document check on upload: its own flag `document-check`, off (it shares `revision-suggestions` today) | The contamination trace (§2.2); the Production split of the 97 hints by body and their `piloti-decision` scores, read once to be sure nothing valuable is lost | Trace yes; split no (one read-only query) | <!-- brand-history -->
| 2 | — (expand) the new tables written beside `kind = 'change'` items | The engine meets every bar of §7 on the committed, office and new sets | Partly: e1 meets the old bars; title block, markups, guard naming, sheet pairing, Planindex and the 4-way verdict are not met or not measured |
| 3 | The panel reads the new tables (switch); the inbox row waits for the comparison | Browser-agent run of the design doc's task 1 („find what the new Fassung changed and send a correction back“) before and after | No |
| 4 | The vision notice for two vector PDFs: stop queuing `revision_notice` | e3 0/7 against e1 15/15 on the committed set | **Yes**: retire on step 2 for vector pairs |
| 5 | The vision notice entirely: `revision-notice/`, the `revision_notice` job kind, `agent.revision_checked` (keep its legacy mapping for old rows), the `revision-notice` score | A scan-pair set where the engine's scan path (slice 1: overlay only; slice 2: vision) does at least as well as the notice; the notice was never measured on scans | No |
| 6 | The on-demand triage: the compare view and `document-revision-compare` read stored changes for a Fassung pair; the route stays only for non-Fassung pairs (consultant overlay) | Stored places ⊇ e2's on every set (e2 = e2-geometry on 6/6 dev pairs, #2428); the triage runs inside the engine | Partly |
| 7 | Anmerkungen of `kind = 'change'`, `annotation_notes` and change `annotation_bulk_notes` (contract); `'change'` leaves `ANNOTATION_KINDS` (`item-facts.ts:4`) | Production count of `kind='change'` rows, and those with a reply, an assignee, a minutes reference or a `carried_from_id`. Those become Anmerkungen with `about`, never deleted | No (one read-only query) |

### 3.11 Multi-page sets and the title block, together

- A set's sheets are paired by the drawing number each page prints (step 1).
  `document_page_map` keeps it for the current Fassung only, so the engine reads
  both files itself.
- The per-page Index read in step 1 is stored on the comparison row
  (`older_index`, `newer_index`). That ends „One title block per document“ for
  the Änderungen. The document's own `revision_facts` stay as they are.
- A Vermerk on one sheet may name a change on another („Schacht Küche ergänzt,
  siehe A-102“): the match of step 8 runs over the whole set.

### 3.12 The cross-document check: where it belongs, and whether it earns its place

**What it is.** A headless agent turn, queued for every user document that
settles in a project (`revision-notify.ts:357-358`), at most 25 per
organization per day and none for a batch above 10 (`document-check/settings.ts`).
It reads the new document's 2 to 4 load-bearing facts, searches the project
and proposes at most 4 `hint` Anmerkungen where a fact contradicts another
document (`check.ts:20-31`). It sits behind `revision-suggestions`, ON for
every organization in Production.

**Whether it earns its place.** No evidence that it does, and direct evidence
that it misleads:

- Value seen: none. 97 agent hints in 90 days, 0 dismissed, acceptance not in
  PostHog, 3 review clicks in 60 days. The proposals wait on documents nobody
  opens in review.
- Precision: a false finding on dev from the first eval project (trace above).
  The mechanism is general: any unlinked earlier Fassung reads as a
  contradicting document.
- Measured never: ADR-0130 states the north-star rows `ns-notice-new-document`
  and `ns-notice-agrees` "have not been run with a model".
- Cost: $0.0746 for one check (one dev sample), about 750 times the triage of
  a whole pair.
- Shape: its result is an issue in triage, raised unasked. VISION puts a check
  finding there only when someone has to settle it. A contradiction between two
  documents may be one; a revision's own change is not.

**Where it belongs.** It is not an Änderung: it does not ask "what did this
Fassung do". If it stays, it is an Anmerkung in triage (a check finding).
ADR-0218 superseded ADR-0130 without a word on it, so the owner decides
(decision 5).

**Recommendation.** Switch it off now with a flag of its own. Do not move it
into Änderungen. Its real job (#7 in §1) becomes an **asked** check on one
fact: on a selected change, the selection bar's „{productName} fragen“
suggests „Passt das zu den übrigen Unterlagen?“. The question runs the same
instruction scoped to the selection's before and after, and excludes every
Fassung of the sheet. It comes back unasked only after three things: the two
north-star rows pass with a model; a hand-labelled run on 20 real project
uploads has ≥ 80 % of proposals judged right; and it excludes linked and
same-number documents.

---

## 4. Data and operations

### 4.1 Tables (migration by expand, switch, contract; each `secure_table`)

**`revision_pairs`**: one per compared pair.

| Column | |
|---|---|
| `id`, `organization_id` | |
| `document_id`, `version_id` | the newer Fassung |
| `older_document_id`, `older_version_id` | the earlier; same document for a same-name version |
| `link_state` | `linked`, `suggested`, `chosen` (an on-demand pair against an older Fassung) |
| `state` | `pending`, `done`, `partial`, `failed` |
| `older_label`, `newer_label` | „Index B“ or „Fassung 3“, read once |
| `engine_version`, `actor_user_id`, `started_at`, `finished_at`, `trace_id` | |
| unique | `(document_id, version_id, older_document_id, older_version_id)` |

**`revision_comparisons`** (kept, per page pair). Add `pair_id`, `older_page`,
`newer_page` (instead of one `page`), `older_index`, `newer_index`,
`drawing_number`, `method` (`geometry`, `frame_only`, `vision`), `sheet_state`
(`paired`, `added`, `removed`). `answers` moves to `revision_asked`.

**`revision_changes`**

| Column | |
|---|---|
| `id`, `organization_id`, `pair_id`, `comparison_id`, `found_at` | unique `(comparison_id, found_at)` as today |
| `number` | 1…n per pair, page then reading order; stable over reruns by box overlap |
| `newer_box`, `older_box` | shares of each page |
| `kind` | `added`, `removed`, `changed`, `moved`, `markup` |
| `figures` | up to 3 `{kind, before, after}` + `more_figures` (as `backendChangeSchema`) |
| `guard` | `fire_rating`, `level`, `dimension`, null |
| `area` | the nearest area name |
| `words`, `words_by` | the label; `rule` or `model` |
| `triage_kind`, `matters` | the decision model's, null where it did not run |
| `move` | `{shift_mm, shift_m, scale}` |
| `answer_of` | the asked Anmerkung it is evidence for, or null |
| `declared_by` | the Vermerk it matched, or null |
| `source` | `geometry`, `vision` |

**`revision_change_seen`**: `change_id`, `person_id` (a user or a `guest_…`
id), `seen_at`, `via` (`one`, `group`, `annotation`, `agent`), `group_key`;
unique `(change_id, person_id)`. Replaces `annotation_notes` and the change
rows of `annotation_bulk_notes`.

**`revision_asked`**: `pair_id`, `annotation_id`, `geometry`
(`changed_here` …), `model` (`fixed` …, `sure`), `verdict` (`looks_done`,
`moved`, `unchanged`, `look`, `unchecked`), `placed` (page, box),
`carried_annotation_id`, `carried_at`. Unique `(pair_id, annotation_id)`.
`placed` is what the carry uses; nothing asks the recheck again.

**`revision_declared`**: `pair_id`, `comparison_id`, `row` (order on the
sheet), `index_code`, `issued_on`, `text`, `state` (`found`, `not_found`,
`elsewhere`, `unread`), `change_ids`.

**`document_annotations.about_change_id`**: owned by Anmerkungen,
written by the one „Anmerkung setzen“ function.

### 4.2 BFF module `bff/revision-changes/`

Replaces `drawing-reviews/changes-*`, `comparisons-repository.ts`,
`change-items.ts`, `revision-items-backend.ts`, and `revision-notice/`.

| File | Does |
|---|---|
| `queue.ts` | plans the job on an announcement and on a suggested pair (§3.3) |
| `job.ts` | the pipeline of §3.2 per slice; steps 10 and 11 when the last slice lands |
| `engine-backend.ts` | `POST /v1/revision-changes`, zod wire |
| `repository.ts` | the five tables |
| `service.ts` | read (the three questions), seen, choose another older Fassung, align, rerun |
| `carry.ts` | carry by verdict through `carryToCurrent` with `place` from `revision_asked.placed` |
| `inbox.ts` | the row of §3.4, after the comparison |
| `touching.ts` | `changesTouching` for Räume and Maße |
| `wire.ts` | the response shape |

Backend: `packages/agent/src/agent/knowledge/revision_changes.py` (from
`revision_items.py`), route `apps/agent-host/.../routes/revision_changes.py`.

### 4.3 Operations (one per person action, same for the UI, the agent in the product and an outside agent)

| Operation | Route | Replaces |
|---|---|---|
| `revision-changes-get` | `GET /api/documents/[id]/changes?older=` → `{pair, pages[], asked[], unasked[], declared[], footer}` | the same name, which today returns comparisons only (`catalog/drawing-reviews.ts:92`) |
| `revision-change-seen` | `POST /api/documents/[id]/changes/seen` `{changeIds}` or `{group}`; a guarded change refused in a group | `revision-change-note` |
| `revision-changes-compare` | `POST /api/documents/[id]/changes` `{older}`: compare against any earlier Fassung of the chain, stored | the compare view's on-demand call for Fassungen |
| `revision-change-align` | as today | |
| `revision-changes-rerun` | `POST /api/documents/[id]/changes/rerun` | |
| `revision-suggestion-get` | `GET /api/documents/[id]/revision/suggestion` | (nothing: the agent cannot read it today) |
| `document-revision-link-set` | as today | |
| `annotation-create` with `about` | as today, one new field | |
| `annotation-update` (`status: resolved`, send back, `carryToCurrent` with `place: verdict`) | as today, one new value | |

„Gesehen“ is on the door: unlike a read mark (`ui-state`, withheld per
`headless-first.md`), others see it as a record.

### 4.4 Events: what shows whether it works

**PostHog, server side** (`posthog-server.ts`; all with `organization_id`,
`document_id`):

| Event | Properties | Answers |
|---|---|---|
| `revision_compared_on_arrival` | `link_state`, `pages`, `aligned`, `failed`, `method`, `changes`, `guarded`, `declared`, `declared_not_found`, `asked`, `ms`, `engine_version` | Does it run, how often does it fail, how fast |
| `revision_changes_opened` | `from` (`inbox`, `mail`, `file_list`, `tab`, `link_question`), `unseen`, `guarded_unseen` | Do people come, from where |
| `revision_change_seen` | `guard`, `via`, `seconds_since_arrival` | Are guarded changes seen, by how many, how soon |
| `revision_change_annotated` | `guard`, `kind` | Which changes become issues |
| `revision_asked_settled` | `verdict`, `action` (`resolved`, `sent_back`, `kept`), `agreed` | Online verdict accuracy: does the person's action agree |
| `revision_link_answered` | `basis`, `answer`, `from` | Does compare-before-ask get answered |
| `revision_overlay_used` | `mode` (`overlay`, `hold`, `swipe`, `before_after`) | Which comparing gesture people use |
| `annotation_triaged` | owned by Anmerkungen ([§4.4](anmerkungen.md#44-events-posthog)); emitted where `traceMove` sees `proposed → open` or a dismissal (`annotation-events.ts:55`) | Fixes the missing accept event |

**Langfuse:**

| Trace / observation | Holds |
|---|---|
| `revision-changes` trace per pair (`observed_surface`, `org:` tag) | span per slice and page: state, method, counts, seconds |
| decision slots `revision:triage`, `revision:verdict`, `revision:declared` | one generation each, crops left out as today (`traceable`) |
| `revision-visual-compare`, `purpose: arrival` | scans, slice 2 |
| score `revision-changes` (NUMERIC) | number of changes on the pair trace (0 written) |
| score `revision-verdict-agreed` (BOOLEAN) | on the pair trace when a person settles an asked Anmerkung |
| score `revision-declared-found` (NUMERIC) | share of Vermerke found |

---

## 5. The agent

| Where | What the agent does | What it never does |
|---|---|---|
| On arrival | Words linework-only changes, judges whether an asked Anmerkung looks done, matches Vermerke, finds a lost place; each one decision on crops, traced | Decide a guard, hide a change, resolve an Anmerkung, word a printed value |
| In chat: „Was hat sich in Index C geändert?“ | Calls `revision-changes-get` and answers with the tab's numbers, each change a place that opens it. `list_files(compare_to=…)` keeps text and table diffs, and for a drawing reads the stored changes, so the agent's comparison is the one the person sees („Nothing for the agent alone“) | Run a comparison of its own that differs from the tab |
| „{productName} fragen“ on a change | The thread starts with the change's before, after, guard, crops and pair. The suggested question is „Passt das zu den übrigen Unterlagen?“: the cross-document check, scoped to one fact, asked | Read a Fassung of the same sheet as a contradicting document |
| Delegated Anmerkung („an {productName} delegieren“) on an asked item | Reads its verdict and before/after, answers in the thread | Press „Erledigt“ |
| An outside agent over MCP, for a person | Every operation of §4.3, with that person's rights; „Gesehen“ recorded `via: agent` | Anything the person could not |
| Linking | Reads `revision-suggestion-get`, asks the person, then `document-revision-link-set` | Link without the person's yes |

The prompt is no place to explain this tab. The operations' descriptions
carry it, and the skill that #2426 deletes (`plan-checks`) is not replaced.

---

## 6. Edge cases

| Case | What happens | Why |
|---|---|---|
| Same-name re-upload | Pair = version against the version before; carry in place, at `placed` when moved | One document, one timeline |
| Cross-name, linked | Pair = newer document's published version against the older's | As today |
| Cross-name, only suggested | Compared, question shown, no carry, no inbox beyond the uploader | Evidence before the yes |
| Link taken back | Pair kept with `link_state` cleared and hidden; carried Anmerkungen stay where they are (each has undo) | A link is reversible; issues never vanish |
| The same file uploaded twice | A null pair: „Keine Änderung gegenüber Index B gefunden“ | Absence said |
| Earlier Fassung archived or purged | `older_missing` (existing reason), no list | Nothing to lay on |
| Either Fassung held in screening | Waits (`versionBytesPassedScreening`) | ADR-0086 |
| Restricted folder, licensed copy | Geometry only; no model step | ADR-0087, ADR-0064 |
| A sheet inserted in the middle of a set | Paired by drawing number; „Blatt neu“ | Fixes page-n-to-page-n |
| Sheets reordered | Paired by number | Same |
| No drawing number printed, page counts differ | Paired by best shared-text match; unmatched pages listed | Says which pages were not compared |
| Different scale or Blattschnitt | The alignment fits scale and rotation (`sheet_diff.align`) | Existing |
| Rotated sheet (not a multiple of 90°) | Aligned; the consultant-opening match is skipped as today | Existing |
| Title block only changed | „Nur Index und Datum im Schriftfeld geändert“ | A re-issue is no change |
| Planindex printed as SHX linework | Vermerke `unread`, said | The PDF has no text there (`revisions.md:962-966`) |
| New Planindex row names another sheet | Matched across the set, `elsewhere` | |
| No new Planindex row although changes exist | „Im Planindex steht für Index C kein Vermerk.“ | Job 3 |
| A dimension chain whose numbers shifted | Existing `on_chain` rule, no false change | `sheet_diff._Placed.on_chain` |
| A wall moved less than 1 mm on paper | Not seen as linework; seen if its dimension changed (guard „Maß“); footer says the floor | Physics of the method, said |
| Freehand ink annotation added to the PDF | A change of kind „Handnotiz im PDF“ | r03 |
| Page more than 35 % different | „eher neu gezeichnet“, overlay only | Existing `too_different` |
| More than 40 changes on a page | All listed, grouped by area | No silent cut |
| 500k-segment sheet | Runs to 45 s per page, else `too_heavy` with that reason | Named, never silent |
| An asked Anmerkung is a pin | Its box is 2 % of the page around the pin (`revision_recheck.py:24`) | Existing; the eval measures it |
| An asked Anmerkung is a question, not a request | Model `still` → „Hier nichts geändert“; nothing claims done | The model's question includes "what the note asks for" |
| An asked Anmerkung is delegated to the agent | Verdict shown; carry waits until the agent hands it back (`carryAcross` refuses `delegated`) | Existing rule |
| An asked Anmerkung on a sheet that left the set | „Blatt entfallen · Bitte ansehen“, stays on the earlier Fassung | Nothing orphaned silently |
| Two people press „Gesehen“ at once | One row each, idempotent | Unique per person |
| Two people settle the same Anmerkung | Existing 409 on the second | `updateDocumentAnnotation` compare-and-swap |
| A newer Fassung while open | The bar, the view unchanged until pressed | §3.4 |
| Index D arrives before anyone looked at C | B→C stays; C→D is the default pair; „gegenüber Index B“ is one choice away | Each pair is a record |
| Engine version changes | Not rerun by itself; „Neu vergleichen“ keeps numbers and seen by overlap | A rerun never moves what someone read |
| JPG, PNG, WebP | Frame overlay, asked „Nicht geprüft“ | Honest about method |
| A text PDF (a report, not a drawing) | No Änderungen tab; the preview's text diff stays | Änderungen is about drawings |
| A guest from another office | Sees the pair's changes, own seen state, may raise an Anmerkung | ADR-0210 |
| Mail attachments of one mail (a set of 12 PDFs) | Each settles; suggestions per file; one question per set when the numbers form a set | No question per file |
| The uploader is no longer a member when the job runs | The job ends quietly as today (`resolvePinnedRequesterSession`) | Existing |
| Budget spent | The geometry runs; model steps skipped and said („ohne {productName}-Auswertung“) | No spend nobody asked for. The geometry is free |

---

## 7. Proof

### 7.1 Bars, with today's baseline

"Today" is e1 on #2428's committed set / office set unless named.

| Measure | Bar | Today |
|---|---|---|
| Guarded changes found | every one | 7/7 · 8/8 |
| Guard named on what was found | every one (the tab sorts by it) | 7/7 · **6/8** |
| All changes found | ≥ 95 % | 15/15 · 24/25 (96 %) |
| Title-block change seen (as the declared block) | every one | **0/1 · 0/1** (e2: 1/1 · 1/1) |
| PDF ink markups | every one | **misses r03** (e2 finds it) |
| False changes per sheet | ≤ 1; 0 on unchanged re-exports | 0.00; 0 of 5 · 0 of 11 |
| Placed within 10 mm | ≥ 90 % (the carry lands there) | **80 % · 75 %** |
| Sheets paired right in sets with inserted, removed or reordered sheets | every one | **no such case in the set**; by construction page n to page n fails them |
| Verdict right, four ways (looks done, moved, unchanged, look) | ≥ 95 % | 29/30 · 39/41 on a three-way truth; every miss is a truth `look` that geometry cannot say |
| „Sieht erledigt aus“ where the truth is not done or look | **0** (the costly error: a raiser closes what was not done) | 2 of 71 marks would read done (g09 a1, b09 a1) |
| Vermerke read (text title blocks) | ≥ 95 % | 0 (not read) |
| Vermerk matched to the right change or „nicht gefunden“ | ≥ 90 % | 0 |
| Failed pages named | all, never silent | 0 silent |
| Ready after the Fassung is readable, ≤ 12 pages | p95 ≤ 3 min | unmeasured (the job has no trace) |
| Model cost per vector pair | ≤ $0.01 | $0 (e1), $0.0001 (e2 triage) |
| Scan pairs | set after the first measurement | e1: 0 by design; e3: never measured on scans |
| Online: verdict agreed by the person's action | ≥ 90 % once 50 settlements exist | no data |
| Workspace task 1 („find what changed and send a correction back“) | done without help by every tester; fewer steps than today | not run |

### 7.2 Next eval steps on #2428

1. **Re-attribute e3.** Split `dev_runs._by_agent` by body: „Geändert gegenüber“
   is the notice's, the rest the document check's. Re-score e3 on the
   recorded raw files. Add an `e4-document-check` row for false findings, which
   the contamination run already shows.
2. **Fix the generator path** before or with #2426 (`generator_pairs.py:18`).
3. **Four-way verdict truth** and adversarial asks: the place changed, but not
   as asked („Tür verbreitern“ while the door moved; „Fenster 1,20“ now 1,00).
   Add `e2-recheck` (`revision_recheck.recheck` with `look=True`), today's
   model verdict, which was never measured, beside e1.
4. **Planindex truth** in `truth.json`: each pair's revision-table rows and the
   change each names, including a row with no change and a change with no row.
5. **Sets:** the ArchiCAD 3-page office plan with a sheet inserted, one removed,
   two swapped; a 24-sheet set built from the generator.
6. **Small symbols** for `MIN_CHANGE_MM`: a socket, a smoke detector, a floor
   drain added or removed at 1:100 and 1:50.
7. **SHX plans:** one AutoCAD export whose text is linework (assumption: common
   for offices on AutoCAD with SHX fonts; verify by counting text-less title
   blocks among dev's office PDFs).
8. **Scans:** print the committed pairs to 200 dpi raster PDFs with a 0.5°
   skew and noise; plus one real scanned pair from a pilot office. This sets the
   scan bar and decides decision 6.
9. **Real pairs labelled by hand:** 30 pairs from at least 3 pilot offices
   (with consent), not written edits, each with the asked Anmerkungen the office
   really set. Today's real set has 3 (r02–r04).
10. **The heavy sheets** `b231ea72`, `134b2ac2` for time per page.

### 7.3 Running real pairs on dev, properly

#2428 typed base64 through the MCP door; 4 of 9 transcriptions broke a file.
Two layers instead:

- **The engine, in process, against dev's models** (the CI gate stays offline).
  The pipeline is a pure function of two PDFs. `runner score --live` calls it
  in process and sends the model steps to dev's gateway with dev credentials,
  traced to dev Langfuse with the tag `eval:revision-diff` and the pair name.
  No upload is needed. Cost and verdicts come from those traces. CI runs the
  same with recorded decisions.
- **End to end on deployed dev, by a script, never by typing.**
  A new task, `evals:revision-diff:dev`, signs in as a dedicated eval user of a dev eval
  organization (the session the `verify-locally`/`agent-browser` flow already
  obtains). Per pair, it then:
  1. creates a project (`project-create`);
  2. uploads both PDFs through the browser's multipart route
     (`POST /api/documents/upload`, the newer with `revisionOf`);
  3. checks each digest with `document-download`;
  4. waits for the job;
  5. reads `revision-changes-get`;
  6. scores with the same `score.py`.

  The manifest of dev ids is written to `~/revision-eval-data/dev.json`, so a
  rerun after a deploy reuses the uploads and only re-triggers
  `revision-changes-rerun`. Before and after every engine change, like the
  knowledge golden run (`testing-and-verification.md:830-838`).

---

## 8. Decisions for the owner

1. **Carry asked Anmerkungen to the new Fassung by verdict automatically on arrival (with undo per row), or one press „Alle übernehmen“?** Recommend automatic: 0 carries by customers in 90 days shows a press is not made, the comparison already computed the place, and undo makes it reversible at no extra cost.
2. **Verdict words: „Sieht erledigt aus“ (the site photo's) or „Eingearbeitet“ (the design doc's)?** Recommend „Sieht erledigt aus“: one product, one word for a model's reading. It costs nothing, and it does not claim what only the raiser confirms.
3. **Compare a suggested pair before anyone links it, and put the result into the „Ist das die nächste Fassung?“ question?** Recommend yes: the geometry is free, the BFF already reads the suggestion at settle, and without it unlinked uploads (mail, consultant sets) get no Änderungen at all.
4. **Mail for a guarded change or for a verdict on someone's own Anmerkung, if unread after 60 min?** Recommend yes, for those two cases only: today a fire-rating change reaches nobody outside the app, and two cases keep the mail rare.
5. **The cross-document check: switch it off now with a flag of its own, keep it out of Änderungen, and offer it as an asked question on a change?** Recommend yes: it has a reproduced false finding, it has never been measured, and it has no seen use. Switching off is one flag. Read the Production split of the 97 hints first (one query).
6. **Scans in the first slice: overlay and „nicht geprüft“ only, with vision only after a scan eval?** Recommend yes: vision on vector plans scored 0/7, nothing is known on scans, and the overlay costs nothing. This ships the vector path, which is most of the value, faster.
7. **Lift the caps: no 40-per-page list cut and all pages (in slices of 12), keeping the 35 % "neu gezeichnet" rule?** Recommend yes: the 40 protected an Anmerkung limit that no longer applies, and a cut list is a silent miss.
8. **Number Änderungen per pair (1…n), apart from the Anmerkung numbers?** Recommend yes: they stop eating the sheet's Anmerkung numbers (`sheetNumberFloor`), and a meeting can still say „Änderung 3“.
9. **The consultant's plan laid on ours (the Durchbruchsplan openings): keep it as an operation without new UI in this slice?** Recommend yes: it is not an Änderung, it works today through `document-revision-compare`, and giving it a gesture is a separate design.
10. **Who must see a guarded change: each person for themselves, or one named reviewer of the round?** Recommend each person, with faces on the row: no new role, and the project lead sees at a glance who has not looked.
11. **Run the end-to-end eval on dev by script in a dedicated eval organization, before and after every engine change?** Recommend yes: it is a day's work, it removes the transcription errors that cost #2428 9 of 15 dev pairs, and it reuses the golden-run habit.

---

## 9. Not built, and why

| Not built | Why |
|---|---|
| A change judged allowed or forbidden („REI 30 reicht hier nicht“) | The person designs and signs. The agent answers when asked, with sources |
| Resolving an Anmerkung on „Sieht erledigt aus“ | A reading is not a decision |
| The cross-document check unasked on upload | §3.12 |
| Comparing line weights, colours and placed images | The method reads vector geometry and text; said in the footer (`NOT_COMPARED`) |
| DWG, IFC | DWG is not stored as drawings. IFC models have their own revisions in the BIM view |
| Cumulative B→C→D in one view | Any earlier Fassung can be chosen as the other side; a three-way view teaches nothing a two-way one does not |
| Clash detection between disciplines (TGA against Architektur) | A check across documents, not a Fassung's change |
| Auto-linking without a person's yes | The stand „one current revision, set by a person“. Compare-before-ask (decision 3) removes most of the friction. Revisit with the link-answer rate (`revision_link_answered`) |
| Vision on scans in slice 1 | Unmeasured; decision 6 |
| A legend, a tour, an intro | ADR-0218 |
| Offline use on site | The tablet case needs a network today; an offline workspace is its own decision |

### Assumptions to verify

| Assumption | How to verify |
|---|---|
| Austrian office title blocks carry a revision table with Index, Datum, Änderung (text) and Name, newest row at the top or bottom depending on the office | Read the title blocks of the office plans on dev (`fde360e2`, `b6626f46`) and of 20 pilot-office sheets; count tables, the column order, and whether the text is real text |
| AutoCAD offices often print title-block text in SHX fonts, so it is linework | Count text-less title-block boxes in `document_page_map` rows with a title-block box but no `drawing_number` read |
| Consultant sets run 24 to 60 sheets in one PDF | Page counts of mail attachments filed in pilot projects |
| Most new Fassungen arrive under a new file name, unlinked | Count documents with a `revision_suggestion` and no `superseded_by` in Production, against confirmed links |
