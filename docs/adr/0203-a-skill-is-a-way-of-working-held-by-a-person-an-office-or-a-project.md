---
status: accepted
date: 2026-12-01
decision-makers: product owner
consulted: the owners of the workspace, the agent package and the knowledge records
informed: everyone who writes a skill, a task or a country's records
---

# A skill is a way of working, held by a person, an office or a project

## Context and Problem Statement

The product owner, in their words: "I don't like the idea of having a skill
called fire safety, as this is going to differ between countries. We want
processes and ideas, not information encoded in our skills. Also I think we
have a skill system for other offices, but it is in the automations, where I
don't think it fits, and automations are kind of deprecated because we haven't
touched them in so long. Users should have skills that are project scoped,
office scoped or user scoped."

What existed on 2026-12-01:

**The shipped skills carried Austrian content.** The `oib` collection under
`packages/agent/src/agent/skills/builtin/` held eight skills. Six of them were
a topic, not a job: `fire-safety`, `building-class`, `thermal-protection`,
`safety-in-use`, `hygiene` and `plot-development`. Each named the OIB-Richtlinie
it was about, Austrian clauses (OIB-RL 6 Pkt. 4.3, OIB-RL 3 9.1.3, OIB-RL 4
Tabelle 3), Austrian standards (ÖNORM EN ISO 13370), the Bundesland, RIS and
"a remembered Viennese list". Under that sat a few real ideas about how to do
the work: classify before you cite, keep the requirement apart from the proof,
never estimate a dimension, ask the one missing fact. Two were jobs written
for Austria (`submission-check`, `existing-building`), and
`inspection-report-writer` was a deep-research writer that no agent could run
any more once deep research was retired (ADR-0202).

**Country content already had a home.** Since ADR-0175 a country is records
(`configs/knowledge-packs/`, [`country-extensibility.md`](../architecture/country-extensibility.md)):
which law and edition bind at the site (the relations of `at.json`), the
building classification (`at-oib-2023-building-class` in `at-setup.json`, a
decision table on escape level, storeys, area and use), the scopes of the
guidelines (`at-scopes.json`). The guidelines' text is in the legal corpus the
agent reads under `/law/`, and the card calculators carry their own bounds. The
skills repeated a slice of this from memory, for one country.

**Skills had one scope, the office, and lived in the automations.** The
`skills` table held one organization's rows, unique on `(organization_id,
name)`, written only with `org:skills:manage`. Their only screen was the
"Skills" tab of a *project's* Automatisierung section
(`ui/features/automation/components/automation-panel.tsx`), beside the tasks:
an office-wide toolbox reached through one project, by people looking for
schedules. No person could keep a way of working of their own, and no project
could carry one for the people in it. The agent resolved skills per
organization only (`/api/internal/skills/resolve?organization_id=`, cached as
`skills:{org}:{agent}`).

## Decision Drivers

- A skill must read the same in Austria and in a country we add next year.
- The law, the thresholds and the classifications stay where they are
  reviewed, cited and versioned: the knowledge records and the corpus.
- A person, an office and a project each need a way to say "this is how we
  work here", and the agent must know which one wins.
- Nothing stored is dropped; no migration runs against a database we did not
  create; no WorkOS write.
- The workspace rules hold: `authz` on every route, permissions through
  `bff/authz/decide.ts` and its gates, RLS on the table, the organization in
  every cache key.

## Considered Options

For the content:

* Keep the topic skills and add a country key to each
* Make every shipped skill a country-neutral process, and retire the ones that
  are only country information

For the scopes:

* A table per scope (`user_skills`, `project_skills`)
* A `scope` column on `skills`, with the owner or the project beside it
* A rule only (a naming convention, or metadata), no schema change

## Decision Outcome

Chosen: **every shipped skill is a country-neutral process**, and **the scope is
a column on `skills`**.

### A skill is a way of working

A skill says how to do a job: the steps, what to check, what to ask, what to
deliver. It holds no law, no threshold and no national rule. Where the job needs
one, the skill says where the agent reads it at run time: the building-law block
in `/memory/project.md` (the binding chain from the records), the project's
facts, the corpus under `/law/`, the office's documents. The test for a line in
a skill: would it still be true in a country we have not added yet?

What became of each shipped skill:

| Was | Now | Where its country content is |
|---|---|---|
| `fire-safety`, `building-class`, `thermal-protection`, `safety-in-use`, `hygiene`, `plot-development` | **retired** into one process, `requirement-check`: establish where and under which edition, classify before you cite, the requirement from the source and the value from the project, keep the requirement apart from the proof, never estimate, and which picture shows which subject | The classification is the ruleset `at-oib-2023-building-class`; which law and edition binds per Land is the relations in `at.json`; which buildings a guideline is written for is `at-scopes.json`; the clauses themselves (OIB-RL 3 9.1.3, OIB-RL 4 Tabelle 3, OIB-RL 6 Pkt. 4.3, ÖNORM EN ISO 13370) are in the corpus and in the card calculators that compute them. That plot rules are Land and municipal law is the works and relations of `at.json` (each Land's Bauordnung) and `<legal_method>` in the platform prompt. Nothing had to be added: every fact the six skills stated is already a record, a passage or a calculator. |
| `submission-check` | **rewritten** as a country-neutral process: which procedure under which jurisdiction, the required documents fetched from that jurisdiction's law, compared item by item, the office's own requirements apart | the procedures and document lists are each Land's Bauordnung and ordinances (works in `at.json`), read through the law lookup |
| `existing-building` | **rewritten**: name the regime of the work before any requirement, what still binds, the deviation case | the regimes are defined in the binding law of the site |
| `inspection-report-writer` | **rewritten** as a chat process (it was deep-research only, and unreachable since ADR-0202): one finding per requirement, the four status words, open points named, filed as a draft | none; it never held any |

The six retired names and their German predecessors resolve to
`requirement-check` through the same alias table that carried the 0169
renames (`LEGACY_SKILL_NAMES` in `skills/legacy_names.py`, mirrored in
`bff/skills/legacy-names.ts`), so a stored `/fire-safety` in a standing
prompt still names a skill. The aliases stay while stored data names them, and
no longer: before removing one, count the rows that still carry the old name in
`task_definitions.plan`, `jobs.prompt`, `curated_skill_activations.skill_name`
and `skills.name`, and remove the alias when the count is zero. An office's own
row named like a retired builtin is the office's and is left alone; it keeps
shadowing nothing and runs as an ordinary office skill.

The other shipped skills were checked against the same test. `excalidraw-sketch`,
`ifc-spatial-reasoning`, `execute` and the `office-*` skills are already ways of
working with a tool. `data-table-analysis`, `lightweight-calculation`,
`forecast-analysis`, `long-form-report-writer` and `prediction-report-writer`
carry no country content; they are deep-research only and unreachable since
ADR-0202, and their removal belongs to that retirement, not to this change. The
two platform-seeded house skills were retired into the
prompt by migration 0071. Rows a platform owner writes in Platform → Skills are
not in the repository: the platform owner reviews them against this rule.

The `oib` collection is now `processes`, and its platform category (seeded by
0089 with slug `oib`) is renamed to "Arbeitsweisen" with slug `processes` by
the same migration.

### Three scopes, one column

`skills.scope` is `organization`, `project` or `user`. A project skill carries
`project_id`, a personal skill carries `owner_user_id`, an office skill carries
neither; a CHECK holds that. Every existing row is an office skill (the column's
default), so nothing about a stored skill changes. Names are unique within a
scope: one office name, one name per project, one name per person.

A column, not a table, because the three are the same object with the same
validation, the same editor, the same review, the same resolution and the same
RLS boundary, and a table per scope would have tripled each of them. A rule
alone (metadata naming a project) cannot be enforced by the database or by RLS.

**Who may write which:**

| Scope | Write | Read | Checked by |
|---|---|---|---|
| `organization` | `org:skills:manage` | every member | `canManageSkills` (`bff/authz/organizations.ts`) |
| `project` | `project:skills:manage` on that project | everyone with `project:view` | `authorize` (`bff/authz/decide.ts`) with the project as the resource |
| `user` | the owner | the owner only | the owner id, in the service and in RLS |

`project:skills:manage` already existed and is held by the project admin role;
it guarded the project's schedules. It now names both, and its catalog
description says so. No new slug: the catalog description changes, so the
catalog must be applied (`task workspace:provision:authz -- --apply`, or the
deploy's `grid-app-authz-catalog` Job) for WorkOS to show the new wording; the
permission itself works without it.

**RLS.** The `skills` policy (migration 0274) is
`organization_id = current_org()`, and a project row's project must be in the
same organization, and a personal row is visible only to its owner or a system
reader: the personal-chat pattern of migration 0269. The project reference is a
composite foreign key to `projects (id, organization_id)`.

**Which skill the agent sees.** The skills in reach for a person in a project
are the platform's (machinery and the offers the office switched on), the
office's, the person's own and the project's. When two carry the same name,
**the narrower scope wins: project, then person, then office, then platform.**
A project's way of working is what its team agreed and binds everyone in it; a
person's refines the office's for themselves; the office's replaces the
platform's default (ADR-0022's "explicit beats default"). The toolbox lists
every row a person can see and marks a row another one shadows, so the order is
visible where it matters.

The agent asks the BFF with the turn's project and person
(`/api/internal/skills/resolve?organization_id=&project_id=&user_id=`), the BFF
reads under that person's tenant context so RLS applies, and the agent caches
the answer as `skills:{org}:{project}:{user}:{agent}`. A task's skill snapshot
is resolved with its project and its requester, and keeps the body it was given
when it was made.

### Skills leave the automations

A skill stands on the page of whoever holds it, not on a page of its own (the
owner's review of the first cut: "it does not deserve its own page"):

- a person's skills: a section of their profile (`/app/profile`);
- the office's skills, with the platform's offers it switches: a section of
  the Organisation page, beside the office's standing instructions, readable
  by every member;
- a project's skills: a tab of the project settings
  (`/app/projects/[id]/settings/skills`), which also lists the office's and
  the person's skills in use there.

Each is the same `SkillsSection` (`ui/features/skills/components/skills-section.tsx`):
rows with a switch and a row menu, not the card grid the toolbox had. Memory is
not a home for skills: memory is what is known, a skill is how work is done.
The project's Automatisierung section holds tasks only; its old `?tab=skills`
link, its `?skill=` deep link and `/app/projects/[id]/skills` land on the
project's skills tab.

The API stays one resource, `/api/skills`: `GET ?projectId=` lists what is in
reach, `POST` takes `scope` and `projectId`, and `PATCH`/`DELETE` on a row
decide by that row's scope. The agent-surface operations (`skill-list`,
`skill-create`, …) say the same.

### Automations: a proposal, not done here

See [Automations](#automations-what-is-left-and-a-proposal) below. Nothing in
this change removes a task, a schedule or a run.

### Consequences

* Good, because a skill reads the same in every country, and adding a country is
  records again, not prose in four files.
* Good, because a person and a project can say how they work, and the agent
  follows the narrowest one.
* Good, because skills are found where people look for them, not under
  schedules.
* Bad, because six topic skills that the model picked by subject are one
  process now; a question about stairs loads the same method as one about
  fire compartments. The golden run before and after is the measure.
* Bad, because the cache now holds one entry per organization, project and
  person instead of per organization; the TTL stays 60 s.
* Bad, because a renamed category slug is a stored value moved: an office that
  pinned an offer to the old `oib` category by id keeps it (the id does not
  move), and nothing else read the slug.

### Confirmation

- `test_builtin.py` holds that no shipped skill names a country's law: the
  OIB, a Land, RIS, ÖNORM or a clause number (`test_no_shipped_skill_holds_country_content`).
- `legacy-names.spec.ts` and `test_legacy_names.py` hold the alias table on
  both tiers, the retired names included.
- `service.spec.ts` holds the scope rules: who may write which scope, a
  personal row invisible to another person, and project over person over
  office over platform.
- `rls-coverage.spec.ts` holds the `skills` predicate.
- `authz-coverage.spec.ts` holds `authz` on every route.

## Automations: what is left, and a proposal

What the code says on 2026-12-01 (the clone is shallow, from 2026-11-26, so
the history cannot say how long the code has stood still; the flag table can):

- **Nobody in production uses them.** The `skills` flag (the Automatisierung
  section, every `/api/projects/[id]/tasks` route, every scheduled fire) and
  the `task-automation` flag (the chat's `create_task` tool and
  `/api/projects/[id]/runs`) have been off for every organization in
  production since 2026-09-18, and on in staging
  ([`workos-provisioning.md`](../deployment/workos-provisioning.md)).
- **What writes `task_definitions` and `task_runs`:** `createJob`
  (`bff/jobs/service.ts`) for kind `chat`, from the section and the agent
  surface's `task-*` operations; `delegateTask` (`bff/tasks/delegation.ts`)
  for `compliance_check`, `submission_check` and `document`, from the chat's
  `create_task` tool; and **document review** for kind `revision`: "request
  changes" opens a revision run (`bff/documents/version-effects.ts`,
  `openRevisionTask`) with no flag in front of it. `deep-research` has no
  writer since ADR-0202 and stays a readable kind.
- **What reads them outside the section:** the run ledger and its controls
  (`bff/runs/*`), the inbox's targets, the turn context's count of active runs,
  feedback scoping and the restricted-use record of revision conversations.
- **Scheduling:** one Hatchet task, `fire-task-definition`, plus the sweeps
  `runs-reconcile`, `schedule-repair` and `task-runs-prune`, on the shared
  `bff-jobs` worker beside a dozen sweeps that have nothing to do with tasks
  (mail, uploads, usage export, reminders). A fire submits to the agent host's
  `research-run` task on `agent-worker`, which project intake uses too. Neither
  worker can go with automations.
- **Already gone:** the `jobs`, `job_runs` and `tasks` tables (migration 0226),
  deep research (ADR-0202), and now the skills tab.

**Proposal for the owner** (not done in this change): retire the
*Automatisierung section and standing schedules*, not the task model.

1. Keep `task_definitions`, `task_runs`, the run ledger and the
   `research-run` path: document review's revision runs and the run
   controls stand on them, and they are the record of every past run.
2. Retire the surfaces nobody in production can reach: the project
   Automatisierung section, the `chat` task kind's create and schedule paths
   (`/api/projects/[id]/tasks` writes, the `task-create`/`task-update`
   operations), `fire-task-definition` with `schedule-repair`, and the
   `task-automation` flag with the `create_task` tool. Stop writing, keep
   reads, drop no data, as ADR-0202 did: existing definitions are disabled,
   not deleted, and their runs stay readable in the ledger.
3. Decide first whether work handed over from a chat turn (`create_task`) is
   wanted in some other form: it is the one part that is a product idea rather
   than plumbing, and it is off, not proven wrong. The disappointment question
   (VISION.md, "Staying necessary") to the staging users is the cheap test.
4. Then a cleanup: the stale "Deep Research API" proxy under
   `/api/jobs/async`, the `?schedule=` deep link nothing emits, and the jobs
   half of [`agent-skills.md`](../architecture/agent-skills.md), which moves to
   a document of its own or is deleted with the section.

## More Information

Supersedes nothing; amends ADR-0046 (skills are an organization's), ADR-0060
(the instruction layers: a skill is one of three, and now has three holders)
and the `Machinery vs. offers` section of
[`agent-skills.md`](../architecture/agent-skills.md). Revisit when a second
country's records are published: the first skill that needs a country fact the
records do not hold is the signal that a record type is missing, not that the
skill should hold it.
