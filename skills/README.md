# Skills

The skills this repo authors for coding agents. `apm` publishes them from here
into the harness directories that read them, so this is the only copy you edit
and the only copy git tracks.

```bash
task agents:setup   # publish this folder (and the pinned third-party skills) to every target
task agents:audit   # drift against the lock, plus a hidden-Unicode scan
```

`.claude/` and `.agents/` are generated and gitignored. A skill added here
reaches every harness by being listed in [`../apm.yml`](../apm.yml).

A procedure is a skill here only when an agent needs it and a person does not: how to act through a server only agents
hold, or how to drive the running app. How to write code is not one: a check says it.

The agent's own skills, the ones the product reads at run time, are a different
thing and live in `packages/agent/src/agent/skills/` (ADR-0046).

## Adding one

1. Create `skills/<skill-name>/SKILL.md` with YAML frontmatter (`name`,
   `description`) and a body; longer material goes in `references/*.md`
   beside it, linked from `SKILL.md`, and must stay inside the bundle.
2. Add `- ./skills/<skill-name>` to `dependencies.apm` in
   [`../apm.yml`](../apm.yml).
3. Run `task agents:audit` until it passes, and commit `apm.lock.yaml` with
   the skill.
4. Run `.venv/bin/python ci/checks/validate_skills.py` to check the bundle.

Names are lowercase and hyphen-separated; the validator
enforces the format, and `tests/test_agent_skills.py` runs the validator in CI.
