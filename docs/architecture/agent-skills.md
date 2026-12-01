# Agent Skills and Jobs (ADR-0046, ADR-0135)

Skills are reusable, versioned instruction packages (the agentskills.io
format) that extend what the model can be told how to do on:
- **Interactive chat turns** (`researcher`), and
- **Async deep-research jobs** (`deep_researcher`).

A skill is a **working method the model chooses**, never one it is told to run:
it reaches the model as one line in a catalog, and its body arrives only when
the model reads its `SKILL.md` with `read_file`. Both agents run that through
Deep Agents' `SkillsMiddleware` (the Agent Skills spec's progressive
disclosure, [ADR-0135](../adr/0135-skills-run-on-deep-agents-skills-middleware.md)).
Nothing can require one — not a request, not a
deployment, not a job. What must hold on every answer is prompt text instead,
at two levels (the platform prompt and the organization's own instruction
block); that split is [ADR-0060](../adr/0060-three-instruction-layers-and-tools-that-answer.md),
and the two mechanisms it retired are recorded below under "The `standard`
tier, and why it is gone".

A **job** is the other half of the feature and a separate object: a
project-scoped *prompt on a timer* that MAY attach a skill, whose body is then
inlined into the fire prompt it sends. That is the whole relationship. A skill
knows nothing about time and nothing about output format; a job needs no
skill.

This doc is the whole subsystem: the backend half (where skills come from, how
they are selected per run, how the model is told about them) and the BFF half
(the org toolbox, project jobs, the fire path, the conversation a chat job
lands in, the scheduling on Hatchet and the UI). It replaces
`docs/architecture/workflows.md` — the Workflows feature (ADR-0023) was
removed, and this is its successor: a job is what a saved research brief used
to be. API
surfaces are tabulated in `docs/api/python-endpoints.md` and
`docs/api/bff-routes.md`.

Feature gate: `FEATURE_FLAGS.skills` (`skills` in WorkOS), an entitlement with
no env fallback — `isSkillsEnabled` / `requireSkillsEnabled` in
`apps/workspace/bff/authz/feature-flags.ts`. Jobs
ride the same flag: the two ship as one feature and are turned on together, so
a second flag would only add a way for them to disagree.

## A skill is a way of working, and someone holds it (ADR-0203)

A skill says how to do a job: the steps, what to check, what to ask, what to
deliver. It holds no law, threshold or national rule; the agent reads those at
run time from the knowledge records and the corpus
([`country-extensibility.md`](country-extensibility.md)).
`test_no_shipped_skill_holds_country_content` (`tests/skills/test_builtin.py`)
fails a shipped skill that names a country's law.

Every `skills` row has a holder, `scope`:

| `scope` | holder | who writes it | who reads it |
|---|---|---|---|
| `user` | `owner_user_id` | its owner | its owner only (service and RLS) |
| `organization` | the office | `org:skills:manage` | every member |
| `project` | `project_id` | `project:skills:manage` on that project | everyone with `project:view` |

The skills in reach for a person in a project are the platform's, the office's,
their own and the project's. Of two with the same name the narrower wins:
**project, then person, then office, then platform**. The resolve route, the
`/` menu, the agent surface's search and read, and a task's snapshot all apply
that order (`SCOPE_RANK` in `bff/skills/service.ts`).

## Skill model

A skill is a `SKILL.md` with YAML frontmatter (agentskills.io contract),
validated strictly by `packages/agent/src/agent/skills/models.py`:

| Field | Rule |
|-------|------|
| `name` | 1–64 chars, lowercase `a-z0-9` + hyphens; for filesystem skills it must equal the parent dir name |
| `description` | 1–1024 chars, non-empty; the one-line L1 summary the model sees |
| `body` | The full markdown instructions (L2), read only when the model opens `/skills/<source>/<name>/SKILL.md` with `read_file` |
| `metadata` | String-map; reserved keys are validated — `grid-agents` (who may use it), `grid-cards` (preferred output card types), `grid-title`, `grid-hidden` (mute the live line), `grid-catalog` (`curated` = offer, absent = machinery). Every other key is opaque |
| `license` / `compatibility` / `allowed_tools` | Optional free-form strings |

`Skill` carries one more field that is **not** frontmatter and cannot be written
by a skill author: `origin`, where the document came from. It is set by the
resolver from the source it read, never parsed out of a `SKILL.md`.

There was a second, `standard` — whether the platform published the skill as
fleet standard equipment, which the runtime then forced onto every run. The tier
is retired (ADR-0060); the backend has no such field, and a `standard` marker
left on a BFF payload is ignored rather than obeyed.

Unlike deepagents' warn-and-continue scan, the platform's substrate validates
**strictly**: an invalid builtin SKILL.md is a deployment error
(`builtin.py` raises), an invalid org row is dropped individually with a
warning (`resolver._build_org_skills`), never silently half-loaded.

**A skill says nothing about when or how it runs.** `grid-execution` and
`grid-schedulable` used to be reserved keys here; both were removed when
schedules became jobs. Scheduling is a property of the job, and so is the
output kind (the definition's `kind`, `JOB_OUTPUTS`). The removed keys are **not rejected** — they are
simply unreserved (`SKILL_METADATA_KEYS` in `packages/agent/src/agent/skills/models.py`,
`METADATA_AGENTS`/`METADATA_CARDS` in `apps/workspace/bff/skills/types.ts`),
so a stored org row or a pasted SKILL.md still carrying one keeps it as
ordinary free-form metadata and nothing reads it. Rejecting them would turn a
deployed row into a read-time validation error and take a working skill out of
the toolbox to punish a key that costs nothing to ignore.

`grid-cards` is a **preference, not a contract**: a comma-separated list of
generated card `type`s (SYSTEM cards excluded — those are emitted by tools on
sanctioned paths, and asking the model for one would invite it to fabricate a
card the product treats as trustworthy). It costs nothing until the skill is
activated, at which point the skills backend's read (`runtime.preferred_cards_block`)
appends a short block naming those types to the body it hands over — **and their full shapes with it**,
by calling the card catalog's `render_card_details()`. A skill that names its
cards is the moment we know which of the 38 card shapes this turn could possibly
need, so it is the moment to spend context on them, and it saves the activated
turn the `describe_card` round-trip it would otherwise always pay (see
`cards.md` § The vocabulary is two levels). The block stays phrased as a
*preference* either way: an author naming three cards must not be able to force a
`comparison_table` onto an answer that has nothing to compare. Unknown names
are a parse error for a builtin
(authored in this repo, reviewed) and are logged-and-dropped for an org row
(tenant data over the wire, where one stale name must not delete the skill).

### Origins

ADR-0206 makes every skill a folder in the database. This document states what
is true once the BFF half has landed: platform skills are folders in
`platform_skill_files`, `delivery` admits `always`, and a published row
replaces a builtin file of its name. The builtin files below still ship until
the seed migration moves them into rows and deletes them; the agent half
(fetching files, `/skills/<name>/…`, the execute mount) comes with it.

- **Platform row** (`origin="platform"`, `id` set): a `platform_skills` row and
  its folder of files, written in **Platform → Skills** or through the agent
  door. `SKILL.md` is the source of truth; the row's `name`, `description`,
  `metadata` and `body` are derived from it on every write.
- **Builtin** (`origin="platform"`, `id: null`): SKILL.md files shipped under
  `packages/agent/src/agent/skills/builtin/<collection>/<name>/SKILL.md`, discovered
  deterministically by `discover_builtin_skills()`. The BFF sees the same
  files through the generated `@/lib/skills/platform-skills` module
  (`apps/workspace/scripts/sync-platform-skills.mjs`), so both tiers read one
  source of truth.
- **Org** (`origin="org"` / `"platform-clone"`): rows in the `skills` table,
  authored in the organization. The backend reads them through the BFF internal
  endpoint `GET /api/internal/skills/resolve`. An org row whose name matches a
  builtin **shadows** it — the tenant's version wins, mirroring BYOK's "explicit
  org value beats deployment default" ordering (ADR-0022).
  `platform-clone` is a legacy origin: it recorded a skill CLONED from a builtin
  (see below), a flow the product no longer has. Existing rows keep the value
  and behave as ordinary org rows; nothing writes it any more.

### Three sources, three audiences

| source | who writes it | who sees it |
|---|---|---|
| `packages/agent/src/agent/skills/builtin/**` (files) | this repository | **nobody.** Pipeline machinery: never listed, never switchable, always resolved. Replaced by a published row of its name (ADR-0206). |
| `platform_skills` rows, `delivery: 'always'` | the platform owner, in **Platform → Skills** (never through the agent door) | every agent of every office: listed in the agent's catalog and read on demand, never switchable, never on the Skills tab. It wins over an office, person or project row of its name. |
| `platform_skills` rows, `delivery: 'offer'` | the platform owner, in **Platform → Skills** | every organization, as an OFFER it may switch on. |
| `skills` (rows) | a person, an office or a project | that holder. |

The middle row is the fleet-wide channel: write a skill once in the platform
dashboard, publish it, and it reaches every organization — as something it may
take or leave. The body lives in that one row, so an edit reaches every org
running the skill immediately, with nothing to re-take.

There used to be a fourth audience in the same table, `delivery: 'standard'`:
published rows that every organization ran, unlisted, unswitchable and FORCED
onto each run. Migration 0088 retired the tier and narrowed the CHECK to one
legal value; the history and the reasoning are below.

Both of the table's defaults are closed, and they close different doors:
`published` defaults to false so a draft is invisible, and `delivery` is `offer`
so a published skill is one an organization may take or leave. Nothing a
platform owner can write imposes a skill on a turn.

That is what replaced **clone**. The Skills tab used to list every builtin
as equal cards with a "Clone" button, which copied the whole instruction into
the org as a `platform-clone` row — leaving the tenant maintaining an
instruction nobody there wrote and missing every improvement shipped afterwards.
(The button also never seeded the editor, so what it actually opened was a blank
form.) A switch replaces it: one living copy, ours, and switching off returns
the org to where it started.

An org's decision lives in `curated_skill_activations` (one row per
organization × skill it has decided about). No row means the default: a
chat-usable FILE offer starts ON, a dashboard offer or a deep-research-only
file starts OFF. It is NOT a `skills` row, precisely because a `skills` row
carries a body and a body is a copy that drifts.

### The `standard` tier, and why it is gone

`delivery: standard` claimed to be fleet standard equipment — "resolved for
every organization, never listed, not switchable" — and resolving it only put
the skill's one-line **description** in the L1 catalogue. The answer at the time
was to FORCE it: name it in an "Active skills" block and tell the model to open
it. That bought less than it looked like. Forcing puts a NAME in the prompt and
nothing else, because the body travelled through exactly one path (the
`use_skill` closure of the time), so a model that skipped the call read not one word of the instruction
while a model that made it paid a tool call and thousands of tokens for a
standing rule that could have been three sentences of prompt.

The first standard skills were `piloti-voice` (seeded by
`0053_piloti_voice_standard_skill.sql`) and `piloti-cards`, and both were
**retired** into prompt text (`0071_retire_piloti_house_skills.sql`) long before
the mechanism was: their craft moved into the agent's system prompt and the deep
writer's prompt, because the house voice was absent from exactly the answers
that skipped the call, while every turn that did call paid two reserved tool
iterations and ~7,800 tokens of body. ADR-0060 applied that reasoning to the
mechanism itself. Both ways of forcing a skill are gone — the tier, and the
composer's `skills` array on the WS envelope — and so are the reserved
iterations, the `Skill.standard` field and the `forced` / `forced_names` event
fields.

What replaced them is where those two skills had already gone: **standing
instructions are prompt text**, in two places, neither of them this table.
The platform's own rules are the platform prompt, whose static half is
committed in this repo and served to the fleet through Langfuse with git as the
source of truth, so changing a house rule is a prompt edit rather than a
published row. An organization's standing preferences are its
bounded instruction block (`organization_instructions`, migration 0087, 1500
characters, sent per turn as `X-Grid-Org-Instructions`). Both cost no tool call
and cannot be half-applied.

Migration 0088 is what makes it a fact rather than a convention:

| what the tier had | what happened to it |
|---|---|
| `delivery IN ('offer','standard')` | `platform_skills_delivery_check` now admits `offer` alone; existing standard rows were UPDATEd to `offer`, not deleted |
| `idx_platform_skills_standard` (partial index on the resolver's hot path) | dropped — nothing asks that question any more |
| `assertNameNotStandardised` at the org write boundary | deleted. A standard row outranked an org row of the same name, so authoring one was a green save with no effect; every platform skill is an offer now and an org row **shadows** it, ADR-0022's "explicit org value beats deployment default" |
| the `standard` flag on `ResolvedSkill` | deleted from the wire. `resolver.py` ignores the key if an older BFF sends it |
| `resolveSkillSnapshot`'s standard-first lookup | deleted; the ordinary rule applies again — the org's own row wins, then the platform's |
| `listPublishedStandardRows` (deliberately uncapped, because a truncated read would have stopped fleet policy silently) | deleted with its query. `listPublishedOfferRows` keeps the 200-row catalogue rail |

The consequence is deliberate and worth stating plainly: a row that was
standard **stops running** for everyone. It is listed on each organization's
Skills tab and starts OFF until that organization switches it on. Anything in it
that must keep applying to every turn belongs in the platform prompt.

**A published row replaces a shipped FILE of the same name (ADR-0206).** It used
to be the other way round: the file was product code and won. Now the database
is the source a skill is managed in, so `livePlatformSkills()` drops every
builtin file whose name a published row holds, in the listing, the resolve
payload, `resolveSkillSnapshot` and the machinery check alike. A draft replaces
nothing. The write boundary checks a new name only against other rows and their
legacy names.

**`always` is not the `standard` tier.** A `delivery: 'always'` skill is served to
every agent of every office and cannot be switched off, but like any skill it is
a line in the catalog the model reads on demand; nothing forces it into the
prompt. ADR-0060's reasoning stands.

**And what every skill inherits: `grid-agents` still applies.** That gate
answers "which agent CAN run this", which is a different question from "who
decides that it runs". A skill written for deep research is not offered to a
chat turn that cannot execute it.

**Activation transparency is unchanged, and now says one thing.** The
disclosure under an answer reports what shaped it, and a product built on
traceable sourcing must not have a class of instruction it declines to admit
ran. With forcing gone there is one way a skill runs — the model read its line
in the catalog and read its `SKILL.md`, or (ADR-0063) was given its body
pinned in the prompt and named it in the envelope's `skills_applied` — so the panel names
exactly the bodies that reached the model and that it says it followed.

**Fail-open drops offers and keeps machinery** — see Resolution below. Offers
reach a run through the BFF payload, and the backend's fail-open baseline is the
filesystem, so a BFF outage suspends the org's chosen skills for the duration
rather than taking chat down. The 60s resolver cache also means a newly
published offer reaches a given org's runs within a cache TTL, not instantly.

### Machinery vs. offers (`grid-catalog`)

ADR-0206 replaces this split: machinery becomes `delivery: 'always'` rows and the
builtin files go once the seed migration has moved them. Until then both hold,
and an `always` row counts as machinery everywhere below (`resolveSelectableSkills`
leaves it out of the picker, search and read-by-name; `setCuratedSkillEnabled`
404s it).

A builtin FILE has one of two audiences, declared by `grid-catalog` in its
frontmatter metadata:

| value | meaning |
|---|---|
| *(absent — the default)* | **Machinery.** The pipeline's own instructions. Never listed on the Skills tab, never switchable, always resolved. |
| `curated` | **An offer.** Listed on the Skills tab with a switch. A chat-usable FILE starts ON; a dashboard offer or a deep-research-only file starts OFF. |

Machinery is the default deliberately: a new builtin that says nothing about
itself stays invisible, and exposing one to every tenant has to be a sentence
somebody wrote. The door exists so a builtin can become org-facing without
first becoming a database row; day to day, curation happens in `platform_skills`.
The one method for checking against building rules, `requirement-check`, stays
machinery so an ordinary question still auto-loads it. Job processes
(`submission-check`, `existing-building`, `inspection-report-writer`) declare
`catalog: curated`: they are offers on the Skills page. A chat-usable FILE offer starts ON; a dashboard offer starts
OFF. The org can still switch a file offer off. Deep research's skill
filesystem hides curated directories, so an offer the org did not take up is
not readable via `read_file` either.

## Renamed builtins and their old names

Eight builtins were renamed to English (migration `0169`): `einreichcheck` →
`submission-check`, `brandschutz` → `fire-safety`, `bestand` → `existing-building`,
`nutzungssicherheit` → `safety-in-use`, `gebaeudeklasse` → `building-class`,
`waermeschutz` → `thermal-protection`, `bebauung` → `plot-development`,
`pruefbericht-writer` → `inspection-report-writer`. A skill's name is what people
type after a slash, what a stored schedule's prompt says and what the activation
rows refer to, so the old names keep resolving for one release: `LEGACY_SKILL_NAMES`
(`skills/legacy_names.py`, mirrored in `bff/skills/legacy-names.ts` and pinned against
each other by `legacy-names.spec.ts`) is the one table. The pinned skill, the skills a
reply reports as followed, the slash chip and menu, a job's skill snapshot and the
organization's switch all pass a name through `canonical_skill_name` /
`canonicalSkillName`; nothing writes an old name again.

Six of those were topics, not processes, and were retired into `requirement-check`
(ADR-0203): `fire-safety`, `building-class`, `thermal-protection`,
`safety-in-use`, `hygiene` and `plot-development`. Their names, and the German
names before them, resolve to `requirement-check` through the same table. An
alias goes when no stored row names it any more (`task_definitions.plan`,
`curated_skill_activations.skill_name`, `skills.name`); the ADR has the count.

The split is enforced on both tiers, and both must agree:

- BFF — `isCuratedPlatformSkill` (`lib/skills/types.ts`) and
  `livePlatformSkills()` (`lib/skills/service.ts`), which reads the published
  rows once and answers three lists: offers (`grid-catalog: curated` files and
  `offer` rows), machinery (the other files) and `always` rows, dropping every
  file whose name a published row holds. `curatedOffers()` is the thin wrapper
  over the offers. `listSkills` lists org rows plus offers — never machinery or
  an `always` row, and marks an office, person or project row named like an
  `always` skill `shadowedBy: 'platform'`;
  `resolveSkillsForAgent` and `resolveSkillSnapshot` gate offers on the
  activation; `setCuratedSkillEnabled` 404s anything that is not an offer, so
  the machinery cannot be switched off by hand-crafting a request.
- Backend — `_is_curated`, `is_machinery` and `SkillResolver.always_on`
  (`packages/agent/src/agent/skills/resolver.py`). Machinery is a non-curated builtin FILE
  or a served row with `delivery: always` (ADR-0206). `resolve()` starts from `always_on`
  rather than every builtin, because the BFF payload can only ADD to that
  baseline: a curated skill left in it would be on for every tenant regardless
  of what any of them decided. An activated one arrives through the org payload
  like any other row — which is also how a `platform_skills` row reaches a run,
  since the backend has no copy of those at all. Fail-open therefore drops offers and keeps machinery,
  which is the right way round — offers are additive, machinery is how deep
  research works.

Anything unrecognised in `grid-catalog` reads as machinery on both sides: a typo
must not expose an internal instruction to every tenant as something switchable.

## Resolution

The BFF answers the set in `resolveAll` (`bff/skills/service.ts`), in this
order, later entries winning by name: the offers the organization took and the
builtin machinery; the office's, the person's and the project's rows, narrowest
last; then the published `always` rows, each removing every row of its name and
its legacy names first. Each platform row carries its `id`, `delivery`,
`revision` and the manifest of its files; an organization row its `id`; a
builtin file `id: null`, `delivery: null`, `revision: ''`, `files: []`.

`SkillResolver(agent)` in `packages/agent/src/agent/skills/resolver.py` produces the
effective skill set for one run:

1. Builtin set is discovered once per resolver instance (never per turn); its
   non-curated files are the starting machinery.
2. Served rows are fetched from `GET /api/internal/skills/resolve` fail-open, with or
   without an organization (ADR-0206). Without one the route answers the published
   `always` platform skills, so an org-less run gets them too. Each row carries its
   `SKILL.md` body inline plus `id`, `delivery`, `revision` and a manifest
   `files: [{path, size, sha256, is_text}]`; only a platform row (`origin: platform`)
   keeps `delivery` and `files` (`Skill.files`, `SkillFile`), an office, person or
   project row never does. A row replaces a builtin of its name, so an `always` row
   overrides the file it was seeded from.
   - Cached in the shared Dragonfly/Redis cache
     (`agent.common.cache`, ADR-0020) keyed
     `skills:{organization_id}:{project_id}:{user_id}:{agent}` (`_` for an absent
     part; ADR-0203: the turn's project and person, from the signed request context)
     for `SKILLS_CACHE_TTL_SECONDS` (default 60s).
   - **Last known good.** Every successful fetch also stores its `always` platform
     rows, never an office row, under `skills:always:{agent}` for 24 h. Any failure (no
     `INTERNAL_API_TOKEN`, timeout, non-2xx, malformed payload) degrades to the
     builtin machinery plus that copy — skills are an additive capability and must
     never take chat down, and an `always` skill should outlive a BFF outage.
3. Per-agent filtering (below).
4. The runtime config's `skills_enabled` / `skill_allowlist` (see Config).

`resolve_served_skills(agent, org)` answers what was served minus machinery, by the
same rule: no non-curated builtin name, no `always` row.

### Agent targeting

ONE gate, `grid-agents`, read from reserved frontmatter metadata and applied
identically on both tiers:

| Tier | Function | File |
|------|----------|------|
| Backend | `_skill_applies_to_agent` (delegating to `_agent_allows`) | `packages/agent/src/agent/skills/resolver.py:89` |
| BFF | `skillTargetsAgent` — **module-private**, called by `resolveSkillsForAgent` | `apps/workspace/bff/skills/service.ts:320` |

They are a deliberate contract pair, kept close in shape as well as behaviour,
and `service.spec.ts` pins the TypeScript against the same cases the Python
tests use. The rule:

- `grid-agents` is a comma-separated allowlist of agent identifiers; **absent
  means every agent**.
- A name matching no known agent is **ignored** rather than obeyed. If *every*
  listed name is unknown the allowlist is treated as absent, so one typo cannot
  silently delete a skill from every agent at once. The backend logs the
  unknown names; the skill editor carries them through a save rather than
  rewriting somebody's metadata on their behalf
  (`features/skills/lib/agent-scope.ts`).

**Nothing else narrows a skill, and no other key may.** This is a reversal:
`grid-execution` briefly gated availability too. It answered a different
question — what a *scheduled* run produces — and reading an output format as an
availability rule meant that declaring `deep-research` silently deleted the
skill from the chat agent, with no error and no log a user could see. The key
no longer exists on the skill at all; the output kind is now the job's `output`,
chosen by the user, and it decides only **which agent runs the job**
(`routes/skills.py::_OUTPUT_AGENT_TYPES`, mirrored by `AGENT_FOR_OUTPUT` in
`apps/workspace/bff/jobs/types.ts`). The skill picker in the job builder then
offers exactly the skills this one gate resolves for that agent — which is the
payoff of consolidating availability onto a single key.

The agent vocabulary is the `AGENT_REGISTRY` identifiers
(`apps/agent-host/src/agent_host/registry.py`): **`researcher`** and
**`deep_researcher`**. There is one spelling; the older `deep_research_agent`
name is gone from the skills path entirely, because two vocabularies for one
agent meant a `grid-agents` value that was correct in one file and inert in
the other.

`researcher` was called `shallow_researcher` until the chat agent was renamed.
It stayed `researcher` when that agent's package was renamed again, to
`core/`: this string is a wire name, stored in
`platform_skills.grid_agents` and hand-written into skill frontmatter, so
moving it costs another migration and another alias pair.
Because the name is author-written and was seeded by ten migrations, both
resolvers read the old spelling as the new one (`AGENT_ALIASES` in
`packages/agent/src/agent/skills/resolver.py`, `SKILL_AGENT_ALIASES` in
`apps/workspace/bff/skills/types.ts`, and the mirror in
`features/skills/lib/agent-scope.ts`), and
`apps/workspace/migrations/0081_grid_agents_researcher_rename.sql` moved the stored
rows. The alias is not decoration: an unknown name is IGNORED, and an allowlist
of only ignored names reads as absent — so dropping it would silently offer
every chat-scoped skill to deep research as well.

Every builtin declares `grid-agents`, and the value splits the corpus in two.

The six in `research/` and `synthesis/` declare `deep_researcher` **and nothing
else**. They are DeepAgents subagent skills: their instructions call `execute`,
read and write `/shared/` and return `ResearchNotes`, none of which exists in a
chat turn. That one key is what keeps the agent from being
offered a procedure it cannot carry out.

The nine in `bim/` and `oib/` are chat skills: `ifc-spatial-reasoning` and the
eight `oib/` domain skills name both agents, because the questions they are
about get asked in chat. A builtin FILE does not reach deep research through
`grid-agents` at all: `resolve_served_skills` keeps only BFF-served rows
(`origin == "org"`), and the builtins reach deep subagents through the
collection assignment in `deep_research_skills` instead, which today names
`research` and `synthesis` and nothing else. So `deep_researcher` on these nine
claims a channel that does not exist. It is harmless, and a skill added now
should not copy it without checking.

There is no `presentation/` collection any more. Its one skill, `diagrams`,
was retired because every rule it held was already in the static prompt
(`chat_static_deep.md` `<formatting>`), and loading it cost a full round. What a
diagram is drawn as, and why, is in
[`docs/design/answer-visuals.md`](../design/answer-visuals.md).

Since `grid-agents` is the ONLY thing doing the targeting,
`platform-skills.spec.ts` asserts every builtin still declares it. The BFF forwards platform metadata
**verbatim** on the resolve endpoint (an empty `metadata: {}` would merge over
the backend's own filesystem copy and erase this targeting), and the agent
filter applies to platform rows as well as org rows.

## Selection & progressive disclosure

Skill selection is **model-chosen, and only model-chosen**. Nothing can force a
skill onto a turn: not the request, not the deployment, not a job.

- Chat turns: `packages/agent/src/agent/turn/payload.py` parses `data_sources` out of the
  turn input and nothing else. The `skills` array it used to read is gone
  (`force_skills` with it), so a client that still sends one is ignored. The
  `/name` composer invocation below writes a MENTION into the message text
  instead — the model reads the mention and decides, exactly as it decides
  whether to search.
- Remote submissions: `/v1/internal/skills/submit` still takes a `skills` name
  list, for the log. The attached skill's BODY is already inside the composed
  `input` the BFF sends, so the run has the instruction without a tool call and
  the worker's agent state carries no force list. Agent selection follows the
  JOB's `output`, never anything read off the skill. Deep-research runs get
  their skills the deepagents-native way (see Config).
- Standing instructions are not skills. What must hold on every answer is
  prompt text: the platform prompt, and the office's own bounded block
  (`X-Grid-Org-Instructions` → `## Office instructions`, rendered in the
  turn context, never a source and never above the rules it may not
  override).

Progressive disclosure is Deep Agents' `SkillsMiddleware` in both agents
([ADR-0135](../adr/0135-skills-run-on-deep-agents-skills-middleware.md)), with
one measured shortcut (ADR-0063 as amended, ADR-0064).

**One backend.** `SkillRuntime` (`packages/agent/src/agent/skills/runtime.py`) is built
per run from the skills already resolved for this tenant and agent (see
Resolution), on one `SkillsBackend` (`packages/agent/src/agent/skills/backend.py`):
an in-memory, read-only filesystem mounted at `/skills/` behind a
`CompositeBackend`, one source for every skill (ADR-0206). Every write verb refuses.

| Path | What it serves |
|---|---|
| `/skills/<name>/SKILL.md` | the validated model rendered back (frontmatter, then body); the catalog lists this path |
| `/skills/<name>/<path>` | any other file of the skill's folder, fetched on first read |
| `/skills/office/<name>/…` | the old layout, an alias for one release (`skills/legacy_paths.py`, `drop after release 2026-W51`): checkpointed conversations still name it |

- **The folder.** `ls` and `glob` under `/skills/<name>/` list the manifest, without
  fetching: a platform row's `files`, a builtin's folder on disk (`examples/*.mjs` and the
  rest), an office row's `SKILL.md` alone. A platform row's files come from
  `GET /api/internal/skills/files?skill_id=&revision=` (`skills/files.py`), cached under
  `skillfiles:{skill_id}:{revision}` for 24 h; the revision is a hash of the folder, so the
  key never goes stale. A fetch that fails (409 when the skill changed after the turn
  began, 404, unreachable) answers the read with an error naming why and the turn goes
  on. A binary file reads as one line: its path, its size, and that execute has it at
  `/workspace/skills/<name>/<path>`.
- **The mount in execute.** A run receives the folders of the platform skills this turn
  read or pinned, at `/workspace/skills/<name>/`, and drops whatever it writes there
  ([`agent-code-execution.md`](../design/agent-code-execution.md#one-run)). The turn's
  runtime reaches the tool through a `ContextVar` (`skills.runtime.bound_skills`), set by
  `ToolGuardMiddleware.awrap_tool_call` around every tool call.

- **L1 — the catalog.** One entry per skill (name, description, the path to
  read), rendered by the middleware with our template (`SKILLS_PROMPT`, English,
  under `## Skills`) instead of the stock text, which tells the model about
  "Deepagents" sources and helper scripts it has none of. The deep researcher's
  subagents host the middleware (a `SkillsMiddleware` in a subagent spec's
  `middleware` takes the skills slot by name). The agent's loop is its own
  LangGraph graph, not `create_agent`, so it cannot host `AgentMiddleware`, and
  its system prompt must stay byte-identical across turns
  (`test_turn_note_deep.py`); `SkillRuntime.catalog_block` therefore runs
  the middleware's own `before_agent` (load from the backend) and
  `modify_request` (render) and puts the section in the turn context
  (`system.j2` `skills_block`). The one source is labelled `Office`, so the
  section reads ``**Office Skills**: `/skills/` ``. Nothing a
  person sets takes a row out: `grid-auto-invoke: false` still parses and
  decides nothing.
- **L2 — the body.** The model reads `SKILL.md` with `read_file`. In deep
  research that is the subagent's stock filesystem tool, gated by
  `factory.skill_filesystem_permissions` (read only the agent's own sources,
  never write). The agent gets the same verb from `tools/documents/tools.py`: the
  skills backend is a `/skills/` route beside the working directory, so one
  `read_file` reads drafts and skills, and a turn without a conversation gets
  `read_file` for its skills alone. A path that is not a skill gets a
  prescriptive error naming the paths to read instead (every offered path up
  to twelve, else the three closest by name), so a hallucinated name costs no
  round. The `grid-cards` block rides on that read.
- **Pinned — the shortcut.** The turn-start decision (ADR-0064) asks a `skill`
  choice over every resolved skill with `none`, verified by one "fits" noul per
  skill, and the ONE chosen body is pinned (`SkillRuntime.pin`): it rides this
  turn's prompt in full under `### Given in full for this question`, in the
  middleware's own pinned shape `<skill name="…" path="…">`, with its preferred
  card shapes beyond the eight the envelope teaches. Deep Agents' own
  `pinned_skills` (0.7.23) appends the body as a `HumanMessage`; the agent cannot
  use it, because a `HumanMessage` is where its turn begins
  (`answer_pipeline.this_turn`). The model names a pinned skill it followed in
  the envelope's `skills_applied`; the runtime accepts a name only when that
  body was pinned. The size budget that used to inline every short body
  (`skills_inline_max_body_chars` / `skills_inline_budget_chars`, both 0 in the
  shipped config) is gone. Deep research pins nothing.
- **Skill tools** (Deep Agents 0.7.22, `metadata.include_tools`) are not used:
  no skill needs a tool the agent does not already have.

**Every scaffolding string is English**, and that is a decision rather than an
oversight. The agent answers in the user's language, decided per turn from the
question — not baked into the machinery — so a prompt that mixes German block
headings into English instructions is neither localised nor language-agnostic.
It is also a country coupling of exactly the kind `country-extensibility.md`
exists to remove. Country- or language-specific wording belongs in
`CountryProfile` or in an authored skill body, never in string constants in
`runtime.py`.

`SkillRuntime` is **per run** (ADR-0018 — never cached on a shared agent
instance): it owns the activation list, so `skills_activated` on the terminal
frame records exactly which bodies reached the model this run, from the reads
of every subagent in deep research. The deep researcher's `CompositeBackend` is
built per run for the same reason; only the job's default backend (state or
sandbox) is cached on the agent.

## Invoking a skill in chat (`/name`)

Typing `/` as the first non-whitespace character of a composer message opens a
picker of the skills this member may invoke; picking one inserts a `/name`
mention into the message TEXT, and that text is what is sent. Nothing rides
beside it on the wire: the model reads the mention in the question, sees the
skill's line in its catalog, and reads its `SKILL.md` if it agrees the skill
applies.

- **Endpoint:** `GET /api/skills/invocable` → `listInvocableSkills`, filtered
  to enabled *offers* and org-authored skills a chat turn can actually run
  (`researcher`). Pipeline machinery is not in
  this list: it is resolved for every run anyway, and putting it in a `/` menu
  would hand somebody a name they cannot look up, edit or switch off. Deep-research
  skills stay out for the same reason they stay out of chat. Any org member
  may list: invoking a skill is *using* the product, not administering it
  (authoring stays `org:skills:manage`).
- **Level 1 only.** The picker shows name and description and nothing else.
  For the skills that *are* in the menu, that is exactly the metadata the
  agent is given at the start of a turn, so a description that fails to say
  when a skill applies is visibly unhelpful to both. Bodies are never fetched
  to draw it; they enter the conversation only when the agent reads the
  skill's `SKILL.md`.
- **Why only at the start of a message.** The trigger is deliberately narrower
  than `@`: slashes are ordinary punctuation in this domain (`12/05`,
  `OIB-RL 2/3`, `und/oder`, `m/s`, `/etc/hosts`), and a menu firing on those
  would interrupt someone writing a normal sentence about a Richtlinie. An
  invocation applies to the whole turn, so the front of the message costs
  nothing and removes the entire class of false positives.
- **The text IS the invocation.** Nothing structured leaves with the message,
  and the named skill is derived from the composer text on every render, so
  deleting the token removes the reference with no bookkeeping and nothing can
  drift from what the user sees. Mentions cannot do this (two people may share
  a display name); a skill name is unique and exact, which is what lets the
  text be the complete record. A leading slash that names no real skill is
  ordinary text: no chip, and nothing offering to remove a token that is part
  of the sentence.
- **Degradation.** With the feature off, or if the request fails, `/` is an
  ordinary character again. A successful empty answer still opens the panel —
  that panel is where the product explains what a skill is.

Files: `apps/workspace/ui/features/skills/lib/slash-command.ts` (pure text
logic), `hooks/use-slash-command.ts` (composer behaviour),
`components/SlashCommandPicker.tsx` (the menu, deliberately the same keyboard
contract and panel as `MentionPicker`) and `components/InvokedSkillChip.tsx`
(the composer chip naming the attached skill and its description).

## Activation transparency (`skills_activated`)

The runtime records which skills were actually **loaded** — the ones any of
whose files the model read (`SkillsBackend.read`, not the catalog's own
download; a script or reference counts as much as `SKILL.md`), plus a pinned
body the envelope named, in order, deduped — and the
agent lifts that list onto the terminal `system_response_message` as
`skills_activated`. It is also Langfuse trace metadata (`skills_activated`, with
`skills_offered` and `skills_pinned` for the turn,
[`langfuse.md`](../observability/langfuse.md)); the reconnect path
persists it into assistant-message metadata
(`docs/api/websocket-protocol.md`).

The UI renders it as a quiet disclosure under the answer
(`features/skills/components/SkillsUsedDisclosure.tsx`): nothing at all when
no skill was activated, one muted line when some were, opening to name them
and state the mechanism — every skill contributes its name and description to
the catalogue on every turn, and only the activated ones had their full
instructions loaded. That is the progressive-disclosure model shown at the
moment it becomes concrete, rather than explained in documentation nobody
reads. It is also the distinction worth surfacing: "this skill was available"
is not news, "this skill's instructions shaped this answer" is.

Descriptions are fetched only when the panel is opened. Paying for an
org-scoped read on every rendered answer to fill a panel almost nobody opens
would be precisely the eager loading the skills model exists to avoid. A row
whose skill has since been deleted keeps its name rather than vanishing — the
name is still a true record of what ran.

## Config

`configs/config_oib_openrouter.yml`, `shallow_research_agent` (the
workflow YAML, the runtime's own word for an agent config):

```yaml
skills_enabled: true        # default true; false offers no catalog and no skill read
skill_allowlist: []         # empty = every resolved skill is offered
```

Both are fields on `ResearchAgentConfig`. The catalog and the skill read are
there on **every** turn, greetings included: there is no classifier and no
`requires_sources` gate in front of the answering agent any more (ADR-0052), so
whether a turn reads a skill is the model's call. The allowlist filters the
resolved set; an unknown name in it is simply ignored (fail-open, so a typo
never errors a turn). The WorkOS `skills` entitlement gates authoring and jobs
in the BFF; it does not gate the catalog, which carries the pipeline's own
machinery for every organization.

The deep-research side has no such keys. `deep_research_skills` (a
`DeepResearchSkillsConfig` function-ref) names the builtin collections each
subagent lists, and the office's skills are added to the writer's sources when
the BFF served any. Both reach the subagents through the one `SkillsMiddleware`
and backend described under Selection; there is no second channel.

## Data model (`app`, Drizzle)

**The trigger and the attempt live in two tables of their own (migration
0086): `task_definitions` (kind, plan, requester, `trigger` = manual | once |
schedule, and the schedule/due columns live per arm) and `task_runs` (one
attempt, including skipped/errored fires that never reached the agent).**
`apps/workspace/bff/db/schema/task-model.ts` declares them, and
[`docs/database/schema.md`](../database/schema.md) has their columns. A job is
a definition with `trigger = 'schedule'` or `'manual'`: its `name` is the
definition's `title`, its `output` the `kind`, its `prompt`, `dataSources` and
attached skill snapshot the `plan`, its creator the pinned requester.
`conversations.job_id` names the definition.

The tables before that, `jobs`, `job_runs` (0041 as `skill_schedules`/
`skill_runs`, renamed by `0043_jobs.sql`) and `tasks` (0075), are gone: 0086
copied every row into the two above under the same ids, and
`0226_drop_dead_scheduler_schema.sql` dropped them once nothing had read or
written them for 140 migrations.

`skills` lives in `apps/workspace/bff/db/schema/jobs.ts`, created by
`apps/workspace/migrations/0041_agent_skills.sql`;
`0044_conversation_job_provenance.sql`
adds the link from a conversation back to the job that produced it, and
`0046_curated_skill_activations.sql` adds `curated_skill_activations`,
`0047_platform_skills.sql` adds `platform_skills`,
`0050_platform_skill_delivery.sql` adds its `delivery` column and
`0053_piloti_voice_standard_skill.sql` seeds the first `delivery: standard` row
(a seed, not a source of truth: `ON CONFLICT DO NOTHING`, so re-running
migrations cannot revert what the platform owner has since written) and
`0071_retire_piloti_house_skills.sql` deletes the two house rows again — guarded
on the md5 of the body each chain last wrote, so an owner-edited row survives.
`0088_platform_skills_drop_standard_delivery.sql` ends that line: every
surviving standard row becomes an offer, the CHECK narrows to `offer` and the
partial index goes. Its counterpart `0087_organization_instructions.sql` adds
`organization_instructions`, the tenant-side home for what the tier was misused
for (ADR-0060). Each
tenant table joins the tenant boundary with a `secure_table()` line (ADR-0041).
`0086_task_definitions.sql` adds the collapsed pair and re-secures them the same
way.

`skills` — the skills a person, the office or a project holds (ADR-0203)
- `scope` text NOT NULL default `'organization'` (`organization` | `project` |
  `user`), `project_id` uuid (a composite FK to `projects (id,
  organization_id)`, CASCADE), `owner_user_id` text; CHECK
  `skills_scope_holder` holds that exactly the scope's holder is set
  (migration 0274)
- RLS: the organization's, plus a project row's project in the same
  organization, plus a personal row visible only to its owner or a system
  reader
- `id` uuid PK, `organization_id` text NOT NULL (denormalized WorkOS org id,
  never a FK — ADR-0007)
- `name` / `description` / `body` — the SKILL.md contract, validated at the
  routes by the same rules the backend applies
- `metadata` jsonb NOT NULL default `{}` — the reserved keys are `grid-agents`
  (the one availability gate) and `grid-cards`; scheduling and output delivery
  are **not** here, they belong to the job
- `origin` text NOT NULL default `'org'` (`org` | `platform-clone`),
  `cloned_from` text (the platform name a clone came from)
- `enabled` boolean NOT NULL default true, author columns, timestamps
- Indexes: a name is unique within its holder — `idx_skills_org_name` on
  `(organization_id, name)` for office rows, `idx_skills_project_name` on
  `(organization_id, project_id, name)`, `idx_skills_user_name` on
  `(organization_id, owner_user_id, name)` — plus `(organization_id)`
- Platform-authored skills are **not** rows here — they are files
  (`builtin/**`) or rows of `platform_skills` (see Origins).

`platform_skills` — the fleet-wide catalogue
- `id` uuid PK, `name` text with a UNIQUE index (`idx_platform_skills_name`):
  the name is the key an organization's activation decision refers to, so two
  curated skills sharing one would make that decision ambiguous
- `description` / `body` / `metadata` — derived from the skill's `SKILL.md` on
  every write (ADR-0206), so readers of the columns keep working
- `revision` text NOT NULL default `''` (0277) — SHA-256 hex over the folder's
  `path:sha256` lines, sorted by the path's UTF-8 bytes and joined with a
  newline. A write may name the revision it read (`409` on a mismatch); the
  agent caches a skill's files under it
- `published` boolean NOT NULL default **false** — a draft is invisible
  fleet-wide, which is what makes the dashboard usable as a writing surface
- `delivery` text NOT NULL default **`'offer'`** (migration 0050);
  `platform_skills_delivery_check` admits `offer` and, since 0277, `always`
  (0088 had narrowed it to `offer`). Orthogonal to `published`: unpublished is
  *invisible*, `offer` *requires consent*, `always` reaches every office

`platform_skill_files` — every file of a platform skill (0277)
- PK `(skill_id, path)`, `skill_id` FK to `platform_skills` ON DELETE CASCADE,
  `content` bytea, `size`, `sha256` (hex), `is_text` (valid UTF-8 without NUL)
- 0277 gave each existing row a `SKILL.md` spelled from its columns and set its
  `revision`; `scripts/rls-test-db.sh` holds the bytes and the revision
- Secured with `secure_platform_table`

`platform_skill_audit` — one row per write to a platform skill (0277)
- `skill_id` (no FK: a deleted skill keeps its history), `skill_name`, `action`
  (`create`, `update`, `files`, `import`, `publish`, `unpublish`, `delete`),
  `revision`, `delivery`, `published`, `actor`, `actor_email`, `created_at`.
  Written in the same transaction as the change. No organization owns a platform
  skill, so the WorkOS audit log, which is per organization, cannot hold it
- Secured with `secure_platform_table`

The folder validator, `bff/skills/folder.ts`, checks every write and import:
the Agent Skills frontmatter (`name` lowercase-hyphen, at most 64, equal to the
folder; `description` 1 to 1024; optional `license`, `compatibility` at most
500, `metadata` a string map, `allowed-tools`; any other key refused); only
`SKILL.md`, `LICENSE*`, `NOTICE*`, `scripts/`, `references/` and `assets/` at the
top; `references/` one level deep, each linked from `SKILL.md` by its path in
the folder or by the path the agent serves it at, under `/skills/<name>/`; NFC paths with no `.` or
`..` segment, absolute path, backslash, NUL, empty segment or case-only
duplicate; 256 KiB a file, 2 MiB and 64 files a skill; the `SKILL.md` body at
most 32,000 characters. A platform skill's text files and paths pass the country
check built from `ci/country_tokens.json` (`country-tokens.generated.ts`, matched
as `scripts/check_country_in_code.py` matches); an office, person or project
skill skips it but may hold text only, with no `scripts/` and no `.js`, `.mjs`,
`.cjs`, `.ts`, `.mts`, `.cts`, `.tsx` or `.jsx`. Every problem comes back at once
as a `422` with `details.problems: [{ path, message, tokens? }]`.
- No `organization_id`: one row reaches every tenant at once. Secured with
  `secure_platform_table` — every tenant reads it, only the platform role
  writes it, so the fleet catalogue is an enforced boundary rather than a
  convention

`organization_instructions` — one standing instruction block per tenant (0087)
- PK `organization_id` text, `instructions` text, `updated_by` /
  `updated_by_email`, `updated_at`
- `organization_instructions_length` CHECK at **1500 characters** (`char_length`,
  not `octet_length` — the editor counts characters down and an umlaut must not
  cost two), and `organization_instructions_not_blank`, because a row that says
  nothing would encode a header carrying nothing. Clearing the text DELETES the
  row, so "never written" and "written, then emptied" are one state
- Its own table rather than a key in `organizations.settings`, for three things
  the jsonb bag cannot hold: the bound in SQL, attribution for "who told the
  agent to do that", and its own cache entry on the WS-upgrade hot path
- Secured with `secure_table('organization_instructions',
  'organization_id = current_org()')` and listed in `rls-coverage.spec.ts`
- It is **not a skill** and does not appear in any catalog: see ADR-0060

`curated_skill_activations` — an org's decision about one curated skill
- PK `(organization_id, skill_name)`, `enabled` boolean NOT NULL default false
- No row = the default, and for an offer the default is OFF
- `skill_name` is plain text, not an FK: its referent may be a file. A row
  naming a skill that no longer ships is inert, and survives if it returns

What a job keeps on its definition:
- `kind` is the output, `chat` | `deep-research`. It picks the agent and
  decides whether the finished run becomes a conversation or a report. It was
  the user's choice on the job; **nothing asks any more**: the wizard's step
  „Was soll dabei herauskommen?" is gone and every job created since is
  `deep-research`, because a standing task whose result is not a deliverable is
  a standing task nobody reads. Rows written before that keep their value and
  keep firing as what they are
- `plan.dataSources` is `string[] | null`. User-selected entries are
  **additional** sources; `knowledge_layer` (project documents + OIB base
  corpus) is always included and prepended on save (`withAlwaysOnKnowledge`),
  and enforced again at fire time so older rows are covered. `null` still =
  all sources available to the agent
- `plan.skill` is the attached skill's snapshot, `{}` for none
  (`emptySkillSnapshot()`); a run copies it into `task_runs.skill_snapshot`
  (NOT NULL), so history keeps one shape to read

`conversations.job_id` uuid (migration 0044) — provenance, not ownership: the
job that produced this thread, or NULL when a person started it. See "Job
conversations" below.

## BFF API

All routes are feature-gated (`requireSkillsEnabled`). Authorization is
enforced in the service, not the route (ADR-0017); the routes are thin
adapters. Every query is additionally org-filtered.

Org toolbox (`apps/workspace/app/api/skills/…`):

- `GET  /api/skills[?projectId=]` — every skill in reach: the platform's
  **offers** (each carrying the org's on/off decision), the office's rows, the
  caller's own and, with `projectId` (`project:view`), the project's. Each row
  carries `scope`, `canEdit` and `shadowedBy` (the narrower holder whose skill
  of the same name wins); an offer shadowed by a row is left out. Never the
  machinery.
- `POST /api/skills` — write a skill for `scope` `user` (anyone, for
  themself), `organization` (`org:skills:manage`) or `project` with
  `projectId` (`project:skills:manage` there). Validates the
  name/description rules and the reserved `grid-cards` value against the
  model-facing card catalog. No name is reserved fleet-wide any more: an org row
  named after a platform offer shadows it, and the tenant's version is the one
  that runs. (`clonedFrom` is still accepted for compatibility but nothing sends
  it: the clone flow is gone.)
- `PATCH`/`DELETE /api/skills/{skillId}` — what the row's scope needs: its
  owner, `org:skills:manage` or `project:skills:manage`. Another person's
  personal row answers 404.
- `/api/skills/invocable`, `/api/skills/search` and `/api/skills/by-name/{name}`
  take the same optional `projectId`.
- `PATCH /api/skills/curated/{name}` — switch a platform **offer** on or
  off for this organization, body `{ enabled }` (`org:skills:manage`).
  Addressed by NAME, not by id: a curated skill's id belongs to the platform
  catalogue, and handing it to a tenant would invite a PATCH against the
  fleet's copy. The service 404s any name that is not a published offer, so
  the machinery cannot be switched off by hand-crafting a request.

Platform catalogue (`apps/workspace/app/api/platform/skills/…`) — platform
owners only (ADR-0016), no per-org feature flag; this is the layer *under*
every tenant's skill list:

- `GET  /api/platform/skills` — the whole catalogue, drafts included, each row
  carrying its `delivery`, `revision` and `fileCount`.
- `GET  /api/platform/skills/{skillId}` — one skill with every file, `text` for
  a text file and `base64` otherwise.
- `POST /api/platform/skills` — add one. Created as a DRAFT and as an OFFER
  unless `published` / `delivery` say otherwise; its `SKILL.md` is written from
  the fields. A builtin's name is allowed and the row replaces the file once
  published; another row's name or legacy name is a `409`.
- `PATCH /api/platform/skills/{skillId}` — edit, publish, withdraw, or change
  the delivery. An edit of name, description, body or metadata rewrites
  `SKILL.md` and keeps the other files. A published skill cannot be renamed;
  renaming a draft deletes the activation rows of its old name.
- `PUT  /api/platform/skills/{skillId}/files` — replace the whole folder in
  one transaction, with the `revision` it was read at.
- `POST /api/platform/skills/import` and `GET /api/platform/skills/{skillId}/export`
  — a standard skill folder as a zip, in and out. Import makes an unpublished
  offer, or with `replace: true` replaces the files of the row of that name.
- `DELETE /api/platform/skills/{skillId}` — withdraw from the fleet. A
  withdrawal leaves activation rows alone, so re-creating the skill under the
  same name restores the fleet as it was.

Every write lands a `platform_skill_audit` row with the actor and their email.
The agent door (`bff/agent-api/catalog/platform-skills.ts`, operations
`platform-skill-get`, `-files-put`, `-import`, `-export` beside the older four)
may not set `delivery: 'always'` nor change `scripts/` of a published skill:
the route passes `viaAgent` when an acting session made the call and the
service answers `403`. A person does both in the console.
- `GET  /api/skills/invocable` — the `/name` picker's list (name +
  description only, chat-executable, enabled). Any org member.

Organization settings (`apps/workspace/app/api/organization/instructions`) —
not a skill route, and here because it is where forcing went:

- `GET  /api/organization/instructions` — the org's standing instruction block.
  Any member may read it: it shapes every answer they get, so it is not a secret
  from them, and the read is keyed by `session.organizationId`.
- `PUT  /api/organization/instructions` — write it (`org:settings:manage`, the
  same gate as `/api/organization/settings`). An empty body clears the block,
  which deletes the row. The service caps at 1500 characters, the CHECK caps
  again, and `server.js` sends the result on every WS upgrade as
  `X-Grid-Org-Instructions` (base64url) beside the project context.
- `POST /api/skills/review` — ask the backend reviewer what is wrong with a
  draft. Deliberately looser validation than the create schema (the point is to
  review something not yet valid) and always 200 with `{ findings, error? }` —
  a review must never block a save.

Project tasks (`…/api/projects/[id]/tasks/…`, read = `project:view`,
mutate/run = `project:skills:manage` via `requireProjectAccess`). The routes,
their keyset pages and the run list (`…/runs?taskId=`) are in
[`bff-routes.md`](../api/bff-routes.md#tasks-and-task-runs-adr-0051-adr-0131).
`skillName` is resolved (org row first, builtin fallback; unknown → 404) and
snapshotted with its name as a pair; the request carries no `output`, because
every task the service creates files a report. Nothing about the attached skill
vetoes a schedule: whether something may run on a timer is a property of the
task. "Run now" shares the fire path, 409 when the task is disabled, and a
backend 429 comes back as a `skipped` run rather than an error.

Internal (shared-token, `internalApiRoute`, unreachable from outside the
compose network):

- `GET /api/internal/skills/resolve?organization_id=…&agent=…` — the backend
  resolver's source for org skills. Note the **snake_case** query contract and
  that `agent` is optional but must be non-empty when present. Each skill is
  `{ id, name, description, body, metadata, origin, scope, delivery, revision,
  files: [{ path, size, sha256, is_text }] }`. `organization_id` is optional:
  without it the route answers the builtin machinery and the published `always`
  rows, under the platform bypass.
- `GET /api/internal/skills/files?skill_id=…&revision=…` — the files of a
  published platform skill at that revision, `{ skill_id, revision, files:
  [{ path, base64 }] }`; another revision is a `409`, a draft or unknown id a
  `404`. Drafts are never served.

### The fire path

`fireJob(job, trigger, actor)` (`apps/workspace/bff/jobs/service.ts`) is the
single submission path for both manual and scheduled runs. Tenancy is derived
from the job row itself, and it never throws for a skip:

1. Build the run context in parallel — budget snapshot, effective model
   overrides (ADR-0014), the project's ordered collection scope, project
   context, Bundesland, **the project-memory digest** (ranked against the
   fire prompt, the way a chat turn's digest is ranked against its question)
   and **the organization's memory-reflection flag** — exactly what the
   interactive path attaches. The signed `X-Grid-Request-Context` envelope is
   built from those same values through the shared builder, so the job path's
   wire format cannot drift from the interactive one. The digest travels as
   the worker's FALLBACK: the worker fetches a live one first (a queued job
   may wait minutes) and keeps the fired one only when that fetch fails.
2. For an `output: 'chat'` job, create the conversation the run will land in
   (see below). Before submission, because the backend needs its id.
3. POST the backend `POST /v1/internal/skills/submit` with
   `input` = `buildFirePrompt({ prompt })`, `skills` = a legacy row's snapshot
   name **or an empty list** (log only — nothing is delivered from it),
   `output` — which selects the agent — and `conversation_id` when there is
   one.
4. Record a `task_runs` row: `submitted` (+ `job_id` + `conversation_id`),
   `skipped` (a 429 with `Retry-After` → detail) or `error`, and touch
   `last_run_at`. Context building sits inside the try, so a transient
   DB/WorkOS failure surfaces as an `error` run row rather than an unrecorded
   throw. A skip never throws: an occurrence is not retried before its next
   slot.

Admission therefore applies to scheduled runs automatically, and every run —
however triggered — is visible in history. Capacity
never skips an occurrence (ADR-0079): the job joins the research queue as `bulk`
priority, the run is recorded `queued`, and the worker's first flush moves it to
`running`; only an organization's waiting queue past
`MAX_QUEUED_JOBS_PER_ORG` still yields a `skipped` run.

### The worker's side, and the outcome

Inside the run the worker places the job's project, organization and user
identity into its request context, the way the WebSocket upgrade does for a
chat turn, so every project-scoped tool (`remember` included) resolves the
same project a chat turn would; before this a deep-research run's `remember`
answered "no project in scope" every time. The reflection pass at the end of
a deep run compares the report against the live memory digest, and resolves
the reflection model from the worker's own config — the BFF evaluates the
flag, the worker knows the model.

When the run ends — success, failure or cancellation — the worker reports
the outcome to `POST /api/internal/jobs/[jobId]/outcome` by the backend job
id. Whoever writes the terminal status reports it: the runner for its own
verdict, the cancel route for INTERRUPTED (the runner repeats it when its abort
lands, which the BFF absorbs), the ghost reaper and the queue's retry
exhaustion and poison quarantine for their FAILURE. The last four hold no run
context, so they read the tenant off the job's `job_access` row
(`notify_job_outcome_from_access`). A run that loses a status race reports
nothing unless the standing status is its own verdict. Until 2026-09 only the
runner reported, and only when it wrote the status itself, so a cancelled,
reaped or exhausted run stayed `running` in `task_runs` forever. The BFF turns that into a
`task_run.completed` or `task_run.failed` inbox item (`job.*` before migration 0177) for the task's creator, one row per
run, landing on the project's automation page. Best-effort by contract: the
run is already final in the job store, and a missed notification never
unmakes a good run.

### The fire prompt

`buildFirePrompt` is the job's prompt, trimmed. That is the whole function.

It used to append the attached skill's name, description and full body under a
`---` fence, introduced by the sentence *„Verwende dabei den folgenden Skill
**verbindlich** und vollständig."* — forcing, written out in German, in the one
place an author was least likely to look. A job could therefore impose a skill
on a turn, which the doctrine above says nothing may do, "not the request, not
the deployment, not a job". The code was disagreeing with its own doc.

A job that should run a playbook **names it in its prompt**. The wizard's
prompt field is the chat composer's surface — the same `/` menu, the same
picker, the same chip — so the name lands in the text and the model reads it
among the words and decides, exactly as it decides in a chat turn. One
mechanism, and the one that cannot lie about who chose.

Three things fell away with the fence. `features/jobs/lib/fire-prompt-preview.ts`,
the byte-identical client mirror, existed because what was submitted differed
from what was typed; now it does not, so the builder's "what the agent
receives" pane shows the trimmed prompt directly. `GET /api/skills/attachable`
and `listAttachableSkills` fed the picker and have no caller. And the 48000-char
`input` ceiling is no longer sized for a composed result — the BFF's 8000-char
`prompt` cap is the binding one.

`task_definitions.plan.skill` is **dormant, not dropped**: older rows hold
real snapshots, and a run still records what its definition was configured with. Nothing
writes a new one, and nothing delivers a body from one.

### Job conversations (`output: 'chat'`)

A chat-output job materialises into a REAL conversation: a thread the team
opens, reads and keeps typing into, not a rendering of a report. The BFF
creates it at fire time (`createRunConversation`), threads the id to the
worker, and the worker writes the turn at completion.

The conversation id is minted exactly as the interactive path mints one —
`s_` + a uuid with hyphens as underscores — because that id doubles as the
session's Qdrant collection name (`lib/retrieval-scope/collection-scope.ts`,
`lib/proxy/collection-authz.ts` both key off the `s_` prefix).

Three properties, each forced rather than chosen:

- **`created_by` is the JOB'S OWNER**, a real user id, never `'scheduler'` and
  never synthetic. Four mechanisms read `conversations.created_by` as a person:
  the sharing roster lists the creator as a participant, the last-owner
  invariant needs a real user to hold that role, `attributeLegacyAuthor` names
  them as the author of pre-collaboration messages, and `recordAuditEvent`
  requires an actor with a `userId: string`. It is also the identity the run
  already carries, so this adds no attribution — it stops the conversation from
  disagreeing with the run.
- **`visibility: 'project'`**, not the `'private'` column default. ADR-0032
  made `private` the default so sharing is a deliberate act; this IS that act,
  made at schedule time by someone with `project:skills:manage` on a project
  whose runs are already readable to anyone with `project:view`. A private
  thread would 404 every colleague following the run-history link.
- **`conversations.job_id`** (migration 0044) is the provenance stamp — the
  only thing on the row that says "nobody typed this". It exists so a list can
  render the job's name and a job glyph instead of the owner's face, and so
  these threads can be kept out of the owner's personal sessions list (a weekly
  job is 52 of them a year) while staying fully openable by URL and from run
  history. Answering either question from `task_runs` would mean a join on the
  hottest list read in the product, per row, for a fact that never changes
  after insert. The column and the fire path that writes it are in place; the
  list rendering and the sessions-list filter that consume it are not shipped
  yet.

Both foreign keys are `ON DELETE SET NULL`: deleting a job must not delete its
output (those threads were read, replied to and shared), and deleting a
conversation must not delete run history. Neither side owns the other.

**Every conversation write is best-effort and can never fail a run.** A failed
create is logged and swallowed; the run then submits with no `conversation_id`
and its `task_runs` row records none, which is exactly the shape of every run
that predates the feature. The conversation is deliberately NOT cleaned up when
submission subsequently fails — a submit error is not proof the backend never
received the run (a timeout is the common case), and deleting the thread a run
is about to write into would destroy the output to tidy up a row.

## Backend internal route (Python, agent_host)

`POST /v1/internal/skills/submit` (`agent_host.routes.skills`) — guarded by
`INTERNAL_API_TOKEN` (constant-time compare, dev-default-token refusal
outside dev — the `maintenance.py` pattern; NOT on the external-path
allowlist). It wraps `submit_agent_job`, so admission control, cost tracking
and `job_access` ownership apply exactly like the public submit route; the
`skills` name list is recorded in the log and the attached skill's body rides
inside the composed `input`, so nothing is forced on the worker. Error mapping matches the public route: 429 + `Retry-After`,
409 duplicate, 503 scheduler-not-configured, 403 bad/missing token. Full
payload and response in `docs/api/python-endpoints.md`.

**Agent selection is deterministic from the JOB's output kind**, never from
anything read off the skill: `_OUTPUT_AGENT_TYPES` maps `chat` →
`researcher` and `deep-research` → `deep_researcher`, and `agent_type`
is an explicit escape hatch for future output kinds.

**Two spellings on the wire, for one deploy window.** The field is `output`;
`execution` is the pre-rename alias and is read only when `output` is absent.
The BFF and this service deploy separately, and a hard rename would 422 every
scheduled run in the window between the two deploys — the window nobody is
watching. Both are Optional in the schema, which leaves "neither" structurally
legal, so a model validator rejects that case as the 422 it always was rather
than letting an absent key become a `KeyError` (a 500 on a payload the caller
got wrong). When both arrive and disagree, `output` wins and the disagreement
is logged. Delete `execution` and the `resolved_output` fallback once every BFF
sending `output` is deployed.

**Both internal-token header spellings are accepted**
(`routes/internal_auth.py::_TOKEN_HEADERS`: `x-grid-internal-token` first, then
`x-internal-token`, with every candidate compared even after one matches so the
comparison count does not depend on which spelling arrived). This is a bug fix,
and worth remembering: the guard used to read `x-internal-token` **only**,
while every caller in the repo — the BFF's skill submit and model-config fetch,
and the nine Python clients under `packages/agent/src/agent` — sends
`x-grid-internal-token`. So `/v1/internal/skills/submit` 403'd every real
request and scheduled runs never worked in a deployment. Nothing caught it
because the two sides are tested separately and each test pinned its own
spelling, and because the ASGI envelope middleware
(`context_envelope._INTERNAL_TOKEN_HEADER_NAMES`) already accepted both — so a
request got far enough to look healthy before the route guard refused it.

### Writing the run into its conversation

`agent_host/jobs/conversation_output.py` is the other half of the chat-output
path. When the finished run has a `conversation_id`, `write_job_turn` posts the
job's prompt as a `user` message and the report as an `agent_response`,
carrying the cards in metadata. A run with a run message writes its report
through the run report route instead, onto the block (ADR-0062).

- **Python never touches Postgres.** `app` is single-writer and the BFF
  owns it, so this goes over `POST /api/internal/conversations/{id}/messages`
  with the service token, exactly as the memory-reflection step already does
  from inside a worker.
- **Order is by timestamp, not by insertion.** The reader sorts by `createdAt`
  and breaks ties on a random uuid, so the question is stamped one second
  earlier than the answer; otherwise two rows written in the same millisecond
  would display in a coin-flip order.
- **Message ids are deterministic** (`uuid5` over
  `grid:job:{conversation}:{job}:{role}`) and the internal route upserts with
  `onConflictDoNothing`, so a retried write is a no-op rather than a second copy
  of the answer.
- **Failure and cancellation write a short German notice** (`FAILURE_NOTICE` /
  `INTERRUPTED_NOTICE`, from the runner's `except` paths). The conversation is
  created when the job FIRES, before the outcome is known, so without this a
  failed run leaves a thread someone opens to find completely empty — which
  reads as a broken product rather than as a failed run. The interactive path
  never needs it: there is always a human on a socket watching it happen. The
  text is deliberately factual and short, and points at the run history for the
  real status, rather than maintaining a second error taxonomy that drifts from
  the first.
- **Nothing here may fail a run.** Every call is wrapped and logged; the report
  is already stored on the job, and the thread is a convenience layered on top
  of it.

### The task row (ADR-0051)

Every fire is one **task run** (`task_runs`, `lib/tasks/`): the durable
unit of delegated work. `fireJob` records it (`recordRun`) with the
requester pinned (the definition's requester, never the scheduler), the plan
frozen (prompt, skill snapshot, data sources) and the backend job id. Before
migration 0086 this was a `job_runs` row and a `tasks` row for the same fire. The
worker's outcome callback closes it (`succeeded` / `failed` / `interrupted`)
and, for a finished deep-research task, **queues the report's filing as the
requester** (`file_research_report` on the `bff-jobs` pool, ADR-0079; the run's
`filing_status` is `queued` until it has run):
`lib/auth/pinned-session.ts` resolves that person's membership, role and the
organization's flags into a session, and `fileResearchReport` runs there exactly
as it does for the interactive report GET, keyed on the same backend job id, so
the two paths collapse onto one document. A requester who left the
organization, lacks `project:documents:generate`, or whose organization has
agent-authored documents off is a `refused` filing recorded on the row — a
permission the person does not hold is not one the scheduler may borrow.

Review is a second axis on the row: `POST /api/projects/[id]/runs/[runId]/review`
with `{ decision: accepted | rejected, reason? }` (`project:edit`). A rejection's
reason is quoted into the next run of the same job as a `PREVIOUS_DECISIONS`
block on the fire prompt (`previousDecisionsBlock`), so what a person told
the agent "no" about reaches the run rather than a log line.
`GET /api/projects/[id]/tasks` lists a project's tasks, newest first.

## Scheduler worker (Hatchet, `apps/workspace/bff/scheduling/`)

There is no scheduler container any more (ADR-0150). Firing a definition and
the maintenance sweeps are Hatchet tasks the `bff-jobs` worker registers
(`schedulingTasks()`, `bff/scheduling/tasks.ts`), and they call the BFF's
functions in process instead of POSTing to its internal routes.

**Firing a definition.** The due time stays ours: `bff/jobs/schedule.ts`
computes the next occurrence in the definition's own time zone and stores it in
`next_run_at`. A recurring definition is not a Hatchet cron: a cron tick that
is missed is not caught up, where a scheduled run that comes due late still
fires, and the schedule would live twice (ADR-0150, note of 2026-11-11; a cron
can name a time zone with `CRON_TZ=`, so the zone is not the reason). Instead:

1. Each enabled definition with a `next_run_at` has exactly one Hatchet
   scheduled run of `fire-task-definition` at that time; its id is
   `task_definitions.scheduled_run_id` (migration 0192). Creating, editing,
   pausing, deleting or re-arming a definition replaces or deletes it
   (`syncScheduledRun`, `bff/scheduling/scheduled-runs.ts`). The input carries
   `definition_id`, `organization_id` and `due_at`, nothing an office wrote.
2. When it fires, `fireTaskDefinition` (`bff/scheduling/fire-definition.ts`)
   first takes the occurrence: in one transaction it locks the row if it is
   enabled and still due at exactly `due_at`, and moves `next_run_at` on
   (`nextDue`: a cron's next occurrence strictly after now, a one-shot NULL, an
   unparseable cron disables the row loudly). A second fire of the same
   occurrence finds `next_run_at` moved and records nothing, so a fire is
   idempotent per definition and due time.
3. It schedules the next run, then calls `fireScheduledJob`, which re-checks
   the project's status and the organization's `skills` WorkOS flag and records
   a `skipped` run when either says no, so the UI and the fire cannot disagree.
   Taking the occurrence before the work is what makes a run at-most-once: a
   crash in between misses one occurrence rather than spending somebody's
   budget twice. The task has no retries for the same reason.

`fire-task-definition` is fair across offices: concurrency `GROUP_ROUND_ROBIN`
on `input.organization_id`, at most 5 at once per organization.

**Missed fires and repair.** Misfires coalesce as before: the next due time is
computed from now, so a definition that was due during an outage fires once and
jumps to its next future slot, never backfilling. The `schedule-repair` sweep
(every 5 min, up to 500 definitions a run) gives every enabled definition more
than 3 minutes past its `next_run_at` a scheduled run due now, and every enabled
definition with no `scheduled_run_id` its run at `next_run_at`, however far
ahead (`repairSchedules`). That heals a Hatchet call that failed when the
definition was saved and a fire that timed out in Hatchet's queue while no
worker was up, and it gives the definitions that existed before the cutover
(migration 0192 has no backfill) their runs in the first repair or two, so they
fire on time rather than a repair late. The scan matches the partial index
`idx_task_definitions_due`.

**The sweeps.** Each is a Hatchet cron task (UTC unless the expression names a
zone with `CRON_TZ=`, minute granularity) with a
constant concurrency key, `maxRuns: 1` and `CANCEL_NEWEST`, so a run that comes
due while the previous one is still going is dropped and two never overlap. A
failure throws and is recorded on the Hatchet run with its error; the next cron
run tries again (the daily ones also retry a few times with backoff).

| Task | Cron (UTC) | What it calls |
|---|---|---|
| `runs-reconcile` | every minute | `reconcileStaleRuns` (`lib/runs/reconcile.ts`): closes the runs whose ending never reached the BFF, and settles the block of a closed run that still reads „läuft" |
| `reconcile-background-work` | every minute | `recoverStuckProcessing`, `recoverStuckFilings`, `sweepStaleMailImports`, `reconcileStalePending` (ADR-0079) |
| `upload-sweep` | every minute | `sweepUploadBatches` (ADR-0086). The route `/api/internal/upload-batches/sweep` stays for the operator's `?windowDays=` catch-up |
| `folder-placement-sweep` | every minute | `sweepCollectionPlacement` (ADR-0087) |
| `conversation-trace-erasure` | every minute | deletes the Langfuse traces of chats the BFF erased in the delete request |
| `agent-ask-expiry` | `*/5 * * * *` | `endLostAsks` (`lib/agent-asks/service.ts`): ends `failed` the asks still open past `askMaxSeconds` (their turn's outcome notice was lost), with the reason a read gives (ADR-0124) |
| `schedule-repair` | `*/5 * * * *` | see above |
| `task-runs-prune` | hourly | deletes `task_runs` older than `SKILL_RUNS_RETENTION_DAYS` |
| `usage-export` | `*/10 * * * *` | `exportUsageToPosthog`, again at once while it is behind on history |
| `trace-retention` | daily 02:17 | deletes Langfuse traces older than `TRACE_RETENTION_DAYS` (ADR-0044) |
| `download-log-retention` | daily 02:37 | purges the download log past its retention (migration 0114) |
| `collaboration-retention` | hourly, minute 23 | `pruneExpiredInboxItems` (inbox items past their keep, spec IB-15) and `sweepOrphanedCollaborationRows` (grants, mention requests and inbox items whose conversation or document is gone), a batch per table a round, up to 20 rounds |
| `platform-lessons-sweep` | hourly, minute 53 | `runScheduledLessonSweep`: the lesson register's upkeep and up to 25 waiting reports ([`platform-failure-learning.md`](platform-failure-learning.md)) |
| `inbound-mail-sweep` | every minute | `sweepInboundMail` (ADR-0137, [`inbound-mail.md`](inbound-mail.md)) |
| `source-monitor` | `*/15 * * * *` | `runSourceMonitor` (ADR-0174), off unless the platform has source monitors on |
| `frist-reminder` | `CRON_TZ=Europe/Vienna 45 6 * * *` | `enqueueDueReminders`, at 06:45 on the office's clock |
| `base-knowledge-new-editions` | `CRON_TZ=Europe/Vienna 13 5 * * *` | `sweepNewEditionNotices`: per office with `office-standards` on, each active project's binding editions by the chain resolver; whoever manages the Bürobibliothek gets `base_knowledge.new_edition` when a confirmed office norm is no longer the binding edition for at least one of them, resolved once the office holds it or no active project is affected (ADR-0163, amendment „the binding edition comes from the chain resolver“) |

The sweeps that ticked every 30 s now run every minute: Hatchet crons have no
seconds. The cross-tenant SQL of the prune, the trace erasure and the download
log lives in `workers/maintenance-sql.js`.

**The Frist reminder and daylight saving.** 06:45 in Vienna is 05:45 UTC in
winter and 04:45 UTC in summer, so no UTC cron stays on it. The task's cron
names the zone, `CRON_TZ=Europe/Vienna 45 6 * * *`, and the engine starts it at
06:45 on that clock (06:00 to 06:59 exists on every day of the year: the clocks
change at 02:00 and 03:00). The sweep has no gate of its own, so a retry, or a
run somebody triggers in the dashboard, queues the day's reminders whenever it
runs; a repeat the same day queues nothing new, because each organization's
job id is the organization and the office's day. A day whose 06:45 run never
ran (the engine down across it) is not caught up later: the next morning's
reminder includes the overdue marks.

## Cron semantics

- 5-field cron, validated at save time in the BFF with `cron-parser`.
- Per-job IANA timezone (DST handled by the library).
- Minimum interval between occurrences: `SKILL_MIN_INTERVAL_MINUTES`
  (default 15) — enforced at save time by sampling successive occurrences.
- **No skill can veto a schedule.** `grid-schedulable` is gone: whether
  something may run on a timer is a property of the job, not of a skill that
  knows nothing about time (`resolveScheduleInputs`, `lib/jobs/service.ts`).

## Environment variables

| Variable | Service | Default | Purpose |
|---|---|---|---|
| `RUN_RECONCILE_STALE_MINUTES` | frontend | `10` | A still-active run is asked about once nothing has checked it for this long |
| `RUN_RECONCILE_UNKNOWN_GRACE_MINUTES` | frontend | `120` | A run whose job cannot be found is closed as failed once this old |
| `SKILL_MIN_INTERVAL_MINUTES` | frontend | `15` | Minimum cron cadence accepted at save time |
| `SKILL_RUNS_RETENTION_DAYS` | bff-jobs | `90` | Run-history retention (`task-runs-prune`) |
| `SKILLS_CACHE_TTL_SECONDS` | aiq-agent | `60` | Backend org-skill resolution cache TTL (ADR-0020) |

(Existing: `APP_DATABASE_URL`, `INTERNAL_API_TOKEN`, `BACKEND_URL` and the
Hatchet connection, `HATCHET_CLIENT_*`, are reused, not new.)

The workflow-era names (`WORKFLOWS_ENABLED`,
`GRID_WORKFLOW_SCHEDULER_POLL_MS`, `GRID_WORKFLOW_SCHEDULER_BATCH`,
`GRID_WORKFLOW_RUNS_RETENTION_DAYS`, `GRID_WORKFLOW_MIN_INTERVAL_MINUTES`) are
**not** read as fallbacks: they gated a feature that never shipped enabled, so
there is no deployment to ease off them.

## UI

**A skill stands on the page of whoever holds it (ADR-0203)**, under the
`skills` flag, as one `SkillsSection` (`features/skills/components/skills-section.tsx`):
a card of rows, each with a switch and a menu (Bearbeiten, Löschen) where the
server says `canEdit`, the name opening `skill-detail.tsx`, „Neuer Skill"
opening `skill-editor-dialog.tsx` with the section's holder.

- a person's skills: the profile page;
- the office's skills and the platform's offers: the Organisation page, beside
  the standing instructions, for every member (writing needs
  `org:skills:manage`), with the category manager;
- a project's skills: the project settings tab `settings/skills`
  (`project:skills:manage` to write), listing the office's and the person's
  skills in use there below its own.
- `/app/projects/[id]/automation` holds tasks only. Its old `?tab=skills` and
  `?skill=` links and `/app/projects/[id]/skills` redirect to the project's
  skills tab (`skillsHrefFor`).

  The builder is a **stepped form**, wearing the schedule wizard's `Stepper`
  and nav (both now `components/ui/step-form.tsx`, so the two cannot drift):
  *what it does* (name + description), *instructions* (the body), *check*. It
  was a `max-w-5xl` two-column dialog with a rail of eight settings — agents,
  cards, category, two switches — at the same visual weight as the
  description, which is the ONE field that decides whether the skill is ever
  picked. Everything that is not the document now sits behind one „Erweitert"
  on the last step, with a summary on the trigger so nobody has to open it to
  learn something is set.

  **The check is a step the save waits on.** A skill is an instruction the
  model acts on unsupervised, and the failure an author cannot see from inside
  the form is a description that never gets matched — which is exactly what
  the reviewer reads for. A button beside a form is a button nobody presses.
  Required to RUN, never to pass: blocking a save on a model's verdict would
  be this document's own forcing, aimed at the author instead of the agent,
  and a reviewer that could not be reached blocks nothing at all.

  **The findings sit under the field they are about** (`SkillFindingList`,
  inline), not in the panel — the critique belongs beside the thing
  criticised, or revising means walking back with the advice held in your
  head. The verdict is therefore held above all three steps
  (`hooks/use-skill-review.ts`), the rail marks which steps still hold one,
  and the panel keeps what is genuinely about the whole draft: run / „Erneut
  prüfen", and where what is left lives. A verdict goes stale the moment the
  draft changes — including a change made while the request was in flight —
  which closes the gate and marks the findings rather than letting them pass
  as current. Nothing ever writes a `fix` into a field: it is advice in prose,
  and applying it would make the reviewer the author of the skill it is
  reviewing.
- `app/app/projects/[id]/automation?tab=schedule` — the project's schedules
  (`features/jobs/components/schedule-panel.tsx`, `schedule-timetable.tsx`,
  `schedule-card.tsx`, `schedule-detail.tsx`, `schedule-wizard.tsx`,
  `job-run-history.tsx`). The tab stacks the WEEK GRID over the schedule cards:
  the grid answers how the week is arranged (what collides, what is empty), the
  cards what each schedule is. The wizard replaces the list while creating or
  editing one — four steps, one required decision each, with the next real fire
  times on the timing step. `app/app/projects/[id]/jobs` still redirects here.
  Managed with `project:skills:manage`.

**The platform's own skills are written in Platform → Skills** (ADR-0206),
`app/app/(shell)/platform/skills/`, and each is a folder there, not a form:

- The catalogue (`platform-skill-catalog.tsx`) lists every skill with its
  Published switch, an „Immer“ badge on an `always` skill and its file count;
  the name opens the skill's page. „Neuer kuratierter Skill“
  (`platform-skill-create-dialog.tsx`) asks only for the name and description,
  creates a draft with a starter `SKILL.md` and opens its page. „Zip
  importieren“ posts the zip to `/import`; a name that exists answers `409`,
  and the console asks before it sends `replace: true`.
- The skill's page, `/app/platform/skills/[skillId]`
  (`platform-skill-page.tsx`), puts the folder as a tree
  (`skill-folder-tree.tsx`, built by `buildTree` in `skill-folder.ts`) beside
  the open file. `SKILL.md` is first and open by default; a text file is a
  monospace field, a binary one a panel with its size, replace and download.
  The tree adds a file (a path, optionally an upload), renames and deletes
  one; `SKILL.md` is neither renamed nor deleted.
- Delivery, category and Published sit above the folder and are written at
  once with `PATCH`. `always` is confirmed first, and the line under the
  choice says what it means: it reaches every agent of every office and no
  office can switch it off. Taking a `PATCH` answer changes nothing of the
  folder's `revision` the page holds, so a save still detects a colleague's.
- Every change to the files stays in the browser until „Speichern“, which
  `PUT`s the whole folder with the `revision` it was read at
  (`savePayload`). A `409` that carries `details.revision` is a colleague's
  save: the page says so and offers „Neu laden“, which drops the local
  changes. A `422` lists the validator's problems: each beside its file in the
  tree and above its editor, a folder-wide one above the folder. Leaving with
  unsaved changes asks first (`use-leave-guard.tsx`, in-app links and the
  browser's own unload).
- „Zip importieren“ on the page unzips in the browser (`draftFromZip`) into
  the editor as unsaved changes, so the zip is read and saved like any edit,
  with the page's revision; the import route is not used here because it
  replaces whichever skill the zip names. „Zip exportieren“ downloads the
  saved folder from `/export`.

Previews: `/dev/platform-skills` (the catalogue) and
`/dev/platform-skill-folder` (a skill's page, its save answering a `422`).

Both pages use the same server shell (session → flag `notFound()` →
`requireProjectAccess` → project lookup → capabilities). Org skill authoring
and job management are independent permissions, so each capability is computed
by the page and passed down.

Run history rows show the run's status from its `task_runs` row
(`GET /api/projects/{id}/runs?taskId=`), in the ledger's words and badge
(`RUN_STATUS_VARIANT`, the `tasks` copy), repeating every 10 s while a run is
still active; the backend's job store lists nothing (ADR-0191). The row's action no longer follows that
status — every row opens the thread the run narrates itself in
(`?session=<conversationId>&run=<runId>`, ADR-0062), and the status only picks
the words: *View progress* while the run is live, *Open chat* once it is not.
The `?job=<id>` URLs the action used to build (with `&tab=tasks` while running
and `&tab=thinking` on a failure) were read by the deep-research side panel and
by nothing else, so they went with it; a run whose conversation the list cannot
name now gets no link at all rather than one that lands on the chat page and
silently does nothing. "Run now" opens the history and offers that same *View
progress* action.

A **deep-research** run has no owning conversation, so its row in the history
says what the run became and offers no door into a thread. A **chat** run does
have one, and the run row carries its id
(`conversationId` on `adapters/api/jobs-client.ts`) — the handle a link into
the finished thread is built from. The thread itself is an ordinary
project-visible conversation today: it is reachable from the project's chat and
history surfaces, and the run-history link and job-glyph rendering that
`conversations.job_id` was added for are not shipped yet.

## Tests

- `packages/agent/tests/skills/` — model validation, builtin discovery, resolver
  caching/shadowing/fail-open (including the resolve query contract: URL,
  token header, both param cases), and the rule that nothing may require a
  skill: `test_runtime.py` pins the catalog the middleware renders, that only a
  read body (or a pinned one the envelope named) counts as activated, and that
  the runtime offers and cannot require; `test_backend.py` pins the backend:
  read-only, what it serves parses back as the skill, an office skill is
  visible only to its organization, and a curated offer is absent until taken
  up.
- `packages/agent/tests/tools/documents/test_draft_tools.py` — the one `read_file`
  reading drafts and skills, and a skill path never writable;
  `packages/agent/tests/test_deepagents_contract.py` — the
  Deep Agents internals the backend and the catalog render rest on.
- `packages/agent/tests/turn/test_payload.py` and
  `packages/agent/tests/turn/test_payload_parsing.py` — the envelope parsing,
  including that a `skills` array from an older client is dropped rather than
  obeyed.
- BFF vitest, toolbox: `lib/skills/service.spec.ts` (authz, tenant filters,
  snapshot and targeting semantics — pinned against the Python cases — plus the
  `a published platform row, after the standard tier was retired` block, which
  asserts that such a row is an ordinary offer: it starts off, an org row of the
  same name shadows it, a job may snapshot it, and nothing marks it on the wire),
  `lib/skills/platform-service.spec.ts` (the closed `delivery` default and
  editing a row without touching the document),
  `lib/skills/types.spec.ts`, `lib/skills/platform-skills.spec.ts` (which
  asserts every builtin still declares `grid-agents`, now the only thing
  keeping them out of chat), `features/skills/lib/slash-command.spec.ts`,
  `agent-scope.spec.ts`, `card-catalog.spec.ts`, `skill-document.spec.ts` and
  `components/skills-transparency.spec.tsx`.
- BFF vitest, jobs: `lib/jobs/service.spec.ts` (the fire path, the skill pair,
  the conversation creation and its best-effort contract),
  `lib/jobs/types.spec.ts`, `lib/jobs/schedule.spec.ts` (cron + min interval +
  timezone) and `lib/jobs/backend-client.spec.ts`.
- The feature-gate spec (`isSkillsEnabled` / `requireSkillsEnabled`, including
  the dark-launch property) covers both surfaces: jobs ride the same `skills`
  flag.
- Scheduling (`bff/scheduling/`): `next-due.spec.ts` (the next run after a
  fire, misfire coalescing) and `retention-sweeps.spec.ts` (collaboration
  retention's rounds, the lessons' clock, the reminder without a gate) as plain
  logic; `tasks.spec.ts`, the one wiring spec
  with a fake client; `repository.integration.spec.ts` (an occurrence is taken
  once, however many fires race, under `task db:test:rls`); and
  `orchestrator.integration.spec.ts` against a real engine (a scheduled fire that
  re-arms, replace and delete on a definition change, a sweep that does not
  overlap itself, a `CRON_TZ=` cron that starts on its zone's clock), run when `HATCHET_CLIENT_TOKEN` and `HATCHET_CLIENT_HOST_PORT`
  are set.
- Backend pytest: `test_skill_submit.py` (token guard 403/503 dev-default,
  payload validation including the `output`/`execution` window, admission-error
  mapping, `submit_agent_job` call shape, external allowlist non-exposure),
  `test_job_conversation_output.py` (turn ordering, deterministic message ids,
  notices, and that a write failure never propagates) and
  `test_skill_review.py`.
