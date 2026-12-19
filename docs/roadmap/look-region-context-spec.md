# A look at a region shows its surroundings: the build specification

*Written 2026-12-09 for [KAN-104](https://arch-os.atlassian.net/browse/KAN-104)
("Planprüfung schneidet Planausschnitte zu knapp zu"). Built for the place a
question carries only (2026-12-10): `tools/look/place_look.py` grows the frame,
dims and outlines it and adds the locator, with the constants of sections 1, 3
and 4. A `look` the model calls renders the context box with the mark and the texts of
section 5 since 2026-12-15 (#2181); its locator image (section 4) and the budget sizing
(section 6) wait on the golden run. Every
path named was read on 2026-12-09. The design follows
[Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/):
give the model the information and the goal, not the steps, and size limits
to the task.*

## What the person sees when this is done

Asked „Wie viele Betten, Doppelbetten, Kapselbetten und barrierefreie Betten
gibt es?“ about a hotel floor plan, the answer gives the counts and says
nothing about a cut-off frame. When the agent's first crop is too tight, it
looks again, wider or at the whole page, without being asked. When a person
draws a frame that cuts through a bed, the agent still sees the whole bed
and counts it if the bed's centre lies inside the frame.

## Why it fails today

| Cause | Where |
|---|---|
| A region look renders exactly the box asked for. Anything on the box edge reaches the model cut in half. | `knowledge_layer/view_image.py` `_page`, `_raster_view`; `view_rendering.py` `_crop_image_region`; `apps/files/reader/src/render.rs` `render_part` |
| The result text tells the model to pass the cut on to the person: „Only what lies inside this box is shown: answer about it, and say when something you need lies outside it.“ | `view_image.py` `_region_text` |
| A person's drawn frame gets the same instruction: „Answer about what lies within the frame, and say so if you need something outside it for that.“ | `agent/core/prompt.py` `focus_region_block` |
| The model never sees where its box sits on the page, so it cannot tell whether there is more. | the look result carries one image only |
| Texts script the looking instead of stating the goal: „Look at it before you answer“, „look at the same crop in that Fassung“. | `focus_region_block` |
| Looking again costs budget: 12 looks a turn, 4 of them whole pages (raised from 6 and 2 on 2026-12-16). The numbers were not sized from the looks a counting question needs. | `agent/common/image_view_budget.py`, ADR-0128 |

## The rules this design follows

- **Information, not instructions.** The harness shows the model what the
  image covers, where it sits on the page and how many looks are left. It
  does not script whether to look again, wider or at the whole page. Two
  rules stay, each with its reason: the counting rule (completeness depends
  on it) and the stop to avoid (KAN-104 is that stop).
- **Limits sized to the task, kept as a backstop.** The caps are set from the
  looks real questions use, and every result shows them.
- **Measured before and after.** The golden run gives accuracy, the looks
  used and the visual tokens per turn. The locator has to pay for itself in
  that run.

## The design

### 1. The region of interest and its context

The `region` a caller passes stays the **region of interest (ROI)**. The
image covers a larger **context box**: the ROI grown on each side by
`max(20 % of the ROI's side, 3 % of the page's side)`, then clamped to the
page. At 1:100 a bed is about 2.4 % of an A1 sheet's width, so 3 % shows a
cut piece of furniture whole. Both numbers are module constants in
`view_regions.py` and are tuned with the golden run (see Done).

A ROI covering 90 % or more of a page side does not grow along that side. A
whole-page look has no ROI and does not change.

### 2. One frame, owned by whoever cut the pixels

- **PDF pages:** `page_picture` asks the file service for the context box.
  The file service widens a box smaller than about 8 mm around its centre
  (`geometry.rs` `widened_on`), so the picture endpoint answers the part it
  actually rendered in a response header `x-archos-part: x,y,w,h` (page
  shares). Python maps the ROI into that part and does not copy the widening
  rule.
- **Uploaded images:** `_crop_image_region` already knows its own box and
  returns it.

`View` gets `context: Region | None`. `View.region` stays the ROI.

### 3. The mark

One function in `view_rendering.py` draws on the JPEG for both paths:

- pixels outside the ROI blended 50 % toward white;
- a 2 px outline around the ROI in one fixed colour that is rare on plans
  (`#00A3FF`, not the red of revision clouds).

### 4. The locator image

Every region look gets a second image: the whole page at a long side of
768 px (about 550 image tokens). This look's ROI is outlined bold and earlier
ROIs looked at on the same page in this turn are outlined thin. The model
sees where it is, what else is on the sheet, and which tiles it has already
covered.

- The whole-page picture is rendered once per turn per (file, version, page)
  and held in the turn's `ContextVar`, the same way `image_view_budget.py`
  holds the budget. It is rendered in parallel with the crop.
- The locator does not use up a look.
- The second reader (`read_region`) gets the marked crop only, not the
  locator.

### 5. What the model is told

The texts state what the images show, the goal and the one rule whose
reason is correctness. They prescribe no step: whether to look again, wider
or at the whole page is the model's call, made from the locator and the
looks left.

- **`_region_text`** drops the „say when … outside“ sentence. It says what
  the two images are: the outlined box is the region asked for, the lightened
  surroundings and the second image are context. It states the counting rule
  with its reason: a thing counts as inside when its centre is, so that
  adjacent looks add up without counting twice. The remaining-looks text
  follows, as now.
- **`focus_region_block`** (`core/prompt.py`) keeps the facts (page, where,
  size, the `region` numbers, the `look` arguments that show it) and drops
  the three instructions: „Look at it before you answer“, „say so if you need
  something outside it“ and „look at the same crop in that Fassung“. In their
  place: „hier“ means what the frame points at, and the answer is about that
  thing even where it runs past the frame. An earlier Fassung shows the same
  region as it was. The line about a model that takes no images stays: not
  guessing is a matter of correctness.
- **`look` `DESCRIPTION`** (`tools/look/register.py`) gets three facts and
  one completion criterion:
  - the outline, the context and the locator;
  - what a look costs: its visual tokens, already estimated on its span;
  - that a question about a whole sheet is worth the looks it needs;
  - the stop to avoid: an answer about a drawing covers the whole thing asked
    about, and ending on a caveat that a crop cut it while looks are left
    leaves the answer unfinished.
- **The vision prompt** (`tools/look/reading.py` `PROMPT`, `PROMPT_VERSION`
  2) says the outlined box is the region asked about and the lightened part is
  context. A thing counts when its centre lies inside the outline, and a thing
  cut by the image edge is named as cut. This prompt stays more explicit
  than the others: the second reader is the office's vision model, which can
  be weaker than the chat model the rules above assume.

### 6. The budget, sized to the task

- **Sizing:** run the visual golden cases on dev once with the caps lifted.
  Read the looks per turn from the existing `look-count` score and set the
  cap above the largest count seen. The cap stays a hard backstop, and every
  result keeps showing what is left.
- **The overview split:** 2 whole pages a turn exists so that a turn cannot
  spend every look on overviews (ADR-0128). The locator gives every region
  look the whole sheet, so a full-resolution whole-page look is only needed
  to read the sheet as a whole. ADR-0128 already names the trigger to revisit
  the split: it binds in more than one in ten visual turns. If the sizing run
  meets that trigger, the split goes and ADR-0128 is amended.
- **When a cap is reached,** the result says so and says what is left. This
  is the behaviour today (`view_image.py` `_spent`) and it stays.

### 7. What does not change

- **Printed text** stays the ROI's, whole or absent by centre
  (`sheet/crop_text.py`, ADR-0190). This is the same rule as the counting
  rule, so text and image agree on what is „inside“.
- **The card, the citation place, the glow** (`show_reading`), `note_look`
  and `place_facts` keep the ROI. A person sees the box the agent meant, not
  the context.
- **The door** (`document-look`) gets the same behaviour, since it runs the
  same tool.

### 8. Observability

`_observe` in `tools/look/register.py` records three things per look:

- the share of the image that is context;
- `zoomed_out`: whether this ROI contains an earlier ROI of the same page in
  the turn;
- `cap_reached`: whether the look was refused because a cap was reached.

With the visual tokens each span already carries, Langfuse shows how often
the model uses the freedom to look wider, how often a cap binds, and what a
visual turn costs.

## Done means

- The repro case of KAN-104 answers the counts with no cut-frame caveat.
  This needs the pilot's hotel floor plan, or a dev fixture plan with
  furniture on the crop edges, added as a golden case of the golden run.
- The golden run on dev, before and after, shows no lost case. The visual
  tokens per visual turn are reported for both runs; if the locator raises
  them without a gain, it goes to the first look per page only.
- The caps are set from the sizing run (section 6), with the run's counts in
  the PR.
- Tests:
  - `knowledge-layer`: the context rule (growth, clamping, the 90 % case).
    The ROI's pixel position in a part that the file service widened. The
    mark's pixels.
  - `apps/files`: the `x-archos-part` header for a plain and a widened part.
  - `agent`: the locator is rendered once per page per turn, uses no look,
    and outlines earlier ROIs. The card, the citation and `note_look` carry
    the ROI. `focus_region_block` and `_region_text` hold no instruction to
    report what lies outside, and `focus_region_block` holds none to look.
- ADR-0190 gets an amendment: the image of a region look covers the context
  box, and the frame of every value stays the ROI.
  [agent-capabilities.md](../architecture/agent-capabilities.md) („Look at a
  region“) is updated in the same commit.

## Open

- **The Langfuse trace of the pilot chat is missing** (KAN-104 „Offen“).
  Without it, it is unknown whether the tight box came from a whole-page look
  or from a hit's `Region:` line. Those lines are the box of an ingested
  passage (`common/grounding_block.py` `_region_line`), which can be the
  label of a room rather than the room. If the trace shows the latter, a
  second change goes there. This spec helps in both cases.
- **The same audit elsewhere.** The canvas tool texts also script steps
  („Estimate the spot with `look` first“, `tools/canvas/register.py`). They
  get their own change with their own golden run, not this one.
- **Whole-page render time** for the heaviest sheets in the file service is
  not measured. If one locator render takes longer than the crop, the locator
  falls back to the first whole-page look of the turn, if any, and otherwise
  is left out and the text says so.
