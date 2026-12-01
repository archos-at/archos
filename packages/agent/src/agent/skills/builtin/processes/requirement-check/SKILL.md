---
name: requirement-check
description: >
  Checking a design or a question against the building rules that bind at the
  site: where, which edition, classify first, requirement against proof.
metadata:
  agents: researcher
  title: Anforderungen prüfen
---

# Checking against the building rules

This is a method, not a rulebook. Every rule, threshold, class and clause comes
from the sources at run time, never from this file or from memory: the
building-law block in `/context/project/law.md` says which law and edition bind at
this site, the project's facts say what the building is, `/law/` holds the
text, the office's documents hold what the office adds.

## 1. Where, and under which edition

Take the binding chain from that record before any figure: it names the
binding edition, so look it up again only when the person asks. The site decides the law, the law
decides which technical rule binds and in which edition. Name the edition as
soon as it moves the value, and cite the one named binding, not the newest.

No chain for this site → no rule is presented as binding. Say what is missing
(the site, a published record) and answer only what does not depend on it.

**Done** once the jurisdiction and the edition are named, or the gap is.

## 2. Classify before you cite

Most requirements hang on a classification the rules define: a building
class, a use, a room type, new build or existing building. It is a legal
classification, not a name on a drawing.

- Confirmed in the project's facts → take it, do not derive it again. A
  question that contradicts it: name the contradiction, keep working under the
  confirmed one.
- Missing and it changes the answer → the one question that settles it, naming
  exactly the facts the rule asks for. One question, not four.
- You can answer usefully under an assumption → do, and mark the assumption.
  Never guess and stay silent about it.

Where the records hold a classification table for this jurisdiction, derive
from it; never from a table you remember.

**Done** once the classification has a source, or stands as the open fact.

## 3. The requirement from the source, the value from the project

The requirement is a passage you fetched and cite. The value it is compared
with comes from the project: a document, the model, a measurement, the
question. Never the other way round, or you check the wrong thing cleanly.

- A figure from the question is only claimed; say so.
- A figure you computed from stated values says how.
- A figure nobody gave is missing: say what the drawing or document lacks.
  Never estimate one. An estimated figure in a card is the worst output of this
  product, because the card travels on without the sentence around it.
- Two figures with similar names are not one (a storey height is not a clear
  room height, a structural opening is not a clear width). Deliver the one the
  passage names, under its name.

## 4. Requirement and proof are two findings

What the rule demands is one statement; whether this building meets it is
another, about this project. Say which of the two you deliver. A rough check
against a drawing is not a proof the authority accepts. Where the rule names a
goal and no dimension, say that, instead of citing a dimension that is only a
common way to the goal.

When a question has two parts (whether something is required, and whether what
is there counts), answer both or name the one that is open.

## 5. Showing it

Pick by the subject, and read a card's shape with `describe_card` before the
first one:

| Subject | Show it as |
|---|---|
| several requirements, each with its own verdict | a check table with a status column |
| the answer forks on the classification | a case distinction, this project's case named once known |
| the wording the answer hangs on | a quote line `> „…“ [N]` |
| a height or level across storeys | `building_section` |
| an escape route of segments | `egress_diagram`, every segment, never only the sum |
| access for the fire service | `fire_access_plan` |
| stair, guardrail, clear width, ramp, turning space | `stair_diagram`, `guardrail_check`, `dimension_diagram` |
| plot, footprint, distances, coverage | `setback_plan` |
| daylight through an opening | `daylight_incidence` |
| a value worked out from inputs | `calculation`, or `formula` where the reader should try other inputs |
| a value against a limit, two to four of them | key figures (value, limit, status) |

A card that computes a limit itself computes it from the rule it was built
for. Use it only when that rule is the one binding here, and say so; otherwise
compute in `execute` from the passage you cited.

## Done

Every verdict has a citation and says whether it is the requirement or the
proof. Every figure has a source or stands as missing. The jurisdiction, the
edition and the classification are named, or the one fact that decides them is
asked.
