---
status: proposed
date: 2026-09-22
decision-makers: Grid engineering
consulted: product owner
informed: everyone working in this repo
---

# A decision model decides before the answer, and may only add to the turn

## Context and Problem Statement

A chat turn pays generative frontier calls for questions that are not
generation. The retrieval loop's judge answers "is the head of this pool
enough" — a yes/no — with a frontier call on every search
(`requery_llm: rerank_llm`, the default model at reasoning `none`), and the
turn's first LLM call is spent deciding what the question needs before
anything has been read: which corpus, which Richtlinie, whether to read at
all. The turns audit (`docs/audit/turns-per-answer-audit-2026-09.md`)
found the search-before-reading round on every researched shape and the
judge on every search.

TypeSafe's Jev, released 2026-09-15 and on OpenRouter's alpha Decisions
endpoint since 2026-09-18, is a model that does not generate: it takes a
state and typed questions (a yes/no, a choice of up to 255, a level on a
rubric) and returns calibrated probabilities in 70–500 ms for $0.042 per
million input tokens. That is the shape of every decision above.

ADR-0052 deleted the intent classifier that ran before every turn, and its
argument was not speed: "a label decided before the answer can only ever
withhold capabilities the answer turns out to need". A 70 ms classifier that
withholds is that classifier again, faster. So the question is not whether
to decide before the answer; it is what a decision may DO.

## Decision Drivers

* ADR-0052: nothing decided before the answer may withhold a tool, a corpus
  or a round.
* The vendor's documented edges: German is "accepted but currently [of]
  lower accuracy"; large unrelated state degrades accuracy; adversarial text
  in the state can move the answer; the endpoint is alpha.
* A hidden call is a cost and a latency the reader cannot see; the technical
  channel must show every decision as numbers.
* An org that enforces ZDR routing, or brings a key that is not
  OpenRouter's, must not be sent to a third-party endpoint.

## Considered Options

1. **No decision model.** Keep the judge on every search and the first round
   as the model's own decision.
2. **A decision model that routes**: intent, corpus, tool set, model tier
   (the uses every write-up leads with).
3. **A decision model that may only add**: prefetch, attach, inline, judge a
   yes/no that a generative call already answered — and never withhold.

## Decision Outcome

Chosen option: **3**, under one rule and four uses.

**The rule.** A decision runs beside something the turn is already doing, is
bounded (1.5 s, a circuit breaker after five failures), returns `None` on any
failure, and every caller treats `None` as "run as today". No caller may drop
a tool, a corpus, a round or a passage on a decision. The state is built from
structured fields the caller chose — the question, the confirmed project
facts, the inventory's families, a passage's text — never from the transcript.
Every decision leaves `status:decision:<slot>` on the technical channel with
its answers as numbers, its latency and, when it did not run, why; its cost
is on the ledger under the `decision` role (`common/decisions.py`).

*Amended 2026-09-25:* one exception to "run as today". When the decision did
not run, a question that `family_query_number` recognises still prefetches
its own search (`agents/piloti/decisions.py::_undecided_prefetch`). It is the
evidence question by construction, and the decision missed its 1.5 s budget
in 10 of 12 live calls (p50 2.7 s, measured 2026-09-23). The next day's suites
measured it at a median 0.54 s, p90 0.62 s
([turn-latency §3.1](../audit/turn-latency-measured-2026-09.md#31-the-sequence)),
with the same endpoint (OpenRouter's alpha `/decisions`), timeout and shared
client; the one change to `common/decisions.py` in between logs a skipped
decision and does not touch the call. The difference is
the alpha endpoint's own latency on those days, not a change in the repo, and
the later figure, taken over two suites rather than twelve calls, is the
current one. The exception stays for the turns it still misses (a timeout,
the breaker open, a first message too short to be decided). This adds a
fetch and withholds nothing. It shipped on 2026-09-23 with the logging of
every skipped decision and its reason (`common/decisions.py`; a first
message too short to be decided is logged and recorded as `too_short` by
`agents/piloti/register.py`). Only on a first
message: on a follow-up (the turn has a previous message) nothing is
prefetched without a decision, as the decided path refuses a follow-up that
cannot be searched on its own.

**Use 1 — the turn-start decision** (`agents/piloti/decisions.py`,
`register.py::_decide_turn`). One request beside the skill resolution:
`needs_evidence`, `corpus` (baurecht / projekt / buero / modell / none), one
noul per Richtlinien-Familie the corpus holds, one noul per content card
type the taught envelope does not already carry, `self_contained`
(whether the message can be searched without the previous one — a follow-up
cannot, and searching „und in GK 4?" would hand the model a block about
nothing; a follow-up prefetches nothing, because the previous turn's
passages are still in the transcript — a turn writes its whole transcript
back, `conversation._answer_update`, and older turns are pruned to prose), and `skill`: a choice over the skills riding the prompt with
`none`, verified by one "fits" noul per skill, which is TypeSafe's own
skill-suggestion cookbook (rank, then check the candidate does the specific
thing asked; abstain under 0.30). What the
answers may do: the question and the top families' overviews run as
**round 0** before the first LLM call (`PilotiAgent._prefetch_node`, the
graph's entry node), through the real tools node — announced as
`status:retrieval:0`, captured, stamped, drawn in the Herleitung, answered
by the duplicate-fetch guard when the model asks again, and **charged to no
round**, because no LLM decision was spent on it; the chosen skill's
preferred card shapes beyond the eight the envelope teaches — what
`use_skill` handed over with the body before ADR-0063 moved the bodies into
the prompt, at 1.1–1.6k tokens per skill too much to carry for all nine —
and the two most likely card types get their full shape in this turn's
prompt (at most five shapes); and the chosen skill's BODY rides this turn's
prompt — the one method the question is the subject of, ~400 tokens, or
the 17k-character IFC method on a model question — because inlining every
method by size cost ~4 600 tokens on every call (ADR-0063, amended). Every
tool stays bound whatever it says.

*Amended 2026-10-07 (ADR-0094):* the office's other projects. The corpus
choice gains `referenz`: an earlier or comparable project of this office,
what an authority demanded there. `buero` keeps templates and office
standards, so "earlier projects" no longer lands on the archive. When the
turn's catalog lists reference projects, one more noul is asked:
`precedent`, whether an earlier project likely faced the decision the message
is about. A question can need the norm and a precedent at once, and one
choice cannot say that.

Either answer ADDS `project_lookup` with `scope: closed` to round 0, beside
the corpus's own search. It searches closed projects only, because a closed
project's content narrows nobody who may read the chat, while a running
project's would. Taking that step stays the model's. The threshold (0.6)
is a first setting. The precedent eval (`suite.py --set precedent`) is what
moves it (`agents/piloti/decisions.py`, `PRECEDENT_THRESHOLD`).

*Amended 2026-10-08:* the step searches closed projects' open folders only
(`open_folders_only`). In a solo chat the lookup also reaches the asker's cleared
restricted folders, and recording one narrows the chat on a search nobody asked
for; a restricted folder stays a call the model makes itself.

*Amended 2026-10-10 (measured):* the bar depends on where the answer lives.
`scripts/decision_eval_office.py precedent` asks the production question set
of 59 German rows: the 24 precedent questions that must look, the 4 that must
not, and the 31 loop-eval rule questions (two runs, mean drift 0.013, the same
corpus on every row). The noul alone separates poorly: at the single 0.6 it
caught 23/24 and fired on 8/35 rule questions, which score 0.6-0.75 on
precedent (sommerlicher Wärmeschutz 0.75, Tragwerk 0.66). The corpus choice
separates them: every rule question put the answer in `baurecht` at ~1.00.
So `wants_reference` asks 0.7 when the decision placed the answer in the law
with confidence (`PRECEDENT_THRESHOLD_LAW`) and 0.55 otherwise
(`PRECEDENT_THRESHOLD`); `referenz` as the corpus still decides alone. On the
same rows, in two runs: 24/24 caught, 1-2/35 fired. The thresholds were read off these rows,
so the next labelled precedent questions are the held-out check, not these.

**Use 2 — the judge's yes/no** (`knowledge_layer/decisions.py`,
`requery_decider: jev`). One noul per passage of the fused head — "does this
passage state the governing statement the question needs" — beside the
reranker; the head is sufficient when any passage reaches the threshold
(0.55, swept by the eval), and only an insufficient head runs the generative
judge, for the phrasings a decision model cannot write. The same pass asks
whether a passage carries instruction-like text; a flagged passage is
recorded (`status:decision:passage_injection`), never dropped.

**Use 3 — a reranker that is a decision** (`reranker_provider: jev`). One
noul per candidate, sorted by it. An option beside the cross-encoder, not the
default: the vendor's own legal-retrieval numbers (top-1 5 % → 18 %, top-10
38 % → 62 %) are a useful reranker's, not a trained cross-encoder's, and the
golden set decides.

*Amended 2026-09-26:* three annotations off the reader's path. Each labels
something a person or the agent reads; none of them withholds anything, and
each acts only at 0.8.

**Use 4 — ingestion tags** (`knowledge/document_classification.py`,
`decide_document_tags`). The document type and the 0–3 OIB disciplines stored
with every upload were a generative call on `summary_llm` returning a JSON
array that a post-filter held to the vocabulary. They are one choice over the
twelve types and one noul per discipline, over the text the summary reads;
below 0.8 on the type, or when no decision ran, the prompt tags as before.
Tags annotate a file (the inventory line, the Files panel). *Corrected
2026-10-10:* two things do act on them, since: the cross-project search
narrows its hits by `documentTypes` and `disciplines` after retrieval
(ADR-0094), and the `Bescheid` type triggers the permit reading (ADR-0095).
Both only narrow what a caller asked to narrow, or add a record; neither
withholds what an unfiltered search would hand out. Tuning set (twelve hand-labelled German openings): types 12/12 (the
prompt on the default model: 11/12), 0.2–0.3 s against 0.8–1.9 s, $0.00005 per
document; clear disciplines at 0.96–0.98, everything else at or below 0.52, so
no false tag at 0.8, where the prompt had one. The decider does not tag a plan
Brandschutz for drawing a compartment line, which is what the prompt's own
„nur wenn der Fachbereich eindeutig zutrifft" asks. One type only: the old
second type was a choice's runner-up, which cannot reach 0.8. Ingestion has no
request context, so the org id travels in the job config. (Every decision is
now pinned to zero-data-retention endpoints whatever the org's setting,
ADR-0074; `_zdr_only_blocking` is gone.)

**Use 8 — a Dokumentart for a person to accept**
(`knowledge/document_classification.suggest_doc_class`). A base-corpus file
whose name carries no OIB hint lands in `sonstiges`, the neutral lane, until a
platform owner reclassifies it. At ingestion the decision model chooses one of
the nine classes from the text; a pick at 0.8 or above that is not `sonstiges`
is stored BESIDE the class (`document_metadata.doc_class_suggestion`), never as
it, and the base-knowledge page offers it under the picker („Aus dem Text
erkannt: … Übernehmen"). Accepting is the same PATCH the picker sends, and any
PATCH clears the offer. `doc_class` drives lanes and source kinds, so it stays
human-set. Tuning set (twelve openings under hint-less file names): 12/12 at
0.97–1.00, where the filename guess had 3/12.

**Use 9 — why a down-vote was cast** (`common/feedback_causes.py`, the
feedback digest route). A down-vote carries one of four coarse chips and
sometimes a comment; the comment names the defect („In GK 4 ist es R 60",
„Das ist die Wiener Regelung, wir sind in Tirol" are both `inaccurate` to the
chip). When the digest is built, each sampled down-vote is filed under one of
ten causes by a choice over its question, chip and comment; the counts go into
the digest's brief and back to the Quality page as one line. A label below 0.8
is left unlabelled, not guessed. The comment now leaves the BFF with its
sample, fenced as data like the question. Tuning set (sixteen down-votes):
16/16.

*Amended 2026-10-10:* the office's experience (ADR-0094, ADR-0096,
`docs/roadmap/office-experience.md` "Where Jev fits"). Three uses, each
measured live before it shipped (`scripts/decision_eval_office.py`, the run
committed as `tests/fixtures/decisions/office_eval_2026-10-10.json`), each
reorder-or-flag only.

**Use 10 — which reference projects fit this question**
(`agents/piloti/reference_fit.py`). The catalog is ranked by fingerprint in
the BFF, blind to the question. Beside the turn decision, one `fits` noul per
catalog line (the line without its id, and the message) partitions it: the
lines at 0.6 or above move ahead, each group in the likeness order. The model
reads the catalog in that order, and every `similar` or `closed` lookup of the
turn, the round-0 prefetch included, walks it first (`CrossProjectTurn.reference_order`
→ the search's `order`, which only reorders the scope). A partition, not a
sort: sorting by the raw score reshuffled four Holzbau projects at 0.77-0.80
and pushed the one with the Traufe detail from first to fifth. Measured on the
19 precedent questions whose answer must cite a closed project: the cited
project first in 10/19 by fingerprint alone, 16/19 partitioned at 0.6 (MRR
0.695 → 0.893), none worse; at 0.7 two got worse. About $0.0003 a turn,
0.23-0.89 s for twelve lines measured, run beside the decision (median
0.54 s), so a turn waits for the slower of the two.

**Use 11 — what another project handed out** (`tools/cross_project/hit_judge.py`).
A cross-project search merges other projects' passages by vector score, and
neither of the knowledge layer's questions was asked of them. Now two nouls
per passage: `solved` (does it show how a comparable case was solved?)
reorders the passages, decisions and permit records staying ahead; and the
knowledge layer's own `INJECTION_QUESTION` names a flagged passage in the
result as content, not instructions. When no passage reaches 0.5 and more
projects remain, the result says to page on. Measured on 19 questions and 184
passages, two runs: every evidence passage scored 0.8 or more, so the page-on
hint never fired beside an answer; the evidence passage came first in 13-15/19
pools (11/19 in the pool's own order); 7/7 planted instructions flagged at
0.7, none of the 184 real passages. It costs every cross-project search one
parallel batch over at most its ten passages, inside the decision's 1.5 s
bound (0.25-1.0 s measured over ten passages, the first call of a process
paying the TLS handshake; a few hundredths of a cent); a batch that times out
leaves the passages in the BFF's order.

**Use 12 — does a fingerprint quote state its value**
(`knowledge/fingerprint_verify.py`). The closed-project reading's pen cites a
quote for every value, and code checks the quote is in the text, not that it
says the value. One `stated` noul per proposed token; a token below 0.1 is
not suggested. Only a clear contradiction drops: on 32 hand-labelled quotes
(`tests/fixtures/decisions/fingerprint_quotes.yaml`, two runs) a quote that
states the value only through what a reader knows scores low („Stadtgemeinde
Mödling" for Niederösterreich 0.24, „Klassenräume" for Bildung 0.14-0.19), so
0.5 dropped 5-6 of 17 correct values; 0.1 drops none in either run and still
rejects the pen's realistic slips (Holzbau quoted as Massivbau 0.04, the 2019
edition offered as 2015 0.05; 5-6 of the 15 wrong values). The Gebäudeklasse is not asked: the pen may
derive it from heights, which is arithmetic.

**Use 13 — what a changed place on a revision is, and whether it matters**
(`knowledge/revision_triage.py`, slot `revision:triage`). The geometric
revision compare finds the places where linework or printed text differ; it
cannot say what they mean. Each place but a markup drawn over the PDF (named as
such already) is shown to the image model as two crops, older
first, the place framed in grey, with the text read from the files: a `kind`
choice (dimension, walls, opening, wording, fittings, sheet, graphics) and a
`matters` noul (would a checker need to look). It only orders and labels: every
place stays boxed and listed, the ones below 0.5 under "probably no design
change". The first use with image input: images go to `DECISIONS_IMAGE_MODEL`
with TypeSafe's experimental image header, so the decision is shown as a
suggestion and never used to drop a place. The image model is Liquid AI's d1.3-ultra since
2026-12-03 (Jev 1.14 before): counting doors, WCs, windows and washbasins on four
sheets twice each, it named the same groups both times and left 0 to 5 places to
check where Jev 1.14 left up to 22 and once put all six WCs under check. Neither
is reachable through OpenRouter's EU routing. A licensed copy whose office has not
confirmed AI processing is not shown to it.

**Use 14 — the whole sheet read once** (`drawings/sheet_reading.py`, slot
`sheet:reading`; the count, `drawings/sheet_kinds.py`, slots `count:sort`,
`count:means`, `count:alike` and `count:sample`; rewritten 2026-12-03). Room
detection asks the image model once per page and keeps the answer with the sheet, so per
document version. The state is the whole page: the PDF's own raster where the
file is at hand, else a render of its linework and text, with a red tag on each
unlabelled space. The questions:

- which printed texts label the room they stand in (a name, or a number or code);
- which printed line of the sheet says what each label means, as a legend does
  (up to two lines, so a bilingual legend gives "Küche / Kitchen");
- for each unlabelled space, whether it is a room a person would list, and its
  use.

Names are printed text and areas come from the linework: each label takes the
cell its walls leave when it stands there alone, with the small rooms that open
only into it (since 2026-12-10, `drawings/page_rooms.py`; before, the face of the
heaviest wall weight that held exactly that one label). A label whose walls do not
close it off is still listed, as "seen on the sheet, area not measured". A cell no
label and no "room" answer claims (a wall fill, hatch, door swing or cubicle) is
dropped, not listed. Without an answer the closed outlines are listed as before,
named by their stamps.

A count sorts the sheet's symbols into the kinds the sheet itself names; no kind
is fixed in code. The places are the symbol-sized groups of touching thin lines,
or on a scan the ink blobs (`scipy.ndimage.label`). What is plainly no symbol is
dropped first: runs of glyphs side by side (text, also on a scan), places inside a
printed text box, a legend's samples (a column of two or more symbols each
followed by its line of text), and the ticks of a dimension chain. Outlines nested
in one another, a basin's rim and its bowl, are one place. Places drawn alike,
turned and mirrored included, form one group (`symbol_groups.py`, by their ink
compared at a small size); one place alike to a member of another group joins
the two.

Jev cannot list what a sheet holds, so the office's vision model does, once per
sheet (`look.reading.kinds_of`, trace `look-reading`): each kind drawn as small
repeated symbols, in the sheet's own words, with how it is drawn there, then the
drawing marks nobody counts. Jev then sorts each group with one `choice` over
those kinds and "nothing to count" (`count:sort`). The state is the whole page
with the group's places framed in red, and up to nine of them close up, each with
its surroundings faded. Words a person typed are matched to the sheet's kinds by
one `noul` per kind (`count:means`, "Türen" names "door"); words that match none
are offered to Jev as a kind of their own. A group sorted into a kind with a share under 0.9 is then shown beside the
group sorted into that kind most surely, both close up with their surroundings,
and asked whether it is the same kind of thing (`count:alike`); that answer
replaces its share. A group that has no sure group of its kind keeps its own.
A group counts for sure when its top
choice is the kind asked for with a share of 0.6 or more; a top choice under 0.6
leaves the group to check, and a group whose top choice is another kind is not
counted. A group Jev did not answer (a timeout, an error) is left to check and
said so. A counted place Jev sees as the legend's sample, beside its explanation
rather than on the plan, is left out (`count:sample`). A count has a budget of 60
seconds, well under the tool's: no call starts after it. A place cap still
applies (600); when it bites the answer says how many were not looked at. The
counted kinds seen are offered as what to count next, never as the result, and
every count answers each kind the page holds with how many places are surely it.

A page is read and sorted once per document version: the kinds and each group's
shares are kept in the workspace (`drawing_symbol_kinds`, `drawing_symbol_groups`,
`drawing_symbol_group_kinds`, written by the agent through
`/api/internal/drawing-symbol-sorting` and handed back with the page,
`tools/drawings/sorting_store.py`). A group is known by its places, so a later
count on any server asks only about groups not yet sorted. Words the page does
not name are kept as a kind of their own; asking for one sorts again only the
groups not surely sorted, since a group surely a door stays one.

Pointed at one symbol, the count is the group it belongs to, sorted the same way;
without any answer it is the places of that group drawn like the example
(`symbol_groups.drawn_like`). Words without any answer give no number, never a
zero. With words and a point, the words say what to count and the point marks one
of them, set apart as the example. A legend's sample pointed at is never counted
with the rest. A count never refuses.

**Use 15 — what became of an open mark on the newer revision**
(`knowledge/revision_recheck.py`, slot `revision:recheck`; added 2026-12-02).
When a plan gets a new revision, every open mark of the older one is mapped
through the geometric alignment onto the newer sheet. Where none of the drawing
changed at the place, the answer is "still there" without a decision; where the
place left the sheet, "no longer on the sheet". Only a changed place is shown to
the image model: the older crop around the mark, the newer crop around where it lies now,
both framed in grey, with the mark's text. One `verdict` choice: `fixed`,
`still`, `changed` (check it), `gone`, each criterion describing what it looks
like. Where geometry loses the place (sheets that cannot be laid on one another,
or a place mapped off the newer sheet), Jev finds it again first (slot
`revision:place`, `knowledge/revision_place.py`): the older crop is the state,
and one choice has up to 24 options, each a crop of the newer page with an
image inside the option (the changed places first, then tiles around where the
place is expected), plus "none of them". The chosen crop at 0.5 or more becomes
where the mark lies now, and the verdict question then runs on it; "none", an
unsure pick or no answer leaves what geometry said. It never decides alone: a `fixed` or `gone` below 0.5 is said as `changed`,
a decision that did not run leaves `changed`, and a person (or an agent's
proposal) resolves or carries the mark through the mark's own update. A licensed
copy whose office has not confirmed AI processing is not shown to it.

*Amended 2026-12-02:* the page map.

**Use 16 — what each page of an upload is, and where its title block sits**
(`knowledge_layer/ingest/page_map.py`, `page_map_look.py`, slot `ingest:page_map`).
Every page of a project PDF, up to 120, is looked at by the image model at ingest,
beside the vision stage, in two calls per page, each a grey image of 280–1568 px
a side (`knowledge_layer/sheet/page_images.py`):

1. *The glance*, the whole page, all questions at once (they run in parallel,
   so more questions cost no latency): a `kind` choice (drawing, text, table,
   photo, form), a `view` choice (floor plan, section, elevation, site plan,
   detail), a `storey` choice over the storeys a floor plan names (`basement`,
   `lower_ground`, `ground`, `upper_1`–`upper_5`, `attic`, `none`; the criterion
   glosses each with its German label, KG, UG, EG, 1.–5. OG, DG) and a `box` around the title block — the kind, view and
   box are what `task be:eval:decisions:vision` measured (16/16, title block
   IoU 0.88-0.96).
2. *The closer look*, only where a title block was found: the title block
   cropped from the PDF at up to 1568 px, with a `box` each for the drawing
   number field, the index field and the scale field.

Jev does not supply a value; it says where to read. The drawing number, index
and scale are the PDF's own text inside the field Jev drew, and where it drew
none, a label and the value beside or under it inside the title block (the
latest row of an index column; `knowledge_layer/sheet/title_block_text.py`).
The storey is the title block's or the page's floor plan heading, and only
when neither names one, the `storey` choice at 0.8. A title block with no text
in the PDF (a scan) is asked one more choice: which of the drawing-number-shaped
strings found elsewhere in the page's text layer it prints, or none; a pick at
0.8 is stored as `text_layer_choice`. A page with no text layer at all gets no
number. A kind or view under 0.6, or a box under 0.5 confidence, is nothing.
Each value carries its source (`decision` with its probability,
`title_block_text`, `page_text`, `text_layer_choice`). The rows go to the BFF
(`document_page_map`, migration 0288) as the project's sheet index, which a
person sees in the folder brief as the sheet index and the agent reads with
`project-sheet-list`. When the drawing analysis read no title block, the page
map's becomes the document's `revision_facts`, so a later index of the same
drawing number is proposed as a newer revision by the existing title-block step,
whatever the files are called.

When no drawing number was read at all, the revision step looks instead
(`knowledge_layer/ingest/sheet_match.py`, slot `revision:sheet_match`): the new
upload's first drawing page and the first page of up to eight of the
collection's open PDF documents (newest first, held and refused ones left out)
as numbered thumbnails, and one choice: which existing sheet is an earlier
revision of this one, or none. A pick at 0.8 is a suggestion with `basis: sheet`
("The two sheets show the same drawing …"); below it, the content judge
reads as before. Every proposal is a suggestion a person confirms, never a link.
It only adds: the map runs beside the ingest, a decision that did not run,
timed out or failed leaves the ingest exactly as before (nothing stored, no
facts, the judge as before), and nothing the map says drops a page from reading
or indexing.

**Use 17 — which open marks a site photo shows, and whether each looks fixed**
(`knowledge/site_photo_check.py`, slots `photo:which` and `photo:verdict`;
added 2026-12-02). An architect files a photo from the building site in the
project; the photo's side panel and the operation `site-photo-check` show it
to the image model with the project's open marks (at most 96, none in a restricted
folder). First, which marks: the photo is the state, and one `choice` per
batch of 24 marks has each mark as an option holding its note and a crop of
its plan around it, framed in grey, plus "none of them"; a pick at 0.5 or more
counts. Second, for each picked mark, one `verdict` choice: `fixed`, `still`,
`unclear`, its state the note, the photo and the crop; a `fixed` or `still`
below 0.5 is said as `unclear` ("Check it"), and so is a verdict that did not
run. The link is stored on the mark (`mark_site_photos`, migration 0289), so
the mark names the photo as its evidence and, where it looks fixed, offers to
resolve it. It never resolves: a person presses the button, or the agent asks
first and then updates the mark itself. A check whose decision did not run
says so and forgets no earlier link, never "the photo shows none". A licensed
copy whose office has not confirmed AI processing is not shown to it. Not yet
measured: the threshold is the one uses 13 and 15 settled on, and no tuning
set exists; the decisions are visible per call as `decide.photo:which` and
`decide.photo:verdict`.

*Amended 2026-12-03:* the verdict state is in time order with a label before
each image: the note, the plan crop "as drawn when the note was written", then
the photo "taken later", and the question judges from the photo alone. Shown
the note, the photo and the crop unlabelled, Jev answered `still` (0.85, 0.8)
for a photo of a door built in, against a crop that drew the opening the note
complained about: the crop matched the `still` criterion, and nothing said it
was the state before.

**Use 18 — which of two outlines is the room** (`drawings/room_referee.py`, slot
`rooms:referee`; added 2026-12-10). Every room of a page is read from its walls
and, as a second opinion, from its line weights. Where the two outlines of one
labelled room overlap less than 0.9, the state is one picture per room: a crop of
the page around both, drawn twice side by side, each panel with one outline in
blue; which reading is panel A alternates. One `choice` per room asks which outline
follows that room's walls all round, as a room schedule measures it. At most 12
rooms a page, one call, 20 seconds. A pick at 0.7 or more decides which outline is
measured; the area always comes from the linework. Unsure, unreachable or not
asked, the walls' outline is measured and the other is kept beside it as the
room's `alternative`, said as an outline in doubt: nothing is withheld. On the
rooms eval the model answered few disputes at 0.7 or more, so the walls' outline
is what is mostly measured; the slot is visible per call as
`decide.rooms:referee`.

**Every decision is a Langfuse generation** (ADR-0089), since the same day:
`decide.<slot>` nested in the turn, with the question names, the answers as
numbers, the served model, the latency and the usage the cost reads off; never
a state (`observability/decision_trace.py`). A decision that did not run says
why.

**Held out.** The tuning numbers above were measured on the rows the criteria
were written against. A held-out set per use, written blind to the wording from
plain label definitions (`tests/fixtures/decisions/holdout/`,
`task be:eval:decisions:holdout`, never tuned on): tags 24/24 types, 13 of 14
disciplines, no false one; Dokumentart 13/13 offered right, none wrong;
feedback causes 20/24 right, 1 wrong, 3 left unlabelled.

**Not a use.** Intent or model routing, the escalation decision, confidence,
verdict extraction, anything whose wrong answer removes a capability
(ADR-0052, unchanged). Card selection and skill suggestion, which the audit
had listed, were answered without a decision model: the eight common card
shapes and the nine chat skills are cheap enough to sit in the prompt
(`cards/envelope.py`, ADR-0063).

**The adoption gate.** `scripts/decision_eval.py` (`task be:eval:decisions`)
runs the turn-start questions over the loop-eval set — German, the family
each row names — and holds three floors: family top-1 ≥ 85 % on the OIB rows,
corpus `baurecht` on ≥ 90 % of the regulation rows, and `needs_evidence`
never below 0.5 on a ruling row. Below them, `turn_decisions: false`.

**Measured 2026-09-22** from the branch that introduced this, committed as
`tests/fixtures/derivation/decision_eval_2026-09-22.csv`: 27 of 27
decided; family top-1 **1.00** (the expected family's probability ran
0.54–0.97; no Bauordnung row's top family passed 0.49); corpus `baurecht`
on **1.00** of the regulation rows and `projekt` (0.91) on the one
project-file row; `needs_evidence` 0.81–0.97, the ruling floor held; latency
467–899 ms, mean 614 — above the vendor's 70–500 ms envelope, inside the
1.5 s bound. The family threshold is 0.5 because the sweep put recall at
1.00 there and at 0.90 at 0.6, both at precision 1.00. The card nouls are
weaker: six of 27 rows put a type over 0.6, two of them doubtful
(`change_impact` on the high-rise question, `calculation` on a parking
question) — harmless, since a shape attached is only a shape, and the
reason the card threshold stays at 0.6. The skill choice, re-run with the
same set over all ten skills: a body loads on 18 of 27 rows, the family's
method on 0.74 of the rows by a crude family→skill map, and the rest are
abstentions the cookbook is for — `none` on the two overview questions and
the structural one, a fit of 0.19 on the project-file question — with one
disagreement the map is wrong about (`gebaeudeklasse` for the high-rise
question, which does turn on the class). Latency 507–685 ms, mean 602.
`self_contained` ran 0.74–0.95 on the 27 standalone questions and
0.02–0.26 on six follow-ups (`follow_up_questions.yaml`: „Und in
Gebäudeklasse 4?", „Genauer bitte", „Warum?"), all six held back from a
search of the fragment, the family right on all six from the previous
message, and the skill choice reading them as intended (`bestand` for „und
im Bestand"). Six rows is a start, not a study. The judge use is measured live by
the loop eval's `judge_calls` column once it exists (audit §8 row 1).
Nothing here rests on a calibration study, because there is none yet; the
numbers above are one run on German questions the product actually gets.

### Consequences

* Good, because the search-before-reading round is gone on the shapes the
  prefetch hits, and a miss costs one unread grounding block rather than a
  capability.
* Good, because the frontier judge runs on the insufficient minority of
  searches instead of all of them, and a flagged upload is visible.
* Good, because "which OIB documents does this question need" is now a
  question the platform asks and records, per turn, in numbers.
* Bad, because a turn now depends on an alpha endpoint's latency for up to
  1.5 s at its start. First measured at 467–899 ms, mean 614; of that ~370 ms
  was the TLS handshake of a client built per call, and on the shared
  keep-alive client the same call answers in ~60 ms (measured 2026-09-22,
  `gotchas.md`). The provider reads run beside it, so the first LLM call
  waits for the slowest of the three, bought back by the round the prefetch
  removes only when the prefetch hits. The breaker and the timeout bound it;
  the eval and the technical record are how an operator sees it.
* Bad, because a prefetch that misses spends a search, its judge and ~2–4k
  tokens the model reads for nothing. `needs_evidence` and the corpus
  threshold are the gate, and the loop eval's `prefetch_wasted` column
  (audit §8) is the measurement to add.
* Bad, because a decision model is one more thing a prompt engineer cannot
  see: its criteria live in `decisions.py` in English, and a change to them
  is a change to what the turn prefetches. (Since 2026-10-10 each call is a
  Langfuse generation with its answers, so a trace shows what it decided.)
* Neutral, because an org without the key, with ZDR, or with a foreign BYOK
  key gets every turn exactly as before, and the record says so.

### Confirmation

- `tests/aiq_agent/common/test_decisions.py`: the wire contract, `None` on
  every failure, the breaker, ZDR and BYOK skips, the ledger row.
- `tests/aiq_agent/agents/piloti/test_turn_decisions.py`,
  `test_register_decisions.py`: the question set, the bounded state, the
  mapping to effects, and that a decision that did not run changes nothing.
  *Amended 2026-09-25:* except the family question's own prefetch above,
  which adds a fetch and withholds nothing.
- `tests/aiq_agent/agents/piloti/test_prefetch_round.py`, through the
  compiled graph: round 0 runs before the first call, costs no budget, is
  drawn as `status:retrieval:0`, answers the model's repeat, and never runs
  for an unbound tool or a switched-off source.
- `tests/knowledge_layer_tests/test_decisions_in_retrieval.py`: a sufficient
  head costs no judge call, an absent decision runs the judge, a flagged
  passage is kept, the reranker's order.
- `tests/knowledge_layer_tests/test_document_classification.py`: the tag
  questions are the vocabulary, a decision replaces the generative call, an
  unsure or failed one falls back to it; the Dokumentart is offered, never set.
- `tests/aiq_agent/common/test_feedback_causes.py`, `frontends/aiq_api/tests/test_feedback_digest.py`:
  each down-vote asked with its comment, an unsure label left out, a
  labelling failure leaves the digest whole.
- `tests/aiq_agent/agents/piloti/test_reference_fit.py`, `tools/cross_project/test_project_lookup.py`
  (`TestTheHitJudge`, `TestTheReferenceFitOrder`), `knowledge/test_fingerprint_verify.py`,
  `frontends/ui/src/lib/cross-project/service.spec.ts` (the `order` only
  reorders a closed scope): uses 10-12 reorder and flag, never drop, and a
  decision that did not run leaves everything as it was.
- `tests/knowledge_layer_tests/test_page_map.py`, `test_page_map_ingest.py`:
  use 16 reads values only from the text layer, leaves an unsure kind, view or
  box empty, proposes a later index by drawing number under any file name, and
  an ingest with decisions off or failing stores nothing and succeeds;
  `apps/workspace/bff/sheets/repository.integration.spec.ts`: the rows are the
  organization's and the reader's.
- `tests/aiq_agent/common/test_decisions.py::TestLangfuseSeesEveryDecision`,
  `observability/test_decision_trace.py`: one generation per call or batch,
  with usage, and never a state.
- `tests/conftest.py::_no_live_decisions` (and its twin in
  `frontends/aiq_api/tests/conftest.py`): the suites never reach the live
  endpoint unless a test turns decisions on and stubs it.
- `tests/test_decision_eval.py`: the adoption gate's arithmetic;
  `tests/fixtures/derivation/decision_eval_2026-09-22.csv`: its last result.

## Pros and Cons of the Options

### 1. No decision model

* Good, because nothing new can fail.
* Bad, because the audit's two structural costs — the judge on every search
  and the round before anything is read — stay.

### 2. A decision model that routes

* Good, because it is what the model is marketed for, and fast.
* Bad, because it is the classifier ADR-0052 deleted, and every misroute it
  fixed would return at 70 ms.

### 3. A decision model that may only add

* Good, because a wrong answer costs tokens and never a capability, so the
  eval can be run in production rather than before it.
* Bad, because "only add" is a discipline held by review and by the tests
  above; nothing in the type system stops a future caller from reading
  `None` as "no".

## More Information

- Wire contract: OpenRouter, *Decisions* (alpha),
  `POST https://openrouter.ai/api/alpha/decisions`, model
  `typesafe/jev-1.13`; TypeSafe docs (*HTTP API*, *State*, *Choice*, *Jev
  1.13 jaggedness*, the *re-ranking* and *RAG passage classification*
  cookbooks) — all read 2026-09-22, cited in the turns audit §9.
- Amends the turns audit §4 (J1 and J2 shipped; J3 and J5 answered without
  a decision model).
- Related: ADR-0052 (no router), ADR-0060 (three instruction layers),
  ADR-0063 (short skill bodies ride the prompt).
