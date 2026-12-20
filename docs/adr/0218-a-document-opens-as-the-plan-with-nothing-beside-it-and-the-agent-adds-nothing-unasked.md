---
status: accepted
date: 2026-12-10
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# A document opens as the plan with nothing beside it, and the agent adds nothing unasked

## Context and Problem Statement

A plan opens today as a preview, and a second door, „Prüfansicht öffnen“, leads
to the review, where every tool lives. The review stores everything a person
does on a page as an Anmerkung: a measurement, a kept count, a kept room, a
revision's change (ADR-0215), a plan check's finding, an agent's proposal. Each
gets a number, a holder and a place in the list. A first rework on this branch
split that into four objects (Anmerkung, Raum, Maß, Änderung) with a tab each,
specified in 4,749 lines; a second kept one column beside the plan. The owner
judged both too busy.

Production, `customer_events`, the 90 days to 2026-12-10, our own offices left
out:

- 1,726 plans uploaded; 477 opens by 16 people in 4 offices, 66 % of them from
  a chat card, all on a desktop;
- „Prüfansicht öffnen“ clicked 4 times; 0 clicks on a drawing tool in the
  preview, because each one first sends the person to the other view
  (`use-file-preview-controller.tsx`);
- 61 questions about a model in chat, against 4 opens of the model view;
- people set 2 Anmerkungen; the agent wrote 97 hints unasked, and none was
  dismissed: nobody looked;
- 0 of 1,518 uploads made one at a time were linked to an earlier Fassung, with both offers live
  (the upload dialog and the Fassungen section in the side panel);
- 0 `revision_compared`, 0 `annotation_carried`.

A hidden door costs the feature behind it. What does work is the change engine:
on PR #2428's committed and office sets it found 15/15 and 24/25 changes, every
guarded one, with 0 false changes, and judged 29/30 and 39/41 asked
Anmerkungen right.

## Decision Drivers

* The plan is what people open. Whatever we add must be on it, not behind a
  door, a mode or a column.
* Design for first use: almost nobody has an Anmerkung yet, so nothing may need
  one to pay off.
* Each feature has a trigger, something in the document or something the hand
  does on the plan; without its trigger it shows nothing.
* The agent speaks when asked. Unasked output that nobody reads teaches people
  to ignore it.
* Nothing is taught: no legend, tour or dialog. A feature that needs one is cut.
* Only what an engine has proven on real drawings ships, and each cut names the
  measured signal that would bring it back.
* Colour is a verdict; a number is an Anmerkung.

## Considered Options

* Four objects, each with its own tab, layer and table, linked to the Anmerkung
  (this branch's first version).
* The plan with one column beside it: what is new in this Fassung, the
  Anmerkungen, one line of Flächen and the question to the agent (the second).
* The plan with nothing beside it: one view, two words on the plan, and
  everything else met by pointing at the plan or listed in Details.

## Decision Outcome

Chosen option: "the plan with nothing beside it", because the other two rest on
a premise Production does not bear out: that people look beside the plan. They
did not open the Prüfansicht, did not press compare, did not dismiss a hint and
did not link a Fassung from the side panel. A column is a door that stays open,
and at 320 px beside a chat it would cover the plan. With nothing beside it, the
page and the sidebar beside the chat are the same view at two widths.

**The view.**

* **One view per document.** Every host opens it: the file preview (modal,
  peek, expanded, split) and `FilePreviewDialog` (the shelves, base knowledge,
  sources, the input area). The sidebar beside the chat is the same view,
  narrower. The Prüfansicht stops being a second mode; its drawing layer lives
  in the view.
* **Two words on the plan**, Messen and Anmerkung, and on touch a third,
  Fragen. The plan, its name and the Index chip; nothing else by default.
* **Details is closed at every width.** One word in the header opens it, at the
  side when wide and as a sheet from the bottom when narrow. It lists in words
  only what this document has: „Fassung · Freigabe“ always, then Räume,
  Anmerkungen, Fassungen and the rare things.
* **The header** holds „← Ablage“ and the name, „{productName} fragen“ (on the
  page it opens the document's own conversation beside the view), Details, ⋯
  with today's menu, and in the sidebar ⤢ and close.
* **One rule on the view's width** replaces about 60 `peeking` checks and 60
  `inChat`, `reader` and `sideways` checks. The sidebar starts at 320 px, goes
  down to 280 and up to 960; a drawing opens it wider. **One rule on the
  device**: a phone has everything but Messen.
* **Links** from the bell, push and the inbox open the view at the Anmerkung;
  every `review=1&mark=` link ever sent resolves.

**On the plan.**

* **Point.** Resting the pointer on a room, a pin, a change or a model element
  says what it is; a click offers what fits. On touch, a tap is the click.
* **Frame.** A rectangle dragged on the paper offers „Fragen · Anmerkung“ at
  its edge; on touch a word is tapped first, then the frame drawn. A rectangle
  replaces the lasso: it is the simpler gesture, and today's region is one.
* **The document speaks once**, as one line on the plan, in two cases only: a
  new upload looks like the next Fassung („Neue Fassung von EG, Index A?
  Ja · Nein“), or the scale is in doubt („Maßstab prüfen“). No other banner.
* **The Index chip** at the plan's top left says the sheet, scale and Index,
  and on the newest Fassung how many changes it brought; a click lists them in
  words.
* **Change marks replace revision clouds.** A soft patch over each change with
  a small dark label in words („△ Tür 80 → 90 cm“), and after a click the older
  Fassung's ink inside the box drawn dashed and faint in place. They show on the
  newest Fassung only, until the next Index. A drafter's cloud is not used: it
  reads as the office's own CAD markup and says only where. Red only for a
  Brandschutz change. Vorher/Nachher crops stay in the change card.
* **Messen** is always there on desktop and tablet and works the moment a file
  opens. It keeps nothing; „Als Anmerkung“ on a finished measurement writes the
  value as text into an ordinary Anmerkung.
* **Rooms answer on rest**: name and area under the pointer, the card and its
  corners on a click, a corner dragged to correct it, with „Rückgängig“. Rooms
  are read when the page opens and stored per Fassung.
* **Counting is a question to the agent.** The answer gives the number, rings
  each place in neutral ink, draws unsure ones dashed and says what a count can
  miss. There is no counting tool.
* **Asking is a chat turn** that carries the framed region. The answer's places
  show on the plan as letters; „Als Anmerkung“ makes it visible to everyone.
  There are no private Anmerkungen and no `visibility`.
* **Models join the view**, also beside the chat: Messen, Schnitt and
  Anmerkung on the plan, „Eigenschaften“ on a clicked element, and Struktur,
  Tabellen, Modell prüfen and BCF as rows in Details.

**What holds across it.**

* **An Anmerkung is place, text, @person, number, erledigt and its thread.** Its
  kind stays in the data and leaves the UI.
* **The agent adds nothing unasked**: no proposals on the plan, no hints on
  upload, no document check, no vision notice. Their code and the
  `revision-suggestions` flag are deleted, not kept behind a switch.
* **Only Anmerkungen carry numbers.** A change is a mark with a triangle and its
  words; an answer's places are letters; a count's places are rings.
* **Colour is a verdict**: green is erledigt, ochre is „Sie sind dran“, red is
  Brandschutz and errors. Selection, a room under the pointer, count rings and a
  selected model element are neutral ink, never a person's colour. A person
  keeps one fixed ink everywhere, from a palette at least 35° from the three
  verdict hues.
* **Open Anmerkungen carry on** to the next Fassung on arrival, with
  „Rückgängig“. The model says at most „sieht erledigt aus“; a person presses
  erledigt.
* **A confirmed scale carries** to the next Fassung while its reference
  dimensions are unchanged.
* **Mail in two cases only**: a Brandschutz change, and a verdict on one's own
  Anmerkung, each when still unread after 60 minutes.

**Cut**, with the data kept where it exists unless the migration says
otherwise: cursor chat; the draft's due date, „Bei“ picker, photos and
reminders; the overlay modes (Überlagert, Wischen, Halten); Abgleich and the
room schedule check (PR #2426, which deletes their code and data; approved on
2026-12-10); the Prüfansicht as a mode; the Auswählen button;
Weg; private Anmerkungen; „Gesehen“. **Kept but placed**, as built behind
`review-invites`, `review-meetings` and `collaboration`: the Prüfrunde in
Details, Einladen inside the round and in ⋯, meetings inside a running round,
and live faces only when a second person has the document open.

This record supersedes ADR-0215 (changes as numbered Anmerkungen) and ADR-0130
(the vision notice on a new Fassung), replaces the change-item part of ADR-0210
(the round, its holders and guests stay), and amends ADR-0183 (a confirmed scale
carries) and ADR-0211 (the ink palette keeps 35° from the verdict hues).

### Consequences

* Good, because every open is the workspace, and the sidebar beside the chat is
  the same screen as the page, so nothing has to move behind a button when the
  view narrows.
* Good, because what the view shows is what was measured to work: the change
  engine and the room reader.
* Good, because the agent's answer lives in the chat people already use, so
  there is one record of a question, not two.
* Bad, because a feature with no trigger is found only by its word in Details.
  The Prüfrunde and the model tools sit there as a menu; a person who does not
  know „Prüfrunde“ will not find it. Each has a signal in the specs.
* Bad, because on touch a drag pans, so the bar carries one word more than on a
  desktop.
* Bad, because a measurement or a count cannot be kept and summed. If people ask
  for that, it comes back as its own decision (the specs name the signal).
* Bad, because a question cannot be asked privately inside the document. A chat
  is private until its answer is set as an Anmerkung.
* Bad, because the migration's contract step deletes columns, closed
  measurements and the change rows that moved; after it, only a backup restores
  them. It runs only after Production has run the switch, with a backup taken
  that day.
* Bad, because two of the eight person inks change colour once when the palette
  moves away from the verdict hues.

### Confirmation

Nothing enforces this yet; review is the only gate. As the lanes land:

* `avatar-identity.spec.ts` requires 35° between each person ink and each
  verdict hue (today 20°).
* The contract migration narrows `ANNOTATION_KINDS` and the shape lists, and
  its CHECKs refuse a measurement or a change stored as an Anmerkung.
* `bff/revision-notice/`, `bff/document-check/` and the `revision-suggestions`
  flag are deleted, so nothing writes an unasked proposal.
* The Prüfansicht mode is deleted with its door, so the drawing layer has one
  host.
* The change eval of [`aenderungen.md`](../design/document-workspace/aenderungen.md#proof)
  runs before and after every engine change, with a bar of 0 for „sieht erledigt
  aus“ on work not done.

### Amendment, 2026-12-15: the shelves open in the host, and ask outside a project

The shelves and the base knowledge opened the view in `FilePreviewDialog`, with
no „{productName} fragen“, because asking needed a project. They now open it
through the preview store and `FilePreviewHost`, as a project's Dateien does;
`FilePreviewDialog` is left to a chat's attachments, and
`documents/one-document-view.spec.ts` fails a new place that opens a stored
document its own way. Outside a project „{productName} fragen“ starts a new
chat under Persönlich with the document as its subject: that chat reads the
office shelf and the asker's own Meine Ablage (ADR-0193, rule 3), so the
document's own conversation stays a project's.

## More Information

* The design and its proof: [`docs/design/document-workspace.md`](../design/document-workspace.md).
* The design the owner approved on 2026-12-10, with each trigger and the nine
  moments drawn: https://claude.ai/artifact/UD3Wtxy8FrFdY3iu6p4CJn
* Related: ADR-0106 (an @mention wakes the agent in a thread), ADR-0183,
  ADR-0210, ADR-0211, ADR-0216 (a revision keeps its title block).
