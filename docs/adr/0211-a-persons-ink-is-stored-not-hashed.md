---
status: accepted
date: 2026-12-04
decision-makers: product owner, Grid engineering
consulted: Grid engineering
informed: everyone working in this repo
---

# A person's ink is stored, not hashed

**Amended by [ADR-0218](0218-a-document-opens-as-the-plan-with-nothing-beside-it-and-the-agent-adds-nothing-unasked.md) (2026-12-10):** a person ink keeps 35° or more from each verdict hue, not 20°. Hues 56 and 176 leave the palette for an indigo 280 and a wine 345, which hold the bar and stay 0.05 or more in oklab from every other ink as protan, deutan and tritan eyes see them (Machado 2009, `avatar-identity.spec.ts`); the stored index stays, so a person keeps one ink while two slots change colour once.

## Context and Problem Statement

A person's colour came from a hash of their user id onto ten hues
(`avatar-identity.ts`). Three of those hues sat on a verdict colour (ochre, red,
green), two colleagues in a small office often hashed onto the same hue, and a
guest outside the office had no stable colour at all. The round-6 drawing review
colours every pin by who raised it and keys those colours beside the sheet
(ADR-0210), so the colour now carries who is who. The owner decided that a
person's colour is the same everywhere: on their pins, their avatar, their
cursor and selection in a shared room, and their name chips, in every review and
every project.

## Decision Drivers

* Up to eight people in an office are all told apart; past eight two may share.
* No ink sits on a verdict colour.
* A person keeps their ink for good: nothing reassigns it.
* No surface draws a person in a wrong colour first; a person whose ink is not
  known yet is drawn neutral.

## Decision Outcome

**Eight inks** by oklch hue: 250, 352, 280, 320, 345, 215, 290 and a navy 265
(280 and 345 took the slots of 176 and 56 under ADR-0218; `PERSON_INK_HUES`, `bff/person-inks/wire.ts`). Each has three tokens in
`ui/styles/tokens.css`: the paper ink for what is drawn on a document's page,
which stays white in both themes, so it has no dark step (as `--paper-ink`); the
ink for the app's planes, lifted in dark; and the avatar's tint. ARCHOS is not a
person and keeps its own mark and `--paper-ink`.

**Stored once.** `person_inks` (migration 0298) holds one row per organization
and person: an office member's WorkOS id or a guest's `guest_<uuid>`. A person
is given the least-used ink in the organization at that moment, ties to the
lowest index (`assignInks`, `bff/person-inks/repository.ts`). One statement
assigns a batch in order behind a per-organization advisory lock, so two people
joining at once do not both take the same least-used ink; the primary key and
`ON CONFLICT DO NOTHING` keep one row per person; the runtime roles hold no
`UPDATE` on the table.

**When.** A member is given theirs on their first visit to the app shell, and
the office directory gives every member who has none one, in the order they
joined, the first time it is read (WorkOS holds the members, so the migration
cannot backfill them). A guest is given theirs where the guest is created, and
any path that hands out a review's people gives a missing one before it answers.

**Delivered by CSS.** Each person has variables on `:root` naming their tokens
(`--ink-of-<id>`, `--paper-ink-of-<id>`, `--tint-of-<id>`,
`bff/person-inks/variables.ts`). `identityInk(id)`, `paperInk(id)` and
`avatarColorStyle(id)` return `var(--ink-of-<id>, <neutral>)`: the same string
on the server and in the browser, whether or not the ink is known yet. The app
shell renders the office's inks into the first HTML (`PersonInks`); the
responses that name people carry their inks (the directory, annotation views,
review people, room presence) and the browser's one store (`known.ts`) adds them
to its own `:root` rule. Everything already drawn takes the ink without drawing
again.

### Confirmation

* `bff/person-inks/repository.integration.spec.ts`: least-used and ties to the
  lowest, never a second ink, the runtime role cannot update one, eight people
  at once get eight inks, one person asked for at once gets one row.
* `ui/components/ui/avatar-identity.spec.ts`: the tokens' hues are
  `PERSON_INK_HUES`, white words on a paper ink at 4.5:1, 3:1 off every plane in
  both themes, told apart from one another, 20° or more off each verdict hue.
* `bff/person-inks/known.spec.ts`, `ui/components/ui/person-inks.spec.tsx`:
  nobody has an ink until a response carries it, and then their variables are on
  `:root`.
* `rls-coverage.spec.ts`: `person_inks` is behind `secure_table`.

### Consequences

* Good: one colour per person on every surface, and the review's key can name
  whose colour is whose.
* Good: a page renders the same markup on the server and in the browser, so no
  colour flashes or mismatches on hydration.
* Bad: past eight people two share an ink; name, initials and tooltip tell them
  apart.
* Bad: a member who leaves keeps their row and still counts towards the least
  used ink. Offices change slowly enough that this is not worth a release path.
