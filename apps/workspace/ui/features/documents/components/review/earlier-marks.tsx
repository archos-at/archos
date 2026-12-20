'use client'

import type { JSX } from 'react'
import type { DocumentReview } from '../../hooks/use-document-review'
import { useCheckFixed } from './check-fixed'
import { CarriedFrom, EarlierBar } from './review-carry-groups'

export function EarlierMarks({
  review,
  documentName,
  revisionLabel,
}: {
  review: DocumentReview
  documentName: string
  revisionLabel: string | null
}): JSX.Element | null {
  const checkFixed = useCheckFixed(review, { documentName, revisionLabel })
  const earlier = !review.tape.available && review.annotations.some((annotation) => !annotation.onCurrentRevision && annotation.carryTarget)
  if (!earlier && review.carried.length === 0) return null
  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="annotations-summary-carry">
      <EarlierBar review={review} agent={review.piloti} onCheckFixed={checkFixed} />
      {review.carried.map((group) => (
        <CarriedFrom key={group.from.id} review={review} agent={review.piloti} group={group} onCheckFixed={checkFixed} />
      ))}
    </div>
  )
}
