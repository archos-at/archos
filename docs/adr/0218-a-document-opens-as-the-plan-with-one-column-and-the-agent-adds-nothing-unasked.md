---
status: proposed
date: 2026-12-10
decision-makers: product owner
consulted: Grid engineering
informed: everyone working in this repo
---

# A document opens as the plan with one column beside it, and the agent adds nothing to it unasked

## Context and Problem Statement

A plan opens today as a preview, and a second door, „Prüfansicht öffnen“, leads
to the review. The review stores everything a person does on a page as an
Anmerkung: a measurement, a kept count, a kept room, a revision's change
(ADR-0215), a plan check's finding, an agent's proposal. Each gets a number, a
holder and a place in the list. A first rework on this branch split that into
four objects (Anmerkung, Raum, Maß, Änderung) with a tab each, a select-then-act
bar and private questions, specified in 4,749 lines. The owner judged it still
far too busy.

Production, `customer_events`, the 90 days to 2026-12-10:

- 1,726 plans uploaded; 477 opens by 16 people in 4 offices, 66 % of them from
  a chat card, all on a desktop;
- „Prüfansicht öffnen“ clicked 4 times; people set 2 Anmerkungen;
- the agent wrote 97 hints unasked, and none was dismissed: nobody looked;
- 0 `revision_compared`, 0 `annotation_carried`.

What does work is the change engine: on PR #2428's committed and office sets it
found 15/15 and 24/25 changes, every guarded one, with 0 false changes, and
judged 29/30 and 39/41 asked Anmerkungen right.

## Decision Drivers

* The plan is what people open. Whatever we add must be on it, not behind a door.
* Design for first use: almost nobody has an Anmerkung yet, so nothing may need
  one to pay off.
* The agent speaks when asked. Unasked output that nobody reads teaches people
  to ignore it.
* Nothing is taught: no legend, tour or dialog. A feature that needs one is cut.
* Only what an engine has proven on real drawings ships, and each cut names the
  measured signal that would bring it back.
* Colour is a verdict; a number is an Anmerkung.

## Considered Options

* Four objects, each with its own tab, layer and table, linked to the Anmerkung
  (this branch's first version).
* The plan with one column: what is new in this Fassung, the Anmerkungen, one
  line of Flächen and the question to the agent.

## Decision Outcome

Chosen option: "the plan with one column", because the four objects rest on a
premise that Production does not bear out: that people measure, count, correct
rooms and triage proposals often enough to want a list of each. In 90 days they
set 2 Anmerkungen and kept 1 calibration. The four objects would have been built
for use that does not exist, at the price of tabs, a bar and a lifecycle per
object.

* **The plan opens.** Every paged document opens as the plan; the preview and
  „Prüfansicht öffnen“ go. A chat card opens it beside the chat.
* **One column, no tabs**: „Neu in Index C“, then the Anmerkungen, then one line
  „Flächen“ that opens the table, then the question composer.
* **Änderungen are a list in words**, each with a revision cloud on the plan and
  Vorher/Nachher. No „Gesehen“, no numbers, no overlay modes. A fire-rating
  change carries the red word „Brandschutz“ and a mail.
* **Asking is a chat turn** that carries the lassoed region. The answer's places
  show on the plan as letters; „Als Anmerkung setzen“ makes it visible to
  everyone. There are no private Anmerkungen and no `visibility`.
* **An Anmerkung is place, text, @person, number, erledigt and its thread.** Its
  kind stays in the data and leaves the UI; due date, the „Bei“ picker and
  photos in the draft go.
* **The agent adds nothing unasked**: no proposals on the plan, no hints on
  upload, no document check.
* **Only Anmerkungen carry numbers.** Changes are clouds with a triangle;
  an answer's places are letters.
* **Colour is a verdict**: green is erledigt, ochre is „Sie sind dran“, red is
  Brandschutz and errors. A person keeps one fixed ink everywhere, drawn from a
  palette at least 35° from those three hues.
* **Open Anmerkungen carry on** to the next Fassung on arrival, with undo. The
  model says at most „Sieht erledigt aus“; a person presses erledigt.
* **Messen is a ruler that keeps nothing; counting is a question.** No
  `document_quantities`, no Maße list.
* **Flächen** are read per Fassung and stored, corners stay draggable, and the
  scale line shows only when the scale is in doubt. A confirmed scale carries to
  the next Fassung while its reference dimensions are unchanged.
* **Mail in two cases only**: a Brandschutz change, and a verdict on one's own
  Anmerkung, each when still unread after 60 minutes.

Accepting this record supersedes ADR-0215 (changes as numbered Anmerkungen) and
ADR-0130 (the vision notice on a new Fassung), replaces the change-item part of
ADR-0210 (the round, its holders and guests stay), and amends ADR-0183 (a
confirmed scale carries) and ADR-0211 (the ink palette keeps 35° from the
verdict hues). Each of those records is marked in the commit that accepts this
one.

### Consequences

* Good, because every open meets the workspace, and what it shows is what was
  measured to work: the change engine and the room reader.
* Good, because the screen holds four things instead of four tabs, and nothing
  needs explaining.
* Good, because the agent's answer lives in the chat people already use, so
  there is one record of a question, not two.
* Bad, because a measurement or a count cannot be kept and summed. If people ask
  for that, it comes back as its own decision (the overview names the signal).
* Bad, because a question cannot be asked privately inside the document. A chat
  is private until its answer is set as an Anmerkung.
* Bad, because the migration's contract step deletes columns, closed
  measurements and the change rows that moved; after it, only a backup restores
  them.
* Bad, because two of the eight person inks change colour once when the palette
  moves away from the verdict hues.

### Confirmation

Nothing enforces this yet; review is the only gate. As the slices land:

* `avatar-identity.spec.ts` requires 35° between each person ink and each
  verdict hue (today 20°).
* The contract migration narrows `ANNOTATION_KINDS` and the shape lists, and
  its CHECKs refuse a measurement or a change stored as an Anmerkung.
* `bff/revision-notice/`, `bff/document-check/` and the `revision-suggestions`
  flag are deleted, so nothing writes an unasked proposal.
* The change eval of [`aenderungen.md`](../design/document-workspace/aenderungen.md#proof)
  runs before and after every engine change, with a bar of 0 for „Sieht erledigt
  aus“ on work not done.

## More Information

* The design and its proof: [`docs/design/document-workspace.md`](../design/document-workspace.md).
* The decisions page the owner answers on, with each decision's reason and what
  it cuts: https://claude.ai/artifact/4ZpUJQDcchVxYbGq5FM5Ws
* Related: ADR-0106 (an @mention wakes the agent in a thread), ADR-0183,
  ADR-0210, ADR-0211, ADR-0216 (a revision keeps its title block).
