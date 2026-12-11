import type { DocumentReview as ReviewState } from '../../../hooks/use-document-review'
import type { ReviewSpot } from '../../../lib/open-review'
import type { ProtocolFilingTarget } from '../../../lib/protocol-filing'

export interface DocumentReviewModeProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  review: ReviewState
  documentName: string
  picture?: boolean
  canPickAssignee: boolean
  focusRequest?: { annotationId: string; key: number } | { spot: ReviewSpot; key: number } | null
  popoutHref?: string | null
  protocolFiling?: ProtocolFilingTarget | null
  projectId?: string | null
}
