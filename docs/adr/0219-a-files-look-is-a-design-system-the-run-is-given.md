---
status: proposed
date: 2026-12-15
decision-makers: product owner
consulted: Anthropic's „Unhobbling agent harnesses“ (2026-12-08); Claude's public pdf, docx, xlsx and pptx skills and its Design System, Slides and Data artifact types, read 2026-12-15
informed: whoever works on the office skills, the code runner and `packages/brand`
---

# A file's look is a design system the run is given, and the format skills carry none

## Context and Problem Statement

Every Word, Excel, PowerPoint and PDF file the agent makes takes its look from
`apps/code-runner/src/house-style/index.js`. That module holds ARCHOS's ten print
colours, hard-coded fonts (Aptos for Office, Hanken Grotesk for PDF), PowerPoint
masters and fixed boxes. Each `office-*` skill sends the agent to it. An office
cannot have its own look, because the look is code and because a platform skill
shadows an office skill of the same name (`markShadows` in
`apps/workspace/bff/skills/service.ts`). The agent never sees a page it made, and
every attempt to make the files look better adds a helper or a rule.
[file-design-system.md](../design/file-design-system.md) has the whole design.

## Decision Drivers

* Files must look like a good office made them: in ARCHOS Design today, and in an
  office's own design later, without changing the skills or the runner for it.
* Anthropic's harness post names fixed process guidance and narrow tools as
  structure that holds current models back. The house-style masters decide each
  layout in advance.
* Four formats (PDF, Word, Excel, PowerPoint) must read one look the same way.

## Considered Options

* Keep `house-style` and improve its helpers and the skills' rules.
* Let the agent read a free-form design system (README and any tokens), as Claude's
  Slides type installs one.
* A design system with fixed slots, compiled once into each format's own carrier
  (Office theme, Word styles, CSS, Typst, Vega), mounted read-only at
  `/workspace/design/` in every run. The format skills carry no look, one brief says
  how a document is composed, and the agent looks at page 1 once.

## Decision Outcome

Chosen option: the design system with fixed slots, compiled and mounted. The look
becomes data an office can own, each format reads it through a carrier compiled once
rather than one the agent derives on every run, and the agent judges the result by
seeing it.

The first option was rejected on the premise that the look lives in code that holds
one look. While that is true, an office's design cannot be added without code. The
second was rejected on the premise that one file has to be read the same way by four
formats. Free tokens leave each format and each run to map them anew, and an office
system could leave out what a format needs. Claude's Data type maps onto fixed slots
for the same reason.

### Consequences

* Good, because every part of a design system is a catalog operation offered on the
  door (ADR-0122): an outside agent reads, checks, previews, saves and imports one
  with the same operations the editor calls, and can set its own files in the
  office's look from `design-system-get`.
* Good, because an office's design system later needs storage, an editor and an
  import, and nothing in the skills, the runner or the mount.
* Good, because the Office theme part carries the design system into the file. A
  person who edits it later sees the design system's colours and fonts in Office's
  own pickers.
* Good, because a token change in `packages/brand` reaches every file on the next
  deploy, the north star of `corporate-design-plan.md`.
* Bad, because the compiler is a new package that has to know Office theme XML, docx
  styles, CSS and Typst, and has to be kept right for each.
* Bad, because every run carries the design system's files (about the size of its
  fonts) against the run's input budget.
* Bad, because retiring `office-*` and `house-style` changes every file at once, so
  the change is gated by golden files and the golden run before and after.

### Confirmation

Nothing enforces it yet. Slice 1 adds snapshot tests of the compiled output in
`packages/document-design`. Slice 3 deletes `apps/code-runner/src/house-style/`,
after which the runner's library test refuses an import of `house-style`.
