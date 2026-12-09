# A look at a region shows its surroundings: the build specification

*Written 2026-12-09 for [KAN-104](https://arch-os.atlassian.net/browse/KAN-104)
("Planprüfung schneidet Planausschnitte zu knapp zu"). Nothing built. Every
path named was read on 2026-12-09.*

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
| Looking again costs budget: 6 looks a turn, 2 of them whole pages. | `agent/common/image_view_budget.py` |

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
- **`focus_region_block`** (`core/prompt.py`) drops „say so if you need
  something outside it“. It says the frame shows what the person points at,
  and the answer is about that thing even where it runs past the frame.
- **`look` `DESCRIPTION`** (`tools/look/register.py`) gets one sentence
  covering the outline, the context and the locator.
- **The vision prompt** (`tools/look/reading.py` `PROMPT`, `PROMPT_VERSION`
  2) says the outlined box is the region asked about and the lightened part is
  context. A thing counts when its centre lies inside the outline, and a thing
  cut by the image edge is named as cut.

### 6. What does not change

- **Printed text** stays the ROI's, whole or absent by centre
  (`sheet/crop_text.py`, ADR-0190). This is the same rule as the counting
  rule, so text and image agree on what is „inside“.
- **The card, the citation place, the glow** (`show_reading`), `note_look`
  and `place_facts` keep the ROI. A person sees the box the agent meant, not
  the context.
- **Budget:** 6 looks, 2 whole pages, shown in every result. The caps are a
  backstop and stay. Whether they are too small for a counting question is
  read from the golden run (see Open).
- **The door** (`document-look`) gets the same behaviour, since it runs the
  same tool.

### 7. Observability

`_observe` in `tools/look/register.py` records, per look, the context share
of the image and `zoomed_out`: whether this ROI contains an earlier ROI of
the same page in the turn. From these, Langfuse shows how often the model
uses the freedom to look wider and how often it hits the whole-page cap.

## Done means

- The repro case of KAN-104 answers the counts with no cut-frame caveat.
  This needs the pilot's hotel floor plan, or a dev fixture plan with
  furniture on the crop edges, added as a golden case in
  [plan-checks-golden-cases.md](plan-checks-golden-cases.md).
- The golden run on dev, before and after, shows no lost case.
- Tests:
  - `knowledge-layer`: the context rule (growth, clamping, the 90 % case).
    The ROI's pixel position in a part that the file service widened. The
    mark's pixels.
  - `apps/files`: the `x-archos-part` header for a plain and a widened part.
  - `agent`: the locator is rendered once per page per turn, uses no look,
    and outlines earlier ROIs. The card, the citation and `note_look` carry
    the ROI. `focus_region_block` and `_region_text` no longer tell the model
    to report what lies outside.
- ADR-0190 gets an amendment: the image of a region look covers the context
  box, and the frame of every value stays the ROI.
  [agent-capabilities.md](../architecture/agent-capabilities.md) („Look at a
  region“) is updated in the same commit.

## Open

- **Whether 2 whole pages a turn is too few.** The KAN-104 caveat looks like
  what a limit that is too small produces: the agent stops and reports
  uncertainty instead of finishing. If the hotel case reaches the cap in the
  golden run, raise it in the same change. The number is chosen from that
  run.
- **The Langfuse trace of the pilot chat is missing** (KAN-104 „Offen“).
  Without it, it is unknown whether the tight box came from a whole-page look
  or from a hit's `Region:` line. Those lines are the box of an ingested
  passage (`common/grounding_block.py` `_region_line`), which can be the
  label of a room rather than the room. If the trace shows the latter, a
  second change goes there. This spec helps in both cases.
- **Whole-page render time** for the heaviest sheets in the file service is
  not measured. If one locator render takes longer than the crop, the locator
  falls back to the first whole-page look of the turn, if any, and otherwise
  is left out and the text says so.
