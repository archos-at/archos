import {
  isForReader,
  isLive,
  isMeasurement,
  isOpenItem,
  isProposedItem,
  type AnnotationView,
} from '@/lib/annotations/types'

export interface ReviewCounts {
  open: number
  proposed: number
  closed: number
  forYou: number
}

export function reviewCounts(annotations: readonly AnnotationView[], me: string | null): ReviewCounts {
  return {
    open: annotations.filter(isOpenItem).length,
    proposed: annotations.filter(isProposedItem).length,
    closed: annotations.filter((annotation) => !isLive(annotation) && !isMeasurement(annotation)).length,
    forYou: annotations.filter((annotation) => isOpenItem(annotation) && isForReader(annotation, me)).length,
  }
}
