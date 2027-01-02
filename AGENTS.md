# Working in this repository

ARCHOS is the workspace for architects; the agent is a colleague in the office, and building law is one capability among many.

You own this code. Carry reversible work to its end state, then say what you checked and what you did not.

```bash
task setup          # once, and after a pull that moves a lockfile
task generate       # after changing what a committed file is generated from
task verify:fast    # before a push: what your diff reaches
task --list-all     # everything else
```

Rules nothing checks for you:

- A tool takes explicit, validated arguments. It never reads intent, a place, a date or an edition out of the question's text, and never asks a model to choose its answer. Ranked retrieval over the raw query is fine.
- A tool gives the agent facts it cannot know, never commands or reminders. A correction goes into the interface or a check before it becomes a sentence: `docs/agent-tools.md`.
- What a person can do, the office's agent can do through the same operation (`apps/workspace/bff/agent-api/catalog/`).
- A country is data in records, never a branch in code. A name in code says what the thing does: English, no brand, no country.
- Every read and write is scoped to the caller's organization and permission, in the query itself.
- Explain with names, types and tests, not comments or documents. When a correction can be a check, write the check.
- A test account gets a mailbox of its own, never a project's mail address: its sign-in codes would land in that project's E-Mail-Eingang. Delete the account and its mail afterwards.
- A customer-visible change carries a release note (`task release:note -- <slug>`) and a screenshot in the pull request.

Ask before anything you cannot take back: a task's `--apply` form, `npm run up` or `destroy` in `deploy/pulumi`, migrating a database you did not create, rewriting shared history, deleting data or volumes.
