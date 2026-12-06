---
status: accepted
date: 2026-12-01
decision-makers: product owner
consulted: the owners of the workspace, the agent package and the code runner
informed: everyone who writes a skill
---

# Every skill is a folder in the database, served whole and run in execute

## Context and Problem Statement

On 2026-12-01 a skill lived in one of two places. Twenty-one builtin skills were
files under `packages/agent/src/agent/skills/builtin/<collection>/<name>/`,
read by `discover_builtin_skills()` and mirrored into the BFF as the generated
`apps/workspace/bff/skills/platform-skills.ts`. Changing one took a code change
and a deploy. Platform skills written in Platform → Skills were `platform_skills`
rows holding one `body` text and no files. The agent saw both through one
virtual source, `/skills/office/<name>/SKILL.md`, and that backend served
`SKILL.md` alone: the office skills' `examples/*.mjs`, written for `execute`,
never reached the agent, and no run could import one.

The product owner decided that every skill lives in the database and is managed
there (created, edited, published, deleted, imported, exported) with no code
change, that a skill follows the Agent Skills standard (a folder named like the
skill, `SKILL.md` with `name`, `description` and optional `license`,
`compatibility`, `metadata`, `allowed-tools` frontmatter, and optional
`scripts/`, `references/` and `assets/`), and that a skill's scripts run in
`execute`.

## Decision Drivers

* A skill edit must reach the agent without a deploy.
* The standard's folder shape, including files beside `SKILL.md`.
* A skill's script is code that runs with the reading person's rights: who may
  write one, and when it is mounted, is a security boundary.
* Fail-open: the turn survives the BFF being unreachable.
* Every environment starts with the same skills.

## Considered Options

* **Files as `platform_skill_files` rows in Postgres (bytea).** Chosen. All
  builtin skills together are 164 KB; a SQL migration seeds them; one
  transaction writes a whole folder; the platform table's RLS applies.
* **Object storage (S3) beside the row.** Rejected because it needs a second
  seeding path and has no transaction with the row, for a corpus measured in
  kilobytes.
* **Keep builtins as repo files, add files only to rows.** Rejected: it keeps
  two sources and the deploy the owner wants gone.

## Decision Outcome

### Storage

`platform_skill_files (skill_id, path, content bytea, size, sha256, is_text)`
holds every file of a platform skill, `SKILL.md` included, keyed by
`(skill_id, path)` and deleted with its skill. **`SKILL.md` is the source of
truth**: `name`, `description`, `metadata` and `body` on `platform_skills` are
derived from it on every write so existing readers keep working. A write
replaces the whole folder in one transaction and sets `revision`, the SHA-256
over the sorted `path:sha256` lines. Every write lands a `platform_skill_audit`
row (actor, action, revision, delivery, published).

One validator, `bff/skills/folder.ts`, checks a `SkillFolder` on every write,
import and seed: the standard's frontmatter; `name` equals the folder; only
`SKILL.md`, `LICENSE*`, `NOTICE*`, `scripts/`, `references/`, `assets/` at the
top; `references/` one level deep and each reference linked from `SKILL.md`;
paths normalised with no `..`, absolute path, backslash or case-only duplicate;
256 KiB a file, 2 MiB and 64 files a skill. On a platform skill every text file
also passes the country check built from `ci/country_tokens.json`, which
replaces `test_no_shipped_skill_holds_country_content`; an office may name its
own country, so office, person and project skills skip it.

### Delivery: `offer` and `always`

`platform_skills.delivery` admits `offer` and `always`. An `always` skill is
served to every agent of every office and cannot be switched off. It is **not**
the `standard` tier ADR-0060 retired: it is listed in the catalog and read on
demand like any skill, never forced into the prompt. An `always` name wins over
an office, person or project row of the same name at resolve, and the narrower
row is shown as shadowed. A published skill cannot be renamed. The agent-api
may not set `always` or change `scripts/` of a published skill; a person does
that in the console.

### Serving

The resolve route answers, per skill, the inline `SKILL.md` body as before plus
`id`, `delivery`, `revision` and a manifest `files: [{path, size, sha256,
is_text}]`. Without an organization it answers the published `always` skills.
The agent fetches a skill's files from `GET /api/internal/skills/files` by id
and revision only when it needs them, and caches them under
`skillfiles:{skill_id}:{revision}`, content-addressed. It serves every file at
`/skills/<name>/<path>`; `/skills/office/<name>/…` stays an alias for one
release. A binary file reads as a one-line notice. A last-known-good copy of
the `always` skills keeps the catalog when the BFF fails.

### Scripts in execute

**Only platform skills carry scripts.** When office, person and project skills
get files, those are text only: no `scripts/`, no `.js`, `.mjs`, `.ts`. A
colleague's script would be code running with the reader's rights, and a run
can call the agent's tools.

**A run gets only the skills read this turn.** Once the agent has read any file
of a skill (or it was pinned), that skill's folder goes into the next `execute`
run at `/workspace/skills/<name>/`, through the runner's existing `files` list.
The run can `readFile` and `import` from it. Like `/workspace/in/`, what a run
writes or deletes there is dropped and never becomes a draft. The path differs
from the `read_file` path because the sandbox confines every path to
`/workspace` (`@cloudflare/computer`'s codemode root); widening it to `/` would
make a relative `writeFile` land outside `/workspace` and vanish. A skill links
its own files by relative path; the `execute` skill states the in-run prefix.

### Migration

A migration seeds the rewritten skills as published rows with their files and
fails if any expected row or `SKILL.md` is missing. The builtin folder,
`discover_builtin_skills`, `scripts/sync-platform-skills.mjs` and the generated
`platform-skills.ts` are deleted in the same change. From then on the database
is the only source.

### Confirmation

`bff/skills/folder.spec.ts` holds the validator (layout, limits, scripts only
from platform skills, the country check). The seed migration raises if an
expected skill is missing. The agent's backend and execute specs hold that a
run receives only skills read this turn and drops what it writes under
`/workspace/skills/`.

### Consequences

* Good: a skill edit is live within the resolver cache TTL (60 s), with no
  deploy; skills import and export as standard folders and zips.
* Good: the office examples are runnable scripts the agent reads and imports.
* Bad: an edit to an `always` skill reaches every office within 60 s with no
  second reviewer. A published-revision pin and a second approver are the
  follow-up.
* Bad: three repo checks go with the files: the IFC enum check, the
  library-table check and the examples running in the isolate. A library change
  in `apps/code-runner` runs the exported office scripts by hand until an
  export-based task replaces `skill-examples.test.mjs`.
* Neutral: a project or office skill can still steer a turn with the reader's
  rights through its text, as it could before this record; that is tracked
  separately (a skill-tainted turn turns shared writes into proposals).

## More Information

Amends ADR-0046 and ADR-0135 (where a skill lives and what `/skills/` serves)
and ADR-0203 (the country check moves from a test to the write boundary).
Reverses the "machinery is repo files" rule in
[`agent-skills.md`](../architecture/agent-skills.md): machinery is now
`delivery: always`.
