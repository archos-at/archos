import { AGENT_WAKE_LIFECYCLE, ANNOTATION_LIFECYCLE } from '@/lib/annotations/lifecycles'
import { ASK_LIFECYCLE } from '@/lib/agent-asks/ask-wire'
import { CALIBRATION_LIFECYCLE } from '@/lib/drawing-calibrations/wire'
import { MAIL_IMPORT_LIFECYCLE } from '@/lib/db/schema/mail-imports'
import { DOCUMENT_READING_LIFECYCLE } from '@/lib/documents/reading-lifecycle'
import { DOCUMENT_VERSION_LIFECYCLE } from '@/lib/documents/version-lifecycle'
import { BIM_MODEL_LIFECYCLE } from '@/lib/bim/types'
import { DELETION_LIFECYCLE } from '@/lib/db/schema/deletion-queue'
import { ROOT_SORT_LIFECYCLE } from '@/lib/filing/root-sort-types'
import { DOCUMENT_BIN_RUN_LIFECYCLE } from '@/lib/projects/document-bin-runs/types'
import { DOCUMENT_MOVE_RUN_LIFECYCLE } from '@/lib/projects/document-move-runs/types'
import { DOCUMENT_COPY_RUN_LIFECYCLE } from '@/lib/projects/document-copy-runs/types'
import { BIN_ENTRY_RUN_LIFECYCLE } from '@/lib/projects/bin-entry-runs/types'
import { RUN_LEDGER_LIFECYCLE } from '@/lib/runs/run-ledger-types'
import { TASK_RUN_LIFECYCLE } from '@/lib/tasks/task-vocabulary'
import { PROJECT_LIFECYCLE } from '@/lib/projects/project-status'
import { PROJECT_MEMORY_LIFECYCLE } from '@/lib/projects/memory-vocabulary'
import { PLAN_CHECK_LIFECYCLE } from '@/lib/plan-checks/wire'
import type { Lifecycle } from '@/shared/lifecycle/define-lifecycle'

export interface RegisteredLifecycle {
  readonly lifecycle: Lifecycle<string, string>
  readonly what: string
  readonly where: string
  readonly column: string
}

export const LIFECYCLES: readonly RegisteredLifecycle[] = [
  {
    lifecycle: PROJECT_LIFECYCLE,
    what: 'A project: running, parked, or finished and kept as the reference of the office (ADR-0098).',
    where: 'bff/projects/project-status.ts',
    column: 'projects.status',
  },
  {
    lifecycle: DOCUMENT_VERSION_LIFECYCLE,
    what: 'One version of a document on its way through review to publication (ADR-0104).',
    where: 'bff/documents/version-lifecycle.ts',
    column: 'document_versions.state',
  },
  {
    lifecycle: DOCUMENT_READING_LIFECYCLE,
    what: 'Whether the current bytes of a document were read into the index: uploaded, being read, readable, failed, held by the content gate, or kept unread. It mirrors the ingest backend, so most moves are legal; what it rules out is leaving quarantine any way but by a release.',
    where: 'bff/documents/reading-lifecycle.ts',
    column: 'documents.status',
  },
  {
    lifecycle: ANNOTATION_LIFECYCLE,
    what: 'A mark on a page of a document: proposed by the agent or set by a person, then resolved or dismissed.',
    where: 'bff/annotations/lifecycles.ts',
    column: 'document_annotations.status',
  },
  {
    lifecycle: PLAN_CHECK_LIFECYCLE,
    what: 'A plan check: planned until a person starts it, running while the agent works it, then done or cancelled, keeping what it found.',
    where: 'bff/plan-checks/wire.ts',
    column: 'plan_checks.status',
  },
  {
    lifecycle: AGENT_WAKE_LIFECYCLE,
    what: 'One time the agent was woken on a mark (a mention, a reply, a delegation) and what came of it (ADR-0106).',
    where: 'bff/annotations/lifecycles.ts',
    column: 'agent_wakes.status',
  },
  {
    lifecycle: CALIBRATION_LIFECYCLE,
    what: 'The scale a person set for a region of a page of one version of a drawing: in force, replaced by a newer one for the same region, or withdrawn.',
    where: 'bff/drawing-calibrations/wire.ts',
    column: 'drawing_calibrations.status',
  },
  {
    lifecycle: ASK_LIFECYCLE,
    what: 'A question another agent put to the agent, as an A2A task.',
    where: 'bff/agent-asks/ask-wire.ts',
    column: 'agent_asks.state',
  },
  {
    lifecycle: ROOT_SORT_LIFECYCLE,
    what: 'A run that sorts the loose files at the root of a shelf into folders, for a person to review, apply and undo.',
    where: 'bff/filing/root-sort-types.ts',
    column: 'root_sort_runs.status',
  },
  {
    lifecycle: DOCUMENT_BIN_RUN_LIFECYCLE,
    what: 'A delete of several selected files and folders at once, to the bin or for good on Meine Ablage, and the undo that restores the binned ones.',
    where: 'bff/projects/document-bin-runs/types.ts',
    column: 'document_bin_runs.status',
  },
  {
    lifecycle: DOCUMENT_MOVE_RUN_LIFECYCLE,
    what: 'A move of several selected files and folders at once, the answers to its name conflicts, and the undo that moves them back.',
    where: 'bff/projects/document-move-runs/types.ts',
    column: 'document_move_runs.status',
  },
  {
    lifecycle: DOCUMENT_COPY_RUN_LIFECYCLE,
    what: 'A copy of one or several files into a folder of the same shelf, the answers to its name conflicts, and the undo that deletes the copies.',
    where: 'bff/projects/document-copy-runs/types.ts',
    column: 'document_copy_runs.status',
  },
  {
    lifecycle: BIN_ENTRY_RUN_LIFECYCLE,
    what: 'A restore of several entries of one Papierkorb, or emptying it, worked entry by entry on the server.',
    where: 'bff/projects/bin-entry-runs/types.ts',
    column: 'bin_entry_runs.status',
  },
  {
    lifecycle: MAIL_IMPORT_LIFECYCLE,
    what: 'The import of one mail archive into a project.',
    where: 'bff/db/schema/mail-imports.ts',
    column: 'mail_imports.status',
  },
  {
    lifecycle: TASK_RUN_LIFECYCLE,
    what: 'One run of a task: queued, running, then one ending that stands whoever reports later.',
    where: 'bff/tasks/task-vocabulary.ts',
    column: 'task_runs.status',
  },
  {
    lifecycle: RUN_LEDGER_LIFECYCLE,
    what: 'What a reader sees of a research run in the thread. An ended ledger stays ended; a run settled as done may still be marked interrupted when the worker says it was cut short.',
    where: 'bff/runs/run-ledger-types.ts',
    column: 'messages.metadata.run_ledger.status',
  },
  {
    lifecycle: DELETION_LIFECYCLE,
    what: 'A queued deletion of a project, folder or chat: waiting out its grace period, claimed by the purger or by a request, then purged, restored or failed.',
    where: 'bff/db/schema/deletion-queue.ts',
    column: 'deletion_queue.status',
  },
  {
    lifecycle: BIM_MODEL_LIFECYCLE,
    what: 'The extraction of one IFC model. A newer run takes the row over, and only the run that started an extraction may finish or fail it.',
    where: 'bff/bim/types.ts',
    column: 'bim_models.status',
  },
  {
    lifecycle: PROJECT_MEMORY_LIFECYCLE,
    what: 'A note of a project’s or the office’s memory: active until a newer note supersedes it or a person dismisses it, and back to active when a person restores it.',
    where: 'bff/projects/memory-vocabulary.ts',
    column: 'project_memory.status',
  },
]
