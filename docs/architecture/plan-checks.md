# Plan checks: what is compared, what is checked, and what was found

A **plan check** is one object a person, the in-product agent and an outside agent
share: the files compared (each at a revision), a focus, a purpose, an ordered
list of check points, who started it, how far it is, its findings and its
coverage. The person confirms it before anything runs; the agent then works it
with its normal tools and records what it did through the same operations every
client uses. The product's word is in [`CONTEXT.md`](../../CONTEXT.md); a finding
is an annotation with a finding state ([`document-annotations.md`](document-annotations.md)).

## The data

Migration `apps/workspace/migrations/0287_plan_checks.sql`, mirrored in
`apps/workspace/bff/db/schema/plan-checks.ts`. Four tables, all under
`grid_secure_table` RLS on the organization.

| Table | Holds | Key |
|---|---|---|
| `plan_checks` | title, purpose, focus (a set of known keys; null is general), status, who opened it (`started_by`, `started_by_kind` person or agent), who confirmed it (`confirmed_by`), the conversation the run goes to, created, started, finished, summary | `id`; unique `(id, organization_id)` and `(id, organization_id, project_id)` for the children |
| `plan_check_documents` | a file of the check at a revision (`version_id`), its role (subject or reference), its pages (null is all), position and note | `(check_id, document_id)` |
| `plan_check_points` | a check point: position, text, outcome (`planned`, `checked`, `not_checked`, `undecidable`) and the reason | `id`; unique `(check_id, position)` |
| `plan_check_findings` | the link between a check and an annotation that is one of its findings | `(check_id, annotation_id)`; unique `annotation_id` |

**Normal form.** Every non-key column depends on its table's key alone (third
normal form). A finding is an annotation: its text, page, place and state live
once, on `document_annotations`, and the link table holds only the two ids. No
name, count or progress is stored; the view counts the rows when it reads them.
The children carry `organization_id`, and the files `project_id`, only as parts
of composite foreign keys: `(check_id, organization_id, project_id)` to the check
and `(document_id, project_id)` to `documents`, so the database refuses a file of
another project, and `(version_id, document_id)` to `document_versions` refuses a
revision of another document. A deleted project, document, revision or
annotation takes its rows with it; a deleted conversation leaves the check.

**What the database holds by itself** (CHECKs, so no code path can break it):
the status is one of four; a started check names who confirmed it, and only a
started one does; a planned check has neither start nor end; `finished_at` is set
exactly for done and cancelled; a summary only on an ended check; a point
`not_checked` or `undecidable` carries its reason, and only those do; one
annotation is a finding of one check. The integration spec
`apps/workspace/bff/plan-checks/repository.integration.spec.ts` proves each
against Postgres as the restricted role.

## The lifecycle

`PLAN_CHECK_LIFECYCLE` in `apps/workspace/bff/plan-checks/wire.ts` (ADR-0179):

```
planned ──start──▶ running ──finish──▶ done
   │                  │
   └──cancel──▶ cancelled ◀──cancel──┘
```

Every move is compare-and-swap on its source states (`moveCheck`). A plan
changes only while planned (`updatePlannedCheck`); outcomes and findings are
recorded only while it runs (`recordPointOutcomes` locks the row first).

## The operations

One route per method under `/api/projects/[id]/plan-checks`, one operation each
in `apps/workspace/bff/agent-api/catalog/plan-checks.ts`, all `OFFERED` to the
in-product agent and to outside agents.

| Operation | Route | What it does |
|---|---|---|
| `plan-check-create` | `POST …/plan-checks` | Draws up a planned check: files, focus, purpose, points |
| `plan-check-list` | `GET …/plan-checks` | The project's checks, newest first, keyset paged |
| `plan-check-get` | `GET …/plan-checks/[checkId]` | The check with its files, points, findings, counts, coverage and effort |
| `plan-check-update` | `PATCH …/plan-checks/[checkId]` | Changes a planned check |
| `plan-check-start` | `POST …/[checkId]/start` | The person's start; hands the work to the agent |
| `plan-check-point-record` | `POST …/[checkId]/points` | Records outcomes, appends points found along the way |
| `plan-check-finding-add` | `POST …/[checkId]/findings` | Links annotations of this project as findings |
| `plan-check-finish` | `POST …/[checkId]/finish` | Ends a running check with its summary |
| `plan-check-cancel` | `POST …/[checkId]/cancel` | Ends a planned or running check, keeping what it found |

Reads need `project:view`; every write needs `project:chat` or `project:edit`
(`CHAT_PERMISSIONS`), because the work runs as a chat with the agent. A
refusal carries a `reason` code (`PLAN_CHECK_REASONS`); the UI words it.

**Who may do what.** The in-product agent's writes are proposals the person
decides (ADR-0105), with one declared exception: an operation marked
`agentRecordsOwnWork` (`bff/agent-api/operation.ts`, `callDecision` in
`policy.ts`) records the agent's own work on something a person asked for or
confirmed, and runs without a card. Only `plan-check-create`, `-update`,
`-point-record`, `-finding-add` and `-finish` carry it (`policy.spec.ts`): a
planned check is itself the proposal, and the other three are refused unless the
person started the check. `plan-check-start` runs only on the person's own yes:
the route calls `requirePersonDecision`, so a click, a proposal the person
accepted, or their answer to their own client's question starts it, and the
agent's word alone is refused 403. Its catalog entry is
`requiresPersonConfirmation`, so an outside agent's client asks the person or
gets the check's link.

## The hand-off

`startPlanCheck` (`apps/workspace/bff/plan-checks/service.ts`) checks the plan,
then `handOffRun` (`hand-off.ts`) opens the run:

1. The conversation is the one the plan was proposed in when it is the
   person's own in this project, otherwise a new project conversation.
2. The check moves to `running` there (`claim`); a lost race answers 409.
3. The person's request is stored as their message, its id the check's id, and
   a headless turn starts with the trigger `plan_check` and a higher reasoning
   effort (ADR-0202: long work is the chat agent with a larger budget). The
   stored text is English; the chat words it in the reader's language from
   `metadata.planCheck`.
4. When the agent cannot be reached, the budget is spent or the conversation is
   busy, the check goes back to `planned` (`release`) and the person reads why.

The turn's id is the check's id, so the turn's end reaches
`recordPlanCheckOutcome` through `recordTurnOutcome`
(`bff/turns/outcome.ts`). A check its run left running is closed there: every
point still planned becomes `not_checked` with the code `run_ended` or
`run_stopped`, and the check is done with what it found. How the agent works a
check is the `always` platform skill `plan-checks` (ADR-0206, seeded by migration
`apps/workspace/migrations/0291_seed_plan_checks_skill.sql`), not prompt text; the trigger line in
`packages/agent/src/agent/core/prompt.py` only names the check and points to it.
The skill also holds the six cases a check is made of, each on the operations a
person's client calls: the room schedule, a new index with its open marks, a
consultant's plan on ours, a count, a site photo and the sheet index. It lives in
the database and no test reads it: a renamed operation or field it names is
changed in Platform → Skills in the same release.

## The surfaces

| Surface | Where |
|---|---|
| "Check plans" on two or more selected files | `ui/features/documents/components/selection-bar.tsx`, wired in `file-workspace.tsx` |
| "Check plans…" in the review's header | `ui/features/documents/components/review/plan-check-action.tsx` |
| The dialog: files with revision and role, focus chips, purpose, then the check plan | `ui/features/plan-checks/components/plan-check-dialog.tsx` |
| The check plan with Start, Change, Discard | `ui/features/plan-checks/components/plan-check-plan.tsx` |
| The check's page: header, live progress, findings by group, what was not checked, the cover sheet | `app/app/(shell)/projects/[id]/checks/[checkId]/`, `ui/features/plan-checks/components/plan-check-page.tsx` |
| The chat card (`plan_check`, live) | `packages/agent/src/agent/cards/plan_check_card.py`, emitted by `tools/workspace/cards.py` from a `plan-check-create` result; drawn by `ui/features/plan-checks/components/plan-check-card.tsx` |
| The preview | `/dev/plan-check` |

The check's page lists the review beside it at desk width (`peek-room.ts`,
`open-review.ts` treat the check's path as the chat's): a finding opens its
place in the existing review with its marks; on a phone it opens the files'
review. Taking a finding over or discarding it is the annotation's own
proposal decision (`updateAnnotation` with `expectedStatus: 'proposed'`). The
cover sheet is the project protocol export filtered to the check
(`planCheckId` on `projectProtocolQuerySchema`). The page reads the check
again every four seconds while it runs and the tab is visible.

**Findings by group.** A finding's group is the annotation's finding state
(`document_annotations.finding`, migration 0286: deviation, undecidable, met,
not read); an annotation without one is grouped by its kind (`findingGroupOf`):
a defect is a deviation, a question is not decidable, a hint is a note.
