import type { AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../../../hooks/use-document-review'

export const toggleDelegation = (review: Pick<DocumentReview, 'update'>, annotation: AnnotationView) =>
  review.update(annotation.id, { delegateToAgent: !annotation.delegatedBy })
