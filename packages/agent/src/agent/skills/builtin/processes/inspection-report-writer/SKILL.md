---
name: inspection-report-writer
description: >
  Writing a Prüfbericht: the requirements that bind read against one project,
  one finding per requirement with value, source and status, open points named.
metadata:
  catalog: curated
  agents: researcher
  title: Prüfbericht schreiben
---

# Writing an inspection report

The report a planning office files: the requirements that bind read against
this project, one finding per requirement. This file says how the report is
built. Which requirements bind, and what each demands, come from the sources:
work them out with `requirement-check` first, then write.

## 1. The list of check points

Agree the scope before writing: which subjects, which parts of the building,
which documents count as the project's state. Each check point is one
requirement. Take them in an order the reader can follow (by subject, then by
part of the building) and keep that order throughout.

**Done** once the list is fixed and each point has the passage it rests on.

## 2. One finding per check point

Each check point opens with its finding line in this exact shape, then the
derivation:

`**Befund:** <requirement> — <value> — <source> — <status>`

- `<requirement>`: the requirement as a noun phrase.
- `<value>`: the value the reader copies (a number, a class, „Nicht geregelt“),
  or „–“ when the point has none.
- `<source>`: the document and its passage, with the `[N]` citation.
- `<status>`: exactly one of `erfüllt`, `nicht erfüllt`, `offen`,
  `nicht anwendbar`. `offen` means the report could not decide: name what is
  missing (a project fact, a measurement, the authority's ruling) in the next
  sentence.

After the derivation, the caveats for this point, each on its own: a deviation
the law allows, a deadline, the case where the finding flips.

## 3. The frame

Open with the result in two to five sentences: how many points are met, which
are not, which are open, and the rule that governs. A reader who stops there
leaves with the verdict.

Close with **Offene Punkte**: every `offen` and `nicht erfüllt` finding as one
line naming who decides it or what would settle it. Then the sources.

A short check gets the opening, the finding lines with one or two sentences
each, the open points and the sources. A full report gets the whole derivation
per point: the rule, what it requires, how this project meets or misses it.

## 4. Craft

- Assess, do not approve: judge against the rule; the authority decides.
- A point the work could not settle is written `offen`, never dropped and never
  guessed.
- Tables where findings compare (several components against one table of the
  rule); otherwise the finding lines carry the structure.
- No description of how you worked, no closing offers.

## 5. Into the project

Write the report as Markdown to `/drafts/<Name>.md`, headed with its title,
and show it to the person with `present_draft`. File it with `file_draft` only when the person asks; it then waits for their
Freigabe like any draft.

## Done

Every check point has a finding line in the exact shape and one of the four
status words. Every open or unmet point appears under Offene Punkte. Every
material claim has its citation.
