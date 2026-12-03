# Plan checks (Planabgleich)

*Written 2026-12-02 from the product owner's concept of 23.11.2026, a dogfooding
run on dev (seven real requests through the agent door), the code, PostHog's
„38 things we've learned about building AI products“ (October 2026), Avoice's
drawing QA/QC and Planmetry. Status per piece at the end.*

## The star

An architect selects the Grundrisse and the Raumbuch, or the two Indizes of a
plan, or the consultant's Durchbruchsplan and our own, and says „abgleichen“.
The agent shows what it will compare, what not and why, and starts when the person
confirms. While it works, the person sees where it is. The result is in the
plan: every Befund marked where it is, with its Beleg, in a state that survives
a black-and-white print, and a list of what was not checked. The person takes a
Befund over or discards it, assigns it, prints the Begleitzettel. The next
Fassung is checked again without repeating what was discarded.

The same Abgleich is started by a person in the Prüfansicht, by the agent in the
chat, or by an outside agent through the door. It is one object with one
operation set, never an agent feature.

## The building blocks

The six cases of the concept are not six features. They are ways of working
(skills) over a few general blocks that a person, the agent and an outside agent
reach alike.

| Block | What it does | State |
|---|---|---|
| Read a sheet | Printed figures, room stamps, linework, scale per region from the file | built (ADR-0190) |
| Measure | Distance, path, area, clearance with interval, provenance and a three-valued verdict | built, flag on everywhere |
| Lay sheets on one another | Placement from shared printed texts; linework and text that differ, as places | built (`sheet_diff`), in the Fassung compare |
| Find a room, count a symbol | The room at a point from the linework, every room of a page; every instance of a symbol from one example | built (`drawing_measure` `room`, `rooms_detected`, `count`; `document-measure` at the door) |
| Befund | An Anmerkung with a state (Abweichung, nicht entscheidbar, eingehalten, nicht gelesen), its Beleg and its links to the same Befund on other plans; set aside with a reason, not raised again | built (migration 0286; findings from a count by `annotation-batch-create`; set aside by migration 0292) |
| Abgleich | What is compared, what not and why, who started it, how far it is, its Befunde and its coverage | built: plan checks ([plan-checks.md](../architecture/plan-checks.md)) |
| Fassung compare and open marks | What changed between two Indizes, triaged; each open mark of the older one fixed, still, changed or gone, carried to where it now lies | built (`document-revision-compare`, `annotation-recheck`, [revisions.md](../architecture/revisions.md#compare)) |
| Sheet index | One row per page: drawing number, Index, scale and storey from the title block, and the later Index of a number | built (`project-sheet-list`) |
| Site photo | Which open marks a photo shows, and whether each looks fixed | built (`site-photo-check`) |
| Raumbuch | Rooms of the plans against the rows of a list | built (`project-room-schedule-compare`, [room-schedule-check.md](../architecture/room-schedule-check.md)) |

## Why it compounds

- A Befund is an Anmerkung, so Offene Punkte, the Protokoll export, the inbox,
  assignment with a Frist and carrying to the next Fassung work on it unchanged.
- A placement found once lays a consultant's plan, a later Index and a section
  on our own sheet; the same matrix aligns the person's overlay.
- A scale a person confirmed serves every later measurement and check, the
  agent's and the person's.
- A Befund set aside is remembered with its reason, so a re-check of the next
  Fassung does not raise it again (from moddl: findings accepted with a reason).
  Built: `annotation-set-aside` with `intended`, `agreed_with_client` or
  `not_relevant`, and its undo; every later check (the next index, a plan
  check, a count, the Raumbuch) holds back the same finding at the mapped place
  and says how many ([plan-checks.md](../architecture/plan-checks.md#set-aside-not-raised-again)).
- The new-Fassung notice (ADR-0130) runs the same comparison, now exact and
  without a model call, for every vector pair.

## What the person must always see

- **Where to start.** The Prüfansicht and the file list offer „Vergleichen“ and
  „Abgleichen“ where two or more files are selected; the tape and the room tool
  sit on the toolbar, not only behind a key.
- **What runs.** The chat shows each step the agent takes, the plans it read and
  every Befund it set, each with a link to its place.
- **What is not known.** „Nicht entscheidbar“ and „nicht gelesen“ are answers,
  shown as such in the plan and in the list.

## Order

1. Fassung compare from the files (#2196).
2. Befund on the Anmerkung; room at a point and counting by example.
3. The Abgleich object: plan, confirmation, progress, coverage, its view and
   its entry points in the file list and the Prüfansicht; its card in the chat.
4. Raumbuch against plans.
5. Skills for the six cases, on the blocks above; a golden run per case.
   Built: the `always` platform skill `plan-checks` (migration 0291), one way
   of working per case and how a started check is worked, on the operations a
   person's client calls. The golden cases are proposed, not yet records:
   [plan-checks-golden-cases.md](plan-checks-golden-cases.md) names the fixture
   project they need, and their values are read once it exists.

## Not now

DWG (a converter costs a licence or GPL code and nobody has asked); colouring a
recognised component (needs component recognition, which nothing measures yet);
PDF layers (cheap, after the corpus shows how offices name them).
