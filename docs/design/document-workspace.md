# The document workspace

Status: decided with
[ADR-0218](../adr/0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md)
on 2026-12-10, when the owner approved the
[One Document View](https://claude.ai/artifact/UD3Wtxy8FrFdY3iu6p4CJn), which
draws each trigger and nine moments at real size.
[Decided on 2026-12-10](#decided-on-2026-12-10) lists what was decided. It
replaces the preview and the review („Prüfansicht“,
`apps/workspace/ui/features/documents/components/review/document-review.tsx`).

A document opens as the plan, its name, its Index chip and two words on the
plan: **Messen** and **Anmerkung**, in a rail at its right edge. On touch the rail also carries **Fragen**.
Nothing else shows until something calls it, so the page and the sidebar beside
the chat are the same view at two widths:

- **Point.** Resting the pointer on a room, a pin, a change or a model element
  says what it is; a click offers what fits. On touch a tap is the click.
- **Frame.** A rectangle dragged on the paper offers „Fragen · Anmerkung“ at
  its edge. Counting is a question about what one framed.
- **The document speaks once.** One line on the plan, only when a new upload
  looks like the next Fassung or the scale is in doubt.
- **Details is the index.** One word in the header lists in words what this
  document has.

Nothing is taught: there is no legend, tour or intro, and a feature that would
need one was cut.

## The trigger map

Each feature has a trigger; without it the feature shows nothing.

| Feature | Appears when | One gesture | Otherwise |
|---|---|---|---|
| The plan | a file is clicked: in the Ablage, a shelf, an answer, the bell, the inbox | the click people already make | — |
| Details | always, as one word | a click; it opens at the side when wide, from the bottom when narrow | closed |
| Messen | always, on a desktop and a tablet, in an office that holds `drawing-measure` (below) | two clicks make a length; three or more points, or closing the shape, an area | no value, no „Als Anmerkung“; without the entitlement, no word at all |
| „Als Anmerkung“ on a measurement | a measurement is finished | a click | the measurement goes with the next one |
| Anmerkung | always, as one word; pins once one exists | a drag or a click on the plan, one sentence with @person | no pins, no list |
| A room's area | the pointer rests on a read room | rest; a click for the card and its corners; a corner dragged | no outlines, no corners |
| Räume, the table | rooms were read | „Alle Räume“ on a card, or „Räume“ in Details | not listed |
| Changes | the newest Fassung has changes | a click on the Index chip or a change mark | the chip reads „EG · M 1:100 · Index A“ |
| Linking a Fassung | an upload looks like the next Fassung | „Ja“ on the one line | no line |
| The scale | it is in doubt and a value is shown | „Maßstab prüfen“ | no line, no „≈“ |
| Asking | always | „{productName} fragen“, or a frame and „Fragen“ | no letters, no composer in the view |
| Counting | a question asks for it | „Wie viele Steckdosen?“, typed or on a frame | no counting tool |
| Models | the file is a model | rest or click on an element | no explorer, inspector or tables |
| Prüfrunde, guests, meetings | the office has `review-invites`, `review-meetings` | the row in Details; Einladen inside the round and in ⋯ | not listed |
| Live faces | a second person has the document open (`collaboration`) | — | none |
| Mail | a Brandschutz change, or a verdict on one's own Anmerkung, unread after 60 minutes | open the mail: it lands on the place | none |

## The specs

Each feature that stays answers five questions: the job it does for the
architect, the evidence, what stays, what is cut, and the measured signal that
would bring a cut back.

| Spec | What it settles |
|---|---|
| [The view, and asking](document-workspace/frame-and-ask.md) | one view in every host; the default screen, the header and Details; point and frame; the one line; one rule on width and one on the device; links; models in the view; asking as a chat turn with the framed region, its places on the plan, „Als Anmerkung“, cost and latency |
| [Anmerkungen](document-workspace/anmerkungen.md) | place, text, @person, number, erledigt and the thread; the list in Details; carrying on; the migration of today's rows |
| [Änderungen](document-workspace/aenderungen.md) | the one engine, the Index chip, the list in words, the change marks, Vorher/Nachher, the Planindex, linking a Fassung, the verdict, the inbox row and the two mails, the eval |
| [Flächen und Messen](document-workspace/flaechen-und-messen.md) | rooms read and stored per Fassung and shown on rest, the card and its corners, what deviates, the scale only when in doubt, the export; the ruler; counting as a question |

## What the numbers say

Production, `customer_events`, the 90 days to 2026-12-10, our own offices left
out:

| Fact | Number | What follows |
|---|---|---|
| Plans uploaded | 1,726 | the change list pays off on upload, with nothing prepared |
| Documents opened | 477 by 16 people in 4 offices; 316 (66 %) from a chat card, 113 from Dateien; all on a desktop | the sidebar beside the chat is the view; asking is a chat turn |
| „Prüfansicht öffnen“ | 4 clicks by 3 people | a second door is not found; the tools live on the plan |
| A drawing tool clicked in the preview | 0; each first sends the person to the Prüfansicht | Messen and Anmerkung work where the plan opens |
| Questions about a model | 61 in chat, against 4 opens of the model view | the model joins the view, also beside the chat |
| Uploads linked to an earlier Fassung | 0 of 1,518 uploads made one at a time (of 1,726 plans), with the upload dialog and the side panel both offering it | the plan asks once, in one line, when someone looks |
| Anmerkungen a person set | 2 | design for first use; every field in the draft is a hurdle |
| Agent hints written unasked | 97 on about 50 documents, 0 dismissed | nobody looked; the agent speaks only when asked |
| Compares and carries | 0 `revision_compared`, 0 `annotation_carried` | changes show without a press; Anmerkungen carry on arrival |
| Scale confirmed | 1 `drawing_calibration_set` | the scale speaks only when it is in doubt |
| Team inbox | 118 uses by 14 people | the inbox is read; mail only where a missed message costs |
| Exports of Anmerkungen | 0 `report_exported` of kind `annotations` | the Protokoll export sits at the head of the list in Details and in ⋯; no new format |

On dev a question about a place cost $0.10 to $0.12 and took 13 to 53 s (traces
`558449fa`, `c1361549`); a chat turn cost $0.019 and took 10.5 s. The `look`
round trip alone took 3.5 to 4.9 s, and the two generations wrote the cache
twice and read it never.

PR #2428 measured the three engines that compare Fassungen today, on a
committed set of generated pairs and on an office set:

| Engine | Changes found | Guarded found · guard named | Verdicts on asked Anmerkungen | False changes | Misses |
|---|---|---|---|---|---|
| change items (`revision_items.py`) | 15/15 · 24/25 | 7/7 · 8/8, named 7/7 · 6/8 | 29/30 · 39/41 | 0 | the title block, PDF ink markups |
| on-demand compare (`revision_geometry` and a model triage) | 15/15 · 25/25 | no guard | none | — | stores nothing; 7.39 s a page |
| vision notice (ADR-0130) | **0/7** | 0/4 | none | — | everything on vector plans |

The one engine is the change items' pipeline with the on-demand compare's two
extra readers (the title block, ink markups):
[Änderungen, the engine](document-workspace/aenderungen.md#the-engine).

## How it is built

Three layers, built from the bottom. The person sees only the top one, and the
top is the target.

| Layer | What it holds | The rule it keeps |
|---|---|---|
| **The experience** | the plan, its two words, the Index chip, the change marks, Details and the cards it opens, a room on rest, the answer's places | every number explained one click away, in the office's words; every state drawn; the motion and planes of [`design-language.md`](design-language.md) |
| **The engines, measured** | the change engine, the room reader, the answer about a place, the count | each ships only when it beats today on every line of its eval, and reports its run count, spread and limits |
| **The data model** | the Anmerkung narrowed to an issue; `revision_changes`; rooms per Fassung | a wrong state cannot be stored: CHECKs refuse a measurement or a change stored as an Anmerkung |

Each lane cuts through the layers it owns, and nothing reaches a person half
drawn.

### Everything explainable

Anything on the screen answers „woher kommt das?“ in one click, with the
evidence itself, never a help text.

| What is shown | The click shows | Spec |
|---|---|---|
| a change mark, „△ Tür 80 → 90 cm“ | the older ink dashed in place, and the card with Vorher/Nachher crops | [Änderungen](document-workspace/aenderungen.md#change-marks) |
| a verdict, „sieht erledigt aus“ | the Anmerkung's text beside the two crops | [Änderungen](document-workspace/aenderungen.md#the-verdict-and-the-carry) |
| a Planindex line, „im Plan nicht gefunden“ | the line as printed, and the changes it was held against | [Änderungen](document-workspace/aenderungen.md#the-planindex) |
| a carried Anmerkung | from where to where, and „Rückgängig“; „Ort nicht nachgeprüft“ when the place is unsure | [Anmerkungen](document-workspace/anmerkungen.md#carrying-on) |
| a room that „weicht ab“ | the stamp, the measured area and why they differ | [Flächen](document-workspace/flaechen-und-messen.md#flächen) |
| an area | „Wie gemessen“: the outline, the scale and its evidence, the interval, the judgements | [Flächen](document-workspace/flaechen-und-messen.md#flächen) |
| an answer | letters on the plan at its places, and a line of sources that open where they were read | [Asking](document-workspace/frame-and-ask.md#asking) |
| a count in an answer | a ring at every place, unsure ones dashed, and what a count can miss | [Messen](document-workspace/flaechen-und-messen.md#messen) |
| a failure („Ausrichtung unsicher“, „Seite zu dicht“) | the reason and the one action that helps | each spec |

What acts on its own says what it did and can be undone: the carry, a room
correction applied again, the scale carried to the next Fassung.

### Stunning, as a gate

„Stunning“ is held to the rubric of
[Reviewing a reworked surface](design-language.md#reviewing-a-reworked-surface),
which took Dateien from 5 to 10. A reviewer who sees only the screenshots scores
its eight lines, 0 to 10, over the six first-day tasks, light and dark, at desk
and tablet width, on the page and in the sidebar at 320 px. A lane merges at 9
or more on every line. The approved
[One Document View](https://claude.ai/artifact/UD3Wtxy8FrFdY3iu6p4CJn) is the
reference each capture is held against.

The bars the screenshots cannot show:

| What | Bar | From |
|---|---|---|
| First paint of a page | p75 ≤ 1.5 s; ≤ 4 s on the 500k-segment Schulbau sheet (`b231ea72`) | [The view](document-workspace/frame-and-ask.md#proof-of-the-view) |
| Zoom repaint | p75 ≤ 400 ms; ≤ 1.2 s on the densest decile | the same |
| Rest to highlight | within one frame; nothing on the plan moves the layout | |
| Motion | tokens of the motion vocabulary only; exits one step shorter than entrances | [`design-language.md`](design-language.md#motion-vocabulary) |
| First sign that the agent works | p75 ≤ 2 s | [Asking](document-workspace/frame-and-ask.md#proof-of-asking) |
| Every state | each spec's states drawn and captured: empty, reading, failed, offline | each spec |
| Touch | no target under 44 px; a loupe under a dragged corner | [The view](document-workspace/frame-and-ask.md#proof-of-the-view) |

## Rules across the workspace

**The agent speaks when asked.**
- *Job:* an architect trusts what appears on the plan, because only a person or
  a question put it there.
- *Evidence:* 97 unasked hints in 90 days and none dismissed. The document check
  on upload has a reproduced false finding and was never measured.
- *Stays:* every answer to a question, and the change list, which is
  measured geometry rather than the agent's opinion.
- *Cut:* proposals on the plan, hints on upload, the document check, the vision
  notice. Both run behind the `revision-suggestions` flag: the NOISE lane turns
  it off for every office, then deletes `bff/revision-notice/`,
  `bff/document-check/`, the flag and every reference to it. Nothing is kept
  behind a switch.
- *Brings it back:* a source of unasked findings returns only with a measured
  precision of at least 90 % on a labelled set, and if people ask for the same
  check by hand, counted as at least 20 `answer_finished` turns a month whose
  question names it.

**Only Anmerkungen carry numbers.**
- *Job:* „Nr. 7“ in a meeting or a mail means one thing.
- *Evidence:* a digit meant up to four things side by side: an Anmerkung, a
  change, a count hit, a source.
- *Stays:* the Anmerkung's number per document, never reused.
- *Cut:* change numbers, numbered count hits, digits as sources. A change is a
  mark with a triangle and its words; an answer's places are letters; a count's
  places are rings.
- *Brings it back:* people refer to a change by number, seen as „Änderung 3“ in
  20 or more thread replies or chat questions in 90 days.

**Colour is a verdict.**
- *Job:* a colour on the plan says what to do, not who someone is.
- *Evidence:* the person inks at hue 56 (orange, brown) and 176 (green) sit 22°
  to 25° from the verdict hues in `apps/workspace/ui/styles/tokens.css`: red
  `--signal-error` 31, ochre `--source-office-text` 77.9, green
  `--source-project-text` 151.5. The first change-mark mockup was a fat red
  cloud, which spent Brandschutz's red on every change.
- *Stays:* green only for erledigt, ochre only for „Sie sind dran“, red only for
  Brandschutz and errors. Selection, a room under the pointer, count rings, the
  change marks and a selected model element are neutral ink, never a person's
  colour. What the plan points at as evidence (a count's rings, an answer's
  places, the region a source was read at and its label) is one evidence ink,
  `--evidence-ink` in `apps/workspace/app/globals.css`: the paper's ink at
  2 px, with a paper halo where it crosses the drawing's own lines (count rings
  go without). The open change is ringed 2 px in its change ink, red only for
  Brandschutz. Each person
  keeps one fixed ink everywhere (ADR-0211), and oneself stands first among the
  faces in the header; the reader's own other tab is not a second person.
- *Cut:* inks near a verdict hue. `avatar-identity.spec.ts` raises its bar from
  20° to 35°, which removes hues 56 and 176 from `PERSON_INK_HUES` in
  `apps/workspace/bff/person-inks/wire.ts`. Two new hues that hold the bar take
  their slots, an indigo 280 and a wine 345, told apart from the six others by
  lightness as much as by hue, and the stored index stays, so a person keeps one ink while two
  slots change colour once. This amends ADR-0211.
- *Brings it back:* nothing reaches back into the verdict hues. If more
  people work on one document than the palette tells apart, the palette grows.

## Who sees what

| Who | Plan and changes | Anmerkungen | Räume | Asking |
|---|---|---|---|---|
| Project member who writes | all | sets, replies, marks erledigt | reads, corrects corners, exports | asks; sets an answer as an Anmerkung |
| Project member who views | all | reads; replies if allowed | reads, exports | asks when they may chat |
| Guest of a round (`review-invites`) | the pair's changes | the round's Anmerkungen; raises and replies | none | none |

The round, its meeting and guests stay as built behind `review-invites` and
`review-meetings` (ADR-0210), which no office has. The Prüfrunde is a row in
Details; „Einladen“ sits inside the round and in ⋯; a meeting opens inside a
running round.

## Operations and data

Every person action is one operation, the same for the UI, the agent and an
outside agent ([`headless-first.md`](../contributing/headless-first.md)); each
spec lists its own. Across them:

- the chat's focus region becomes `{page, points}`, which holds a frame's
  rectangle and a change's box, and `agent-ask-create` takes the same field;
- `annotation-create` stores on the Fassung its `versionId` names;
- `revision-changes-get` returns the list in words and what the marks draw, and
  `revision-change-note` retires with „Gesehen“;
- `document-rooms-keep` retires for the `document-rooms-*` operations;
- confirming a scale stays a person's `drawing-calibration-set` (ADR-0183).

`document_annotations` narrows to the issue. Changes move to
`revision_changes`, and rooms to `document_room_pages`, `document_rooms` and
`document_room_corrections`. There is no seen table, pair table, quantity table
or forward table. Each move runs as expand, switch, contract under
`ci/migration_contract.py`, with the safety notes in
[Anmerkungen, the migration](document-workspace/anmerkungen.md#the-migration).

## Telemetry

Every event is listed in [`posthog-events.md`](../observability/posthog-events.md)
and counted in `configs/product-features.yaml`. Every model call is a Langfuse
trace tagged `surface:document-workspace`, which replaces
`surface:review-canvas`.

| Question | Existing events, and what they gain | New events |
|---|---|---|
| Is it fast on real plans? | | `document_page_painted` (first and detail), every paint for 30 days |
| Is the frame found and understood? | | `document_frame_drawn` (`outcome`: `asked`, `annotated`, `abandoned`; `started`: `drag`, `word`) |
| Is Details called, and for what? | | `document_details_opened` (`width`: `side`, `sheet`; the row opened) |
| Do people ask from the plan, and is it good? | `answer_finished` gains `focus` (`region`, `document`); `answer_feedback_submitted` | |
| Do answers and measurements become Anmerkungen? | `annotation_created` gains `from` (`answer`, `change`, `room`, `measurement`, `plan`) | |
| Do changes reach people? | | `revision_compared_on_arrival`, `revision_change_opened`, `revision_change_annotated` |
| Does the link question link? | | `document_revision_linked` (`from`: `upload`, `plan`, `details`; `likely`: whether a predecessor was suggested) |
| Does the loop close? | `annotation_carried` gains `verdict` and `place` (`sure`, `unchecked`); `annotation_closed` | `annotation_carry_undone` |
| Are rooms found and right? | `report_exported` gains kind `room_list` | `document_rooms_read`, `document_room_opened`, `document_room_corrected` |
| Is the ruler enough? | | `document_measured`, carrying no value |

## The lanes

The build runs in lanes, each owning its files so that no two builders edit the
same one. Each lane ships its measurement before and after, its captures on the
PR (the QA lane attaches them) and its docs in the same commit; this record and
its specs are the DOCS lane's.

| Lane | Owns | Ships | Gate |
|---|---|---|---|
| DOCS | ADR-0218 and these specs (PR #2425) | the record every lane builds from | the ADR check; the links resolve |
| NOISE | `bff/revision-notice/`, `bff/document-check/`, the `revision-suggestions` flag and every reference to it; `document-measure` | the flag off for every office, then the code and the flag deleted; `document-measure` stops writing the page's symbol sorting from a read-only operation | the flag's state and the hint split in the PR |
| PR #2426 | Abgleich and the room schedule check | deleted, code and data; approved on 2026-12-10 | the golden run on dev before and after |
| FRAME | `apps/workspace/ui/features/documents/**`: the shell, every host, the header, Details, the width and device rules, links, the drawing layer moved into the view, Messen and the Anmerkung tool; `document_page_painted` | the view; the Prüfansicht as a mode deleted | the six tasks before and after; the paint bars; the rubric at 9 |
| AEND-BE | the change engine and `revision_changes`; the Anmerkung narrowed (expand); the carry and its undo; the link question's data; the inbox row; the two mails; the data for the change marks; migrations of the annotation and revision tables | the one engine writing `revision_changes`, on arrival | every bar of [the change eval](document-workspace/aenderungen.md#proof) |
| FLAE-BE | rooms read per Fassung, the `document_room_*` tables, the `document-rooms-*` operations, corrections and undo, the stamp comparison, the scale suggestion, the export, the Flächen eval; migrations of the room tables | stored rooms the plan can show on rest | ≥ 95 % right without a correction ([the bars](document-workspace/flaechen-und-messen.md#proof-of-flächen)) |
| ASK | the frame's „Fragen“ as a chat turn with `{page, points}`, the letters, „Als Anmerkung“, a count's rings | asking from the plan | the golden frame set; the cost and latency bars; the AT golden run on dev |
| AEND-UI | the Index chip, the list, change marks C and D, the change card, the link line | changes on the plan | first-day task 1 |
| FLAE-UI | a room on rest, the card and its corners, „Alle Räume“, „Maßstab prüfen“ | rooms on the plan | first-day task 3 |
| MODELS | the model stage as the view | a model beside the chat | a model at 320 px, or the half-screen fallback |
| QA | the one local stack, the captures, the six tasks and the browser agent | the before-and-after of every lane | every tester does every task without help |
| Contract | the old columns and tables, labelled `migration:contract` | the drop | Production has run the switch release, with a backup taken that day |

The order:

1. DOCS, NOISE, PR #2426, FRAME, AEND-BE and FLAE-BE start at once. The change
   and Flächen evals start before their engines change.
2. ASK, AEND-UI, FLAE-UI and MODELS build on the merged frame; AEND-UI also
   waits for AEND-BE's data, and FLAE-UI for FLAE-BE's rooms.
3. Promotion to Production comes last, once every lane has merged.
4. The contract step runs after Production has run the switch, with a backup
   taken that day.

FRAME builds Messen straight into the view, not first into today's dock and
modal: nothing reaches people before the promotion, so a first build in the
dock would be built twice for nobody. When two lanes add a migration, whoever
merges second renumbers.

## How it is proven

Every step ships with a measurement before and after on the same set, and
replaces what it replaces only when it is better on every line. Each number is
reported with its run count, spread and limits. The engine bars live in their
specs: [Änderungen](document-workspace/aenderungen.md#proof),
[Flächen](document-workspace/flaechen-und-messen.md#proof-of-flächen),
[counting](document-workspace/flaechen-und-messen.md#messen) and
[asking](document-workspace/frame-and-ask.md#proof-of-asking).

Six tasks a person meets on the first day, done with no word of instruction, on
the page and in the sidebar beside a chat:

1. find what the new Fassung changed and send a correction back;
2. ask the agent about a detail;
3. say how large room 1.05 is, and fix its outline;
4. count the sockets;
5. share an answer with colleagues;
6. set an Anmerkung for a colleague.

Five people from pilot offices run them before and after, and a browser agent
given only the tasks runs them on every change. Bar: every tester does every
task without help, in fewer steps and less time than today, and the screenshots
score 9 or more on every line of the rubric.

## Risks

| Risk | What holds it |
|---|---|
| The view replaces surfaces a few people use; a regression there is felt | the six tasks before and after; `review=1&mark=` links resolve forever |
| The drawing layer, built for a full screen, does not work at 320 px | the six tasks in the sidebar at 320 and 280 px; if it fails, a plan opens the sidebar at half the screen, and the tools still never leave for another view |
| The model stage does not work at 320 px | the same test; if it fails, a model opens beside the chat at half the screen |
| A feature without a trigger is not found: the Prüfrunde, the model tools | each is a row in Details, and each spec names the signal that tells; the Prüfrunde waits for an office that asks for a formal check |
| On touch a drag pans, so the frame starts from a word | the bar carries „Fragen“, one word louder than the desktop; the tablet test covers it |
| The migration moves rows that mail links, the inbox, meetings and outside agents point at | discussed rows stay where they are; moved change rows keep `from_annotation_id`, so old links resolve; the backfill is idempotent and counts per group |
| The contract step deletes what only a backup restores | it runs last, after Production ran the switch, with a backup taken that day |
| An automatic carry moves a pin to the wrong place | a pin moves only where the place is sure; otherwise the row says „Ort nicht nachgeprüft“; every carry has „Rückgängig“ |
| A wrong „sieht erledigt aus“ makes a raiser close what was not done | its own bar of 0 before it shows; erledigt is always a person's press |
| Dense plans (500k segments) stall the page or the room reader | the paint bars on the Schulbau sheet; a frame reads vectors in its window; a page past its time fails with its reason |
| Mail becomes noise | two cases, only when unread after 60 minutes |
| Room areas are taken as authoritative for a submission | the interval and the scale evidence behind „Wie gemessen“; „≈“ and „Maßstab prüfen“ while the scale is in doubt; no norm rule |
| Cutting the Maße list loses a use we did not see | the ruler and counting stay; the signal in [Messen](document-workspace/flaechen-und-messen.md#messen) brings a kept list back |
| PR #2428's eval harness loads `tests/fixtures/plan_checks/generate_fixture.py`, which PR #2426 moves | whichever merges second updates the path |

## Decided on 2026-12-10

The owner approved the [One Document View](https://claude.ai/artifact/UD3Wtxy8FrFdY3iu6p4CJn)
and asked for it to be built. Each decision below can be turned back in a later
change:

1. One view per document, in every host; the sidebar is the same view,
   narrower; the Prüfansicht stops being a second mode.
2. A document opens as the plan, its name, the Index chip and two words,
   Messen and Anmerkung; on touch also Fragen. No column.
3. Details is closed at every width and lists only what the document has.
4. One rule on the view's width (320 px to start, 280 to 960) and one on the
   device: a phone has everything but Messen.
5. Point and frame: resting says what a thing is, a click offers what fits, a
   rectangle offers „Fragen · Anmerkung“.
6. The document speaks once: one line, for a likely next Fassung or a scale in
   doubt.
7. Messen is always there and keeps nothing; „Als Anmerkung“ keeps a value as
   text; no Weg.
8. The Index chip, and change marks C (the patch with the change in words) and
   D (the older ink dashed in place) instead of revision clouds; marks on the
   newest Fassung only.
9. Rooms answer on rest; a corner corrects one; „weicht ab“ is ink.
10. Counting only through the agent, with rings in neutral ink.
11. Asking is a chat turn with the framed region; „Als Anmerkung“ shares it. No
    private Anmerkungen.
12. Models join the view, also beside the chat.
13. An Anmerkung is place, text, @person, number, erledigt and its thread; the
    draft's due date, „Bei“ picker, photos and reminders go.
14. The agent speaks only when asked; the hints, the document check and the
    vision notice are deleted with their flag and code.
15. Only Anmerkungen carry numbers; colour is a verdict, and person inks keep
    35° from the verdict hues (amends ADR-0211).
16. Open Anmerkungen carry on with „Rückgängig“; the model says at most „sieht
    erledigt aus“.
17. Mail in two cases: a Brandschutz change, a verdict on one's own Anmerkung,
    each unread after 60 minutes.
18. A confirmed scale carries to the next Fassung while its reference
    dimensions are unchanged (amends ADR-0183).
19. Kept but placed, as built behind their flags: the Prüfrunde, guests,
    meetings, live faces.

**One-way doors**, which delete data:

- **PR #2426** deletes Abgleich and the room schedule check with their data.
  Approved on 2026-12-10; the golden run on dev runs before and after.
- **The contract step** drops the old columns and tables, deletes closed
  measurements and the change rows that moved
  ([Anmerkungen](document-workspace/anmerkungen.md#the-migration)). It is held
  until Production has run the switch release, with a backup taken that day;
  after it, only that backup restores them.

Also decided on 2026-12-10: `agent-thread-replies` is on for every
organization in Production, confirmed 2026-12-10.

Messen and its entitlement: in an office without `drawing-measure`, Messen is
not shown, since the tape ships dark
([ADR-0190](../adr/0190-a-drawing-sheet-is-read-on-demand-in-one-frame.md)).
„Messen is always there on a desktop and a tablet“ (decision 7) therefore holds
in Production only once the promotion step grants `drawing-measure` to every
office, as was done for `agent-thread-replies`. That grant is a Production
write and is asked for at promotion. Where the office holds it and the file is
a DXF, Messen stays in the bar and says it measures on PDF plans; an office
file carries no Messen, and a photo or another picture is measured as a scanned
page, on a scale set at a known length.
