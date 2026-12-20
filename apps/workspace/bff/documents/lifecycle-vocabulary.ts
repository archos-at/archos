export const WRITTEN_DOCUMENT_VERSION_STATES = ['draft', 'published', 'superseded', 'discarded'] as const

export const LEGACY_DOCUMENT_VERSION_STATES = ['in_review', 'changes_requested', 'rejected'] as const

export const DOCUMENT_VERSION_STATES = [
  ...WRITTEN_DOCUMENT_VERSION_STATES,
  ...LEGACY_DOCUMENT_VERSION_STATES,
] as const
export type DocumentVersionState = (typeof DOCUMENT_VERSION_STATES)[number]
export type WrittenDocumentVersionState = (typeof WRITTEN_DOCUMENT_VERSION_STATES)[number]

export const OPEN_DOCUMENT_VERSION_STATES = [
  'draft',
  'in_review',
  'changes_requested',
] as const satisfies readonly DocumentVersionState[]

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
