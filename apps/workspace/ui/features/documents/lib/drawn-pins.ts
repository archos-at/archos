import { showsUnderFindingFilter } from '@/lib/annotations/finding'
import { isKeptMeasure } from '@/lib/annotations/measure-shapes'
import { isGhostMark, isLive, type AnnotationView } from '@/lib/annotations/types'
import type { DocumentReview } from '../hooks/use-document-review'

export type PinView = Pick<DocumentReview, 'documentId' | 'selectedId' | 'focus' | 'findingFilter'> & {
  page: number | null
  older: boolean
  focused: boolean
}

/** The marks the plan shows on a page, or on every page for `page: null`; of those, the pins it draws (a kept measure is drawn as its line), and an earlier Fassung's open Anmerkungen as ghosts. */
export function drawnPins(
  annotations: readonly AnnotationView[],
  view: PinView
): { marks: AnnotationView[]; pins: AnnotationView[]; ghosts: AnnotationView[] } {
  const here = view.page === null ? annotations : annotations.filter((annotation) => annotation.page === view.page)
  const marks = here.filter(
    (annotation) =>
      annotation.onCurrentRevision &&
      (annotation.id === view.selectedId ||
        ((view.older || isLive(annotation) || (view.focused && view.focus === 'closed')) &&
          showsUnderFindingFilter(annotation, view.findingFilter)))
  )
  const ghosts = view.focused && view.focus !== 'closed' ? here.filter((annotation) => isGhostMark(annotation, view.documentId)) : []
  return { marks, pins: marks.filter((annotation) => !isKeptMeasure(annotation)), ghosts }
}
