import type { PlanCheckFile } from '@/features/plan-checks'
import type { DocumentReview as ReviewState, ReviewTool } from '../../../hooks/use-document-review'
import type { ReviewSpot } from '../../../lib/open-review'
import type { ProtocolFilingTarget } from '../../../lib/protocol-filing'

export interface DocumentReviewModeProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  review: ReviewState
  documentName: string
  picture?: boolean
  revisionLabel?: string | null
  canPickAssignee: boolean
  focusRequest?: { annotationId: string; key: number } | { spot: ReviewSpot; key: number } | null
  popoutHref?: string | null
  initialTool?: ReviewTool | 'count'
  onPage?: (page: number) => void
  protocolFiling?: ProtocolFilingTarget | null
  /** The file as a plan check starts from it; null where no check can be made (outside a project). */
  planCheck?: { projectId: string; file: PlanCheckFile } | null
  projectId?: string | null
}
