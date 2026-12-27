import type { AnnotationStatus, AnnotationView, UpdateAnnotationRequest } from '@/lib/annotations/types'

export interface HeldDecision {
  documentId: string
  status: 'open' | 'resolved' | 'dismissed'
  expectedStatus: AnnotationStatus
  onFailed?: () => void
  onFinal?: () => void
}

/** The server reopens a point; it neither proposes one again nor gives back who had marked it done. */
export const reopensAsItWas = (annotation: Pick<AnnotationView, 'status' | 'doneBy'>, status: HeldDecision['status']): boolean =>
  annotation.status === 'open' && status === 'resolved' && !annotation.doneBy

export function rebased(input: UpdateAnnotationRequest, held: HeldDecision): UpdateAnnotationRequest {
  const { status, expectedStatus, ...rest } = input
  if (status === undefined || status === held.expectedStatus) return rest
  return { ...rest, status, expectedStatus: expectedStatus === held.status ? held.expectedStatus : expectedStatus }
}
