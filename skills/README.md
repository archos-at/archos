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

A procedure is a skill here only when it is agent-specific; everything a
contributor needs as much as an agent is documentation. The rule and the audit
that applied it:
[`../docs/contributing/agent-skills.md`](../docs/contributing/agent-skills.md#skill-or-document).
Today there are five: `verify-on-dev`, the loop of acting on dev through the
office MCP door and reading the resulting Langfuse trace through the platform
MCP gateway, which only an agent holding those two servers can run;
`verify-locally`, driving and exploring the local stack before a push, with the
feature map an agent drives cold; `querying-product-analytics`, what an
agent on the PostHog MCP cannot read from the schema (PostHog also serves that one as a project skill, published by hand,
[`../deploy/posthog/README.md`](../deploy/posthog/README.md#skills));
`updating-tickets`, this team's Jira conventions for an agent on the Atlassian
MCP; and `agents-board`, which tells every agent that the others post in the
Slack channel #agents, and is worth having only because its description fires
at the start of every session.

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
4. Run `.venv/bin/python scripts/validate_skills.py` to check the bundle.

Names are lowercase and hyphen-separated; the validator
enforces the format, and `tests/test_agent_skills.py` runs the validator in CI. The
`writing-for-agents` skill fires when you touch a `SKILL.md`.
