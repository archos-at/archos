---
status: accepted
date: 2026-12-01
decision-makers: product owner
consulted: the owner of the agent host and the agent package
informed: everyone who builds runs, tasks, the run block or the agent surface
---

# Deep research is retired, and long work is the chat agent with a larger budget

## Context and Problem Statement

Deep research was a second answering path beside the chat agent: a separate
agent (`deep_researcher`), its own Hatchet workflow on the `agent-worker`
tier, its own checkpoint database wiring, its own feature flag, two model
groups, a commissioning route and a report-filing job. The workspace answers with one
agent per turn (ADR-0052), and a long question is a question the same agent
should work longer on, not a second product to start, wait for and read apart
from the thread.

## Decision Drivers

- One answering agent, one place to read what it did.
- What people already hold must stay readable: reports in existing chats and the
  documents filed from them.
- No data may be dropped, and no migration may remove a table.

## Considered Options

* Keep deep research beside the chat agent
* Retire deep research and give long work to the chat agent with a larger budget
* Retire it and delete what it left behind

## Decision Outcome

Chosen option: "Retire deep research and give long work to the chat agent with a
larger budget", because it removes the second path without taking away anything a
person already has.

The rule is **stop writing, keep reads, drop no data**:

- Nothing starts a deep research run any more: the commissioning route, the
  internal `research` op, the `task-run-commission` operation of the agent
  surface, the Clarify button on a finding and the update of a finished report
  are gone, and so are the `file_research_report` job, the `deep_research` model
  group and the `DEEP_CHECKPOINT_DB` wiring.
- The `agent-worker` tier stays: it runs every Hatchet job, project intake and
  scheduled tasks among them, not only research runs. The
  `deep_research_router` group stays too: it sets the model of the law look-up
  and RIS planners.
- The `deep-research` feature flag stays until this change is deployed: it still
  gates the list of past research runs and their envelope. Its removal, in code
  and in WorkOS, is a change of its own after the deploy.
- Every stored value still reads: a message's `deepResearchJobId` /
  `deep_research_job_id` and `run_ledger`, `task_runs` rows of kind
  `deep-research`, `documents.authored_by = 'deep_research'` (the producer alias
  stays so its label resolves), and skill metadata that names `deep_researcher`.
- Every table and migration stays. No drop migration is written.
- Stored organization model settings that name a retired group still parse: the
  unknown group is ignored on read.

### Consequences

* Good, because there is one agent to tune, trace and explain.
* Good, because a past report reads exactly as before.
* Bad, because the read paths of a retired feature stay in the code until a
  later decision archives the data.
* Bad, because a `file_research_report` job still queued at deploy time has no
  handler: it dies as an unknown kind with its payload intact in `bff_job_queue`.

### Confirmation

The `run-ledger` and `agent-answer-metadata` specs hold the read paths, the
sessions panel spec holds the mark of a past report, `zdr-coverage.spec.ts`
holds that a stored override naming a retired group is ignored, and
`run.spec.ts` holds that `file_research_report` has no handler. Supersedes
ADR-0018, ADR-0021 and ADR-0023.

## More Information

Revisit when the chat agent has a budget large enough to carry a long question:
the run block's live controls (stop, write now, add a document) are then due for
the same retirement.
