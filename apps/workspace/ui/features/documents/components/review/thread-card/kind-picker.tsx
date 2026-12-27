import { CircleHelp, Diff, MessageSquareText, TriangleAlert } from 'lucide-react'
import type { AnnotationKind } from '@/lib/annotations/types'

export const KIND_ICONS: Record<AnnotationKind, typeof TriangleAlert> = {
  hint: MessageSquareText,
  question: CircleHelp,
  defect: TriangleAlert,
  change: Diff,
}
