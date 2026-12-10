# The document workspace

Status: proposed with
[ADR-0218](../adr/0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md),
2026-12-10. The owner answers each decision on the
[decisions page](https://claude.ai/artifact/4ZpUJQDcchVxYbGq5FM5Ws), which
holds the reason for each and what it cuts; [Open for the owner](#open-for-the-owner)
lists them. It replaces the preview and the review („Prüfansicht“,
`apps/workspace/ui/features/documents/components/review/document-review.tsx`).

A document opens as the plan. Beside it is one column, read top to bottom:

1. **Neu in Index C**: what the new Fassung changed, in words, against the one
   before it.
2. **Anmerkungen**: the reader's own first, then the rest.
3. **Flächen**: one line („7 Räume · 103,10 m² · 1 weicht ab ›“) that opens the
   table.
4. **The question**: a composer, „Frage zum Plan …“.

The header holds back, the drawing's name, the Fassung („Index C ▾“), the faces
of who is here, and ⋯. Three tools sit on the plan: Auswählen, Anmerkung,
Messen. Nothing is taught: there is no legend, tour or intro, and a feature that
would need one was cut.

## The specs

Each feature that stays answers five questions: the job it does for the
architect, the evidence, what stays, what is cut, and the measured signal that
would bring a cut back.

| Spec | What it settles |
|---|---|
| [The frame, and asking](document-workspace/frame-and-ask.md) | the one door, the plan and its speed, the column, the tools, the header, links; asking as a chat turn with the lassoed region, its places on the plan, „Als Anmerkung setzen“, cost and latency |
| [Anmerkungen](document-workspace/anmerkungen.md) | place, text, @person, number, erledigt and the thread; the list; carrying on; the migration of today's rows |
| [Änderungen](document-workspace/aenderungen.md) | the one engine, the list in words with clouds and Vorher/Nachher, the Planindex, the verdict, the inbox row and the two mails, the eval |
| [Flächen und Messen](document-workspace/flaechen-und-messen.md) | rooms read and stored per Fassung, what deviates, corners, the scale only when in doubt, the export; the ruler; counting as a question |

## What the numbers say

Production, `customer_events`, the 90 days to 2026-12-10:

| Fact | Number | What follows |
|---|---|---|
| Plans uploaded | 1,726 | the change list pays off on upload, with nothing prepared |
| Documents opened | 477 by 16 people in 4 offices; 316 (66 %) from a chat card, 113 from Dateien; all on a desktop | the plan opens beside the chat; asking is a chat turn |
| „Prüfansicht öffnen“ | 4 clicks by 3 people | a second door is not found; the plan is the workspace |
| Anmerkungen a person set | 2 | design for first use; every field in the draft is a hurdle |
| Agent hints written unasked | 97 on about 50 documents, 0 dismissed | nobody looked; the agent speaks only when asked |
| Compares and carries | 0 `revision_compared`, 0 `annotation_carried` | changes show without a press; Anmerkungen carry on arrival |
| Scale confirmed | 1 `drawing_calibration_set` | the scale line shows only when the scale is in doubt |
| Team inbox | 118 uses by 14 people | the inbox is read; mail only where a missed message costs |
| Exports of Anmerkungen | 0 `report_exported` of kind `annotations` | today's Protokoll moves into ⋯; no new format |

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
| **The experience** | the plan, the column, the change card, the Flächen table, the answer's places | every number explained one click away, in the office's words; every state drawn; the motion and planes of [`design-language.md`](design-language.md) |
| **The engines, measured** | the change engine, the room reader, the answer about a place, the count | each ships only when it beats today on every line of its eval, and reports its run count, spread and limits |
| **The data model** | the Anmerkung narrowed to an issue; `revision_changes`; rooms per Fassung | a wrong state cannot be stored: CHECKs refuse a measurement or a change stored as an Anmerkung |

Each slice cuts through all three, and nothing reaches a person half drawn.

### Everything explainable

Anything on the screen answers „woher kommt das?“ in one click, with the
evidence itself, never a help text.

| What is shown | The click shows | Spec |
|---|---|---|
| a change, „Wand Küche/Bad REI 60 → REI 30“ | Vorher/Nachher crops and the cloud at its place | [Änderungen](document-workspace/aenderungen.md#the-change-card) |
| a verdict, „sieht erledigt aus“ | the Anmerkung's text beside the two crops | [Änderungen](document-workspace/aenderungen.md#the-verdict-and-the-carry) |
| a Planindex line, „im Plan nicht gefunden“ | the line as printed, and the changes it was held against | [Änderungen](document-workspace/aenderungen.md#the-planindex) |
| a carried Anmerkung | from where to where, and „Rückgängig“; „Ort nicht nachgeprüft“ when the place is unsure | [Anmerkungen](document-workspace/anmerkungen.md#carrying-on) |
| a room that „weicht ab“ | the stamp, the measured area and why they differ | [Flächen](document-workspace/flaechen-und-messen.md#flächen) |
| an area | „Wie gemessen“: the outline, the scale and its evidence, the interval, the judgements | [Flächen](document-workspace/flaechen-und-messen.md#flächen) |
| an answer | letters on the plan at its places, and a line of sources that open where they were read | [Asking](document-workspace/frame-and-ask.md#asking) |
| a count in an answer | every hit on the plan, unsure ones dashed, and what a count can miss | [Messen](document-workspace/flaechen-und-messen.md#messen) |
| a failure („Ausrichtung unsicher“, „Seite zu dicht“) | the reason and the one action that helps | each spec |

What acts on its own says what it did and can be undone: the carry, a room
correction applied again, the scale carried to the next Fassung.

### Stunning, as a gate

„Stunning“ is held to the rubric of
[Reviewing a reworked surface](design-language.md#reviewing-a-reworked-surface),
which took Dateien from 5 to 10. A reviewer who sees only the screenshots scores
its eight lines, 0 to 10, over the six first-day tasks, light and dark, at desk
and tablet width. A slice merges at 9 or more on every line. A clickable
prototype in throwaway HTML, built from the decisions page's sketch, is judged
the same way before slice 2; production code starts from it.

The bars the screenshots cannot show:

| What | Bar | From |
|---|---|---|
| First paint of a page | p75 ≤ 1.5 s; ≤ 4 s on the 500k-segment Schulbau sheet (`b231ea72`) | [Frame](document-workspace/frame-and-ask.md#proof-of-the-frame) |
| Zoom repaint | p75 ≤ 400 ms; ≤ 1.2 s on the densest decile | the same |
| Hover to highlight | within one frame; nothing on the plan moves the layout | |
| Motion | tokens of the motion vocabulary only; exits one step shorter than entrances | [`design-language.md`](design-language.md#motion-vocabulary) |
| First sign that the agent works | p75 ≤ 2 s | [Asking](document-workspace/frame-and-ask.md#proof-of-asking) |
| Every state | each spec's states drawn and captured: empty, reading, failed, offline | each spec |
| Touch | no target under 44 px; a loupe under a dragged corner | [Frame](document-workspace/frame-and-ask.md#proof-of-the-frame) |

## Rules across the workspace

**The agent speaks when asked.**
- *Job:* an architect trusts what appears on the plan, because only a person or
  a question put it there.
- *Evidence:* 97 unasked hints in 90 days and none dismissed. The document check
  on upload has a reproduced false finding and was never measured.
- *Stays:* every answer to a question, and the change list, which is
  measured geometry rather than the agent's opinion.
- *Cut:* proposals on the plan, hints on upload, the document check, the vision
  notice. Both run behind the `revision-suggestions` flag: slice 0 turns it off,
  then deletes `bff/revision-notice/`, `bff/document-check/` and the flag.
- *Brings it back:* a source of unasked findings returns only with a measured
  precision of at least 90 % on a labelled set, and if people ask for the same
  check by hand, counted as at least 20 `answer_finished` turns a month whose
  question names it.

**Only Anmerkungen carry numbers.**
- *Job:* „Nr. 7“ in a meeting or a mail means one thing.
- *Evidence:* a digit meant up to four things side by side: an Anmerkung, a
  change, a count hit, a source.
- *Stays:* the Anmerkung's number per document, never reused.
- *Cut:* change numbers, numbered count hits, digits as sources. Changes are
  clouds with a triangle, as drafters draw them; an answer's places are
  letters.
- *Brings it back:* people refer to a change by number, seen as „Änderung 3“ in
  20 or more thread replies or chat questions in 90 days.

**Colour is a verdict.**
- *Job:* a colour on the plan says what to do, not who someone is.
- *Evidence:* the person inks at hue 56 (orange, brown) and 176 (green) sit 22°
  to 25° from the verdict hues in `apps/workspace/ui/styles/tokens.css`: red
  `--signal-error` 31, ochre `--source-office-text` 77.9, green
  `--source-project-text` 151.5.
- *Stays:* green only for erledigt, ochre only for „Sie sind dran“, red only for
  Brandschutz and errors. Each person keeps one fixed ink everywhere (ADR-0211),
  and oneself stands first among the faces in the header.
- *Cut:* inks near a verdict hue. `avatar-identity.spec.ts` raises its bar from
  20° to 35°, which removes hues 56 and 176 from `PERSON_INK_HUES` in
  `apps/workspace/bff/person-inks/wire.ts`. Two new hues that hold the bar take
  their slots, and the stored index stays, so a person keeps one ink while two
  slots change colour once. This amends ADR-0211.
- *Brings it back:* nothing reaches back into the verdict hues. If more
  people work on one document than the palette tells apart, the palette grows.

## Who sees what

| Who | Plan and changes | Anmerkungen | Flächen | Asking |
|---|---|---|---|---|
| Project member who writes | all | sets, replies, marks erledigt | reads, corrects corners, exports | asks; sets an answer as an Anmerkung |
| Project member who views | all | reads; replies if allowed | reads, exports | asks when they may chat |
| Guest of a round (`review-invites`) | the pair's changes | the round's Anmerkungen; raises and replies | none | none |

The round, its meeting and guests stay as built behind `review-invites` and
`review-meetings` (ADR-0210), which no office has. „Einladen“ moves from the
header into ⋯.

## Operations and data

Every person action is one operation, the same for the UI, the agent and an
outside agent ([`headless-first.md`](../contributing/headless-first.md)); each
spec lists its own. Across them:

- the chat's focus region becomes `{page, points}`, and `agent-ask-create`
  takes the same field;
- `annotation-create` stores on the Fassung its `versionId` names;
- `revision-changes-get` returns the list in words, and `revision-change-note`
  retires with „Gesehen“;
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
| Is the lasso understood? | | `document_lasso_drawn` (`outcome`: `asked`, `annotated`, `abandoned`) |
| Do people ask from the plan, and is it good? | `answer_finished` gains `focus` (`region`, `document`); `answer_feedback_submitted` | |
| Do answers become Anmerkungen? | `annotation_created` gains `from` (`answer`, `change`, `room`, `plan`) | |
| Do changes reach people? | | `revision_compared_on_arrival`, `revision_change_opened`, `revision_change_annotated` |
| Does the loop close? | `annotation_carried` gains `verdict` and `place` (`sure`, `unchecked`); `annotation_closed` | `annotation_carry_undone` |
| Are rooms right without a correction? | `report_exported` gains kind `room_list` | `document_rooms_read`, `document_room_corrected` |
| Is the ruler enough? | | `document_measured`, carrying no value |

## Order of work

Each slice ships its measurement before and after, its captures on the PR and
its doc in the same commit.

| # | Slice | What it ships | Gate |
|---|---|---|---|
| 0 | Stop the noise | `revision-suggestions` off for every office, then `bff/revision-notice/`, `bff/document-check/` and the flag deleted; `document_page_painted`; `document-measure` stops writing the page's symbol sorting from a read-only operation | the flag's state and the hint split in the PR |
| 1 | Delete Abgleich and the room schedule check | PR #2426, then its contract PR once Production has run it | the golden run on dev before and after |
| 2 | The frame | one door; the column; the tools; the header; links; the chat card opens the plan beside the chat; the preview, cursor chat, legend and dialog go | the prototype first; the six tasks before and after; the paint bars; the rubric at 9 |
| 3 | Anmerkungen and asking | the region on the chat turn with its crop; letters and sources on the plan; „Als Anmerkung setzen“; the narrowed draft; the expand migration | the golden lasso set; the cost and latency bars; the AT golden run on dev |
| 4a | Änderungen eval | the eval sets and the dev script | every bar of [the eval](document-workspace/aenderungen.md#proof) has a measured today |
| 4b | Änderungen | one engine writing `revision_changes`, the list and card, the Planindex, the carry, the inbox row after the comparison, the two mails | every bar met; the on-demand triage retires |
| 5a | Flächen eval | today's reading labelled on the five dev plans and the 17-sheet set | a measured today on every line of [the bars](document-workspace/flaechen-und-messen.md#proof-of-flächen) |
| 5b | Flächen | storage per Fassung, the read job, corners and undo, the scale line, the wall engine with the referee, the carry, the export | ≥ 95 % right without a correction |
| 6 | Messen | the ruler that keeps nothing; counting answered in chat with hits on the plan | the count bars |
| 7 | Contract | the old columns and tables dropped, labelled `migration:contract` | Production has run the switch release; a backup taken that day |

Slices 4a and 5a start at once. Slice 4b's list waits for slice 2's column, and
its carry for slice 3's narrowed Anmerkung.

## How it is proven

Every step ships with a measurement before and after on the same set, and
replaces what it replaces only when it is better on every line. Each number is
reported with its run count, spread and limits. The engine bars live in their
specs: [Änderungen](document-workspace/aenderungen.md#proof),
[Flächen](document-workspace/flaechen-und-messen.md#proof-of-flächen),
[counting](document-workspace/flaechen-und-messen.md#messen) and
[asking](document-workspace/frame-and-ask.md#proof-of-asking).

Six tasks a person meets on the first day, done with no word of instruction:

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
| The plan replaces a surface a few people use; a regression there is felt | the six tasks before and after; `review=1&mark=` links resolve forever |
| The migration moves rows that mail links, the inbox, meetings and outside agents point at | discussed rows stay where they are; moved change rows keep `from_annotation_id`, so old links resolve; the backfill is idempotent and counts per group |
| The contract step deletes what only a backup restores | it runs last, after Production ran the switch, with a backup taken that day; the owner says yes on the decisions page |
| An automatic carry moves a pin to the wrong place | a pin moves only where the place is sure; otherwise the row says „Ort nicht nachgeprüft“; every carry has „Rückgängig“ |
| A wrong „Sieht erledigt aus“ makes a raiser close what was not done | its own bar of 0 before it shows; erledigt is always a person's press |
| Dense plans (500k segments) stall the page or the room reader | the paint bars on the Schulbau sheet; the lasso reads vectors in its window; a page past its time fails with its reason |
| Mail becomes noise | two cases, only when unread after 60 minutes |
| Room areas are taken as authoritative for a submission | the interval and the scale evidence behind „Wie gemessen“; „≈“ until the scale is confirmed; no norm rule |
| Cutting the Maße list loses a use we did not see | the ruler and counting stay; the signal in [Messen](document-workspace/flaechen-und-messen.md#messen) brings a kept list back |
| PR #2428's eval harness loads `tests/fixtures/plan_checks/generate_fixture.py`, which PR #2426 moves | whichever merges second updates the path |

## Open for the owner

Every decision below is the recommendation. The owner answers each on the
[decisions page](https://claude.ai/artifact/4ZpUJQDcchVxYbGq5FM5Ws).

**Vetoable**, each reversible in a later slice:

1. A document opens as the plan; the preview and „Prüfansicht öffnen“ go.
2. One column without tabs: Neu in Index C, Anmerkungen, one Flächen line, the
   question.
3. Änderungen are a list in words with a cloud and Vorher/Nachher; no
   „Gesehen“, no Mit/Ohne Anfrage, no overlay, wipe or hold.
4. Asking is a lasso and a chat turn; its places show as letters; „Als
   Anmerkung setzen“ shares it. No private Anmerkungen.
5. An Anmerkung is place, text, @person and erledigt; kind, title, due date,
   the „Bei“ picker and the draft's photo leave the UI.
6. Messen is a ruler; counting is a question. No Maße list.
7. Flächen are one line that opens the table; corners stay draggable; the scale
   line shows only in doubt.
8. The agent speaks only when asked.
9. Only Anmerkungen carry numbers.
10. Colour is a verdict, and person inks keep 35° from the verdict hues
    (amends ADR-0211).
11. Open Anmerkungen carry on with undo; the model says at most „Sieht erledigt
    aus“.
12. Mail in two cases: a Brandschutz change, a verdict on one's own Anmerkung,
    each unread after 60 minutes.
13. A confirmed scale carries to the next Fassung while its reference
    dimensions are unchanged (amends ADR-0183).

**One-way doors**, which delete data:

14. The migration keeps discussed Anmerkungen where they are and deletes closed
    measurements; its contract step drops columns and rows that only a backup
    restores ([Anmerkungen](document-workspace/anmerkungen.md#the-migration)).
15. PR #2426 deletes Abgleich and the room schedule check with their data; the
    golden run on dev runs before and after.

Decided on 2026-12-10, before this cut: Abgleich and the room schedule check
go; `agent-thread-replies` has been on for every organization in Production
since 2026-11-30.
