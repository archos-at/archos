# Anmerkungen in the document workspace

Status: proposed, 2026-12-10. The decisions it needs are collected in
[`document-workspace.md`](../document-workspace.md#open-for-the-owner).

The Anmerkung's part of [`document-workspace.md`](../document-workspace.md), following ADR-0218. Paths are relative to `apps/workspace/` unless they start with `docs/`, `packages/` or `ci/`.

Premises taken as given:

- PR #2426 is not merged, but Abgleich (plan checks) and the room schedule check are treated as gone. That PR removes `noteNotRaisedOnRunningChecks` and records `setFindingAside.canvas` as a gap for "document-workspace slice 2".
- Measurements and kept rooms move to Maße and Räume, and kind `change` moves to Änderungen. Each of those has its own slice. New counts are kept as Maße; old kept counts stay Anmerkungen (M4).
- This slice owns what stays: the Anmerkung, its thread, whose move it is, proposals, carrying, private questions, export, and the `about` link that every other object writes through.

---

## 1. Jobs, ranked by value

| # | The architect's job | Evidence |
|---|---|---|
| 1 | **Send a correction and see it come back done.** At the desk: „Tür Bad 1.05 auf 90 cm“ to the Zeichnerin, then „Eingearbeitet“, then a check, then „Erledigt“. | The default kind is Korrektur (`draft-card.tsx:69`). The done and send handshake is already built (`done_at/done_how/sent_at`, `bff/drawing-reviews/service.ts:221` `sendDone`; German copy „Eingearbeitet“, „Nichts zu ändern“, „Bestätigen“, „Zurückgeben“ in `i18n/dictionaries/de/files.ts:2281-2291`). On dev, the BCF test model carries imported topics of type Issue and Request. The design's six first-day tasks include „set an Anmerkung for a colleague“ and „send a correction back“. |
| 2 | **See what waits on me, across documents.** Monday morning, and on site with a tablet. | Production, 90 days, `feature_events`: `team.inbox` had 118 uses by 14 people in 4 offices. „Offene Punkte“ (`/files/open-points`) had 18 visits in 7 projects. Those are the only Anmerkungen surfaces customers use besides the page. |
| 3 | **Ask the agent about a spot and keep the answer there.** „Ist die Brüstung hier hoch genug?“ asked privately, then shared once the answer is right. | ADR-0218 makes a question a private Anmerkung. Today an answer card lives only in the browser, and there are six entry points to the same ask (design doc, „Asking the agent“). |
| 4 | **Carry open points to the next Fassung and know which were done.** | 0 `annotation_carried` events in 90 days. Today carrying is a manual, per-mark field on `annotation-update` (`carryToCurrent`, `types.ts:151`). Open marks of an older Fassung stay as dotted ghosts until someone carries them. The design's Änderungen tab answers this as „Angefragt“. |
| 5 | **Decide what the agent found.** | 97 `hint` proposals in 90 days (56 `author_kind=piloti` and 41 `agent`, in 4 offices, on about 50 documents), and none was dismissed. Acceptance is not in PostHog (`service.ts:405-415` emits only closed and reopened). | <!-- brand-history -->
| 6 | **Hand the list on**: a Protokoll for the Jour fixe, a marked plan for a consultant without an account, Excel for the Bauherr. | 0 `report_exported` events with kind `annotations` or `open_points` in 90 days. The Protokoll exists, but it lists measurements as points (`export.ts:76-88`). pdf-lib 1.17.1 and exceljs 4.4.0 are already dependencies. |
| 7 | **Run a round or a meeting with consultants and guests.** | The flags `review-invites` and `review-meetings` are not targeted at any office. There is no usage. |

Design for the first use. The user counted 3 review clicks in production in 60 days. In 90 days there were 2 Anmerkungen made by a person, against 598 document previews by 16 people.

---

## 2. Today

### 2.1 What is broken or missing

| # | Where | What is broken or missing | Data |
|---|---|---|---|
| T1 | `service.ts:159-162`, `drawing-tape/kept-rooms.ts:83-86`, `sheet/use-sheet-screen.tsx:417-434` | **Measurements, kept rooms and kept counts are Anmerkungen.** Each one emits `annotation_created` (`kind=hint`) and calls `traceSet`, which tells the document's people „… hat N Anmerkungen gesetzt“. | The 2 person-made hints in 90 days may be measurements. The event has no `shape`, so nobody can tell. |
| T2 | `export.ts:76-88` `selectMarks` | The Protokoll does not filter shapes. Measurements, kept rooms and counts print as points of the meeting. | 0 exports, so nobody has seen it yet. |
| T3 | `repository.ts:134-171` `tallyLiveMarks` | The Dateien chip leaves out measure shapes, but counts change items (inserted as `proposed`, `changes-job.ts:159-185`) as „Vorschläge“ and kept counts (region hints) as „offen“. | — |
| T4 | `search/providers-repository.ts:75-90` `annotationWhere` | Search runs ILIKE over body and replies with no shape filter. It finds measurements and counts as Anmerkungen. There is no visibility filter either, because no visibility exists yet. | 0 searches over Anmerkungen in 90 days. |
| T5 | `ui/features/documents/lib/review-balls.ts:67` | `proposed → reader.canDecide ? 'you' : 'office'`. **Every proposal sits in „Bei Ihnen“ of everyone who may decide.** Ten people on a project means ten copies of the same task, and no one owns it. | 97 proposals, 0 dismissed. |
| T6 | `set-aside.ts:39-43`, migration 0292 `…_set_aside_closes_a_finding` | **Setting aside with a reason only works for a mark that has a `finding`.** The document check proposes contradictions with no `finding` (`document-check/check.ts:20-31`), so a dismissed contradiction comes back on the next upload. The only person-facing control was on the plan check page (`plan-checks.ts` copy, deleted by #2426). | `setFindingAside.canvas` is a gap in parity.config after #2426. |
| T7 | `annotation-events.ts:34-67`, `service.ts:405-415` | **Accepting a proposal emits no PostHog event.** It is recorded in three other places. `traceMove` writes the WorkOS audit event `agent.mark.decided` (taken_over or dismissed). `bff/langfuse/decision-score.ts` writes the `piloti-decision` score, but only when the row traces to an `agent_changes` op `create`. The row itself has `accepted_at`. | The acceptance rate is unknown in PostHog. | <!-- brand-history -->
| T8 | `annotation-carry.ts:26-60`, `recheck.ts:16` | **Carrying in place changes only `version_id` and keeps the old coordinates.** No verdict is attached. Recheck only works between two *documents* (`loadRevisionPair`), and only from the revision-compare UI (`revision-compare/use-mark-recheck.ts`). `carryAcross` (`:64`) uses the alignment, but `placeOnNewer` leaves out a mark it cannot place (`carry-place.ts`). | 0 carries. |
| T9 | `types.ts:116-128`, `service.ts:112-165` | **Create has no version field.** The row is stored on `doc.publishedVersionId`, at the coordinates the person saw. If Fassung C arrives while the person drafts on B, the pin lands on C at B's place. `kept-rooms.ts:60-65` refuses with 409 `version-changed`; that is the only create path that checks. | — |
| T10 | `types.ts:130-160` | **Update has no place fields.** A misplaced pin can only be deleted and set again, and deleting loses its thread. | — |
| T11 | `lifecycles.ts:20` | `dismissesByUpdate = from === 'proposed'`. A person cannot withdraw their own open Anmerkung except by resolving it („Erledigt“), which counts as done. | — |
| T12 | `draft-card.tsx:89-97` | The first person @-mentioned silently becomes the assignee, unless one was chosen. | — |
| T13 | `review-panel.tsx:190` | `SHOWN = 8` rows per group, then „{count} weitere“. There is no text search and no filter beyond the groups. The list returns every thread in full; the worst case is `MAX_ANNOTATIONS_PER_DOCUMENT 500 × MAX_REPLIES_PER_ANNOTATION 200` (`types.ts:39-40`). | — |
| T14 | `bff/guest-review/guest-service.ts:115-150` | A guest's Anmerkung goes to `officeReviewerOf` and **nobody is told** (documented debt). | The flags are off. |
| T15 | `inbox/delivery.ts` | Only the `InboxEmailSender` interface exists, so no mail is ever sent. A guest without an account never hears about anything. | — |
| T16 | `bcf-export.ts:66,73` | BCF only covers model marks (`anchor === 'view'`, not proposed). There is no marked-up PDF and no Excel export of Anmerkungen. | — |
| T17 | `bff/revision-notice/notice.ts:114-137` | Unasked image comparisons propose region `hint` Anmerkungen whose basis starts „Bildvergleich mit „{older}“ …“. **In the workspace these are Änderungen, not Anmerkungen.** If they stay, the same change shows twice. | Unknown share of the 97. The split is SQL M5 in §4.6. |
| T18 | `bff/annotations/` (no `about`, no visibility) | An Anmerkung cannot say which room, measurement or change it is about, and it cannot be private. | — |
| T19 | Person inks | **Already built.** ADR-0211 (2026-12-04) adds the `person_inks` table (migration 0298), 8 hues `[250, 352, 176, 320, 56, 215, 290, 265]`, least-used assignment, and `bff/person-inks/`. `ui/components/ui/avatar-identity.ts` reads stored inks (`knownInk`, `paperInk`, `identityInk`). The brief's claim that it still hashes over 10 hues is out of date. Pins use the raiser's ink (`page-marks.tsx:24-25`). | — |

### 2.2 What works and stays

- Whose move:
  - `holderOf` and `ballOf`, with the groups „Bei Ihnen“, „Bei {name}“, „Nicht zugewiesen“, „Beim Büro“, „Zur Kenntnis“ and „Erledigt“.
  - The server copy in `bff/drawing-reviews/holder.ts`.
  - The remind key E (`remindHolder`, `service.ts:276`).
- Inbox types:
  - `annotation.assigned_to_you` with due, due_soon, overdue, nudged and done.
  - `annotation.activity` and `annotation.mentioned`.
  - Push is folded per burst.
- The due reminder job `annotation_due_reminders`, daily at 06:45 Europe/Vienna.
- The optimistic status check `expectedStatus`, which raises 409 (`service.ts:308`), so two people cannot both decide one proposal.
- Thread replies by the agent through wakes (ADR-0106; flag `agent-thread-replies`; at most 6 per mark per hour and 50 per person per day).
- Photos on Anmerkungen (`annotation_photos`, 0303) and site-photo checks (`mark_site_photos`, 0289).
- Model marks with BCF 2.1/3.0 in both directions (`bcf-map.ts`: hint→Hint, question→Question, defect→Defect).
- The Protokoll as PDF, DOCX or MD.
- `holdBackSetAside`, the place matching that keeps a set-aside finding from being raised again (`set-aside.ts:153-180`):
  - the same state;
  - an equal `subjectKey`;
  - the same page with half overlap, centres within 2 %, or a point inside a region grown by 2 %.

---

## 3. Design

### 3.1 What an Anmerkung is after the switch

An Anmerkung is something a person wants someone to do, answer or know, at a place or about the whole document.

| Field | Values | Who sets it |
|---|---|---|
| Kind | „Korrektur“ (defect), „Rückfrage“ (question), „Hinweis“ (hint) | the raiser; editable by raiser and holder |
| Place | pin (`point`), cloud (`region`), or whole document (`anchor='document'`, new) | the gesture |
| About | none, or one Raum, Maß or Änderung, plus a label snapshot | „Anmerkung setzen“ on that object |
| Visibility | office, or private („Nur für Sie“) | an ask starts private; a person's Anmerkung starts office |
| Holder | from `holderOf`: assignee, raiser after „Eingearbeitet“, office | the person, the ball actions |
| Number | „Nr. 12“, given when the row enters the office's list | the server |
| Status | Vorschlag, Offen, Erledigt, Verworfen | the lifecycle (`lifecycles.ts`) |

**Kinds survive.** Each kind sets the next step and the BCF topic type:

- A Korrektur is done with „Eingearbeitet“ or „Nichts zu ändern“, then confirmed.
- A Rückfrage is done when it is answered.
- A Hinweis is done when it is noted („Zur Kenntnis genommen“).

Dropping kinds would break the BCF round trip with Revit, Solibri and BIMcollab, and the done-versus-answered split. Keeping them costs nothing.

*Explains itself:* the kind control shows the next step under each label. The words come from the existing `ball.ask` copy (`files.ts:2279`):

> **Korrektur** · wird eingearbeitet  **Rückfrage** · wird beantwortet  **Hinweis** · zur Kenntnis

**Pins against clouds:**

- With the Anmerkung tool (key C), a click sets a pin and a drag sets a cloud. The cloud is a rectangle drawn with a revision-cloud edge, as architects draw it by hand.
- A lasso selection followed by „Anmerkung setzen“ takes the lasso's bounding box as the cloud.
- A selected Raum, Maß or Änderung gives its outline's box, and writes `about`.
- „Zum ganzen Plan“ (the composer at the foot of the tab) sets no place.
- Measure shapes (`line`, `path`, `polygon`) are no longer Anmerkungen.

### 3.2 Making one

The gesture is select, then act. With nothing selected, C or the bar's „Anmerken“ starts the tool. With a selection, the bar offers „Anmerkung setzen“ and „{productName} fragen“ (Enter).

The draft card opens at the place:

```
┌ Neue Anmerkung ────────────────────────────── Nur für Sie ▢ ┐
│ [Korrektur · wird eingearbeitet] [Rückfrage] [Hinweis]      │
│ Titel (optional)                                            │
│ Worum es geht · @ für Personen · # für Dokumente            │
│ zu Raum 1.05 Zimmer  ×            ← only when from a Raum   │
│ Bei: Sie ▾   Fällig: — ▾   📷 Foto                          │
│                                   [Abbrechen] [Setzen ⌘↵]   │
└─────────────────────────────────────────────────────────────┘
```

**Defaults and why:**

- **The holder defaults to the raiser** („Bei: Sie“), not to nobody. Today an Anmerkung with no assignee lands in „Nicht zugewiesen“, which is nobody's list. With the default, it stays in someone's „Bei Ihnen“ until handed on.
- The first @ mention **visibly** fills „Bei“. The chip changes to „Bei: Anna“ with an ×, so the rule of `draft-card.tsx:89-97` stays but is no longer hidden.
- The fact goes in as the first line when the Anmerkung comes from an object: „1.05 Zimmer: 13,10 m², Fenster 1,20 m²“ (design doc). The person writes below it.
- Due dates offer the chips „Morgen“, „Freitag“, „In 1 Woche“, plus a date field. The day appears on the row as „fällig Fr 12.12.“.
- „# für Dokumente“ links another document of the project, such as a Detail, a Schnitt or the Statik, as a chip. Nothing is uploaded except photos.

**The Fassung:** the draft knows the Fassung it was drawn on and sends `versionId`. If C arrived meanwhile, the server stores the Anmerkung on B and carries it at once, like every open Anmerkung of B (§3.6). Nothing is refused and nothing lands at a wrong place. *Explains itself:* the thread's first system line says „Auf Fassung B gesetzt, nach C übertragen · Ort nachgeprüft“.

**After saving:** the pin appears in the raiser's ink. The row appears in the right group with its new number, and the toast says „Nr. 13 gesetzt · bei Anna“.

### 3.3 The thread

- Replies use the existing composer, with @ for people, @{productName} for the agent (a wake), # for documents and 📷 for photos. A tablet opens the camera (`capture="environment"`).
- Ball actions sit above the composer, phrased for the reader and drawn from `ballActions`: „Eingearbeitet“, „Nichts zu ändern“, „An {name} senden“, „Bestätigen“, „Zurückgeben“, „Zur Kenntnis genommen“ and „Erledigen“.
- System lines are short, carry no avatar, and can be undone while they are the last line:
  - „Anna hat Bei auf Tom gesetzt“
  - „Fällig Fr 12.12.“
  - „Nach Fassung C übertragen · Hier nichts geändert“
  - „Pin verschoben von Tom“
  - „Mit allen geteilt“
- „Wieder öffnen“ (`files.ts:2724`) opens the composer with the placeholder „Warum wieder öffnen?“. The reason is optional and the ball goes to the assignee.
- Withdrawing (T11): while only the raiser has written, ⋯ offers „Löschen“. Afterwards it offers „Erledigen · Hat sich erledigt“, which resolves with `done_how='no_change'`. There is no new status.

### 3.4 Whose move

The groups are unchanged, in this order:

1. „Bei Ihnen · {count}“
2. „Zur Kenntnis · {count}“
3. „Bei {name} · {count}“ per person
4. „Nicht zugewiesen · {count}“
5. „Beim Büro · {count}“
6. „Erledigt · {count}“
7. New, at the end: **„Ihre Fragen · {count}“**

Each row carries one ball line built from `ball` (`files.ts:2274-2280`):

> **Nr. 12** Tür Bad auf 90 cm · Korrektur
> Sie → Anna · einarbeiten · fällig Fr 12.12. · 3 Antworten, zuletzt Tom gestern

**Proposals no longer sit in everyone's „Bei Ihnen“.** A proposal belongs to `proposed_for`:

- the person who asked, for a proposal made in an ask or a thread;
- the person who uploaded the Fassung, for an unasked proposal (the document check);
- the document's owner when the uploader has left the office.

Others see proposals in a folded group, „Vorschläge von {productName} für {name} · {count}“, and may decide them. This changes one line, `review-balls.ts:67`, plus the server copy in `holder.ts`.

- **Assignment:** „Bei ▾“ lists the project's members, and in an open round its guests (`isAssignable`, `annotation-access.ts:35-41`). It also lists „{productName}“, which is the existing delegation (`delegateToPiloti`).
- **Due dates and reminders:** these stay as built: the daily 06:45 job, and the inbox variants due_soon and overdue. On the row, „überfällig seit {day}“ is shown as text, not only in colour.
- **Remind:** E on a row whose ball lies with someone else (`remindHolder`). After pressing, the row says „erinnert · heute“, which also stops a second press.

### 3.5 The agent's proposals

A proposal is drawn dashed in `--paper-ink`. Its tip says „Vorschlag von {productName} · {basis}“.

Selecting one shows three actions in the bar:

| Action | Key | Result |
|---|---|---|
| „Übernehmen“ | Enter | open, numbered, holder = the decider unless the proposal named one |
| „Bearbeiten“ | B | the draft card filled in; „Setzen“ accepts it with the edits |
| „Verwerfen ▾“ | ⌫ | dismissed with a reason; it does not come back |

**The set-aside control** closes the gap `setFindingAside.canvas`:

```
Verwerfen – {productName} schlägt das hier nicht wieder vor
  ● Hier nicht relevant          (⌫ chooses this)
  ○ Gewollt so
  ○ Mit dem Bauherrn abgestimmt
  ○ Stimmt nicht
  Eine Zeile dazu (optional)
```

- ⌫ dismisses at once with „Hier nicht relevant“. The toast reads „Verworfen · Hier nicht relevant · Grund ändern · Rückgängig“ and stays for `DECISION_UNDO_MS` (`use-document-review.ts:60`).
- „Stimmt nicht“ is new (`set_aside_reason='wrong'`). It separates the agent being wrong from the agent being right but unwanted, and that split is what makes acceptance tell us about quality.
- **Every dismissal is remembered**, from any source, not only findings. Today's „Verwerfen“ (PATCH to dismissed) and the set-aside operation become one path, with the default reason `not_relevant`.
- **Not raised again** for any proposal: `holdBackSetAside` matches on source, kind and subject, and the place by `placeOnNewer`. The document check gets `finding='deviation'` and a `finding_subject` (the two document ids and the topic), so its proposals can be matched.
- **Revision-notice proposals** stop being Anmerkungen; they become Änderungen (T17). See decision D6.
- „Durchgehen“ (existing) walks the proposals one by one with Enter, B and ⌫, then → for the next one. The header counts „3 von 7“.
- When proposals are held back, a line at the head of the proposals reads „{count} früher verworfene Vorschläge nicht erneut gezeigt · Anzeigen“, adapted from the plan-check copy.

**Acceptance becomes measurable** through the event `annotation_triaged` (§4.4). It is emitted for accept, edit-and-accept and dismiss, with reason, source, kind and how long the proposal waited.

- The acceptance rate per source is `accepted / (accepted + dismissed)`.
- Precision is `1 − wrong / decided`.
- The Langfuse score and the audit event stay as they are.

### 3.6 Carrying to a new Fassung

**Today:** carrying is manual, the place is kept, and there is no verdict (T8).

**Design:** when a Fassung arrives, every open Anmerkung of the previous Fassung moves to it on its own. The Änderungen engine (slice 3) gives each one a verdict, and the Anmerkung takes the place the comparison found.

| Verdict from Änderungen | Copy | Pin | Ball |
|---|---|---|---|
| fixed, sure ≥ 2/3 | „Sieht erledigt aus“ | moves to `placed` | goes to the raiser to confirm, as a site photo that looks fixed does today: „Bestätigen“ or „Zurückgeben“ |
| still | „Hier nichts geändert“ | moves to `placed` | stays with the holder |
| still, place moved more than 2 % of the page | „Anderswo geändert“ | moves to `placed` | stays |
| changed, gone, unsure, unread | „Bitte ansehen“ | stays at the old place, marked „Ort nicht nachgeprüft“ when unplaced | stays |

- The agent never closes an Anmerkung. „Erledigt“ is always a person's click, in the Änderungen tab or the thread.
- Each carry writes an `annotation_moves` row and a thread line with „Rückgängig“.
- **Until the Änderungen eval passes its bar** (verdict right on at least 95 % of asked Anmerkungen; design doc, „How it is proven“), carrying happens on its own but the pin moves only when the alignment is sure. The verdict is shown but moves no ball. This is decision D7.
- **Across documents**: when a new document replaces the old one (`supersededBy`, `carry.ts`), `carryAcross` stays. It creates a new linked row on the new document with its own number and closes the old one with „Nach {document} übertragen“, because numbers are unique per document.
- **A delegated Anmerkung** (`delegated_by`) is skipped across documents, as today (`annotation-carry.ts:64`). Its row says „Bei {productName} in Arbeit · nicht übertragen“.
- **Model views** (`anchor='view'`) carry only to a model (`viewpoint-carry.ts:52`), as today.

### 3.7 The round, the meeting and guests

All three stay behind `review-invites` and `review-meetings` in this slice, and live in the Anmerkungen tab as the design doc says. Two fixes ship with this slice:

- A guest's Anmerkung tells the office reviewer through `annotation.assigned_to_you`. The thread says „Von {guest} (Gast) eingebracht“.
- The first time an office is targeted with `review-invites`, guests get mail, using one `InboxEmailSender` implementation. Members keep the inbox and push only (D13).

**Guests see:**

- only rows whose `shared_with` holds them or `*`;
- no private questions and no proposals.

**Guests may:**

- raise a Hinweis, Rückfrage or Korrektur, as today;
- reply, and mark „Eingearbeitet“ when they hold the ball.

**Guests may not** ask the agent in this slice (D15).

### 3.8 Elsewhere

**Inbox and notifications.** A new Anmerkung tells the holder (`assigned_to_you`) and the people mentioned (`mentioned`), not every person on the document. Today `traceSet` (`service.ts:162`) tells everyone, and each measurement made that noise. This is decision D12. Replies tell the participants (raiser, holder and repliers), as today.

**Filters and search.** The list header holds:

- „/“ for search over number, title, body and replies; „12“ or „#12“ jumps to Nr. 12;
- filter chips: „Bei mir“, „Überfällig“, „Korrekturen“, „Rückfragen“, „Von {productName}“, „Seite {n}“, „zu Räumen“ and „Erledigte zeigen“.

Filtered-out pins hide. A line above the page reads „14 von 200 gezeigt · Alle zeigen“. The project's „Offene Punkte“ gains the same chips. Its keyset pages of 100 stay (`project-repository.ts:89`).

**Export** („Exportieren ▾“ in the tab's ⋯ menu):

- „Protokoll (PDF, Word, Markdown)“ exists. It now lists Anmerkungen only.
- „Plan mit Anmerkungen (PDF)“ is new. It contains:
  - each page of the current Fassung with numbered pins and clouds in the raisers' inks, drawn with pdf-lib onto the original PDF while respecting CropBox and /Rotate;
  - a list page: Nr., Art, Bei, Fällig, Text, last reply.
  - Image documents (JPG, PNG, WebP, since #2424) are embedded as a page first.
- „Als Excel“ is new, built with exceljs. One row per Anmerkung, with the columns Nr., Titel, Art, Status, Bei, Fällig, Seite, Fassung, Eingebracht von, am, Antworten, Letzte Antwort, Link.
- „BCF“ stays for model marks only (§9).

**The `about` link:**

- An Anmerkung row shows „zu Raum 1.05 Zimmer“. A click selects the room on the page and opens Räume.
- A Raum, Maß or Änderung row shows a chip „⚑ 2“, its open Anmerkungen. A click filters Anmerkungen to them.
- If the object goes away (a room that is no longer in Fassung C), the label snapshot stays and reads „zu Raum 1.05 Zimmer (nicht mehr in Fassung C)“.

### 3.9 „Ihre Fragen“, the private group

The gesture is to select, then „{productName} fragen“ or Enter. The whole document can be asked from the composer at the foot of the tab („Zum ganzen Plan fragen“, with the suggestion chip „Plan prüfen“).

- The question is an Anmerkung of kind Rückfrage with `visibility='private'`, held by the agent while it works and by the asker once it is answered. It gets no number.
- The row reads:
  > Frage · Brüstung hoch genug? · {productName} antwortet …

  and once answered:
  > Frage · Brüstung hoch genug? · beantwortet · Mit allen teilen
- The badge „Nur für Sie“ is visible in the card and on the row. The pin is hollow and grey, and only the asker sees it.
- **„Mit allen teilen“** flips the visibility to office. It assigns a number, keeps the whole exchange and its sources, and writes „Mit allen geteilt“. Nothing is copied.
- **Proposals the agent makes in a private ask stay private**, held by the asker and nested under the question as „2 Vorschläge“. Accepting one makes it an office Anmerkung. Sharing the question does not accept them.
- **Confinement:** if the answer read a restricted folder (ADR-0087), sharing is refused. This reuses `requireMayLeaveConversation` (`bff/conversations/restricted-egress.ts:52`). The copy says „Diese Antwort stützt sich auf Dokumente, die nicht alle Beteiligten sehen. Teilen ist deshalb nicht möglich.“
- **The runner** is one: the server's wake job (ADR-0106), with a new trigger `asked`. Private asks count against the person's 50 wakes per day. „Plan prüfen“ is one ask.
- **Readers:** the asker only. The agent sees the question in that turn; no other person sees it, including in search, „Offene Punkte“, exports, BCF and counts.

### 3.10 Person colours

There is nothing to build for the colour itself: ADR-0211 stores one ink per person, as the owner decided on 2026-12-04. The semantics are:

- The pin and the cloud take the raiser's `paperInk`. An accepted proposal takes the accepter's ink (`page-marks.tsx:24-25`, unchanged).
- State never depends on colour:
  - filled means it is with you;
  - a ring means it is with someone else;
  - dashed means a proposal;
  - dotted means it comes from an earlier Fassung and has not been carried;
  - hollow grey means „Nur für Sie“.

  The number sits inside the pin.
- *Explains itself:* there is no legend, because the legend goes in slice 1. The tip says it on hover or long press: „Nr. 12 · eingebracht von Tom · bei Ihnen · fällig Fr“, from the existing `pinTip` with `raisedBy` and `with`.
- Guests: whether a `guest_<uuid>` gets a stored ink is an assumption. Verify in `bff/person-inks/known.ts`. If not, guests use the neutral `--paper-ink`, and the tip names them „(Gast)“.

### 3.11 Volume: 200 Anmerkungen on one document

- **List:** `annotation-list` gets `view=summary`. That returns the row fields, `replyCount`, the last reply's author and time, and the `about` label. The thread loads on open (`annotation-get`). At 200 rows with 20 replies each, the payload goes from about 4,000 replies to 200 summaries.
- The list is virtualized. A group shows all of its rows when it is „Bei Ihnen“, and otherwise `SHOWN = 8` with „{count} weitere“ (unchanged).
- **Pins:** `lib/pin-stacks.ts` stacks pins closer than `STACK_PX = 20` px, or 44 px on touch, into a badge with a count. A click lists them: „Hier {count} Anmerkungen: {numbers}“ (`files.ts:2269`).
- The search and filter chips of §3.8 are what make 200 usable. Without them the list is a scroll.

### 3.12 Every state

| State | What the person sees | What makes it clear |
|---|---|---|
| Empty | „Noch keine Anmerkungen. Klicken Sie in den Plan und drücken Sie C – oder fragen Sie {productName} unten.“ plus the ask composer at the foot | the one line names the gesture; the composer is right there |
| Loading | the page renders, and the list shows three skeleton rows per group; pins appear when the list arrives | the page is never blocked by the list |
| Partial (the list failed) | the page and its pins from cache if any; „Anmerkungen konnten nicht geladen werden · Erneut versuchen“ | names what failed, and offers one action |
| A thread fails on open | the row stays; „Verlauf konnte nicht geladen werden · Erneut“ | — |
| A save fails | the draft stays open: „Nicht gespeichert · Erneut senden“; the text is never lost | — |
| Offline, on site | the draft is kept on the device: „Offline – wird gesendet, sobald Sie wieder online sind“; the photo stays with it | the line on the card |
| Two people decide one proposal | the second gets 409 from `expectedStatus` (`service.ts:308`); the row refreshes with „Schon übernommen von Anna“ | the row shows the winner |
| Two people assign at once | last write wins; both system lines stay in the thread | the thread records it |
| A viewer (read-only member) | reads everything shared; may ask privately; „Anmerkung setzen“ is disabled with „Sie können hier nur lesen“ | the reason sits on the control. *Assumption:* who may create is decided in `annotation-access.ts`; verify |
| A guest | §3.7 | „(Gast)“ on their rows |
| A newer Fassung arrives while open | the header line „Fassung C ist da · Ansehen“; the open thread and any draft stay; carrying runs on the server | the draft's system line (§3.2) |
| Tablet on site | pins and stacks at 44 px; long press selects; the bar sits at the bottom edge within thumb reach; the camera opens from 📷 | — |
| Keyboard | C tool; Enter ask or accept; ⌫ dismiss; ↑/↓ move through the list and pan to the pin; R reply; E remind; / search; Esc close. Every pin is a button labelled „Nr. 12, Korrektur, bei Anna, fällig Freitag“ | keys are shown in the bar's tooltips. *Assumption:* no clash with the shell's keys of slice 1; verify against its key map |

---

## 4. Data and operations

### 4.1 Tables and fields

`document_annotations` keeps its role and gets narrower. Its BFF module stays `bff/annotations/`.

| Change | Column | Why |
|---|---|---|
| add | `visibility text NOT NULL DEFAULT 'office' CHECK (visibility IN ('office','private'))` | „Ihre Fragen“ (§3.9) |
| add | `about_room_id uuid`, `about_quantity_id uuid`, `about_change_id uuid`, each `REFERENCES … ON DELETE SET NULL`; `CHECK (num_nonnulls(about_room_id, about_quantity_id, about_change_id) <= 1)` | a link the database keeps honest. The FKs are single-column, like today's (`carried_from_id`, `mark_site_photos.annotation_id`) |
| add | `about_label text` | the snapshot shown after the object goes |
| add | `proposed_for text` | who holds a proposal (§3.4) |
| add | `agent_source text CHECK (… IN ('ask','thread','document_check','site_photo','revision_notice'))` | triage by source; matching what was set aside |
| relax | `number` drops NOT NULL; `UNIQUE (document_id, number)` stays (NULLs do not collide) | numbers only for office rows (D5) |
| widen | `anchor` gains `'document'`; `region_on_page` allows `page IS NULL` when `anchor='document'` | „Zum ganzen Plan“ |
| replace | the 0292 CHECK `…_set_aside_closes_a_finding` becomes `set_aside_reason IS NULL OR status = 'dismissed'`; the reasons gain `'wrong'` | dismissal with a reason for every proposal |
| drop at contract | `change`, `found_in`, `found_at`, `points`, `reading`; CHECKs `change_is_found`, `measure_reading`, `points_for_measure_shapes`; `kind_known` narrowed to hint, question, defect; `shape_known` narrowed to point, region | §4.6 |

New tables:

```
annotation_moves(id, organization_id, annotation_id → document_annotations ON DELETE CASCADE,
  from_version_id, to_version_id, from_place jsonb, to_place jsonb,
  cause text CHECK (cause IN ('carry','person')), verdict text NULL, sure real NULL,
  method text NULL, by_user_id text NULL, at timestamptz, undone_at timestamptz NULL)

annotation_forwards(annotation_id uuid PRIMARY KEY, organization_id, document_id, number int,
  to_kind text CHECK (to_kind IN ('room','quantity','change')), to_id uuid, moved_at timestamptz)
```

`about` is stored as three typed columns rather than the design doc's `about: {kind, id}`. A polymorphic id cannot carry a foreign key, so a deleted Maß would leave a dangling link that every reader has to tolerate. This is decision D8.

Rooms are stored per Fassung (design doc, Räume). When an Anmerkung is carried, the Räume module remaps `about_room_id` to the same room on the new Fassung. That needs a successor or lineage function in `bff/rooms/` (slice 4). Until it exists, carrying keeps the old id and the label.

### 4.2 BFF module

| File in `bff/annotations/` | Does |
|---|---|
| `about.ts` (new) | `setAnnotationAbout(session, {kind, id})`: the one function every module calls for „Anmerkung setzen“. It writes the about column, the label, and the fact as the first line of the body |
| `visibility.ts` (new) | `annotationVisibleTo(reader)`: the one SQL predicate. Every reader of `document_annotations` uses it (§4.5) |
| `numbering.ts` (new) | allocates the next number on create-as-office, accept and share, in one statement under the unique index |
| `moves.ts` (new) | the carry by verdict and person moves; writes `annotation_moves`; undo |
| `forwards.ts` (new) | resolves a moved id to `{kind, id}` for links and `annotation-get` |
| `set-aside.ts` | generalized beyond findings (`:39-43` goes); `holdBackSetAside` gains source and kind |
| `annotation-carry.ts`, `carry-place.ts`, `recheck.ts` | called by `moves.ts`; recheck reads the Änderungen verdicts once slice 3 lands |
| `lifecycles.ts` | unchanged states; the dismissal path always records a reason |

### 4.3 Operations

Every person action is an operation (headless-first). `isCanvasOperation` already matches `^(annotation-|document-annotations-|project-annotation)`.

| Operation | Change | Person action |
|---|---|---|
| `annotation-create` | + `versionId`, `about`, `visibility`, `anchor:'document'`; refuses measure shapes with 422 `goes-to-quantities` after the switch | „Setzen“ |
| `annotation-update` | + `place {page,x,y,w,h}` (raiser or holder; writes a move); `dismiss` always carries `reason` | dragging a pin; „Verwerfen ▾“ |
| `annotation-set-aside` / `-set-aside-undo` | any proposal, not only findings; reason `wrong` | the reason menu |
| `annotation-share` (new) | private → office; numbers; confinement check | „Mit allen teilen“ |
| `document-annotations-carry` (new) | runs the carry by verdict for one document now; the job calls the same function | „Übertragen“ in Änderungen; the agent |
| `annotation-list` | + `view=summary`, `q`, `holder`, `kind`, `source`, `about`, `page`; filters on `annotationVisibleTo` | the list, search, chips |
| `annotation-get` | for a moved id, returns 410 with `movedTo {kind, id}` | an old link |
| `document-annotations-export` | + `format: 'xlsx' \| 'marked_pdf'` | „Exportieren ▾“ |
| `annotation-remind`, `annotation-send-done`, the reply ops, the photo ops | unchanged | — |

Parity (`bff/surface-parity/parity.config.ts`):

- `setFindingAside.canvas` goes from gap to covered.
- New capabilities: `shareQuestion`, `moveMark`, `linkAbout`.
- `measureOnSheet` leaves the Anmerkungen capabilities with `document-rooms-keep`.

### 4.4 Events (PostHog)

Every event carries `organization_id` and `document_id` and is listed in `docs/observability/posthog-events.md`. They are counted under `docs.annotations` in `configs/product-features.yaml`.

| Event | Properties | Tells us |
|---|---|---|
| `annotation_created` (extended) | + `source` (person, ask, thread, document_check, site_photo, guest), `shape` (point, region, none), `about_kind`, `visibility`, `has_assignee`, `assignee_is_self`, `surface` (page, selection_bar, list, keyboard, mcp) | first use; whether objects lead to Anmerkungen |
| `annotation_triaged` (new) | `decision` (accepted, dismissed), `reason`, `source`, `kind`, `finding`, `edited`, `assigned`, `waited` (<1h, <1d, <7d, ≥7d), `via` (bar, keyboard, walk, mcp) | acceptance and precision per source |
| `proposals_held_back` (new) | `count`, `source` | „not raised again“ works |
| `annotation_replied` (new) | `author_kind`, `has_mention`, `mentions_agent`, `has_photo`, `surface` | whether threads are used |
| `annotation_assigned` (new) | `to` (self, member, guest, agent, none), `by_mention` | handing work on |
| `annotation_ball_moved` (new) | `step` (done, no_change, confirm, send_back, sent, noted) | the correction loop closes |
| `annotation_closed` (existing) | + `reason` | — |
| `annotation_carried` (extended) | + `auto`, `verdict`, `placed` (moved, kept, unplaced), `sure` bucket | carrying works |
| `annotation_moved` (new) | `by` (raiser, holder) | how often a place was wrong |
| `agent_question_asked`, `_answered`, `_shared`, `_rated` (new) | owned by [asking the agent, B4.5](frame-and-ask.md#b45-events) | the ask, and private to office |
| `report_exported` (existing) | `format` + `xlsx`, `marked_pdf` | the hand-on |
| `annotation_list_searched` / `_filtered` (new) | `results` bucket / `filter` | the volume tools |
| `annotation_link_opened` (new) | `forwarded` | whether forwards are needed after contract |

### 4.5 Readers that must apply `annotationVisibleTo`

A private question leaks through any reader that does not apply `annotationVisibleTo`. Each of these reads `document_annotations` today:

1. `annotation-list` / `listDocumentAnnotations` (`repository.ts`)
2. `tallyLiveMarks` (`repository.ts:134-171`)
3. „Offene Punkte“ (`project-repository.ts:89`)
4. search (`search/providers-repository.ts:75-90`)
5. Protokoll export (`export.ts:76-88`)
6. BCF export (`bcf-export.ts:73`)
7. minutes and BCF of meetings (`bff/review-meetings/bcf.ts`)
8. the guest service (`guest-service.ts`)
9. the inbox targets (`inbox/targets.ts:70-75`)
10. the agent's `canvas__marks`
11. the MCP catalog

A ratchet test lists the files allowed to select from `documentAnnotations` without `annotationVisibleTo`, in the manner of `test_bff_http_ratchet.py`. A new reader fails until it uses the predicate.

### 4.6 Migration

**Principle.** Converting a row that someone discussed would lose the conversation, so it is converted in place instead:

- What counts as discussed: replies, an assignee, a due date, mentions, photos, a `shared_with` other than `{}` or `{*}`, a delegation, a carry, a meeting record or a site photo.
- It becomes an Anmerkung `about` its new Maß, Raum or Änderung, keeping its id, number and thread. The fact goes in as the first line.

An untouched row is copied to its new table and leaves a forward behind.

**Telling them apart (SQL):**

```sql
-- M0: "discussed"
CREATE TEMP VIEW discussed AS
SELECT a.id FROM document_annotations a
WHERE EXISTS (SELECT 1 FROM document_annotation_replies r WHERE r.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM annotation_photos p WHERE p.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM mark_site_photos s WHERE s.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM review_meeting_records m WHERE m.annotation_id = a.id)
   OR EXISTS (SELECT 1 FROM document_annotations c WHERE c.carried_from_id = a.id)
   OR a.carried_from_id IS NOT NULL
   OR a.assignee_user_id IS NOT NULL OR a.due_on IS NOT NULL
   OR a.mentions <> '[]'::jsonb OR a.delegated_by IS NOT NULL
   OR a.shared_with NOT IN ('{}'::text[], '{*}'::text[]);

-- M1: changes → revision_changes (+ annotation_notes → revision_change_seen). Reliable: CHECK change_is_found.
SELECT id FROM document_annotations WHERE kind = 'change';

-- M2: measurements → document_quantities (line, path, polygon). Reliable: points_for_measure_shapes.
SELECT id FROM document_annotations WHERE shape IN ('line','path','polygon');

-- M3: kept rooms, a subset of M2 → an area Maß labelled with the room (Räume reads rooms again per Fassung).
-- Heuristic: kept rooms carry the room reader's `printed` key, null or not (kept-rooms.ts:36-37).
SELECT id FROM document_annotations
WHERE shape = 'polygon' AND reading ? 'printed';

-- M4: kept counts stay Anmerkungen. keepCount (use-sheet-screen.tsx:417-434) stores a plain region hint
-- with body '{label}: {count}' and nothing else, so a person's typed „Steckdosen: 12“ is the same row.
-- Moving matches would take real issues out of the list; leaving kept counts loses nothing.
-- No query: the backfill moves no region hint.

-- M5: revision-notice proposals → Änderungen "Ohne Anfrage" (D6)
SELECT id FROM document_annotations
WHERE author_kind <> 'person' AND accepted_by IS NULL
  AND (basis LIKE 'Bildvergleich mit „%' OR basis LIKE 'Picture comparison with “%');

-- M6: document-check proposals, which stay as Anmerkungen and gain finding='deviation' + subject
SELECT a.id FROM document_annotations a
JOIN agent_changes c ON c.annotation_id = a.id AND c.op = 'create'
WHERE c.origin_conversation_id LIKE 's\_%';   -- documentCheckConversationId (document-check/check.ts:14)
```

**Before running them, verify:**

- M3: that a polygon drawn with the measure tool never carries `reading.printed`. Run `SELECT count(*) … WHERE shape='polygon' AND reading ? 'printed'` against the keep-rooms audit trail on dev.
- M5: the English basis copy comes from `en/` and must be checked against the dictionary.

| Group | Becomes | Lost |
|---|---|---|
| M1 change, untouched | `revision_changes` row; seen-notes become `revision_change_seen` | nothing |
| M1 change, discussed | an Anmerkung (kind hint, or question if a reply asks) `about_change_id`, accepted by the first person who replied, at that time | the attribution of acceptance is inferred; the thread line „Aus Änderung übernommen (Umstellung)“ says so |
| M2 measurement, open | `document_quantities` row (kind by shape, points, reading, label from body) | nothing |
| M2 measurement, closed | dropped at contract (D10) | closed measurements nobody reads |
| M3 kept room | where its outline matches a room Räume read (IoU ≥ 0.95), a `rename` correction of that room when the body differs; otherwise an area Maß labelled „1.05 Zimmer“ ([Räume A-11](raeume-und-masse.md#a8-decisions-for-the-owner)). Runs once slice 4 has read the page's rooms | nothing where it matches; otherwise its link to the detected room |
| M4 kept count | stays an Anmerkung (kind hint, region), since nothing stored tells it from a typed hint; new counts are kept as Maße from release N | nothing; an old count reads as a sentence until someone resolves it or counts again |
| M5 notice proposal, undecided | an Änderung without request on that Fassung pair | the proposal's 'hint' framing; dismissed ones are dropped |
| M6 document check | stays; `finding='deviation'`, `finding_subject` from the check, `agent_source='document_check'` | nothing |

**Steps under `ci/migration_contract.py`** (it blocks DROP TABLE/COLUMN, RENAME, type changes, SET NOT NULL and NOT NULL without a default; it does not see DELETE or CHECK changes, so those are ordered by hand):

1. **Release N, expand** (no label needed):
   - add the columns of §4.1 (visibility with a default; everything else nullable);
   - `ALTER … number DROP NOT NULL`;
   - widen `anchor` and `region_on_page`;
   - replace the 0292 CHECK;
   - create `annotation_moves` and `annotation_forwards`.

   The code in N:
   - tolerates a NULL number and anchor `document`, but writes neither;
   - writes the new rows of slices 3–5 to their own tables;
   - stops writing measure shapes, `change` and kept counts into `document_annotations`;
   - reads Anmerkungen with `kind IN ('hint','question','defect') AND shape IN ('point','region') AND NOT EXISTS (forward)`.
2. **Release N, backfill job** (idempotent):
   - copy M1–M5 untouched rows and write forwards;
   - convert discussed rows in place;
   - set `inert_at` on inbox items of type `annotation.activity` `created` anchored at forwarded rows.

   It reports its counts per group to the log and to a PostHog event `annotations_migrated`.
3. **Release N+1, switch:** the code writes NULL numbers (private rows, proposals), anchor `document`, `about_*` and `visibility='private'`.
4. **Release N+2, contract**, labelled `migration:contract`:
   - re-run the backfill to catch rows written by N−1 pods during the rollout of N;
   - `DELETE` forwarded rows (the backfill asserts they have no dependants, since "untouched");
   - delete closed measurements;
   - `DROP TABLE annotation_notes, annotation_bulk_notes`;
   - `DROP COLUMN change, found_in, found_at, points, reading`;
   - narrow the CHECKs;
   - remove `'change'` from `ANNOTATION_KINDS` (`item-facts.ts:4`) and the measure shapes from the shape lists (`measure-shapes.ts:6`).

### 4.7 Links: every reader of an annotation id that breaks when rows move

| Reader | Holds | When a row moves | Remedy |
|---|---|---|---|
| Share links `&review=1&mark=<id>` (`sharing/registry.ts:177`) | id in mail, chat, PDFs outside the product | 404 | `forwards.ts` resolves it and the page opens the Maß, Raum or Änderung |
| Inbox items `anchor_id` (`inbox/targets.ts:70-75`), `group_key` | id | the target is gone | `created` items go inert; others redirect through the forward |
| `agent_changes.annotation_id` (no FK, `piloti-changes.ts:21`) | id | undo of the agent change finds nothing | undo refuses with „In {Maße/Änderungen} verschoben“; the history stays | <!-- brand-history -->
| `agent_wakes` (0139, FK cascade) | id | pending wakes deleted at contract | the backfill skips rows with pending wakes until they drain |
| `mark_site_photos` (0289, cascade) | id | lost if the row is deleted | counts as discussed, so converted in place |
| `annotation_notes` (0297, cascade) | id | — | becomes `revision_change_seen` (M1) |
| `review_meeting_records` (0300, cascade) | id | the record lost | counts as discussed; minutes are a jsonb snapshot and survive anyway |
| meeting BCF Guid `uuidV5(documentId:annotationId)` (`review-meetings/bcf.ts:64`) | derived id | stable only while the id is kept | the id is kept for discussed rows; the snapshot keeps it for the rest |
| `annotation_photos` (0303), `annotation_viewpoints` (0304), replies | id | cascade | discussed, so converted in place |
| `carried_from_id` (self, SET NULL) | id | chain broken | a carry counts as discussed |
| `annotation_bulk_notes` (0301), `revision_comparisons` | ids in data | stale | dropped (bulk notes) / ignored (comparisons are history) |
| The agent's past turns (`canvas__marks` output, cards) | ids in text | a click opens nothing | the forward |
| MCP clients | ids | 404 | `annotation-get` returns 410 `movedTo` |
| WorkOS audit `agent.mark.decided`, Langfuse `piloti-decision` | ids as history | none | none needed | <!-- brand-history -->

---

## 5. The agent

- **Makes:**
  - Proposals, through `runAgentAnnotationRequest` (`bff/annotations/agent.ts:284`), which records `agent_changes`.
  - When a person asks it outright („setz eine Korrektur für Anna“), an open Anmerkung with `accepted_by` set to the asker, as today (`repository.ts:290`). That is the "do, then show" rung.
  - Unasked findings (the document check) are always proposals, the "propose, then confirm" rung.
- **Every proposal carries** `agent_source`, kind, `finding`, `finding_subject` and a place, so set-aside can match it. The document check stops being unmatchable (T6).
- **It never:**
  - closes an Anmerkung (a verdict only says „Sieht erledigt aus“);
  - shares a private question;
  - raises again what was set aside (`holdBackSetAside` before insert, counted by `proposals_held_back`);
  - assigns to someone who cannot read the document.
- **It receives** the selection's crop with the outside dimmed, the selected object's facts through `about` (a room's number, name and area; a change's before and after), and the thread so far. Today it sees neither the thread (unless it calls `canvas__marks`) nor which room was clicked (design doc).
- **It runs** as one wake job (ADR-0106). Triggers are @{productName} in a shared thread, delegation, and the new `asked`. The caps stay at 6 per Anmerkung per hour and 50 per person per day. A capped ask says so in the thread: „{productName} antwortet heute nicht mehr auf weitere Fragen – Grenze von 50 erreicht.“
- **Language:** the answer's language comes from the newest message (`common/question_language.py`).
- **Observable:** each wake is a Langfuse trace. The `piloti-decision` score stays. `annotation_triaged` adds the PostHog side. <!-- brand-history -->
- **As a client:** the agent and MCP clients reach everything through the operations of §4.3, for example `annotation-list?view=summary&holder=me`, `annotation-update` with a reason and `document-annotations-carry`.

---

## 6. Edge cases

| Case | What happens | Why |
|---|---|---|
| A pin set on Fassung B after C arrived | stored on B, carried to C at once with a verdict | no lost work, no wrong place (T9) |
| An Anmerkung `about` a room that C no longer has | stays open; label „(nicht mehr in Fassung C)“; verdict „Bitte ansehen“ | the question may still matter |
| A Maß is deleted | `about_quantity_id` becomes NULL; the label stays | FK `ON DELETE SET NULL` |
| An Änderung is set aside as seen | Anmerkungen about it stay | seen ≠ answered |
| A proposal is dismissed, then the same contradiction appears in the next upload | held back; `proposals_held_back` counts it; the head line offers „Anzeigen“ | set-aside for every source |
| The same place, but the state changed (a door now 80 → 85 cm) | raised again | the match key includes the state (`holdBackSetAside`) |
| Two deciders accept one proposal at once | second gets 409; the row shows the winner | `expectedStatus` (`service.ts:308`) |
| The uploader of the Fassung has left the office | the proposal goes to the document's owner | `proposed_for` fallback |
| A private ask produced proposals, then the question is shared | proposals stay private until accepted one by one | sharing a question does not accept |
| A private ask read a restricted folder | „Mit allen teilen“ refused with the reason | `requireMayLeaveConversation` |
| A member is removed from the project | their held Anmerkungen go to „Nicht zugewiesen“ with a thread line; their private questions stay invisible to others | assignment needs access (`isAssignable`) |
| A guest's round closes | their held Anmerkungen go to the office reviewer | a guest is assignable only in an open round |
| A delegated Anmerkung when a replacing document arrives | not carried across; the row says why | `annotation-carry.ts:64` |
| A pin on page 7 when the new Fassung has 6 pages | carried unplaced: „Ort nicht nachgeprüft“, on page 6's edge list, not on the page | never silent |
| An image document (JPG) | pins and clouds as on a PDF page; marked-PDF export embeds the image | #2424 |
| A model (IFC) document | view-anchored marks as today; BCF export | the anchor is `view` |
| 500 Anmerkungen (the cap) | create refuses with „Höchstens 500 Anmerkungen je Dokument“ | `MAX_ANNOTATIONS_PER_DOCUMENT` |
| 200 replies on one Anmerkung | the composer says „Höchstens 200 Antworten – bitte eine neue Anmerkung“ | `MAX_REPLIES_PER_ANNOTATION` |
| The raiser drags their pin on a page they can only read | refused | moving needs write access |
| Pins in the same 20 px (44 px touch) | a stack badge | `pin-stacks.ts` |
| A person @-mentions the agent in a private question | same thread; one wake | — |
| The person asks 51 questions in a day | the 51st is refused in the thread | wake cap |
| A share link to a moved measurement | opens the Maß | forward |
| An old minutes PDF names Nr. 7, which became a Maß | Nr. 7 stays reserved (the forward keeps `number`); no new Anmerkung takes 7 | forwards keep numbers so no number is reused |
| An Anmerkung created by MCP without `versionId` | stored on the current Fassung, as today | backward compatible |
| The browser loses the network mid-save | the draft persists on the device; sent once on reconnect with an idempotency key | no double rows |

---

## 7. Proof

| Measure | How | Bar | Baseline today |
|---|---|---|---|
| Non-issues in issue surfaces | `annotation_created` with `shape` not in (point, region, none); `annotation.activity created` inbox items for measurements; Protokoll entries with measure shapes | 0 after the switch | unknown; the event has no `shape` (T1) |
| First use | offices with ≥ 1 person-made Anmerkung or shared question in 30 days | 3 of 4 customer offices within 60 days of release | 1 of 4 in 90 days (2 person-made hints) |
| First-day tasks | the design doc's six tasks, by five pilot users and a browser agent; here „set an Anmerkung for a colleague“ and „share a question with the round“ | every tester without help; steps and time below today | run before the switch |
| Proposals decided | `annotation_triaged` / `annotation_created(source≠person)` within 7 days | ≥ 50 % | 0 dismissed of 97 in PostHog; accepted: SQL below |
| Precision per source | `1 − wrong/decided` | reported weekly; a source under 50 % over 50 decisions goes quiet unasked (D17) | unknown |
| Not raised again | proposals matching a set-aside key that reach the list | 0 | not measurable today (no event) |
| Carry | open Anmerkungen of a superseded Fassung on the current one, 10 min after arrival | 100 % | 0 carries in 90 days |
| Verdict right | the Änderungen eval (slice 3) | ≥ 95 % before the ball moves on a verdict | no eval exists |
| Volume | 200 Anmerkungen × 20 replies seeded on dev | list response ≤ 150 KB and ≤ 300 ms p75 server; first paint ≤ 1 s on an iPad; smooth scroll | to measure with the same seed before the change (needs a dev write; not done here) |
| Hand-on | `report_exported` by format | any use in 60 days is the signal; no bar | 0 in 90 days |

The acceptance baseline from the database is not in PostHog. Agent rows inserted already accepted (asked) have `accepted_at ≈ created_at`:

```sql
SELECT author_kind,
  count(*) FILTER (WHERE accepted_at > created_at + interval '1 second') AS accepted_later,
  count(*) FILTER (WHERE status = 'dismissed' AND accepted_at IS NULL)  AS dismissed,
  count(*) FILTER (WHERE status = 'proposed')                          AS undecided
FROM document_annotations
WHERE author_kind <> 'person' AND created_at > now() - interval '90 days'
GROUP BY author_kind;
```

The same split by source uses M5 and M6 of §4.6.

---

## 8. Decisions for the owner

| # | Question | Recommendation | Reason |
|---|---|---|---|
| D1 | Keep three kinds? | Yes | They set the next step and the BCF type; dropping them breaks the BCF round trip, and keeping them costs nothing. |
| D2 | Default holder of a new Anmerkung: the raiser or nobody? | The raiser | „Nicht zugewiesen“ is nobody's list; a one-line default. |
| D3 | Who holds a proposal: everyone who may decide, or the asker or uploader? | The asker or uploader | Ten copies of one task today (`review-balls.ts:67`); one column and one line. |
| D4 | One „Verwerfen“ with a remembered reason for every proposal, with the document check made matchable? | Yes, with the new reason „Stimmt nicht“ | Closes `setFindingAside.canvas` and gives precision; about two days on existing `holdBackSetAside`. |
| D5 | Numbers only when a row enters the office list? | Yes | No gaps after dismissals, and the number of private questions does not leak; one nullable column and one tolerant build. |
| D6 | Revision-notice proposals become Änderungen and stop writing Anmerkungen? | Yes | Otherwise every visual change shows twice; it ships with slice 3's engine at no extra cost. |
| D7 | Carry by verdict on its own when a Fassung arrives? | Yes now for the Fassung and a sure place; the ball moves on a verdict only after the eval passes 95 % | Carrying is never used today; a wrong „Sieht erledigt aus“ costs trust, and waiting costs nothing. |
| D8 | `about` as three typed nullable foreign keys instead of `{kind,id}`? | Three FKs | The database keeps the link honest on delete; three columns against one jsonb. |
| D9 | Private as a column with one read predicate and a ratchet, not a separate table? | The column | Sharing flips a column, which is the design doc's "nothing is copied"; the ratchet keeps the 11 readers safe. |
| D10 | Drop closed measurements at contract? | Yes | Nobody reads them; Maße starts clean; saves a backfill branch. |
| D11 | Convert discussed rows in place, and move the rest behind a forward table? | Yes | Keeps every thread and every outside link; at today's volume the forward table is tiny. |
| D12 | Who hears about a new Anmerkung: the document's people, or the holder and the mentioned? | Holder and mentioned | Fewer, actionable notifications; `traceSet` already has the recipients. |
| D13 | Mail: for guests as their channel once `review-invites` is first targeted, and for members only in the two cases of the Änderungen (a guarded change, a verdict on their own Anmerkung, each when unread after 60 min)? | Yes | Members have inbox and push; two cases keep mail rare and reach a fire-rating change outside the app; one sender implementation. |
| D14 | Marked-PDF and Excel export in this slice? | Yes | pdf-lib and exceljs are already in the tree; a consultant without an account reads a marked plan. |
| D15 | May guests ask the agent? | Not in this slice | Cost per office and confinement unsolved for guests; zero guest use today. |
| D16 | Round, meeting and guests stay behind their flags, unchanged except the two fixes? | Yes | Zero use; redesigning before first use is guesswork. |
| D17 | Does an unasked source with precision under 50 % over 50 decisions stop proposing unasked? | Yes | It keeps noise from teaching people to ignore proposals; one check in the job. |
| D18 | Pins draggable by the raiser and holder, logged? | Yes | Today a wrong place costs the thread; place fields on update and one log row. |

---

## 9. Not built, and why

| Not built | Why |
|---|---|
| BCF for drawings | BCF has no 2D sheet markup that Revit or Solibri read back as a place on a sheet; the marked PDF and Excel serve consultants. Model marks keep BCF. |
| Mail for members beyond two cases | Members have the inbox (118 uses, 14 people) and push; mail reaches them only for a guarded change or a verdict on their own Anmerkung (D13). |
| Full offline sync | Only the draft and its photo wait on the device; syncing the list offline is a different product. |
| File attachments other than photos | Documents are linked with „#“; a second copy of a plan inside a thread goes stale. |
| Polygon clouds | A rectangle cloud covers the job and keeps export and BCF simple; the lasso's shape goes to the agent, not into storage. |
| Arrows, text boxes, freehand markup | The cloud and the pin are the markup; anything more is a drawing tool. |
| Priorities, labels, custom statuses | The kind and whose move carry the meaning; no customer asked; each would be one more filter on an empty list. |
| Reminder times other than 06:45 daily, snooze | The daily job exists and nobody uses due dates yet. |
| Watchers or following | Participants (raiser, holder, repliers, mentioned) are told; a follow list waits for a complaint. |
| One Anmerkung on several documents | Numbers and places are per document; a link with „#“ covers the cross-reference. |
| Reactions | No job they serve here. |
| Live cursors and presence | Two people deciding at once is handled by `expectedStatus`; presence adds cost without a job. |
| Guest asks | D15. |
