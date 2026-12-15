import type { DocumentReviewOutcome, WrittenDocumentVersionState } from './lifecycle-vocabulary'

export const DOCUMENT_VERSION_OPS = [
  'upload',
  'file',
  'create',
  'update',
  'submit',
  'withdraw',
  'approve',
  'request_changes',
  'reject',
  'discard',
  'restore',
  'replace_file',
] as const
export type DocumentVersionOp = (typeof DOCUMENT_VERSION_OPS)[number]

export type DocumentLifecyclePermission =
  | 'project:view'
  | 'project:edit'
  | 'project:documents:write'
  | 'project:documents:generate'
  | 'project:chat'

export const DOCUMENT_VERSION_EFFECTS = [
  'audit',
  'openReviewInbox',
  'resolveReviewInbox',
  'eventHint',
  'ingestPublished',
  'openRevisionTask',
  'announceNewRevision',
] as const
export type DocumentVersionEffect = (typeof DOCUMENT_VERSION_EFFECTS)[number]

export type DocumentLifecycleAuditAction =
  | 'document.version.drafted'
  | 'document.version.submitted'
  | 'document.version.withdrawn'
  | 'document.version.approved'
  | 'document.version.changes_requested'
  | 'document.version.rejected'
  | 'document.version.discarded'
  | 'document.version.restored'
  | 'document.version.published'
  | 'document.archived'

/** Whether the row needs the version's review round open, closed, or does not ask. */
export type RoundPosition = 'open' | 'none' | 'any'

/**
 * `human`: only a person. `either`: a person or the agent at a person's request.
 * `agent_own`: a person, or the agent on its own work (a version it made in
 * this chat, or a round it opened in this chat).
 */
export type TransitionActor = 'human' | 'either' | 'agent_own'

export interface DocumentVersionTransition {
  /** The stored state the row starts from, read through `transitionPosition`; null creates a version. */
  readonly from: 'draft' | null
  readonly round: RoundPosition
  readonly to: WrittenDocumentVersionState
  readonly op: DocumentVersionOp
  readonly actor: TransitionActor
  readonly permission: readonly DocumentLifecyclePermission[]
  readonly alsoRequires?: DocumentLifecyclePermission
  readonly requires: {
    readonly comment?: true
    readonly notSubmitter?: true
    readonly ifMatch?: true
    readonly reviewer?: true
    /** The draft's base must be the current version, or a person says yes (`stale_draft`). */
    readonly current?: true
  }
  readonly auditAction: DocumentLifecycleAuditAction
  readonly promotes?: true
  /** What the row does to the version's review round. */
  readonly roundWrite?: 'open' | Exclude<DocumentReviewOutcome, 'requested'>
  readonly effects: readonly DocumentVersionEffect[]
}

const WRITE_OR_EDIT = ['project:documents:write', 'project:edit'] as const satisfies readonly DocumentLifecyclePermission[]

export const DOCUMENT_VERSION_TRANSITIONS = [
  {
    from: null,
    round: 'none',
    to: 'published',
    op: 'upload',
    actor: 'human',
    permission: WRITE_OR_EDIT,
    requires: {},
    auditAction: 'document.version.published',
    promotes: true,
    effects: ['audit', 'eventHint', 'announceNewRevision'],
  },
  {
    from: null,
    round: 'none',
    to: 'published',
    op: 'file',
    actor: 'either',
    permission: WRITE_OR_EDIT,
    alsoRequires: 'project:documents:generate',
    requires: {},
    auditAction: 'document.version.published',
    promotes: true,
    effects: ['ingestPublished', 'audit', 'eventHint', 'announceNewRevision'],
  },
  {
    from: 'draft',
    round: 'none',
    to: 'published',
    op: 'file',
    actor: 'either',
    permission: WRITE_OR_EDIT,
    alsoRequires: 'project:documents:generate',
    requires: { current: true },
    auditAction: 'document.version.published',
    promotes: true,
    effects: ['ingestPublished', 'audit', 'eventHint', 'announceNewRevision'],
  },
  {
    from: null,
    round: 'none',
    to: 'draft',
    op: 'create',
    actor: 'either',
    permission: WRITE_OR_EDIT,
    alsoRequires: 'project:documents:generate',
    requires: {},
    auditAction: 'document.version.drafted',
    effects: ['audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'none',
    to: 'draft',
    op: 'update',
    actor: 'either',
    permission: WRITE_OR_EDIT,
    alsoRequires: 'project:documents:generate',
    requires: { ifMatch: true },
    auditAction: 'document.version.drafted',
    effects: ['audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'none',
    to: 'draft',
    op: 'submit',
    actor: 'either',
    permission: ['project:edit', 'project:documents:write'],
    requires: { reviewer: true },
    auditAction: 'document.version.submitted',
    roundWrite: 'open',
    effects: ['openReviewInbox', 'audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'open',
    to: 'draft',
    op: 'withdraw',
    actor: 'agent_own',
    permission: WRITE_OR_EDIT,
    requires: {},
    auditAction: 'document.version.withdrawn',
    roundWrite: 'withdrawn',
    effects: ['resolveReviewInbox', 'audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'open',
    to: 'published',
    op: 'approve',
    actor: 'human',
    permission: ['project:edit'],
    requires: { notSubmitter: true, ifMatch: true, current: true },
    auditAction: 'document.version.approved',
    promotes: true,
    roundWrite: 'approved',
    effects: ['resolveReviewInbox', 'ingestPublished', 'audit', 'eventHint', 'announceNewRevision'],
  },
  {
    from: 'draft',
    round: 'open',
    to: 'draft',
    op: 'request_changes',
    actor: 'human',
    permission: ['project:edit'],
    requires: { comment: true, ifMatch: true },
    auditAction: 'document.version.changes_requested',
    roundWrite: 'changes_requested',
    effects: ['resolveReviewInbox', 'openRevisionTask', 'audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'open',
    to: 'discarded',
    op: 'reject',
    actor: 'human',
    permission: ['project:edit'],
    requires: { comment: true, ifMatch: true },
    auditAction: 'document.version.rejected',
    roundWrite: 'rejected',
    effects: ['resolveReviewInbox', 'audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'none',
    to: 'discarded',
    op: 'discard',
    actor: 'agent_own',
    permission: WRITE_OR_EDIT,
    requires: {},
    auditAction: 'document.version.discarded',
    effects: ['audit', 'eventHint'],
  },
  {
    from: null,
    round: 'none',
    to: 'draft',
    op: 'restore',
    actor: 'human',
    permission: WRITE_OR_EDIT,
    requires: {},
    auditAction: 'document.version.restored',
    effects: ['audit', 'eventHint'],
  },
  {
    from: 'draft',
    round: 'none',
    to: 'draft',
    op: 'replace_file',
    actor: 'human',
    permission: WRITE_OR_EDIT,
    requires: { ifMatch: true },
    auditAction: 'document.version.drafted',
    effects: ['audit', 'eventHint'],
  },
] as const satisfies readonly DocumentVersionTransition[]

function roundMatches(row: DocumentVersionTransition, round: 'open' | 'none'): boolean {
  return row.round === 'any' || row.round === round
}

/**
 * The one row `(from, round, op)` picks. `from` is the version's position
 * (`transitionPosition`), or null for an op that creates a version.
 */
export function findDocumentVersionTransition(
  from: 'draft' | 'published' | 'superseded' | 'discarded' | null,
  round: 'open' | 'none',
  op: DocumentVersionOp,
): DocumentVersionTransition | null {
  const rows: readonly DocumentVersionTransition[] = DOCUMENT_VERSION_TRANSITIONS
  return rows.find((row) => row.from === from && row.op === op && roundMatches(row, round)) ?? null
}

export function transitionsForOp(op: DocumentVersionOp): readonly DocumentVersionTransition[] {
  return DOCUMENT_VERSION_TRANSITIONS.filter((row) => row.op === op)
}

/** The ops the agent may send at all: those with any row that is not a person's alone. */
export const AGENT_REACHABLE_OPS: readonly DocumentVersionOp[] = DOCUMENT_VERSION_OPS.filter((op) =>
  transitionsForOp(op).some((row) => row.actor !== 'human'),
)
