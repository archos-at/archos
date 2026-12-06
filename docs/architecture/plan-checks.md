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

A finding is set aside, and the set-aside undone, by two annotation operations
(below, "Set aside, not raised again"): `annotation-set-aside` and
`annotation-set-aside-undo`, both `OFFERED`.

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
| The dialog: files with revision and their role ("To check" or "Reference", one choice each), focus chips, purpose, then the check plan | `ui/features/plan-checks/components/plan-check-dialog.tsx` |
| The check plan with Start check, Edit, Discard | `ui/features/plan-checks/components/plan-check-plan.tsx` |
| The check's page: header; while it runs, each point checked, being checked or waiting; once ended, the result (a headline, the agent's summary, three counts: checked, to decide, couldn't check, and the next step); findings by group, each with a crop of the plan at its mark; what could not be checked; the cover sheet | `app/app/(shell)/projects/[id]/checks/[checkId]/`, `ui/features/plan-checks/components/plan-check-page.tsx` |
| The chat card (`plan_check`, live) | `packages/agent/src/agent/cards/plan_check_card.py`, emitted by `tools/workspace/cards.py` from a `plan-check-create` result; drawn by `ui/features/plan-checks/components/plan-check-card.tsx` |
| The preview | `/dev/plan-check` |

The check's page lists the review beside it at desk width (`peek-room.ts`,
`open-review.ts` treat the check's path as the chat's): a finding opens its
place in the existing review with its marks; on a phone it opens the files'
review. Each finding shows a crop of its sheet at its mark, drawn in the
browser from the compared revision by `PageRegionThumbnail` (the same crop the
inbox and the revision compare show), from `region` in `plan-check-get`: the
mark's box as `[x, y, w, h]` in page shares, or the region around a pin
(`markRegion` in `bff/annotations/types.ts`). Nothing is stored for it.
Confirming a finding ("Confirm", the review's "take over") is the annotation's
own proposal decision (`updateAnnotation` with `expectedStatus: 'proposed'`);
dismissing it is setting it aside, below.

**The result.** Once a check has ended, its headline says what waits for the
person: how many findings need a decision (a proposal not set aside, a match
excluded), else "All findings decided", else no deviations found. Three counts
stand under it: the points checked of all, the findings to decide, and the
points that could not be checked (not checked, not decidable, and, on an ended
check, any never reached, with the reason `run_stopped`). While findings wait,
the next step says to confirm or dismiss them and the cover sheet is the quiet
press; once none waits, downloading the cover sheet is the area's one primary.
`checkResult` in `ui/features/plan-checks/lib/findings.ts` counts it, and the
chat card says the same headline. The cover sheet is the project protocol
export filtered to the check (`planCheckId` on `projectProtocolQuerySchema`).
The page reads the check again every four seconds while it runs and the tab
is visible.

**Findings by group.** A finding's group is the annotation's finding state
(`document_annotations.finding`, migration 0286: deviation, undecidable, met,
not read); an annotation without one is grouped by its kind (`findingGroupOf`):
a defect is a deviation, a question is not decidable, a hint is a note. The
page names the groups in the architect's words: Deviations, To clarify,
Couldn't read, Notes, Matches (folded); a finding's file is named only when
the findings lie on more than one.

## Set aside, not raised again

An architect re-checks every index, so an intended deviation that came back
each time would teach them to stop reading the checks. A person sets a finding
aside with a reason, and a later check does not raise the same finding again.

**The data.** Migration `apps/workspace/migrations/0292_finding_set_aside.sql`.
Setting aside closes the annotation as `dismissed` with
`document_annotations.set_aside_reason` (`intended`, `agreed_with_client`,
`not_relevant`) and an optional `set_aside_note` (at most 200 characters). Who
set it aside and when are the close every mark records (`closed_by`,
`closed_at`), so nothing is stored twice. CHECKs hold that only a finding is
set aside, only while dismissed, and a note only with a reason; the undo
reopens the mark and so must clear both. `finding_subject` (at most 120
characters, only on a finding) is what a finding is about: the room number of
a room-schedule deviation, a schedule row, a door type. `plan_check_not_raised`
`(check_id, annotation_id)` records that a running check met a set-aside
finding and held it back; the check's view lists it with the reason read from
the mark, while the mark stays set aside.

**The operations.** `POST /api/documents/[id]/annotations/[annotationId]/set-aside`
`{reason, note?}` (`annotation-set-aside`) and `DELETE` on the same path
(`annotation-set-aside-undo`), in `apps/workspace/bff/annotations/set-aside.ts`.
A proposal or an open finding not delegated to the agent can be set aside
(`not-a-finding` 422, `not-live` 409); the undo takes a proposal nobody took
over back to `proposed`, anything else to `open` (`not-set-aside` 409). Both are
compare-and-swap on the status read. A PATCH still dismisses only a proposal
(`dismissesByUpdate` in `lifecycles.ts`). Every client calls the same two: the
in-product agent's call is a proposal the person accepts (ADR-0105), an outside
agent runs it as the person; `set-aside/route.spec.ts` proves the same refusal
and the same result for both.

**The match key** (`apps/workspace/bff/annotations/set-aside-match.ts`, tested
in `set-aside-match.spec.ts`). A finding about to be raised is the same as a
set-aside one when all three hold:

| Part | Same when |
|---|---|
| kind | the same finding state (`deviation`, `undecidable`, `met`, `not_read`) |
| subject | `subjectKey` equal: case, separators and leading zeros of a number do not count (`Raum 1.04` = `raum 1-4`, never `1.40`); neither names one counts as equal |
| place | the same page, and two regions overlap by half the smaller, or the centres lie within 2 % of the page, or a point lies in the region grown by 2 % |

A set-aside finding on an earlier revision (the document's `supersedes` and
history from the revision links, each read again through
`getAccessibleDocument`) is first placed on the newer sheet by the alignment
the recheck uses (`placeOnNewer` in `carry-place.ts`, the backend's
`revision-recheck`). One the alignment cannot place is not matched: the check
raises it rather than lose it silently.

**Where it applies.** `holdBackSetAside` runs before every finding is
inserted: `annotation-batch-create` (a count, the room schedule's "Mark
deviations"), the agent's `canvas__mark` (propose and create, the plan check's
findings and a recheck of the next index), and `annotation-create`, which
refuses a single held-back finding with 409 `set-aside-earlier` and the
set-aside one in `details.notRaised`. The batch and the agent's marks answer
`notRaised`: number, page, text, reason, note, who and when; the agent's tool
result says it in one line, and the `plan-checks` skill (migration
`0293_plan_checks_skill_set_aside.sql`) tells it never to propose them again.

**What the person sees.** On the check's page a live finding offers "Dismiss"
(German „Beiseitelegen“) beside "Confirm"; it opens the three reasons and an
optional line, and one tap sets it aside
(`ui/features/plan-checks/components/set-aside.tsx`). Set-aside findings move
to their own "Dismissed" group, each with its reason and "Undo". Under the
findings one quiet line says "2 findings dismissed earlier were not raised
again", and "Show" lists them with their reasons. The room-schedule panel and
the count's findings say the same line after marking.
