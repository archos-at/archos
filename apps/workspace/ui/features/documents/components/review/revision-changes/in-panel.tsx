'use client'

import type { JSX } from 'react'
import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { carriedMeta, lensSplit, touchedIds, type CarriedMeta } from '../../../lib/revision-changes'
import { AlignmentFailed } from './alignment-failed'
import { DifferencesLine } from './differences-line'

/** Under the panel's head on a new revision: how many differences and how they were aligned, or why they could not be (v11, v20). */
export function ChangesInPanel({ review }: { review: DocumentReview }): JSX.Element | null {
  const { revisionChanges, revisions } = review
  const changes = revisionChanges.changes
  if (!revisions.isCurrent || !changes) return null
  const picker = changes.comparisons.find((row) => row.pickedBy)?.pickedBy ?? null
  const pickedByName = picker ? (review.round.review?.people.find((person) => person.personId === picker)?.name ?? null) : null
  return (
    <div className="flex flex-col gap-2 pt-1">
      <DifferencesLine comparisons={changes.comparisons} pickedByName={pickedByName} />
      <AlignmentFailed revisionChanges={revisionChanges} documentId={review.documentId} />
    </div>
  )
}

/** While the lens is on, a list keeps what the revision touched and counts the rest apart; null while it is off. */
export function lensOf(review: DocumentReview, marks: readonly AnnotationView[]): { inLens: AnnotationView[]; also: AnnotationView[] } | null {
  const { revisionChanges, revisions } = review
  if (!revisions.isCurrent || !revisionChanges.lensOn || !revisionChanges.changes) return null
  return lensSplit(marks, touchedIds(review.annotations, revisionChanges.changes))
}

/** What the new revision did where an item asked for a change ("done · changed here"), on the current revision only. */
export function carriedOf(review: DocumentReview, annotation: AnnotationView): CarriedMeta | null {
  const { revisionChanges, revisions } = review
  if (!revisions.isCurrent || !revisionChanges.changes) return null
  return carriedMeta(annotation, revisionChanges.changes.answers, revisionChanges.state)
}
