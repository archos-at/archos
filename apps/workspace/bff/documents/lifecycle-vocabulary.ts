/** What `document_versions.state` is written as from now on (ADR-0219). */
export const WRITTEN_DOCUMENT_VERSION_STATES = ['draft', 'published', 'superseded', 'discarded'] as const

/**
 * What older builds wrote and a row may still hold until the contract step
 * migrates it: `in_review` reads as a draft with an open round,
 * `changes_requested` as a draft, `rejected` as discarded.
 */
export const LEGACY_DOCUMENT_VERSION_STATES = ['in_review', 'changes_requested', 'rejected'] as const

/** Every value the column may hold: the CHECK of migration 0326. */
export const DOCUMENT_VERSION_STATES = [
  ...WRITTEN_DOCUMENT_VERSION_STATES,
  ...LEGACY_DOCUMENT_VERSION_STATES,
] as const
export type DocumentVersionState = (typeof DOCUMENT_VERSION_STATES)[number]
export type WrittenDocumentVersionState = (typeof WRITTEN_DOCUMENT_VERSION_STATES)[number]

/** The rows `uniq_document_versions_open_per_document` holds to one per document. */
export const OPEN_DOCUMENT_VERSION_STATES = [
  'draft',
  'in_review',
  'changes_requested',
] as const satisfies readonly DocumentVersionState[]

/**
 * Where a version stands, derived by `versionStanding` from its stored state
 * and its review rounds. This is what the wire and the UI show.
 */
export const DOCUMENT_VERSION_STANDINGS = [
  'published',
  'superseded',
  'draft',
  'in_review',
  'changes_requested',
  'rejected',
  'discarded',
] as const
export type DocumentVersionStanding = (typeof DOCUMENT_VERSION_STANDINGS)[number]

export const DOCUMENT_SUBMIT_ACTORS = ['human', 'agent'] as const
export type DocumentSubmitActor = (typeof DOCUMENT_SUBMIT_ACTORS)[number]

export const DOCUMENT_VERSION_ORIGINS = ['upload', 'filing', 'draft'] as const
export type DocumentVersionOrigin = (typeof DOCUMENT_VERSION_ORIGINS)[number]

export const DOCUMENT_LIFECYCLES = ['active', 'archived'] as const
export type DocumentLifecycle = (typeof DOCUMENT_LIFECYCLES)[number]

export const DOCUMENT_REVIEW_OUTCOMES = ['requested', 'approved', 'changes_requested', 'rejected', 'withdrawn'] as const
export type DocumentReviewOutcome = (typeof DOCUMENT_REVIEW_OUTCOMES)[number]
