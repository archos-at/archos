---
status: proposed
date: 2026-11-10
decision-makers: engineering
consulted: the country base knowledge design (v7, §3.7, §5.3 to §5.5, E34) and its build split (S9)
informed: the slices that read setup records next (S8 Austria as pack 1, S15 turn context, ticket 31's intake agent)
---

# Setup facts are country records: what a project's setup asks, derives and requests comes from its site's records

## Context and Problem Statement

What a project's setup knows per country was the last country code in the
workspace (design §2.1, review finding): the Bundesländer were options in
`intake-stages/project-basis.ts`, the Gebäudeklasse was `derivations.ts`, the
documents a site needs were `LOCATION_REGISTER` in `location-register.ts`, and
each was gated by a hard-coded `siteCountry(profile) === 'at'`. The BIM rules
judged OIB-Richtlinien for any project's model, wherever it stood (live
defect 5). A German or Swiss office would get Austria's options or nothing, and
adding a country meant a code change in four modules. Setup is also becoming
agentic (ticket 31): an intake agent needs each fact and lookup as data and an
operation, not as a questionnaire.

## Decision Drivers

- A country is data, not code: the same records, the same evaluator, the same
  walk up the territory chain (ADR-0166).
- Zero diffs for Austria: every Austrian profile and fixture reads as before.
- Fail closed: no country, or a country without a record, gets no
  country-specific option, class or request; unknown is never Austria.
- One door: a class before and after is a catalog operation, not prose.

## Considered Options

1. **Setup records as ruleset bodies, selected by the site** (chosen).
2. A per-country TypeScript module behind an interface.
3. A setup questionnaire per country, stored as one JSON document.

## Decision Outcome

Chosen: option 1. Two payload schemas join the decision table as ruleset
bodies (migration 0207 widens the `payload_schema` CHECK and pairs each with
its purpose):

- `fact_definitions.v1`: the facts a country's setup knows, with type, unit,
  allowed codes and the key the Bestand holds them under (`existingKey`); the
  subdivisions a site is placed in, with their territory ids; the derivations,
  each with its Fundstelle and what each table code means (class number,
  high-rise, no building).
- `fact_sources.v1`: per request, the facts it settles, the document, the
  reason, the law, when it applies, and what differs per subdivision or
  municipality.

`project-intake/setup-scope.ts` turns a profile into its chain (`AT-9`, `AT`)
and selects every record on it with `selectRecord` / `selectRuleset`. The
derivation, the decisive needs, the location register, the wizard's
Bundesland options and the BIM rules all read through it. A classification
reaches a profile only when both its table and its derivation definition exist
for the chain. The BIM catalogue names the territory each rule binds in: an
OIB rule outside Austria is not applicable with the reason, and for a project
nothing places every element is undecidable with the site on the shopping
list (never „nicht einschlägig", which would drop it from open work). A
compliance diff judges both revisions at the site of the model whose project
asks, so a site difference never reads as a model change. A change of site
re-derives the classes only when it selects another classification.

`classification-evaluate` (`POST /api/projects/[id]/classification-evaluations`)
runs the classification on the planned values and, for a Bestand, on today's,
and answers the shift, the open inputs, the classes still possible, and the
document each open input needs (E34).
Amended by ADR-0175: where the project's knowledge context withholds law (not
entitled, unreadable, no coverage, no site), it names no class and answers
`undetermined` with that gate, as the turn would. So does every other door to
the class: the intake derives none (`lawWithheld` on `SetupScopeOptions`), a
reading writes none and takes back a derived one, and `project-profile-get`
shows none an earlier derivation wrote. A class a document stated or a person
confirmed stays (`withoutDerivedClasses`, `project-intake/law-withheld.spec.ts`).

**Where the records live.** In the database, released like any platform
record, and read through the one knowledge read path and its entitlement
predicate (`project-intake/setup-records.ts`, `readSetupRecords`: the released
`fact_definitions`, `fact_sources` and `classification` rulesets of the
countries the office is entitled to, and its own). Austria's three records are
also compiled into the build as seeds (`rulesets/shipped.ts`): a seed answers
for its node and purpose while no released record of that node and purpose is
in force (`withShippedFallback`; a record released for a later day ends the seed
that day, and one for a Land leaves the country's seed in place), so an office
reads exactly what it read before until its country is published
(the rollover rule, `docs/design/international/rollover-to-prod.md`). The seeds
equal the pack (`setup-records.spec.ts`), and #1630 deletes them once Austria
is on stable on prod. Austria's are the change request
`configs/knowledge-packs/at-setup.json`, proposed through the platform door like
`at.json`; the file holds the records, an operator's agent adds the captures.
Every reader (the intake, the classification, the location register, the turn's
site leaf, the BIM rules, the Steckbrief's labels) takes the records it selects
from as an argument, so a country with neither a released record nor a seed
is read as such: no subdivision, class or request, and `classification-evaluate`
answers `not_published`, never another country's value. An office's or the platform's
second record in force for one node and purpose stays ambiguous and gives
nothing.

`fact_definitions.v1` also carries the country's `addressRegister`: who
publishes it, how a row names a municipality's territory and its state, its
postcode shape, the bulk file's address (ADR-0172). The resolver searches no
register a record does not describe. A territory record states its `zone`
(migration 0235): the day a procedure still open is read in is the nearest zone
on the chain; where none states one, the build's zone of the country
(`time/today.ts`, deleted with the seeds), and otherwise `zone_unknown`.

### Rejected options and the premise each rests on

- **A TypeScript module per country** rests on countries being few and
  changing with deploys. Neither holds: the platform publishes country data
  through reviewed change requests (ADR-0165), and every module would repeat the
  missing-input logic the evaluator already has.
- **One questionnaire document per country** rests on setup being a form. It
  is becoming lookups an agent runs (design §5.3), and a monolith cannot be
  selected per subdivision or versioned per rule.

### Consequences

- Good: Austria's setup is byte-identical (the parity harness below), and a
  German or Swiss project gets its own country's subdivisions, class and
  requests the day its records exist, with no code.
- Good: the derivation's missing inputs are the evaluator's, so the needs, the
  review and `classification-evaluate` name the same facts.
- Changed on purpose, outside Austria only: a project nothing places is
  requested no document (develop listed Austria's), a confirmed class input of
  a project with no classification is no longer kept on the needs list, and a
  profile saying `country=at` with the Land „außerhalb Österreichs" is read as
  in no named country by the derivation too, not only by the register. A BIM
  model in no project, or in an unplaced one, is no longer judged as Austrian.
- Bad: until Austria's records are published on every environment, the build
  carries a second copy of them, and deleting it (#1630) waits for prod. The
  site picker's Länder (`SITE_SUBDIVISIONS`) are still read from the seed; a
  picker that reads them from the record is the deferred part.

### Confirmation

- `project-intake/setup-parity.spec.ts`: 400 generated profiles, read by
  develop's code into `tests/fixtures/setup-parity.json` (needs, derivations,
  register, the derived profile, as hashes) and by this tree; Austrian ones
  must match exactly, the others differ only as listed. It also pins the
  intake definition's serialisation to develop's. The procedure dates
  (`filed_on@p1` and its siblings, ADR-0171) are needs of every project since
  KAN-77 and stay out of the needs hash; no country record governs them.
  A need's `sourceDocuments` (KAN-70) stays out too: it names the kinds of
  its `foundIn`, which the hash keeps.
- `base-knowledge/rulesets/building-class.spec.ts`: the product's derivation
  against the retired code (`derivations.oracle.ts`) on its cases and 3,000
  generated Buildings.
- `project-intake/setup-scope.spec.ts`, `location-register.spec.ts`,
  `classification.spec.ts`: synthetic German and Swiss records
  (`setup-countries.fixtures.ts`) show each project receives only its own.
- `bim/rules.spec.ts`: the site gate, with Austria as the positive control.

To regenerate the parity fixture after a deliberate change to what the
generator covers, run `setup-parity.fixtures.ts` on a worktree of the commit
before the change, never on the tree under test.

## More Information

Design `docs/design/international/design.md` on `claude/intl-design` (§3.7,
§5.3 to §5.5, E34); build split S9. ADR-0158 (the site decides the law),
ADR-0166 (rulesets and the evaluator), ADR-0165 (platform records).
