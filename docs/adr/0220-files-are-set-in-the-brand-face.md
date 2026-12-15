---
status: accepted
date: 2026-12-15
decision-makers: product owner
consulted: ITF Free Font License 2.0 (17 Aug 2026) at fontshare.com/licenses/itf-ffl, checked by the product owner 2026-12-15; a specimen of General Sans beside ten open-licence faces, rendered 2026-12-15
informed: whoever works on `packages/brand` and the format skills
---

# Files the agent makes are set in the brand face, General Sans

## Context and Problem Statement

The brand's design system sets all content in General Sans 500 (`packages/brand/README.md`).
Files the agent makes are set in Hanken Grotesk (PDF) and Aptos (Office) instead,
so a file does not read like the product that made it. The face of a file is a slot of
its design system ([file-design-system.md](../design/file-design-system.md)); this
record fills it for the brand default.

## Decision Drivers

* Files should read like the brand: the same face as the workspace and the website.
* Typst and Word's font embedding need the face as TTF or OTF; the repository holds it
  only as WOFF2 (`packages/brand/fonts/GeneralSans-Variable.woff2`).
* Word, PowerPoint and Excel show a face only where it is embedded or installed.

## Considered Options

* General Sans, the brand face.
* Instrument Sans (OFL-1.1): the open-licence face closest to General Sans in the
  specimen, in width and tone.
* Hanken Grotesk (OFL-1.1): today's PDF face, wider and more neutral.

## Decision Outcome

Chosen option: General Sans, weights 400, 500 and 600, because files then read like
the brand.

General Sans is licensed under ITF's Free Font License 2.0. Its §02 restricts making
the font „available for use by third parties through any … SaaS platform“. The
product owner checked the licence on 2026-12-15 and confirmed that it covers files
the agent generates for offices. That confirmation is this decision's premise. If it
stops holding, for example through a new version of the licence, Instrument Sans
replaces General Sans in the brand default's `design.json`, and nothing else changes.

### Consequences

* Good, because the files, the workspace and the website share one face.
* Good, because the face is one slot of the brand default, so a change of face is
  one edit in `packages/brand`.
* Bad, because the static TTF or OTF files have to come from the official Fontshare
  download; the repository has only the variable WOFF2.
* Bad, because Word, PowerPoint and Excel files show General Sans only where it is
  embedded or installed. Word embeds it. PowerPoint and Excel name it, with Arial as
  fallback, until embedding there is built.
* Neutral, because our own converter (`deploy/gotenberg/Dockerfile`) installs General Sans to render the previews of those files, which is within this licence confirmation; its Source Code Pro is OFL-1.1.

### Confirmation

Nothing enforces it yet. Slice 1 of the design records each font's licence in the
design system's `manifest.json`, and a snapshot test in `packages/document-design`
holds the brand default's face.
